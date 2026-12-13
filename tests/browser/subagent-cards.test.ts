// Sub-agent cards over a small DOM double (docs/ui.md, Sub-agents): one card per sub-agent with one
// chip and one line, the quiet group for finished and unknown runs, and the opened card's facts.
// Rendered fit, focus and the accessibility tree are checked by subagent-activity-qa.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as i18n from '../../ui/shared/i18n.ts';
import * as format from '../../ui/shared/format.ts';
import { sessionFallback } from '../../ui/shared/live.ts';
import { EARLIER_STEP, entryChip, type Roster, type SubagentEntry, type SubagentChip } from '../../ui/shared/subagents.ts';

class Node {
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  children: (Node | string)[] = [];
  parent: Node | null = null;
  handlers = new Map<string, (event?: unknown) => void>();
  style = { setProperty() {} };
  classList = { add: (c: string) => { this.className += ` ${c}`; } };
  id = ''; type = ''; title = ''; hidden = false; tabIndex = 0; open = false; dateTime = '';
  tag: string;
  className: string;
  constructor(tag = 'div', className = '', text = '') { this.tag = tag; this.className = className; if (text) this.children.push(text); }
  append(...children: (Node | string)[]) { for (const n of children) { this.children.push(n); if (n instanceof Node) n.parent = this; } }
  prepend(...children: (Node | string)[]) { this.children.unshift(...children); for (const n of children) if (n instanceof Node) n.parent = this; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  getAttribute(key: string) { return this.attrs[key] ?? null; }
  addEventListener(name: string, fn: (event?: unknown) => void) { this.handlers.set(name, fn); }
  get textContent(): string { return this.children.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
  set textContent(text: string) { this.children = [text]; }
  get childElementCount() { return this.children.filter(n => n instanceof Node).length; }
  get elements() { return this.children.filter((n): n is Node => n instanceof Node); }
  matches(selector: string): boolean {
    return selector.split(',').some(s => {
      s = s.trim();
      const attr = /^\[data-([a-z-]+)(?:="([^"]*)")?\]$/.exec(s);
      if (attr) { const v = this.dataset[attr[1].replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())]; return attr[2] === undefined ? v !== undefined : v === attr[2]; }
      if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
      return s === this.tag;
    });
  }
  closest(selector: string): Node | null { return this.matches(selector) ? this : this.parent?.closest(selector) ?? null; }
  querySelector(selector: string): Node | null {
    for (const child of this.elements) { if (child.matches(selector)) return child; const found = child.querySelector(selector); if (found) return found; }
    return null;
  }
  querySelectorAll(selector: string): Node[] {
    const out: Node[] = [];
    for (const child of this.elements) { if (child.matches(selector)) out.push(child); out.push(...child.querySelectorAll(selector)); }
    return out;
  }
  hook(id: string) { return this.querySelector(`[data-testid="${id}"]`); }
  click() { this.handlers.get('click')?.(); }
}
const infos: { key: string; label: string; lines: unknown }[] = [];
const components = {
  el: (tag: string, cls = '', text = '') => new Node(tag, cls, text),
  testid: (node: Node, id: string) => { node.dataset.testid = id; return node; },
  info: (key: string, label: string, lines: unknown) => { infos.push({ key, label, lines }); const n = new Node('button', 'ap-info'); n.dataset.info = key; return n; },
  // The real age() writes the prefix and a relative age; the double keeps a fixed age word.
  age: (iso: string, _env: unknown, prefix = '') => { const t = new Node('time', '', `${prefix}AGE`); t.dataset.age = prefix; t.dateTime = iso; return t; },
};
const primitives = { icon: (name: string) => { const n = new Node('span', 'ap-icon'); n.dataset.icon = name; n.setAttribute('aria-hidden', 'true'); return n; }, warningLine: (text: string) => new Node('p', 'ap-warn', text) };
const document = { createElement: (tag: string) => new Node(tag), body: new Node('body'), addEventListener() {}, activeElement: null };
function load(roster: Partial<Roster> | null) {
  const exports: any = {};
  const source = ts.transpileModule(readFileSync(new URL('../../ui/shared/census-view.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const full = roster && { featured: [], earlier: [], earlierTotal: 0, summary: [], livePartial: false, recorded: true, soFar: false, hostTruncated: false, notes: [], canPage: false, ...roster };
  const modules: Record<string, unknown> = {
    './components.ts': components, './primitives.ts': primitives, './i18n.ts': i18n, './format.ts': format,
    './subagents.ts': { EARLIER_STEP, entryChip, rosterFor: () => full }, './overlay.ts': {}, './live.ts': { sessionFallback },
  };
  runInNewContext(source, { exports, document, HTMLElement: Node, Intl, Date, require: (name: string) => modules[name] ?? {} });
  return exports;
}

const NOW = Date.UTC(2026, 11, 9, 14, 32);
const MIN = 60_000;
const LIVE = new Set<SubagentChip>(['running', 'waiting', 'idle']);
const ran = (chip: SubagentChip, extra: Partial<SubagentEntry['ran']> = {}): SubagentEntry['ran'] => ({
  kind: chip === 'running' ? 'active' : chip === 'unconfirmed' ? 'unknown' : chip, chip,
  label: { waiting: 'Waiting for an answer', running: 'Running', failed: 'Failed: SyntheticFailure', interrupted: 'Interrupted: stopped by the user', finished: 'Finished', idle: 'Idle now; outcome unknown', unconfirmed: 'Launch requested; not confirmed yet', unknown: 'Outcome unknown' }[chip],
  time: { at: NOW - 5 * MIN, prefix: LIVE.has(chip) ? 'started ' : chip === 'unconfirmed' ? 'request sent ' : '', kind: LIVE.has(chip) ? 'start' : chip === 'unconfirmed' ? 'request' : 'end' },
  duration: chip === 'finished' || chip === 'failed' ? { ms: 3 * MIN, fromDispatch: false } : null, source: 'event', ...extra,
});
let serial = 0;
const entry = (chip: SubagentChip, extra: Partial<SubagentEntry> = {}): SubagentEntry => {
  const key = `run-${++serial}`;
  return { key, runId: key, sessionId: `S${serial}`, title: `Title ${serial}`, agent: 'explorer', depth: 1, parentTitle: null, ran: ran(chip), now: null,
    claimed: null, accepted: null, duringPlan: true, historical: false, openable: false, ...extra };
};
const view = (surface: 'panel' | 'page' = 'page', locale = 'en', extra: Record<string, unknown> = {}) => ({ surface, plan: { sourceId: 'source', id: 'plan-a' }, currentSession: null, env: { locale, now: NOW, openSession: () => {} }, runs: null, facts: { kind: 'complete' }, ...extra });
const board = (roster: Partial<Roster>, locale = 'en', extra: Record<string, unknown> = {}) => load(roster).subagentLine(view('page', locale, extra)) as Node;
const cardsOf = (section: Node) => section.querySelector('.ap-sub-cards')?.elements ?? [];
const groupOf = (section: Node) => section.hook('observed-more');
const plain = (s: string) => s.replace(/ /g, ' ');
const summaryOf = (card: Node) => card.querySelector('summary')!;

test('one card per sub-agent: state order, the quiet group follows the count, running again stays a card', () => {
  const waiting = entry('waiting', { runId: null, key: 'host-W' });
  const failed = entry('failed'), running = entry('running'), idle = entry('idle'), interrupted = entry('interrupted');
  const hostUnknown = entry('unknown', { runId: null, key: 'host-U', ran: ran('unknown', { label: 'State unknown', time: null }) });
  const finished = entry('finished'), unconfirmed = entry('unconfirmed'), unknown = entry('unknown');
  const again = entry('finished', { now: { kind: 'active', label: 'Running' } });
  const waitingAgain = entry('finished', { now: { kind: 'waiting', label: 'Waiting for permission' } });
  const pagedFailed = entry('failed');
  const section = board({ featured: [running, again, hostUnknown, finished, waiting], earlier: [interrupted, unknown, idle, failed, unconfirmed, waitingAgain, pagedFailed], earlierTotal: 7,
    summary: [{ kind: 'running', count: 2, partial: false, text: '2 running' }, { kind: 'finished', count: 1, partial: false, text: '1 finished' }, { kind: 'unknown', count: 2, partial: false, text: '2 unknown' }] });
  assert.deepEqual(cardsOf(section).map(c => c.dataset.testid), [waiting, waitingAgain, failed, pagedFailed, running, again, idle, interrupted, hostUnknown].map(e => `subagent-row-${e.key}`),
    'waiting, failed, running, idle, interrupted, then host-only unknown; within a state the existing order');
  assert.deepEqual(cardsOf(section).map(c => c.dataset.chip), ['waiting', 'waiting', 'failed', 'failed', 'running', 'running', 'idle', 'interrupted', 'unknown']);
  const group = groupOf(section)!;
  assert.equal(group.tag, 'details');
  assert.deepEqual(group.querySelector('.ap-sub-quiet')!.elements.map(c => c.dataset.testid), [finished, unknown, unconfirmed].map(e => `subagent-row-${e.key}`));
  assert.equal(group.querySelector('.ap-sub-quiet')!.getAttribute('aria-label'), 'Finished and unknown sub-agents');
  const againCard = cardsOf(section).find(c => c.dataset.testid === `subagent-row-${again.key}`)!;
  assert.deepEqual([againCard.dataset.ran, againCard.dataset.now], ['finished', 'active'], 'the recorded run is unchanged');
  assert.equal(section.querySelector('.ap-sub-cards')!.getAttribute('aria-label'), null, 'the section already names the list');
  // The count line is unchanged: it leads with running; finished and unknown sit on the group's summary.
  assert.equal(section.hook('subagent-count')!.textContent, '2 running');
  const more = group.querySelector('summary')!.hook('subagent-count-more')!;
  assert.equal(more.tag, 'span', 'phrasing content inside the summary');
  assert.deepEqual(more.elements.map(p => [p.dataset.kind, p.textContent]), [['finished', '1 finished'], ['unknown', '2 unknown']]);
});

test('chip words for every chip in English, Russian and Simplified Chinese', () => {
  const words: Record<string, Record<SubagentChip, string>> = {
    en: { waiting: 'Waiting for you', running: 'Running', failed: 'Failed', interrupted: 'Interrupted', finished: 'Finished', unknown: 'Unknown', idle: 'Idle', unconfirmed: 'Not confirmed' },
    ru: { waiting: 'Ждёт вас', running: 'Выполняется', failed: 'Ошибка', interrupted: 'Прерван', finished: 'Завершён', unknown: 'Неизвестно', idle: 'Бездействует', unconfirmed: 'Не подтверждён' },
    'zh-CN': { waiting: '等待你处理', running: '运行中', failed: '失败', interrupted: '已中断', finished: '已结束', unknown: '未知', idle: '空闲', unconfirmed: '未确认' },
  };
  for (const [locale, table] of Object.entries(words)) for (const [chip, word] of Object.entries(table) as [SubagentChip, string][]) {
    const e = entry(chip, chip === 'unknown' ? { runId: null, key: `host-${serial}` } : {});
    const section = board({ featured: [e] }, locale);
    const node = section.hook(`subagent-row-${e.key}`)!.querySelector('.ap-sub-chip')!;
    assert.equal(node.dataset.state, chip, `${locale} ${chip}`);
    assert.equal(node.textContent.replace(/(, |，)$/, ''), word, `${locale} ${chip}`);
    assert.equal(node.querySelector('.ap-obs-mark')!.getAttribute('aria-hidden'), 'true', 'the mark is decorative');
  }
});

test('collapsed card: title, chip, then one line "from {parent} · agent · time" read as comma-separated parts', () => {
  const e = entry('waiting', { title: 'Check edge cases', parentTitle: 'Research helper', agent: 'general', depth: 2 });
  const card = board({ featured: [e] }).hook(`subagent-row-${e.key}`)!;
  assert.equal(card.getAttribute('aria-level'), '2', 'the nesting level stays');
  const details = card.hook(`subagent-toggle-${e.key}`)!;
  assert.equal(details.tag, 'details');
  const summary = summaryOf(card);
  assert.deepEqual([summary.elements[0].dataset.icon, summary.elements[0].getAttribute('aria-hidden')], ['chevron-down', 'true'], 'a decorative chevron first');
  assert.equal(plain(summary.textContent), 'Check edge cases, Waiting for you, from Research helper · general · started AGE');
  // Separators trail their item, so a wrapped line never starts with one.
  for (const item of summary.querySelectorAll('.ap-sub-meta-item')) assert.doesNotMatch(item.textContent, /^\s*·/);
  assert.equal(card.querySelector('.ap-sub-card-body')!.parent, details, 'the facts wait inside the disclosure');
  assert.equal(card.querySelector('.ap-sub-card-title')!.children[0], 'Check edge cases', 'the whole title is in the DOM (the clamp is visual only)');
  // No line at all when it would be empty (a host-only row without agent or time).
  const bare = entry('running', { runId: null, key: 'host-bare', title: 'Bare', agent: null, ran: ran('running', { time: null, source: 'host' }) });
  const bareSummary = summaryOf(board({ featured: [bare] }).hook('subagent-row-host-bare')!);
  assert.equal(bareSummary.querySelector('.ap-sub-card-meta'), null);
  assert.equal(plain(bareSummary.textContent), 'Bare, Running');
  // The spoken commas end the title's and the chip word's own inline text (a browser pads separate
  // grid or flex parts of a name with spaces); the chip gets none when no line follows it.
  assert.equal(summary.querySelector('.ap-sub-card-title')!.querySelector('.ap-sub-sr-comma')!.textContent, ', ');
  assert.equal(summary.querySelector('.ap-sub-chip-word')!.querySelector('.ap-sub-sr-comma')!.textContent, ', ');
  assert.equal(bareSummary.querySelector('.ap-sub-chip')!.querySelector('.ap-sub-sr-comma'), null);
});

test('one time per card, worded by its source; none for the host\'s current word or a host-only row', () => {
  const time = (e: SubagentEntry, locale = 'en') => summaryOf(board({ featured: [e] }, locale).hook(`subagent-row-${e.key}`)!).querySelector('time');
  assert.equal(time(entry('running'))!.textContent, 'started AGE');
  assert.equal(time(entry('unconfirmed'))!.textContent, 'request sent AGE');
  assert.equal(time(entry('finished'))!.textContent, 'AGE', 'a recorded end: the bare age');
  const updated = entry('unknown', { historical: true, ran: ran('unknown', { time: { at: NOW - 2 * 1440 * MIN, prefix: 'last updated ', kind: 'update' } }) });
  assert.equal(time(updated)!.textContent, 'updated AGE', 'English drops "last" on the collapsed line');
  assert.equal(time({ ...updated, key: 'u-ru' }, 'ru')!.textContent, 'обновлён AGE');
  assert.equal(time({ ...updated, key: 'u-zh' }, 'zh-CN')!.textContent, '上次更新于 AGE');
  assert.equal(time({ ...entry('running'), key: 's-ru' }, 'ru')!.textContent, 'начат AGE');
  assert.equal(time({ ...entry('running'), key: 's-zh' }, 'zh-CN')!.textContent, '开始于 AGE');
  assert.equal(time(entry('finished', { now: { kind: 'active', label: 'Running' } })), null, 'running again: no time');
  assert.equal(time(entry('finished', { now: { kind: 'waiting', label: 'Waiting for permission' } })), null, 'waiting again: no time');
  assert.equal(time(entry('running', { runId: null, key: 'host-x', ran: ran('running', { time: null, source: 'host' }) })), null, 'host-only: no time');
  // The not-seen qualifier follows the time and keeps its note and name.
  const absent = entry('running', { ran: ran('running', { notSeen: true }) });
  const meta = summaryOf(board({ featured: [absent] }).hook(`subagent-row-${absent.key}`)!).querySelector('.ap-sub-card-meta')!;
  const note = meta.hook('subagent-not-seen')!;
  assert.deepEqual([note.getAttribute('role'), note.getAttribute('aria-label')], ['note', 'not seen in OpenChamber now']);
  assert.match(plain(meta.textContent), /started AGE · not seen in OpenChamber now$/);
});

test('opened card: Run, Says and Task with clock times, one bordered Open, no repeated agent or parent', () => {
  const e = entry('finished', { title: '<b>Review</b> the release note', agent: 'reviewer', parentTitle: 'Coordinator', depth: 2, openable: true,
    ran: ran('finished', { time: { at: NOW - 9 * MIN, prefix: '', kind: 'end' }, duration: { ms: 3 * MIN, fromDispatch: false } }),
    claimed: { oid: 'h', outcome: 'done', summary: 'Reviewed the note; two <i>wording</i> fixes remain', reportedAt: NOW - 9 * MIN, sessionId: 'S', association: 'execution' },
    accepted: { tasks: [{ id: 't', title: 'Review the release note', status: 'blocked' }], omitted: 0 } });
  const opened: string[] = [];
  const section = board({ featured: [e] }, 'en', { env: { locale: 'en', now: NOW, openSession: (id: string) => opened.push(id) } });
  const card = section.querySelector('.ap-sub-quiet')!.hook(`subagent-row-${e.key}`)!;
  const body = card.querySelector('.ap-sub-card-body')!;
  const facts = body.querySelector('dl')!;
  assert.deepEqual(facts.elements.map(f => f.dataset.fact), ['ran', 'claimed', 'accepted']);
  assert.deepEqual(facts.elements.map(f => f.querySelector('dt')!.textContent), ['Run', 'Says', 'Task']);
  const value = (fact: string) => plain(facts.querySelector(`[data-fact="${fact}"]`)!.querySelector('dd')!.textContent);
  assert.match(value('ran'), /^Finished · \d{1,2}:\d{2}\s?[AP]M · took 3 min$/);
  assert.match(value('claimed'), /^done Reviewed the note; two <i>wording<\/i> fixes remain · \d{1,2}:\d{2}\s?[AP]M$/);
  assert.equal(value('accepted'), 'Blocked: Review the release note', 'a finished run with a blocked task: in the group, Task says Blocked');
  // Clock times are plain <time> elements: the label ticker (time[data-age]) never rewrites them.
  const clocks = facts.querySelectorAll('time');
  assert.equal(clocks.length, 2);
  for (const t of clocks) assert.equal(t.dataset.age, undefined);
  assert.doesNotMatch(body.textContent, /reviewer|Coordinator|requested during this plan|started by|Task state|Sub-agent/);
  const open = body.hook(`open-observed-${e.sessionId}`)!;
  assert.equal(open.tag, 'button');
  assert.equal(open.getAttribute('aria-label'), 'Open session <b>Review</b> the release note');
  assert.match(open.className, /ap-sub-open/);
  open.click();
  assert.deepEqual(opened, [e.sessionId]);
  // Literal text: the title and handoff stay text, never markup.
  assert.equal(card.querySelector('.ap-sub-card-title')!.children[0], '<b>Review</b> the release note');
  assert.equal(card.querySelector('q')!.children[0], 'Reviewed the note; two <i>wording</i> fixes remain');
});

test('Run words: launch, history, running again; Says qualifier; Task status alone and several tasks', () => {
  const value = (e: SubagentEntry, fact: string, locale = 'en') => {
    const f = board({ featured: [e] }, locale).hook(`subagent-row-${e.key}`)!.querySelector(`[data-fact="${fact}"]`);
    return f ? plain(f.querySelector('dd')!.textContent) : null;
  };
  assert.match(value(entry('running'), 'ran')!, /^Running · started \d{1,2}:\d{2}\s?[AP]M$/);
  assert.match(value(entry('unconfirmed'), 'ran')!, /^Launch requested; not confirmed yet · request sent \d{1,2}:\d{2}\s?[AP]M$/);
  const history = entry('unknown', { historical: true, ran: ran('unknown', { source: 'history', time: { at: NOW - 2 * 1440 * MIN, prefix: 'last updated ', kind: 'update' } }) });
  assert.match(value(history, 'ran')!, /^Outcome unknown · from session history · last updated [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M$/, 'the date is added when not today');
  const again = entry('finished', { now: { kind: 'active', label: 'Running' } });
  const run = board({ featured: [again] }).hook(`subagent-row-${again.key}`)!.querySelector('[data-fact="ran"]')!;
  assert.ok(run.querySelector('br'), '"Running again now" stays a second line');
  assert.match(plain(run.textContent), /Running again now$/);
  const unmatched = entry('finished', { claimed: { oid: 'h', outcome: 'partial', summary: 'Half', reportedAt: NOW - MIN, sessionId: 'S', association: 'session-only' } });
  assert.match(value(unmatched, 'claimed')!, /^partly done Half · \d{1,2}:\d{2}\s?[AP]M · not matched to one run$/);
  const untitled = entry('running', { accepted: { tasks: [{ id: 't', title: null, status: 'working' }], omitted: 0 } });
  assert.equal(value(untitled, 'accepted'), 'In progress', 'a task with no title: the status alone');
  assert.equal(value({ ...untitled, key: 'ru-1' }, 'accepted', 'ru'), 'В работе');
  const titled = entry('running', { accepted: { tasks: [{ id: 't', title: 'Check edge cases', status: 'working' }], omitted: 0 } });
  assert.equal(value({ ...titled, key: 'ru-2' }, 'accepted', 'ru'), 'В работе: Check edge cases');
  assert.equal(value({ ...titled, key: 'zh-2' }, 'accepted', 'zh-CN'), '进行中：Check edge cases');
  const many = entry('running', { accepted: { tasks: [{ id: 'a', title: 'A', status: 'done' }, { id: 'b', title: 'B', status: 'working' }], omitted: 0 } });
  assert.equal(value(many, 'accepted'), '2 tasks: 1 done, 1 in progress');
  assert.equal(value(entry('running'), 'claimed'), null, 'no Says without a handoff, no filler');
  assert.equal(value(entry('running'), 'accepted'), null);
});

test('Russian Open session uses one inflected noun for a generated title and preserves literal titles', () => {
  const untitled = entry('running', { sessionId: 'untitled-agent-a1b2', title: 'Сессия …t-a1b2', titleSuffix: '…t-a1b2', openable: true });
  const named = entry('running', { title: 'Сессия проверки', openable: true });
  const section = board({ featured: [untitled, named] }, 'ru');
  assert.equal(section.hook(`open-observed-${untitled.sessionId}`)?.getAttribute('aria-label'), 'Открыть сессию …t-a1b2');
  assert.equal(section.hook(`open-observed-${named.sessionId}`)?.getAttribute('aria-label'), 'Открыть сессию Сессия проверки');
});

test('generated session names are not prefixed with a second noun in English or Chinese', () => {
  for (const [locale, title, name] of [['en', 'Session …t-a1b2', 'Open session …t-a1b2'], ['zh-CN', '会话 …t-a1b2', '打开会话 …t-a1b2']] as const) {
    const child = entry('running', { title, titleSuffix: '…t-a1b2', openable: true });
    assert.equal(board({ featured: [child] }, locale).hook(`open-observed-${child.sessionId}`)?.getAttribute('aria-label'), name);
  }
});

test('Russian sub-agent lineage uses the genitive for titled and untitled parents', () => {
  const named = entry('running', { parentTitle: 'Проверка отчёта', depth: 2 });
  const untitled = entry('running', { parentTitle: 'Сессия …t-a1b2', parentTitleSuffix: '…t-a1b2', depth: 2 });
  const section = board({ featured: [named, untitled] }, 'ru');
  const parent = (child: SubagentEntry) => section.hook(`subagent-row-${child.key}`)?.querySelector('.ap-sub-from')?.textContent;
  assert.equal(parent(named), 'из сессии Проверка отчёта');
  assert.equal(parent(untitled), 'из сессии …t-a1b2');
});

test('no-link line only with neither a recorded association nor a reported task; the ⓘ says the rest once', () => {
  const line = (e: SubagentEntry) => board({ featured: [e] }).hook(`subagent-row-${e.key}`)!.hook('subagent-no-link');
  const unlinked = line(entry('finished', { duringPlan: false }))!;
  assert.equal(unlinked.textContent, 'No link to this plan recorded');
  assert.ok(unlinked.parent!.className.includes('ap-sub-card-body'), 'a plain line after the facts, not a fourth fact');
  assert.equal(line(entry('finished', { duringPlan: true })), null);
  assert.equal(line(entry('finished', { duringPlan: false, historical: true })), null, 'session history says so in Run');
  assert.equal(line(entry('running', { duringPlan: false, accepted: { tasks: [{ id: 't', title: 'T', status: 'working' }], omitted: 0 } })), null, 'a reported task is the recorded link');
  assert.ok(line(entry('running', { runId: null, key: 'host-free', duringPlan: false, ran: ran('running', { time: null }) })), 'a host-only row without tasks');
  // Task facts not read in full (loading, failed, a revision behind): a missing Task fact proves nothing.
  const lineWith = (e: SubagentEntry, facts: unknown) => board({ featured: [e] }, 'en', { facts }).hook(`subagent-row-${e.key}`)!.hook('subagent-no-link');
  for (const facts of [{ kind: 'unknown' }, { kind: 'loading' }, null])
    assert.equal(lineWith(entry('running', { runId: null, key: 'host-lag', duringPlan: false, ran: ran('running', { time: null }) }), facts), null, `facts ${JSON.stringify(facts)}: no line`);
  // An older run of a child: its task facts sit on the child's latest run, so this row cannot tell.
  assert.equal(line(entry('finished', { duringPlan: false, tasksElsewhere: true })), null, 'a non-latest run');
  infos.length = 0;
  board({ featured: [entry('running')] });
  assert.deepEqual([...infos.find(i => i.key === 'subagent-records')!.lines as string[]], [
    'OpenChamber tracks runs, not task completion.',
    'A sub-agent’s “says done” is its own account; the task’s state is separate.',
    'Running describes sessions, while In progress describes tasks.',
    'Unless marked otherwise, each sub-agent here was requested during this plan or reports a task of it.',
  ]);
  for (const [locale, sentence] of [['ru', 'Если не указано иное, каждый субагент здесь запрошен во время этого плана или сообщает о его задаче.'], ['zh-CN', '除非另有标注，这里的每个子智能体都是在此计划期间请求启动的，或报告了此计划中的任务。']]) {
    infos.length = 0; board({ featured: [entry('running')] }, locale);
    assert.equal((infos.find(i => i.key === 'subagent-records')!.lines as string[])[3], sentence);
  }
});

test('the group: "Show more" without counts, present with rows or a pager, the pager its last control', () => {
  let paged = 0;
  const runs = { paging: false, continuation: false, shown: 0, showMore: () => { paged++; } };
  const section = board({ featured: [entry('running')], earlier: [], earlierTotal: 3, canPage: true, summary: [{ kind: 'running', count: 1, partial: false, text: '1 running' }, { kind: 'failed', count: 3, partial: false, text: '3 failed' }] }, 'en', { runs });
  const group = groupOf(section)!;
  assert.equal(group.querySelector('summary')!.textContent, 'Show more', 'only a pager: the existing words');
  assert.equal(group.hook('subagent-count-more'), null);
  assert.equal(group.querySelector('.ap-sub-quiet'), null, 'no empty list');
  const last = group.elements.at(-1)!;
  assert.deepEqual([last.dataset.testid, last.textContent], ['subagent-more', 'Show 3 more']);
  last.click(); assert.equal(paged, 1);
  // A failed run paged in is a card, not a group row; with no rows and no pager there is no group.
  const failed = entry('failed');
  const later = board({ featured: [entry('running')], earlier: [failed], earlierTotal: 1, summary: [{ kind: 'failed', count: 1, partial: false, text: '1 failed' }] });
  assert.ok(cardsOf(later).some(c => c.dataset.testid === `subagent-row-${failed.key}`));
  assert.equal(groupOf(later), null);
  // Finished counts stay on the count line only when there is no group to hold them.
  const noGroup = board({ featured: [entry('running')], summary: [{ kind: 'running', count: 1, partial: false, text: '1 running' }, { kind: 'finished', count: 2, partial: true, text: '2+ finished' }] });
  assert.equal(groupOf(noGroup), null);
  assert.equal(noGroup.hook('subagent-count')!.textContent, '1 running2+ finished');
});

test('the full section draws the same cards and group', () => {
  const census = load({ featured: [entry('waiting'), entry('finished')], summary: [{ kind: 'waiting', count: 1, partial: false, text: '1 waiting for you' }, { kind: 'finished', count: 1, partial: false, text: '1 finished' }] });
  const section = census.subagentsBlock(view('panel')) as Node;
  assert.equal(cardsOf(section).length, 1);
  assert.equal(groupOf(section)!.querySelector('.ap-sub-quiet')!.elements.length, 1);
});
