import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InterfaceLanguage } from '../../ui/shared/i18n.ts';
import type { TimelineData } from '../../ui/shared/timeline-model.ts';
import type * as timeline from '../../ui/shared/timeline-view.ts';
import type { FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

const view = loadUi('ui/shared/timeline-view.ts').exports as typeof timeline;
const START = Date.parse('2026-03-02T08:00:00.000Z'), iso = (minutes: number) => new Date(START + minutes * 60_000).toISOString();
const data = (minutes: number[], over: Partial<TimelineData> = {}): TimelineData => ({
  revision: minutes.length, oldest: 1, runs: null, tasks: new Map(),
  reports: minutes.map((m, i) => ({ revision: i + 1, reportedAt: iso(m), lifecycle: 'active' as const })).reverse(), ...over,
});
const paint = (d: TimelineData | null, locale: InterfaceLanguage = 'en', over: Partial<timeline.TimelineBlock> = {}) =>
  view.timelineBlock({ data: d, loading: false, failure: null, detail: null, rows: view.ROWS, locale, label: id => id, retry() {}, more() {}, ...over }) as unknown as FakeElement;

test('each empty state is one sentence in every language, without a drawing', () => {
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    const t = view.TIMELINE_COPY[locale];
    for (const [d, text] of [[data([0]), t.one], [data([0], { revision: 4, oldest: 1 }), t.lone], [data([], { revision: 4 }), t.none]] as const) {
      const block = paint(d, locale);
      assert.equal(block.hook('timeline-empty')?.textContent, text);
      assert.equal(block.hook('timeline-plan'), null);
    }
    assert.equal(paint(data([0, 10]), locale).hook('timeline-idle')?.textContent, t.idle);
    const cut = paint(data([0, 10], { revision: 260, oldest: 11 }), locale);
    assert.equal(cut.hook('timeline-cut')?.textContent, t.cut('250'));
    assert.equal(cut.hook('timeline-missing')?.textContent, t.missing(248));
  }
});

test('a failed first read offers the read again; a failed refresh keeps the timeline', () => {
  const failure = { kind: 'unavailable', code: 'http-503', message: '' } as const;
  let asked = 0;
  const first = paint(null, 'en', { failure, retry: () => { asked++; } });
  assert.match(first.hook('timeline-state')!.textContent, /The timeline could not be loaded/);
  const later = paint(data([0, 10]), 'en', { failure, retry: () => { asked++; } });
  assert.ok(later.hook('timeline-plan'));
  later.hook('timeline-stale')!.querySelector('button')!.click();
  assert.equal(asked, 1);
});

test('the choice names what is shown and asks only for the other', () => {
  const chosen: boolean[] = [];
  const box = view.timelineChoice(false, on => chosen.push(on), 'en') as unknown as FakeElement;
  const [updates, line] = ['history-updates', 'history-timeline'].map(id => box.hook(id)!.querySelector('button')!);
  assert.deepEqual([updates.getAttribute('aria-pressed'), line.getAttribute('aria-pressed')], ['true', 'false']);
  updates.click(); line.click();
  assert.deepEqual(chosen, [true]);
});
