// Troubleshooting's one-sentence introduction (slim-progress-surfaces 8.2) and the Mark reviewed scope
// statement as the control's tooltip and accessible description (8.3), rendered from the real sources.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as changeDigest from '../../ui/shared/change-digest.ts';
import * as format from '../../ui/shared/format.ts';
import * as model from '../../ui/shared/model.ts';
import * as i18n from '../../ui/shared/i18n.ts';
import * as managedCopy from '../../ui/shared/managed-copy.ts';

class Node {
  tag: string; text: string; id = ''; title = ''; hidden = false; className: string;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; attrs: Record<string, string> = {}; children: Node[] = []; listeners: Record<string, Array<(e: unknown) => void>> = {};
  constructor(tag: string, className = '', text = '') { this.tag = tag; this.className = className; this.text = text; }
  append(...nodes: Array<Node | string>) { this.children.push(...nodes.map(n => typeof n === 'string' ? new Node('#text', '', n) : n)); }
  get childNodes() { return this.children; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  getAttribute(key: string) { return this.attrs[key] ?? null; }
  addEventListener(type: string, fn: (e: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  querySelector(tag: string): Node | null { return this.children.find(n => n.tag === tag) ?? this.children.map(n => n.querySelector(tag)).find(Boolean) ?? null; }
  all(): Node[] { return [this, ...this.children.flatMap(n => n.all())]; }
  set textContent(value: string) { this.text = value; this.children = []; }
  get textContent(): string { return this.text + this.children.map(n => n.textContent).join(''); }
}
const el = (tag: string, className = '', text = '') => new Node(tag, className, text);
const testid = (node: Node, id: string) => { node.dataset.testid = id; return node; };

function load(file: string, requires: Record<string, unknown>) {
  const exports: Record<string, any> = {};
  const code = ts.transpileModule(readFileSync(new URL(`../../ui/shared/${file}`, import.meta.url), 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  runInNewContext(code, {exports, document: {createTextNode: (t: string) => new Node('#text', '', t)}, require: (name: string) => {
    if (name in requires) return requires[name];
    throw new Error(`Unexpected render dependency: ${name}`);
  }});
  return exports;
}

const digestView = load('change-digest-view.ts', {
  '@openchamber/sdk/ui': {
    mountButton: (holder: Node, o: {label: string}) => holder.append(el('button', '', o.label)),
    mountSpinner: (holder: Node) => holder.append(el('span')),
  },
  './change-digest.ts': changeDigest, './format.ts': format, './model.ts': model, './i18n.ts': i18n,
  './components.ts': {age: () => el('span'), el, failureCopy: () => '', glyph: () => el('span'), testid},
  './history-map-reading.ts': {},
});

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
  const root: Node = digestView.digestBlock(p, {locale}, () => {});
  const all = root.all();
  const mark = all.find(n => n.dataset.testid === 'digest-mark-reviewed') as Node;
  const describedBy = (mark.attrs['aria-describedby'] ?? '').split(/\s+/).filter(Boolean);
  const byId = (id: string) => all.find(n => n.id === id);
  return {root, mark, all, describedBy, visibleNote: all.find(n => n.dataset.testid === 'digest-review-note'), scope: all.find(n => n.dataset.testid === 'digest-review-scope'), byId};
}

// The statement as it read before this change, per state and language.
const OLD_SCOPE = {
  en: {initial: (to: number) => `Marks revision ${to} reviewed in this browser profile and account only. Nothing in the plan changes.`, comparison: (to: number) => `Marks revision ${to} reviewed in this browser profile and account only, not on other devices.`},
  ru: {initial: (to: number) => `Отмечает ревизию ${to} просмотренной только в этом профиле браузера и аккаунте. План не меняется.`, comparison: (to: number) => `Отмечает ревизию ${to} просмотренной только в этом профиле браузера и аккаунте, не на других устройствах.`},
  'zh-CN': {initial: (to: number) => `仅在此浏览器配置文件和账户中将修订 ${to} 标记为已审阅。计划不会改变。`, comparison: (to: number) => `仅在此浏览器配置文件和账户中将修订 ${to} 标记为已审阅，其他设备不受影响。`},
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
  assert.equal(description?.text, expected, 'description text equals the old statement');
  assert.equal(description?.hidden, true, 'hidden description, not a visible line');
  assert.equal(shown.visibleNote, undefined, 'no visible review line in this state');
});

for (const locale of LOCALES) test(`Mark reviewed ${locale}: the warning about earlier changes stays visible and describes the control too`, () => {
  const shown = render(panel({digest: digest(6, 'comparison', false)}), locale);
  assert.equal(shown.visibleNote?.text, WARNING[locale](6));
  assert.equal(shown.visibleNote?.id, 'ap-digest-review-note');
  assert.deepEqual(shown.describedBy, ['ap-digest-review-scope', 'ap-digest-review-note']);
  assert.equal(shown.mark.title, OLD_SCOPE[locale].comparison(6));
  assert.equal(shown.byId('ap-digest-review-scope')?.text, OLD_SCOPE[locale].comparison(6));
});

test('Mark reviewed: a reviewed digest keeps its reviewed-through line visible and an invalid target keeps its message', () => {
  const reviewed = render(panel({digest: digest(7, 'comparison', true), review: 'saved', reviewedThrough: 7}), 'en');
  assert.equal(reviewed.visibleNote?.text, 'Reviewed through revision 7 in this profile.');
  assert.deepEqual(reviewed.describedBy, ['ap-digest-review-note']);
  assert.equal(reviewed.mark.title, '');
  const invalid = render(panel({digest: {...digest(7, 'comparison', true), validTarget: false}}), 'en');
  assert.ok(invalid.visibleNote?.text);
  assert.deepEqual(invalid.describedBy, ['ap-digest-review-note']);
});

const troubleshooting = (locale: string) => {
  const view = load('reporting-health-view.ts', {
    './components.ts': {button: (parent: Node, id: string, label: string) => { const h = testid(el('span'), id); h.append(el('button', '', label)); parent.append(h); return h; }, el, shellCopy: () => ({advanced: 'Advanced details'}), testid},
    './reporting-health.ts': {countSupportLines: () => [], reportingCopyText: () => '', supportSummary: () => ''},
    './incomplete-counts.ts': {emptyCountFacts: () => ({})},
    './i18n.ts': i18n, './managed-copy.ts': managedCopy,
  });
  const claim = {open: true, busy: false, facts: null, observation: '', counts: null, copyState: 'idle', copySummary() {}, refresh() {}};
  const box: Node = view.reportingHealthBlock(claim, locale);
  return box;
};

test('Troubleshooting opens with one sentence, then the controls and collapsed Advanced details', () => {
  const expected = {en: 'The summary contains no plan text or file paths.', ru: 'В сводке нет текста плана и путей к файлам.', 'zh-CN': '摘要不包含计划文本或文件路径。'};
  for (const locale of LOCALES) {
    const box = troubleshooting(locale);
    const intro = box.children[0];
    assert.equal(intro.tag, 'p');
    assert.equal(intro.text, expected[locale]);
    assert.equal(intro.text.split(/[.。]/).filter(Boolean).length, 1, 'exactly one sentence');
    assert.ok(!/support request|поддержк|支持请求/.test(intro.text), 'the instruction sentence is gone');
    const ids = box.all().map(n => n.dataset.testid).filter(Boolean);
    assert.ok(ids.indexOf('reporting-support-copy') > -1 && ids.indexOf('reporting-health-refresh') > -1 && ids.includes('advanced-details'));
    const advanced = box.all().find(n => n.dataset.testid === 'advanced-details') as Node;
    assert.equal(advanced.tag, 'details');
    assert.equal(advanced.attrs.open, undefined, 'Advanced details stays collapsed');
  }
});
