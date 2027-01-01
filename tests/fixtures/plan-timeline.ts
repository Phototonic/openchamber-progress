/** One synthetic plan with controlled report times and recorded sub-agent runs, written through the production store. */
import { mock } from 'node:test';
import type { Actor } from '../../shared/progress.ts';
import { productionFixture } from './production.ts';

export const TIMELINE_PLAN = 'timeline';
const MINUTE = 60_000;

/** `minutes` before `now` for every report; the plan's last report is `now` minus 4 minutes. */
export function timelineFixture(now = Date.now()) {
  const f = productionFixture(), { store, source, actor } = f, plan = TIMELINE_PLAN;
  store.bindReads(source.id, true); store.installSubagentRuns();
  const child = (id: string): Actor => ({ ...f.child, sessionId: id, directory: actor.directory });
  let rev = 0;
  const report = (minutes: number, request: Record<string, unknown>, by: Actor = actor, linked?: Actor) => {
    mock.timers.enable({ apis: ['Date'], now: now - minutes * MINUTE });
    try { store.apply({ plan, rev, oid: `report-${rev}`, ...request } as Parameters<typeof store.apply>[0], by, undefined, linked); rev++; } finally { mock.timers.reset(); }
  };
  let bindings = 0;
  /** The automatic assignment of a `subagent` call: recorded when the call returns, without a report of the coordinator. */
  const bind = (called: number, returned: number, to: Actor, ...assign: string[]) => {
    store.installDelegationControl();
    const n = ++bindings, generation = Number(store.db.prepare('SELECT generation FROM delegation_control').get()!.generation), observedAt = new Date(now - called * MINUTE).toISOString();
    mock.timers.enable({ apis: ['Date'], now: now - returned * MINUTE });
    try { store.apply({ op: 'link', plan, rev, oid: `binding-${n}`, child: to.sessionId, assign }, actor, undefined, to, { generation, messageId: `bound-message-${n}`, callId: `bound-call-${n}`, observedAt }); rev++; } finally { mock.timers.reset(); }
  };
  const change = (minutes: number, ...changes: { id: string; status: string; blocker?: { reason?: string; category?: string } }[]) => report(minutes, { op: 'change', changes });
  /** A run of `session`, from `start` to `end` minutes before now; `end` null leaves it without an end. */
  let runs = 0;
  const run = (session: Actor, start: number, end: number | null, description: string, state: 'succeeded' | 'failed' = 'succeeded') => {
    const key = { source: source.id, parent: actor.sessionId, message: `message-${++runs}`, call: `call-${runs}` }, begun = now - start * MINUTE;
    store.beforeRun(key, actor, 'subagent', { description, subagent_type: 'general' }, begun);
    const generation = Number(store.db.prepare('SELECT generation FROM runs_rows WHERE message=?').get(key.message)!.generation);
    store.observeExecution({ source: source.id, child: session.sessionId, id: `start-${runs}`, sequence: runs * 2, at: begun, state: 'running', errorType: null, interruptionReason: null });
    store.afterRun(key, generation, session, 'returned');
    if (end !== null) store.observeExecution({ source: source.id, child: session.sessionId, id: `end-${runs}`, sequence: runs * 2 + 1, at: now - end * MINUTE, state, errorType: state === 'failed' ? 'ToolError' : null, interruptionReason: null });
  };
  return { ...f, plan, now, report, bind, change, run, session: child, revision: () => rev };
}

/** The plan the tests and the rendered driver read: work, a blocker, a long silence, runs and an unfinished end. */
export function timelineStory(now = Date.now()) {
  const f = timelineFixture(now), writer = f.session('ses-writer'), checker = f.session('ses-checker');
  const task = (id: string, title: string, status = 'pending') => ({ id, title, kind: 'task', status });
  f.report(700, { op: 'start', title: 'Ship the export screen', items: [task('contract', 'Agree the export contract', 'working'), task('service', 'Write the export service'), task('screen', 'Build the export screen for the rail and the board'), task('review', 'Review with the design team'), task('docs', 'Describe exports in the guide')] });
  f.change(670, { id: 'contract', status: 'working' });
  f.change(655, { id: 'contract', status: 'done' }, { id: 'service', status: 'working' });
  f.run(writer, 650, 612, 'Write the export service');
  f.report(648, { op: 'link', child: writer.sessionId, assign: ['service'] }, f.actor, writer);
  f.change(610, { id: 'service', status: 'working' }, { id: 'screen', status: 'working' });
  f.change(595, { id: 'screen', status: 'blocked', blocker: { reason: 'Waiting for the icon set' } });
  // A night without reports.
  f.change(130, { id: 'service', status: 'done' });
  f.change(118, { id: 'screen', status: 'working' });
  f.run(checker, 100, 82, 'Check the export screen', 'failed');
  f.report(98, { op: 'link', child: checker.sessionId, assign: ['screen'] }, f.actor, checker);
  f.change(80, { id: 'screen', status: 'working' }, { id: 'review', status: 'blocked', blocker: { reason: 'The design team answers after 14:00' } });
  f.change(40, { id: 'screen', status: 'done' });
  f.change(4, { id: 'review', status: 'working' });
  return f;
}

/** The same plan after its first report. */
export function replayStart(now = Date.now()) {
  const f = timelineFixture(now);
  const task = (id: string, title: string, dependencies: string[] = [], status = 'pending') => ({ id, title, kind: 'task', status, dependencies });
  f.report(58, { op: 'start', title: 'Offline notes', items: [
    task('format', 'Pick a storage format', [], 'working'), task('banner', 'Design the offline banner', ['format']), task('save', 'Save notes on the device', ['format']),
    task('queue', 'Queue changes while offline', ['save']), task('show', 'Show the offline banner', ['banner', 'save']), task('conflict', 'Choose which edit wins', ['save']),
    task('help', 'Write the help page', ['show']), task('slow', 'Test on a slow connection', ['queue', 'show']), task('merge', 'Merge two edits', ['queue', 'conflict']), task('release', 'Release', ['help', 'slow', 'merge'])] });
  return f;
}

/** A plan with prerequisites, several workers, a blocker and unfinished work, reported within one hour: what the map winds back through. */
export function replayStory(now = Date.now()) {
  const f = replayStart(now), builder = f.session('ses-builder'), designer = f.session('ses-designer');
  f.change(49, { id: 'format', status: 'done' }, { id: 'banner', status: 'working' }, { id: 'save', status: 'working' });
  f.report(48, { op: 'link', child: designer.sessionId, assign: ['banner'] }, f.actor, designer);
  f.report(47, { op: 'link', child: builder.sessionId, assign: ['save'] }, f.actor, builder);
  f.change(38, { id: 'banner', status: 'done' });
  f.change(27, { id: 'save', status: 'done' }, { id: 'queue', status: 'working' }, { id: 'show', status: 'working' });
  f.report(26, { op: 'link', child: builder.sessionId, assign: ['queue'] }, f.actor, builder);
  f.report(25, { op: 'link', child: designer.sessionId, assign: ['show'] }, f.actor, designer);
  f.change(20, { id: 'conflict', status: 'working' });
  f.change(12, { id: 'conflict', status: 'blocked', blocker: { reason: 'Which edit wins when both sides changed the same note?' } });
  f.change(6, { id: 'show', status: 'done' });
  f.change(1, { id: 'queue', status: 'working' });
  return f;
}
