import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { cleanupInstalled } from '../shared/cleanup.ts';
import { publishPrivateJson } from '../shared/managed-binding.ts';
import { privatePaths, windows, windowsPath } from '../shared/platform.ts';
import { identifier, LIMITS, type Envelope, type PlanSummaryRead, type SearchStateRow, type TurnObservation, type TurnObservationRead } from '../shared/progress.ts';
import { digest, type Store } from '../shared/store.ts';
import { fitsEvent, integer, liveTurnPin, matchedTurnPlans, readTurnFacts, record, turnActor, turnScope, TURN_OBSERVATION_LIMITS as L } from './turn-observation-evidence.ts';
import type { TurnEventMetadata } from './turn-event-ingress.ts';

const FILE = 'turn-observations.json';
type Mark = { at: number; session: string };
type Seen = Mark & { proof: string };
type Pin = Mark & { owner: string; proof: string; observation: TurnObservation };
type PlanMark = Mark | Pin;
type State = { scope: string | null; cutoff: number; events: Map<string, Seen>; sessions: Map<string, number>; plans: Map<string, PlanMark> };
type Identity = Pick<Envelope, 'storeId' | 'sourceBinding' | 'captureEnabled'>;
type Row = PlanSummaryRead | SearchStateRow;
const hash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const time = (v: unknown, min = 1): v is number => integer(v, min) && v <= 8_640_000_000_000_000;
const empty = (scope: string | null = null, cutoff = 0): State => ({ scope, cutoff, events: new Map(), sessions: new Map(), plans: new Map() });
const hasPin = (p: PlanMark): p is Pin => 'observation' in p;
const mark = (v: Record<string, unknown>) => time(v.at) && identifier(v.session);

function entries<T>(v: unknown, valid: (entry: unknown, key: string) => entry is T): Map<string, T> | null {
  if (!Array.isArray(v) || v.length > L.records) return null;
  const out = new Map<string, T>();
  for (const e of v) {
    if (!Array.isArray(e) || e.length !== 2 || !identifier(e[0]) || out.has(e[0]) || !valid(e[1], e[0])) return null;
    out.set(e[0], e[1]);
  }
  return out;
}

function observation(value: unknown, plan: string): value is TurnObservation {
  return record(value) && identifier(value.storeId) && identifier(value.source) && value.plan === plan &&
    integer(value.revision, 1) && integer(value.cleanupRev) &&
    (value.kind === 'turn-finished' || value.kind === 'turn-failed') && (value.role === 'main' || value.role === 'subagent') &&
    integer(value.workingTaskCount, 1) && value.workingTaskCount <= LIMITS.planItems;
}

function parseCache(bytes: Buffer): State | null {
  let v: unknown;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { return null; }
  if (!record(v) || v.version !== 1 || !(v.scope === null || hash(v.scope)) || !time(v.cutoff, 0)) return null;
  const events = entries<Seen>(v.events, (e): e is Seen => record(e) && mark(e) && hash(e.proof));
  const sessions = entries<number>(v.sessions, (entry): entry is number => time(entry));
  const plans = entries<PlanMark>(v.plans, (p, id): p is PlanMark => record(p) && mark(p) &&
    (!('observation' in p) || (identifier(p.owner) && hash(p.proof) && observation(p.observation, id) &&
     (p.observation.role === 'main' ? p.owner === p.session : p.owner !== p.session))));
  const cutoff = v.cutoff;
  if (!events || !sessions || !plans ||
      [...events.values()].some(e => e.at > cutoff && (sessions.get(e.session) ?? 0) < e.at) ||
      [...plans.values()].some(p => hasPin(p) && (sessions.get(p.session) ?? 0) < p.at)) return null;
  return { scope: v.scope, cutoff, events, sessions, plans };
}

function cacheLocation(dir: string) {
  if (!path.isAbsolute(dir) || path.resolve(dir) !== dir || (windows ? windowsPath(dir) !== dir : realpathSync(dir) !== dir) ||
      !lstatSync(dir).isDirectory() || !privatePaths([dir])) throw new Error('turn-cache-unavailable');
  return path.join(dir, FILE);
}

function load(file: string): State | null | undefined {
  const stat = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.nlink !== 1n || !privatePaths([file])) throw new Error('turn-cache-unavailable');
  if (stat.size > BigInt(L.cacheBytes)) return null;
  const fd = openSync(file, constants.O_RDONLY | (windows ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK));
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size) throw new Error('turn-cache-unavailable');
    const bytes = Buffer.alloc(Number(stat.size) + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (n === 0) break;
      offset += n;
    }
    return offset === Number(stat.size) ? parseCache(bytes.subarray(0, offset)) : null;
  } finally { closeSync(fd); }
}

function save(file: string, state: State) {
  const payload = { version: 1, scope: state.scope, cutoff: state.cutoff, events: [...state.events], sessions: [...state.sessions], plans: [...state.plans] };
  if (Buffer.byteLength(JSON.stringify(payload)) > L.cacheBytes) throw new Error('turn-cache-unavailable');
  publishPrivateJson(file, payload, !!lstatSync(file, { throwIfNoEntry: false }));
}

function retire(state: State, session: string, at: number) {
  for (const [plan, p] of state.plans) {
    if (p.session === session && p.at <= at) state.plans.set(plan, { session, at });
  }
}

function bound<T>(map: Map<string, T>, atOf: (value: T) => number, evict: (key: string, at: number) => void) {
  while (map.size > L.records) {
    let oldest: string | undefined, at = Infinity;
    for (const [key, value] of map) if (atOf(value) < at) { oldest = key; at = atOf(value); }
    map.delete(oldest!);
    evict(oldest!, at);
  }
}

function ordered(state: State, event: TurnEventMetadata) {
  const { eventId, sessionId: session, at, kind } = event;
  const proof = digest(JSON.stringify([session, at, kind, event.parentId, event.directory]));
  const prior = state.events.get(eventId);
  if (prior) {
    if (prior.proof === proof) return 'ignore';
    // Conflicting reuse never publishes new evidence, even with a new wire delivery id.
    const fence = Math.max(prior.at, at);
    retire(state, prior.session, fence);
    retire(state, session, fence);
    state.cutoff = Math.max(state.cutoff, fence);
    return 'retired';
  }
  const latest = state.sessions.get(session) ?? 0;
  if (at <= state.cutoff || at < latest) return 'ignore';
  state.events.set(eventId, { at, session, proof });
  state.sessions.set(session, at);
  const floor = (_: string, at: number) => { state.cutoff = Math.max(state.cutoff, at); };
  bound(state.events, m => m.at, floor);
  bound(state.sessions, at => at, (key, at) => { floor(key, at); retire(state, key, at); });
  if (kind === 'turn-started' || at === latest || at <= state.cutoff) {
    retire(state, session, at);
    return 'retired';
  }
  return 'accept';
}

/** A single replaceable file per host-supplied installation directory. */
export class TurnObservations {
  private failedThrough = 0;
  private hadCache = false;
  private readonly directory: string | undefined;
  private readonly now: () => number;
  constructor(directory: string | undefined, now = Date.now) {
    this.directory = directory;
    this.now = now;
  }

  observe(store: Store, event: TurnEventMetadata) {
    if (!this.directory || event.at > this.now()) return;
    const file = cacheLocation(this.directory);
    const disk = this.load(file);
    let changed: State | undefined;
    readTurnFacts(store, () => {
      const scope = turnScope(store);
      const state = this.scoped(disk, scope?.key ?? null);
      if (state !== disk && disk !== undefined) changed = state;
      if (!scope) return;
      const budget = { remaining: L.inputBytes };
      const actor = turnActor(store.db, scope.source, event.sessionId, budget);
      if (!actor || !fitsEvent(actor, event)) return;
      const decision = ordered(state, event);
      if (decision === 'ignore') return;
      changed = state;
      if (decision === 'retired' || event.kind === 'turn-started') return;
      for (const match of matchedTurnPlans(store.db, scope, actor, { ...event, kind: event.kind }, budget)) {
        const plan = match.observation.plan;
        const held = state.plans.get(plan);
        if (held && held.at > event.at) continue;
        const mark = { session: event.sessionId, at: event.at };
        state.plans.set(plan, held?.at === event.at ? mark : { ...mark, ...match });
      }
      bound(state.plans, p => p.at, (_, at) => { state.cutoff = Math.max(state.cutoff, at); });
    });
    if (changed) this.save(file, changed);
  }

  annotate<T extends Row>(store: Store, identity: Identity, rows: readonly T[]): readonly (T & TurnObservationRead)[] {
    if (!this.directory) return rows;
    try {
      const file = cacheLocation(this.directory);
      const disk = this.load(file);
      if (disk === undefined) return rows;
      let changed: State | undefined;
      const result = readTurnFacts(store, () => {
        const scope = turnScope(store, identity);
        const state = this.scoped(disk, scope?.key ?? null);
        if (state !== disk) changed = state;
        if (!scope || !state.plans.size) return rows;
        const installed = cleanupInstalled(store.db);
        const actors = new Map<string, ReturnType<typeof turnActor>>();
        let annotated = false;
        const data = rows.map(row => {
          const summary = 'sourceId' in row;
          const source = summary ? row.sourceId : row.source;
          const id = summary ? row.id : row.plan;
          const p = source === scope.source ? state.plans.get(id) : undefined;
          if (!p || !hasPin(p)) return row;
          const o = p.observation;
          if (!actors.has(p.session)) actors.set(p.session, turnActor(store.db, scope.source, p.session));
          if (o.source !== source || o.storeId !== identity.storeId || p.at > this.now() ||
              !liveTurnPin(store.db, installed, o, p.session, p.owner, p.proof, actors.get(p.session))) {
            state.plans.set(id, { session: p.session, at: p.at });
            changed = state;
            return row;
          }
          if ((summary ? row.lifecycle !== 'active' : !row.exists) || (row.cleanup?.state ?? 'visible') !== 'visible' ||
              row.revision !== o.revision || (row.cleanup?.revision ?? 0) !== o.cleanupRev) return row;
          // Serialize the allowlist, not arbitrary bytes from the optional cache.
          const { storeId, source: pinnedSource, plan, revision, cleanupRev, kind, role, workingTaskCount } = o;
          annotated = true;
          return { ...row, turnObservation: { storeId, source: pinnedSource, plan, revision, cleanupRev, kind, role, workingTaskCount } };
        });
        return annotated ? data : rows;
      });
      if (changed) this.save(file, changed);
      return result;
    } catch {
      // An optional observation must not take down normal reads.
      return rows;
    }
  }

  private scoped(disk: State | null | undefined, key: string | null) {
    const floor = this.failedThrough;
    if (disk && disk.scope === key && disk.cutoff >= floor) return disk;
    // An observed authority change or unreadable cache fences old deliveries.
    return empty(key, disk === undefined ? floor : Math.max(this.now(), disk?.cutoff ?? 0, floor));
  }

  private save(file: string, state: State) {
    try {
      if (!this.directory || cacheLocation(this.directory) !== file) throw new Error('turn-cache-unavailable');
      save(file, state);
      this.hadCache = true;
    } catch (error) { this.failedThrough = Math.max(this.failedThrough, this.now()); throw error; }
  }

  private load(file: string) {
    const disk = load(file);
    if (disk !== undefined) this.hadCache = true;
    else if (this.hadCache) {
      this.hadCache = false;
      this.failedThrough = Math.max(this.failedThrough, this.now());
    }
    return disk;
  }
}
