// What the Today screen has read (docs/ui/board.md, Today): one day of the bound source, asked for again on the frame's
// ordinary refresh with the stamp it holds. No timer, no storage; what is held belongs to one account and store.
import { validTodayRange, type TodayPlan, type TodayRequest } from '../../shared/today.ts';
import { readToday, type ReadFailure, type ServiceHost } from '../shared/source.ts';

export type Day = 'today' | 'yesterday';
export interface DayRange { start: string; end: string }
/** The reader's own calendar day as two instants. The clock's changes make some days 23 or 25 hours long. */
export function dayRange(day: Day, now = Date.now()): DayRange {
  const d = new Date(now), first = d.getDate() - (day === 'yesterday' ? 1 : 0);
  const midnight = (date: number) => new Date(d.getFullYear(), d.getMonth(), date).toISOString();
  return { start: midnight(first), end: midnight(first + 1) };
}

export interface DayReading { range: DayRange; plans: TodayPlan[]; complete: boolean; otherSources: boolean; stamp: string }
/** Windows of one reading. A store that needs more is shown as incomplete. */
const WINDOWS = 64;
/** Today and yesterday, so that going between them shows what is known at once. */
const KEPT = 2;

export interface TodayScope extends Pick<TodayRequest, 'storeId' | 'binding' | 'source'> { owner: string }
interface Deps { service: (current: () => boolean) => ServiceHost; changed: () => void; now?: () => number }

export class TodayReading {
  private owner = '';
  private held = new Map<string, DayReading>();
  private pending: object | null = null;
  private pendingDay = '';
  failure: ReadFailure | null = null;
  private readonly deps: Deps;
  constructor(deps: Deps) { this.deps = deps; }

  get reading() { return this.pending !== null; }
  /** What is known of the day as it is now: after midnight the old day is no longer it. */
  of(day: Day): DayReading | null { return this.held.get(dayRange(day, this.deps.now?.()).start) ?? null; }

  /** Reads the day, or only asks whether what is held still stands. A read under way for the same day is not repeated. */
  read(scope: TodayScope, day: Day): void {
    if (scope.owner !== this.owner) { this.reset(); this.owner = scope.owner; }
    const range = dayRange(day, this.deps.now?.());
    if (this.pending && this.pendingDay === range.start || !validTodayRange(range.start, range.end)) return;
    const claim = this.pending = {}; this.pendingDay = range.start;
    const current = () => this.pending === claim;
    const known = this.held.get(range.start);
    const { owner: _owner, ...identity } = scope;
    const host = this.deps.service(current);
    void (async () => {
      const plans = new Map<string, TodayPlan>();
      let cursor: string | undefined, first: { stamp: string; otherSources: boolean } | null = null, complete = false;
      for (let n = 0; n < WINDOWS; n++) {
        const r = await readToday(host, { ...identity, ...range, ...(cursor ? { cursor } : known ? { known: known.stamp } : {}) });
        if (!current()) return;
        if (!r.ok) { this.settle(() => { const changed = this.failure?.kind !== r.failure.kind; this.failure = r.failure; return changed; }); return; }
        if (r.reply.unchanged) { this.settle(() => { const changed = !!this.failure; this.failure = null; return changed; }); return; }
        first ??= r.reply;
        for (const p of r.reply.plans) plans.set(p.plan, p);
        complete = r.reply.coverage.complete;
        cursor = r.reply.nextCursor ?? undefined;
        if (!cursor) break;
      }
      const next: DayReading = { range, plans: [...plans.values()], complete, otherSources: first!.otherSources, stamp: first!.stamp };
      this.settle(() => {
        const same = !this.failure && !!known && JSON.stringify({ ...known, stamp: '' }) === JSON.stringify({ ...next, stamp: '' });
        this.failure = null;
        this.held.delete(range.start); this.held.set(range.start, next);
        for (const old of this.held.keys()) { if (this.held.size <= KEPT) break; this.held.delete(old); }
        return !same;
      });
    })();
  }
  /** `change` says whether anything shown is different; an unchanged refresh paints nothing. */
  private settle(change: () => boolean) { this.pending = null; if (change()) this.deps.changed(); }

  /** Drops the answer still under way. */
  retire() { this.pending = null; }
  reset() { this.retire(); this.held.clear(); this.failure = null; this.owner = ''; }
}
