import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';

/** Larger snapshots are not parsed for their lifecycle; the caller's own size rule decides. */
const LIFECYCLE_BYTES = 8 * 1024 * 1024;
/** The Store writes the identity fields and the lifecycle first, the document reference last. */
const HEAD_CHARACTERS = 2048, TAIL_BYTES = 2048;

const TEXT = String.raw`"(?:[^"\\]|\\.)*"`;
const HEAD = new RegExp(String.raw`^\{"id":(${TEXT}),"sourceId":(${TEXT}),"title":${TEXT},"sessionId":${TEXT},"revision":(\d+),"structuralRevision":(\d+),"lifecycle":"(active|finished|cancelled|failed)",`);
const LAST_FIELD = ',"document":{"';

export interface ScannedPlan {
  id: SQLOutputValue; revision: SQLOutputValue; bytes: SQLOutputValue;
  /** Archived, deleted or known to be over: skip it without a slot. Anything doubtful stays open. */
  closed: boolean;
}

/** What the Store wrote first for exactly this row, or null when its first characters do not show it. */
function readHead(head: string, source: string, id: string, revision: SQLOutputValue): { structure: number; lifecycle: string } | null {
  const m = HEAD.exec(head);
  return m && m[1] === JSON.stringify(id) && m[2] === JSON.stringify(source) && m[3] === String(revision) ? { structure: Number(m[4]), lifecycle: m[5]! } : null;
}
/**
 * Reads the structural revision the Store wrote for one recorded revision, from its first characters alone; null when they do not
 * show it. Every start, revision and commit of a plan raises it by one; nothing else changes it.
 */
export function recordedStructure(db: DatabaseSync, source: string, id: string): (revision: number) => number | null {
  const first = db.prepare(`SELECT substr(snapshot,1,${HEAD_CHARACTERS}) AS head FROM revisions WHERE source=? AND plan=? AND revision=?`);
  return revision => readHead(String(first.get(source, id, revision)?.head ?? ''), source, id, revision)?.structure ?? null;
}

/**
 * Whether the text still ends where the Store ended it. Quotes inside a stored string are
 * escaped, so the marker can only be the real field, and the rest of the text parses as the
 * end of the plan only when nothing after that field was cut off.
 */
function endsWhole(tail: string): boolean {
  const at = tail.indexOf(LAST_FIELD);
  if (at < 0) return false;
  try { JSON.parse(`{${tail.slice(at + 1)}`); return true; } catch { return false; }
}

/**
 * Walk one source in primary-key order, one row per call, so the caller can check
 * its deadline between rows. A single `lifecycle='active'` statement would instead
 * parse the whole plan history in one uninterruptible step. The start and the end of a
 * plan usually prove that it is over; only a plan they leave in doubt is parsed as a
 * whole. No plan text is returned.
 */
export function openPlanScan(db: DatabaseSync, source: string, cleanupInstalled: boolean): (after: string | null) => ScannedPlan | undefined {
  const row = (bound: string) => db.prepare(`SELECT p.id, p.revision, octet_length(p.snapshot) AS bytes,
      ${cleanupInstalled ? "EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=p.source AND c.plan=p.id AND c.state<>'visible')" : '0'} AS hidden,
      CASE WHEN octet_length(p.snapshot)<=${LIFECYCLE_BYTES} THEN substr(p.snapshot,1,${HEAD_CHARACTERS}) END AS head,
      CASE WHEN octet_length(p.snapshot)<=${LIFECYCLE_BYTES} THEN CAST(substr(CAST(p.snapshot AS BLOB),-${TAIL_BYTES}) AS TEXT) END AS tail
    FROM plans p WHERE p.source=? ${bound} ORDER BY p.id LIMIT 1`);
  const first = row(''), next = row('AND p.id>?');
  const whole = db.prepare(`SELECT CASE WHEN NOT json_valid(snapshot) THEN 0
      WHEN json_extract(snapshot,'$.lifecycle') IN ('finished','cancelled','failed') THEN 1
      ELSE 0 END AS closed FROM plans WHERE source=? AND id=?`);
  return after => {
    const r = after === null ? first.get(source) : next.get(source, after);
    if (!r) return undefined;
    const plan = (closed: boolean) => ({ id: r.id, revision: r.revision, bytes: r.bytes, closed });
    // A key that is not text cannot continue the walk, so leave it to the caller's checks.
    if (typeof r.id !== 'string') return plan(false);
    if (r.hidden === 1) return plan(true);
    if (typeof r.head !== 'string' || typeof r.tail !== 'string') return plan(false);
    const lifecycle = readHead(r.head, source, r.id, r.revision)?.lifecycle;
    if (lifecycle === 'active') return plan(false);
    if (lifecycle && endsWhole(r.tail)) return plan(true);
    return plan(whole.get(source, r.id)?.closed === 1);
  };
}
