import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';

/** Larger snapshots are not parsed for their lifecycle; the caller's own size rule decides. */
const LIFECYCLE_BYTES = 8 * 1024 * 1024;

export interface ScannedPlan {
  id: SQLOutputValue; revision: SQLOutputValue; bytes: SQLOutputValue;
  /** Archived, deleted or known to be over: skip it without a slot. Anything doubtful stays open. */
  closed: boolean;
}

/**
 * Walk one source in primary-key order, one row per call, so the caller can check
 * its deadline between rows. A single `lifecycle='active'` statement would instead
 * parse the whole plan history in one uninterruptible step. No plan text is returned.
 */
export function openPlanScan(db: DatabaseSync, source: string, cleanupInstalled: boolean): (after: string | null) => ScannedPlan | undefined {
  const row = (bound: string) => db.prepare(`SELECT p.id, p.revision, octet_length(p.snapshot) AS bytes, CASE
      ${cleanupInstalled ? "WHEN EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=p.source AND c.plan=p.id AND c.state<>'visible') THEN 1" : ''}
      WHEN octet_length(p.snapshot)>${LIFECYCLE_BYTES} THEN 0
      WHEN NOT json_valid(p.snapshot) THEN 0
      WHEN json_extract(p.snapshot,'$.lifecycle') IN ('finished','cancelled','failed') THEN 1
      ELSE 0 END AS closed
    FROM plans p WHERE p.source=? ${bound} ORDER BY p.id LIMIT 1`);
  const first = row(''), next = row('AND p.id>?');
  return after => {
    const r = after === null ? first.get(source) : next.get(source, after);
    // A key that is not text cannot continue the walk, so leave it to the caller's checks.
    return r && { id: r.id, revision: r.revision, bytes: r.bytes, closed: r.closed === 1 && typeof r.id === 'string' };
  };
}
