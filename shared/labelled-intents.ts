import type { DatabaseSync } from 'node:sqlite';
import { requireProgress as need } from './progress.ts';

// Outside the exact runs_* and cleanup_* formats: older companions can still
// open the database, but cannot create singleton authority beside live labels.
export const LIVE_DELEGATION_LIMIT = 128;
const definitions = {
  delegation_labels: `CREATE TABLE delegation_labels(source TEXT NOT NULL,parent TEXT NOT NULL,label TEXT NOT NULL,plan TEXT NOT NULL,oid TEXT NOT NULL,generation INTEGER NOT NULL,dispatch TEXT UNIQUE,cleanup_rev INTEGER NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384),PRIMARY KEY(source,parent,label))`,
  delegation_labels_legacy: `CREATE TRIGGER delegation_labels_legacy BEFORE INSERT ON runs_intents WHEN EXISTS(SELECT 1 FROM delegation_labels WHERE source=NEW.source AND parent=NEW.parent) OR (SELECT (SELECT count(*) FROM runs_intents)+(SELECT count(*) FROM delegation_labels))>=${LIVE_DELEGATION_LIMIT} BEGIN SELECT RAISE(ABORT,'delegation-label-conflict'); END`,
  delegation_labels_capture: `CREATE TRIGGER delegation_labels_capture AFTER UPDATE OF enabled ON meta WHEN NEW.enabled!=OLD.enabled BEGIN DELETE FROM delegation_labels; END`,
  delegation_labels_close: `CREATE TRIGGER delegation_labels_close AFTER UPDATE ON plans WHEN json_extract(NEW.snapshot,'$.lifecycle')!='active' BEGIN
    UPDATE receipts SET receipt=json_set(receipt,'$.labelledDelegation.state','retired','$.labelledDelegation.reason','closed') WHERE source=NEW.source AND plan=NEW.id AND oid IN(SELECT oid FROM delegation_labels WHERE source=NEW.source AND plan=NEW.id);
    DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.id; END`,
  delegation_labels_delete: `CREATE TRIGGER delegation_labels_delete AFTER DELETE ON plans BEGIN DELETE FROM delegation_labels WHERE source=OLD.source AND plan=OLD.id; END`,
  delegation_labels_run_delete: `CREATE TRIGGER delegation_labels_run_delete AFTER DELETE ON runs_rows WHEN EXISTS(SELECT 1 FROM delegation_labels WHERE dispatch=OLD.id) BEGIN DELETE FROM delegation_labels WHERE dispatch=OLD.id; END`,
  // A capable transaction reads the reservation before changing the call and
  // settles its receipt before committing. An old writer cannot do that, and
  // must not leave consumable authority when it finishes the same native call.
  delegation_labels_run_settle: `CREATE TRIGGER delegation_labels_run_settle AFTER UPDATE OF payload ON runs_rows WHEN json_extract(OLD.payload,'$.ran.dispatchState')='pending' AND json_extract(NEW.payload,'$.ran.dispatchState')!='pending' BEGIN DELETE FROM delegation_labels WHERE dispatch=NEW.id; END`,
  delegation_labels_dispatch: `CREATE INDEX delegation_labels_dispatch ON receipts(source,json_extract(receipt,'$.labelledDelegation.dispatchId')) WHERE json_type(receipt,'$.labelledDelegation.dispatchId')='text'`,
};
const cleanupGuards = {
  delegation_labels_archive_insert: `CREATE TRIGGER delegation_labels_archive_insert AFTER INSERT ON cleanup_state WHEN NEW.state!='visible' BEGIN DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.plan; END`,
  delegation_labels_archive_update: `CREATE TRIGGER delegation_labels_archive_update AFTER UPDATE ON cleanup_state WHEN NEW.state!='visible' BEGIN DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.plan; END`,
};
const normalize = (sql: string) => sql.trim().replace(/\s+/g, ' ');

export function labelledIntentsInstalled(db: DatabaseSync): boolean {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name='delegation_labels' OR name GLOB 'delegation_labels_*'").all();
  if (!rows.length) return false;
  const expected: Record<string, string> = { ...definitions, ...(rows.length > Object.keys(definitions).length ? cleanupGuards : {}) };
  need(rows.length === Object.keys(expected).length && rows.every(r => typeof r.name === 'string' && Object.hasOwn(expected,r.name) && normalize(String(r.sql)) === normalize(expected[r.name]!)), 'schema');
  return true;
}

/** An older binary may install cleanup for the first time. Until these
 * triggers exist, its cleanup generation still fences every old reservation. */
export function installLabelledCleanupGuards(db: DatabaseSync) {
  if (!labelledIntentsInstalled(db) || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cleanup_state'").get()) return;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='delegation_labels_archive_insert'").get())
    for (const sql of Object.values(cleanupGuards)) db.exec(sql);
}

export function installLabelledIntents(db: DatabaseSync) {
  if (!labelledIntentsInstalled(db)) for (const sql of Object.values(definitions)) db.exec(sql);
  installLabelledCleanupGuards(db);
}

/** Deliberately examine only the first 86 characters of the actual dispatch
 * description (80 label characters, brackets, prefix and one separator). */
export function dispatchLabel(description: unknown): string | null {
  if (typeof description !== 'string') return null;
  return /^\[ap:([A-Za-z0-9][A-Za-z0-9_.:-]{0,79})\](?: |(?![\s\S]))/.exec(description.slice(0, 86))?.[1] ?? null;
}
