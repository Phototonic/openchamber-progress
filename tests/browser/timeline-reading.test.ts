// The read behind a plan's timeline, against the real service: what a refresh asks for, and what it does when the reports it
// brings cannot be joined to the ones on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planTimeline as serve, parseTimelineRequest } from '../../service/plan-timeline.ts';
import type { TimelineVisit } from '../../ui/shared/timeline-model.ts';
import type * as readingModule from '../../ui/shared/timeline-reading.ts';
import type { ViewContext } from '../../ui/shared/view-context.ts';
import { timelineFixture } from '../fixtures/plan-timeline.ts';
import { createPage } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

function reader(f: ReturnType<typeof timelineFixture>) {
  const page = createPage(), { planTimeline } = loadUi('ui/shared/timeline-reading.ts', { page }).exports as typeof readingModule;
  const shown = page.el('div'); shown.dataset.timeline = ''; page.body.append(shown);
  const asked: [from: number, after: number][] = [], state: { timeline?: TimelineVisit } = {};
  const reading = { get timeline() { return state.timeline; }, current: () => state, remember: (next: object) => Object.assign(state, next), set: (next: object) => Object.assign(state, next) };
  const request = async ({ query }: { query?: Record<string, string> }) => {
    const r = parseTimelineRequest(new URLSearchParams(query));
    asked.push([r.from, r.after]);
    return { status: 200, headers: {}, body: JSON.stringify(serve(f.store, r)) };
  };
  const vc = { reading, read: { storeId: f.store.list().storeId, binding: { sourceId: f.source.id, verified: true } }, env: { view: { fresh: true } }, health: { planTimeline: 1 }, invalidate() {}, service: () => ({ serviceRequest: request }) } as unknown as ViewContext<unknown>;
  return async () => {
    asked.length = 0;
    const plan = { key: 'plan', id: f.plan, sourceId: f.source.id, revision: f.revision() } as Parameters<typeof planTimeline>[1];
    planTimeline(vc, plan, null);
    for (let i = 0; i < 50 && state.timeline!.loading; i++) await new Promise(resolve => setImmediate(resolve));
    return { asked: [...asked], data: state.timeline!.data! };
  };
}

test('a refresh reads down to the newest report on screen, and the window again when the clock was set back', async () => {
  const f = timelineFixture();
  try {
    f.report(60, { op: 'start', title: 'Clock', items: [{ id: 'x', kind: 'task', title: 'X', status: 'working' }, { id: 'y', kind: 'task', title: 'Y' }] });
    f.change(50, { id: 'y', status: 'working' });
    const read = reader(f);
    assert.deepEqual((await read()).asked, [[2, 1]]);
    f.change(40, { id: 'y', status: 'done' });
    const next = await read();
    assert.deepEqual([next.asked, next.data.reports.map(r => r.revision)], [[[3, 2]], [3, 2, 1]]);
    // x is finished in a report dated before the one on screen, which the new read then skips.
    f.change(55, { id: 'x', status: 'done' });
    const back = await read();
    assert.deepEqual(back.asked, [[4, 3], [4, 1]]);
    assert.deepEqual(back.data.reports.map(r => r.revision), [4, 1]);
    assert.deepEqual(back.data.tasks.get('x')!.spans.map(s => s.slice(0, 3)), [[4, 4, 'done'], [1, 1, 'working']]);
  } finally { f.cleanup(); }
});
