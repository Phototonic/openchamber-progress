import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GUEST_TONES, SERVICE_MARK_TEXT_MAX } from '@openchamber/sdk';
import { SESSION_PLAN_MARK_GLYPHS, sessionPlanMarkPayload, type SessionPlanMarkLanguage } from '../../service/session-plan-mark-design.ts';
import { SESSION_PLAN_MARK_STATES } from '../../service/session-plan-marks-contract.ts';

const LANGUAGES: SessionPlanMarkLanguage[] = ['en', 'ru', 'zh-CN'];
// OpenChamber 2.8.2's own session-row indicators; a plan mark must not reuse their shapes.
const HOST_ROW_ICONS = ['shield', 'question', 'error-warning', 'circle', 'checkbox-circle', 'target', 'pushpin', 'check', 'loader-4'];

test('each reported state has its own host icon, a valid tone and no host-indicator shape', () => {
  const icons = SESSION_PLAN_MARK_STATES.map(state => SESSION_PLAN_MARK_GLYPHS[state].icon);
  assert.equal(new Set(icons).size, SESSION_PLAN_MARK_STATES.length);
  for (const state of SESSION_PLAN_MARK_STATES) {
    const { icon, tone } = SESSION_PLAN_MARK_GLYPHS[state];
    assert.ok(GUEST_TONES.includes(tone));
    assert.match(icon, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(!HOST_ROW_ICONS.includes(icon), `${state} reuses host ${icon}`);
  }
});

test('the payload carries state and whole-plan counts only, in every language', () => {
  assert.deepEqual(sessionPlanMarkPayload({ state: 'needs-you', counts: { done: 3, total: 8 } }),
    { icon: 'user', tone: 'warning', text: 'Plan reported waiting for you · 3 of 8 done' });
  assert.equal(sessionPlanMarkPayload({ state: 'blocked', counts: { done: 3, total: 8 } }, 'ru').text, 'По отчёту, план заблокирован · выполнено 3 из 8');
  assert.equal(sessionPlanMarkPayload({ state: 'in-progress', counts: { done: 8, total: 8 } }, 'zh-CN').text, '据报告，计划进行中 · 已完成 8/8');
  for (const language of LANGUAGES) {
    const texts = SESSION_PLAN_MARK_STATES.map(state => {
      const mark = sessionPlanMarkPayload({ state, counts: { done: 99_999, total: 100_000 } }, language);
      assert.deepEqual(Object.keys(mark).sort(), ['icon', 'text', 'tone']);
      assert.ok(mark.text.length <= SERVICE_MARK_TEXT_MAX && !/[\r\n]/.test(mark.text));
      return mark.text;
    });
    assert.equal(new Set(texts).size, texts.length, language);
  }
});

test('an empty or inconsistent count leaves only the state', () => {
  for (const counts of [{ done: 0, total: 0 }, { done: 4, total: 3 }, { done: -1, total: 3 }, { done: 1.5, total: 3 }]) {
    assert.equal(sessionPlanMarkPayload({ state: 'in-progress', counts }).text, 'Plan reported in progress');
  }
  assert.equal(sessionPlanMarkPayload({ state: 'blocked', counts: { done: 0, total: 2 } }).text, 'Plan reported blocked · 0 of 2 done');
});
