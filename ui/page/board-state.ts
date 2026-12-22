// State of the fullscreen board one frame shows, never stored: its filters and choices, the paint it
// belongs to, the open folds and the plan selection.
import type { ViewContext } from '../shared/app.ts';
import { resolveLanguage } from '../shared/i18n.ts';
import { BoardDerivation, type Filters } from '../shared/scope.ts';
import type { SearchCriteria } from '../shared/search.ts';
import { PlanSelection } from '../shared/cleanup.ts';
import type { SearchDraft } from '../shared/search-view.ts';
import type { SetupUi } from '../shared/setup.ts';
import { admitsQuiet } from '../shared/quiet-plans.ts';

export type Tab = 'progress' | 'document' | 'history' | 'map';
type Problem = { kind: 'query'; q: string } | { kind: 'empty' };
/** A submitted search: `owner` is the account + store/binding it was submitted under. */
type Submitted = { key: string; owner: string; criteria: SearchCriteria };
/**
 * `reveal`: token of an explicit list selection whose detail is scrolled into view once (narrow layout).
 * `search`: the submitted board search (null: ordinary browsing); `draft`: its unsubmitted selects.
 */
export type Ui = { insightsPage?: number | null; filters: Filters; selected: string | null; tab: Tab; reveal: number; setup: SetupUi; archived: boolean; search: Submitted | null; draft: SearchDraft; problem: Problem | null };

const boardDerivation = new BoardDerivation();
export const selection = new PlanSelection();
export let selectionEpoch = 0;
export function selectionChanged() { selectionEpoch++; frame?.updateUi(() => ({})); }
export function quietKeys(vc: ViewContext<Ui>) {
  return (vc.quiet.hide ? vc.read?.plans.filter(p => !admitsQuiet(p, true, vc.env.now)).map(p => p.key) : undefined) ?? [];
}
export const derivedBoard = (vc: ViewContext<Ui>) => boardDerivation.get({
  plans: vc.read?.plans ?? [], live: vc.env.live, filters: vc.ui.filters,
  bound: vc.env.boundSource, locale: resolveLanguage('auto', vc.env.locale), archived: vc.ui.archived,
  reading: JSON.stringify([vc.identity, vc.ctx.connection?.account, vc.ui.search?.key, [...vc.env.unverifiedSources]]),
  excluded: new Set(quietKeys(vc)),
});
export const visiblePlans = (vc: ViewContext<Ui>) => vc.read ? derivedBoard(vc).plans : [];
let reveals = 0;
/** The token of one more explicit selection (`Ui.reveal`). */
export const nextReveal = () => ++reveals;

/** The view of the latest paint. */
export let frame: ViewContext<Ui> | null = null;
export function showFrame(vc: ViewContext<Ui>) { frame = vc; }

export const ownerOf = (vc: ViewContext<Ui>) => JSON.stringify([vc.ctx.connection?.account ?? '', vc.identity]);

/**
 * Frame-local board disclosures (docs/ui.md Fullscreen page): never stored, never per plan.
 * `finished`: open Finished folds by exact project key, for one board reading (account + store/
 * binding, Current/Archived, board filters, submitted search). `filtersOpen`: the Filters panel,
 * for one account + store/binding and mode, so choosing a location inside it keeps it open.
 * `reveal`: the last explicit selection already given a chance to open its fold.
 */
export const board = { key: '', finished: new Map<string, boolean>(), filtersKey: '', filtersOpen: false, reveal: 0 };
export let boardEpoch = 0;
/** Retires every callback painted so far: the board they were painted for is no longer the shown one. */
export function retireBoardPaint() { boardEpoch++; }
/** Where focus goes once after the next paint (the control that acted was replaced). */
export let boardFocus: { to: 'trigger' | 'panel' } | { to: 'fold'; project: string; notice?: 'regrouped' } | null = null;
export function focusNext(to: typeof boardFocus) { boardFocus = to; }
export function boardFor(vc: ViewContext<Ui>) {
  const owner = ownerOf(vc);
  const key = JSON.stringify([owner, vc.ui.archived, vc.ui.filters, vc.ui.search?.key ?? null]);
  if (key !== board.key) { board.key = key; board.finished = new Map(); }
  const filtersKey = JSON.stringify([owner, vc.ui.archived]);
  if (filtersKey !== board.filtersKey) { board.filtersKey = filtersKey; board.filtersOpen = false; }
  return board;
}
export function resetBoard() { boardEpoch++; board.key = ''; board.finished = new Map(); board.filtersKey = ''; board.filtersOpen = false; board.reveal = 0; boardFocus = null; }
