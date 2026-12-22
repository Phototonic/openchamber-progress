import type { DatabaseSync } from 'node:sqlite';

/** An upload for a plan that was never created goes after this long without a new chunk. */
export const UPLOAD_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;
/** Work per accepted report: chunks examined, uploads dated, receipts read to date one. */
export const UPLOAD_SWEEP = { chunks: 32, dated: 4, staged: 1024, following: 256 } as const;

/** Call after saving the receipt, in its transaction. A commit needs every chunk
 * staged at the plan's current revision and revisions only grow, so a chunk staged
 * at an earlier one can never be committed. That covers the chunks a commit has
 * just published. Other plans get a small window from a random place, so chunks
 * that must stay cannot keep the sweep from reaching the rest. */
export function pruneUploads(db: DatabaseSync, source: string, plan: string, revision: number, now = Date.now(), position = Math.random()): void {
  db.prepare('DELETE FROM chunks WHERE source=? AND plan=? AND expected<?').run(source, plan, revision);
  const range = db.prepare('SELECT (SELECT min(rowid) FROM chunks) AS low,(SELECT max(rowid) FROM chunks) AS high').get()!;
  if (range.low === null) return;
  const start = Number(range.low) + Math.floor(position * (Number(range.high) - Number(range.low) + 1));
  const read = (bound: string, limit: number) => db.prepare(`SELECT rowid AS id,source,plan,owner,upload,expected FROM chunks WHERE rowid${bound}? ORDER BY rowid LIMIT ?`).all(start, limit);
  const window = read('>=', UPLOAD_SWEEP.chunks);
  window.push(...read('<', UPLOAD_SWEEP.chunks - window.length));
  const current = db.prepare('SELECT revision FROM plans WHERE source=? AND id=?');
  const orphans = new Map<string, [string, string, string, string]>();
  for (const row of window) {
    const key: [string, string, string, string] = [String(row.source), String(row.plan), String(row.owner), String(row.upload)];
    const owner = current.get(key[0], key[1]);
    if (!owner) { if (orphans.size < UPLOAD_SWEEP.dated) orphans.set(JSON.stringify(key), key); }
    else if (Number(owner.revision) > Number(row.expected)) db.prepare('DELETE FROM chunks WHERE rowid=?').run(row.id!);
  }
  for (const key of orphans.values()) if (lastStagedBefore(db, key[0], key[1], now - UPLOAD_EXPIRY_MS))
    db.prepare('DELETE FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=?').run(...key);
}

/** Chunks carry no time. Every receipt of a plan that was never created is a stage
 * receipt, and receipt row order is insertion order, so the first report accepted
 * after the newest one is no older than any of the plan's chunks. Stage and
 * delegation receipts name a revision they did not write and are not evidence.
 * Without evidence inside the bounds the answer is no. */
function lastStagedBefore(db: DatabaseSync, source: string, plan: string, cutoff: number): boolean {
  const staged = db.prepare('SELECT max(id) AS id,count(*) AS n FROM (SELECT rowid AS id FROM receipts WHERE source=? AND plan=? LIMIT ?)').get(source, plan, UPLOAD_SWEEP.staged + 1)!;
  if (staged.id === null || Number(staged.n) > UPLOAD_SWEEP.staged) return false;
  const next = db.prepare(`SELECT json_extract(c.payload,'$.reportedAt') AS at
    FROM (SELECT rowid AS id,source,plan,receipt FROM receipts WHERE rowid>? ORDER BY rowid LIMIT ?) r CROSS JOIN contributions c
    WHERE json_type(r.receipt,'$.staged') IS NULL AND json_type(r.receipt,'$.structuralRev')='integer'
      AND c.source=r.source AND c.plan=r.plan AND c.revision=json_extract(r.receipt,'$.rev')
    ORDER BY r.id LIMIT 1`).get(staged.id, UPLOAD_SWEEP.following);
  return Date.parse(String(next?.at)) < cutoff;
}
