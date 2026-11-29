import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRequest } from '../../shared/progress.ts';
import { parsePlanPage } from '../../ui/shared/adapter.ts';
import { LEGACY_DURATION_DETAIL, REPORTED_DURATION_DETAIL, UNKNOWN_DURATION_DETAIL } from '../fixtures/reported-durations.ts';

test('legacy detail without the optional projection still decodes, with both current timers', () => {
  assert.equal(Object.hasOwn(LEGACY_DURATION_DETAIL, 'reportedDurations'), false);
  const page = parsePlanPage(JSON.stringify(LEGACY_DURATION_DETAIL));
  assert.equal(page.plan.revision, LEGACY_DURATION_DETAIL.plan.revision);
  assert.equal(page.items.data.filter(item => item.status === 'done').length, 2);
  assert.equal(page.timing?.items['working-now']?.kind, 'exact');
  assert.equal(page.blockedTiming?.get('blocked-now')?.kind, 'exact');
});

test('duration wire fixture distinguishes known spans from missing evidence', () => {
  const { reportedDurations: { planMs, doneMs } } = REPORTED_DURATION_DETAIL;
  assert.ok(Number.isSafeInteger(planMs) && planMs > 0);
  assert.ok(Number.isSafeInteger(doneMs['known-done']) && doneMs['known-done'] > 0);
  for (const item of REPORTED_DURATION_DETAIL.items.data) {
    assert.equal(Object.hasOwn(doneMs, item.id), item.id === 'known-done' && item.status === 'done');
  }
  assert.equal(UNKNOWN_DURATION_DETAIL.reportedDurations.planMs, null);
  assert.deepEqual(UNKNOWN_DURATION_DETAIL.reportedDurations.doneMs, {});
});

test('duration opt-in is not accepted by the report tool', () => {
  const read = { op: 'read', plan: 'plan-alpha', page: 0 };
  assert.deepEqual(parseRequest(read), read);
  assert.throws(() => parseRequest({ ...read, reportedDurations: '1' }), { code: 'invalid' });
});
