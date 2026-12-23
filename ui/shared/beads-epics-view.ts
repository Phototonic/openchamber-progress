// The epics as rows of Project plans, and the header of an open one: what bd says of an epic, in this tool's words.
import type { BeadsRoot, BeadsRootsReply, BeadsStore } from '../../shared/beads.ts';
import { builtInStatus, nodeName, type BeadsTree } from './beads.ts';
import { bsay, failureText, looseText, problemsOf, stateSentence, stateWord, unknownText, waitRest } from './beads-copy.ts';
import type { EpicSlot } from './beads-shell.ts';
import { el, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { loadingBlock } from './notices.ts';
import { TOOL_NAMES } from './planning-tools.ts';
import { colon, listOf, psay } from './project-plans-copy.ts';
import type { PlanRow, ToolSection } from './project-plans-list.ts';
import { note, ownAge, planHead, readingLine } from './project-plans-parts.ts';
import type { Held } from './project-plans-scope.ts';
import { info } from './reading-ui.ts';

/** Why nothing, or not everything, is shown. The exact cause of a grouped sentence is behind its ⓘ. */
function problems(key: string, read: Held<{ store: BeadsStore; completeness: BeadsRootsReply['completeness'] }>, locale: InterfaceLanguage): HTMLElement[] {
  if (read.failed) return [note('beads-problem', failureText(read.failed, locale))];
  if (!read.reply || read.reply.store.state === 'none') return [];
  return problemsOf(read.reply.completeness.reasons, read.reply.store, locale).map((problem, at) => {
    const line = note('beads-problem', problem.text, 'ap-note ap-bd-problem');
    if (problem.detail) line.append(' ', info(`beads-why|${key}|${at}`, colon(bsay('why', locale), problem.text, locale), problem.detail));
    return line;
  });
}

/** An epic's row: how many of its issues can be picked up, and how far it is. */
export function epicRow(root: BeadsRoot, locale: InterfaceLanguage): PlanRow {
  return {
    key: root.issue.id, title: nodeName({ id: root.issue.id, issue: root.issue }), word: root.ready ? bsay('countReady', locale, { n: root.ready }) : null,
    count: root.descendants ? { done: root.closed, total: root.descendants } : null, ...(root.descendants ? {} : { noCount: bsay('noChildren', locale) }),
  };
}

export function epicsSection(o: { roots: Held<BeadsRootsReply>; finished: Held<BeadsRootsReply> | null; replaced: boolean }, locale: InterfaceLanguage): ToolSection {
  const { roots, finished } = o, reply = roots.reply, store = reply?.store;
  const notes = [...(o.replaced ? [note('beads-replaced', bsay('replaced', locale))] : []), ...problems('epics', roots, locale)];
  const base = { tool: 'beads' as const, busy: roots.busy, at: reply ? roots.at : 0, how: null, notes, rows: [], empty: null, fold: null };
  if (!reply) return { ...base, state: roots.failed ? 'failed' : 'reading' };
  if (store?.state === 'none') return { ...base, state: 'none', empty: psay('noneOf', locale, { tool: TOOL_NAMES.beads }) };
  if (store?.state !== 'ready' || reply.loose === null) return { ...base, state: 'read' };
  if (store.location !== 'project') notes.push(testid(el('p', 'ap-note', bsay(store.location === 'main-checkout' ? 'fromMain' : 'fromListed', locale)), 'beads-location'));
  const over = finished?.reply?.roots ?? null;
  return {
    ...base, state: 'read', how: bsay('readBy', locale, { v: store.version }), rows: reply.roots.map(root => epicRow(root, locale)),
    empty: reply.roots.length ? null : bsay('noOpen', locale),
    // A project of single tasks is never shown as empty.
    after: reply.loose > 0 ? [testid(el('p', 'ap-note', looseText(reply.loose, locale)), 'beads-loose')] : [],
    fold: {
      label: psay('finished', locale), read: over !== null, busy: finished?.busy === true, rows: (over ?? []).map(root => epicRow(root, locale)), notes: finished ? problems('finished', finished, locale) : [],
      empty: over && !finished!.failed && finished!.reply!.completeness.complete ? bsay('noFinished', locale) : null,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// An open epic
// ---------------------------------------------------------------------------------------------

const CHIP = { ready: 'idle', 'in-progress': 'in-progress', closed: 'done', waiting: 'idle', held: 'idle', 'not-offered': 'idle', unknown: 'idle' } as const;
/** The epic's own state, only when it says more than its counts: that it can be worked on goes without saying. */
function epicState(tree: BeadsTree, locale: InterfaceLanguage) {
  const { root } = tree, state = root.readiness!.state;
  if (state === 'ready' && builtInStatus(root.issue!) !== null) return null;
  return { id: 'beads-epic-state', word: stateWord(root, tree, locale), status: CHIP[state], ...(state === 'waiting' ? { title: stateSentence(root, tree, locale) } : {}) };
}

export function renderEpicHeader(slot: EpicSlot): HTMLElement {
  const { locale, epic, frame } = slot, { tree } = epic;
  let counts: HTMLElement | null = null;
  if (tree) {
    const inside = [...tree.byId.values()].filter(node => !node.outside && node !== tree.root), ready = inside.filter(node => node.readiness!.state === 'ready').length;
    // By bd's own status, as the list counts them: an incomplete reading leaves states unknown, not that an issue is closed.
    const closed = inside.filter(node => builtInStatus(node.issue!) === 'closed').length;
    counts = testid(el('span', 'ap-meta ap-tp-head-count', inside.length ? listOf([...(ready ? [bsay('countReady', locale, { n: ready })] : []), bsay('countDone', locale, { d: closed, t: inside.length })], locale) : bsay('noChildren', locale)), 'beads-epic-counts');
  }
  const head = planHead({ id: 'beads-epic-header', frame, title: { id: 'beads-epic-name', text: epic.name }, chip: tree && epicState(tree, locale), counts }, locale);
  const rest = tree && (waitRest(tree.root, locale) ?? unknownText(tree.root, tree, locale));
  if (rest) head.append(testid(el('p', 'ap-note', rest), 'beads-epic-rest'));
  if (frame.placement !== 'board') head.append(readingLine({ id: 'beads-epic-reading', before: [el('span', '', TOOL_NAMES.beads)], at: epic.treeAt, busy: epic.read.busy, refresh: { id: 'beads-epic-refresh', run: slot.calls.refresh }, all: frame.all }, locale));
  else { const age = ownAge('beads-epic-reading', epic.treeAt, frame, locale); if (age) head.append(age); }
  // What the list beside it says already is not said twice.
  const said = new Set(frame.placement === 'board' ? problems('epics', slot.epics, locale).map(line => line.textContent) : []);
  head.append(...problems(epic.key, epic.read, locale).filter(line => !said.has(line.textContent)));
  if (epic.read.reply?.store.state === 'none') head.append(note('beads-none', bsay('none', locale)));
  if (epic.gone) head.append(note('beads-epic-gone', bsay('rootGone', locale)));
  if (epic.lost) head.append(note('beads-selection-gone', bsay('selectedGone', locale)));
  if (!tree && epic.read.busy && !epic.gone) head.append(loadingBlock(locale));
  return head;
}
