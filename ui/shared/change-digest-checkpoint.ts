// Device-scoped "reviewed through revision N" markers for full-page History (docs/ui/document-history.md,
// Change digests). Only SDK `{scope:'device'}` storage, and only after the host advertises it:
// never instance storage or another fallback. The SDK has no compare-and-set, so every
// acknowledgement is its own immutable, revision-addressed key; readers take the highest valid one
// and a successful writer compacts only lower revisions of exactly its own context. Values hold the
// version, identity and revision alone: no titles, digest text, paths or report bodies.

export interface DeviceStorage {
  get(key: string, options: { scope: 'device' }): Promise<unknown>;
  set(key: string, value: never, options: { scope: 'device' }): Promise<void>;
  delete(key: string, options: { scope: 'device' }): Promise<void>;
  keys(options: { scope: 'device' }): Promise<string[]>;
}

/**
 * Persistent context of one plan baseline within SDK device storage (browser profile, runtime,
 * extension and installation). The integration account only partitions this preference; it is
 * not a host-user identity. People sharing the namespace and integration value share markers
 * across sessions, board filters, surfaces and frames. Frame/request/reading generations are
 * ephemeral guards and never part of it.
 */
export interface CheckpointIdentity {
  /** SDK connection.account: integration-link state, not a host login. Empty/missing uses null. */
  integrationAccount: string | null;
  storeId: string;
  binding: { sourceId: string | null; verified: boolean };
  source: string;
  plan: string;
}

export type CheckpointFailure = 'unsupported' | 'denied' | 'quota' | 'malformed' | 'failed' | 'disagreement';
export type CheckpointRead = { state: 'saved'; revision: number } | { state: 'absent' } | { state: 'unavailable'; reason: CheckpointFailure };
export type CheckpointWrite = { ok: true } | { ok: false; reason: CheckpointFailure };

export const CHECKPOINT_VERSION = 1;
const PREFIX = 'rv1.';
const DEVICE = { scope: 'device' } as const;
/** SDK namespace bound: a longer key list is not a reply this reader trusts. */
const KEYS_MAX = 2000;
const KEY = /^rv1\.([0-9a-f]{64})\.([1-9][0-9]{0,15})$/;
const SEEN_KEY = /^sv1\.([0-9a-f]{64})\.(o\.)?([1-9][0-9]{0,15})$/;

/** Canonical, versioned tuple. JSON null is the absent-integration-account sentinel, distinct from any string. */
export function canonicalIdentity(id: CheckpointIdentity) {
  return pointIdentity(id, 'review');
}

const pointIdentity = (id: CheckpointIdentity, kind: 'review' | 'seen') =>
  JSON.stringify([`agent-progress.${kind}`, CHECKPOINT_VERSION, id.integrationAccount || null, id.storeId, id.binding.sourceId, id.binding.verified, id.source, id.plan]);

export const contextHash = (id: CheckpointIdentity) => sha256Hex(canonicalIdentity(id));
/** `rv1.<sha256 of the canonical tuple>.<revision>`: at most 86 characters (SDK limit 128). */
export const checkpointKey = (id: CheckpointIdentity, revision: number) => `${PREFIX}${contextHash(id)}.${revision}`;

function parseKey(key: unknown): { hash: string; revision: number } | null {
  if (typeof key !== 'string') return null;
  const m = KEY.exec(key);
  const revision = m ? Number(m[2]) : NaN;
  return m && Number.isSafeInteger(revision) ? { hash: m[1], revision } : null;
}

function parseSeenKey(key: string) {
  const m = SEEN_KEY.exec(key);
  const revision = m ? Number(m[3]) : NaN;
  return m && Number.isSafeInteger(revision) ? { hash: m[1], revision, origin: !!m[2] } : null;
}

/** The whole stored value. Its identity is checked in full, so a hash collision cannot cross contexts. */
export const checkpointValue = (id: CheckpointIdentity, revision: number) => ({ v: CHECKPOINT_VERSION, id: canonicalIdentity(id), revision });
function validValue(value: unknown, id: CheckpointIdentity, revision: number) {
  return validPoint(value, canonicalIdentity(id), revision);
}

function validPoint(value: unknown, identity: string, revision: number) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 3 && v.v === CHECKPOINT_VERSION && v.id === identity && v.revision === revision;
}

function failureOf(error: unknown): CheckpointFailure {
  const code = typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : '';
  const message = error instanceof Error ? error.message : '';
  if (code === 'UNSUPPORTED') return 'unsupported';
  if (code === 'DENIED' || code === 'NOT_GRANTED') return 'denied';
  if (/quota|limit|exceed|full/i.test(message) || code === 'QUOTA') return 'quota';
  return 'failed';
}

async function deviceKeys(storage: DeviceStorage): Promise<string[] | CheckpointFailure> {
  let keys: unknown;
  try { keys = await storage.keys(DEVICE); } catch (error) { return failureOf(error); }
  if (!Array.isArray(keys) || keys.length > KEYS_MAX) return 'failed';
  return keys.filter((key): key is string => typeof key === 'string');
}

export class CheckpointStore {
  private readonly storage: DeviceStorage;
  private readonly supported: () => boolean;
  /** `supported`: the host advertised `features.deviceStorage === true` in its latest ready context. */
  constructor(storage: DeviceStorage, supported: () => boolean) { this.storage = storage; this.supported = supported; }

  private async ownKeys(hash: string): Promise<{ key: string; revision: number }[] | CheckpointFailure> {
    const keys = await deviceKeys(this.storage);
    if (typeof keys === 'string') return keys;
    const own: { key: string; revision: number }[] = [];
    for (const key of keys) { const k = parseKey(key); if (k && k.hash === hash) own.push({ key, revision: k.revision }); }
    return own.sort((a, b) => b.revision - a.revision);
  }

  /**
   * Highest valid acknowledgement of exactly this context. A confirmed absence is `absent` (an
   * initial view); every failure, a malformed highest record or persistent disagreement is
   * `unavailable`, never absent. A highest key that vanished between `keys` and `get` (concurrent
   * deletion) permits one bounded reread.
   */
  async read(id: CheckpointIdentity): Promise<CheckpointRead> {
    if (!this.supported()) return { state: 'unavailable', reason: 'unsupported' };
    const hash = contextHash(id);
    for (let attempt = 0; attempt < 2; attempt++) {
      const own = await this.ownKeys(hash);
      if (typeof own === 'string') return { state: 'unavailable', reason: own };
      if (!own.length) return { state: 'absent' };
      let value: unknown;
      try { value = await this.storage.get(own[0].key, DEVICE); } catch (error) { return { state: 'unavailable', reason: failureOf(error) }; }
      if (value === undefined) continue;
      return validValue(value, id, own[0].revision) ? { state: 'saved', revision: own[0].revision } : { state: 'unavailable', reason: 'malformed' };
    }
    return { state: 'unavailable', reason: 'disagreement' };
  }

  /**
   * Records `revision` under its own key (same identity and revision → the same value, so
   * concurrent writers are idempotent), then deletes only lower revisions of this exact context.
   * Compaction is best effort: a crash leaves redundant lower markers, never a falsely newer one.
   */
  async write(id: CheckpointIdentity, revision: number): Promise<CheckpointWrite> {
    if (!this.supported()) return { ok: false, reason: 'unsupported' };
    if (!Number.isSafeInteger(revision) || revision < 1) return { ok: false, reason: 'failed' };
    try { await this.storage.set(checkpointKey(id, revision), checkpointValue(id, revision) as never, DEVICE); } catch (error) { return { ok: false, reason: failureOf(error) }; }
    const own = await this.ownKeys(contextHash(id));
    if (typeof own !== 'string') for (const k of own) if (k.revision < revision) await this.storage.delete(k.key, DEVICE).catch(() => {});
    return { ok: true };
  }

  /** Authoritative deletion: remove this context's review and seen markers, including origins. */
  async forget(id: CheckpointIdentity) {
    if (!this.supported()) return;
    const keys = await deviceKeys(this.storage);
    if (typeof keys === 'string') return;
    const review = contextHash(id), seen = sha256Hex(seenIdentity(id));
    for (const key of keys) {
      if (parseKey(key)?.hash === review || parseSeenKey(key)?.hash === seen) {
        await this.storage.delete(key, DEVICE).catch(() => {});
      }
    }
  }
}

type SeenRead = { point: CheckpointRead; seed?: number };
type SeenKey = { key: string; revision: number; origin: boolean };
type Inventory = { seen: Map<string, SeenKey[]>; reviews: Map<string, SeenKey> };
const unavailable = (reason: CheckpointFailure): CheckpointRead => ({ state: 'unavailable', reason });
const seenIdentity = (id: CheckpointIdentity) => pointIdentity(id, 'seen');

/**
 * One bounded inventory shared by the return summary's admitted plans. Seen acknowledgements
 * are highest-wins. Before any acknowledgement, concurrent first observations are lowest-wins
 * under a distinct origin key: a later initializer that raced an empty inventory cannot
 * acknowledge over an earlier origin. History is read-only and only seeds a missing origin.
 */
export class SeenPointStore {
  private readonly storage: DeviceStorage;
  private readonly supported: () => boolean;
  private readonly maxDeletes: number;
  constructor(storage: DeviceStorage, supported: () => boolean, maxDeletes: number) {
    this.storage = storage;
    this.supported = supported;
    this.maxDeletes = maxDeletes;
  }

  private async inventory(): Promise<Inventory | CheckpointFailure> {
    if (!this.supported()) return 'unsupported';
    const keys = await deviceKeys(this.storage);
    if (typeof keys === 'string') return keys;
    const seen = new Map<string, SeenKey[]>(), reviews = new Map<string, SeenKey>();
    for (const key of keys) {
      const s = parseSeenKey(key), r = s ? null : parseKey(key);
      if (s) {
        const rows = seen.get(s.hash) ?? [];
        rows.push({ key, revision: s.revision, origin: s.origin });
        seen.set(s.hash, rows);
      } else if (r && (reviews.get(r.hash)?.revision ?? 0) < r.revision) {
        reviews.set(r.hash, { key, revision: r.revision, origin: false });
      }
    }
    return { seen, reviews };
  }

  private async value(row: SeenKey, identity: string): Promise<CheckpointRead | 'raced'> {
    try {
      const value = await this.storage.get(row.key, DEVICE);
      if (value === undefined) return 'raced';
      return validPoint(value, identity, row.revision) ? { state: 'saved', revision: row.revision } : unavailable('malformed');
    } catch (error) { return unavailable(failureOf(error)); }
  }

  /** One inventory, at most one reread for raced records; stop on retirement between RPCs. */
  async read(ids: readonly CheckpointIdentity[], current: () => boolean, seedHistory = false): Promise<SeenRead[]> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!current()) return [];
      const inv = await this.inventory();
      if (typeof inv === 'string') return ids.map(() => ({ point: unavailable(inv) }));
      const results: SeenRead[] = [];
      let retry = false;
      for (const id of ids) {
        if (!current()) return [];
        const identity = seenIdentity(id), rows = inv.seen.get(sha256Hex(identity)) ?? [];
        const selected = rows.reduce<SeenKey | undefined>((best, row) =>
          !best || (row.origin !== best.origin ? !row.origin : row.origin ? row.revision < best.revision : row.revision > best.revision) ? row : best, undefined);
        if (selected) {
          const point = await this.value(selected, identity);
          if (point === 'raced') retry = true;
          results.push({ point: point === 'raced' ? unavailable('disagreement') : point });
        } else {
          const previous = seedHistory ? inv.reviews.get(contextHash(id)) : undefined;
          const seed = previous ? await this.value(previous, canonicalIdentity(id)) : null;
          if (seed === 'raced') retry = true;
          results.push(seed === 'raced'
            ? { point: unavailable('disagreement') }
            : { point: { state: 'absent' }, ...(seed?.state === 'saved' ? { seed: seed.revision } : {}) });
        }
      }
      if (!retry || attempt === 1) return results;
    }
    return [];
  }

  /** Writes must follow a current, non-malformed read. Compaction never deletes a higher point. */
  async write(id: CheckpointIdentity, revision: number, origin: boolean, current: () => boolean): Promise<CheckpointWrite> {
    if (!current()) return { ok: false, reason: 'failed' };
    if (!this.supported()) return { ok: false, reason: 'unsupported' };
    if (!Number.isSafeInteger(revision) || revision < 1) return { ok: false, reason: 'failed' };
    const identity = seenIdentity(id), hash = sha256Hex(identity);
    const key = `sv1.${hash}.${origin ? 'o.' : ''}${revision}`;
    try { await this.storage.set(key, { v: CHECKPOINT_VERSION, id: identity, revision } as never, DEVICE); }
    catch (error) { return { ok: false, reason: failureOf(error) }; }
    if (!origin && current()) {
      const inv = await this.inventory();
      if (typeof inv !== 'string') {
        const older = (inv.seen.get(hash) ?? []).filter(row => row.revision < revision || row.origin && row.revision === revision);
        for (const row of older.slice(0, this.maxDeletes)) {
          if (!current()) break;
          await this.storage.delete(row.key, DEVICE).catch(() => {});
        }
      }
    }
    return { ok: true };
  }
}

// Synchronous SHA-256 (FIPS 180-4) over UTF-8: crypto.subtle is unavailable in some guest frames.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
export function sha256Hex(text: string) {
  const data = new TextEncoder().encode(text);
  const blocks = Math.ceil((data.length + 9) / 64);
  const bytes = new Uint8Array(blocks * 64);
  bytes.set(data); bytes[data.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(bytes.length - 8, Math.floor(data.length / 0x20000000)); view.setUint32(bytes.length - 4, (data.length << 3) >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(b * 64 + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, bb, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}
