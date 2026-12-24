// What was last read of each plan kept in files, so that a reader who comes back sees how much was done since. The files hold only
// the present, so the one honest comparison is with an earlier reading, and it always names that reading's time.
//
// It is kept in this frame and, where the host has device storage, in one device record of scrambled ids, counts and times: no title,
// path or name (docs/ui/project-plans.md, "Done since the last reading"). Without that storage, and while the record cannot be read,
// the frame's memory alone is used; a record that could not be read is never written over. Nothing here says that anything was saved.
import { sha256Hex } from './change-digest-checkpoint.ts';
import type { DeviceStorage, DeviceStorageValue } from './device-choice.ts';
import { directoryKey } from './path.ts';

export const PLAN_SEEN_RECORD = 'plan-seen.v1';
export const PLAN_SEEN_LIMITS = {
  plans: 120, bytes: 32 * 1024,
  /** A plan with more open tasks is kept with its counts alone. */
  openTasks: 200,
  /** A plan that was not opened for so long is no longer compared, and leaves the record when it is next written. */
  unusedMs: 90 * 86_400_000,
  /** Readings without a longer pause are one sitting, which keeps its starting point. */
  pauseMs: 30 * 60_000,
  /** A reading that found nothing new is written only when the saved one is older than this. */
  rewriteMs: 5 * 60_000,
} as const;
const L = PLAN_SEEN_LIMITS, DEVICE = { scope: 'device' } as const, CODE = 8;

/** One reading. `open`: the codes of the tasks that were not done, one after another; null when they are not known. */
export interface SeenPoint { readonly at: number; readonly done: number; readonly total: number; readonly open: string | null }
/** `last` is the newest reading of the open plan, `base` the one the sitting it belongs to is compared with. */
export interface SeenEntry { readonly base: SeenPoint; readonly last: SeenPoint; /** Only the list was read, and no record had the plan: a saved entry is better. */ readonly listed?: true;
  /** `base` is what this frame read before it knew the record, so an earlier reading may be saved there. */ readonly first?: true }
export type SeenEntries = ReadonlyMap<string, SeenEntry>;
/** A reading as it is compared. `items` is null when only the list was read. */
export interface SeenReading {
  readonly at: number; readonly complete: boolean;
  readonly counts: { readonly total: number; readonly done: number; readonly unknown: number };
  readonly items: readonly { readonly key: string; readonly state: string }[] | null;
}
/** So many tasks more are done than at `at`; `keys` are those that were known and open then. */
export interface FreshTasks { readonly n: number; readonly at: number; readonly keys: ReadonlySet<string> }

/** Names a plan without saying which one it is. */
export const planSeenId = (account: string | null, directory: string, plan: { tool: string; path: string }): string =>
  sha256Hex(JSON.stringify([account || null, directoryKey(directory), plan.tool, plan.path])).slice(0, 16);

const coded = new WeakMap<object, ReadonlyMap<string, string>>();
/**
 * A code for each task's key. The service sends hashes, but a key is any text to the interface, so it is always hashed here. Tasks
 * that are written alike are told apart by their order alone (`key`, `key.2`), which says nothing once one of them is gone.
 */
function codesOf(items: NonNullable<SeenReading['items']>): ReadonlyMap<string, string> {
  const known = coded.get(items);
  if (known) return known;
  const keys = new Set(items.map(item => item.key)), alike = new Set<string>();
  for (const key of keys) { const first = /^(.+)\.\d+$/s.exec(key)?.[1]; if (first !== undefined && keys.has(first)) alike.add(first).add(key); }
  const codes = new Map([...keys].filter(key => !alike.has(key)).map(key => [key, sha256Hex(key).slice(0, CODE)]));
  coded.set(items, codes);
  return codes;
}

/** Whether a reading can be compared: it is whole, it has tasks, and the file tracks every one of them. */
const comparable = ({ complete, counts }: SeenReading): boolean => complete && counts.total > 0 && counts.unknown === 0;
function pointOf({ at, counts, items }: SeenReading): SeenPoint {
  const left = items?.length === counts.total ? items.filter(item => item.state !== 'done') : null, codes = left && left.length <= L.openTasks ? codesOf(items!) : null;
  return { at, done: counts.done, total: counts.total, open: codes && left!.map(item => codes.get(item.key) ?? '').join('') };
}
/** The reading that one made at `at` is compared with. */
const startAt = (entry: SeenEntry, at: number): SeenPoint => at - entry.last.at > L.pauseMs ? entry.last : entry.base;
/** Counts alone cannot name a task, so the first reading of the plan itself takes their place while nothing was done in between. */
const named = (start: SeenPoint, point: SeenPoint): SeenPoint => start.open === null && point.open !== null && start.done === point.done ? point : start;

/** What was done since the earlier reading, or null when nothing was or the two cannot be compared. */
export function freshTasks(entry: SeenEntry | undefined, reading: SeenReading): FreshTasks | null {
  if (!entry || !comparable(reading)) return null;
  const from = startAt(entry, reading.at), n = reading.counts.done - from.done, { items } = reading;
  if (n <= 0 || from.at > reading.at) return null;
  if (from.open === null || items === null) return { n, at: from.at, keys: new Set() };
  const open = new Set(from.open.match(/.{8}/g)), codes = codesOf(items);
  return { n, at: from.at, keys: new Set(items.filter(item => item.state === 'done' && open.has(codes.get(item.key) ?? '')).map(item => item.key)) };
}
/** The open plan was read: the only thing that moves an entry. A clock that went backwards starts it anew. */
export function touched(entry: SeenEntry | undefined, reading: SeenReading): SeenEntry | undefined {
  if (!comparable(reading)) return entry;
  const point = pointOf(reading);
  if (!entry || entry.last.at > point.at) return { base: point, last: point, first: true };
  const start = startAt(entry, point.at);
  return { base: named(start, point), last: point, ...((entry.first || entry.listed) && start === entry.base ? { first: true } : {}) };
}
/** The list was read: each plan it can tell the count of, and that has no entry, gets one. As many as there is room for, so that the plans of one list never take each other's place. */
export function listed(entries: SeenEntries, plans: readonly (readonly [string, SeenReading])[]): SeenEntries {
  const lacking = plans.filter(([id]) => !entries.has(id)), room = L.plans - (plans.length - lacking.length);
  const more = lacking.filter(([, reading]) => comparable(reading)).slice(0, Math.max(0, room)).map(([id, reading]) => { const point = pointOf(reading); return [id, { base: point, last: point, listed: true }] as const; });
  return more.length ? bounded(new Map<string, SeenEntry>([...entries, ...more])) : entries;
}
/** What the record and this frame know of one plan, put together. Another frame may have written since. */
export function joined(saved: SeenEntry | undefined, held: SeenEntry | undefined): SeenEntry | undefined {
  if (!held || (saved && (held.listed || held.last.at < saved.last.at))) return saved;
  if (!held.first) return held;
  // This frame began without what the record knows: its first reading follows the saved one. A later start is a reading of its own,
  // also when that one was not worth writing.
  return { base: saved && held.base.at > saved.last.at ? named(startAt(saved, held.base.at), held.base) : held.base, last: held.last };
}

const rowOf = (id: string, { base, last }: SeenEntry): DeviceStorageValue[] => [id, ...[base, last].map(at => [at.at, at.done, at.total, at.open])];
export const seenRecord = (entries: SeenEntries): { v: 1; plans: DeviceStorageValue[][] } => ({ v: 1, plans: [...entries].map(([id, entry]) => rowOf(id, entry)) });
/** The newest first, within the limits: the oldest plans lose their tasks first. The counts of 120 plans alone always fit. */
export function bounded(entries: SeenEntries): SeenEntries {
  const kept = [...entries].sort(([, a], [, b]) => b.last.at - a.last.at).slice(0, L.plans).map(([id, entry]): [string, SeenEntry] => [id, entry]);
  const size = (at: readonly [string, SeenEntry]) => JSON.stringify(rowOf(...at)).length + 1;
  let bytes = JSON.stringify(seenRecord(new Map())).length + kept.reduce((sum, at) => sum + size(at), 0);
  for (let i = kept.length - 1; i >= 0 && bytes > L.bytes; i--) {
    const [id, entry] = kept[i]!, bare: [string, SeenEntry] = [id, { ...entry, base: { ...entry.base, open: null }, last: { ...entry.last, open: null } }];
    bytes += size(bare) - size(kept[i]!);
    kept[i] = bare;
  }
  return new Map(kept);
}

/** Whether the plan was opened, or listed, lately enough to be compared. */
const inUse = ({ last }: SeenEntry, now: number): boolean => now - last.at <= L.unusedMs;

const need = (ok: boolean): void => { if (!ok) throw Error('read'); };
const whole = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
function savedPoint(value: unknown): SeenPoint {
  need(Array.isArray(value) && value.length === 4);
  const [at, done, total, open] = value as unknown[];
  need(whole(at) && whole(done) && whole(total) && done <= total && (open === null || (typeof open === 'string' && open.length <= L.openTasks * CODE && /^([0-9a-f]{8})*$/.test(open))));
  return { at: at as number, done: done as number, total: total as number, open: open as string | null };
}
/** Throws for a record it does not know. What is too old, and what a clock that was wrong has put into the future, is left out. */
export function savedEntries(value: unknown, now: number): SeenEntries {
  const entries = new Map<string, SeenEntry>();
  if (value === undefined) return entries;
  const r = value as { v?: unknown; plans?: unknown };
  need(typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).sort().join() === 'plans,v' && r.v === 1 && Array.isArray(r.plans) && r.plans.length <= L.plans);
  for (const row of r.plans as unknown[]) {
    need(Array.isArray(row) && row.length === 3 && typeof row[0] === 'string' && /^[0-9a-f]{16}$/.test(row[0]) && !entries.has(row[0]));
    const [id, base, last] = row as [string, unknown, unknown], entry = { base: savedPoint(base), last: savedPoint(last) };
    need(entry.base.at <= entry.last.at);
    entries.set(id, entry);
  }
  return new Map([...entries].filter(([, entry]) => entry.last.at <= now && inUse(entry, now)));
}
/** Whether an entry says more than the saved one. */
const worthSaving = (saved: SeenEntry | undefined, { last }: SeenEntry): boolean =>
  !saved || saved.last.done !== last.done || saved.last.total !== last.total || saved.last.open !== last.open || last.at - saved.last.at > L.rewriteMs;

export interface PlanSeenHooks {
  storage: DeviceStorage | null;
  /** The host advertises device storage now. */
  supported(): boolean;
  /** The record had something this frame did not know. */
  changed(): void;
  now(): number;
}
/**
 * What this frame knows of the plans it read. It outlives the readings: leaving Project plans and another folder keep it.
 * One pass at a time reads the record, joins it with what is held here, and writes. Two frames that write at the same moment can lose
 * one of the two readings. The one that stays has its own time, so what is said of it is still true; there is no lock.
 */
export class PlanSeen {
  private readonly hooks: PlanSeenHooks;
  private entries: SeenEntries = new Map();
  private saved: SeenEntries | null = null;
  private readonly ids = new Map<string, string>();
  private busy = false;
  private again = false;
  private disposed = false;
  constructor(hooks: PlanSeenHooks) { this.hooks = hooks; }

  id(account: string | null, directory: string, plan: { tool: string; path: string }): string {
    const name = JSON.stringify([account, directory, plan.tool, plan.path]);
    let id = this.ids.get(name);
    if (id === undefined) this.ids.set(name, id = planSeenId(account, directory, plan));
    return id;
  }
  /** What is held here grows old like the record: a frame may stay open for months. */
  private held(id: string): SeenEntry | undefined { const entry = this.entries.get(id); return entry && inUse(entry, this.hooks.now()) ? entry : undefined; }
  private forget(): void {
    const now = this.hooks.now(), kept = [...this.entries].filter(([, entry]) => inUse(entry, now));
    if (kept.length < this.entries.size) this.entries = new Map(kept);
  }
  fresh(id: string, reading: SeenReading): FreshTasks | null { return freshTasks(this.held(id), reading); }
  /** Read the record: with every reading of the list. */
  load(): void { void this.pass(); }
  listed(plans: readonly (readonly [string, SeenReading])[]): void {
    this.forget();
    const entries = listed(this.entries, plans);
    if (entries === this.entries) return;
    this.entries = entries;
    void this.pass();
  }
  touch(id: string, reading: SeenReading): void {
    this.forget();
    const entry = touched(this.entries.get(id), reading);
    if (!entry || !comparable(reading)) return;
    this.entries = bounded(new Map([...this.entries, [id, entry]]));
    if (!this.saved || worthSaving(this.saved.get(id), entry)) void this.pass();
  }
  dispose(): void { this.disposed = true; }

  private async pass(): Promise<void> {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try { do { this.again = false; await this.exchange(); } while (this.again && !this.disposed); } finally { this.busy = false; }
  }
  private async exchange(): Promise<void> {
    const { storage, supported } = this.hooks;
    if (!storage || !supported()) return;
    let saved: SeenEntries;
    try { saved = savedEntries(await storage.get(PLAN_SEEN_RECORD, DEVICE), this.hooks.now()); } catch { return; }
    this.saved = saved;
    const before = JSON.stringify(seenRecord(this.entries));
    this.forget();
    this.entries = bounded(new Map([...new Set([...saved.keys(), ...this.entries.keys()])].map(id => [id, joined(saved.get(id), this.entries.get(id))!])));
    const { entries } = this, record = seenRecord(entries);
    if (!this.disposed && JSON.stringify(record) !== before) this.hooks.changed();
    if (!supported() || ![...entries].some(([id, entry]) => worthSaving(saved.get(id), entry))) return;
    // What could not be written stays in this frame, and goes with the next reading.
    try { await storage.set(PLAN_SEEN_RECORD, record, DEVICE); this.saved = entries; } catch { /* Nothing was said to be saved. */ }
  }
}
