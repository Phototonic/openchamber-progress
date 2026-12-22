import type { DatabaseSync } from 'node:sqlite';
import { LIMITS } from './progress.ts';

/** An upload nobody committed is dropped after this long without a new chunk. */
export const UPLOAD_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;
/** Oldest uploads examined, and so removable, in one report transaction. */
export const UPLOAD_EXPIRY_BATCH = 4;
const upload = 'source=? AND plan=? AND owner=? AND upload=?';

/** The caller owns the transaction that publishes the upload. */
export function removeUpload(db: DatabaseSync, source: string, plan: string, owner: string, id: string): void {
  db.prepare(`DELETE FROM chunks WHERE ${upload}`).run(source, plan, owner, id);
}

/** Chunks carry no time, and earlier versions left committed uploads behind, so
 * age comes from the receipts written beside them. Receipt row order is insertion
 * order: the first accepted report after an upload's newest stage receipt was
 * stored no earlier than that chunk, so its time is a safe latest time for it.
 * Stage and delegation receipts name a revision they did not write and are never
 * evidence; without evidence the upload stays. Call after saving the current
 * receipt, so a report that continues an old upload keeps it. */
export function expireUploads(db: DatabaseSync, now = Date.now()): void {
  const oldest = new Map<string, [string, string, string, string]>();
  for (const row of db.prepare('SELECT source,plan,owner,upload FROM chunks ORDER BY rowid LIMIT ?').all(UPLOAD_EXPIRY_BATCH * LIMITS.chunks)) {
    const key: [string, string, string, string] = [String(row.source), String(row.plan), String(row.owner), String(row.upload)];
    oldest.set(JSON.stringify(key), key);
    if (oldest.size === UPLOAD_EXPIRY_BATCH) break;
  }
  for (const key of oldest.values()) {
    const [source, plan] = key;
    const staged = db.prepare(`SELECT max(rowid) AS id FROM receipts WHERE source=? AND plan=? AND json_type(receipt,'$.staged')='integer'
      AND json_extract(receipt,'$.rev') IN (SELECT expected FROM chunks WHERE ${upload})`).get(source, plan, ...key)!.id;
    if (staged === null) continue;
    const next = db.prepare(`SELECT json_extract(c.payload,'$.reportedAt') AS at FROM receipts r CROSS JOIN contributions c
      WHERE r.rowid>? AND json_type(r.receipt,'$.staged') IS NULL AND json_type(r.receipt,'$.structuralRev')='integer'
        AND c.source=r.source AND c.plan=r.plan AND c.revision=json_extract(r.receipt,'$.rev')
      ORDER BY r.rowid LIMIT 1`).get(staged);
    if (Date.parse(String(next?.at)) < now - UPLOAD_EXPIRY_MS) removeUpload(db, ...key);
  }
}
