// The detail of a plan kept in files: the same header as the other tools' plans, then Map, List and Document. The words say what
// the file says and nothing about work that may be running (project-plans-model.ts).
import type { SelectOption } from '@openchamber/sdk/ui';
import type { ProjectPlanItem } from '../../shared/project-plans.ts';
import { button, el, markLineStarts, testid } from './components.ts';
import { DraftRow } from './compose-draft.ts';
import type { SuppliedMapCard, SuppliedMapModel, SuppliedMapRenderer } from './dependency-map-supplied.ts';
import { recovers } from './focus-handoff.ts';
import { formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { loadingBlock } from './notices.ts';
import { surfaceViewSwitch } from './plan-header.ts';
import { TOOL_NAMES } from './planning-tools.ts';
import { icon, statusMark } from './primitives.ts';
import { colon, listOf, psay, readFailureText, sentences } from './project-plans-copy.ts';
import { itemDraft, planDraft, type PlanDraft } from './project-plans-draft.ts';
import type { FilePlanSlot, FilePlanState } from './project-plans-files.ts';
import { cleanName, documentName, fullName, gapText, isUntracked, itemGroups, markOfItem, marksLine, openWaits, planWord, stateText, stepsTracked, unreadGaps, waitsLine, wordStatus, type FilePlan, type FilePlanView, type ItemGroup } from './project-plans-model.ts';
import { busyLine, documentPane, documentText, factList, failedLine, linkButton, linkSection, note, openingRow, ownAge, planHead, readingLine, type LinkLine } from './project-plans-parts.ts';
import { info } from './reading-ui.ts';

let renderer: SuppliedMapRenderer | null = null;
/** The rail and the board register the map they draw, so Work Status carries no map code. */
export function registerFilePlanMap(next: SuppliedMapRenderer): void { renderer = next; }

const VIEWS: readonly FilePlanView[] = ['map', 'list', 'document'];
/** Until the reader chooses: the map when the plan has one to show, else the list. */
const viewOf = (state: FilePlanState): FilePlanView => state.view ?? (state.plan?.linked ? 'map' : 'list');
/** Opened parts per plan (About, finished groups), while the plan is open. */
const openParts = new Set<string>();
const planRow = new DraftRow('tool-plan-draft'), itemRow = new DraftRow('tool-item-draft');

function draftBox(row: DraftRow, id: string, key: string, draft: PlanDraft, label: string, slot: FilePlanSlot): HTMLElement | null {
  if (!draft) { row.forget(); return null; }
  const box = testid(el('div', 'ap-drafts'), id);
  if ('why' in draft) { row.forget(); box.append(testid(el('p', 'ap-note ap-draft-why', draft.why), `${id}-none`)); return box; }
  row.render(box, key, slot.locale, slot.calls, [{ id: `${id}-prompt`, label, text: draft.text }]);
  return box;
}
function fold(id: string, key: string, open: boolean, title: string, body: () => (HTMLElement | null)[]): HTMLElement {
  const box = testid(el('details', 'ap-fold ap-tp-fold'), id), summary = testid(el('summary', 'ap-pgroup-h'), `${id}-toggle`);
  box.open = open;
  summary.append(icon('chevron-down'), el('span', '', title));
  box.append(summary, ...body().filter((part): part is HTMLElement => part !== null));
  box.addEventListener('toggle', () => { if (box.open) openParts.add(key); else openParts.delete(key); });
  return box;
}

// ---------------------------------------------------------------------------------------------
// The header
// ---------------------------------------------------------------------------------------------

function about(slot: FilePlanSlot, plan: FilePlan): HTMLElement {
  const { locale, state } = slot, r = plan.reading, tool = TOOL_NAMES[r.id.tool], key = `${state.key}|about`;
  const work = r.work === null ? null : r.work === 'active' ? psay('wordStarted', locale) : r.work === 'paused' ? psay('wordPaused', locale) : r.work === 'completed' ? psay('wordCompleted', locale) : r.work === 'abandoned' ? psay('wordAbandoned', locale) : null;
  const recorded = listOf([r.current ? psay('wordCurrent', locale) : '', work ?? ''].filter(Boolean), locale);
  const verified = r.verification === null ? null : psay(({ passed: 'verifiedPassed', gaps: 'wordGaps', person: 'wordPerson', other: 'verifiedOther', none: 'verifiedNone' } as const)[r.verification], locale);
  return fold('tool-plan-about', key, openParts.has(key), psay('about', locale), () => [factList([
    [psay('factGoal', locale), r.goal && cleanName(r.goal, 1024)],
    [psay(/\.md$/i.test(r.id.path) ? 'factFile' : 'factFolder', locale), cleanName(r.id.path, 512)],
    [psay('factDependsOn', locale), r.dependsOn && cleanName(r.dependsOn, 1024)],
    [psay('factVerification', locale), verified],
    [psay('factWork', locale, { tool }), recorded || null],
    [psay('factSessions', locale, { tool }), r.sessions.length ? listOf(r.sessions.map(id => cleanName(id)), locale) : null],
  ])]);
}

function header(slot: FilePlanSlot): HTMLElement {
  const { locale, state, frame, calls } = slot, { plan, read } = state, r = plan?.reading ?? null;
  const word = r && planWord(r, locale), counts = r && r.counts.total > 0 && !isUntracked(r) ? testid(el('span', 'ap-meta ap-tp-head-count'), 'tool-plan-counts') : null;
  counts?.append(el('span', '', psay('countDone', locale, { d: r!.counts.done, t: r!.counts.total })), ...r!.counts.stopped ? [el('span', '', psay('stoppedCount', locale, { n: r!.counts.stopped }))] : []);
  if (counts) markLineStarts(counts);
  const head = planHead({
    id: 'tool-plan-header', frame, title: { id: 'tool-plan-name', text: state.title },
    chip: r && word ? { id: 'tool-plan-word', word, status: wordStatus(r) } : null, counts,
  }, locale);
  if (frame.placement !== 'board') head.append(readingLine({ id: 'tool-plan-reading', before: [el('span', '', TOOL_NAMES[state.id.tool])], at: state.planAt, busy: read.busy, refresh: { id: 'tool-plan-refresh', run: calls.refresh }, all: frame.all }, locale));
  else { const age = ownAge('tool-plan-reading', state.planAt, frame, locale); if (age) head.append(age); }
  if (read.failed) head.append(note('tool-plan-problem', readFailureText(read.failed, 'plan', locale)));
  if (state.gone) head.append(note('tool-plan-gone', psay('planGone', locale)));
  if (state.lost) head.append(note('tool-plan-selection-gone', psay('selectedGone', locale)));
  if (!plan) { if (read.busy && !state.gone) head.append(loadingBlock(locale)); return head; }
  if (!r!.complete || r!.gaps.length) {
    const line = note('tool-plan-incomplete', psay('incomplete', locale)), files = unreadGaps(r!.gaps);
    if (files.length) line.append(' ', info(`tool-plan-incomplete|${state.key}`, psay('notRead', locale, { n: files.length }), [psay('notRead', locale, { n: files.length }), ...files.map(gap => gapText(gap, locale))]));
    head.append(line);
  }
  if (isUntracked(r!)) head.append(note('tool-plan-untracked', psay('untracked', locale)));
  else if (r!.counts.unknown > 0) head.append(note('tool-plan-untracked', psay('untrackedSome', locale, { n: r!.counts.unknown })));
  if (r!.openspec !== null) {
    const line = testid(el('p', 'ap-note'), 'tool-plan-openspec'), go = calls.openspec(r!.openspec), name = cleanName(r!.openspec);
    line.append(colon(psay('factOpenspec', locale), '', locale), go ? linkButton('tool-plan-openspec-open', name, go) : name);
    head.append(line);
  }
  const draft = draftBox(planRow, 'tool-plan-draft', state.key, planDraft(r!, locale), psay('draftPlan', locale), slot);
  if (draft) head.append(draft);
  head.append(about(slot, plan));
  return head;
}

// ---------------------------------------------------------------------------------------------
// One item
// ---------------------------------------------------------------------------------------------

/** An item in full, the same under a List row and beside the Map. `jump` leads to another item of the plan. */
function itemDetails(item: ProjectPlanItem, slot: FilePlanSlot, jump: (key: string) => void): HTMLElement {
  const { locale, state } = slot, plan = state.plan!, r = plan.reading, box = testid(el('div', 'ap-tp-details'), 'tool-item-details');
  const waits = openWaits(item, plan), text = waits && waits.items.length > 4 ? waitsLine(item, plan, locale, waits.items.length) : null;
  if (text) box.append(testid(el('p', '', text), 'tool-item-waits-all'));
  const draft = draftBox(itemRow, 'tool-item-draft', JSON.stringify([state.key, item.key]), itemDraft(r, item, locale), psay('draftTask', locale), slot);
  if (draft) box.append(draft);
  const link = (at: ProjectPlanItem): LinkLine => ({ text: fullName(at), notes: [stateText(at, locale)], to: at === item ? null : { id: `tool-jump-${state.cards.get(at.key)}`, mark: markOfItem(at), jump: () => jump(at.key) } });
  const named = [...new Set(item.waits)].flatMap(key => plan.byKey.get(key) ?? []);
  const parts = [
    linkSection('tool-item-prerequisites', psay('sectionWaits', locale), named.map(link), locale),
    linkSection('tool-item-holds', psay('sectionHolds', locale), plan.holds(item.key).map(link), locale),
  ];
  box.append(...parts.filter((part): part is HTMLElement => part !== null));
  if (item.waitText !== null) box.append(testid(el('p', '', psay('waitsAsWritten', locale, { text: cleanName(item.waitText) })), 'tool-item-wait-text'));
  if (item.unresolved.length) box.append(testid(el('p', '', psay('unresolved', locale, { list: listOf(item.unresolved.map(id => cleanName(id)), locale) })), 'tool-item-unresolved'));
  if (item.steps.length || item.stepsTotal > 0) {
    const part = testid(el('div', 'ap-tp-links'), 'tool-item-steps'), list = el('ul', 'ap-tp-links-list');
    part.append(el('h4', 'ap-tp-links-h', item.stepsTotal ? `${psay('sectionSteps', locale)} · ${stepsTracked(item) ? `${item.stepsDone}/` : ''}${item.stepsTotal}` : psay('sectionSteps', locale)));
    for (const step of item.steps) {
      const line = el('li', 'ap-tp-link'), words = el('span', 'ap-tp-link-words');
      if (step.done !== null) line.append(statusMark(step.done ? 'done' : 'pending', { label: psay(step.done ? 'stepDone' : 'stepOpen', locale) }));
      words.append(el('span', 'ap-tp-link-name', cleanName(step.text, 512)));
      if (step.person) words.append(el('span', 'ap-tp-link-note', psay('stepPerson', locale)));
      line.append(words); list.append(line);
    }
    const more = item.stepsTotal - item.steps.length;
    if (more > 0) list.append(el('li', 'ap-tp-link-note', psay('andMore', locale, { n: more })));
    part.append(list); box.append(part);
  }
  const evidence = { checkbox: 'fromCheckbox', steps: 'fromSteps', summary: 'fromSummary', status: 'fromStatus', none: null } as const, from = evidence[item.evidence];
  box.append(factList([
    [psay('factGroup', locale), item.group === null ? null : cleanName(r.groups[item.group] ?? '') || null],
    [psay('factStory', locale), item.story === null ? null : cleanName(item.story)],
    [psay('factWave', locale), item.wave === null ? null : formatCount(item.wave, locale)],
    [psay('factParallel', locale), item.parallel ? psay('parallelMarked', locale) : null],
    ...item.details.map(detail => [cleanName(detail.name), cleanName(detail.text, 1024)] as const),
    [psay('factEvidence', locale), from && psay(from, locale)],
    [psay('factId', locale), item.label && cleanName(item.label)],
  ]));
  return box;
}
/** Said under an item's name; the mark and the accessible name say its state. */
const linesOf = (item: ProjectPlanItem, plan: FilePlan, locale: InterfaceLanguage): string[] => [
  item.state === 'stopped' ? stateText(item, locale) : null, waitsLine(item, plan, locale),
  item.state !== 'done' && !item.waits.length && item.waitText !== null ? psay('waitsAsWritten', locale, { text: cleanName(item.waitText) }) : null, marksLine(item, locale),
].filter((line): line is string => line !== null);

// ---------------------------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------------------------

function groupBlock(group: ItemGroup, only: boolean, slot: FilePlanSlot): HTMLElement | null {
  const { locale, state, calls } = slot, plan = state.plan!;
  const items = state.unfinished ? group.items.filter(item => item.state !== 'done' || item.key === state.selected) : group.items;
  if (!items.length) return null;
  const label = group.name ?? psay('noGroup', locale), id = `tool-group-${group.index ?? 'none'}`, list = el('ul', 'ap-pgroup-rows');
  list.setAttribute('aria-label', label);
  list.append(...items.map(item => {
    const open = state.selected === item.key, lines = linesOf(item, plan, locale), all = waitsLine(item, plan, locale, Infinity);
    return openingRow({
      id: 'tool-item', key: item.key, group: item.state, open, mark: markOfItem(item), lead: item.label && cleanName(item.label), name: cleanName(item.title), lines,
      // The name says every prerequisite; the line shortens them.
      label: sentences([fullName(item), stateText(item, locale), ...(all ? [all] : []), ...lines.filter(line => line !== waitsLine(item, plan, locale) && line !== stateText(item, locale))], locale),
      toggle: () => calls.select(open ? null : item.key), body: () => itemDetails(item, slot, key => calls.select(key, { focus: true })),
    });
  }));
  if (only && group.name === null) return list;
  const section = testid(el('section', 'ap-pgroup ap-pgroup-box'), id), title = `${label} · ${group.tracked ? `${group.done}/${group.items.length}` : group.items.length}`;
  if (!only && group.done === group.items.length) {
    // A group that is done is folded; an item opened from a link is shown wherever it is.
    const key = `${state.key}|${id}`;
    section.append(fold(`${id}-fold`, key, openParts.has(key) || group.items.some(item => item.key === state.selected), title, () => [list]));
  } else section.append(el('h3', 'ap-pgroup-h', title), list);
  return section;
}
function listBlock(slot: FilePlanSlot): HTMLElement {
  const { locale, state } = slot, plan = state.plan!, r = plan.reading, box = testid(el('section', 'ap-tp-list'), 'tool-plan-list');
  const say = (id: string, text: string) => box.append(testid(el('p', 'ap-note', text), id));
  if (!plan.linked && r.items.length) say('tool-plan-no-map', psay('noMap', locale, { tool: TOOL_NAMES[r.id.tool] }));
  if (!r.items.length) { say('tool-plan-no-items', psay('noItems', locale)); return box; }
  const groups = itemGroups(r), blocks = groups.map(group => groupBlock(group, groups.length === 1, slot)).filter((block): block is HTMLElement => block !== null);
  box.append(...blocks);
  if (!blocks.length) say('tool-plan-all-done', psay('allDone', locale));
  const missing = r.counts.total - r.items.length;
  if (missing > 0) say('tool-plan-left-out', psay('itemsLeftOut', locale, { n: missing }));
  return box;
}

// ---------------------------------------------------------------------------------------------
// Map
// ---------------------------------------------------------------------------------------------

/** Everything the map of one reading shows, without drawing it: an arrow only from a prerequisite the plan names by its id. */
export function filePlanMap(slot: FilePlanSlot): SuppliedMapModel {
  const { locale, state, calls, frame } = slot, plan = state.plan!, r = plan.reading, idOf = (key: string) => state.cards.get(key)!;
  const byCard = new Map(r.items.map(item => [idOf(item.key), item]));
  const card = (item: ProjectPlanItem): SuppliedMapCard => {
    const wait = waitsLine(item, plan, locale), marks = marksLine(item, locale), group = item.group === null ? null : cleanName(r.groups[item.group] ?? '') || null, line = marks ?? group;
    return {
      id: idOf(item.key), kind: 'plan-item', title: fullName(item), mark: item.state === 'stopped' ? 'blocked' : item.state === 'done' ? 'done' : item.state === 'unknown' ? 'unknown' : wait ? 'waiting' : 'pending',
      word: item.state === 'open' ? wait ?? stateText(item, locale) : stateText(item, locale), wraps: item.state === 'open' && wait !== null,
      after: line === null ? null : { named: null, counted: line },
      name: sentences([fullName(item), stateText(item, locale), waitsLine(item, plan, locale, Infinity) ?? '', marks ?? '', group ?? ''], locale),
      requires: [...new Set(item.waits)].filter(key => plan.byKey.has(key)).map(idOf), settled: item.state === 'done', skipped: false,
    };
  };
  // Where the map opens: what is not done yet, or what the file does not track.
  const left = r.items.filter(item => item.state === 'open' || item.state === 'unknown'), first = left.filter(item => !openWaits(item, plan));
  return {
    key: JSON.stringify(['file-plan-map', state.key]), kind: 'files', language: locale, frame: frame.placement === 'rail' ? 'rail' : 'board',
    cards: r.items.map(card), current: (first.length ? first : left).map(item => idOf(item.key)),
    copy: {
      map: psay('map', locale), region: sentences([state.title, isUntracked(r) ? psay('wordUntracked', locale) : psay('counted', locale, { d: r.counts.done, t: r.counts.total })], locale), fit: psay('fit', locale),
      helpTitle: psay('helpTitle', locale), arrows: psay('helpArrows', locale), description: psay('mapDescription', locale), focused: psay('focused', locale), moved: psay('moved', locale),
    },
    packUnlinked: true,
    selection: {
      id: state.selected === null ? null : idOf(state.selected),
      changed: id => calls.select(id === null ? null : byCard.get(id)?.key ?? null, { quiet: true }),
      title: psay('details', locale), close: psay('closeDetails', locale),
      body: (id, jump) => {
        const item = byCard.get(id)!, box = el('div', 'ap-tp-selected'), line = el('p', 'ap-tp-state'), wait = waitsLine(item, plan, locale);
        line.append(statusMark(markOfItem(item), { decorative: true }), el('span', '', listOf([stateText(item, locale), wait ?? ''].filter(Boolean), locale)));
        box.append(el('p', 'ap-map-inspector-title', fullName(item)), line, itemDetails(item, slot, key => jump(idOf(key))));
        return box;
      },
    },
  };
}
function mapBlock(slot: FilePlanSlot): HTMLElement {
  const { locale, state, calls } = slot, plan = state.plan!, box = testid(el('section', 'ap-tp-map'), 'tool-plan-map');
  const say = (id: string, text: string) => { box.append(testid(el('p', 'ap-note', text), id)); button(box, 'tool-plan-open-list', psay('openList', locale), () => calls.setView('list'), 'outline'); };
  if (!plan.linked) { say('tool-plan-no-map', psay('noMap', locale, { tool: TOOL_NAMES[state.id.tool] })); return box; }
  const drawn = renderer?.draw(filePlanMap(slot));
  if (drawn) box.append(drawn); else say('tool-plan-circle', psay('circle', locale));
  const missing = plan.reading.counts.total - plan.reading.items.length;
  if (missing > 0) box.append(testid(el('p', 'ap-note', psay('itemsLeftOut', locale, { n: missing })), 'tool-plan-left-out'));
  return box;
}

// ---------------------------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------------------------

function documentBody(id: string, path: string, slot: FilePlanSlot): HTMLElement {
  const { locale, state, calls } = slot, wrap = testid(el('section', 'ap-doc'), 'tool-document-body'), held = state.documents.get(id);
  if (!held || (!held.reply && held.busy)) { wrap.append(busyLine('tool-document-loading', psay('docLoading', locale))); return wrap; }
  const failure = (text: string) => {
    const { box, retry } = failedLine('tool-document-failed', text, locale, () => calls.readDocument(id));
    recovers(retry, { waiting: root => root.querySelector<HTMLElement>('[data-testid="tool-document-loading"]'), heading: root => root.querySelector<HTMLElement>('[data-testid="document-text"],[data-testid="tool-document-body"] p') });
    wrap.append(box);
  };
  if (held.failed) failure(psay('docFailed', locale));
  const doc = held.reply;
  if (!doc) return wrap;
  if (doc.text === null) { if (doc.reason === null) wrap.append(testid(el('p', 'ap-note', psay('docGone', locale)), 'tool-document-state')); else if (!held.failed) failure(psay(doc.reason === 'file-oversized' ? 'docTooLarge' : 'docFailed', locale)); return wrap; }
  if (!doc.complete) wrap.append(testid(el('p', 'ap-doc-warn', psay('docPartial', locale)), 'tool-document-partial'));
  documentText(wrap, { path, text: doc.text, key: JSON.stringify([state.key, id, held.at]), openUrl: calls.openUrl }, locale);
  return wrap;
}
function documentBlock(slot: FilePlanSlot): HTMLElement {
  const { locale, state, calls } = slot, r = state.plan!.reading, box = testid(el('section', 'ap-tp-document'), 'tool-plan-document');
  const chosen = r.documents.find(at => at.id === state.document) ?? r.documents.find(at => at.path === r.id.path) ?? r.documents.find(at => at.path.endsWith('/tasks.md')) ?? r.documents[0];
  if (!chosen) { box.append(testid(el('p', 'ap-note', psay('noDocuments', locale)), 'tool-plan-no-documents')); return box; }
  state.document = chosen.id;
  // Read when it is shown, not when the plan is.
  if (!state.documents.has(chosen.id)) queueMicrotask(() => { if (!state.documents.has(chosen.id)) calls.readDocument(chosen.id); });
  documentPane(box, {
    id: 'tool-document-chooser', label: documentName(chosen.path, r.id.path), value: chosen.id,
    options: r.documents.map((at): SelectOption => ({ id: at.id, label: documentName(at.path, r.id.path) })),
    choose: calls.chooseDocument, back: () => calls.setView(state.plan!.linked ? 'map' : 'list'), body: documentBody(chosen.id, chosen.path, slot),
  }, locale);
  return box;
}

export const filePlanView = {
  render(slot: FilePlanSlot): HTMLElement {
    const { state, locale, calls } = slot, box = testid(el('div', 'ap-tp-plan'), 'tool-plan'), view = viewOf(state);
    box.dataset.tool = state.id.tool;
    box.append(header(slot));
    if (!state.plan) return box;
    const filter = state.plan.reading.items.length ? { unfinished: state.unfinished, set: calls.setUnfinished } : undefined;
    box.append(surfaceViewSwitch(view, next => { if ((VIEWS as readonly string[]).includes(next)) calls.setView(next as FilePlanView); }, locale, false, filter, { modes: VIEWS, label: psay('planView', locale) }));
    if (state.selected === null || view === 'document') itemRow.unmount();
    box.append(view === 'map' ? mapBlock(slot) : view === 'list' ? listBlock(slot) : documentBlock(slot));
    return box;
  },
  /** Runs before every paint, with the open plan. */
  sync(state: FilePlanState | null): void { if (!state?.plan?.linked || viewOf(state) !== 'map') renderer?.hide(); },
  refreshed(): void { renderer?.refreshed(); },
  retire(): void { renderer?.forget(); openParts.clear(); planRow.forget(); itemRow.forget(); },
};
