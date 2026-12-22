/** The version-checked Store transaction and the one mapping from SQLite failures to public codes. */
import type { DatabaseSync } from 'node:sqlite';
import { ProgressError, requireProgress as need, VERSION } from './progress.ts';

export function storageError(e: unknown): ProgressError {
  if (e instanceof ProgressError) return e;
  const err = e as { errcode?: number; message?: string };
  if ([5,6].includes(err?.errcode ?? 0) || /locked|busy/i.test(err?.message ?? '')) return new ProgressError('busy');
  if ([11,26].includes(err?.errcode ?? 0) || /malformed|not a database/i.test(err?.message ?? '')) return new ProgressError('corrupt');
  return new ProgressError('storage');
}

export function transaction<T>(db: DatabaseSync, write: boolean, action: () => T): T {
  try { db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN'); }
  catch (e) { throw storageError(e); }
  try { need(Number(db.prepare('PRAGMA user_version').get()!.user_version)===VERSION,'schema');const value = action(); db.exec('COMMIT'); return value; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* original diagnostic wins */ } throw storageError(e); }
}
