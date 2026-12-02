import type { DatabaseSync } from 'node:sqlite';
import { requireProgress as need, type PlanState } from './progress.ts';

const tasks = "SELECT json_extract(value,'$.id') FROM json_each(NEW.snapshot,'$.items') WHERE json_extract(value,'$.kind')='task'";
const schema = {
  task_discovery_origins: `CREATE TABLE task_discovery_origins (source TEXT NOT NULL, plan TEXT NOT NULL, task TEXT NOT NULL, origin TEXT NOT NULL,
    PRIMARY KEY(source,plan,task), CHECK(task<>origin)) WITHOUT ROWID`,
  task_discovery_revise: `CREATE TRIGGER task_discovery_revise AFTER UPDATE OF snapshot ON plans
    WHEN json_extract(OLD.snapshot,'$.structuralRevision') <> json_extract(NEW.snapshot,'$.structuralRevision')
    BEGIN DELETE FROM task_discovery_origins WHERE source=OLD.source AND plan=OLD.id AND (task NOT IN (${tasks}) OR origin NOT IN (${tasks})); END`,
  task_discovery_delete: `CREATE TRIGGER task_discovery_delete AFTER DELETE ON plans
    BEGIN DELETE FROM task_discovery_origins WHERE source=OLD.source AND plan=OLD.id; END`,
};

function installed(db: DatabaseSync) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'task_discovery_*'").all();
  if (!rows.length) return false;
  need(rows.length === Object.keys(schema).length && rows.every(r => typeof r.name === 'string' && Object.hasOwn(schema,r.name)
    && r.sql === schema[r.name as keyof typeof schema]), 'schema');
  return true;
}

/** Called inside the coordinator's revision-checked report transaction. */
export function editDiscovery(db: DatabaseSync, plan: PlanState, task: string, origin: string, remove: boolean) {
  need(task !== origin && [task, origin].every(id => plan.items.some(item => item.kind === 'task' && item.id === id)));
  const exists = installed(db);
  if (remove) {
    need(exists && db.prepare('DELETE FROM task_discovery_origins WHERE source=? AND plan=? AND task=? AND origin=?')
      .run(plan.sourceId,plan.id,task,origin).changes === 1, 'not-found');
    return;
  }
  if (!exists) for (const sql of Object.values(schema)) db.exec(sql);
  db.prepare(`INSERT INTO task_discovery_origins (source,plan,task,origin) VALUES(?,?,?,?)
    ON CONFLICT(source,plan,task) DO UPDATE SET origin=excluded.origin`).run(plan.sourceId,plan.id,task,origin);
}

export function discoveryOrigins(db: DatabaseSync, source: string, plan: string, ids: readonly string[]) {
  const origins = new Map<string,string>();
  if (!ids.length || !installed(db)) return origins;
  const rows = db.prepare('SELECT task,origin FROM task_discovery_origins WHERE source=? AND plan=? AND task IN (SELECT value FROM json_each(?))')
    .all(source,plan,JSON.stringify(ids));
  for (const row of rows) origins.set(String(row.task),String(row.origin));
  return origins;
}
