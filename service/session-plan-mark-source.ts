import { lstatSync } from 'node:fs';
import { ManagedBindingError } from '../shared/managed-binding.ts';
import { PlatformError } from '../shared/platform.ts';
import { ProgressError, requireProgress as need } from '../shared/progress.ts';
import { requireStoreDirectory, Store } from '../shared/store.ts';
import type { SetupController } from './setup-controller.ts';
import type { MarkSource } from './session-plan-mark-publisher.ts';
import { SESSION_PLAN_MARK_LIMITS as LIMITS, type SessionPlanMarksSnapshot } from './session-plan-marks-contract.ts';
import { projectSessionPlanMarks } from './session-plan-marks.ts';

type Select = SetupController['readManagedSelection'];
const unbound: SessionPlanMarksSnapshot = { scope: null, marks: [] };
// Revisit quiet expiry even when an input budget prevented projecting winners.
const MAX_PROJECTION_AGE_MS = 30_000;

function fileKey(path: string, contents: boolean) {
  const s = lstatSync(path, { bigint: true });
  return [s.dev, s.ino, s.birthtimeNs, s.mode, s.uid,
    ...(contents ? [s.size, s.mtimeNs, s.ctimeNs] : [])].join(':');
}

/** One read-only connection, no transaction held across ticks or SDK calls. */
export class SessionPlanMarkSource implements MarkSource {
  private store?: Store;
  private input?: { file: string; database: string; fileKey: string; dbKey: string; descriptor: string };
  private generation = 0;
  private wasVerified = false;
  private version?: number;
  private snapshot?: SessionPlanMarksSnapshot;
  private readAt = 0;
  private nextProjection = 0;
  private readonly select: Select;
  private readonly now: () => number;

  constructor(select: Select, now = Date.now) {
    this.select = select;
    this.now = now;
  }

  read(): SessionPlanMarksSnapshot {
    let selection;
    try { selection = this.select(); }
    catch (error) {
      // A rejected selector is unverified. An unexpected I/O fault alone must
      // not stand in for a successfully read empty or unbound projection.
      if (!(error instanceof ManagedBindingError || error instanceof ProgressError || error instanceof PlatformError)) throw error;
    }
    if (!selection?.binding.source.verified) {
      this.close();
      return unbound;
    }
    try {
      const { binding, file, descriptor } = selection, database = binding.database;
      const next = { file, database, descriptor, fileKey: fileKey(file, true), dbKey: fileKey(database, false) };
      const old = this.input;
      if (!old || old.file !== file || old.database !== database || old.descriptor !== descriptor ||
          old.fileKey !== next.fileKey || old.dbKey !== next.dbKey) {
        this.close();
        this.store = new Store(database, { readOnly: true, busyMs: 0 });
        this.input = next;
        this.generation++;
      } else {
        try { requireStoreDirectory(database); }
        catch (error) { this.close(); throw error; }
      }
      const now = this.now(), version = this.dataVersion();
      if (!this.snapshot || this.version !== version || now < this.readAt || now >= this.nextProjection) {
        // Revalidate full Store/source identity on a write from another
        // connection. A changed verification bit must withdraw existing marks.
        const store = this.store!;
        store.subagentRunStorage();
        const row = store.db.prepare(`SELECT m.store_id, s.verified, s.config_root, s.data_root
          FROM meta m LEFT JOIN sources s ON s.id=? WHERE m.singleton=1`).get(binding.source.id);
        need(row, 'corrupt');
        const verified = row.store_id === binding.storeId && row.verified === 1 &&
          row.config_root === binding.source.configRoot && row.data_root === binding.source.dataRoot;
        // Rebind the read helper if the stored source has been verified anew.
        if (verified && !store.verifiedReadSource()) store.bindReads(binding.source.id, true);
        const snapshot = verified ? projectSessionPlanMarks(store, this.generation, now) : unbound;
        if (this.wasVerified && !snapshot.scope) this.generation++;
        this.wasVerified = !!snapshot.scope;
        this.snapshot = snapshot;
        this.version = version;
        this.readAt = now;
        this.nextProjection = snapshot.marks.reduce((next, mark) =>
          Math.min(next, mark.reportedAtMs + LIMITS.quietMs), now + MAX_PROJECTION_AGE_MS);
      }
      return this.snapshot;
    } catch (error) {
      // A SQLite read failure cannot stand in for an empty desired set.
      this.snapshot = undefined;
      if (!this.input) this.close();
      throw error;
    }
  }

  isCurrent() {
    const input = this.input;
    if (!input) return true; // The only possible writes are withdrawals.
    const now = this.now();
    if (now < this.readAt || now >= this.nextProjection ||
        input.fileKey !== fileKey(input.file, true) || input.dbKey !== fileKey(input.database, false)) return false;
    requireStoreDirectory(input.database);
    return this.version === this.dataVersion();
  }

  private dataVersion() {
    return Number(this.store!.db.prepare('PRAGMA data_version').get()!.data_version);
  }

  close() {
    this.store?.close();
    this.store = undefined;
    this.input = undefined;
    this.snapshot = undefined;
    this.wasVerified = false;
  }
}
