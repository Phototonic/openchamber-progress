// The detail of a plan kept in files: the same header as the other tools' plans, then Map, List and Document. The words say what
// the file says and nothing about work that may be running (project-plans-model.ts).
import { PROJECT_PLAN_TEXT, type ProjectPlanItem, type ProjectPlanReading } from '../../shared/project-plans.ts';
import { button, el, testid } from './components.ts';
import { DraftRow } from './compose-draft.ts';
import type { SuppliedMapCard, SuppliedMapModel, SuppliedMapRenderer } from './dependency-map-supplied.ts';
import { recovers } from './focus-handoff.ts';
import { formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { loadingBlock } from './notices.ts';
import { surfaceViewSwitch, withViews } from './plan-header.ts';
import { TOOL_NAMES } from './planning-tools.ts';
import { icon, statusMark } from './primitives.ts';
import { colon, listOf, nameList, psay, readFailureText, sentences } from './project-plans-copy.ts';
import { itemDraft, planDraft, type PlanDraft } from './project-plans-draft.ts';
import type { FilePlanSlot, FilePlanState } from './project-plans-files.ts';
import { cleanName, documentName, evidenceText, fullName, goneText, isFinished, isUntracked, itemGroups, markOfItem, marksLine, nextItems, openWaits, planWord, stateText, stepsBar, stepsText, stepsTracked, taskDocument, taskParts, unreadFiles, unreadGaps, waitsLine, wordShown, wordStatus, type FilePlan, type FilePlanView, type ItemGroup } from './project-plans-model.ts';
import { nextCard, type NextCard } from './next-cards.ts';
import { documentPages, planStrip, taskSheet, type PlanPage } from './project-plans-pages.ts';
import { busyLine, documentText, escapeCloses, factList, failedLine, foldNews, linkButton, linkSection, note, openingRow, planHead, quietCorner, type LinkLine } from './project-plans-parts.ts';
import { groupMark, taskLines, tickList, type TickLine } from './project-plans-visuals.ts';

let renderer: SuppliedMapRenderer | null = null;
/** The rail and the board register the map they draw, so Work Status carries no map code. */
export function registerFilePlanMap(next: SuppliedMapRenderer): void { renderer = next; }

const VIEWS: readonly FilePlanView[] = ['map', 'list', 'document'];
/** Until the reader chooses: the map, or the document of a plan without tasks. */
const viewOf = (state: FilePlanState): FilePlanView => state.view ?? (state.plan && !state.plan.reading.items.length && state.plan.reading.documents.length ? 'document' : 'map');
/** Finished groups the reader opened, per plan, while the plan is open. */
const openParts = new Set<string>();
/** How far the steps of an open task are, where the file has ticked some of them. Never the mark of a finished task: only the file calls it done. */
function itemMark(item: ProjectPlanItem): HTMLElement {
  const mark = markOfItem(item), bar = stepsBar(item);
  return mark === 'pending' && bar && bar.done > 0 && bar.done < bar.total ? groupMark(bar.done, bar.total) : statusMark(mark, { decorative: true });
}
const planRow = new DraftRow('tool-plan-draft'), itemRow = new DraftRow('tool-item-draft'), nextRows = [1, 2, 3].map(n => new DraftRow(`tool-next-draft-${n}`));

function draftBox(row: DraftRow, id: string, key: string, draft: PlanDraft, label: string, slot: FilePlanSlot): HTMLElement | null {
  if (!draft) { row.forget(); return null; }
  const box = testid(el('div', 'ap-drafts'), id);
  if ('why' in draft) { row.forget(); box.append(testid(el('p', 'ap-note ap-draft-why', draft.why), `${id}-none`)); return box; }
  row.render(box, key, slot.locale, slot.calls, [{ id: `${id}-prompt`, label, text: draft.text }]);
  return box;
}
function fold(id: string, key: string, open: boolean, title: string, news: HTMLElement[], body: HTMLElement): HTMLElement {
  const box = testid(el('details', 'ap-fold ap-tp-fold'), id), summary = testid(el('summary', 'ap-pgroup-h'), `${id}-toggle`);
  box.open = open;
  summary.append(icon('chevron-down'), el('span', '', title), ...news);
  box.append(summary, body);
  box.addEventListener('toggle', () => { if (box.open) openParts.add(key); else openParts.delete(key); });
  return box;
}

// ---------------------------------------------------------------------------------------------
// The header
// ---------------------------------------------------------------------------------------------

/** What the ⓘ holds: everything the files say of the plan as a whole. */
function about(slot: FilePlanSlot, plan: FilePlan): HTMLElement {
  const { locale, calls } = slot, r = plan.reading, tool = TOOL_NAMES[r.id.tool];
  const work = r.work === null ? null : r.work === 'active' ? psay('wordStarted', locale) : r.work === 'paused' ? psay('wordPaused', locale) : r.work === 'completed' ? psay('wordCompleted', locale) : r.work === 'abandoned' ? psay('wordAbandoned', locale) : null;
  const recorded = listOf([r.current ? psay('wordCurrent', locale) : '', work ?? ''].filter(Boolean), locale);
  const verified = r.verification === null ? null : psay(({ passed: 'verifiedPassed', gaps: 'wordGaps', person: 'wordPerson', other: 'verifiedOther', none: 'verifiedNone' } as const)[r.verification], locale);
  const change = r.openspec === null ? null : cleanName(r.openspec), go = r.openspec === null ? null : calls.openspec(r.openspec);
  return factList([
    [psay('factGoal', locale), r.goal && cleanName(r.goal, 1024)],
    [psay(/\.md$/i.test(r.id.path) ? 'factFile' : 'factFolder', locale), cleanName(r.id.path, 512)],
    [psay('factDependsOn', locale), r.dependsOn && cleanName(r.dependsOn, 1024)],
    [psay('factVerification', locale), verified],
    [psay('factWork', locale, { tool }), recorded || null],
    [psay('factSessions', locale, { tool }), r.sessions.length ? nameList(r.sessions.map(id => cleanName(id)), locale) : null],
    [psay('factOpenspec', locale), change === null ? null : go ? linkButton('tool-plan-openspec-open', change, go) : change],
  ]);
}

function header(slot: FilePlanSlot): HTMLElement {
  const { locale, state, frame, calls, fresh } = slot, { plan, read } = state, r = plan?.reading ?? null;
  const word = r && wordShown(r) ? planWord(r, locale) : null, counted = r && r.counts.total > 0 && !isUntracked(r) ? r.counts : null;
  const draft = r ? planDraft(r, locale) : null, action = testid(el('div', 'ap-drafts'), 'tool-plan-draft'), result = el('div', 'ap-tp-result');
  if (!draft) planRow.forget();
  else if ('why' in draft) { planRow.forget(); result.append(testid(el('p', 'ap-note ap-draft-why', draft.why), 'tool-plan-draft-none')); }
  else planRow.render(action, state.key, locale, calls, [{ id: 'tool-plan-draft-prompt', label: psay('draftPlan', locale), text: draft.text, main: true }], result);
  const files = r ? unreadGaps(r.gaps) : [];
  const head = planHead({
    id: 'tool-plan-header', frame, title: { id: 'tool-plan-name', text: state.title },
    main: draft ? { button: action, result } : null,
    corner: quietCorner({
      id: 'tool-plan-corner', info: { key: `tool-plan-about|${state.key}`, label: psay('about', locale) }, at: state.planAt, busy: read.busy,
      unread: r && (!r.complete || r.gaps.length) ? [psay('incomplete', locale), ...unreadFiles(files, locale)] : [],
      body: plan && about(slot, plan),
      lines: [...(fresh ? [sentences([fresh.words.more, psay('freshHow', locale)], locale)] : []), ...(r && isUntracked(r) ? [psay('untracked', locale)] : r && r.counts.unknown > 0 ? [psay('untrackedSome', locale, { n: r.counts.unknown })] : []), ...(r?.pass ? [psay('writtenOver', locale)] : []), colon(TOOL_NAMES[state.id.tool], psay('byFiles', locale), locale)],
      // Beside the list one Refresh reads both.
      refresh: frame.placement === 'board' ? null : { id: 'tool-plan-refresh', run: calls.refresh },
    }, locale),
    score: r && { id: 'tool-plan-counts', count: counted && { done: counted.done, total: counted.total, stopped: counted.stopped, unknown: counted.unknown }, fresh: fresh?.words, word: word ? { id: 'tool-plan-word', text: word, tone: wordStatus(r) } : null },
  }, locale);
  if (read.failed) head.append(note('tool-plan-problem', readFailureText(read.failed, 'plan', locale)));
  if (state.gone) head.append(note('tool-plan-gone', psay('planGone', locale)));
  if (state.lost && r) head.append(note('tool-plan-selection-gone', goneText(r, locale)));
  if (!plan && read.busy && !state.gone) head.append(loadingBlock(locale));
  return head;
}

/** The words of a task that was done since an earlier reading, else null. */
const freshOf = ({ fresh }: FilePlanSlot, item: ProjectPlanItem): string | null => fresh?.keys.has(item.key) ? fresh.words.task : null;
/** A task's state in words. One that is newly done says since when. */
const saidState = (slot: FilePlanSlot, item: ProjectPlanItem): string => freshOf(slot, item) ?? stateText(item, slot.locale);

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
  if (item.unresolved.length) box.append(testid(el('p', '', psay('unresolved', locale, { list: nameList(item.unresolved.map(id => cleanName(id)), locale) })), 'tool-item-unresolved'));
  if (item.steps.length || item.stepsTotal > 0) {
    const part = testid(el('div', 'ap-tp-links'), 'tool-item-steps');
    part.append(el('h4', 'ap-tp-links-h', item.stepsTotal ? `${psay('sectionSteps', locale)} · ${stepsTracked(item) ? `${item.stepsDone}/` : ''}${item.stepsTotal}` : psay('sectionSteps', locale)),
      tickList(stepLines(item, locale), item.stepsTotal - item.steps.length, locale));
    box.append(part);
  }
  box.append(factList([
    [psay('factGroup', locale), item.group === null ? null : cleanName(r.groups[item.group] ?? '') || null],
    [psay('factStory', locale), item.story === null ? null : cleanName(item.story)],
    [psay('factWave', locale), item.wave === null ? null : formatCount(item.wave, locale)],
    [psay('factParallel', locale), item.parallel ? psay('parallelMarked', locale) : null],
    ...item.details.map(detail => [cleanName(detail.name), cleanName(detail.text, 1024)] as const),
    [psay('factEvidence', locale), evidenceText(item, r.id.tool, locale)],
    [psay('factId', locale), item.label && cleanName(item.label)],
  ]));
  return box;
}
/** An item's steps with the box each has in the file, or none. */
const stepLines = (item: ProjectPlanItem, locale: InterfaceLanguage): TickLine[] => item.steps.map(step => ({ text: cleanName(step.text, 512), done: step.done, note: step.person ? psay('stepPerson', locale) : null }));
/** Said under an item's name; the mark, the bar and the accessible name say the rest. */
const linesOf = (item: ProjectPlanItem, plan: FilePlan, locale: InterfaceLanguage): string[] => [
  item.state === 'stopped' ? stateText(item, locale) : null, waitsLine(item, plan, locale),
  item.state !== 'done' && !item.waits.length && item.waitText !== null ? psay('waitsAsWritten', locale, { text: cleanName(item.waitText) }) : null, item.state !== 'done' && item.stepsTotal > 0 && !stepsTracked(item) ? stepsText(item, locale) : null,
].filter((line): line is string => line !== null);

// ---------------------------------------------------------------------------------------------
// The pass of a Deepwork run
// ---------------------------------------------------------------------------------------------

const noItems = (plan: ProjectPlanReading, locale: InterfaceLanguage): string => psay(plan.pass ? 'noLanes' : 'noItems', locale);
/** What the progress file says of the current pass and of the next step. Both lead to that file; nothing is offered to be done. */
function passCards(slot: FilePlanSlot): NextCard[] {
  const { locale, state, calls } = slot, r = state.plan!.reading, { pass } = r, file = r.documents.find(at => at.path === `${r.id.path}/progress.md`);
  if (!pass || !file || isFinished(r)) return [];
  const card = (key: string, heading: string, mark: HTMLElement, text: string | null, more: string | null): NextCard[] => {
    const title = text === null ? '' : cleanName(text, PROJECT_PLAN_TEXT.goal);
    return title === '' ? [] : [{ key, heading, mark, title, full: title, lines: [], more: 0, note: more && cleanName(more, PROJECT_PLAN_TEXT.goal), open: () => calls.chooseDocument(file.id) }];
  };
  return [...card('pass', psay('thisPass', locale), icon('record'), pass.name ?? pass.goal, pass.name === null ? null : pass.goal), ...card('step', psay('nextStep', locale), icon('step'), pass.next, null)];
}
/** The same cards where there is no map to stand under. */
function passRow(slot: FilePlanSlot): HTMLElement | null {
  const cards = passCards(slot);
  if (!cards.length) return null;
  const row = testid(el('div', 'ap-next-row'), 'tool-plan-pass'), inner = el('div', 'ap-next-row-in');
  inner.append(...cards.map(card => nextCard(card, slot.locale)));
  row.append(inner);
  return row;
}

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
      id: 'tool-item', key: item.key, group: item.state, open, mark: itemMark(item), bar: stepsBar(item), lead: item.label && cleanName(item.label), name: cleanName(item.title), lines, fresh: freshOf(slot, item),
      // The name says every prerequisite; the line shortens them.
      label: sentences([fullName(item), saidState(slot, item), ...(all ? [all] : []), ...lines.filter(line => line !== waitsLine(item, plan, locale) && line !== stateText(item, locale)), ...(stepsBar(item) ? [stepsText(item, locale)] : [])], locale),
      toggle: () => calls.select(open ? null : item.key), body: () => itemDetails(item, slot, key => calls.select(key, { focus: true })),
    });
  }));
  if (only && group.name === null) return list;
  const section = testid(el('section', 'ap-pgroup ap-pgroup-box'), id), title = `${label} · ${group.tracked ? `${group.done}/${group.items.length}` : group.items.length}`;
  if (!only && group.done === group.items.length) {
    // A group that is done is folded; an item opened from a link is shown wherever it is.
    const key = `${state.key}|${id}`;
    section.append(fold(`${id}-fold`, key, openParts.has(key) || group.items.some(item => item.key === state.selected), title, foldNews(group.items.map(item => freshOf(slot, item) === null ? null : slot.fresh!.words), locale), list));
  } else section.append(el('h3', 'ap-pgroup-h', title), list);
  return section;
}
function listBlock(slot: FilePlanSlot): HTMLElement {
  const { locale, state } = slot, plan = state.plan!, r = plan.reading, box = testid(el('section', 'ap-tp-list'), 'tool-plan-list');
  const say = (id: string, text: string) => box.append(testid(el('p', 'ap-note', text), id));
  if (!r.items.length) { say('tool-plan-no-items', noItems(r, locale)); return box; }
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

/**
 * Everything the map of one reading shows, without drawing it: an arrow only from a prerequisite the plan names by its id. A plan
 * that names none is its tasks in the order of the file, numbered, and says that the numbers are no prerequisites. Lanes stand
 * beside each other: they have no numbers either.
 */
export function filePlanMap(slot: FilePlanSlot): SuppliedMapModel {
  const { locale, state, calls, frame } = slot, plan = state.plan!, r = plan.reading, idOf = (key: string) => state.cards.get(key)!;
  const byCard = new Map(r.items.map(item => [idOf(item.key), item]));
  const card = (item: ProjectPlanItem, i: number): SuppliedMapCard => {
    const own = item.label === String(i + 1), wait = openWaits(item, plan), bar = stepsBar(item), marks = marksLine(item, locale), group = item.group === null ? null : cleanName(r.groups[item.group] ?? '') || null;
    return {
      id: idOf(item.key), kind: 'plan-item', title: !plan.linked && own ? cleanName(item.title) : fullName(item), mark: item.state === 'stopped' ? 'blocked' : item.state === 'done' ? 'done' : item.state === 'unknown' ? 'unknown' : wait ? 'waiting' : 'pending',
      // What it waits for is in its name and details; a card counts it.
      word: item.state === 'open' && wait ? psay(wait.sure ? 'cardWaits' : 'cardComesAfter', locale, { n: wait.items.length }) : stateText(item, locale), keyWord: item.state === 'open' && wait ? psay('keyAfter', locale) : stateText(item, locale),
      name: sentences([fullName(item), saidState(slot, item), waitsLine(item, plan, locale, Infinity) ?? '', marks ?? '', group ?? ''], locale),
      requires: [...new Set(item.waits)].filter(key => plan.byKey.has(key)).map(idOf), settled: item.state === 'done', skipped: false,
      ...(bar ? { ticks: bar } : {}), ...(freshOf(slot, item) ? { fresh: freshOf(slot, item)! } : {}),
      // An id of its own already says which one it is.
      ...(plan.linked || r.pass !== null || (item.label !== null && !own) ? {} : { number: i + 1 }),
    };
  };
  // Where the map opens: what is not done yet, or what the file does not track.
  const left = r.items.filter(item => item.state === 'open' || item.state === 'unknown'), first = left.filter(item => !openWaits(item, plan));
  return {
    key: JSON.stringify(['file-plan-map', state.key]), kind: 'files', language: locale, frame: frame.placement === 'rail' ? 'rail' : 'board',
    cards: r.items.map(card), current: (first.length ? first : left).map(item => idOf(item.key)),
    copy: {
      map: psay('map', locale), region: sentences([state.title, isUntracked(r) ? psay('wordUntracked', locale) : psay('counted', locale, { d: r.counts.done, t: r.counts.total })], locale), fit: psay('fit', locale),
      helpTitle: psay('helpTitle', locale), arrows: psay(plan.linked ? 'helpArrows' : r.pass ? 'helpLanes' : 'helpOrder', locale), description: psay('mapDescription', locale), focused: psay('focused', locale), moved: psay('moved', locale),
    },
    packUnlinked: true, strip: strip(slot),
    selection: {
      id: state.selected === null ? null : idOf(state.selected),
      changed: id => calls.select(id === null ? null : byCard.get(id)?.key ?? null, { quiet: true }),
      title: psay('details', locale), close: psay('closeDetails', locale),
      body: (id, jump) => {
        const item = byCard.get(id)!, box = el('div', 'ap-tp-selected'), line = el('p', 'ap-tp-state'), wait = waitsLine(item, plan, locale);
        line.append(itemMark(item), el('span', '', listOf([saidState(slot, item), wait ?? ''].filter(Boolean), locale)));
        box.append(el('p', 'ap-map-inspector-title', fullName(item)), line, itemDetails(item, slot, key => jump(idOf(key))));
        return box;
      },
    },
  };
}
/** Under the map: the plan's pages when it has several, and what is not done yet, by the order of the file; of a Deepwork run its pass and next step. */
function strip(slot: FilePlanSlot): HTMLElement | null {
  const { locale, state, calls } = slot, plan = state.plan!, r = plan.reading, pages = planPages(plan, locale), items = nextItems(plan, pages.length > 1 ? 1 : 3);
  for (const row of nextRows.slice(items.length)) row.forget();
  if (r.pass) {
    // Beside the pages there is room for one: what comes next, where the file says it.
    const cards = passCards(slot);
    return planStrip({ pages, openPage: calls.chooseDocument, next: pages.length > 1 ? cards.slice(-1) : cards }, locale);
  }
  return planStrip({
    pages, openPage: calls.chooseDocument,
    next: items.map((item, i): NextCard => {
      const row = nextRows[i]!, draft = itemDraft(r, item, locale), box = testid(el('div', 'ap-drafts'), `tool-next-draft-${i + 1}`), result = el('div', 'ap-tp-result'), key = JSON.stringify([state.key, item.key]);
      // Why there is no draft is said in the task's own details.
      if (draft && 'text' in draft) row.render(box, key, locale, calls, [{ id: `tool-next-draft-${i + 1}-prompt`, label: psay('draftTask', locale), text: draft.text, main: i === 0 }], result); else row.forget();
      return {
        key: item.key, heading: psay(i === 0 ? 'next' : 'stateOpen', locale), mark: itemMark(item), title: fullName(item), full: fullName(item),
        lines: stepLines(item, locale), more: item.stepsTotal - item.steps.length, bar: stepsBar(item), note: waitsLine(item, plan, locale), draft: draft && 'text' in draft ? { button: box, result } : null, open: () => { if (!renderer?.open(state.cards.get(item.key)!)) calls.select(item.key); },
      };
    }),
  }, locale);
}
function mapBlock(slot: FilePlanSlot, views: HTMLElement): HTMLElement {
  const { locale, state, calls } = slot, plan = state.plan!, box = testid(el('section', 'ap-tp-map'), 'tool-plan-map');
  if (!plan.reading.items.length) {
    const pass = passRow(slot);
    box.append(testid(el('p', 'ap-note', noItems(plan.reading, locale)), 'tool-plan-no-items'), ...(pass ? [pass] : []));
    return box;
  }
  const drawn = renderer?.draw({ ...filePlanMap(slot), viewSwitch: views });
  if (drawn) box.append(drawn);
  else {
    box.append(testid(el('p', 'ap-note', psay('circle', locale)), 'tool-plan-circle'));
    button(box, 'tool-plan-open-list', psay('openList', locale), () => calls.setView('list'), 'outline');
  }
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
/** The plan's documents as pages. The one that holds its tasks shows their boxes and stands last: it follows from the others. */
function planPages(plan: FilePlan, locale: InterfaceLanguage): PlanPage[] {
  const r = plan.reading, tasks = taskDocument(r), parts = (path: string) => documentName(path, r.id.path).replace(/\.md$/i, '').split('/'), last = r.documents.map(at => parts(at.path).at(-1));
  // The file's name; with its folder where two are called the same.
  const short = (path: string) => { const all = parts(path); return last.filter(name => name === all.at(-1)).length > 1 ? all.slice(-2).join('/') : all.at(-1)!; };
  const page = (at: { id: string; path: string }): PlanPage => {
    const mine = at === tasks && r.items.length > 0, counted = mine && r.counts.total > 0 && !isUntracked(r);
    return {
      id: at.id, name: short(at.path), full: documentName(at.path, r.id.path), written: true, corner: mine ? counted && r.counts.done === r.counts.total : true,
      lines: mine ? taskLines(taskParts(r).map(part => ({ steps: part.lines }))) : null, count: counted ? { done: r.counts.done, total: r.counts.total } : null, state: psay('written', locale),
    };
  };
  return [...r.documents.filter(at => at !== tasks), ...tasks ? [tasks] : []].map(page);
}
function documentBlock(slot: FilePlanSlot): HTMLElement {
  const { locale, state, calls } = slot, plan = state.plan!, r = plan.reading, box = testid(el('section'), 'tool-plan-document'), tasks = taskDocument(r);
  const chosen = r.documents.find(at => at.id === state.document) ?? tasks ?? r.documents[0];
  if (!chosen) { box.append(testid(el('p', 'ap-note', psay('noDocuments', locale)), 'tool-plan-no-documents')); return box; }
  state.document = chosen.id;
  // Sections that leave out tasks would pass for the whole document.
  const sections = chosen === tasks && r.items.length > 0 && r.items.length === r.counts.total, shown = sections ? state.mode : 'text';
  // Its text is read when it is shown, not when the plan is; the sections are part of the plan as read.
  if (shown === 'text' && !state.documents.has(chosen.id)) queueMicrotask(() => { if (!state.documents.has(chosen.id)) calls.readDocument(chosen.id); });
  const counted = r.counts.total > 0 && !isUntracked(r) ? { done: r.counts.done, total: r.counts.total } : null, pass = r.items.length ? null : passRow(slot);
  if (pass) box.append(pass);
  documentPages(box, {
    pages: planPages(plan, locale), current: chosen.id, choose: calls.chooseDocument, back: () => calls.setView(r.items.length ? 'map' : 'list'),
    title: shown === 'sections' ? state.title : documentName(chosen.path, r.id.path), full: documentName(chosen.path, r.id.path),
    mode: sections ? { shown, set: calls.setMode } : null,
    body: shown === 'text' ? documentBody(chosen.id, chosen.path, slot) : taskSheet(taskParts(r).map(part => ({
      id: part.id, title: part.title || psay('noGroup', locale), done: part.done, total: part.total, more: part.more,
      steps: part.lines.map(line => ({ text: line.text, done: line.done, note: line.person ? psay('stepPerson', locale) : null })),
    })), counted, { get: id => state.folds.get(id), set: (id, open) => { state.folds.set(id, open); } }, locale),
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
    const views = surfaceViewSwitch(view, next => { if ((VIEWS as readonly string[]).includes(next)) calls.setView(next as FilePlanView); }, locale, false, filter, { modes: VIEWS, label: psay('planView', locale) });
    if (state.selected === null || view === 'document') itemRow.unmount();
    if (view !== 'map') for (const row of nextRows) row.unmount();
    box.append(...withViews(views, view === 'map' ? mapBlock(slot, views) : view === 'list' ? listBlock(slot) : documentBlock(slot)));
    escapeCloses(box, () => view === 'map' && renderer?.close());
    return box;
  },
  /** Runs before every paint, with the open plan. */
  sync(state: FilePlanState | null): void { if (!state?.plan?.reading.items.length || viewOf(state) !== 'map') renderer?.hide(); },
  refreshed(): void { renderer?.refreshed(); },
  retire(): void { renderer?.forget(); openParts.clear(); planRow.forget(); itemRow.forget(); for (const row of nextRows) row.forget(); },
};
