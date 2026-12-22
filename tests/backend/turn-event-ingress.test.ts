import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { SESSION_EVENTS_PATH } from '@openchamber/sdk';
import { hostPackageVersion } from '../../scripts/host-package-version.ts';
import { MINIMUM_HOST } from '../../scripts/supported-versions.ts';
import { LIMITS } from '../../shared/progress.ts';
import type { TurnEventMetadata } from '../../service/turn-event-ingress.ts';
import { TurnObservations } from '../../service/turn-observations.ts';
import { productionFixture } from '../fixtures/production.ts';
import { startTurnEventService, TURN_EVENT_AT, TURN_EVENT_DIRECTORY, turnEventWire } from '../fixtures/turn-event-service.ts';

async function reply(response: Response, status: number, body: object) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), body);
}

test('event ingress checks the bearer before decoding a bounded POST', async t => {
  const seen: TurnEventMetadata[] = [];
  const service = await startTurnEventService(event => { seen.push(event); });
  t.after(service.stop);
  const text = JSON.stringify(turnEventWire());
  const oversized = text.padEnd(LIMITS.requestBytes + 1);
  await reply(await service.request(oversized, { token: 'wrong-bearer' }), 401, { error: 'unauthorized' });
  await reply(await service.request(oversized), 413, { error: 'request-too-large' });
  await reply(await service.request(undefined, { method: 'GET' }), 405, { error: 'method-not-allowed' });
  await reply(await service.request(text, { path: `${SESSION_EVENTS_PATH}?unexpected=1` }), 400, { error: 'invalid' });
  for (const body of [
    '{', Buffer.from([0xc0, 0xaf]),
    JSON.stringify({ ...turnEventWire(), v: 2 }),
    JSON.stringify({ ...turnEventWire(), requestId: 'x'.repeat(81) }),
    ...[
      { id: 'x'.repeat(81) },
      { at: TURN_EVENT_AT + 0.5 },
      { at: 8_640_000_000_000_001 },
      { session: { id: 'bad/session', parentId: null } },
      { session: { id: 'child', parentId: 'bad/parent' } },
      { project: { directory: '/fixture/\0project' } },
      { project: { directory: '/' + 'x'.repeat(4096) } },
    ].map(fields => JSON.stringify({ ...turnEventWire(), event: { ...turnEventWire().event, ...fields } })),
  ]) await reply(await service.request(body), 400, { error: 'invalid' });
  assert.equal(seen.length, 0);
  await reply(await service.request(text.padEnd(LIMITS.requestBytes)), 200, { ok: true });
  assert.equal(seen.length, 1);
});

test('only used metadata reach the consumer; valid irrelevant events acknowledge without forwarding', async t => {
  const seen: TurnEventMetadata[] = [];
  const service = await startTurnEventService(event => { seen.push(event); });
  t.after(service.stop);
  const wire = turnEventWire();
  for (const fields of [{ type: 'session-created' }, { project: { directory: null } }]) {
    await reply(await service.request(JSON.stringify({ ...wire, event: { ...wire.event, ...fields } })), 200, { ok: true });
  }
  assert.deepEqual(seen, []);
  await reply(await service.request(JSON.stringify({
    ...wire, content: { type: 'turn-finished', reply: 'discarded' },
  })), 200, { ok: true });
  assert.deepEqual(seen, [{
    eventId: wire.event.id, kind: 'turn-finished', at: TURN_EVENT_AT,
    sessionId: 'coordinator-alpha', parentId: null, directory: TURN_EVENT_DIRECTORY,
  }]);
});

test('consumer failure returns a fixed error rather than acknowledging or exposing details', async t => {
  const service = await startTurnEventService(async () => { throw new Error('fixture-private-detail'); });
  t.after(service.stop);
  await reply(await service.request(JSON.stringify(turnEventWire())), 503, { error: 'session-event-unavailable' });
});

test('the oldest supported OpenChamber parses and dispatches the subscription only after scope approval, with no frame or transcript', { timeout: 10_000 }, async t => {
  const supplied = process.env.AGENT_PROGRESS_HOST_MODULE;
  if (!supplied) return t.skip('not run: supply an isolated host install.js via AGENT_PROGRESS_HOST_MODULE');
  assert.ok(path.isAbsolute(supplied), 'explicit absolute host installer path required');
  const moduleFile = realpathSync(supplied);
  assert.equal(hostPackageVersion(moduleFile), MINIMUM_HOST, `OpenChamber ${MINIMUM_HOST} host package required`);
  const resolve = createRequire(moduleFile).resolve;
  const sibling = (name: string) => pathToFileURL(path.join(path.dirname(moduleFile), name)).href;
  const [sdk, schemas, grant, events] = await Promise.all([
    import(pathToFileURL(resolve('@openchamber/sdk')).href),
    import(pathToFileURL(resolve('@openchamber/sdk/schemas')).href),
    import(sibling('grant-scope.js')),
    import(sibling('session-events.js')),
  ]);

  // The extracted host catalog uses this same host-resolved SDK parser.
  const rawPackage = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
  const previousPackage = JSON.parse(rawPackage);
  delete previousPackage.openchamber.contributes.sessionEvents;
  const previous = schemas.parseManifestJson(JSON.stringify(previousPackage));
  const candidate = schemas.parseManifestJson(rawPackage);
  assert.equal(previous.ok, true);
  assert.equal(candidate.ok, true);
  const oldContributions = previous.manifest.contributes;
  const contributions = candidate.manifest.contributes;
  const subscribed = ['turn-finished', 'turn-failed', 'turn-started'];
  assert.deepEqual(contributions.sessionEvents, { events: subscribed });
  const requested = sdk.requestedGuestCapabilities(contributions);
  const previousGrants = sdk.requestedGuestCapabilities(oldContributions);
  assert.ok(previousGrants.includes('service'));
  assert.deepEqual(requested, previousGrants); // Same permissions by name; the service scope changed.
  assert.ok(!requested.includes('transcript'));
  const oldScope = grant.guestGrantScope(oldContributions);
  const newScope = grant.guestGrantScope(contributions);
  assert.deepEqual(newScope.service.sessionEvents, { events: [...subscribed].sort(), content: false });
  const oldGrants = grant.effectiveGrants(previousGrants, oldScope, newScope);
  const newGrants = grant.effectiveGrants(requested, newScope, newScope);
  assert.ok(!oldGrants.includes('service'));
  assert.ok(newGrants.includes('service'));
  assert.ok(!grant.effectiveGrants([...requested, 'transcript'], newScope, newScope).includes('transcript'));

  const guest = { ...contributions, id: 'turn-fixture', name: 'Turn fixture', packageRoot: '/fixture/extension', enabled: true };
  let catalogGuest = { ...guest, capabilityGrants: oldGrants };
  assert.equal(events.isSessionEventSubscriber(catalogGuest), false);
  const observed: TurnEventMetadata[] = [];
  const fixture = productionFixture();
  const main = { ...fixture.actor, sessionId: 'coordinator-alpha', directory: TURN_EVENT_DIRECTORY };
  const child = { ...main, sessionId: 'child-alpha', parentId: main.sessionId, ancestry: [main.sessionId] };
  fixture.store.installSubagentRuns();
  fixture.store.bindReads(fixture.source.id, true);
  fixture.store.apply({ op: 'start', plan: 'host-plan', oid: 'start', rev: 0, title: 'Host plan', items: [
    { id: 'main-work', title: 'Main work', kind: 'task', status: 'working' },
    { id: 'child-work', title: 'Child work', kind: 'task', status: 'working' },
  ] }, main);
  fixture.store.apply({ op: 'link', plan: 'host-plan', oid: 'link', rev: 1, child: child.sessionId, assign: ['child-work'] }, main, undefined, child);
  const commit = fixture.store.detail(fixture.source.id, 'host-plan').contributions.data.find(row => row.revision === 2);
  assert.ok(commit);
  const occurredAt = Date.parse(commit.reportedAt);
  const cacheDir = `${fixture.root}/guest-data`;
  mkdirSync(cacheDir, { mode: 0o700 });
  const cache = new TurnObservations(cacheDir, () => occurredAt + 4);
  const service = await startTurnEventService(event => { observed.push(event); cache.observe(fixture.store, event); }, fixture.store, cache);
  t.after(async () => { try { await service.stop(); } finally { fixture.cleanup(); } });
  const posted: { kind: string; sessionId: string; status: number; content: boolean }[] = [];
  const warnings: unknown[] = [];
  let transcriptReads = 0;
  let signalDelivered!: () => void;
  const delivered = new Promise<void>(resolve => { signalDelivered = resolve; });
  const dispatcher = events.createExtensionSessionEvents({
    listGuests: async () => [catalogGuest],
    // The host dispatcher builds, authorizes and orders deliveries. Its proxy
    // seam sends actual HTTP to our disposable service without a host process.
    proxyServiceRequest: async ({ method, path, body, signal }: { method: string; path: string; body: string; signal: AbortSignal }) => {
      const wire = JSON.parse(body);
      const response = await service.request(body, { method, path, signal });
      const text = await response.text();
      posted.push({ kind: wire.event.type, sessionId: wire.event.session.id, status: response.status, content: Object.hasOwn(wire, 'content') });
      if (posted.length === 3) signalDelivered();
      return { status: response.status, body: text };
    },
    persistPath: '/fixture/unused-registry',
    buildOpenCodeUrl: (route: string) => `https://example.invalid${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    fetchImpl: async (url: string) => {
      const target = new URL(url);
      if (target.pathname === '/api/session/active') return Response.json({ data: {} });
      if (target.pathname === '/api/session') return Response.json({ data: [], cursor: {} });
      if (target.pathname === '/api/session/coordinator-alpha') return Response.json({ data: { directory: TURN_EVENT_DIRECTORY } });
      if (target.pathname === '/api/session/child-alpha') return Response.json({ data: { directory: TURN_EVENT_DIRECTORY, parentID: 'coordinator-alpha' } });
      throw new Error('unexpected fixture read');
    },
    fetchLastAssistantMessageText: async () => { transcriptReads++; return 'must not be read'; },
    now: () => occurredAt + 4,
    warn: (...args: unknown[]) => { warnings.push(args); },
  });
  t.after(() => dispatcher.stop());

  // The dispatcher consults the old catalog, then the re-approved one. Its
  // preparation queue preserves this order, so an old delivery would appear
  // before these three, without needing a sleep to check for absence.
  dispatcher.processPayload({ type: 'session.error', created: occurredAt, properties: { sessionID: 'old-scope-session' } }, TURN_EVENT_DIRECTORY);
  catalogGuest = { ...guest, capabilityGrants: newGrants };
  assert.equal(events.isSessionEventSubscriber(catalogGuest), true);
  dispatcher.processPayload({ type: 'session.status', created: occurredAt + 1, properties: { sessionID: 'coordinator-alpha', status: { type: 'busy' } } }, TURN_EVENT_DIRECTORY);
  dispatcher.processPayload({ type: 'session.idle', created: occurredAt + 2, properties: { sessionID: 'coordinator-alpha' } }, TURN_EVENT_DIRECTORY);
  dispatcher.processPayload({ type: 'session.error', created: occurredAt + 3, properties: { sessionID: 'child-alpha', error: { message: 'not delivered' } } }, TURN_EVENT_DIRECTORY);
  await delivered;
  assert.deepEqual(posted, [
    { kind: 'turn-started', sessionId: 'coordinator-alpha', status: 200, content: false },
    { kind: 'turn-finished', sessionId: 'coordinator-alpha', status: 200, content: false },
    { kind: 'turn-failed', sessionId: 'child-alpha', status: 200, content: false },
  ]);
  assert.deepEqual(observed.map(({ kind, parentId, at, directory }) => ({ kind, parentId, at, directory })), [
    { kind: 'turn-started', parentId: null, at: occurredAt + 1, directory: TURN_EVENT_DIRECTORY },
    { kind: 'turn-finished', parentId: null, at: occurredAt + 2, directory: TURN_EVENT_DIRECTORY },
    { kind: 'turn-failed', parentId: 'coordinator-alpha', at: occurredAt + 3, directory: TURN_EVENT_DIRECTORY },
  ]);
  assert.equal(new Set(observed.map(event => event.eventId)).size, 3);
  assert.equal(transcriptReads, 0);
  assert.equal(warnings.length, 0);
  const detail = await service.request(undefined, { method: 'GET', path: `/v1/plan?source=${fixture.source.id}&plan=host-plan` });
  assert.equal(detail.status, 200);
  const { plan } = await detail.json();
  assert.equal(plan.revision, 2);
  assert.equal(plan.turnObservation?.kind, 'turn-failed');
  assert.equal(plan.turnObservation?.role, 'subagent');
  assert.equal(plan.turnObservation?.workingTaskCount, 1);
});
