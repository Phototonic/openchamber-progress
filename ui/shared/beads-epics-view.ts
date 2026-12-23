// The epics as rows of Project plans, and the header of an open one: what bd says of an epic, in this tool's words.
import type { BeadsRoot, BeadsRootsReply, BeadsStore } from '../../shared/beads.ts';
import { builtInStatus, epicCounts, needsPerson, miniOfEpic, nodeName, type BeadsTree } from './beads.ts';
import { bsay, failureText, looseText, problemsOf, stateSentence, stateWord, unknownText, waitRest } from './beads-copy.ts';
import type { EpicSlot } from './beads-shell.ts';
import { el, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { loadingBlock } from './notices.ts';
import { TOOL_NAMES } from './planning-tools.ts';
import { colon, psay, sentences } from './project-plans-copy.ts';
import { PLAN_RANK, type PlanRow, type ToolSection } from './project-plans-list.ts';
import { note, planHead, quietCorner } from './project-plans-parts.ts';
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

/** An epic's card: how far it is, and, once its issues were read for the card, its small map and whether one of them needs a person. */
export function epicRow(root: BeadsRoot, locale: InterfaceLanguage, tree?: BeadsTree | null): PlanRow {
  const { closed: done, descendants: total } = root, counts = tree ? epicCounts(tree) : null;
  return {
    key: root.issue.id, title: nodeName({ id: root.issue.id, issue: root.issue }), word: root.ready ? bsay('countReady', locale, { n: root.ready }) : null,
    count: total ? { done, total } : null, ...(total ? {} : { noCount: bsay('noChildren', locale) }),
    rank: !total ? PLAN_RANK.noTasks : done === total ? PLAN_RANK.over : done > 0 ? PLAN_RANK.started : PLAN_RANK.untouched, draws: total > 0,
    ...(counts ? { parts: { working: counts.working, person: counts.person }, person: tree!.nodes.some(needsPerson) } : {}), ...(tree === undefined ? {} : { drawing: tree && miniOfEpic(tree) }),
  };
}

export function epicsSection(o: { roots: Held<BeadsRootsReply>; finished: Held<BeadsRootsReply> | null; replaced: boolean; /** What was read for the cards, by the epic's id. */ trees: ReadonlyMap<string, BeadsTree | null> }, locale: InterfaceLanguage): ToolSection {
  const { roots, finished } = o, reply = roots.reply, store = reply?.store;
  const notes = [...(o.replaced ? [note('beads-replaced', bsay('replaced', locale))] : []), ...problems('epics', roots, locale)];
  const base = { tool: 'beads' as const, busy: roots.busy, at: reply ? roots.at : 0, how: null, notes, unread: [], rows: [], empty: null, fold: null };
  if (!reply) return { ...base, state: roots.failed ? 'failed' : 'reading' };
  if (store?.state === 'none') return { ...base, state: 'none', empty: psay('noneOf', locale, { tool: TOOL_NAMES.beads }) };
  if (store?.state !== 'ready' || reply.loose === null) return { ...base, state: 'read' };
  // A project of single tasks is never shown as empty.
  const loose = reply.loose > 0 ? looseText(reply.loose, locale) : '', place = store.location === 'project' ? '' : bsay(store.location === 'main-checkout' ? 'fromMain' : 'fromListed', locale);
  const over = finished?.reply?.roots ?? null;
  return {
    ...base, state: 'read', how: bsay('readBy', locale, { v: store.version }), rows: reply.roots.map(root => epicRow(root, locale, o.trees.get(root.issue.id))),
    facts: [place, loose].filter(Boolean), empty: reply.roots.length ? null : sentences([bsay('noOpen', locale), loose], locale),
    fold: {
      read: over !== null, busy: finished?.busy === true, rows: (over ?? []).map(root => epicRow(root, locale)), notes: finished ? problems('finished', finished, locale) : [],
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
  return state === 'ready' && builtInStatus(root.issue!) !== null ? null : { id: 'beads-epic-state', text: stateWord(root, tree, locale), tone: CHIP[state] };
}

export function renderEpicHeader(slot: EpicSlot): HTMLElement {
  const { locale, epic, frame } = slot, { tree } = epic, counts = tree && epicCounts(tree), store = epic.read.reply?.store;
  const word = tree && (epicState(tree, locale) ?? (counts!.total ? null : { id: 'beads-epic-state', text: bsay('noChildren', locale), tone: 'idle' }));
  // The word names the first thing the epic waits for; the rest, and why a state is unknown, is behind the ⓘ.
  const rest = tree && (waitRest(tree.root, locale) !== null ? stateSentence(tree.root, tree, locale) : unknownText(tree.root, tree, locale));
  const head = planHead({
    id: 'beads-epic-header', frame, title: { id: 'beads-epic-name', text: epic.name },
    corner: quietCorner({
      id: 'beads-epic-corner', info: { key: `beads-about|${epic.key}`, label: bsay('aboutEpic', locale) }, at: epic.treeAt, busy: epic.read.busy, unread: [],
      lines: [rest ? sentences([rest], locale) : '', counts?.ready ? sentences([bsay('countReady', locale, { n: counts.ready })], locale) : '', store?.state === 'ready' ? colon(TOOL_NAMES.beads, bsay('readBy', locale, { v: store.version }), locale) : ''].filter(Boolean),
      // Beside the list one Refresh reads both.
      refresh: frame.placement === 'board' ? null : { id: 'beads-epic-refresh', run: slot.calls.refresh },
    }, locale),
    score: counts && { id: 'beads-epic-counts', count: counts.total ? counts : null, word },
  }, locale);
  // What the list beside it says already is not said twice.
  const said = new Set(frame.placement === 'board' ? problems('epics', slot.epics, locale).map(line => line.textContent) : []);
  head.append(...problems(epic.key, epic.read, locale).filter(line => !said.has(line.textContent)));
  if (epic.read.reply?.store.state === 'none') head.append(note('beads-none', bsay('none', locale)));
  if (epic.gone) head.append(note('beads-epic-gone', bsay('rootGone', locale)));
  if (epic.lost) head.append(note('beads-selection-gone', bsay('selectedGone', locale)));
  if (!tree && epic.read.busy && !epic.gone) head.append(loadingBlock(locale));
  return head;
}
