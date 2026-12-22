// Troubleshooting's one-sentence introduction (slim-progress-surfaces 8.2) and the Mark reviewed scope
// statement as the control's tooltip and accessible description (8.3), rendered from the real sources.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as incompleteCounts from '../../ui/shared/incomplete-counts.ts';
import {createHash} from 'node:crypto';
import {createPage, type FakeElement} from './fake-page.ts';
import {loadUi} from './ui-modules.ts';

const page = createPage();
/** Every element at or under a node, in document order. */
const all = (node: FakeElement) => [node, ...node.descendants()];
const digestView = loadUi('ui/shared/change-digest-view.ts', {page}).exports;
const healthView = loadUi('ui/shared/reporting-health-view.ts', {page}).exports;

type Availability = 'initial' | 'comparison';
function digest(to: number, availability: Availability, complete: boolean) {
  return {availability, complete, validTarget: true, reasons: [], interval: {to, after: availability === 'initial' ? null : to - 1, coverageStart: to - 1, coverageEndReportedAt: null},
    counts: {before: null, after: null}, tasks: [], summary: {events: {}}, details: {}};
}
function panel(overrides: Record<string, unknown>) {
  return {state: 'ready', unavailable: null, digest: null, newer: null, elsewhere: null, needsRefresh: false, review: 'idle', reviewedThrough: null, canReview: true, canRefresh: true,
    status: '', statusId: 0, markReviewed() {}, refresh() {}, announce() {}, ...overrides};
}
function render(p: Record<string, unknown>, locale: string) {
  const root: FakeElement = digestView.digestBlock(p, {locale}, () => {});
  const mark = root.hook('digest-mark-reviewed')!;
  const describedBy = (mark.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return {mark, describedBy, visibleNote: root.hook('digest-review-note'), byId: (id: string) => root.descendants().find(n => n.id === id)};
}

// The scope statement per state and language: the initial text is the one that was visible before this
// change, verbatim; the comparison/partial text keeps its earlier wording and adds the plan-unchanged sentence.
const OLD_SCOPE = {
  en: {initial: (to: number) => `Marks revision ${to} reviewed in this browser profile and account only. Nothing in the plan changes.`, comparison: (to: number) => `Marks revision ${to} reviewed in this browser profile and account only, not on other devices. Nothing in the plan changes.`},
  ru: {initial: (to: number) => `Отмечает ревизию ${to} просмотренной только в этом профиле браузера и аккаунте. План не меняется.`, comparison: (to: number) => `Отмечает ревизию ${to} просмотренной только в этом профиле браузера и аккаунте, не на других устройствах. План не меняется.`},
  'zh-CN': {initial: (to: number) => `仅在此浏览器配置文件和账户中将修订 ${to} 标记为已审阅。计划不会改变。`, comparison: (to: number) => `仅在此浏览器配置文件和账户中将修订 ${to} 标记为已审阅，其他设备不受影响。计划不会改变。`},
} as const;
const WARNING = {
  en: (to: number) => `Marking reviewed starts the next comparison at revision ${to}; earlier changes that couldn’t be compared won’t be recovered.`,
  ru: (to: number) => `Следующее сравнение начнётся с ревизии ${to}; более ранние изменения, которые не удалось сравнить, не будут восстановлены.`,
  'zh-CN': (to: number) => `标记审阅后下次从修订 ${to} 开始比较；此前无法比较的变更不会恢复。`,
} as const;
const LOCALES = ['en', 'ru', 'zh-CN'] as const;

for (const locale of LOCALES) for (const availability of ['initial', 'comparison'] as const) test(`Mark reviewed ${locale}/${availability}: the scope statement is the tooltip and description, no separate line`, () => {
  const shown = render(panel({digest: digest(7, availability, true)}), locale);
  const expected = OLD_SCOPE[locale][availability](7);
  assert.equal(shown.mark.title, expected, 'tooltip equals the old statement');
  assert.deepEqual(shown.describedBy, ['ap-digest-review-scope'], 'aria-describedby is kept');
  const description = shown.byId('ap-digest-review-scope');
  assert.equal(description?.textContent, expected, 'description text equals the old statement');
  assert.equal(description?.hidden, true, 'hidden description, not a visible line');
  assert.equal(shown.visibleNote, null, 'no visible review line in this state');
});

for (const locale of LOCALES) test(`Mark reviewed ${locale}: the warning about earlier changes stays visible and describes the control too`, () => {
  const shown = render(panel({digest: digest(6, 'comparison', false)}), locale);
  assert.equal(shown.visibleNote?.textContent, WARNING[locale](6));
  assert.equal(shown.visibleNote?.id, 'ap-digest-review-note');
  assert.deepEqual(shown.describedBy, ['ap-digest-review-scope', 'ap-digest-review-note']);
  assert.equal(shown.mark.title, OLD_SCOPE[locale].comparison(6));
  assert.equal(shown.byId('ap-digest-review-scope')?.textContent, OLD_SCOPE[locale].comparison(6));
});

test('Mark reviewed: a reviewed digest keeps its reviewed-through line visible and an invalid target keeps its message', () => {
  const reviewed = render(panel({digest: digest(7, 'comparison', true), review: 'saved', reviewedThrough: 7}), 'en');
  assert.equal(reviewed.visibleNote?.textContent, 'Reviewed through revision 7 in this profile.');
  assert.deepEqual(reviewed.describedBy, ['ap-digest-review-note']);
  assert.equal(reviewed.mark.title, '');
  const invalid = render(panel({digest: {...digest(7, 'comparison', true), validTarget: false}}), 'en');
  assert.ok(invalid.visibleNote?.textContent);
  assert.deepEqual(invalid.describedBy, ['ap-digest-review-note']);
});

const troubleshooting = (locale: string) => {
  const claim = {open: true, busy: false, facts: null, observation: '', counts: null, copyState: 'idle', copySummary() {}, refresh() {}};
  const box: FakeElement = healthView.reportingHealthBlock(claim, locale);
  return box;
};

test('Troubleshooting opens with one sentence, then the controls and collapsed Advanced details', () => {
  const expected = {en: 'The summary contains no plan text or file paths.', ru: 'В сводке нет текста плана и путей к файлам.', 'zh-CN': '摘要不包含计划文本或文件路径。'};
  for (const locale of LOCALES) {
    const box = troubleshooting(locale);
    const intro = box.children[0];
    assert.equal(intro.tagName, 'P');
    assert.equal(intro.textContent, expected[locale]);
    assert.equal(intro.textContent.split(/[.。]/).filter(Boolean).length, 1, 'exactly one sentence');
    assert.ok(!/support request|поддержк|支持请求/.test(intro.textContent), 'the instruction sentence is gone');
    const ids = all(box).map(n => n.dataset.testid).filter(Boolean);
    assert.ok(ids.indexOf('reporting-support-copy') > -1 && ids.indexOf('reporting-health-refresh') > -1 && ids.includes('advanced-details'));
    const advanced = box.hook('advanced-details')!;
    assert.equal(advanced.tagName, 'DETAILS');
    assert.equal(advanced.getAttribute('open'), null, 'Advanced details stays collapsed');
  }
});

// Reporting health's Advanced details and everything under it (observation rows, explanations, the
// reused managed lifecycle and reach paragraphs, the support summary preview) must read exactly as
// before. Only the introduction above the controls changed, so it is the one node left out. The pins are
// sha-256 of the rendered lines, taken from the sources before this change (the disclosure's name in its own language).
const FACT_SETS = {
  configured: {service: 'observed', installation: 'managed-configured', loaded: 'unknown', capture: 'on', report: 'not-checked', scope: 'unknown', viewer: 'unknown', version: '1.2.3'},
  different: {service: 'observed', installation: 'legacy-unresolved', loaded: 'different-bytes', capture: 'off', report: 'not-checked', scope: 'unknown', viewer: 'unknown', version: '1.2.3'},
  matching: {service: 'unavailable', installation: 'invalid-binding', loaded: 'matching-observation', capture: 'on', report: 'not-checked', scope: 'unknown', viewer: 'unknown', version: '1.2.3'},
} as const;
const renderedHealth = (locale: string, facts: unknown) => {
  const claim = {open: true, busy: false, facts, observation: 'checked', counts: incompleteCounts.emptyCountFacts(), copyState: 'idle', copySummary() {}, refresh() {}};
  const box: FakeElement = healthView.reportingHealthBlock(claim, locale);
  const intro = box.children[0];
  // A kit button is one line with its label; the parts it is built from are not listed.
  return all(box).filter(n => n !== intro && !n.parentElement?.closest('button'))
    .map(n => [n.dataset.testid ?? n.tagName.toLowerCase(), n.getAttribute('aria-label') ?? '', n.tagName === 'BUTTON' ? n.textContent : n.ownText, n.value ?? ''].join('|')).join('\n');
};
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const HEALTH_PINS: Record<string, string> = {
  'en/configured': 'ce169a3c083efa3ccfd3e643843ab39de1864cbdd594bc27cfb2e92495cfb3c9',
  'en/different': 'f6fd02fa7ddaf2c194534ad1ddfe1fead9c2e80137efce01fd40aa0b8e6ccc16',
  'en/matching': '69619b9c8cd2fa4973d2d5645ba30a3e9964b2572e21306ffbbcf722ebcf07b2',
  'ru/configured': 'd3239142cf219f11701ab80b4c9a945615ff69387ac495b316439be1b0fdd510',
  'ru/different': 'babfade305b5ed81bd93a837b8aad429c2243effc3f9650aa45ecdf08149cef1',
  'ru/matching': '15071eb4ccf5ded476df95d30683c991d9233fe935cbfd38b8d03c03e1433559',
  'zh-CN/configured': 'd0b9b8c8028afb072c92d7894c2928abe6b29c5222f81bae4d5f49b75d1225b0',
  'zh-CN/different': '3cfa615853399a2f91682b374dd43eeb737bdfbd806d3cf44cd917e6dbd676fa',
  'zh-CN/matching': 'a8deeb4f6d0459bff58f569c3f3aeda94c63eeaf8510245708beb87fbe138ca6',
};
for (const locale of LOCALES) for (const [name, facts] of Object.entries(FACT_SETS)) test(`Reporting health ${locale}/${name}: everything below the introduction is unchanged`, () => {
  const text = renderedHealth(locale, facts);
  assert.ok(text.includes('reporting-support-preview') && text.includes('reporting-explanations'), 'the explanations and the support preview are rendered');
  assert.equal(sha(text), HEALTH_PINS[`${locale}/${name}`]);
});
