/** Storage care: how much space the Store uses, compacting it, and its clean-up backups. The wire contract only. */
import { identifier, requireProgress as need } from './progress.ts';

/** Advertised as `storageCare` by ready health. */
export const STORAGE_CARE = 1;
export const STORAGE_ROUTES = { read: '/v1/setup/storage', compact: '/v1/setup/compact', removeBackups: '/v1/setup/remove-backups' } as const;
/** At most this many backups in one list, oldest first. One full list always fits into one removal request. */
export const BACKUP_LIST = 200;
/** The names `shared/cleanup.ts` gives its backups. Nothing else in the Store folder is ever listed or removed. */
export const BACKUP_NAME = /^cleanup-backup-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.sqlite$/;

/** Why a compaction did not happen. None of them changed the Store. When nobody can tell, the state is `unknown`. */
export const COMPACTION_REFUSALS = ['busy', 'corrupt', 'space', 'permission', 'journal-mode', 'conflict', 'binding', 'schema', 'storage'] as const;
export type CompactionRefusalCode = typeof COMPACTION_REFUSALS[number];
export type CompactionState =
  | { state: 'idle' }
  | { state: 'running'; phase: 'checking' | 'compacting' }
  | { state: 'done'; before: number; after: number }
  | { state: 'refused'; code: CompactionRefusalCode; neededBytes?: number }
  | { state: 'unknown' };
export interface CleanupBackup { name: string; bytes: number; createdAt: string }
export interface StorageRead { storeId: string; bytes: number; reclaimableBytes: number; backups: CleanupBackup[]; compaction: CompactionState }

function body(value: unknown, keys: string[]): Record<string, unknown> {
  need(value && typeof value === 'object' && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  need(Object.keys(r).every(k => keys.includes(k)) && identifier(r.storeId));
  need(r.confirmed === true);
  return r;
}
export function parseCompact(value: unknown): { storeId: string } {
  return { storeId: body(value, ['storeId', 'confirmed']).storeId as string };
}
export function parseRemoveBackups(value: unknown): { storeId: string; names: string[] } {
  const r = body(value, ['storeId', 'confirmed', 'names']), names = r.names;
  need(Array.isArray(names) && names.length > 0 && names.length <= BACKUP_LIST && new Set(names).size === names.length &&
    names.every(name => typeof name === 'string' && BACKUP_NAME.test(name)));
  return { storeId: r.storeId as string, names };
}
