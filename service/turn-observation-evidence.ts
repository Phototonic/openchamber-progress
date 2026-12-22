import type { DatabaseSync } from 'node:sqlite';
import { lstatSync } from 'node:fs';
import { cleanupInstalled, cleanupState } from '../shared/cleanup.ts';
import { openPlanScan } from '../shared/open-plan-scan.ts';
import { windows } from '../shared/platform.ts';
import { identifier, LIMITS, type Actor, type Envelope, type Item, type TurnObservation } from '../shared/progress.ts';
import { digest, recordedDirectorySpelling as spelling, type Store } from '../shared/store.ts';
import { runStorageCompatibility } from '../shared/subagent-runs.ts';
import type { TurnEventMetadata } from './turn-event-ingress.ts';

export const TURN_OBSERVATION_LIMITS = { slots: 64, snapshotBytes: 1024 * 1024, inputBytes: 8 * 1024 * 1024, scanMs: 100, records: 256, cacheBytes: 512 * 1024 } as const;
export const integer = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;
export const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const directory = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 4096 && !v.includes('\0');
const stamp = (v: unknown) => typeof v === 'string' && v.length === 24 && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v ? Date.parse(v) : NaN;

export function readTurnFacts<T>(store: Store, action: () => T): T {
  store.db.exec('BEGIN');
  try { const result = action(); store.db.exec('COMMIT'); return result; }
  catch (error) { try { store.db.exec('ROLLBACK'); } catch { /* original diagnostic wins */ } throw error; }
}

export function turnScope(store: Store, identity?: Pick<Envelope, 'storeId' | 'sourceBinding' | 'captureEnabled'>) {
  const source = store.verifiedReadSource();
  if (!identifier(source) || (identity && (!identity.captureEnabled || !identity.sourceBinding.verified || identity.sourceBinding.sourceId !== source))) return;
  const db = store.db;
  if (db.prepare('PRAGMA user_version').get()?.user_version !== 2) return;
  const meta = db.prepare('SELECT enabled,store_id FROM meta WHERE singleton=1').get();
  const row = db.prepare('SELECT verified,config_root,data_root FROM sources WHERE id=?').get(source);
  if (meta?.enabled !== 1 || !identifier(meta.store_id) || row?.verified !== 1 || !directory(row.config_root) || !directory(row.data_root)
      || (identity && identity.storeId !== meta.store_id)) return;
  const formats = runStorageCompatibility(db);
  let proof;
  if (formats !== 'absent') {
    // The compatibility check validates the owned capture-epoch trigger for
    // each recognized runs format without activating or upgrading any of them.
    const generation = db.prepare('SELECT generation FROM runs_format WHERE singleton=1').get()?.generation;
    if (integer(generation)) proof = ['runs', generation];
  } else {
    const sql = (name: string, type: string) => String(db.prepare('SELECT sql FROM sqlite_master WHERE name=? AND type=?').get(name, type)?.sql).trim().replace(/\s+/g, ' ');
    if (sql('delegation_control','table') === 'CREATE TABLE delegation_control(singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation INTEGER NOT NULL)' &&
        sql('delegation_capture_epoch','trigger') === 'CREATE TRIGGER delegation_capture_epoch AFTER UPDATE OF enabled ON meta WHEN NEW.enabled != OLD.enabled BEGIN UPDATE delegation_control SET generation=generation+1 WHERE singleton=1; END') {
      const control = store.delegationControl();
      if (control.enabled && integer(control.generation)) proof = ['delegation', control.generation];
    }
  }
  if (!proof) return;
  const object = lstatSync(store.file, { bigint: true });
  if (!object.isFile() || object.isSymbolicLink() || (windows && object.ino === 0n)) return;
  return { source, storeId: meta.store_id, key: digest(JSON.stringify([store.file, `${object.dev}:${object.ino}`, meta.store_id, source, row.config_root, row.data_root, proof])) };
}
type Scope = NonNullable<ReturnType<typeof turnScope>>;
type Budget = { remaining: number };

function actorRow(db: DatabaseSync, source: string, session: string, budget?: Budget) {
  const row = db.prepare('SELECT CASE WHEN length(CAST(actor AS BLOB))<=? THEN actor END AS actor FROM sessions WHERE source=? AND id=?')
    .get(Math.min(16384, budget?.remaining ?? 16384), source, session);
  if (!row) return undefined;
  if (typeof row.actor !== 'string') return null;
  if (budget) budget.remaining -= Buffer.byteLength(row.actor);
  const a: unknown = JSON.parse(row.actor);
  return record(a) && a.sourceId === source && a.sessionId === session && directory(a.directory) &&
    (a.projectId === undefined || directory(a.projectId)) &&
    (a.parentId === null ? Array.isArray(a.ancestry) && a.ancestry.length === 0 :
      identifier(a.parentId) && Array.isArray(a.ancestry) && a.ancestry[0] === a.parentId &&
      a.ancestry.length <= 32 && a.ancestry.every(identifier) && !a.ancestry.includes(session) && new Set(a.ancestry).size === a.ancestry.length)
    ? a as unknown as Actor : null;
}

export function turnActor(db: DatabaseSync, source: string, session: string, budget?: Budget) {
  const actor = actorRow(db, source, session, budget);
  if (actor?.verifiedSource !== true) return;
  const sources = db.prepare('SELECT id FROM sources ORDER BY id LIMIT ?').all(TURN_OBSERVATION_LIMITS.slots + 1);
  if (sources.length > TURN_OBSERVATION_LIMITS.slots) return;
  for (const other of sources) {
    if (other.id === source) continue;
    if (!identifier(other.id)) return;
    const competing = actorRow(db, other.id, session, budget);
    if (competing === null || (competing && competing.parentId === actor.parentId && spelling(competing.directory) === spelling(actor.directory))) return;
  }
  return actor;
}

export function actorProof(actor: Actor, owner: Actor = actor) {
  const facts = (a: Actor) => [a.sessionId, a.parentId, spelling(a.directory), a.projectId, a.ancestry];
  return digest(JSON.stringify([facts(actor), facts(owner)]));
}

export function fitsEvent(actor: Actor, event: TurnEventMetadata) {
  return actor.parentId === event.parentId && spelling(actor.directory) === spelling(event.directory);
}

export function childOf(child: Actor, owner: string) {
  const a = child.ancestry;
  return child.parentId !== null && Array.isArray(a) && a.length <= 32 && a[0] === child.parentId &&
    a.every(identifier) && !a.includes(child.sessionId) && new Set(a).size === a.length && a.includes(owner);
}

export function cleanupPin(db: DatabaseSync, installed: boolean, source: string, plan: string) {
  const state = installed ? cleanupState(db, source, plan) : undefined;
  if (!state) return 0;
  return state.state === 'visible' && integer(state.generation) ? state.generation : undefined;
}

function taskCount(p: Record<string, unknown>, actor: Actor, role: TurnObservation['role']) {
  if (!Array.isArray(p.items) || p.items.length > LIMITS.planItems || !Array.isArray(p.links) || p.links.length > 64) return 0;
  const items = new Map<string, Item>();
  for (const i of p.items) {
    if (!record(i) || !identifier(i.id) || items.has(i.id) || (i.kind !== 'task' && i.kind !== 'group') ||
      typeof i.status !== 'string' || !['pending', 'working', 'blocked', 'done', 'skipped'].includes(i.status) ||
      (i.assigneeSessionId !== undefined && !identifier(i.assigneeSessionId)) || (i.reporterSessionId !== undefined && !identifier(i.reporterSessionId))) return 0;
    items.set(i.id, i as unknown as Item);
  }
  const assigned = new Map<string, string>(), children = new Set<string>();
  for (const l of p.links) {
    if (!record(l) || !identifier(l.sessionId) || l.sessionId === p.sessionId || children.has(l.sessionId) ||
        !Array.isArray(l.itemIds) || l.itemIds.length > LIMITS.planItems) return 0;
    children.add(l.sessionId);
    for (const id of l.itemIds) {
      if (!identifier(id) || assigned.has(id) || items.get(id)?.kind !== 'task' || items.get(id)?.assigneeSessionId !== l.sessionId) return 0;
      assigned.set(id, l.sessionId);
    }
  }
  let count = 0;
  for (const i of items.values()) {
    if (i.assigneeSessionId !== assigned.get(i.id)) return 0;
    if (i.kind === 'task' && i.status === 'working' && (role === 'main' ?
      i.assigneeSessionId === undefined && i.reporterSessionId === actor.sessionId : assigned.get(i.id) === actor.sessionId)) count++;
  }
  return count;
}

/** Point-check actor before calling. Keyset discovery never trusts a partial task count. Clock injection is test-only. */
export function matchedTurnPlans(db: DatabaseSync, scope: Scope, actor: Actor, event: TurnEventMetadata & {kind: TurnObservation['kind']}, budget: Budget, now: () => number = () => performance.now()) {
  const matches: { observation: TurnObservation; owner: string; proof: string }[] = [];
  const installed = cleanupInstalled(db);
  const next = openPlanScan(db, scope.source, installed);
  const snapshot = db.prepare('SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS value FROM plans WHERE source=? AND id=?');
  const contribution = db.prepare('SELECT CASE WHEN length(CAST(payload AS BLOB))<=? THEN payload END AS value FROM contributions WHERE source=? AND plan=? AND revision=?');
  let after = '', slot = 0, passed = 0;
  while (slot < TURN_OBSERVATION_LIMITS.slots) {
    const from = now(), row = next(after);
    // Closed plans cost only time, so a long history cannot use up the slots.
    if (row?.closed) {
      if ((passed += now() - from) >= TURN_OBSERVATION_LIMITS.scanMs) break;
      after = String(row.id);
      continue;
    }
    slot++;
    if (!row || !identifier(row.id) || !integer(row.revision, 1) || !integer(row.bytes, 1)) break;
    const plan = after = row.id, revision = row.revision;
    if (row.bytes > TURN_OBSERVATION_LIMITS.snapshotBytes) continue;
    if (row.bytes > budget.remaining) break;
    const cleanupRev = cleanupPin(db, installed, scope.source, plan);
    if (cleanupRev === undefined) continue;
    budget.remaining -= row.bytes;
    const text = snapshot.get(row.bytes, scope.source, plan)?.value;
    if (typeof text !== 'string') continue;
    let p: unknown;
    try { p = JSON.parse(text); } catch { continue; } // An unreadable plan must not hide the others.
    if (!record(p) || p.id !== plan || p.sourceId !== scope.source || p.revision !== revision ||
        p.lifecycle !== 'active' || !identifier(p.sessionId) || !(stamp(p.reportedAt) < event.at)) continue;
    const role = p.sessionId === actor.sessionId ? 'main' : 'subagent';
    if (role === 'subagent' && !childOf(actor, p.sessionId)) continue;
    const workingTaskCount = taskCount(p, actor, role);
    if (!workingTaskCount) continue;
    const owner = role === 'main' ? actor : actorRow(db, scope.source, p.sessionId, budget);
    if (owner?.verifiedSource !== true) continue;
    // Even an automatic dispatch binding that leaves reportedAt unchanged
    // writes a contribution at its committed revision with the commit time.
    const payload = contribution.get(Math.min(65536, budget.remaining), scope.source, plan, revision)?.value;
    if (typeof payload !== 'string') continue;
    budget.remaining -= Buffer.byteLength(payload);
    const c: unknown = JSON.parse(payload);
    if (!record(c) || c.revision !== revision || !(stamp(c.reportedAt) < event.at)) continue;
    matches.push({ observation: { storeId: scope.storeId, source: scope.source, plan, revision, cleanupRev, kind: event.kind, role, workingTaskCount },
      owner: owner.sessionId, proof: actorProof(actor, owner) });
  }
  return matches;
}

export function liveTurnPin(db: DatabaseSync, installed: boolean, observation: TurnObservation, session: string, owner: string, proof: string, actor: Actor | undefined) {
  if (!actor || (observation.role === 'main' ? owner !== session : !childOf(actor, owner))) return false;
  const coordinator = owner === session ? actor : actorRow(db, observation.source, owner);
  return coordinator?.verifiedSource === true && actorProof(actor, coordinator) === proof &&
    cleanupPin(db, installed, observation.source, observation.plan) === observation.cleanupRev &&
    db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(observation.source, observation.plan)?.revision === observation.revision;
}
