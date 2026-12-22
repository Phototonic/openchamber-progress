// The two Beads reads: from a parsed request to its reply. It joins the finder (`beads-store.ts`), the private copies
// (`beads-copy.ts`), the commands (`beads-cli.ts`) and the model (`beads-model.ts`), all handed over by the caller. It opens
// no file and starts no process itself. The rules in words are in docs/contracts.md, "Beads issue reading".
//
// Every request goes: find the store afresh, compare it with the one the request names, check `bd`, take the freshness
// mark, then use the reading kept for that mark or make a copy and read it, and find the store once more before answering.
// One time limit covers all of it. A store that was replaced on the way is a conflict, whatever was read by then.
import {
  BEADS_LIMITS, beadsStoreKey,
  type BeadsGraphReply, type BeadsGraphRequest, type BeadsReason, type BeadsRefusalCode, type BeadsRootsReply, type BeadsRootsRequest, type BeadsStore, type BeadsStoreId, type BeadsStoreReason,
} from '../shared/beads.ts';
import type { BeadsCommands, CheckedBd } from './beads-cli.ts';
import type { BeadsCopies } from './beads-copy.ts';
import { beadsGraphReply, beadsRootsReply, unreadBeadsReply, type BeadsReading } from './beads-model.ts';
import type { BeadsStores, FoundBeadsStore } from './beads-store.ts';

export interface BeadsServiceParts {
  /** One object for the whole service run: its key makes the store tokens. */
  stores: BeadsStores;
  copies: Pick<BeadsCopies, 'copy' | 'blank' | 'shutdown'>;
  commands: Pick<BeadsCommands, 'check' | 'read' | 'shutdown'>;
}
export interface BeadsServiceOptions { requestDeadlineMs?: number; now?: () => number }
export type BeadsRouteResult<Reply> = { ok: true; reply: Reply } | { ok: false; code: BeadsRefusalCode };
export interface BeadsService {
  /** `gone` ends the request early, because nobody waits for its answer any more. */
  roots(request: BeadsRootsRequest, gone?: AbortSignal): Promise<BeadsRouteResult<BeadsRootsReply>>;
  graph(request: BeadsGraphRequest, gone?: AbortSignal): Promise<BeadsRouteResult<BeadsGraphReply>>;
  /** For the end of the service: ends every request, stops the commands and resolves once every copy is removed. The caller bounds the wait. */
  shutdown(): Promise<void>;
}

/** Whole readings kept in memory. Each may hold 10,000 issues, so only the stores looked at last. */
export const BEADS_READINGS_KEPT = 4;

type ReadyStore = Extract<BeadsStore, { state: 'ready' }>;
type UnreadStore = Exclude<BeadsStore, { state: 'ready' }>;
type Outcome = { kind: 'read'; reading: BeadsReading } | { kind: 'refused'; reason: BeadsStoreReason } | { kind: 'conflict' };
/** One copy and its reads, for every request that waits for them. */
interface Flight { outcome: Promise<Outcome>; waiting: number; stop: AbortController }

class Refusal extends Error {
  readonly code: BeadsRefusalCode;
  constructor(code: BeadsRefusalCode) { super(code); this.code = code; }
}
/** The request's time is over, its client left or the service ends. */
class Ended extends Refusal { constructor() { super('unavailable'); } }

const TIMED_OUT: BeadsReason = 'request-timed-out';
const LATE: BeadsReading = { reads: null, reasons: [TIMED_OUT] };

/** Waits no longer than the signal allows, even for a file system that does not answer. */
async function until<T>(end: AbortSignal, work: Promise<T>): Promise<T> {
  let onEnd: () => void = () => undefined;
  const ended = new Promise<void>(resolve => { onEnd = resolve; });
  end.addEventListener('abort', onEnd, { once: true });
  work.catch(() => undefined);
  try {
    if (!end.aborted) {
      const result = await Promise.race([work.then(value => ({ value })), ended]);
      if (result && !end.aborted) return result.value;
    }
    throw new Ended();
  } finally { end.removeEventListener('abort', onEnd); }
}

export function createBeadsService({ stores, copies, commands }: BeadsServiceParts, options: BeadsServiceOptions = {}): BeadsService {
  const deadlineMs = options.requestDeadlineMs ?? BEADS_LIMITS.requestDeadlineMs;
  const now = options.now ?? Date.now;
  const ending = new AbortController();

  const flights = new Map<string, Flight>();
  /** By store and program file, the last used at the end. */
  const kept = new Map<string, { mark: string; reading: BeadsReading }>();
  function keep(key: string, entry: { mark: string; reading: BeadsReading }): void {
    kept.delete(key);
    kept.set(key, entry);
    if (kept.size > BEADS_READINGS_KEPT) kept.delete(kept.keys().next().value!);
  }

  async function copyAndRead(store: FoundBeadsStore, bd: CheckedBd, key: string, signal: AbortSignal): Promise<Outcome> {
    const made = await copies.copy(store, signal);
    if (!made.ok) return made.reason === 'conflict' ? { kind: 'conflict' } : made.reason === TIMED_OUT ? { kind: 'read', reading: LATE } : { kind: 'refused', reason: made.reason as BeadsStoreReason };
    try {
      const result = await commands.read({ bd, copy: made.copy, signal });
      // The mark of what was copied: the store may have moved on since the request looked at it.
      if (result.kind === 'read' && result.reading.reasons.length === 0) keep(key, { mark: made.copy.mark, reading: result.reading });
      return result;
    } finally { await made.copy.release(); }
  }

  /**
   * Requests that saw the same moment of a store share one copy and its reads. These belong to all of them: they go on while
   * anyone waits, and no longer than one request may take, so that no copy grows old.
   */
  async function sharedRead(store: FoundBeadsStore, bd: CheckedBd, key: string, mark: string, end: AbortSignal): Promise<Outcome> {
    const name = JSON.stringify([key, mark]);
    let flight = flights.get(name);
    if (flight === undefined) {
      const stop = new AbortController();
      flight = { waiting: 0, stop, outcome: copyAndRead(store, bd, key, AbortSignal.any([stop.signal, AbortSignal.timeout(deadlineMs)])) };
      flights.set(name, flight);
    }
    const drop = (): void => { if (flights.get(name) === flight) flights.delete(name); };
    flight.waiting++;
    try { return await until(end, flight.outcome.finally(drop)); }
    finally { if (--flight.waiting === 0) { drop(); flight.stop.abort(); } }
  }

  async function read(request: { directory: string; listed?: string[] }, named: BeadsStoreId | null, end: AbortSignal): Promise<UnreadStore | { store: ReadyStore; reading: BeadsReading }> {
    const found = await until(end, stores.find({ directory: request.directory, listed: request.listed }));
    if (found.state === 'invalid') throw new Refusal('invalid');
    if (found.state === 'none') return { state: 'none' };
    if (found.state === 'refused') return { state: 'refused', reason: found.reason, version: null };
    const { store } = found;
    if (named !== null && !store.matches(named)) throw new Refusal('conflict');

    // The blank folder gets no signal of this request: the check is shared, and this request may end before the others.
    const checked = await until(end, commands.check({ excluded: store.folders, blank: () => copies.blank(store), signal: end }));
    if (checked.kind === 'ended') throw new Ended();
    if (checked.kind === 'conflict') throw new Refusal('conflict');
    if (checked.kind === 'refused') return { state: 'refused', reason: checked.reason, version: checked.version };
    const { bd } = checked;
    const ready: ReadyStore = { state: 'ready', id: store.id, location: store.location, version: bd.version };
    const key = JSON.stringify([beadsStoreKey('', store.id), bd.prepared.resolved.fingerprint]);

    try {
      for (;;) {
        const seen = await until(end, store.mark());
        if (!seen.ok) {
          if (seen.reason === 'conflict') throw new Refusal('conflict');
          return { state: 'refused', reason: seen.reason, version: null };
        }
        const known = kept.get(key);
        let outcome: Outcome;
        if (known?.mark === seen.mark) { keep(key, known); outcome = { kind: 'read', reading: known.reading }; }
        else outcome = await sharedRead(store, bd, key, seen.mark, end);
        if (outcome.kind === 'conflict') throw new Refusal('conflict');
        if (outcome.kind === 'refused') return { state: 'refused', reason: outcome.reason, version: null };
        // A read that others began ran out of its time, not of this request's: look again.
        if (outcome.reading.reasons.includes(TIMED_OUT)) continue;
        if (!await until(end, store.stillCurrent())) throw new Refusal('conflict');
        return { store: ready, reading: outcome.reading };
      }
    } catch (error) {
      if (error instanceof Ended && !ending.signal.aborted) return { store: ready, reading: LATE };
      throw error;
    }
  }

  async function answer<Reply>(
    request: { directory: string; listed?: string[] }, named: BeadsStoreId | null, gone: AbortSignal | undefined,
    unread: (store: UnreadStore) => Reply, whole: (store: ReadyStore, reading: BeadsReading) => Reply,
  ): Promise<BeadsRouteResult<Reply>> {
    const end = AbortSignal.any([ending.signal, AbortSignal.timeout(deadlineMs), ...(gone === undefined ? [] : [gone])]);
    try {
      const result = await read(request, named, end);
      return { ok: true, reply: 'reading' in result ? whole(result.store, result.reading) : unread(result) };
    } catch (error) { return { ok: false, code: error instanceof Refusal ? error.code : 'unavailable' }; }
  }

  return {
    roots: (request, gone) => answer(request, null, gone, store => unreadBeadsReply('roots', store), (store, reading) => beadsRootsReply(store, reading, { closed: request.closed === true }, now())),
    graph: (request, gone) => answer(request, request.store, gone, store => unreadBeadsReply('graph', store), (store, reading) => beadsGraphReply(store, reading, request.root, now())),
    async shutdown() {
      ending.abort();
      // The commands first: a copy is only removed once nothing runs in it.
      await Promise.allSettled([commands.shutdown(), copies.shutdown()]);
    },
  };
}
