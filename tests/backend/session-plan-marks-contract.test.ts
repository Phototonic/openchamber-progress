import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, findPackageJSON } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServiceHost, isGuestApproved, requestedGuestCapabilities, SERVICE_HOST_PATH } from '@openchamber/sdk';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { compareSessionPlanMarks, SESSION_PLAN_MARK_LIMITS as LIMITS } from '../../service/session-plan-marks-contract.ts';
import { MINIMUM_HOST } from '../../scripts/supported-versions.ts';
import { fixtureMark, MARK_OVER_CAP, MARK_PROBE_PAYLOAD, MARK_SNAPSHOTS, MARK_TIME, MARK_WINNERS } from '../fixtures/session-plan-marks.ts';
import { expectedHost } from '../../scripts/host-releases.ts';

function manifestPair(parse: typeof parseManifestJson) {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const contributions = pkg.openchamber.contributes;
  const declared = contributions.marks;
  // Compare with and without the only new contribution; still works once M2 enables it.
  delete contributions.marks;
  const old = parse(JSON.stringify(pkg));
  contributions.marks = declared ?? true;
  const next = parse(JSON.stringify(pkg));
  assert.ok(old.ok);
  assert.ok(next.ok);
  assert.deepEqual(next.manifest.contributes, { ...old.manifest.contributes, marks: true });
  assert.equal(next.manifest.contributes.service?.keepRunning, undefined);
  assert.equal(next.manifest.contributes.service?.schedule, undefined);
  return { old: old.manifest.contributes, next: next.manifest.contributes };
}

test('winner ordering uses urgency, then report time, then stable session and plan IDs', () => {
  const { decision, blocked, ordinary } = MARK_WINNERS;
  assert.deepEqual([ordinary, blocked, decision].sort(compareSessionPlanMarks), [decision, blocked, ordinary]);
  const newer = fixtureMark('blocked', 'plan-z', 'owner-z', MARK_TIME);
  const firstSession = fixtureMark('blocked', 'plan-z', 'owner-a', MARK_TIME);
  const firstPlan = fixtureMark('blocked', 'plan-a', 'owner-a', MARK_TIME);
  assert.deepEqual([blocked, newer, firstSession, firstPlan].sort(compareSessionPlanMarks), [firstPlan, firstSession, newer, blocked]);
  const admitted = [...MARK_OVER_CAP].sort(compareSessionPlanMarks).slice(0, LIMITS.targets);
  assert.equal(MARK_OVER_CAP.length, 201);
  assert.equal(new Set(admitted.map(m => m.target.sessionId)).size, 200);
  assert.equal(admitted[0]!.target.sessionId, 'owner-urgent');
  assert.ok(!admitted.some(m => m.target.sessionId === 'owner-199'));
});

test('SDK derives only marks and requires approval for the expanded grant set', () => {
  const { old, next } = manifestPair(parseManifestJson);
  const previous = requestedGuestCapabilities(old);
  const requested = requestedGuestCapabilities(next);
  assert.deepEqual([...previous].sort(), ['knowledge', 'opencodePlugin', 'service', 'sessions', 'workflows']);
  assert.deepEqual([...requested].sort(), ['marks', ...previous].sort());
  assert.ok(isGuestApproved({ requested: previous, granted: previous }));
  assert.ok(!isGuestApproved({ requested, granted: previous }));
  assert.ok(isGuestApproved({ requested, granted: requested }));
});

test('the oldest supported OpenChamber host modules enforce grant, target, removal, lifetime and budgets', { timeout: 15_000 }, async t => {
  const moduleFile = process.env.AGENT_PROGRESS_HOST_MODULE;
  if (!moduleFile) return t.skip(`supply the isolated OpenChamber ${MINIMUM_HOST} install.js via AGENT_PROGRESS_HOST_MODULE`);
  assert.ok(path.isAbsolute(moduleFile), 'isolated host installer path must be absolute');
  const ownerManifest = findPackageJSON(pathToFileURL(moduleFile).href, import.meta.url);
  assert.ok(ownerManifest);
  const { name, version } = JSON.parse(readFileSync(ownerManifest, 'utf8'));
  assert.equal(name, '@openchamber/web');
  assert.equal(version, expectedHost());
  const resolve = createRequire(moduleFile).resolve;
  const sibling = (file: string) => pathToFileURL(path.join(path.dirname(moduleFile), file)).href;
  const [sdk, schemas, grant, registry, callbacks] = await Promise.all([
    import(pathToFileURL(resolve('@openchamber/sdk')).href),
    import(pathToFileURL(resolve('@openchamber/sdk/schemas')).href),
    import(sibling('grant-scope.js')),
    import(sibling('marks.js')),
    import(sibling('service-host-api.js')),
  ]);
  const { old, next } = manifestPair(schemas.parseManifestJson);
  const previous = sdk.requestedGuestCapabilities(old);
  const requested = sdk.requestedGuestCapabilities(next);
  const oldScope = grant.guestGrantScope(old), newScope = grant.guestGrantScope(next);
  assert.deepEqual(newScope, oldScope);
  assert.deepEqual(requested.filter((value: string) => !previous.includes(value)), ['marks']);
  assert.deepEqual(grant.effectiveGrants(previous, oldScope, newScope), previous);
  assert.deepEqual(grant.effectiveGrants(requested, newScope, newScope), requested);
  assert.equal(sdk.SERVICE_MARKS_MAX, LIMITS.targets);
  assert.equal(sdk.SERVICE_MARK_RATE_MAX, LIMITS.changes);

  const guestId = 'fixture-progress';
  const oldGuest = { ...old, id: guestId, enabled: true, capabilityGrants: previous };
  const widened = { ...oldGuest, marks: next.marks };
  const approved = { ...widened, capabilityGrants: requested };
  let guest = oldGuest;
  let currentToken = 'fixture-first';
  let now = MARK_TIME;
  let callbackCalls = 0;
  const guestIdOfToken = (value: string) => value === currentToken ? guestId : null;
  const marks = registry.createGuestMarks({ guestIdOfToken });
  const callback = callbacks.createServiceHostApi({
    listGuests: async () => [guest], marks, guestIdOfToken, now: () => now,
  });
  // In-process transport seam: actual client, host callback schema, approval and
  // registry; no listener, host launch, profile, database or model.
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    assert.equal(new URL(input).pathname, SERVICE_HOST_PATH);
    assert.ok(init);
    assert.equal(init.method, 'POST');
    callbackCalls++;
    const headers = new Headers(init.headers);
    const bearer = headers.get('Authorization')?.replace(/^Bearer /, '');
    const { status, body } = await callback.serve({ bearer, body: JSON.parse(String(init.body)) });
    return Response.json(body, { status });
  });
  const client = () => createServiceHost({ env: {
    OPENCHAMBER_HOST_CALLBACK_URL: 'https://callback.example.invalid',
    OPENCHAMBER_SERVICE_TOKEN: currentToken,
  } });
  const first = client();
  const target = MARK_SNAPSHOTS.initial.marks[0]!.target;
  const payload = MARK_PROBE_PAYLOAD;
  const changed = { ...payload, tone: 'warning' } as const;
  const send = (mark = payload) => first.setMark(target, mark);
  const held = () => marks.list(guestId);

  await assert.rejects(send(), { status: 403, code: 'NOT_GRANTED' });
  guest = widened;
  await assert.rejects(send(), { status: 403, code: 'DISABLED' });
  assert.deepEqual(held(), []);
  guest = approved;
  // 2.8.2 also supports directory-only targets, but rejects mixing them with the session target.
  await assert.rejects(first.setMark({ ...target, directory: '/fixture/project' }, payload), { status: 400, code: 'BAD_REQUEST' });
  await send();
  assert.deepEqual(held(), [{ target, mark: payload }]);
  await send(changed);
  assert.deepEqual(held(), [{ target, mark: changed }]);
  await first.setMark(target, null);
  assert.deepEqual(held(), []);

  // Fill 200 slots in bounded batches using the actual host's rolling rate
  // window. At exactly 60 changes, no-ops succeed but a changed write is refused.
  for (const [n, { target }] of MARK_OVER_CAP.slice(0, LIMITS.targets).entries()) {
    if (n % LIMITS.changes === 0) now = MARK_TIME + (n / LIMITS.changes + 1) * LIMITS.changeWindowMs;
    await first.setMark(target, payload);
    if (n === LIMITS.changes - 1) {
      await first.setMark(target, payload);
      await first.setMark({ sessionId: 'owner-absent' }, null);
      await assert.rejects(first.setMark(target, changed), { status: 429, code: 'TOO_MANY_EVENTS' });
      now += LIMITS.changeWindowMs - 1;
      await assert.rejects(first.setMark(target, null), { status: 429, code: 'TOO_MANY_EVENTS' });
      assert.equal(held().length, LIMITS.changes);
    }
  }
  const overflow = MARK_OVER_CAP.at(-1)!.target;
  assert.equal(held().length, LIMITS.targets);
  await assert.rejects(first.setMark(overflow, payload), { status: 409, code: 'TOO_MANY_MARKS' });
  await first.setMark(MARK_OVER_CAP[0]!.target, null);
  await first.setMark(overflow, payload);
  assert.equal(held().length, LIMITS.targets);

  // Revocation refuses further calls. Invalidating the token is the host
  // lifecycle seam; the next process starts empty, with no replay of old marks.
  guest = widened;
  assert.equal(registry.mayGuestShowMarks(guest), false);
  await assert.rejects(first.setMark(overflow, null), { status: 403, code: 'DISABLED' });
  currentToken = 'fixture-restarted';
  assert.deepEqual(held(), []);
  await assert.rejects(first.setMark(overflow, null), { status: 401, code: 'HANDLE_UNKNOWN' });
  guest = approved;
  const freshTarget = MARK_SNAPSHOTS.rebound.marks[0]!.target;
  await client().setMark(freshTarget, changed);
  assert.deepEqual(held(), [{ target: freshTarget, mark: changed }]);
  t.diagnostic(`${callbackCalls} in-process SDK callbacks; exercised the 200-target and 60-change host boundaries`);
});
