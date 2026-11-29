import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITS, parseRequest } from '../../shared/progress.ts';
import { parsePlanPage, parsePlansPage, parseSearchState } from '../../ui/shared/adapter.ts';
import { TURN_OBSERVATION_READS as reads } from '../fixtures/turn-observation.ts';

test('shown observations use the same pin on list, detail and search freshness', () => {
  for (const [stage, kind, role, workingTaskCount] of [
    [reads.shown, 'turn-finished', 'main', 3],
    [reads.childFailed, 'turn-failed', 'subagent', 1],
  ] as const) {
    const summary = stage.list.data[0];
    const row = stage.searchState.data[0];
    const observation = summary.turnObservation;
    assert.deepEqual(observation, {
      storeId: stage.list.storeId, source: summary.sourceId, plan: summary.id,
      revision: summary.revision, cleanupRev: summary.cleanup?.revision, kind, role, workingTaskCount,
    });
    assert.ok(Number.isSafeInteger(workingTaskCount) && workingTaskCount > 0 && workingTaskCount <= LIMITS.planItems);
    assert.ok(workingTaskCount < summary.working.length);
    assert.equal(observation.storeId, stage.searchState.storeId);
    assert.equal(observation.source, row.source);
    assert.equal(observation.plan, row.plan);
    assert.equal(observation.revision, row.revision);
    assert.equal(observation.cleanupRev, row.cleanup.revision);
    assert.deepEqual(row.turnObservation, observation);
    assert.deepEqual(stage.detail.plan.turnObservation, observation);
  }
});

test('cleared and never-observed replies omit the annotation without changing the report', () => {
  for (const stage of [reads.cleared, reads.absent]) {
    for (const row of [stage.list.data[0], stage.detail.plan, stage.searchState.data[0]]) {
      assert.equal(Object.hasOwn(row, 'turnObservation'), false);
    }
    const { turnObservation: _listObservation, ...summary } = reads.shown.list.data[0];
    const { turnObservation: _detailObservation, ...detail } = reads.shown.detail.plan;
    const { turnObservation: _stateObservation, ...row } = reads.shown.searchState.data[0];
    assert.deepEqual(stage.list, { ...reads.shown.list, data: [summary] });
    assert.deepEqual(stage.detail, { ...reads.shown.detail, plan: detail });
    assert.deepEqual(stage.searchState, { ...reads.shown.searchState, data: [row] });
  }
});

test('annotation presence and absence are compatible with existing base read decoders', () => {
  for (const stage of [reads.absent, reads.shown, reads.cleared]) {
    const { storeId, data: [{ source, plan, revision }] } = stage.searchState;
    const list = parsePlansPage(JSON.stringify(stage.list));
    const detail = parsePlanPage(JSON.stringify(stage.detail));
    const state = parseSearchState(JSON.stringify(stage.searchState), storeId, [{ source, plan }]);
    assert.equal(list.data[0].revision, revision);
    assert.equal(detail.plan.revision, revision);
    assert.equal(state.data[0].revision, revision);
  }
});

test('turn observation is not a report-tool field', () => {
  const read = { op: 'read', plan: 'plan-alpha', page: 0 };
  const change = { op: 'change', plan: 'plan-alpha', oid: 'change-alpha', rev: 4, changes: [{ id: 'first', status: 'working' }] };
  for (const request of [read, change]) {
    assert.deepEqual(parseRequest(request), request);
    assert.throws(() => parseRequest({ ...request, turnObservation: reads.shown.detail.plan.turnObservation }), { code: 'invalid' });
  }
});
