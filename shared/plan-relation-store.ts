import type { DatabaseSync } from 'node:sqlite';
import { editDiscovery } from './task-discovery.ts';
import { createHash } from 'node:crypto';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { externalPrerequisite, singleUnmet, type DependencyPrerequisite } from './dependency-derivation.ts';
import { graphItems } from './plan-graph.ts';
import { PLAN_RELATIONS, RELATION_LIMITS, type PlanRelationsRead, type ChildPlanRead, type ChildPlanRollup, type ObservedTask, type RelationEndpoint } from './plan-relations.ts';
import { countItems, identifier, ProgressError, requireProgress as need, type Actor, type PlanGraphItem, type PlanState, type Request } from './progress.ts';

// Outside the cleanup/runs namespaces. No base table/history changes. An empty
// target_item denotes a plan-level reference.
const table = 'plan_relation_edges';
const retainedTasks = `SELECT json_extract(value,'$.id') FROM json_each(NEW.snapshot,'$.items')
  WHERE json_extract(value,'$.kind')='task' AND json_type(value,'$.id')='text'`;
const definitions = {
  [table]: `CREATE TABLE ${table} (
    source TEXT NOT NULL, plan TEXT NOT NULL, item TEXT NOT NULL, kind TEXT NOT NULL,
    target_plan TEXT NOT NULL, target_item TEXT NOT NULL, live INTEGER NOT NULL CHECK(live IN (0,1)),
    CHECK(plan<>target_plan), PRIMARY KEY(source,plan,kind,item,target_plan,target_item)
  ) WITHOUT ROWID`,
  plan_relation_incoming: `CREATE INDEX plan_relation_incoming ON ${table}(source,target_plan,kind,plan,item,target_item) WHERE live=1`,
  plan_relation_membership: `CREATE TRIGGER plan_relation_membership AFTER UPDATE OF snapshot ON plans
    WHEN json_extract(OLD.snapshot,'$.structuralRevision') <> json_extract(NEW.snapshot,'$.structuralRevision')
    BEGIN
      DELETE FROM ${table} WHERE source=OLD.source AND plan=OLD.id AND item NOT IN (${retainedTasks});
      UPDATE ${table} SET live=0 WHERE source=OLD.source AND target_plan=OLD.id AND live=1 AND target_item<>'' AND target_item NOT IN (${retainedTasks});
    END`,
  plan_relation_deleted: `CREATE TRIGGER plan_relation_deleted AFTER DELETE ON plans BEGIN
    DELETE FROM ${table} WHERE source=OLD.source AND plan=OLD.id;
    UPDATE ${table} SET live=0 WHERE source=OLD.source AND target_plan=OLD.id AND live=1;
  END`,
};
const normalize = (sql: string) => sql.trim().replace(/\s+/g, ' ');
function installed(db: DatabaseSync) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'plan_relation_*'").all();
  if (!rows.length) return false;
  const schema: Record<string, string> = definitions;
  need(rows.length === Object.keys(schema).length && rows.every(r => typeof r.name === 'string' && Object.hasOwn(schema, r.name) &&
    normalize(String(r.sql)) === normalize(schema[r.name])), 'schema');
  return true;
}

type Edge = { plan: string; item: string; target_plan: string; target_item: string; live: 0 | 1 };
type Snapshot = { revision: number; cleanupRev: number; visible: boolean; active: boolean; owner: unknown; items: Map<string, PlanGraphItem> };
const unknown = Symbol('unknown relation snapshot');
const columns = 'plan,item,target_plan,target_item,live';
const target = (r: Edge): RelationEndpoint => ({ plan: r.target_plan, item: r.target_item });
const dependent = (r: Edge): RelationEndpoint => ({ plan: r.plan, item: r.item });
const keyOf = (e: RelationEndpoint) => `${e.plan}/${e.item}`;

/** One bounded traversal per transaction. No scans of unlinked plans, no revision history. */
class RelationGraph {
  private readonly snapshots = new Map<string, Snapshot | null | typeof unknown>();
  private readonly outgoing = new Map<string, Map<string, Edge[]>>();
  private readonly checked = new Set<string>();
  private readonly cleanup: boolean;
  private readonly db: DatabaseSync;
  private readonly source: string;
  private bytes: number = RELATION_LIMITS.snapshotBytes;
  private visits: number = 0;
  limited = false;
  constructor(db: DatabaseSync, source: string) {
    this.db = db;
    this.source = source;
    this.cleanup = cleanupInstalled(db);
  }
  snapshot(plan: string) {
    if (this.snapshots.has(plan)) return this.snapshots.get(plan)!;
    if (this.snapshots.size >= RELATION_LIMITS.plans) { this.limited = true; return unknown; }
    const raw = this.db.prepare(`SELECT revision,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM plans WHERE source=? AND id=?`).get(this.bytes, this.source, plan);
    const state = this.cleanup ? cleanupState(this.db, this.source, plan) : undefined;
    let snapshot: Snapshot | null | typeof unknown = null;
    if (raw && state?.state !== 'deleted') {
      snapshot = unknown;
      if (typeof raw.snapshot === 'string') {
        this.bytes -= Buffer.byteLength(raw.snapshot);
        try {
          const p = JSON.parse(raw.snapshot);
          if (p?.sourceId === this.source && p.id === plan && p.revision === raw.revision && Number.isSafeInteger(p.revision) &&
              p.revision > 0 && ['active','finished','cancelled','failed'].includes(p.lifecycle)) {
            snapshot = { revision: p.revision, cleanupRev: Number(state?.generation ?? 0), visible: state?.state !== 'archived',
              active: p.lifecycle === 'active', owner: p.sessionId, items: new Map(graphItems(p.items).map(i => [i.id, i])) };
          }
        } catch (error) {
          if (!(error instanceof SyntaxError) && !(error instanceof ProgressError && error.code === 'corrupt')) throw error;
        }
      }
      if (snapshot === unknown) this.limited = true;
    }
    this.snapshots.set(plan, snapshot);
    return snapshot;
  }
  edges(e: RelationEndpoint) {
    let cached = this.outgoing.get(e.plan);
    if (!cached) {
      cached = new Map();
      const rows = this.db.prepare(`SELECT ${columns} FROM ${table} WHERE source=? AND plan=? AND kind='requires'
        ORDER BY item,target_plan,target_item LIMIT ?`).all(this.source, e.plan, RELATION_LIMITS.edges + 1) as Edge[];
      if (rows.length > RELATION_LIMITS.edges) this.limited = true;
      for (const row of rows) {
        const edges = cached.get(row.item) ?? [];
        edges.push(row); cached.set(row.item, edges);
      }
      this.outgoing.set(e.plan, cached);
    }
    return cached.get(e.item) ?? [];
  }
  observe(e: RelationEndpoint): ObservedTask | null {
    const p = this.snapshot(e.plan);
    if (!p || p === unknown || !p.visible) return null;
    const i = p.items.get(e.item);
    return i?.kind === 'task' ? { revision: p.revision, cleanupRev: p.cleanupRev, status: i.status } : null;
  }
  /** Walk the prospective/current combined graph. Retired edges do not reconnect. */
  acyclic(start: RelationEndpoint) {
    const visiting = new Set<string>();
    const stack = [{ e: start, exit: false }];
    while (stack.length) {
      if (++this.visits > RELATION_LIMITS.visits || this.limited) { this.limited = true; return false; }
      const { e, exit } = stack.pop()!;
      const key = keyOf(e);
      if (exit) { visiting.delete(key); this.checked.add(key); continue; }
      if (this.checked.has(key)) continue;
      if (visiting.has(key)) return false;
      const p = this.snapshot(e.plan);
      if (!p || p === unknown || p.items.get(e.item)?.kind !== 'task') { this.limited = true; return false; }
      visiting.add(key);
      stack.push({ e, exit: true });
      for (const id of p.items.get(e.item)!.dependencies) stack.push({ e: { plan: e.plan, item: id }, exit: false });
      for (const edge of this.edges(e)) if (edge.live) stack.push({ e: target(edge), exit: false });
    }
    return true;
  }
  unlocks(edge: Edge) {
    const p = this.snapshot(edge.plan);
    if (!p || p === unknown || !p.visible || !p.active) return false;
    const i = p.items.get(edge.item);
    if (i?.kind !== 'task' || i.status !== 'pending') return false;
    const facts: DependencyPrerequisite[] = i.dependencies.map(id => {
      const task = p.items.get(id)!; // graphItems validated local endpoints.
      return { kind: 'task', id, status: task.status };
    });
    for (const r of this.edges(dependent(edge))) facts.push(externalPrerequisite({ item: r.item, target: target(r), observed: r.live ? this.observe(target(r)) : null }));
    const only = singleUnmet(i.status, facts);
    return only?.kind === 'task' && only.id === edge.target_item && only.plan === edge.target_plan;
  }
}

/** Called only inside the normal, verified coordinator report transaction. */
export function editPlanRelation(db: DatabaseSync, local: PlanState, r: Request, child?: Actor) {
  const link = r.relation!;
  if (link.kind === 'discovered-from') return editDiscovery(db, local, r.item!, link.item, r.action === 'remove');
  need(local.items.some(i => i.id === r.item && i.kind === 'task'));
  const values = [local.sourceId, local.id, link.kind, r.item!, link.plan, link.kind === 'requires' ? link.item : ''] as const;
  const hasStorage = installed(db);
  if (r.action === 'remove') {
    need(hasStorage && db.prepare(`DELETE FROM ${table} WHERE source=? AND plan=? AND kind=? AND item=? AND target_plan=? AND target_item=?`).run(...values).changes === 1, 'not-found');
    return;
  }
  if (!hasStorage) for (const sql of Object.values(definitions)) db.exec(sql);
  const graph = new RelationGraph(db, local.sourceId);
  const p = graph.snapshot(link.plan);
  need(p !== unknown && (!p || p.visible), 'conflict');
  let live: boolean;
  if (link.kind === 'child-plan') {
    need(p && p.revision === link.targetRev, 'conflict');
    need(identifier(p.owner) && (p.owner === local.sessionId ||
      child?.sessionId === p.owner && child.sourceId === local.sourceId && child.verifiedSource &&
      child.ancestry?.includes(local.sessionId)), 'assignment');
    // Retired edges still occupy their row until explicitly removed, but do not
    // give a deleted identity new ancestry. Archived live edges can reappear.
    const occupied = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind='child-plan' AND item=? AND target_plan<>? LIMIT 1`);
    const incoming = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND target_plan=? AND kind='child-plan' AND live=1 LIMIT 1`);
    const outgoing = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind='child-plan' AND live=1 LIMIT 1`);
    need(!occupied.get(local.sourceId, local.id, r.item!, link.plan) && !incoming.get(local.sourceId, local.id) &&
      !outgoing.get(local.sourceId, link.plan), 'invalid');
    live = true;
  } else {
    // 0 expressly names an absent task (even in a present plan). A group is not a task.
    live = p?.items.get(link.item)?.kind === 'task';
    need(link.targetRev === (live ? p!.revision : 0), 'conflict');
  }
  db.prepare(`INSERT INTO ${table}(source,plan,kind,item,target_plan,target_item,live) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(source,plan,kind,item,target_plan,target_item) DO UPDATE SET live=excluded.live`).run(...values, Number(live));
  const count = db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind=? LIMIT ?)`)
    .get(local.sourceId, local.id, link.kind, RELATION_LIMITS.edges + 1);
  need(Number(count?.n) <= RELATION_LIMITS.edges, 'invalid');
  if (live && link.kind === 'requires') need(graph.acyclic({ plan: local.id, item: r.item! }), 'invalid');
}

function childObserver(db: DatabaseSync, source: string) {
  const graph = new RelationGraph(db, source);
  const facts = new Map<string, ChildPlanRead['rows'][number]['observed']>();
  return (plan: string, live: boolean) => {
    if (!live) return null;
    if (!facts.has(plan)) {
      const p = graph.snapshot(plan);
      if (p && p !== unknown && p.visible) {
        const items = [...p.items.values()];
        const { done, total } = countItems(items);
        facts.set(plan, { revision: p.revision, cleanupRev: p.cleanupRev, done, total,
          blocked: p.active && items.some(i => i.kind === 'task' && i.status === 'blocked') });
      } else facts.set(plan, null);
    }
    return facts.get(plan) ?? null;
  };
}

function readChildTasks(db: DatabaseSync, source: string, plan: string): ChildPlanRead | undefined {
  const outgoing = db.prepare(`SELECT ${columns} FROM ${table} WHERE source=? AND plan=? AND kind='child-plan'
    ORDER BY item,target_plan LIMIT ?`);
  const edges = outgoing.all(source, plan, RELATION_LIMITS.edges + 1) as Edge[];
  if (!edges.length) return undefined;
  const observe = childObserver(db, source);
  const rows = edges.slice(0, RELATION_LIMITS.edges).map(e => ({ plan: e.target_plan, item: e.item, observed: observe(e.target_plan, e.live === 1) }));
  return { coverage: edges.length <= RELATION_LIMITS.edges && rows.every(r => r.observed !== null) ? 'complete' : 'partial', rows };
}

/** Compact reads share the snapshot budget across the requested list page. */
export function childPlanRollups(db: DatabaseSync, source: string): (plan: string) => ChildPlanRollup | undefined {
  if (!installed(db)) return () => undefined;
  const observe = childObserver(db, source);
  const targets = db.prepare(`SELECT target_plan, max(live) AS live FROM ${table} WHERE source=? AND plan=? AND kind='child-plan'
    GROUP BY target_plan ORDER BY target_plan LIMIT ?`);
  return plan => {
    const rows = targets.all(source, plan, RELATION_LIMITS.plans + 1) as Pick<Edge, 'target_plan' | 'live'>[];
    if (!rows.length) return undefined;
    const plans = rows.slice(0, RELATION_LIMITS.plans).map(r => ({ plan: r.target_plan, observed: observe(r.target_plan, r.live === 1) }));
    return { coverage: rows.length <= RELATION_LIMITS.plans && plans.every(r => r.observed !== null) ? 'complete' : 'partial', plans };
  };
}

/** Read only; the caller pins the enclosing plan and verified store identity. */
export function projectPlanRelations(db: DatabaseSync, pin: Pick<PlanRelationsRead, 'source' | 'plan' | 'revision' | 'cleanupRev'>): PlanRelationsRead {
  const { source, plan } = pin;
  const requires: PlanRelationsRead['requires'] = [], requiredBy: PlanRelationsRead['requiredBy'] = [];
  let coverage: PlanRelationsRead['coverage'] = 'complete';
  let children: ChildPlanRead | undefined;
  if (installed(db)) {
    children = readChildTasks(db, source, plan);
    const read = (column: 'plan' | 'target_plan', live: string) => db.prepare(`SELECT ${columns} FROM ${table}
      WHERE source=? AND ${column}=? AND kind='requires' ${live} ORDER BY plan,item,target_plan,target_item LIMIT ?`)
      .all(source, plan, RELATION_LIMITS.edges + 1) as Edge[];
    const outgoing = read('plan', ''), incoming = read('target_plan', 'AND live=1');
    const graph = new RelationGraph(db, source);
    let valid = outgoing.length <= RELATION_LIMITS.edges && incoming.length <= RELATION_LIMITS.edges;
    for (const r of outgoing.slice(0, RELATION_LIMITS.edges)) {
      const observed = r.live ? graph.observe(target(r)) : null;
      const sound = !r.live || graph.acyclic(dependent(r));
      valid &&= sound;
      requires.push({ item: r.item, target: target(r), observed: sound ? observed : null });
    }
    for (const r of incoming.slice(0, RELATION_LIMITS.edges)) {
      const observed = graph.observe(dependent(r));
      const sound = graph.acyclic(dependent(r));
      valid &&= sound;
      requiredBy.push({ item: r.target_item, dependent: dependent(r), observed: sound ? observed : null,
        unlocks: sound && observed !== null && graph.observe(target(r)) !== null && graph.unlocks(r) });
    }
    if (!valid || graph.limited) {
      coverage = 'partial';
      for (const r of requiredBy) r.unlocks = false;
    }
  }
  const facts = { version: PLAN_RELATIONS, ...pin, coverage, requires, requiredBy, ...(children ? { children } : {}) } as const;
  return { ...facts, token: createHash('sha256').update(JSON.stringify(facts)).digest('hex') };
}
