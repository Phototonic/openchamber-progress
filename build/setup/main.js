// setup/cli.ts
import { readFileSync as readFileSync3 } from "node:fs";
import path7 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// shared/binding.ts
import { lstatSync as lstatSync2, readFileSync, realpathSync as realpathSync2 } from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";

// shared/platform.ts
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
var windows = process.platform === "win32";

class PlatformError extends Error {
  code;
  constructor(code) {
    super(code);
    this.code = code;
  }
}
function transientReadError(error) {
  const code = error?.code ?? "";
  return ["EMFILE", "ENFILE", "EIO", "EAGAIN", "EBUSY"].includes(code) || windows && ["EPERM", "EACCES"].includes(code);
}
function writerTarget(kind, value) {
  let current = path.resolve(value);
  const missing = [];
  while (!lstatSync(current, { throwIfNoEntry: false })) {
    const parent = path.dirname(current);
    if (parent === current)
      break;
    missing.unshift(path.basename(current));
    current = parent;
  }
  const canonical = path.join(realpathSync.native(current), ...missing);
  return `${kind}:${process.platform === "win32" ? canonical.toLowerCase() : canonical}`;
}
var writerPortDenylist = new Set([25565, 26000, ...Array.from({ length: 16 }, (_, i) => 27015 + i), 27036, 27037, 28015, 28016, 28017, 28960]);
var STEP_HEADROOM_MS = 2500;
var requestBudget;
var writerTargets;
function requirePlatformWriteBoundary(headroomMs = 0) {
  requestBudget?.require(headroomMs);
}
function requirePlatformStoreFence(database, dataRoot) {
  requestBudget?.require();
  const targets = requestBudget?.writerFence ? requestBudget.writerFence.targets ?? [] : writerTargets;
  if (targets && (!targets.includes(writerTarget("store", path.dirname(database))) || dataRoot !== undefined && !targets.includes(writerTarget("scope", dataRoot))))
    throw new PlatformError("managed-step-conflict");
}
function windowsPath(value, allowMissing = false) {
  return windowsPaths([value], allowMissing)[0];
}
function windowsPaths(values, allowMissing = false, database) {
  return values.map((file) => database === undefined ? windowsPathsInner(file, allowMissing) : withOptionalSqliteSidecar(database, file, () => windowsPathsInner(file, allowMissing), () => windowsPathsInner(file, true)));
}
function windowsPathsInner(value, allowMissing) {
  if (value.includes("\x00") || value.length > 4096 || !/^[a-z]:[\\/]/i.test(value))
    throw new PlatformError("path-unverified");
  const normalized = value.replaceAll("/", "\\");
  const parts = normalized.slice(3).split("\\").filter(Boolean);
  if (parts.some((p) => p === "." || p === ".." || /[<>:"|?*\x00-\x1f]/.test(p) || /[. ]$/.test(p) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(p)))
    throw new PlatformError("path-unverified");
  const clean = normalized.slice(0, 3) + parts.join("\\");
  let current = clean;
  const tail = [];
  while (!existsSync(current)) {
    const entry = lstatSync(current, { throwIfNoEntry: false });
    if (entry) {
      if (!entry.isSymbolicLink())
        try {
          statSync(current);
          continue;
        } catch (error) {
          if (transientReadError(error))
            throw error;
        }
      throw new PlatformError("symlink-escape");
    }
    if (!allowMissing)
      throw new PlatformError("path-unverified");
    tail.unshift(path.basename(current));
    const parent = path.dirname(current);
    if (parent === current)
      throw new PlatformError("path-unverified");
    current = parent;
  }
  for (let p = current;; p = path.dirname(p)) {
    if (lstatSync(p).isSymbolicLink())
      throw new PlatformError("symlink-escape");
    if (path.dirname(p) === p)
      break;
  }
  return path.join(realpathSync.native(current), ...tail);
}
var SQLITE_SIDECAR_SUFFIXES = ["-journal", "-wal", "-shm"];
function isSqliteSidecar(database, file) {
  return SQLITE_SIDECAR_SUFFIXES.some((suffix) => database + suffix === file);
}
function withOptionalSqliteSidecar(database, file, inspect, absent) {
  try {
    return inspect();
  } catch (error) {
    const e = error;
    const exact = e?.path === file || windows && typeof e?.path === "string" && path.normalize(e.path).toLowerCase() === path.normalize(file).toLowerCase();
    if (e?.code !== "ENOENT" || !exact || !isSqliteSidecar(database, file) || lstatSync(file, { throwIfNoEntry: false }))
      throw error;
    return absent();
  }
}
function isOwned(file) {
  if (windows) {
    lstatSync(file);
    return true;
  }
  return lstatSync(file).uid === process.getuid?.();
}
function sameWindowsDirectory(left, right) {
  return sameWindowsObject(left, right, true);
}
function sameWindowsObject(left, right, directory = false, options) {
  const [a, b] = windowsPaths([left, right], options?.allowMissing);
  const first = lstatSync(a, { bigint: true }), second = lstatSync(b, { bigint: true });
  return (!directory || first.isDirectory() && second.isDirectory()) && first.ino !== 0n && first.dev === second.dev && first.ino === second.ino;
}
function privatePaths(files) {
  return windows ? files.every((file) => {
    const s = lstatSync(file);
    return !s.isSymbolicLink() && (!s.isFile() || s.nlink === 1);
  }) : files.every((file) => {
    const s = lstatSync(file);
    return !s.isSymbolicLink() && s.uid === process.getuid?.() && (s.mode & 511) === (s.isDirectory() ? 448 : 384);
  });
}
function privateDirectory(file, recursive = false, creation) {
  if (creation) {
    requirePlatformWriteBoundary();
    if (recursive || creation.exclusive !== true || typeof creation.validate !== "function")
      throw new PlatformError("managed-step-conflict");
    creation.validate();
    const target = windows ? windowsPath(file, true) : file, parent = path.dirname(target);
    if (!path.isAbsolute(target) || path.resolve(target) !== target || !lstatSync(parent).isDirectory() || !windows && realpathSync(parent) !== parent || lstatSync(target, { throwIfNoEntry: false }))
      throw new PlatformError("path-unverified");
    requirePlatformWriteBoundary(STEP_HEADROOM_MS);
    try {
      if (windows)
        mkdirSync(target);
      else
        mkdirSync(target, { mode: 448 });
    } catch (error) {
      if (windows && error.code === "EEXIST")
        throw new PlatformError("path-unverified");
      throw error;
    }
    syncDirectory(path.dirname(target));
    return;
  }
  if (!windows) {
    mkdirSync(file, { recursive, mode: 448 });
    return;
  }
  const target = windowsPath(file, true);
  let missing = 0;
  for (let parent = target;!existsSync(parent); parent = path.dirname(parent))
    missing++;
  if (!recursive && missing > 1)
    throw new PlatformError("path-unverified");
  if (missing) {
    try {
      mkdirSync(target, { recursive });
    } catch (error) {
      if (["EEXIST", "ENOTDIR"].includes(error.code ?? ""))
        throw new PlatformError("path-unverified");
      throw error;
    }
  } else if (!lstatSync(target).isDirectory())
    throw new PlatformError("path-unverified");
}
function syncFile(file) {
  const fd = openSync(file, windows ? "r+" : "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function syncDirectory(dir) {
  if (windows)
    return;
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// shared/plan-relations.ts
var PLAN_RELATIONS = 1;
var RELATION_LIMITS = { edges: 128, plans: 32, visits: 4096, snapshotBytes: 8 * 1024 * 1024 };
function validRelation(value, localPlan, action) {
  if (!record(value) || !identifier(value.plan))
    return false;
  if (value.kind === "discovered-from")
    return value.plan === localPlan && identifier(value.item) && exact(value, "kind", "plan", "item");
  if (value.plan === localPlan)
    return false;
  const keys = action === "set" ? ["kind", "plan", "targetRev"] : ["kind", "plan"];
  if (value.kind === "child-plan")
    return exact(value, ...keys) && (action === "remove" || integer(value.targetRev, 1));
  return value.kind === "requires" && identifier(value.item) && exact(value, ...keys, "item") && (action === "remove" || integer(value.targetRev));
}
var record = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var integer = (v, min = 0) => Number.isSafeInteger(v) && Number(v) >= min;
var exact = (v, ...keys) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));

// shared/progress.ts
var VERSION = 2;
var LIMITS = { requestBytes: 16384, documentBytes: 262144, pageSize: 20, maxPageSize: 50, chunkItems: 50, chunks: 32, planItems: 1000, responseBytes: 1048576 };
var BLOCKER_LIMITS = { textCodeUnits: 512, snapshotVisits: 128, inputBytes: 8 * 1024 * 1024, taskEntries: 1000 };

class ProgressError extends Error {
  code;
  revision;
  hint;
  constructor(code, revision, hint) {
    super(code);
    this.code = code;
    this.revision = revision;
    if (code === "invalid")
      this.hint = hint;
  }
}
function requireProgress(value, code = "invalid", revision) {
  if (!value)
    throw new ProgressError(code, revision);
}
function countItems(items) {
  const leaves = items.filter((i) => i.kind === "task");
  const done = leaves.filter((i) => i.status === "done").length;
  const skipped = leaves.filter((i) => i.status === "skipped").length;
  return { done, total: leaves.length - skipped, remaining: leaves.length - skipped - done, skipped };
}
var SEARCH_LIMITS = { plans: 64, membershipRows: 128, inputBytes: 8 * 1024 * 1024, hits: 50, ancestors: 8, responseBytes: 256 * 1024, queryBytes: 16 * 1024, queryPoints: 256, tokens: 16, cursorBytes: 4096, stateKeys: 50 };
var REPORTED_DURATIONS_LIMITS = {
  snapshotVisits: BLOCKER_LIMITS.snapshotVisits,
  inputBytes: BLOCKER_LIMITS.inputBytes,
  taskEntries: BLOCKER_LIMITS.taskEntries
};
function identifier(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(value);
}
var BLOCKER_CATEGORIES = ["decision", "dependency", "review", "external", "other"];
function blockerText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= BLOCKER_LIMITS.textCodeUnits && !value.includes("\x00");
}
function validBlockerInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return false;
  const b = value;
  return Object.keys(b).every((k) => ["category", "reason", "nextAction"].includes(k)) && (b.category === undefined || typeof b.category === "string" && BLOCKER_CATEGORIES.includes(b.category)) && (b.reason === undefined || blockerText(b.reason)) && (b.nextAction === undefined || blockerText(b.nextAction));
}
function validBlockerAnnotation(value, revision) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return false;
  const b = value;
  return Object.keys(b).every((k) => ["category", "reason", "nextAction", "reportedRevision", "reportedAt", "reporterSessionId", "attributedSessionId", "mode", "validAtRevision"].includes(k)) && (b.category === undefined || typeof b.category === "string" && BLOCKER_CATEGORIES.includes(b.category)) && (b.reason === undefined || blockerText(b.reason)) && (b.nextAction === undefined || blockerText(b.nextAction)) && Number.isSafeInteger(b.reportedRevision) && Number(b.reportedRevision) > 0 && Number(b.reportedRevision) <= revision && Number.isSafeInteger(b.validAtRevision) && b.validAtRevision === revision && typeof b.reportedAt === "string" && Number.isFinite(Date.parse(b.reportedAt)) && new Date(b.reportedAt).toISOString() === b.reportedAt && identifier(b.reporterSessionId) && identifier(b.attributedSessionId) && (b.mode === "direct" && b.reporterSessionId === b.attributedSessionId || b.mode === "parent-relay" && b.reporterSessionId !== b.attributedSessionId);
}
function parseRequest(value) {
  const r = parseReportRequest(value);
  requireProgress(r.op !== "handoff");
  return r;
}
function parseReportRequest(value) {
  validRequest(value && typeof value === "object" && !Array.isArray(value), "request");
  if (value.op === "handoff") {
    const r = value;
    requireProgress(Object.keys(r).every((k) => ["op", "oid", "summary", "outcome", "taskUpdate"].includes(k)) && identifier(r.oid) && typeof r.summary === "string" && r.summary.trim().length > 0 && r.summary.length <= 200 && !/[\u0000\r\n\u2028\u2029]/.test(r.summary) && ["done", "partial", "blocked"].includes(r.outcome) && Buffer.byteLength(JSON.stringify(r)) <= LIMITS.requestBytes);
    if (Object.hasOwn(r, "taskUpdate")) {
      const t = r.taskUpdate;
      requireProgress(t && typeof t === "object" && !Array.isArray(t) && Object.keys(t).every((k) => ["plan", "rev", "changes"].includes(k)));
      const change = parseRequest({ op: "change", oid: r.oid, ...t });
      requireProgress(new Set(change.changes.map((c) => c.id)).size === change.changes.length);
    }
    return JSON.parse(JSON.stringify(r));
  }
  const r = value;
  const fields = {
    start: ["title", "items", "source"],
    read: ["page"],
    change: ["changes", "attributed"],
    revise: ["title", "items", "reopen"],
    stage: ["upload", "chunk", "items", "reopen"],
    commit: ["upload", "chunks", "title", "reopen"],
    link: ["child", "assign"],
    delegate: ["assign", "label"],
    bind: ["source", "confirm"],
    finish: ["outcome", "changes"],
    relate: ["item", "action", "relation"]
  };
  validRequest(Object.hasOwn(fields, r.op), "op");
  validRequest(identifier(r.plan), "plan");
  const allowed = ["op", "plan", ...r.op === "read" ? [] : ["oid", "rev"], ...fields[r.op]];
  validRequest(Object.keys(r).every((k) => allowed.includes(k)), "fields");
  requireProgress(Buffer.byteLength(JSON.stringify(r)) <= LIMITS.requestBytes);
  if (r.op !== "read") {
    validRequest(identifier(r.oid), "oid");
    validRequest(Number.isSafeInteger(r.rev) && r.rev >= 0, "rev");
  }
  if (r.page !== undefined)
    requireProgress(Number.isSafeInteger(r.page) && r.page >= 0);
  if (r.title !== undefined)
    validRequest(typeof r.title === "string" && r.title.trim().length > 0 && r.title.length <= 256, "title");
  if (r.source !== undefined)
    validRequest(typeof r.source === "string" && r.source.length > 0 && r.source.length <= 4096 && !r.source.includes("\x00"), "source");
  for (const f of ["confirm", "reopen"])
    if (r[f] !== undefined)
      requireProgress(typeof r[f] === "boolean");
  if (r.items !== undefined) {
    validRequest(Array.isArray(r.items) && r.items.length <= LIMITS.chunkItems, "items");
    for (const i of r.items) {
      validRequest(i && Object.keys(i).every((k) => ["id", "title", "kind", "status", "parentId", "dependencies", "blocker"].includes(k)) && identifier(i.id) && typeof i.title === "string" && i.title.trim().length > 0 && i.title.length <= 512 && ["task", "group"].includes(i.kind), "items");
      if (i.status !== undefined)
        validRequest(["pending", "working", "blocked", "done", "skipped"].includes(i.status), "items");
      if (i.parentId !== undefined)
        validRequest(identifier(i.parentId), "items");
      if (i.dependencies !== undefined)
        validRequest(Array.isArray(i.dependencies) && i.dependencies.length <= 16 && i.dependencies.every(identifier), "items");
      if (Object.hasOwn(i, "blocker"))
        requireProgress(i.kind === "task" && (i.blocker === null || validBlockerInput(i.blocker)) && (i.blocker === null || i.status === undefined || i.status === "blocked"));
    }
  }
  if (r.changes !== undefined)
    requireProgress(Array.isArray(r.changes) && r.changes.length > 0 && r.changes.length <= 50 && r.changes.every((c) => c && Object.keys(c).every((k) => ["id", "status", "blocker"].includes(k)) && identifier(c.id) && ["pending", "working", "blocked", "done", "skipped"].includes(c.status) && (!Object.hasOwn(c, "blocker") || c.blocker === null || c.status === "blocked" && validBlockerInput(c.blocker))));
  if (r.child !== undefined)
    requireProgress(identifier(r.child));
  if (r.attributed !== undefined)
    requireProgress(identifier(r.attributed));
  if (r.assign !== undefined)
    requireProgress(Array.isArray(r.assign) && r.assign.length <= LIMITS.planItems && r.assign.every(identifier));
  if (Object.hasOwn(r, "label"))
    requireProgress(identifier(r.label));
  if (r.upload !== undefined)
    requireProgress(identifier(r.upload));
  if (r.chunk !== undefined)
    requireProgress(Number.isInteger(r.chunk) && r.chunk >= 0 && r.chunk < LIMITS.chunks);
  if (r.chunks !== undefined)
    requireProgress(Number.isInteger(r.chunks) && r.chunks > 0 && r.chunks <= LIMITS.chunks);
  if (r.outcome !== undefined)
    requireProgress(["finished", "cancelled", "failed"].includes(r.outcome));
  validRequest(r.op !== "start" || !!r.title && !!r.items, "start");
  requireProgress(r.op !== "change" || !!r.changes);
  requireProgress(r.op !== "revise" || !!r.items || !!r.title);
  requireProgress(r.op !== "stage" || !!r.upload && r.chunk !== undefined && !!r.items);
  requireProgress(r.op !== "commit" || !!r.upload && !!r.chunks);
  requireProgress(r.op !== "link" || !!r.child && !!r.assign);
  requireProgress(r.op !== "delegate" || Array.isArray(r.assign) && r.assign.length <= 50 && new Set(r.assign).size === r.assign.length);
  requireProgress(r.op !== "bind" || !!r.source);
  requireProgress(r.op !== "finish" || !!r.outcome);
  validRequest(r.op !== "relate" || identifier(r.item) && (r.action === "set" || r.action === "remove") && validRelation(r.relation, r.plan, r.action), "relate");
  return JSON.parse(JSON.stringify(r));
}
var BLOCKER_SCHEMA = { anyOf: [{ type: "null" }, { type: "object", additionalProperties: false, properties: { category: { type: "string", enum: ["decision", "dependency", "review", "external", "other"] }, reason: { type: "string", minLength: 1, maxLength: 512 }, nextAction: { type: "string", minLength: 1, maxLength: 512 } } }], description: "Blocked tasks only. Optional complete replacement: category, nonblank reason and nextAction (each at most 512 JS code units, no NUL). Null clears details, not status; omit to retain only verified-current details." };
var BLOCKER_AGAIN = { anyOf: BLOCKER_SCHEMA.anyOf };
var VALIDATION_HINTS = {
  request: "Send one request object.",
  op: "Use a supported op: start, read, change, revise, stage, commit, link, delegate, bind, finish, handoff or relate.",
  relate: "Relate needs an existing local task, action set or remove, and exact target plan. Only requires names a target item. Set needs its observed plan revision (0 is only for absent requires tasks); remove omits it.",
  plan: "Use one concrete plan identifier (1-80 letters, digits, _, ., : or -, starting with a letter or digit); read does not accept wildcards.",
  fields: "Remove unsupported fields for this op. Read accepts only op, plan and optional 0-based page; omit page for a compact summary without items, or set page for paged detail. Mutations also require oid and rev.",
  oid: "Every mutation requires oid: a fresh identifier (1-80 letters, digits, _, ., : or -, starting with a letter or digit). Reuse only for an identical retry.",
  rev: "Every mutation requires rev: a nonnegative safe integer. Use rev:0 for a new start; read the current revision before updating.",
  title: "Use a nonempty title of at most 256 characters.",
  source: "Optional source must be a nonempty path string of at most 4096 characters without NUL.",
  items: "Items must be an array of at most 50 entries, each with id, nonempty title (at most 512 characters) and kind task or group; use valid statuses and identifiers.",
  start: "Start requires title and items, plus oid and rev. Use rev:0 for a new plan and include the complete item structure.",
  change: "Change updates existing task IDs only. Groups are not work: set a group status or change the item structure with revise."
};
function validRequest(value, hint) {
  if (!value)
    throw new ProgressError("invalid", undefined, VALIDATION_HINTS[hint]);
}

// shared/binding.ts
function readBinding(file) {
  const p = file instanceof URL ? file : path2.resolve(file);
  const stat = lstatSync2(p);
  requireProgress(!stat.isSymbolicLink() && stat.isFile() && (windows ? sameWindowsObject(windowsPath(file instanceof URL ? fileURLToPath(file) : file), realpathSync2.native(p)) && privatePaths([realpathSync2.native(p)]) : stat.uid === process.getuid?.() && (stat.mode & 511) === 384), "binding");
  const b = JSON.parse(readFileSync(p, "utf8"));
  requireProgress(b.protocolVersion === VERSION && b.schemaVersion === VERSION, "schema");
  requireProgress(typeof b.installId === "string" && typeof b.version === "string" && typeof b.storeId === "string" && path2.isAbsolute(b.database) && path2.basename(b.database) === "progress.sqlite", "binding");
  requireProgress(b.source && typeof b.source.id === "string" && typeof b.source.verified === "boolean", "binding");
  const roots = [path2.dirname(b.database), b.source.configRoot, b.source.dataRoot];
  if (windows) {
    const resolved = windowsPaths(roots);
    requireProgress(resolved.every((v, i) => sameWindowsDirectory(v, roots[i]) && isOwned(v)), "binding");
  } else
    for (const root of roots)
      requireProgress(path2.isAbsolute(root) && realpathSync2(root) === root, "binding");
  return b;
}
function verifyStore(store, b) {
  const envelope = store.list({ limit: 1 });
  requireProgress(envelope.storeId === b.storeId && envelope.sources.some((s) => s.id === b.source.id && s.configRoot === b.source.configRoot && s.dataRoot === b.source.dataRoot && s.verified === b.source.verified), "binding");
}

// shared/javascript-literal.ts
function javascriptLiteral(value) {
  const json = JSON.stringify(value);
  if (json === undefined)
    throw new TypeError("Value has no JSON representation");
  return json.replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

// setup/lifecycle.ts
import { randomUUID as randomUUID5 } from "node:crypto";
import { existsSync as existsSync2, lstatSync as lstatSync5, realpathSync as realpathSync5, mkdirSync as mkdirSync2, readFileSync as readFileSync2, readdirSync, writeFileSync, renameSync, rmSync, rmdirSync, appendFileSync, unlinkSync as unlinkSync2 } from "node:fs";
import path6 from "node:path";

// shared/cleanup.ts
import { DatabaseSync } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
import { openSync as openSync2, closeSync as closeSync2, lstatSync as lstatSync3, unlinkSync, realpathSync as realpathSync3 } from "node:fs";
import path3 from "node:path";
var definitions = {
  cleanup_format: "CREATE TABLE cleanup_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=1))",
  cleanup_state: "CREATE TABLE cleanup_state(source TEXT NOT NULL, plan TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN('visible','archived','deleted')), generation INTEGER NOT NULL CHECK(generation>0), oid TEXT NOT NULL, request_hash TEXT NOT NULL, receipt TEXT NOT NULL CHECK(json_valid(receipt)), PRIMARY KEY(source,plan))"
};
for (const table of ["plans", "chunks", "captures", "revisions", "contributions", "receipts"]) {
  const key = table === "plans" ? "id" : "plan";
  for (const event of ["INSERT", "UPDATE"]) {
    const name = `cleanup_guard_${table}_${event.toLowerCase()}`;
    const predicate = (row) => `EXISTS(SELECT 1 FROM cleanup_state WHERE source=${row}.source AND plan=${row}.${key} AND state IN('archived','deleted'))`;
    definitions[name] = `CREATE TRIGGER ${name} BEFORE ${event} ON ${table} WHEN ${predicate("NEW")}${event === "UPDATE" ? ` OR ${predicate("OLD")}` : ""} BEGIN SELECT RAISE(ABORT, 'cleanup-closed'); END`;
  }
}
var normalized = (sql) => sql.trim().replace(/\s+/g, " ");
function cleanupInstalled(db) {
  requireProgress(Number(db.prepare("PRAGMA user_version").get().user_version) === 2, "schema");
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'cleanup_*'").all();
  if (!rows.length)
    return false;
  requireProgress(rows.length === Object.keys(definitions).length, "schema");
  for (const row of rows)
    requireProgress(typeof row.name === "string" && definitions[row.name] !== undefined && normalized(String(row.sql)) === normalized(definitions[row.name]), "schema");
  const format = db.prepare("SELECT * FROM cleanup_format").all();
  requireProgress(format.length === 1 && format[0].singleton === 1 && format[0].version === 1, "schema");
  return true;
}
function cleanupState(db, source, plan) {
  return db.prepare("SELECT * FROM cleanup_state WHERE source=? AND plan=?").get(source, plan);
}
function parseCleanup(action, value) {
  requireProgress(["archive", "restore", "delete"].includes(action));
  requireProgress(value && typeof value === "object" && !Array.isArray(value));
  const r = value;
  const fields = ["storeId", "source", "plan", "rev", "cleanupRev", "oid", ...action === "delete" ? ["confirmed"] : [], ...action !== "restore" ? ["active"] : []];
  requireProgress(Object.keys(r).every((k) => fields.includes(k)));
  requireProgress(identifier(r.storeId) && identifier(r.source) && identifier(r.plan) && identifier(r.oid));
  requireProgress(Number.isSafeInteger(r.rev) && r.rev > 0 && Number.isSafeInteger(r.cleanupRev) && r.cleanupRev >= 0 && r.cleanupRev < Number.MAX_SAFE_INTEGER);
  requireProgress(action !== "delete" || r.confirmed === true);
  requireProgress(!Object.hasOwn(r, "active") || r.active === true);
  return r;
}
function requestHash(action, r) {
  return createHash("sha256").update(JSON.stringify([action, r.storeId, r.source, r.plan, r.rev, r.cleanupRev, r.oid, r.confirmed ?? false, ...r.active === true ? [true] : []])).digest("hex");
}
function preflight(db, action, r, installed) {
  requireProgress(db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id === r.storeId, "conflict");
  const state = installed ? cleanupState(db, r.source, r.plan) : undefined;
  if (state?.oid === r.oid) {
    requireProgress(state.request_hash === requestHash(action, r), "operation-reused");
    return JSON.parse(String(state.receipt));
  }
  requireProgress((state?.generation ?? 0) === r.cleanupRev, "conflict");
  const row = db.prepare("SELECT snapshot,revision FROM plans WHERE source=? AND id=?").get(r.source, r.plan);
  requireProgress(row && state?.state !== "deleted", "not-found");
  requireProgress(row.revision === r.rev, "conflict");
  let p;
  try {
    p = JSON.parse(String(row.snapshot));
  } catch {
    throw new ProgressError("corrupt");
  }
  requireProgress(p.id === r.plan && p.sourceId === r.source && p.revision === r.rev, "corrupt");
  const closed = ["finished", "cancelled", "failed"].includes(p.lifecycle);
  requireProgress(action === "restore" ? p.lifecycle === "active" || closed : r.active === true ? p.lifecycle === "active" : closed, "closed");
  requireProgress(action === "restore" ? state?.state === "archived" : action === "delete" || !state || state.state === "visible", "closed");
}
function backup(db, file) {
  const parent = path3.dirname(file);
  const owned = lstatSync3(parent);
  requireProgress(owned.isDirectory() && !owned.isSymbolicLink() && privatePaths([parent]), "binding");
  if (windows) {
    const secured = [parent, file];
    const resolved = windowsPaths(secured);
    requireProgress(sameWindowsDirectory(resolved[0], parent) && resolved.every((v, i) => sameWindowsObject(v, secured[i])) && privatePaths(secured), "binding");
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const sidecar = file + suffix;
      withOptionalSqliteSidecar(file, sidecar, () => {
        if (!lstatSync3(sidecar, { throwIfNoEntry: false }))
          return;
        const [name] = windowsPaths([sidecar], true);
        requireProgress(sameWindowsObject(name, sidecar, false, { allowMissing: true }) && privatePaths([sidecar]), "binding");
      }, () => {
        requireProgress(sameWindowsDirectory(resolved[0], parent), "binding");
      });
    }
  } else
    requireProgress(realpathSync3(parent) === parent, "binding");
  const destination = path3.join(path3.dirname(file), `cleanup-backup-${randomUUID()}.sqlite`);
  const fd = openSync2(destination, "wx", 384);
  closeSync2(fd);
  let copy;
  try {
    if (windows)
      requireProgress(sameWindowsObject(windowsPaths([destination])[0], destination), "binding");
    requireProgress(privatePaths([destination]), "binding");
    db.prepare("VACUUM INTO ?").run(destination);
    const stat = lstatSync3(destination);
    requireProgress(stat.isFile() && !stat.isSymbolicLink() && privatePaths([parent, destination]), "binding");
    if (windows)
      requireProgress(sameWindowsObject(windowsPaths([destination])[0], destination), "binding");
    copy = new DatabaseSync(destination, { readOnly: true });
    requireProgress(copy.prepare("PRAGMA integrity_check").get()?.integrity_check === "ok" && copy.prepare("PRAGMA foreign_key_check").all().length === 0, "corrupt");
    requireProgress(copy.prepare("PRAGMA user_version").get()?.user_version === 2 && copy.prepare("SELECT store_id FROM meta").get()?.store_id === db.prepare("SELECT store_id FROM meta").get()?.store_id, "corrupt");
  } catch (e) {
    copy?.close();
    copy = undefined;
    unlinkSync(destination);
    throw e;
  } finally {
    copy?.close();
  }
}
function mutateCleanup(db, file, action, value, transaction) {
  const r = parseCleanup(action, value);
  const initial = transaction(false, () => {
    const installed = cleanupInstalled(db);
    return { installed, replay: preflight(db, action, r, installed) };
  });
  if (initial.replay)
    return initial.replay;
  if (!initial.installed)
    backup(db, file);
  return transaction(true, () => {
    const installed = cleanupInstalled(db);
    const replay = preflight(db, action, r, installed);
    if (replay)
      return replay;
    if (!installed) {
      for (const sql of Object.values(definitions))
        db.exec(sql);
      db.exec("INSERT INTO cleanup_format VALUES(1,1)");
    }
    const receipt = { storeId: r.storeId, source: r.source, plan: r.plan, cleanup: { state: action === "archive" ? "archived" : action === "restore" ? "visible" : "deleted", revision: r.cleanupRev + 1 }, oid: r.oid };
    db.prepare("INSERT INTO cleanup_state VALUES(?,?,?,?,?,?,?) ON CONFLICT(source,plan) DO UPDATE SET state=excluded.state,generation=excluded.generation,oid=excluded.oid,request_hash=excluded.request_hash,receipt=excluded.receipt").run(r.source, r.plan, receipt.cleanup.state, receipt.cleanup.revision, r.oid, requestHash(action, r), JSON.stringify(receipt));
    if (action === "delete")
      for (const table of ["contributions", "revisions", "captures", "chunks", "receipts", "plans"])
        db.prepare(`DELETE FROM ${table} WHERE source=? AND ${table === "plans" ? "id" : "plan"}=?`).run(r.source, r.plan);
    return receipt;
  });
}

// shared/document-comparison.ts
var CAPTURE_LIMITS = {
  rows: 128,
  entries: 50,
  responseBytes: 262144,
  cursorBytes: 4096,
  queryBytes: 16384,
  snapshotBytes: 1048576,
  documentBytes: 262144,
  lines: 20000,
  steps: 1e6,
  traceCells: 1e6,
  renderedLines: 2000,
  renderedBytes: 131072
};
function compareCaptureText(before, after) {
  const bytes = (s) => new TextEncoder().encode(s).length;
  if (bytes(before) > CAPTURE_LIMITS.documentBytes || bytes(after) > CAPTURE_LIMITS.documentBytes)
    return { state: "limited", reason: "bytes" };
  const lines = (s) => {
    const out = [];
    let start = 0;
    for (let i = 0;i < s.length; i++)
      if (s[i] === `
`) {
        if (out.length === CAPTURE_LIMITS.lines)
          return null;
        out.push(s.slice(start, i + 1));
        start = i + 1;
      }
    if (start < s.length) {
      if (out.length === CAPTURE_LIMITS.lines)
        return null;
      out.push(s.slice(start));
    }
    return out;
  };
  const a = lines(before), b = lines(after);
  if (!a || !b)
    return { state: "limited", reason: "lines" };
  if (before === after)
    return { state: "equal" };
  const intern = new Map;
  const ids = (values) => values.map((s) => {
    let id = intern.get(s);
    if (id === undefined) {
      id = intern.size;
      intern.set(s, id);
    }
    return id;
  });
  const aa = ids(a), bb = ids(b), n = a.length, m = b.length;
  const trace = [];
  const v = new Map([[1, 0]]);
  let steps = 0, cells = 0, found = -1;
  outer:
    for (let d = 0;d <= n + m; d++) {
      cells += v.size;
      if (cells > CAPTURE_LIMITS.traceCells)
        return { state: "limited", reason: "work" };
      trace.push(new Map(v));
      for (let k = -d;k <= d; k += 2) {
        if (++steps > CAPTURE_LIMITS.steps)
          return { state: "limited", reason: "work" };
        let x = k === -d || k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1) ? v.get(k + 1) ?? 0 : (v.get(k - 1) ?? 0) + 1;
        let y = x - k;
        while (x < n && y < m && aa[x] === bb[y]) {
          x++;
          y++;
          if (++steps > CAPTURE_LIMITS.steps)
            return { state: "limited", reason: "work" };
        }
        v.set(k, x);
        if (x >= n && y >= m) {
          found = d;
          break outer;
        }
      }
    }
  const operations = [];
  let x = n, y = m;
  for (let d = found;d >= 0; d--) {
    const previous = trace[d], k = x - y;
    const pk = k === -d || k !== d && (previous.get(k - 1) ?? -1) < (previous.get(k + 1) ?? -1) ? k + 1 : k - 1;
    const px = previous.get(pk) ?? 0, py = px - pk;
    while (x > px && y > py) {
      operations.push({ kind: "context", value: a[--x] });
      y--;
    }
    if (d > 0) {
      if (x === px)
        operations.push({ kind: "added", value: b[--y] });
      else
        operations.push({ kind: "removed", value: a[--x] });
    }
  }
  operations.reverse();
  let oldLine = 1, newLine = 1, added = 0, removed = 0;
  const positioned = operations.map((o) => {
    const ending = o.value.endsWith(`\r
`) ? "crlf" : o.value.endsWith(`
`) ? "lf" : "none";
    if (o.kind === "added")
      added++;
    if (o.kind === "removed")
      removed++;
    return { kind: o.kind, oldLine: o.kind === "added" ? null : oldLine++, newLine: o.kind === "removed" ? null : newLine++, text: o.value.slice(0, o.value.length - (ending === "crlf" ? 2 : ending === "lf" ? 1 : 0)), ending };
  });
  const ranges = [];
  for (let i = 0;i < positioned.length; i++)
    if (positioned[i].kind !== "context") {
      const start = Math.max(0, i - 3), end = Math.min(positioned.length, i + 4), last = ranges.at(-1);
      if (last && start <= last[1])
        last[1] = end;
      else
        ranges.push([start, end]);
    }
  let count = 0, size = 0, previousEnd = 0;
  const hunks = [];
  for (const [start, end] of ranges) {
    count += end - start;
    if (count > CAPTURE_LIMITS.renderedLines)
      return { state: "limited", reason: "output" };
    const kept = positioned.slice(start, end);
    for (const line of kept) {
      size += bytes(line.text);
      if (size > CAPTURE_LIMITS.renderedBytes)
        return { state: "limited", reason: "output" };
    }
    const oldStart = kept.find((l) => l.oldLine !== null)?.oldLine ?? positioned.slice(0, start).filter((l) => l.oldLine !== null).length + 1;
    const newStart = kept.find((l) => l.newLine !== null)?.newLine ?? positioned.slice(0, start).filter((l) => l.newLine !== null).length + 1;
    hunks.push({ oldStart, newStart, omittedBefore: start - previousEnd, lines: kept });
    previousEnd = end;
  }
  return { state: "diff", hunks, omittedAfter: positioned.length - previousEnd, added, removed };
}

// shared/document-captures.ts
var integer2 = (v, min = 0) => Number.isSafeInteger(v) && Number(v) >= min;
var same = (a, b) => a.sourceId === b.sourceId && a.verified === b.verified;
var validTime = (v) => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
function head(db, binding, r) {
  requireProgress(identifier(r.storeId) && identifier(r.source) && identifier(r.plan) && integer2(r.cleanupRev));
  requireProgress(r.binding && same(binding, r.binding), "conflict");
  const meta = db.prepare("SELECT CASE WHEN length(store_id)<=80 THEN store_id END AS store_id,enabled FROM meta WHERE singleton=1").get();
  requireProgress(meta.store_id === r.storeId, "conflict");
  const row = db.prepare(`SELECT revision, length(CAST(snapshot AS BLOB)) AS bytes,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? AND json_type(snapshot,'$.id')='text' THEN substr(json_extract(snapshot,'$.id'),1,81) END AS snapshot_id,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? AND json_type(snapshot,'$.sourceId')='text' THEN substr(json_extract(snapshot,'$.sourceId'),1,81) END AS snapshot_source,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? AND json_type(snapshot,'$.revision')='integer' THEN json_extract(snapshot,'$.revision') END AS snapshot_revision,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN
      CASE WHEN length(CAST(json_extract(snapshot,'$.document') AS BLOB))<=32768 THEN json_extract(snapshot,'$.document') END
    END AS document FROM plans WHERE source=? AND id=?`).get(CAPTURE_LIMITS.snapshotBytes, CAPTURE_LIMITS.snapshotBytes, CAPTURE_LIMITS.snapshotBytes, CAPTURE_LIMITS.snapshotBytes, r.source, r.plan);
  requireProgress(row, "not-found");
  requireProgress(integer2(row.revision, 1) && Number(row.bytes) <= CAPTURE_LIMITS.snapshotBytes, "corrupt");
  requireProgress(row.snapshot_id === r.plan && row.snapshot_source === r.source && row.snapshot_revision === row.revision, "corrupt");
  const cleanup = (cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined) ?? { generation: 0, state: "visible" };
  requireProgress(Number(cleanup.generation) === r.cleanupRev && cleanup.state !== "deleted", "conflict");
  requireProgress(typeof row.document === "string", "corrupt");
  let doc;
  try {
    doc = JSON.parse(row.document);
  } catch {
    requireProgress(false, "corrupt");
  }
  requireProgress(doc && typeof doc === "object" && !Array.isArray(doc) && ["unbound", "captured", "denied", "missing", "moved", "oversized", "non-text", "unavailable", "changed-during-read"].includes(String(doc.state)) && typeof doc.checklistSynchronized === "boolean", "corrupt");
  for (const key of ["path", "canonicalPath"])
    requireProgress(doc[key] === undefined || typeof doc[key] === "string" && doc[key].length <= 4096, "corrupt");
  requireProgress(doc.captureId === undefined || integer2(doc.captureId, 1), "corrupt");
  requireProgress(doc.checkedAt === undefined || validTime(doc.checkedAt), "corrupt");
  return {
    identity: { ...r, binding: { ...binding }, protocolVersion: 2, schemaVersion: 2, documentCaptureComparison: 1, sourceBinding: { ...binding } },
    current: { revision: Number(row.revision), captureId: doc.captureId ?? null, state: String(doc.state), checklistSynchronized: doc.checklistSynchronized, checkedAt: doc.checkedAt ?? null, path: doc.path ?? null, currentFile: "not-rechecked", captureEnabled: Boolean(meta.enabled) }
  };
}
var projection = `id, revision,
 CASE WHEN length(CAST(source AS BLOB))<=80 THEN source END AS source,
 CASE WHEN length(CAST(plan AS BLOB))<=80 THEN plan END AS plan,
 CASE WHEN length(CAST(hash AS BLOB))=64 THEN hash END AS hash,
 CASE WHEN length(CAST(captured_at AS BLOB))<=40 THEN captured_at END AS captured_at,
 CASE WHEN length(CAST(canonical_path AS BLOB))<=16384 THEN substr(canonical_path,1,4097) END AS canonical_path`;
function entry(row) {
  requireProgress(integer2(row.id, 1) && integer2(row.revision, 1) && identifier(row.source) && identifier(row.plan) && typeof row.hash === "string" && /^[a-f0-9]{64}$/.test(row.hash) && validTime(row.captured_at) && typeof row.canonical_path === "string" && row.canonical_path.length <= 4096 && !row.canonical_path.includes("\x00"), "corrupt");
  return { id: row.id, revision: row.revision, hash: row.hash, capturedAt: row.captured_at, path: row.canonical_path };
}
function decodeCursor(raw, r) {
  requireProgress(Buffer.byteLength(raw) <= CAPTURE_LIMITS.cursorBytes && /^[A-Za-z0-9_-]+$/.test(raw));
  let c;
  try {
    c = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    requireProgress(false);
  }
  requireProgress(c && typeof c === "object" && Object.keys(c).length === 4 && integer2(c.ceiling) && c.ceiling < Number.MAX_SAFE_INTEGER && integer2(c.revision, 1) && integer2(c.before, 1) && c.before <= c.ceiling + 1);
  const i = c.identity;
  requireProgress(i && i.storeId === r.storeId && i.source === r.source && i.plan === r.plan && i.cleanupRev === r.cleanupRev && i.binding && same(i.binding, r.binding), "conflict");
  return { identity: r, ceiling: c.ceiling, revision: c.revision, before: c.before };
}
function captureIndex(db, binding, r, cursor) {
  const h = head(db, binding, r);
  const max = Number(db.prepare("SELECT coalesce(max(id),0) AS id FROM captures").get().id);
  requireProgress(integer2(max) && max < Number.MAX_SAFE_INTEGER, "corrupt");
  const c = cursor !== undefined ? decodeCursor(cursor, r) : { identity: r, ceiling: max, revision: h.current.revision, before: max + 1 };
  requireProgress(c.revision <= h.current.revision, "conflict");
  const rows = db.prepare(`SELECT ${projection} FROM captures WHERE id<? AND id<=? ORDER BY id DESC LIMIT ?`).all(c.before, c.ceiling, CAPTURE_LIMITS.rows);
  const out = { ...h.identity, data: [], nextCursor: null, exhausted: false, scanned: 0, revision: c.revision, limit: null };
  let before = c.before;
  for (const row of rows) {
    const e = entry(row);
    const qualifies = row.source === r.source && row.plan === r.plan && e.revision <= c.revision;
    if (qualifies) {
      if (out.data.length === CAPTURE_LIMITS.entries) {
        out.limit = "entries";
        break;
      }
      if (Buffer.byteLength(JSON.stringify({ ...out, data: [...out.data, e] })) > CAPTURE_LIMITS.responseBytes - CAPTURE_LIMITS.cursorBytes - 1024) {
        out.limit = "bytes";
        break;
      }
      out.data.push(e);
    }
    before = e.id;
    out.scanned++;
  }
  out.exhausted = out.scanned === rows.length && rows.length < CAPTURE_LIMITS.rows;
  if (!out.exhausted) {
    out.limit ??= "rows";
    out.nextCursor = Buffer.from(JSON.stringify({ ...c, before })).toString("base64url");
  }
  requireProgress(Buffer.byteLength(JSON.stringify(out)) <= CAPTURE_LIMITS.responseBytes, "corrupt");
  return out;
}
function captureComparison(db, binding, r, before, after) {
  requireProgress(integer2(before, 1) && integer2(after, 1) && before <= after);
  const h = head(db, binding, r);
  const read = (id) => {
    const row = db.prepare(`SELECT ${projection},length(CAST(text AS BLOB)) AS bytes FROM captures WHERE id=? AND source=? AND plan=?`).get(id, r.source, r.plan);
    requireProgress(row, "not-found");
    return { entry: entry(row), bytes: Number(row.bytes) };
  };
  const a = read(before), b = before === after ? a : read(after);
  const out = { ...h.identity, before: a.entry, after: b.entry, current: h.current, result: { state: "limited", reason: "bytes" } };
  if (a.bytes <= CAPTURE_LIMITS.documentBytes && b.bytes <= CAPTURE_LIMITS.documentBytes && a.bytes >= 0 && b.bytes >= 0) {
    const body = (id) => String(db.prepare("SELECT text FROM captures WHERE id=?").get(id).text);
    const text = body(before);
    out.result = compareCaptureText(text, before === after ? text : body(after));
  }
  if (Buffer.byteLength(JSON.stringify(out)) > CAPTURE_LIMITS.responseBytes)
    out.result = { state: "limited", reason: "output" };
  requireProgress(Buffer.byteLength(JSON.stringify(out)) <= CAPTURE_LIMITS.responseBytes, "corrupt");
  return out;
}

// shared/plan-task-search.ts
import { createHash as createHash2 } from "node:crypto";

// shared/plan-graph.ts
var GRAPH_LIMITS = { inputBytes: 8 * 1024 * 1024, queryBytes: 16 * 1024, items: 1000, dependencies: 16 };
var graphInteger = (v, min = 0) => Number.isSafeInteger(v) && Number(v) >= min;
var graphRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function graphCheck(v) {
  if (!v)
    throw new ProgressError("corrupt");
}
function graphItems(value, wire = false) {
  graphCheck(Array.isArray(value) && value.length <= GRAPH_LIMITS.items);
  const items = value.map((v) => {
    graphCheck(graphRecord(v));
    if (wire)
      graphCheck(Object.keys(v).length === 5 && Object.keys(v).every((k) => ["id", "kind", "status", "parentId", "dependencies"].includes(k)));
    graphCheck(identifier(v.id) && (v.kind === "task" || v.kind === "group") && typeof v.status === "string" && ["pending", "working", "blocked", "done", "skipped"].includes(v.status));
    const parentId = !wire && v.parentId === undefined ? null : v.parentId;
    const dependencies = !wire && v.dependencies === undefined ? [] : v.dependencies;
    graphCheck(parentId === null || identifier(parentId));
    graphCheck(Array.isArray(dependencies) && dependencies.length <= GRAPH_LIMITS.dependencies && dependencies.every(identifier));
    return { id: v.id, kind: v.kind, status: v.status, parentId, dependencies: [...dependencies] };
  });
  graphCheck(validItemGraph(items));
  return items;
}
function validItemGraph(items) {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (byId.size !== items.length)
    return false;
  let hasParents = false, hasDependencies = false;
  for (const item of items) {
    if (item.parentId != null) {
      if (byId.get(item.parentId)?.kind !== "group")
        return false;
      hasParents = true;
    }
    if (item.dependencies?.length) {
      if (item.dependencies.some((id) => byId.get(id)?.kind !== "task"))
        return false;
      hasDependencies = true;
    }
  }
  return (!hasParents || acyclic((item) => item.parentId == null ? [] : [item.parentId])) && (!hasDependencies || acyclic((item) => item.dependencies ?? []));
  function acyclic(edges) {
    const done = new Set;
    const visiting = new Set;
    for (const item of items) {
      if (done.has(item.id))
        continue;
      const stack = [{ id: item.id, exit: false }];
      while (stack.length) {
        const { id, exit } = stack.pop();
        if (exit) {
          visiting.delete(id);
          done.add(id);
        } else if (!done.has(id)) {
          if (visiting.has(id))
            return false;
          visiting.add(id);
          stack.push({ id, exit: true });
          for (const target of edges(byId.get(id)))
            stack.push({ id: target, exit: false });
        }
      }
    }
    return true;
  }
}

// shared/change-digest.ts
var DIGEST_LIMITS = { snapshots: 128, bytes: 8 * 1024 * 1024, tasks: 50, references: 4, responseBytes: 256 * 1024 };
function emptyEvents() {
  return { added: 0, removed: 0, revised: 0, completed: 0, reopened: 0, blocked: 0, unblocked: 0, skipped: 0, unskipped: 0 };
}
var facts = (i) => ({ title: i.title, status: i.status, parentId: i.parentId ?? null, dependencies: [...new Set(i.dependencies ?? [])].sort() });
var tasks = (p) => new Map(p.items.filter((i) => i.kind === "task").map((i) => [i.id, i]));
function compareTasks(before, after) {
  const a = tasks(before), b = tasks(after), changes = [];
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const old = a.get(id), next = b.get(id), facets = [];
    if (!old) {
      facets.push("added");
      if (next.status === "blocked")
        facets.push("blocked");
    } else if (!next)
      facets.push("removed");
    else {
      if (old.status !== "done" && next.status === "done")
        facets.push("completed");
      if (old.status === "done" && next.status !== "done")
        facets.push("reopened");
      if (old.status !== "blocked" && next.status === "blocked")
        facets.push("blocked");
      if (old.status === "blocked" && next.status !== "blocked")
        facets.push("unblocked");
      if (old.status !== "skipped" && next.status === "skipped")
        facets.push("skipped");
      if (old.status === "skipped" && next.status !== "skipped")
        facets.push("unskipped");
      const x = facts(old), y = facts(next);
      if (x.title !== y.title || x.parentId !== y.parentId || JSON.stringify(x.dependencies) !== JSON.stringify(y.dependencies))
        facets.push("revised");
    }
    if (facets.length)
      changes.push({ id, reference: { from: before.revision, to: after.revision, reportedAt: after.reportedAt, facets, before: old ? facts(old) : null, after: next ? facts(next) : null } });
  }
  return changes;
}
function endpointCounts(before, after) {
  const scope = { addedCounted: 0, removedCounted: 0, skipped: 0, unskipped: 0, addedDone: 0, removedDone: 0, completed: 0, reopened: 0 };
  const a = tasks(before), b = tasks(after);
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const old = a.get(id), next = b.get(id);
    if (!old) {
      if (next.status !== "skipped")
        scope.addedCounted++;
      if (next.status === "done")
        scope.addedDone++;
    } else if (!next) {
      if (old.status !== "skipped")
        scope.removedCounted++;
      if (old.status === "done")
        scope.removedDone++;
    } else {
      if (old.status !== "skipped" && next.status === "skipped")
        scope.skipped++;
      if (old.status === "skipped" && next.status !== "skipped")
        scope.unskipped++;
      if (old.status !== "done" && next.status === "done")
        scope.completed++;
      if (old.status === "done" && next.status !== "done")
        scope.reopened++;
    }
  }
  return { before: countItems(before.items), after: countItems(after.items), scope };
}
function aggregatePair(result, before, after, target) {
  for (const { id, reference } of compareTasks(before, after)) {
    for (const facet of reference.facets)
      result.summary.events[facet]++;
    let row = result.tasks.find((t) => t.id === id);
    if (!row && result.tasks.length >= DIGEST_LIMITS.tasks) {
      result.details.omittedTasks = true;
      result.details.omittedTaskCount = null;
      result.details.truncated = true;
      continue;
    }
    if (!row) {
      const atTarget = target.items.find((i) => i.id === id && i.kind === "task");
      const latest = atTarget ?? reference.after ?? reference.before;
      row = { id, title: latest.title, status: latest.status, presentAtTarget: !!atTarget, latestRevision: after.revision, occurrences: emptyEvents(), references: [], omittedReferences: 0 };
      result.tasks.push(row);
    }
    for (const facet of reference.facets)
      row.occurrences[facet]++;
    if (row.references.length < DIGEST_LIMITS.references)
      row.references.push(reference);
    else {
      row.omittedReferences++;
      result.details.truncated = true;
    }
  }
}
function validateDigestSnapshot(value, source, plan, revision) {
  try {
    const p = value;
    if (!p || p.id !== plan || p.sourceId !== source || p.revision !== revision || !Number.isSafeInteger(revision) || revision < 1 || !Number.isSafeInteger(p.structuralRevision) || p.structuralRevision < 1 || p.structuralRevision > revision || !["active", "finished", "cancelled", "failed"].includes(p.lifecycle) || typeof p.reportedAt !== "string" || !Number.isFinite(Date.parse(p.reportedAt)) || new Date(p.reportedAt).toISOString() !== p.reportedAt || !Array.isArray(p.items) || p.items.length > LIMITS.planItems)
      return null;
    for (const i of p.items) {
      if (!i || !identifier(i.id) || typeof i.title !== "string" || !i.title.trim() || i.title.length > 512 || !["task", "group"].includes(i.kind) || !["pending", "working", "blocked", "done", "skipped"].includes(i.status) || i.parentId !== undefined && !identifier(i.parentId) || i.dependencies !== undefined && (!Array.isArray(i.dependencies) || i.dependencies.length > 16 || !i.dependencies.every(identifier)))
        return null;
    }
    if (!validItemGraph(p.items))
      return null;
    return { id: p.id, sourceId: p.sourceId, revision, structuralRevision: p.structuralRevision, lifecycle: p.lifecycle, reportedAt: p.reportedAt, items: p.items.map((i) => ({ id: i.id, title: i.title, kind: i.kind, status: i.status, ...i.parentId !== undefined ? { parentId: i.parentId } : {}, ...i.dependencies ? { dependencies: [...i.dependencies] } : {} })) };
  } catch {
    return null;
  }
}
function capDigest(result) {
  while (Buffer.byteLength(JSON.stringify(result)) > DIGEST_LIMITS.responseBytes && result.tasks.length) {
    result.tasks.pop();
    result.details.truncated = true;
    result.details.omittedTasks = true;
    if (result.details.omittedTaskCount !== null)
      result.details.omittedTaskCount++;
  }
  return result;
}

// shared/plan-task-search.ts
var normalize = (s) => s.normalize("NFC").toLowerCase().normalize("NFC");
function searchTokens(q) {
  requireProgress(typeof q === "string" && Array.from(q).length <= SEARCH_LIMITS.queryPoints && !q.includes("\x00"));
  const tokens = queryTokens(q);
  requireProgress(tokens.length <= SEARCH_LIMITS.tokens);
  return tokens;
}
var queryTokens = (q) => normalize(q).trim().split(/\s+/u).filter(Boolean);
function searchMatches(tokens, title, id) {
  const t = normalize(title), key = normalize(id);
  return tokens.every((word) => t.includes(word) || key.includes(word));
}
var safe = (n, min = 0) => Number.isSafeInteger(n) && Number(n) >= min;
var hash = (v) => createHash2("sha256").update(JSON.stringify(v)).digest("hex");
var fields = (v, keys) => Object.keys(v).length === keys.length && Object.keys(v).every((k) => keys.includes(k));
function parseCursor(text) {
  requireProgress(typeof text === "string" && Buffer.byteLength(text) <= SEARCH_LIMITS.cursorBytes && /^[A-Za-z0-9_-]+$/.test(text));
  let c;
  try {
    c = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    requireProgress(false);
  }
  requireProgress(c && fields(c, ["v", "identity", "fingerprint", "after", "pending", "gapped"]) && c.v === 1 && typeof c.identity === "string" && /^[a-f0-9]{64}$/.test(c.identity) && typeof c.fingerprint === "string" && /^[a-f0-9]{64}$/.test(c.fingerprint) && typeof c.gapped === "boolean");
  const key = (v) => v && fields(v, ["source", "plan"]) && identifier(v.source) && identifier(v.plan);
  requireProgress(c.after === null || key(c.after));
  const p = c.pending;
  requireProgress(p === null || p && fields(p, ["source", "plan", "revision", "cleanup", "member", "offset", "counted", "phase"]) && identifier(p.source) && identifier(p.plan) && safe(p.revision, 1) && safe(p.cleanup) && safe(p.member) && p.member <= p.revision && safe(p.offset) && p.offset <= 1000 && typeof p.counted === "boolean" && typeof p.phase === "string" && ["membership", "hits"].includes(p.phase) && (p.phase !== "membership" || p.offset === 0 && !p.counted));
  return c;
}
function searchIdentity(db, binding) {
  return { protocolVersion: 2, schemaVersion: 2, planTaskSearch: 1, storeId: String(db.prepare("SELECT store_id FROM meta WHERE singleton=1").get().store_id), sourceBinding: { ...binding } };
}
function cleanup(db, installed, source, plan) {
  const c = installed ? cleanupState(db, source, plan) : undefined;
  return { state: c?.state ?? "visible", revision: Number(c?.generation ?? 0) };
}
function validPlan(value, source, id, revision) {
  const p = value;
  if (!validateDigestSnapshot(value, source, id, revision) || typeof p.title !== "string" || !p.title.trim() || p.title.length > 256 || !identifier(p.sessionId) || typeof p.directory !== "string" || p.directory.length > 4096 || p.directory.includes("\x00") || p.projectId !== undefined && (typeof p.projectId !== "string" || p.projectId.length > 4096) || !Array.isArray(p.links) || p.links.length > 64 || p.links.some((l) => !l || !identifier(l.sessionId) || !Array.isArray(l.itemIds) || l.itemIds.length > 1000 || !l.itemIds.every(identifier)))
    return null;
  return p;
}
function context(p, item) {
  const byId = new Map(p.items.map((i) => [i.id, i]));
  const ancestors = [];
  let parent = item.parentId;
  while (parent) {
    const a = byId.get(parent);
    ancestors.unshift({ id: a.id, title: a.title });
    parent = a.parentId;
  }
  const omittedAncestors = Math.max(0, ancestors.length - SEARCH_LIMITS.ancestors);
  return { ancestors: omittedAncestors ? [ancestors[0], ...ancestors.slice(-(SEARCH_LIMITS.ancestors - 1))] : ancestors, omittedAncestors };
}
function searchWindow(db, binding, options = {}) {
  requireProgress(Object.keys(options).every((k) => ["q", "source", "session", "lifecycle", "status", "archived", "limit", "cursor"].includes(k)));
  const tokens = searchTokens(options.q ?? ""), limit = options.limit ?? 20, archived = options.archived ?? "exclude";
  requireProgress(Number.isInteger(limit) && limit > 0 && limit <= SEARCH_LIMITS.hits && ["exclude", "only"].includes(archived));
  for (const key of ["source", "session"])
    requireProgress(options[key] === undefined || identifier(options[key]));
  requireProgress(options.lifecycle === undefined || ["active", "finished", "cancelled", "failed"].includes(options.lifecycle));
  requireProgress(options.status === undefined || ["pending", "working", "blocked", "done", "skipped"].includes(options.status));
  const identity = searchIdentity(db, binding), identityHash = hash(identity), fingerprint = hash([options.q ?? "", options.source ?? null, options.session ?? null, options.lifecycle ?? null, options.status ?? null, archived, limit]);
  const c = options.cursor === undefined ? { v: 1, identity: identityHash, fingerprint, after: null, pending: null, gapped: false } : parseCursor(options.cursor);
  requireProgress(c.identity === identityHash && c.fingerprint === fingerprint, "conflict");
  requireProgress(!options.source || (!c.after || c.after.source === options.source) && (!c.pending || c.pending.source === options.source));
  const installed = cleanupInstalled(db);
  const r = { ...identity, fingerprint, hits: [], counts: { matchedPlans: 0, matchingTasks: 0 }, nextCursor: null, exhausted: false, coverage: { kind: "recorded-current", asSearched: true, gapped: c.gapped, skippedRecords: 0, reasons: [] }, work: { planSlots: 0, inspectedItems: 0, membershipRows: 0, inputBytes: 0, outputHits: 0, outputBytes: 0 } };
  const gap = (reason) => {
    c.gapped = r.coverage.gapped = true;
    r.coverage.skippedRecords++;
    if (!r.coverage.reasons.includes(reason))
      r.coverage.reasons.push(reason);
  };
  const advance = (source, plan) => {
    c.after = { source, plan };
    c.pending = null;
  };
  let hitBytes = 0;
  while (r.work.planSlots < SEARCH_LIMITS.plans && r.hits.length < limit) {
    const pending = c.pending;
    const row = pending ? db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id=?").get(pending.source, pending.plan) : options.source ? db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id>? ORDER BY id LIMIT 1").get(options.source, c.after?.plan ?? "") : db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE (source,id)>(?,?) ORDER BY source,id LIMIT 1").get(c.after?.source ?? "", c.after?.plan ?? "");
    r.work.planSlots++;
    if (!row) {
      requireProgress(!pending, "conflict");
      r.exhausted = true;
      break;
    }
    const source = String(row.source), id = String(row.id), revision = Number(row.revision), state = cleanup(db, installed, source, id);
    if (pending)
      requireProgress(pending.revision === revision && pending.cleanup === state.revision && state.state !== "deleted", "conflict");
    requireProgress(identifier(source) && identifier(id), "corrupt");
    if (!safe(revision, 1)) {
      gap("invalid-snapshot");
      advance(source, id);
      continue;
    }
    if (state.state === "deleted" || state.state === "archived" !== (archived === "only")) {
      advance(source, id);
      continue;
    }
    const bytes = Number(row.bytes);
    if (bytes > SEARCH_LIMITS.inputBytes) {
      gap("oversized-snapshot");
      advance(source, id);
      continue;
    }
    if (r.work.inputBytes + bytes > SEARCH_LIMITS.inputBytes)
      break;
    const text = db.prepare("SELECT snapshot FROM plans WHERE source=? AND id=?").get(source, id).snapshot;
    r.work.inputBytes += bytes;
    let p = null;
    try {
      p = validPlan(JSON.parse(String(text)), source, id, revision);
    } catch {}
    if (!p) {
      gap("invalid-snapshot");
      advance(source, id);
      continue;
    }
    r.work.inspectedItems += p.items.length;
    if (options.lifecycle && options.lifecycle !== p.lifecycle) {
      advance(source, id);
      continue;
    }
    const pos = pending ?? { source, plan: id, revision, cleanup: state.revision, member: 0, offset: 0, counted: false, phase: "membership" };
    if (options.session && pos.phase === "membership" && p.sessionId !== options.session && !p.links.some((l) => l.sessionId === options.session)) {
      let member = false, finished = false, invalid = false;
      while (r.work.membershipRows < SEARCH_LIMITS.membershipRows) {
        const m = db.prepare("SELECT revision,length(CAST(payload AS BLOB)) AS bytes FROM contributions WHERE source=? AND plan=? AND revision>? AND revision<=? ORDER BY revision LIMIT 1").get(source, id, pos.member, revision);
        if (!m) {
          finished = true;
          break;
        }
        r.work.membershipRows++;
        const size = Number(m.bytes);
        if (size + bytes > SEARCH_LIMITS.inputBytes) {
          gap("oversized-membership");
          invalid = true;
          break;
        }
        if (r.work.inputBytes + size > SEARCH_LIMITS.inputBytes)
          break;
        const payload = db.prepare("SELECT payload FROM contributions WHERE source=? AND plan=? AND revision=?").get(source, id, m.revision).payload;
        r.work.inputBytes += size;
        let v;
        try {
          v = JSON.parse(String(payload));
        } catch {}
        if (!v || v.revision !== m.revision || !identifier(v.attributedSessionId)) {
          gap("invalid-membership");
          invalid = true;
          break;
        }
        pos.member = Number(m.revision);
        if (v.attributedSessionId === options.session) {
          member = true;
          break;
        }
      }
      if (invalid || finished && !member) {
        advance(source, id);
        continue;
      }
      if (!member) {
        c.pending = pos;
        break;
      }
    }
    pos.phase = "hits";
    const planMatched = searchMatches(tokens, p.title, p.id);
    const matches = p.items.filter((i) => i.kind === "task" && (!options.status || i.status === options.status) && searchMatches(tokens, i.title, i.id));
    if (!matches.length && (!planMatched || options.status)) {
      advance(source, id);
      continue;
    }
    const tasks = matches.length ? matches : [null];
    const sourceVerified = Boolean(db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified);
    const plan = { id, sourceId: source, title: p.title, sessionId: p.sessionId, revision, structuralRevision: p.structuralRevision, lifecycle: p.lifecycle, reportedAt: p.reportedAt, directory: p.directory, ...p.projectId === undefined ? {} : { projectId: p.projectId }, counts: countItems(p.items), cleanup: state, sourceVerified };
    requireProgress(pos.offset < tasks.length);
    while (pos.offset < tasks.length && r.hits.length < limit) {
      const task = tasks[pos.offset];
      const hit = { plan, planMatched, task: task ? { id: task.id, title: task.title, status: task.status } : null, ...task ? context(p, task) : { ancestors: [], omittedAncestors: 0 }, continued: pos.counted, classified: pos.counted ? null : { matchedPlans: 1, matchingTasks: matches.length } };
      const size = Buffer.byteLength(JSON.stringify(hit)) + 1;
      if (hitBytes + size > SEARCH_LIMITS.responseBytes - 16 * 1024)
        break;
      if (!pos.counted) {
        r.counts.matchedPlans++;
        r.counts.matchingTasks += matches.length;
        pos.counted = true;
      }
      hitBytes += size;
      r.hits.push(hit);
      pos.offset++;
    }
    if (pos.offset < tasks.length) {
      c.pending = pos;
      break;
    }
    advance(source, id);
  }
  r.nextCursor = r.exhausted ? null : Buffer.from(JSON.stringify(c)).toString("base64url");
  requireProgress(r.nextCursor === null || Buffer.byteLength(r.nextCursor) <= SEARCH_LIMITS.cursorBytes);
  r.work.outputHits = r.hits.length;
  for (let n = 0;n < 3; n++)
    r.work.outputBytes = Buffer.byteLength(JSON.stringify(r));
  requireProgress(r.work.outputBytes <= SEARCH_LIMITS.responseBytes);
  return r;
}
function searchState(db, binding, storeId, keys) {
  requireProgress(identifier(storeId) && Array.isArray(keys) && keys.length > 0 && keys.length <= SEARCH_LIMITS.stateKeys && keys.every((k) => k && fields(k, ["source", "plan"]) && identifier(k.source) && identifier(k.plan)));
  requireProgress(new Set(keys.map((k) => JSON.stringify([k.source, k.plan]))).size === keys.length);
  const identity = searchIdentity(db, binding);
  requireProgress(identity.storeId === storeId, "conflict");
  const installed = cleanupInstalled(db);
  const captureEnabled = Boolean(db.prepare("SELECT enabled FROM meta WHERE singleton=1").get().enabled);
  return { ...identity, captureEnabled, data: keys.map((k) => {
    const row = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(k.source, k.plan), state = cleanup(db, installed, k.source, k.plan);
    requireProgress(!row || safe(row.revision, 1), "corrupt");
    return { ...k, exists: !!row && state.state !== "deleted", revision: row ? Number(row.revision) : null, cleanup: state };
  }) };
}

// shared/open-plan-scan.ts
var LIFECYCLE_BYTES = 8 * 1024 * 1024;
var HEAD_CHARACTERS = 2048;
var TAIL_BYTES = 2048;
var TEXT = String.raw`"(?:[^"\\]|\\.)*"`;
var HEAD = new RegExp(String.raw`^\{"id":(${TEXT}),"sourceId":(${TEXT}),"title":${TEXT},"sessionId":${TEXT},"revision":(\d+),"structuralRevision":(\d+),"lifecycle":"(active|finished|cancelled|failed)",`);
var LAST_FIELD = ',"document":{"';
function readHead(head, source, id, revision) {
  const m = HEAD.exec(head);
  return m && m[1] === JSON.stringify(id) && m[2] === JSON.stringify(source) && m[3] === String(revision) ? { structure: Number(m[4]), lifecycle: m[5] } : null;
}
function endsWhole(tail) {
  const at = tail.indexOf(LAST_FIELD);
  if (at < 0)
    return false;
  try {
    JSON.parse(`{${tail.slice(at + 1)}`);
    return true;
  } catch {
    return false;
  }
}
function openPlanScan(db, source, cleanupInstalled) {
  const row = (bound) => db.prepare(`SELECT p.id, p.revision, octet_length(p.snapshot) AS bytes,
      ${cleanupInstalled ? "EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=p.source AND c.plan=p.id AND c.state<>'visible')" : "0"} AS hidden,
      CASE WHEN octet_length(p.snapshot)<=${LIFECYCLE_BYTES} THEN substr(p.snapshot,1,${HEAD_CHARACTERS}) END AS head,
      CASE WHEN octet_length(p.snapshot)<=${LIFECYCLE_BYTES} THEN CAST(substr(CAST(p.snapshot AS BLOB),-${TAIL_BYTES}) AS TEXT) END AS tail
    FROM plans p WHERE p.source=? ${bound} ORDER BY p.id LIMIT 1`);
  const first = row(""), next = row("AND p.id>?");
  const whole = db.prepare(`SELECT CASE WHEN NOT json_valid(snapshot) THEN 0
      WHEN json_extract(snapshot,'$.lifecycle') IN ('finished','cancelled','failed') THEN 1
      ELSE 0 END AS closed FROM plans WHERE source=? AND id=?`);
  return (after) => {
    const r = after === null ? first.get(source) : next.get(source, after);
    if (!r)
      return;
    const plan = (closed) => ({ id: r.id, revision: r.revision, bytes: r.bytes, closed });
    if (typeof r.id !== "string")
      return plan(false);
    if (r.hidden === 1)
      return plan(true);
    if (typeof r.head !== "string" || typeof r.tail !== "string")
      return plan(false);
    const lifecycle = readHead(r.head, source, r.id, r.revision)?.lifecycle;
    if (lifecycle === "active")
      return plan(false);
    if (lifecycle && endsWhole(r.tail))
      return plan(true);
    return plan(whole.get(source, r.id)?.closed === 1);
  };
}

// shared/progress-resume.ts
var RESUME_LIMITS = { candidates: 3, assignments: 20, planSlots: 64, snapshotBytes: 1048576, inputBytes: 8388608, scanMs: 100 };
function validPlan2(value, source, id, revision) {
  const p = value;
  requireProgress(validateDigestSnapshot(value, source, id, revision), "corrupt");
  requireProgress(typeof p.title === "string" && !!p.title.trim() && p.title.length <= 256 && !p.title.includes("\x00") && identifier(p.sessionId), "corrupt");
  requireProgress(Array.isArray(p.links) && p.links.length <= 64, "corrupt");
  const sessions = new Set, assigned = new Map;
  const items = new Map(p.items.map((i) => [i.id, i]));
  for (const link of p.links) {
    requireProgress(link && identifier(link.sessionId) && !sessions.has(link.sessionId) && link.sessionId !== p.sessionId && Array.isArray(link.itemIds) && link.itemIds.length <= 1000, "corrupt");
    sessions.add(link.sessionId);
    for (const id of link.itemIds) {
      requireProgress(identifier(id) && !assigned.has(id) && items.get(id)?.kind === "task" && items.get(id)?.assigneeSessionId === link.sessionId, "corrupt");
      assigned.set(id, link.sessionId);
    }
  }
  for (const item of p.items)
    if (item.assigneeSessionId !== undefined) {
      requireProgress(identifier(item.assigneeSessionId) && item.kind === "task" && assigned.get(item.id) === item.assigneeSessionId, "corrupt");
    }
  return p;
}
function resumeSelection(db, binding, r, now = () => performance.now()) {
  if (!identifier(r.storeId) || !identifier(r.sourceId) || !identifier(r.sessionId) || binding.sourceId !== r.sourceId || !binding.verified || !Array.isArray(r.ancestry) || r.ancestry.length > 32 || !r.ancestry.every(identifier) || new Set([r.sessionId, ...r.ancestry]).size !== r.ancestry.length + 1 || (r.parentId === null ? r.ancestry.length !== 0 : !identifier(r.parentId) || r.ancestry[0] !== r.parentId))
    return null;
  const meta = db.prepare("SELECT store_id,enabled FROM meta WHERE singleton=1").get();
  const source = db.prepare("SELECT verified FROM sources WHERE id=?").get(r.sourceId);
  requireProgress(meta && identifier(meta.store_id) && (meta.enabled === 0 || meta.enabled === 1), "corrupt");
  if (meta.store_id !== r.storeId || meta.enabled !== 1 || source?.verified !== 1)
    return null;
  requireProgress(Number(db.prepare("PRAGMA busy_timeout").get().timeout) <= 1000, "binding");
  const installed = cleanupInstalled(db);
  const result = { storeId: r.storeId, sourceId: r.sourceId, sessionId: r.sessionId, candidates: [], omitted: false, incomplete: false, limit: null, work: { planSlots: 0, snapshots: 0, inputBytes: 0 } };
  const start = now();
  let last = start;
  requireProgress(Number.isFinite(start), "invalid");
  const expired = () => {
    const t = now();
    requireProgress(Number.isFinite(t) && t >= last, "invalid");
    last = t;
    return t - start >= RESUME_LIMITS.scanMs;
  };
  const stop = (limit) => {
    result.incomplete = true;
    result.limit = limit;
    return result;
  };
  const next = openPlanScan(db, r.sourceId, installed);
  const body = db.prepare("SELECT CASE WHEN octet_length(snapshot)<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?");
  let after = null;
  while (result.work.planSlots < RESUME_LIMITS.planSlots) {
    if (expired())
      return stop("time");
    const row = next(after);
    if (row?.closed) {
      after = String(row.id);
      continue;
    }
    result.work.planSlots++;
    if (!row)
      return result;
    requireProgress(identifier(row.id) && Number.isSafeInteger(row.revision) && Number(row.revision) > 0 && Number.isSafeInteger(row.bytes) && Number(row.bytes) > 0, "corrupt");
    after = row.id;
    requireProgress(Number(row.bytes) <= RESUME_LIMITS.snapshotBytes, "corrupt");
    if (Number(row.bytes) > RESUME_LIMITS.inputBytes - result.work.inputBytes)
      return stop("bytes");
    const text = body.get(Math.min(RESUME_LIMITS.snapshotBytes, RESUME_LIMITS.inputBytes - result.work.inputBytes), r.sourceId, row.id)?.snapshot;
    result.work.inputBytes += Number(row.bytes);
    result.work.snapshots++;
    let value;
    try {
      value = JSON.parse(String(text));
    } catch {
      throw new ProgressError("corrupt");
    }
    const p = validPlan2(value, r.sourceId, row.id, Number(row.revision));
    const cleanup = installed ? db.prepare("SELECT state,generation FROM cleanup_state WHERE source=? AND plan=?").get(r.sourceId, row.id) : undefined;
    if (cleanup)
      requireProgress(cleanup.state === "visible" && Number.isSafeInteger(cleanup.generation) && Number(cleanup.generation) > 0, "corrupt");
    if (expired())
      return stop("time");
    if (p.lifecycle !== "active")
      continue;
    const pointer = { sourceId: r.sourceId, plan: p.id, title: p.title, revision: p.revision };
    let candidate;
    if (r.parentId === null) {
      if (p.sessionId !== r.sessionId)
        continue;
      candidate = { ...pointer, scope: "coordinator" };
    } else {
      const link = p.links.find((l) => l.sessionId === r.sessionId);
      if (!r.ancestry.includes(p.sessionId) || !link?.itemIds.length)
        continue;
      if (link.itemIds.length > RESUME_LIMITS.assignments) {
        result.omitted = true;
        continue;
      }
      candidate = { ...pointer, scope: "assigned", itemIds: [...link.itemIds] };
    }
    if (result.candidates.length === RESUME_LIMITS.candidates) {
      result.omitted = true;
      return stop("candidates");
    }
    result.candidates.push(candidate);
  }
  return stop("slots");
}

// shared/receipt-index.ts
var name = "receipts_source_oid";
function receiptIndexInstalled(db) {
  const objects = db.prepare("SELECT type,name,tbl_name FROM main.sqlite_master WHERE name=? COLLATE NOCASE").all(name);
  if (!objects.length)
    return false;
  requireProgress(objects.length === 1 && objects[0].type === "index" && objects[0].name === name && objects[0].tbl_name === "receipts", "schema");
  const index = db.prepare("PRAGMA main.index_list('receipts')").all().find((r) => r.name === name);
  requireProgress(index?.unique === 0 && index.partial === 0 && index.origin === "c", "schema");
  const keys = db.prepare("PRAGMA main.index_xinfo('receipts_source_oid')").all().filter((r) => r.key === 1);
  requireProgress(keys.length === 2 && keys.every((key, i) => key.seqno === i && Number(key.cid) >= 0 && key.name === ["source", "oid"][i] && key.desc === 0 && key.coll === "BINARY"), "schema");
  return true;
}
function installReceiptIndex(db) {
  if (receiptIndexInstalled(db))
    return;
  db.exec("CREATE INDEX receipts_source_oid ON receipts(source, oid)");
  receiptIndexInstalled(db);
}

// shared/canonical.ts
import { createHash as createHash3 } from "node:crypto";
function canonical(value) {
  if (Array.isArray(value))
    return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
function digest(value) {
  return createHash3("sha256").update(value).digest("hex");
}

// shared/delegation-validation.ts
import { createHash as createHash5 } from "node:crypto";

// shared/assignment-binding.ts
function currentBinding(value, plan, itemId) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return false;
  const b = value;
  const item = plan.items.find((i) => i.id === itemId);
  const time = (s) => typeof s === "string" && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
  return Object.keys(b).every((k) => ["coordinatorSessionId", "childSessionId", "planId", "itemId", "tool", "messageId", "callId", "observedAt", "boundAt", "boundRevision", "validAtRevision"].includes(k)) && b.coordinatorSessionId === plan.sessionId && b.planId === plan.id && b.itemId === itemId && b.tool === "subagent" && identifier(b.childSessionId) && identifier(b.messageId) && identifier(b.callId) && time(b.observedAt) && time(b.boundAt) && Number.isSafeInteger(b.boundRevision) && b.boundRevision > 0 && b.boundRevision <= plan.revision && b.validAtRevision === plan.revision && item?.kind === "task" && item.assigneeSessionId === b.childSessionId && plan.links.some((l) => l.sessionId === b.childSessionId && l.itemIds.includes(itemId));
}

// shared/labelled-intents.ts
var LIVE_DELEGATION_LIMIT = 128;
var definitions2 = {
  delegation_labels: `CREATE TABLE delegation_labels(source TEXT NOT NULL,parent TEXT NOT NULL,label TEXT NOT NULL,plan TEXT NOT NULL,oid TEXT NOT NULL,generation INTEGER NOT NULL,dispatch TEXT UNIQUE,cleanup_rev INTEGER NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384),PRIMARY KEY(source,parent,label))`,
  delegation_labels_legacy: `CREATE TRIGGER delegation_labels_legacy BEFORE INSERT ON runs_intents WHEN EXISTS(SELECT 1 FROM delegation_labels WHERE source=NEW.source AND parent=NEW.parent) OR (SELECT (SELECT count(*) FROM runs_intents)+(SELECT count(*) FROM delegation_labels))>=${LIVE_DELEGATION_LIMIT} BEGIN SELECT RAISE(ABORT,'delegation-label-conflict'); END`,
  delegation_labels_capture: `CREATE TRIGGER delegation_labels_capture AFTER UPDATE OF enabled ON meta WHEN NEW.enabled!=OLD.enabled BEGIN DELETE FROM delegation_labels; END`,
  delegation_labels_close: `CREATE TRIGGER delegation_labels_close AFTER UPDATE ON plans WHEN json_extract(NEW.snapshot,'$.lifecycle')!='active' BEGIN
    UPDATE receipts SET receipt=json_set(receipt,'$.labelledDelegation.state','retired','$.labelledDelegation.reason','closed') WHERE source=NEW.source AND plan=NEW.id AND oid IN(SELECT oid FROM delegation_labels WHERE source=NEW.source AND plan=NEW.id);
    DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.id; END`,
  delegation_labels_delete: `CREATE TRIGGER delegation_labels_delete AFTER DELETE ON plans BEGIN DELETE FROM delegation_labels WHERE source=OLD.source AND plan=OLD.id; END`,
  delegation_labels_run_delete: `CREATE TRIGGER delegation_labels_run_delete AFTER DELETE ON runs_rows WHEN EXISTS(SELECT 1 FROM delegation_labels WHERE dispatch=OLD.id) BEGIN DELETE FROM delegation_labels WHERE dispatch=OLD.id; END`,
  delegation_labels_run_settle: `CREATE TRIGGER delegation_labels_run_settle AFTER UPDATE OF payload ON runs_rows WHEN json_extract(OLD.payload,'$.ran.dispatchState')='pending' AND json_extract(NEW.payload,'$.ran.dispatchState')!='pending' BEGIN DELETE FROM delegation_labels WHERE dispatch=NEW.id; END`,
  delegation_labels_dispatch: `CREATE INDEX delegation_labels_dispatch ON receipts(source,json_extract(receipt,'$.labelledDelegation.dispatchId')) WHERE json_type(receipt,'$.labelledDelegation.dispatchId')='text'`
};
var cleanupGuards = {
  delegation_labels_archive_insert: `CREATE TRIGGER delegation_labels_archive_insert AFTER INSERT ON cleanup_state WHEN NEW.state!='visible' BEGIN DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.plan; END`,
  delegation_labels_archive_update: `CREATE TRIGGER delegation_labels_archive_update AFTER UPDATE ON cleanup_state WHEN NEW.state!='visible' BEGIN DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.plan; END`
};
var normalize2 = (sql) => sql.trim().replace(/\s+/g, " ");
function labelledIntentsInstalled(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name='delegation_labels' OR name GLOB 'delegation_labels_*'").all();
  if (!rows.length)
    return false;
  const expected = { ...definitions2, ...rows.length > Object.keys(definitions2).length ? cleanupGuards : {} };
  requireProgress(rows.length === Object.keys(expected).length && rows.every((r) => typeof r.name === "string" && Object.hasOwn(expected, r.name) && normalize2(String(r.sql)) === normalize2(expected[r.name])), "schema");
  return true;
}
function installLabelledCleanupGuards(db) {
  if (!labelledIntentsInstalled(db) || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cleanup_state'").get())
    return;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='delegation_labels_archive_insert'").get())
    for (const sql of Object.values(cleanupGuards))
      db.exec(sql);
}
function installLabelledIntents(db) {
  if (!labelledIntentsInstalled(db))
    for (const sql of Object.values(definitions2))
      db.exec(sql);
  installLabelledCleanupGuards(db);
}
function dispatchLabel(description) {
  if (typeof description !== "string")
    return null;
  return /^\[ap:([A-Za-z0-9][A-Za-z0-9_.:-]{0,79})\](?: |(?![\s\S]))/.exec(description.slice(0, 86))?.[1] ?? null;
}

// shared/run-contract.ts
var integer3 = (v) => Number.isSafeInteger(v) && Number(v) >= 0;
var obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var timestamp = (v) => integer3(v) && v <= 8640000000000000;
var RUN_LIMITS = Object.freeze({ parent: 1024, total: 16384, candidates: 256, candidateAdoptionMs: 300000, observationEpochs: 32, jobs: 64, claims: 256, intents: LIVE_DELEGATION_LIMIT, page: 50, dtoBytes: 4096, responseBytes: 262144, queryBytes: 16384, cursorBytes: 4096, traversal: 2000, depth: 32, calls: 64, elapsedMs: 1e4 });
// shared/run-schema.ts
var versionOne = {
  runs_format: "CREATE TABLE runs_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=1), revision INTEGER NOT NULL, generation INTEGER NOT NULL, loss INTEGER NOT NULL CHECK(loss IN(0,1)))",
  runs_observation_epoch: "CREATE TABLE runs_observation_epoch(singleton INTEGER PRIMARY KEY CHECK(singleton=1), epoch INTEGER NOT NULL, invalid_through INTEGER NOT NULL)",
  runs_rows: "CREATE TABLE runs_rows(id TEXT PRIMARY KEY, source TEXT NOT NULL, parent TEXT NOT NULL, child TEXT, message TEXT, call TEXT, generation INTEGER NOT NULL, terminal INTEGER NOT NULL CHECK(terminal IN(0,1)), at INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4096), UNIQUE(source,parent,message,call))",
  runs_parent: "CREATE INDEX runs_parent ON runs_rows(source,parent,at)",
  runs_child: "CREATE INDEX runs_child ON runs_rows(source,child,at)",
  runs_candidates: "CREATE TABLE runs_candidates(source TEXT NOT NULL, child TEXT NOT NULL, generation INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4096), PRIMARY KEY(source,child))",
  runs_jobs: "CREATE TABLE runs_jobs(source TEXT NOT NULL, root TEXT NOT NULL, request_id TEXT NOT NULL, generation INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN('pending','running','complete','partial','failed')), claim TEXT, token TEXT, reason TEXT, PRIMARY KEY(source,root))",
  runs_intents: "CREATE TABLE runs_intents(source TEXT NOT NULL, parent TEXT NOT NULL, plan TEXT NOT NULL, oid TEXT NOT NULL, generation INTEGER NOT NULL, dispatch TEXT, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384), PRIMARY KEY(source,parent))",
  runs_claims: "CREATE TABLE runs_claims(source TEXT NOT NULL, child TEXT NOT NULL, execution INTEGER NOT NULL, oid TEXT NOT NULL, hash TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=2048), PRIMARY KEY(source,child,execution), UNIQUE(source,child,oid))",
  runs_retired: "CREATE TABLE runs_retired(source TEXT NOT NULL, child TEXT NOT NULL, execution INTEGER NOT NULL, oid TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(source,child,oid))",
  runs_recovery_work: "CREATE TABLE runs_recovery_work(source TEXT NOT NULL, root TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4194304), PRIMARY KEY(source,root))",
  runs_recovery_lease: "CREATE TABLE runs_recovery_lease(source TEXT NOT NULL, location TEXT NOT NULL, producer TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(source,location))",
  runs_capture_epoch: `CREATE TRIGGER runs_capture_epoch AFTER UPDATE OF enabled ON meta WHEN NEW.enabled != OLD.enabled BEGIN UPDATE runs_format SET generation=generation+1,revision=revision+1 WHERE singleton=1; UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1; UPDATE runs_jobs SET state='failed',claim=NULL,token=lower(hex(randomblob(16))),reason='capture-disabled' WHERE state IN('pending','running'); DELETE FROM runs_candidates; UPDATE receipts SET receipt=json_set(receipt,'$.delegation.state','retired','$.delegation.reason','capture-disabled') WHERE EXISTS(SELECT 1 FROM runs_intents i WHERE i.source=receipts.source AND i.plan=receipts.plan AND i.oid=receipts.oid); DELETE FROM runs_intents; END`,
  runs_plan_delete: "CREATE TRIGGER runs_plan_delete AFTER DELETE ON plans BEGIN UPDATE runs_rows SET payload=json_set(payload,'$.planContext',json('null'),'$.accepted',json('null')) WHERE source=OLD.source AND (json_extract(payload,'$.planContext.plan')=OLD.id OR json_extract(payload,'$.accepted.plan')=OLD.id); UPDATE runs_format SET revision=revision+1 WHERE singleton=1; END",
  runs_intent_delete: "CREATE TRIGGER runs_intent_delete BEFORE DELETE ON plans BEGIN DELETE FROM runs_intents WHERE source=OLD.source AND plan=OLD.id; END",
  runs_intent_close: "CREATE TRIGGER runs_intent_close AFTER UPDATE ON plans WHEN json_extract(NEW.snapshot,'$.lifecycle')!='active' BEGIN UPDATE receipts SET receipt=json_set(receipt,'$.delegation.state','retired','$.delegation.reason','closed') WHERE source=NEW.source AND plan=NEW.id AND oid IN(SELECT oid FROM runs_intents WHERE source=NEW.source AND plan=NEW.id); DELETE FROM runs_intents WHERE source=NEW.source AND plan=NEW.id; END",
  runs_progress_change: "CREATE TRIGGER runs_progress_change AFTER UPDATE ON plans BEGIN UPDATE runs_format SET revision=revision+1 WHERE singleton=1; END"
};
var normalized2 = (s) => s.trim().replace(/\s+/g, " ");
var definitions3 = { ...versionOne, runs_format: "CREATE TABLE runs_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=2), revision INTEGER NOT NULL, generation INTEGER NOT NULL, loss INTEGER NOT NULL CHECK(loss IN(0,1)), last_loss_at INTEGER, loss_sequence INTEGER NOT NULL, dismissed_loss_sequence INTEGER NOT NULL)" };
var epochless = { ...versionOne };
delete epochless.runs_observation_epoch;
epochless.runs_capture_epoch = epochless.runs_capture_epoch.replace(" UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1;", "");
function validateRuns(db, expected, version, epochs = true) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  requireProgress(rows.length === Object.keys(expected).length, "schema");
  for (const r of rows)
    requireProgress(typeof r.name === "string" && expected[r.name] !== undefined && normalized2(String(r.sql)) === normalized2(expected[r.name]), "schema");
  const f = db.prepare("SELECT * FROM runs_format").all();
  requireProgress(f.length === 1 && f[0].singleton === 1 && f[0].version === version && integer3(f[0].revision) && integer3(f[0].generation) && [0, 1].includes(Number(f[0].loss)), "schema");
  const r = f[0];
  if (version === 2)
    requireProgress(integer3(r.loss_sequence) && integer3(r.dismissed_loss_sequence) && r.dismissed_loss_sequence <= r.loss_sequence && (r.loss_sequence === 0 ? r.last_loss_at === null && r.dismissed_loss_sequence === 0 : r.loss === 1 && timestamp(r.last_loss_at)), "schema");
  if (epochs) {
    const e = db.prepare("SELECT * FROM runs_observation_epoch").all();
    requireProgress(e.length === 1 && e[0].singleton === 1 && integer3(e[0].epoch) && integer3(e[0].invalid_through) && e[0].invalid_through <= e[0].epoch, "schema");
  }
  return r;
}
function runFormat(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if (!rows.length)
    return null;
  const format = rows.find((r) => r.name === "runs_format");
  const version = normalized2(String(format?.sql)) === normalized2(versionOne.runs_format) ? 1 : 2;
  validateRuns(db, version === 1 ? versionOne : definitions3, version);
  return version;
}
function runsInstalled(db) {
  return runFormat(db) !== null;
}
function runStorageCompatibility(db) {
  const installed = db.prepare("SELECT name FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if (!installed.length)
    return "absent";
  if (!installed.some((r) => r.name === "runs_observation_epoch")) {
    validateMigrationInput(db, true);
    return "activation-required";
  }
  return runFormat(db) === 2 ? "current" : "previous";
}
function validateMigrationInput(db, oldEpochless) {
  const f = validateRuns(db, oldEpochless ? epochless : versionOne, 1, !oldEpochless);
  requireProgress(Number(f.revision) < Number.MAX_SAFE_INTEGER, "schema");
  return f;
}
function installRuns(db) {
  const installed = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if (installed.length) {
    const oldEpochless = !installed.some((r) => r.name === "runs_observation_epoch");
    const version = oldEpochless ? 1 : runFormat(db);
    if (version === 2)
      return;
    const f = validateMigrationInput(db, oldEpochless);
    if (oldEpochless) {
      db.exec(definitions3.runs_observation_epoch);
      db.exec("INSERT INTO runs_observation_epoch VALUES(1,0,0)");
    }
    const triggers = ["runs_capture_epoch", "runs_plan_delete", "runs_progress_change"];
    for (const name of triggers)
      db.exec(`DROP TRIGGER ${name}`);
    db.exec("DROP TABLE runs_format");
    db.exec(definitions3.runs_format);
    db.prepare("INSERT INTO runs_format VALUES(1,2,?,?,?,NULL,0,0)").run(Number(f.revision) + 1, f.generation, f.loss);
    for (const name of triggers)
      db.exec(definitions3[name]);
    validateRuns(db, definitions3, 2);
    return;
  }
  for (const sql of Object.values(definitions3))
    db.exec(sql);
  db.exec("INSERT INTO runs_format VALUES(1,2,0,0,0,NULL,0,0)");
  db.exec("INSERT INTO runs_observation_epoch VALUES(1,0,0)");
  validateRuns(db, definitions3, 2);
}
function runControl(db) {
  requireProgress(runFormat(db) === 2, "schema");
  const r = db.prepare("SELECT enabled,generation FROM meta JOIN runs_format USING(singleton)").get();
  return { enabled: r.enabled === 1, generation: Number(r.generation) };
}
function bump(db) {
  db.exec("UPDATE runs_format SET revision=revision+1 WHERE singleton=1");
}
function loss(db) {
  const now = Date.now(), f = db.prepare("SELECT loss_sequence,revision FROM runs_format WHERE singleton=1").get();
  requireProgress(timestamp(now) && integer3(f.loss_sequence) && f.loss_sequence < Number.MAX_SAFE_INTEGER && integer3(f.revision) && f.revision < Number.MAX_SAFE_INTEGER, "schema");
  db.prepare("UPDATE runs_format SET loss=1,last_loss_at=?,loss_sequence=loss_sequence+1,revision=revision+1 WHERE singleton=1").run(now);
}
function observationEpoch(db) {
  return Number(db.prepare("SELECT epoch FROM runs_observation_epoch WHERE singleton=1").get().epoch);
}
function observationInterrupted(db, epoch) {
  return epoch <= Number(db.prepare("SELECT invalid_through FROM runs_observation_epoch WHERE singleton=1").get().invalid_through);
}
function beginObservation(db) {
  runControl(db);
  db.exec("UPDATE runs_observation_epoch SET epoch=epoch+1 WHERE singleton=1");
  bump(db);
  return observationEpoch(db);
}
function runCaptureUnavailable(db) {
  if (runsInstalled(db)) {
    runControl(db);
    db.exec("UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1");
    loss(db);
  }
}
// shared/run-rows.ts
import { createHash as createHash4 } from "node:crypto";
function claimValue(value) {
  requireProgress(obj(value) && Object.keys(value).length === 6 && Object.keys(value).every((k) => ["oid", "outcome", "summary", "reportedAt", "sessionId", "association"].includes(k)) && identifier(value.oid) && identifier(value.sessionId) && ["done", "partial", "blocked"].includes(value.outcome) && typeof value.summary === "string" && value.summary.trim().length > 0 && value.summary.length <= 200 && !/[\u0000\r\n\u2028\u2029]/.test(value.summary) && integer3(value.reportedAt) && ["execution", "session-only"].includes(value.association), "corrupt");
  return { oid: value.oid, outcome: value.outcome, summary: value.summary, reportedAt: value.reportedAt, sessionId: value.sessionId, association: value.association };
}
function startEvent(value) {
  requireProgress(Array.isArray(value) && value.length === 2 && identifier(value[0]) && integer3(value[1]), "corrupt");
  return value;
}
function epochList(value) {
  requireProgress(Array.isArray(value) && value.length <= RUN_LIMITS.observationEpochs && value.every(integer3) && new Set(value).size === value.length, "corrupt");
  return value;
}
function factContinuity(startEpochs, factEpochs, startSequence, factSequence) {
  return factEpochs.some((epoch) => startEpochs.includes(epoch)) || startSequence !== undefined && factSequence === startSequence + 1;
}
function stagedClaim(value) {
  const { _epochs, ...claim } = JSON.parse(value);
  return { claim: claimValue(claim), epochs: _epochs === undefined ? [] : epochList(_epochs) };
}
function claimEpochs(db, r) {
  const value = db.prepare("SELECT json_extract(payload,'$._claimEpochs') AS epochs FROM runs_rows WHERE id=?").get(r.id);
  return value?.epochs ? epochList(JSON.parse(String(value.epochs))) : [];
}
function eventEpochs(c, kind) {
  const list = c[kind === "start" ? "startEpochs" : "endEpochs"], single = c[kind === "start" ? "startEpoch" : "endEpoch"];
  return list !== undefined ? epochList(list) : single !== undefined ? epochList([single]) : [];
}
function candidateStarts(c) {
  return [...Object.values(c.startEvidence ?? {}), ...c.start ? [{ event: c.start, epochs: eventEpochs(c, "start"), ambiguous: c.ambiguous }] : []].sort((a, b) => a.event.sequence - b.event.sequence);
}
function mergeEpochs(db, known, observed) {
  const merged = [...new Set([...known, ...observed])];
  if (merged.length > RUN_LIMITS.observationEpochs) {
    runCaptureUnavailable(db);
    return known;
  }
  return merged;
}
function runEventEpochs(db, r, kind) {
  const value = db.prepare(`SELECT json_extract(payload,'$._${kind}Epochs') AS epochs,json_extract(payload,'$._epoch') AS epoch FROM runs_rows WHERE id=?`).get(r.id);
  return value?.epochs ? epochList(JSON.parse(String(value.epochs))) : integer3(value?.epoch) ? [Number(value.epoch)] : [];
}
function claimFence(value) {
  requireProgress(Array.isArray(value) && value.length === 2 && identifier(value[0]) && typeof value[1] === "string" && /^[a-f0-9]{64}$/.test(value[1]), "corrupt");
  return value;
}
function row(value) {
  requireProgress(typeof value === "string" && Buffer.byteLength(value) <= RUN_LIMITS.dtoBytes, "corrupt");
  let r;
  try {
    r = JSON.parse(value);
  } catch {
    requireProgress(false, "corrupt");
  }
  requireProgress(obj(r) && identifier(r.id) && identifier(r.source) && identifier(r.parentSessionId) && (r.childSessionId === null || identifier(r.childSessionId)) && obj(r.ran) && ["unknown", "running", "succeeded", "failed", "interrupted"].includes(r.ran.state), "corrupt");
  if (Object.hasOwn(r, "_retiredClaim")) {
    requireProgress(r.childSessionId !== null, "corrupt");
    claimFence(r._retiredClaim);
    delete r._retiredClaim;
  }
  if (Object.hasOwn(r, "_startEvent")) {
    requireProgress(r.childSessionId !== null && r.ran.startedAt !== null, "corrupt");
    startEvent(r._startEvent);
    delete r._startEvent;
  }
  if (Object.hasOwn(r, "_epoch")) {
    requireProgress(integer3(r._epoch), "corrupt");
    delete r._epoch;
  }
  for (const key of ["_startEpochs", "_endEpochs", "_claimEpochs"])
    if (Object.hasOwn(r, key)) {
      epochList(r[key]);
      delete r[key];
    }
  if (Object.hasOwn(r, "_refresh")) {
    requireProgress(Array.isArray(r._refresh) && r._refresh.length === 2 && integer3(r._refresh[0]) && [0, 1, false, true].includes(r._refresh[1]), "corrupt");
    delete r._refresh;
  }
  const keys = (v, allowed) => obj(v) && Object.keys(v).length === allowed.length && Object.keys(v).every((k) => allowed.includes(k));
  const time = (v) => v === null || integer3(v);
  requireProgress(keys(r, ["id", "kind", "source", "parentSessionId", "childSessionId", "tool", "agent", "description", "dispatch", "planContext", "ran", "claimed", "accepted"]) && ["dispatch", "historical-session"].includes(r.kind) && [null, "subagent", "task"].includes(r.tool) && (r.agent === null || typeof r.agent === "string" && r.agent.length <= 80) && (r.description === null || typeof r.description === "string" && r.description.length <= 200), "corrupt");
  requireProgress(r.dispatch === null || keys(r.dispatch, ["messageId", "callId", "at"]) && identifier(r.dispatch.messageId) && identifier(r.dispatch.callId) && integer3(r.dispatch.at), "corrupt");
  requireProgress(r.planContext === null || keys(r.planContext, ["plan", "revision", "observedAt"]) && identifier(r.planContext.plan) && integer3(r.planContext.revision) && integer3(r.planContext.observedAt), "corrupt");
  requireProgress(keys(r.ran, ["state", "dispatchState", "startedAt", "endedAt", "updatedAt", "provenance", "eventId", "sequence", "errorType", "interruptionReason"]) && ["pending", "returned", "failed-unconfirmed", "unconfirmed", "historical"].includes(r.ran.dispatchState) && ["dispatch", "native-event", "native-session"].includes(r.ran.provenance) && time(r.ran.startedAt) && time(r.ran.endedAt) && integer3(r.ran.updatedAt) && (r.ran.eventId === null || identifier(r.ran.eventId)) && time(r.ran.sequence) && (r.ran.errorType === null || r.ran.errorType === safeErrorType(r.ran.errorType)) && [null, "user", "shutdown", "superseded", "inactivity", "unknown"].includes(r.ran.interruptionReason), "corrupt");
  if (r.claimed)
    claimValue(r.claimed);
  if (r.accepted)
    requireProgress(keys(r.accepted, ["plan", "revision", "items", "omittedItems"]) && identifier(r.accepted.plan) && integer3(r.accepted.revision) && integer3(r.accepted.omittedItems) && Array.isArray(r.accepted.items) && r.accepted.items.length <= 50 && r.accepted.items.every((i) => keys(i, ["id", "status"]) && identifier(i.id) && ["pending", "working", "blocked", "done", "skipped"].includes(i.status)), "corrupt");
  return r;
}
function save(db, r, retiredClaim, provenStart, evidence) {
  const existing = db.prepare("SELECT json_extract(payload,'$._retiredClaim') AS fence,json_extract(payload,'$._startEvent') AS start,json_extract(payload,'$._epoch') AS epoch,json_extract(payload,'$._startEpochs') AS start_epochs,json_extract(payload,'$._endEpochs') AS end_epochs,json_extract(payload,'$.ran.eventId') AS event,json_extract(payload,'$._refresh') AS refresh FROM runs_rows WHERE id=?").get(r.id);
  const fence = retiredClaim ?? (existing?.fence ? claimFence(JSON.parse(String(existing.fence))) : undefined);
  const start = provenStart ?? (existing?.start ? startEvent(JSON.parse(String(existing.start))) : undefined);
  const startEpochs = evidence?.start ?? (existing?.start_epochs ? epochList(JSON.parse(String(existing.start_epochs))) : undefined);
  const endEpochs = r.ran.endedAt === null ? undefined : evidence?.end ?? (existing?.event === r.ran.eventId && existing?.end_epochs ? epochList(JSON.parse(String(existing.end_epochs))) : undefined);
  const refresh = existing?.refresh ? JSON.parse(String(existing.refresh)) : undefined;
  const claims = r.claimed ? evidence?.claim ?? claimEpochs(db, r) : undefined;
  const payload = { ...r, ...fence ? { _retiredClaim: fence } : {}, ...start ? { _startEvent: start } : {}, ...existing?.epoch !== null && existing?.epoch !== undefined ? { _epoch: existing.epoch } : {}, ...startEpochs ? { _startEpochs: startEpochs } : {}, ...endEpochs ? { _endEpochs: endEpochs } : {}, ...claims ? { _claimEpochs: claims } : {}, ...refresh ? { _refresh: [refresh[0], Number(refresh[1])] } : {} };
  let text = JSON.stringify(payload);
  if (Buffer.byteLength(text) > RUN_LIMITS.dtoBytes) {
    r.agent = null;
    r.description = null;
    r.accepted = null;
    payload.agent = null;
    payload.description = null;
    payload.accepted = null;
    loss(db);
    text = JSON.stringify(payload);
  }
  if (Buffer.byteLength(text) > RUN_LIMITS.dtoBytes) {
    const proof = claims?.find((epoch) => startEpochs?.includes(epoch));
    if (payload._startEpochs)
      payload._startEpochs = proof === undefined ? [] : [proof];
    if (payload._claimEpochs)
      payload._claimEpochs = proof === undefined ? [] : [proof];
    if (payload._endEpochs)
      payload._endEpochs = [];
    runCaptureUnavailable(db);
    text = JSON.stringify(payload);
  }
  if (Buffer.byteLength(text) > RUN_LIMITS.dtoBytes) {
    runCaptureUnavailable(db);
    return false;
  }
  row(text);
  db.prepare("UPDATE runs_rows SET child=?,terminal=?,payload=? WHERE id=?").run(r.childSessionId, Number(["succeeded", "failed", "interrupted"].includes(r.ran.state) || r.ran.dispatchState === "failed-unconfirmed" || r.ran.dispatchState === "unconfirmed" && r.childSessionId === null), text, r.id);
  bump(db);
  return true;
}
function retainedCount(db) {
  return Number(db.prepare("SELECT (SELECT count(*) FROM runs_rows)+(SELECT count(*) FROM runs_jobs)+(SELECT count(*) FROM runs_retired)+(SELECT count(*) FROM runs_recovery_lease)+(SELECT count(*) FROM runs_claims)+(SELECT count(*) FROM runs_recovery_work) AS n").get().n);
}
function capacity(db, parent) {
  for (let attempts = 0;attempts < 4; attempts++) {
    const fullParent = parent && Number(db.prepare("SELECT count(*) AS n FROM runs_rows WHERE source=? AND parent=?").get(parent.source, parent.parent).n) >= RUN_LIMITS.parent;
    if (!fullParent && retainedCount(db) < RUN_LIMITS.total)
      return true;
    const labelled = labelledIntentsInstalled(db) ? "AND NOT EXISTS(SELECT 1 FROM delegation_labels i WHERE i.dispatch=runs_rows.id)" : "";
    const victim = db.prepare(`SELECT id,source,child,payload FROM runs_rows WHERE terminal=1 AND NOT EXISTS(SELECT 1 FROM runs_intents i WHERE i.dispatch=runs_rows.id) ${labelled}
      AND (child IS NULL OR NOT EXISTS(SELECT 1 FROM runs_rows d WHERE d.source=runs_rows.source AND d.parent=runs_rows.child)
        OR EXISTS(SELECT 1 FROM runs_rows edge WHERE edge.source=runs_rows.source AND edge.parent=runs_rows.parent AND edge.child=runs_rows.child AND edge.id!=runs_rows.id))
      ${fullParent ? "AND source=? AND parent=?" : ""} ORDER BY at,id LIMIT 1`).get(...fullParent ? [parent.source, parent.parent] : []);
    if (!victim) {
      loss(db);
      return false;
    }
    const r = row(victim.payload);
    const dropped = JSON.parse(String(victim.payload))._retiredClaim;
    if ((r.claimed || dropped) && r.childSessionId) {
      const fences = new Map(dropped ? [dropped] : []);
      if (r.claimed)
        fences.set(r.claimed.oid, hash2([r.claimed.outcome, r.claimed.summary]));
      if (retainedCount(db) + fences.size - 1 > RUN_LIMITS.total) {
        loss(db);
        return false;
      }
      for (const [oid, digest] of fences)
        db.prepare("INSERT INTO runs_retired VALUES(?,?,?,?,?) ON CONFLICT(source,child,oid) DO UPDATE SET execution=max(execution,excluded.execution)").run(r.source, r.childSessionId, r.ran.sequence ?? 0, oid, digest);
    }
    db.prepare("DELETE FROM runs_rows WHERE id=?").run(victim.id);
    loss(db);
  }
  return false;
}
function metadataString(v, max) {
  return typeof v === "string" ? v.replace(/[\u0000\r\n\t\u2028\u2029]/g, " ").slice(0, max) || null : null;
}
function safeErrorType(v) {
  return typeof v === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(v) ? v : "unknown";
}
function hash2(v) {
  return createHash4("sha256").update(canonical(v)).digest("hex");
}
function keyId(k) {
  return hash2([k.source, k.parent, k.message, k.call]);
}
function candidate(db, source, child) {
  const r = db.prepare("SELECT CASE WHEN length(CAST(payload AS BLOB))<=4096 THEN payload END AS payload FROM runs_candidates WHERE source=? AND child=?").get(source, child);
  if (!r)
    return null;
  requireProgress(typeof r.payload === "string", "corrupt");
  return JSON.parse(r.payload);
}
function provenStart(db, r) {
  const stored = db.prepare("SELECT json_extract(payload,'$._startEvent') AS start FROM runs_rows WHERE id=?").get(r.id);
  const proof = stored?.start ? startEvent(JSON.parse(String(stored.start))) : r.ran.state === "running" && r.ran.eventId && r.ran.sequence !== null ? [r.ran.eventId, r.ran.sequence] : null;
  return proof && r.childSessionId && r.ran.startedAt !== null ? { source: r.source, child: r.childSessionId, id: proof[0], sequence: proof[1], at: r.ran.startedAt, state: "running", errorType: null, interruptionReason: null } : null;
}
function nextStart(db, start) {
  const stored = db.prepare(`SELECT payload,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
    FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence>? ORDER BY sequence LIMIT 1`).get(start.source, start.child, start.sequence);
  const known = stored ? provenStart(db, row(stored.payload)) : null, c = candidate(db, start.source, start.child), pending = c && candidateStarts(c).find((s) => s.event.sequence > start.sequence)?.event;
  return pending && pending.sequence > start.sequence && (!known || pending.sequence < known.sequence) ? pending : known;
}
// shared/run-intents.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// shared/delegation-view.ts
var DELEGATION_VIEW_LIMITS = Object.freeze({
  receipts: 128,
  plans: 2048,
  planReceipts: 4096,
  tasks: 50,
  identifierCodeUnits: 200,
  reasonCodeUnits: BLOCKER_LIMITS.textCodeUnits,
  inputBytes: SEARCH_LIMITS.inputBytes,
  responseBytes: SEARCH_LIMITS.responseBytes,
  tokenBytes: SEARCH_LIMITS.cursorBytes
});

// shared/run-intents.ts
function readIntent(r) {
  if (!r)
    return null;
  requireProgress(typeof r.payload === "string", "corrupt");
  return { ...JSON.parse(r.payload), dispatch: r.dispatch };
}
function activeIntent(db, source, parent, label) {
  if (label !== undefined && !labelledIntentsInstalled(db))
    return null;
  return readIntent(label === undefined ? db.prepare("SELECT dispatch,CASE WHEN length(CAST(payload AS BLOB))<=16384 THEN payload END AS payload FROM runs_intents WHERE source=? AND parent=?").get(source, parent) : db.prepare("SELECT dispatch,payload FROM delegation_labels WHERE source=? AND parent=? AND label=?").get(source, parent, label));
}
function labelledIntentCount(db, source, parent, plan) {
  if (!labelledIntentsInstalled(db))
    return 0;
  return Number((plan === undefined ? db.prepare("SELECT count(*) AS n FROM delegation_labels WHERE source=? AND parent=?").get(source, parent) : db.prepare("SELECT count(*) AS n FROM delegation_labels WHERE source=? AND parent=? AND plan=?").get(source, parent, plan)).n);
}
function labelledFenceReason(d, generation, cleanupRev) {
  if (!integer3(d.generation) || !integer3(d.cleanupRev))
    return "invalid";
  return d.cleanupRev !== cleanupRev ? "closed" : d.generation !== generation ? "capture-disabled" : null;
}
function intentDisposition(db, i, state, reason, dispatch, receipt) {
  const run = dispatch ? db.prepare("SELECT message,call,child FROM runs_rows WHERE id=? AND source=? AND parent=?").get(dispatch, i.caller.sourceId, i.caller.sessionId) : undefined;
  const declaration = { oid: i.request.oid, coordinatorSessionId: i.caller.sessionId, declaredRevision: i.request.rev, taskIds: [...i.request.assign], dispatch: run ? { tool: "subagent", messageId: String(run.message), callId: String(run.call) } : null };
  const fields = { state, memoryOnly: false, lostOnRestart: false, sourceId: i.caller.sourceId, declaration, ...dispatch ? { dispatchId: dispatch } : {}, ...reason ? { reason } : {}, ...state === "retired" && reason !== "cancelled" ? { recovery: "redeclare-or-link" } : {}, ...receipt ? { receipt, childSessionId: run?.child } : {} };
  const reply = { plan: i.request.plan, rev: i.request.rev, ...i.request.label === undefined ? { delegation: { ...fields, requires: "supported-next-delegation" } } : { labelledDelegation: { ...fields, requires: "matching-labelled-dispatch", label: i.request.label, generation: i.generation, cleanupRev: i.cleanupRev } } };
  db.prepare("UPDATE receipts SET receipt=? WHERE source=? AND plan=? AND oid=?").run(JSON.stringify(reply), i.caller.sourceId, i.request.plan, i.request.oid);
  return reply;
}

class PendingDelegationError extends ProgressError {
  constructor() {
    super("conflict");
  }
}
function retireCleanupIntent(db, source, plan) {
  if (runStorageCompatibility(db) !== "absent")
    db.prepare("DELETE FROM runs_intents WHERE source=? AND plan=?").run(source, plan);
  if (labelledIntentsInstalled(db)) {
    installLabelledCleanupGuards(db);
    db.prepare("DELETE FROM delegation_labels WHERE source=? AND plan=?").run(source, plan);
  }
}
function reservationObservation(db, i) {
  return db.prepare(`SELECT child,message,call,json_extract(payload,'$.ran.dispatchState') AS state FROM runs_rows WHERE id=? AND generation=? AND source=? AND parent=?`).get(i.dispatch, i.generation, i.caller.sourceId, i.caller.sessionId);
}
function declareIntent(db, r, actor, validate) {
  const c = runControl(db);
  requireProgress(c.enabled, "disabled");
  const payloadHash = hash2([r, actor.sourceId, actor.sessionId]);
  const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.plan) : undefined;
  requireProgress(cleanup?.state !== "deleted", "not-found");
  requireProgress(cleanup?.state !== "archived", "closed");
  const old = db.prepare("SELECT payload_hash,receipt FROM receipts WHERE source=? AND plan=? AND oid=?").get(actor.sourceId, r.plan, r.oid);
  if (old) {
    requireProgress(old.payload_hash === payloadHash, "operation-reused");
    const receipt = JSON.parse(String(old.receipt));
    const labelled = receipt.labelledDelegation;
    if (r.label !== undefined && ["pending", "reserved"].includes(labelled?.state)) {
      const reason = labelledFenceReason(labelled, c.generation, Number(cleanup?.generation ?? 0));
      const intent = activeIntent(db, actor.sourceId, actor.sessionId, r.label);
      if (reason || intent?.request.plan !== r.plan || intent.request.oid !== r.oid)
        return { ...receipt, labelledDelegation: { ...labelled, state: "retired", reason: reason ?? "missing-proof", recovery: "redeclare-or-link" } };
    }
    if (cleanup?.state === "visible" && ["pending", "reserved"].includes(receipt.delegation?.state)) {
      const intent = activeIntent(db, actor.sourceId, actor.sessionId);
      if (intent?.request.plan !== r.plan || intent.request.oid !== r.oid)
        return { ...receipt, delegation: { ...receipt.delegation, state: "retired", reason: "closed", recovery: "redeclare-or-link" } };
    }
    return receipt;
  }
  validate();
  if (r.label !== undefined)
    installLabelledIntents(db);
  const labelled = labelledIntentsInstalled(db);
  if (labelled && cleanupInstalled(db))
    db.exec(`DELETE FROM delegation_labels WHERE EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=delegation_labels.source AND c.plan=delegation_labels.plan AND c.generation!=delegation_labels.cleanup_rev)`);
  const current = activeIntent(db, actor.sourceId, actor.sessionId, r.label);
  if (r.label === undefined ? labelledIntentCount(db, actor.sourceId, actor.sessionId) > 0 : activeIntent(db, actor.sourceId, actor.sessionId))
    throw new PendingDelegationError;
  if (r.assign.length) {
    if (current)
      throw new PendingDelegationError;
    if (r.label !== undefined && db.prepare(`SELECT 1 FROM delegation_labels i,json_each(i.payload,'$.request.assign') item
      WHERE i.source=? AND i.plan=? AND item.value IN (SELECT value FROM json_each(?)) LIMIT 1`).get(actor.sourceId, r.plan, JSON.stringify(r.assign)))
      throw new PendingDelegationError;
    const count = db.prepare(`SELECT (SELECT count(*) FROM runs_intents)${labelled ? "+(SELECT count(*) FROM delegation_labels)" : ""} AS n`).get().n;
    requireProgress(Number(count) < RUN_LIMITS.intents, "busy");
  } else if (current) {
    if (r.label !== undefined && current.request.plan !== r.plan)
      throw new PendingDelegationError;
    intentDisposition(db, current, "retired", "cancelled", current.dispatch ?? undefined);
    deleteIntent(db, current);
  }
  const i = { request: r, caller: { sourceId: actor.sourceId, sessionId: actor.sessionId }, generation: c.generation, bindOid: `binding-${randomUUID2()}`, dispatch: null, ...r.label === undefined ? {} : { cleanupRev: Number(cleanup?.generation ?? 0) } };
  db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)").run(actor.sourceId, r.plan, r.oid, payloadHash, "{}");
  if (r.assign.length) {
    if (r.label === undefined)
      db.prepare("INSERT INTO runs_intents VALUES(?,?,?,?,?,NULL,?)").run(actor.sourceId, actor.sessionId, r.plan, r.oid, c.generation, JSON.stringify(i));
    else
      db.prepare("INSERT INTO delegation_labels VALUES(?,?,?,?,?,?,NULL,?,?)").run(actor.sourceId, actor.sessionId, r.label, r.plan, r.oid, c.generation, i.cleanupRev, JSON.stringify(i));
  }
  return intentDisposition(db, i, r.assign.length ? "pending" : "retired", r.assign.length ? undefined : "cancelled");
}
function reservedById(db, source, parent, dispatch) {
  const i = activeIntent(db, source, parent);
  if (i?.dispatch === dispatch)
    return i;
  if (!labelledIntentsInstalled(db))
    return null;
  const found = readIntent(db.prepare("SELECT dispatch,payload FROM delegation_labels WHERE source=? AND parent=? AND dispatch=?").get(source, parent, dispatch));
  if (!found)
    return null;
  const cleanup = cleanupInstalled(db) ? cleanupState(db, source, found.request.plan) : undefined;
  return found.cleanupRev === Number(cleanup?.generation ?? 0) ? found : null;
}
function reservedIntent(db, k) {
  return reservedById(db, k.source, k.parent, keyId(k));
}
function deleteIntent(db, i) {
  if (i.request.label === undefined)
    db.prepare("DELETE FROM runs_intents WHERE source=? AND parent=? AND oid=?").run(i.caller.sourceId, i.caller.sessionId, i.request.oid);
  else
    db.prepare("DELETE FROM delegation_labels WHERE source=? AND parent=? AND label=? AND oid=?").run(i.caller.sourceId, i.caller.sessionId, i.request.label, i.request.oid);
}
function settleIntent(db, i, receipt, reason) {
  intentDisposition(db, i, receipt ? "bound" : "retired", reason, i.dispatch ?? undefined, receipt);
  deleteIntent(db, i);
}
function delegationAssignmentRecovery(db, sourceId, plan, sessionId, a, budget) {
  const current = db.prepare("SELECT length(CAST(snapshot AS BLOB)) AS bytes,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?").get(Math.max(0, budget), sourceId, plan);
  const result = { bytes: Number(current?.bytes ?? 0), complete: true, recovered: false, finished: false };
  if (!current)
    return result;
  if (typeof current.snapshot !== "string") {
    result.complete = false;
    return result;
  }
  try {
    const p = JSON.parse(current.snapshot);
    if (p.sourceId !== sourceId || p.id !== plan || p.sessionId !== sessionId || !Number.isSafeInteger(p.revision) || !Array.isArray(p.items) || !Array.isArray(p.links))
      result.complete = false;
    else {
      result.finished = p.lifecycle === "active" ? false : ["finished", "failed", "cancelled"].includes(p.lifecycle) ? true : null;
      result.recovered = p.revision > a.declaredRevision && a.taskIds.length > 0 && a.taskIds.every((id) => {
        const item = p.items.find((i) => i?.id === id);
        return item?.kind === "task" && identifier(item.assigneeSessionId) && item.assigneeSessionId !== sessionId && p.links.some((l) => l?.sessionId === item.assigneeSessionId && Array.isArray(l.itemIds) && l.itemIds.includes(id));
      });
    }
  } catch {
    result.complete = false;
  }
  return result;
}
function coordinatedPlans(db, sourceId, sessionId) {
  const rows = db.prepare("SELECT rowid AS row,octet_length(snapshot) AS bytes FROM plans WHERE source=? ORDER BY rowid DESC LIMIT ?").all(sourceId, DELEGATION_VIEW_LIMITS.plans + 1);
  let bytes = 0, admitted = 0;
  while (admitted < rows.length && admitted < DELEGATION_VIEW_LIMITS.plans && bytes + Number(rows[admitted].bytes) <= DELEGATION_VIEW_LIMITS.inputBytes)
    bytes += Number(rows[admitted++].bytes);
  const owned = !admitted ? [] : db.prepare(`SELECT id,owner FROM (SELECT id,CASE WHEN json_valid(snapshot) THEN json_extract(snapshot,'$.sessionId') END AS owner FROM plans WHERE source=? AND rowid>=?)
    WHERE owner=? OR owner IS NULL`).all(sourceId, rows[admitted - 1].row, sessionId);
  const ids = new Set(owned.filter((r) => r.owner !== null).map((r) => String(r.id))), covered = admitted === rows.length;
  if (!covered)
    for (const r of db.prepare(`SELECT DISTINCT plan FROM (SELECT source,plan,receipt FROM receipts ORDER BY rowid DESC LIMIT ?)
    WHERE source=? AND json_valid(receipt) AND ? IN (json_extract(receipt,'$.delegation.declaration.coordinatorSessionId'),json_extract(receipt,'$.labelledDelegation.declaration.coordinatorSessionId'))`).all(DELEGATION_VIEW_LIMITS.planReceipts, sourceId, sessionId))
      ids.add(String(r.plan));
  return { ids: [...ids], complete: covered && owned.every((r) => r.owner !== null) };
}
function delegationRefusals(db, binding, sourceId, sessionId) {
  requireProgress(identifier(sourceId) && identifier(sessionId));
  const result = { sourceId, sessionId, complete: true, refusals: [] };
  if (!binding.verified || binding.sourceId !== sourceId || db.prepare("SELECT verified FROM sources WHERE id=?").get(sourceId)?.verified !== 1) {
    result.complete = false;
    return result;
  }
  const control = runControl(db);
  if (!control.enabled) {
    result.complete = false;
    return result;
  }
  const plans = coordinatedPlans(db, sourceId, sessionId);
  result.complete = plans.complete;
  if (!plans.ids.length)
    return result;
  const own = JSON.stringify(plans.ids), scope = "FROM receipts WHERE source=? AND plan IN (SELECT value FROM json_each(?))";
  const beyond = db.prepare(`SELECT rowid AS row ${scope} ORDER BY rowid DESC LIMIT 1 OFFSET ?`).get(sourceId, own, DELEGATION_VIEW_LIMITS.planReceipts);
  const rows = db.prepare(`SELECT plan,oid,length(CAST(receipt AS BLOB)) AS bytes,CASE WHEN length(CAST(receipt AS BLOB))<=16384 THEN receipt END AS receipt ${scope} AND rowid>?
    AND CASE WHEN json_valid(receipt) THEN json_type(receipt,'$.delegation') IS NOT NULL OR json_type(receipt,'$.labelledDelegation') IS NOT NULL ELSE 1 END
    ORDER BY rowid DESC LIMIT ?`).all(sourceId, own, beyond?.row ?? -1, DELEGATION_VIEW_LIMITS.receipts + 1);
  if (beyond || rows.length > DELEGATION_VIEW_LIMITS.receipts)
    result.complete = false;
  let bytes = 0;
  const seen = new Set, unreadablePlans = new Set;
  for (const row of rows.slice(0, DELEGATION_VIEW_LIMITS.receipts)) {
    bytes += Number(row.bytes);
    if (bytes > DELEGATION_VIEW_LIMITS.inputBytes) {
      result.complete = false;
      break;
    }
    if (typeof row.receipt !== "string") {
      result.complete = false;
      unreadablePlans.add(String(row.plan));
      continue;
    }
    let r;
    try {
      r = JSON.parse(row.receipt);
    } catch {
      result.complete = false;
      unreadablePlans.add(String(row.plan));
      continue;
    }
    const d = r?.labelledDelegation ?? r?.delegation;
    if (!d)
      continue;
    const label = r?.labelledDelegation ? d.label : undefined;
    if (r?.labelledDelegation && !identifier(label)) {
      result.complete = false;
      unreadablePlans.add(String(row.plan));
      continue;
    }
    const key = label === undefined ? String(row.plan) : JSON.stringify([row.plan, label]);
    if (seen.has(key) || unreadablePlans.has(String(row.plan)))
      continue;
    const a = d.declaration;
    if (!a) {
      result.complete = false;
      seen.add(key);
      continue;
    }
    if (d.sourceId !== sourceId || a.coordinatorSessionId !== sessionId)
      continue;
    seen.add(key);
    if (!identifier(row.plan) || r.plan !== row.plan || a.oid !== row.oid || !identifier(a.oid) || !Number.isSafeInteger(a.declaredRevision) || a.declaredRevision < 1 || r.rev !== a.declaredRevision || !Array.isArray(a.taskIds) || a.taskIds.length > DELEGATION_VIEW_LIMITS.tasks || !a.taskIds.every(identifier) || new Set(a.taskIds).size !== a.taskIds.length || a.dispatch !== null && (!a.dispatch || a.dispatch.tool !== "subagent" || !identifier(a.dispatch.messageId) || !identifier(a.dispatch.callId))) {
      result.complete = false;
      continue;
    }
    const cleanup = cleanupInstalled(db) ? cleanupState(db, sourceId, r.plan) : undefined;
    if (cleanup?.state === "archived" || cleanup?.state === "deleted")
      continue;
    if (["pending", "reserved"].includes(d.state) && (d.state === "reserved" !== (a.dispatch !== null) || !a.taskIds.length)) {
      result.complete = false;
      continue;
    }
    const pending = ["pending", "reserved"].includes(d.state);
    const current = pending ? activeIntent(db, sourceId, sessionId, label) : null;
    const orphaned = pending && (!current || current.request.plan !== r.plan || current.request.oid !== row.oid);
    const fence = pending && label !== undefined ? labelledFenceReason(d, control.generation, Number(cleanup?.generation ?? 0)) : null;
    if (fence === "invalid" || orphaned && !fence && label === undefined && cleanup?.state !== "visible") {
      result.complete = false;
      continue;
    }
    const reason = fence ?? (orphaned ? label === undefined ? "closed" : "missing-proof" : d.reason);
    if (!orphaned && !fence && d.state !== "retired" || reason === "cancelled" || !a.taskIds.length)
      continue;
    const recovery = delegationAssignmentRecovery(db, sourceId, r.plan, sessionId, a, DELEGATION_VIEW_LIMITS.inputBytes - bytes);
    bytes += recovery.bytes;
    if (!recovery.complete || recovery.finished === null)
      result.complete = false;
    if (recovery.recovered || recovery.finished && reason !== "closed")
      continue;
    if (result.refusals.length === 3) {
      result.complete = false;
      continue;
    }
    const reasons = ["relevant-change", "conflict", "structural-change", "closed", "assignment", "source-unverified", "unverified", "incomplete-proof", "missing-proof", "budget", "dispatch-unconfirmed", "binding", "disabled", "capture-disabled", "not-found", "storage", "corrupt", "schema", "busy"];
    result.refusals.push({ plan: r.plan, ...label === undefined ? {} : { label }, declaration: { oid: a.oid, coordinatorSessionId: sessionId, declaredRevision: a.declaredRevision, taskIds: [...a.taskIds], dispatch: a.dispatch ? { tool: "subagent", messageId: a.dispatch.messageId, callId: a.dispatch.callId } : null }, reason: reasons.includes(reason) ? reason : "unverified", recovery: "redeclare-or-link" });
  }
  return result;
}
// shared/run-claims.ts
function claimHash(r) {
  return hash2([r.outcome, r.summary]);
}
function claimFits(db, r, claim, epochs = claimEpochs(db, r), start = provenStart(db, r)) {
  if (!start || claim.reportedAt < start.at || r.ran.endedAt !== null && claim.reportedAt > r.ran.endedAt)
    return false;
  if (r.ran.state === "unknown" || !factContinuity(runEventEpochs(db, r, "start"), epochs)) {
    loss(db);
    return false;
  }
  const next = nextStart(db, start);
  return !next || next.at >= start.at && claim.reportedAt < next.at;
}
function claimOwners(db, source, child, claim, epochs) {
  return db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL
    AND json_extract(payload,'$.ran.startedAt')<=? AND (json_extract(payload,'$.ran.endedAt') IS NULL OR json_extract(payload,'$.ran.endedAt')>=?)
    ORDER BY coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) DESC LIMIT 2`).all(source, child, claim.reportedAt, claim.reportedAt).map((v) => row(v.payload)).filter((r) => claimFits(db, r, claim, epochs));
}
function attachClaim(db, r) {
  if (!r.childSessionId || r.ran.startedAt === null || r.claimed)
    return;
  const claims = db.prepare("SELECT * FROM runs_claims WHERE source=? AND child=? LIMIT 2").all(r.source, r.childSessionId);
  const matching = claims.filter((c) => {
    const { claim, epochs } = stagedClaim(String(c.payload));
    return claimFits(db, r, claim, epochs) && (Number(c.execution) === 0 || Number(c.execution) <= Number(r.ran.sequence));
  });
  if (matching.length !== 1)
    return;
  const { claim, epochs } = stagedClaim(String(matching[0].payload)), owners = claimOwners(db, r.source, r.childSessionId, claim, epochs);
  if (owners.length !== 1 || owners[0].id !== r.id)
    return;
  r.claimed = { ...claim, association: "execution" };
  if (!save(db, r, undefined, undefined, { claim: epochs })) {
    r.claimed = null;
    return;
  }
  db.prepare("DELETE FROM runs_claims WHERE source=? AND child=? AND execution=?").run(r.source, r.childSessionId, matching[0].execution);
}
function reassociateClaims(db, source, child) {
  for (const staged of db.prepare("SELECT payload FROM runs_claims WHERE source=? AND child=? LIMIT ?").all(source, child, RUN_LIMITS.claims)) {
    const { claim, epochs } = stagedClaim(String(staged.payload));
    const owners = claimOwners(db, source, child, claim, epochs);
    if (owners.length === 1)
      attachClaim(db, owners[0]);
  }
}
function knownHandoff(db, source, child, oid) {
  return !!(db.prepare("SELECT 1 FROM runs_claims WHERE source=? AND child=? AND oid=?").get(source, child, oid) ?? db.prepare("SELECT 1 FROM runs_retired WHERE source=? AND child=? AND oid=?").get(source, child, oid) ?? db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND (json_extract(payload,'$.claimed.oid')=? OR json_extract(payload,'$._retiredClaim[0]')=?) LIMIT 1").get(source, child, oid, oid));
}
function handoff(db, r, actor, now, epoch = observationEpoch(db)) {
  requireProgress(runControl(db).enabled, "disabled");
  requireProgress(actor.verifiedSource && identifier(actor.parentId) && actor.ancestry?.[0] === actor.parentId && actor.ancestry.length <= 32, "assignment");
  requireProgress(db.prepare("SELECT verified FROM sources WHERE id=?").get(actor.sourceId)?.verified === 1, "source-unverified");
  const existing = db.prepare("SELECT payload FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.claimed.oid')=? LIMIT 1").get(actor.sourceId, actor.sessionId, r.oid);
  if (existing) {
    const owner = row(existing.payload), claim = owner.claimed;
    requireProgress(hash2([claim.outcome, claim.summary]) === claimHash(r), "operation-reused");
    if (claimFits(db, owner, claim))
      return { handoff: claim };
    loss(db);
    if (!saveFacts(db, owner, provenStart(db, owner)))
      return { error: "busy" };
  }
  const oldClaim = db.prepare("SELECT hash FROM runs_retired WHERE source=? AND child=? AND oid=?").get(actor.sourceId, actor.sessionId, r.oid) ?? db.prepare("SELECT json_extract(payload,'$._retiredClaim[1]') AS hash FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$._retiredClaim[0]')=? LIMIT 1").get(actor.sourceId, actor.sessionId, r.oid);
  if (oldClaim)
    return { error: oldClaim.hash === claimHash(r) ? "not-found" : "operation-reused" };
  const retired = db.prepare("SELECT max(execution) AS execution FROM runs_retired WHERE source=? AND child=?").get(actor.sourceId, actor.sessionId);
  const c = candidate(db, actor.sourceId, actor.sessionId);
  const retained = db.prepare("SELECT json_extract(payload,'$.ran.sequence') AS seq,json_extract(payload,'$.ran.startedAt') AS started_at FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.ran.state')='running' ORDER BY at DESC LIMIT 1").get(actor.sourceId, actor.sessionId);
  const execution = c?.start?.sequence ?? Number(retained?.seq ?? 0);
  const staged = db.prepare("SELECT oid,hash,payload FROM runs_claims WHERE source=? AND child=? AND (execution=? OR oid=?) LIMIT 1").get(actor.sourceId, actor.sessionId, execution, r.oid);
  if (staged) {
    if (staged.oid !== r.oid)
      return { error: "conflict" };
    if (staged.hash !== claimHash(r))
      return { error: "operation-reused" };
    return { handoff: stagedClaim(String(staged.payload)).claim };
  }
  const runs = db.prepare("SELECT payload FROM runs_rows WHERE source=? AND child=? ORDER BY at DESC LIMIT 2").all(actor.sourceId, actor.sessionId).map((v) => row(v.payload));
  if (!integer3(epoch))
    return { error: "invalid" };
  const epochs = observationInterrupted(db, epoch) ? [] : [epoch];
  const current = claimOwners(db, actor.sourceId, actor.sessionId, { oid: r.oid, outcome: r.outcome, summary: r.summary, reportedAt: now, sessionId: actor.sessionId, association: "session-only" }, epochs);
  const currentStart = c?.start?.at ?? retained?.started_at ?? runs.find((v) => v.ran.startedAt !== null)?.ran.startedAt;
  if (current.some((v) => v.claimed) || runs.some((v) => v.claimed && currentStart === v.ran.startedAt))
    return { error: "conflict" };
  if (retired?.execution !== null && retired?.execution !== undefined && execution <= Number(retired.execution))
    return { error: "not-found" };
  if (Number(db.prepare("SELECT count(*) AS n FROM runs_claims").get().n) >= RUN_LIMITS.claims || !capacity(db))
    return { error: "busy" };
  const claim = { oid: r.oid, outcome: r.outcome, summary: r.summary, reportedAt: now, sessionId: actor.sessionId, association: "session-only" };
  db.prepare("INSERT INTO runs_claims VALUES(?,?,?,?,?,?)").run(actor.sourceId, actor.sessionId, execution, r.oid, claimHash(r), JSON.stringify({ ...claim, _epochs: epochs }));
  if (current.length === 1) {
    attachClaim(db, current[0]);
    if (current[0].claimed)
      return { handoff: current[0].claimed };
  }
  if (runs.some((v) => v.ran.startedAt !== null))
    loss(db);
  bump(db);
  return { handoff: claim };
}
function saveFacts(db, r, start, evidence) {
  let retiredClaim;
  let restaged = false;
  const detachedClaim = r.claimed;
  if (r.claimed && !claimFits(db, r, r.claimed, claimEpochs(db, r), start)) {
    const claim = { ...r.claimed, association: "session-only" };
    const room = Number(db.prepare("SELECT count(*) AS n FROM runs_claims").get().n) < RUN_LIMITS.claims && retainedCount(db) < RUN_LIMITS.total;
    restaged = room && Boolean(db.prepare("INSERT INTO runs_claims VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING").run(r.source, r.childSessionId, 0, claim.oid, hash2([claim.outcome, claim.summary]), JSON.stringify({ ...claim, _epochs: claimEpochs(db, r) })).changes);
    if (!restaged) {
      retiredClaim = [claim.oid, hash2([claim.outcome, claim.summary])];
      loss(db);
    }
    r.claimed = null;
  }
  if (!save(db, r, retiredClaim, start ? [start.id, start.sequence] : undefined, evidence)) {
    if (restaged)
      db.prepare("DELETE FROM runs_claims WHERE source=? AND child=? AND execution=0 AND oid=?").run(r.source, r.childSessionId, detachedClaim.oid);
    return false;
  }
  attachClaim(db, r);
  if (restaged && r.childSessionId)
    reassociateClaims(db, r.source, r.childSessionId);
  return true;
}
// shared/run-recovery.ts
import { randomUUID as randomUUID3 } from "node:crypto";

// shared/run-read.ts
function identity(db, binding, r) {
  requireProgress(identifier(r.storeId) && identifier(r.source) && identifier(r.root));
  requireProgress(obj(r.binding) && Object.keys(r.binding).length === 2 && r.binding.sourceId === binding.sourceId && r.binding.verified === binding.verified && binding.sourceId === r.source && binding.verified, "conflict");
  const m = db.prepare("SELECT store_id,enabled FROM meta WHERE singleton=1").get();
  requireProgress(m.store_id === r.storeId, "conflict");
  requireProgress(db.prepare("SELECT verified FROM sources WHERE id=?").get(r.source)?.verified === 1, "binding");
  requireProgress(db.prepare("SELECT 1 FROM sessions WHERE source=? AND id=?").get(r.source, r.root), "not-found");
  return m;
}
function scopedParents(db, source, root) {
  const ids = new Set([root]);
  let frontier = [root], complete = true;
  for (let depth = 0;frontier.length && depth < RUN_LIMITS.depth; depth++) {
    const next = [];
    for (const parent of frontier) {
      const children = db.prepare("SELECT DISTINCT child FROM runs_rows WHERE source=? AND parent=? AND child IS NOT NULL LIMIT ?").all(source, parent, RUN_LIMITS.traversal + 1);
      for (const r of children) {
        const id = String(r.child);
        if (ids.has(id))
          continue;
        if (ids.size >= RUN_LIMITS.traversal) {
          complete = false;
          break;
        }
        ids.add(id);
        next.push(id);
      }
    }
    frontier = next;
    if (depth === RUN_LIMITS.depth - 1 && next.length)
      complete = false;
  }
  return { ids: [...ids], complete };
}
function budgetReadRow(run) {
  const fits = () => Buffer.byteLength(JSON.stringify(run)) <= RUN_LIMITS.dtoBytes;
  if (!fits()) {
    run.agent = null;
    run.description = null;
  }
  while (run.accepted?.items.length && !fits()) {
    run.accepted.items.pop();
    run.accepted.omittedItems++;
  }
  if (!fits())
    run.accepted = null;
  const { latestForChild, superseded, ...stored } = run;
  row(JSON.stringify(stored));
  requireProgress(typeof latestForChild === "boolean" && typeof superseded === "boolean" && fits(), "corrupt");
}
var STATE = "json_extract(payload,'$.ran.state')";
var SUPERSEDED = `(r.message IS NOT NULL AND json_extract(r.payload,'$.ran.state')='running' AND (
  EXISTS(SELECT 1 FROM runs_rows d WHERE d.source=r.source AND d.child=r.child AND d.message IS NOT NULL AND d.id!=r.id
    AND coalesce(json_extract(d.payload,'$._startEvent[1]'),CASE WHEN json_extract(d.payload,'$.ran.state')='running' THEN json_extract(d.payload,'$.ran.sequence') END)
      >coalesce(json_extract(r.payload,'$._startEvent[1]'),json_extract(r.payload,'$.ran.sequence')))
  OR EXISTS(SELECT 1 FROM runs_rows h WHERE h.source=r.source AND h.child=r.child AND h.message IS NULL AND h.terminal=1
    AND json_extract(h.payload,'$.ran.endedAt')>json_extract(r.payload,'$.ran.startedAt')
    AND NOT EXISTS(SELECT 1 FROM runs_candidates c WHERE c.source=h.source AND c.child=h.child
      AND json_extract(c.payload,'$.start.at')>json_extract(h.payload,'$.ran.endedAt')
      AND coalesce(json_extract(c.payload,'$.end.sequence'),-1)<json_extract(c.payload,'$.start.sequence')))))`;
function captureState(enabled, f, now) {
  const capture = { enabled, state: f ? "last-known" : "unavailable", loss: f?.loss === 1 };
  if (f?.version === 2) {
    const sequence = Number(f.loss_sequence), lastLossAt = f.last_loss_at, dismissedThrough = Number(f.dismissed_loss_sequence);
    capture.lossNotice = { sequence, lastLossAt, dismissedThrough, attention: capture.loss && lastLossAt !== null && Math.max(0, now - lastLossAt) < 86400000 && sequence > dismissedThrough };
  }
  return capture;
}
function readRuns(db, binding, r, now = Date.now()) {
  const m = identity(db, binding, r);
  requireProgress(r.view === undefined || r.view === "useful" || r.view === "history");
  requireProgress(r.plan === undefined === (r.cleanupRev === undefined));
  if (r.plan !== undefined) {
    requireProgress(identifier(r.plan) && integer3(r.cleanupRev));
    const plan = db.prepare(`SELECT json_extract(snapshot,'$.sessionId') AS owner,
      EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=?) AS linked FROM plans WHERE source=? AND id=?`).get(r.root, r.source, r.plan);
    requireProgress(plan, "not-found");
    const incoming = runsInstalled(db) && db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.planContext.plan')=? LIMIT 1").get(r.source, r.root, r.plan);
    const contributed = db.prepare("SELECT 1 FROM contributions WHERE source=? AND plan=? AND json_extract(payload,'$.attributedSessionId')=? LIMIT 1").get(r.source, r.plan, r.root);
    requireProgress(plan.owner === r.root || plan.linked === 1 || incoming || contributed, "not-found");
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress((state?.generation ?? 0) === r.cleanupRev && state?.state !== "deleted", "conflict");
  }
  const format = runFormat(db), installed = format !== null, f = installed ? db.prepare("SELECT * FROM runs_format").get() : undefined;
  const job = installed ? db.prepare("SELECT state,CASE WHEN length(CAST(token AS BLOB))<=80 THEN token END AS token,CASE WHEN length(CAST(reason AS BLOB))<=80 THEN reason END AS reason,length(CAST(token AS BLOB)) AS token_bytes,length(CAST(reason AS BLOB)) AS reason_bytes FROM runs_jobs WHERE source=? AND root=?").get(r.source, r.root) : undefined;
  if (job)
    requireProgress(["pending", "running", "complete", "partial", "failed"].includes(String(job.state)) && (job.token_bytes === null || Number(job.token_bytes) <= 80) && (job.reason_bytes === null || Number(job.reason_bytes) <= 80) && [null, "budget", "capture-disabled", "capture-unavailable"].includes(job.reason) && (job.token === null || identifier(job.token)), "corrupt");
  const out = { protocolVersion: 2, schemaVersion: 2, storeId: r.storeId, sourceBinding: { ...binding }, source: r.source, root: r.root, plan: r.plan ?? null, cleanupRev: r.cleanupRev ?? null, view: r.view ?? "useful", subagentRuns: installed ? 1 : null, runFormat: format, availability: installed ? "ready" : "unavailable", readAt: now, revision: Number(f?.revision ?? 0), capture: captureState(m.enabled === 1, f, now), recovery: { state: job?.state ?? (installed ? "not-requested" : "unavailable"), reason: job?.reason ?? null, token: job?.token ?? null }, counts: { children: 0, runs: 0, historicalSessions: 0, running: 0, succeeded: 0, failed: 0, interrupted: 0, unknown: 0 }, coverage: { scope: "retained", complete: false, reasons: installed ? [] : ["legacy-unavailable"] }, data: [], nextCursor: null };
  if (!installed)
    return out;
  if (!job || job.state !== "complete")
    out.coverage.reasons.push(job && ["partial", "failed"].includes(String(job.state)) ? "partial-history" : "history-not-reconciled");
  if (f?.loss === 1)
    out.coverage.reasons.push("capture-loss");
  const scope = scopedParents(db, r.source, r.root);
  if (!scope.complete)
    out.coverage.reasons.push("traversal-limit");
  const placeholders = scope.ids.map(() => "?").join(",");
  const where = `source=? AND parent IN (${placeholders})`;
  const args = [r.source, ...scope.ids];
  const scoped = `scoped AS (SELECT r.*,${SUPERSEDED} AS superseded FROM runs_rows r WHERE ${where})`;
  const counts = db.prepare(`WITH ${scoped} SELECT count(DISTINCT child) AS children,sum(message IS NOT NULL) AS runs,sum(message IS NULL) AS history,
    sum(${STATE}='running' AND NOT superseded) AS running,sum(json_extract(payload,'$.ran.state')='succeeded') AS succeeded,
    sum(json_extract(payload,'$.ran.state')='failed') AS failed,sum(json_extract(payload,'$.ran.state')='interrupted') AS interrupted,sum(json_extract(payload,'$.ran.state')='unknown') AS unknown FROM scoped`).get(...args);
  for (const key of ["children", "runs", "running", "succeeded", "failed", "interrupted", "unknown"])
    out.counts[key] = Number(counts[key] ?? 0);
  out.counts.historicalSessions = Number(counts.history ?? 0);
  const live = `(${STATE}='running' AND NOT superseded)`;
  const useful = `coalesce((${live} OR (? IS NOT NULL AND (json_extract(payload,'$.planContext.plan')=? OR json_extract(payload,'$.accepted.plan')=? OR EXISTS(SELECT 1 FROM plans p,json_each(p.snapshot,'$.links') l WHERE p.source=runs_rows.source AND p.id=? AND json_extract(l.value,'$.sessionId')=runs_rows.child)))),0)`;
  const selection = `${out.view === "history" ? "NOT " : ""}${useful}`;
  const identityKey = hash2([r.storeId, binding, r.source, r.root, r.plan ?? null, r.cleanupRev ?? null, out.view]);
  let offset = 0;
  if (r.cursor) {
    requireProgress(Buffer.byteLength(r.cursor) <= RUN_LIMITS.cursorBytes && /^[A-Za-z0-9_-]+$/.test(r.cursor));
    let c;
    try {
      c = JSON.parse(Buffer.from(r.cursor, "base64url").toString("utf8"));
    } catch {
      requireProgress(false);
    }
    requireProgress(obj(c) && Object.keys(c).length === 3 && c.key === identityKey && c.revision === out.revision && integer3(c.offset) && c.offset <= RUN_LIMITS.total, "conflict");
    offset = c.offset;
  }
  const rows = db.prepare(`WITH ${scoped},ranked AS (SELECT *,row_number() OVER child_evidence AS child_rank,first_value(superseded) OVER child_evidence AS replaced FROM scoped
    WINDOW child_evidence AS (PARTITION BY child ORDER BY
      (message IS NOT NULL) DESC,
      CASE WHEN message IS NOT NULL THEN coalesce(json_extract(payload,'$.ran.startedAt'),at) ELSE coalesce(json_extract(payload,'$.ran.endedAt'),json_extract(payload,'$.ran.updatedAt')) END DESC,
      CASE WHEN message IS NOT NULL THEN at ELSE 0 END DESC,
      CASE WHEN message IS NOT NULL THEN coalesce(json_extract(payload,'$.ran.sequence'),-1) ELSE -1 END DESC,
      (json_extract(payload,'$.ran.state')='running') DESC,at DESC,id))
    SELECT CASE WHEN length(CAST(payload AS BLOB))<=4096 THEN payload END AS payload,superseded,
      child IS NOT NULL AND CASE WHEN replaced THEN message IS NULL ELSE child_rank=1 END AS latest
    FROM ranked AS runs_rows WHERE ${selection} ORDER BY ${live} DESC,at DESC,id LIMIT ? OFFSET ?`).all(...args, r.plan ?? null, r.plan ?? null, r.plan ?? null, r.plan ?? null, RUN_LIMITS.page + 1, offset);
  out.data = rows.slice(0, RUN_LIMITS.page).map((v) => ({ ...row(v.payload), latestForChild: v.latest === 1, superseded: v.superseded === 1 }));
  if (r.plan) {
    const snapshot = db.prepare(`SELECT CASE WHEN json_type(snapshot,'$.items')='array' AND json_array_length(snapshot,'$.items')<=1000
      AND json_type(snapshot,'$.links')='array' AND json_array_length(snapshot,'$.links')<=64 THEN
      json_object('revision',json_extract(snapshot,'$.revision'),'links',json_extract(snapshot,'$.links'),
        'items',json((SELECT json_group_array(json_object('id',json_extract(i.value,'$.id'),'kind',json_extract(i.value,'$.kind'),
          'status',json_extract(i.value,'$.status'),'assigneeSessionId',json_extract(i.value,'$.assigneeSessionId')))
          FROM json_each(snapshot,'$.items') i))) END AS snapshot FROM plans WHERE source=? AND id=?`).get(r.source, r.plan);
    requireProgress(typeof snapshot?.snapshot === "string", "corrupt");
    const p = JSON.parse(snapshot.snapshot);
    requireProgress(Array.isArray(p.items) && p.items.length <= 1000 && Array.isArray(p.links) && p.links.length <= 64, "corrupt");
    for (const run of out.data) {
      const linked = p.links.find((l) => l.sessionId === run.childSessionId);
      if (!linked)
        continue;
      requireProgress(Array.isArray(linked.itemIds) && linked.itemIds.length <= 1000, "corrupt");
      const facts = p.items.filter((i) => i.kind === "task" && i.assigneeSessionId === run.childSessionId && linked.itemIds.includes(i.id)).map((i) => ({ id: i.id, status: i.status }));
      run.accepted = { plan: r.plan, revision: p.revision, items: facts.slice(0, 50), omittedItems: Math.max(0, facts.length - 50) };
    }
  }
  for (const run of out.data)
    budgetReadRow(run);
  if (rows.length > RUN_LIMITS.page)
    out.nextCursor = Buffer.from(JSON.stringify({ key: identityKey, revision: out.revision, offset: offset + RUN_LIMITS.page })).toString("base64url");
  out.coverage.complete = out.coverage.reasons.length === 0;
  requireProgress(Buffer.byteLength(JSON.stringify(out)) <= RUN_LIMITS.responseBytes, "corrupt");
  return out;
}
function dismissLoss(db, binding, r, now = Date.now()) {
  requireProgress(obj(r) && Object.keys(r).length === 5 && Object.keys(r).every((k) => ["storeId", "binding", "source", "root", "observedLossSequence"].includes(k)) && integer3(r.observedLossSequence) && r.observedLossSequence > 0);
  const m = identity(db, binding, r);
  requireProgress(runFormat(db) === 2, "schema");
  const f = db.prepare("SELECT * FROM runs_format WHERE singleton=1").get();
  const coalesced = r.observedLossSequence <= Number(f.dismissed_loss_sequence);
  if (!coalesced) {
    requireProgress(r.observedLossSequence === f.loss_sequence, "conflict");
    requireProgress(integer3(f.revision) && f.revision < Number.MAX_SAFE_INTEGER, "schema");
    db.prepare("UPDATE runs_format SET dismissed_loss_sequence=?,revision=revision+1 WHERE singleton=1").run(r.observedLossSequence);
    f.dismissed_loss_sequence = r.observedLossSequence;
    f.revision++;
  }
  const reply = { protocolVersion: 2, schemaVersion: 2, runFormat: 2, storeId: r.storeId, sourceBinding: { ...binding }, source: r.source, root: r.root, revision: Number(f.revision), readAt: now, capture: captureState(m.enabled === 1, f, now), acknowledgedLossSequence: r.observedLossSequence, coalesced };
  requireProgress(Buffer.byteLength(JSON.stringify(reply)) <= RUN_LIMITS.responseBytes, "corrupt");
  return reply;
}

// shared/run-recovery.ts
function requestReconciliation(db, binding, r) {
  requireProgress(obj(r) && Object.keys(r).every((k) => ["storeId", "binding", "source", "root", "token"].includes(k)));
  identity(db, binding, r);
  const c = runControl(db);
  requireProgress(c.enabled, "disabled");
  const old = db.prepare("SELECT state,token FROM runs_jobs WHERE source=? AND root=?").get(r.source, r.root);
  if (old && !r.token)
    return { state: String(old.state), coalesced: true };
  if (r.token) {
    requireProgress(identifier(r.token) && old?.token === r.token && ["partial", "failed"].includes(String(old?.state)), "conflict");
  }
  requireProgress(Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get().n) < RUN_LIMITS.jobs, "busy");
  if (!old)
    requireProgress(capacity(db), "busy");
  db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(r.source, r.root, randomUUID3(), c.generation);
  bump(db);
  return { state: "pending", coalesced: false };
}
function pendingRecovery(db, source) {
  if (!runControl(db).enabled)
    return null;
  return db.prepare("SELECT root FROM runs_jobs WHERE source=? AND state='pending' ORDER BY rowid LIMIT 1").get(source)?.root ?? null;
}
function recoveryWork(db, j) {
  const r = db.prepare("SELECT CASE WHEN length(CAST(payload AS BLOB))<=4194304 THEN payload END AS payload FROM runs_recovery_work WHERE source=? AND root=?").get(j.source, j.root);
  if (!r)
    return { queue: [{ id: j.root, depth: 0 }], seen: [j.root] };
  requireProgress(typeof r.payload === "string", "corrupt");
  const w = JSON.parse(r.payload);
  requireProgress((w.incomplete === undefined || typeof w.incomplete === "boolean") && Array.isArray(w.queue) && w.queue.length <= RUN_LIMITS.total && Array.isArray(w.seen) && w.seen.length <= RUN_LIMITS.total && w.seen.every(identifier) && w.queue.every((n) => identifier(n.id) && integer3(n.depth) && n.depth <= 32 && (n.cursor === undefined || typeof n.cursor === "string" && Buffer.byteLength(n.cursor) <= 4096)), "corrupt");
  return w;
}
function saveRecoveryWork(db, j, w) {
  if (!recoveryAlive(db, j))
    return;
  const payload = JSON.stringify(w);
  requireProgress(Buffer.byteLength(payload) <= 4194304 && w.seen.length <= RUN_LIMITS.total && w.queue.length <= RUN_LIMITS.total, "busy");
  if (!db.prepare("SELECT 1 FROM runs_recovery_work WHERE source=? AND root=?").get(j.source, j.root))
    requireProgress(capacity(db), "busy");
  db.prepare("INSERT INTO runs_recovery_work VALUES(?,?,?) ON CONFLICT(source,root) DO UPDATE SET payload=excluded.payload").run(j.source, j.root, payload);
}
function refreshGapOutcome(db, r, e) {
  const previous = db.prepare("SELECT json_extract(payload,'$._refresh[0]') AS sequence FROM runs_rows WHERE id=?").get(r.id);
  if (integer3(previous?.sequence) && previous.sequence >= e.sequence)
    return;
  const marker = JSON.stringify([e.sequence, 1]);
  if (Number(db.prepare("SELECT length(CAST(json_set(payload,'$._refresh',json(?)) AS BLOB)) AS bytes FROM runs_rows WHERE id=?").get(marker, r.id).bytes) > RUN_LIMITS.dtoBytes)
    return;
  const old = db.prepare("SELECT state FROM runs_jobs WHERE source=? AND root=?").get(r.source, r.parentSessionId);
  if (!old || !["pending", "running"].includes(String(old.state))) {
    if (Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get().n) >= RUN_LIMITS.jobs)
      return;
    if (!old && !capacity(db))
      return;
    db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(r.source, r.parentSessionId, randomUUID3(), runControl(db).generation);
  }
  if (old?.state !== "running")
    db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(r.source, r.parentSessionId);
  db.prepare("UPDATE runs_rows SET payload=json_set(payload,'$._refresh',json(?)) WHERE id=?").run(marker, r.id);
  bump(db);
}
var LEASE_TAKEOVER_MS = 1e4;
var LEASE_RENEW_MS = 4000;
var recoveryLease = (db, source, directory) => db.prepare("SELECT producer,at FROM runs_recovery_lease WHERE source=? AND location=?").get(source, hash2(directory));
function recoveryMaintenanceDue(db, source, directory, producer, now) {
  if (!runControl(db).enabled)
    return false;
  const lease = recoveryLease(db, source, directory);
  if (!lease)
    return true;
  const age = now - Number(lease.at);
  return lease.producer === producer ? age < 0 || age >= LEASE_RENEW_MS : age >= LEASE_TAKEOVER_MS;
}
function recoveryMaintenance(db, source, directory, producer, now) {
  if (!recoveryMaintenanceDue(db, source, directory, producer, now))
    return;
  const location = hash2(directory), lease = recoveryLease(db, source, directory);
  if (!lease && !capacity(db))
    return;
  if (!lease || lease.producer !== producer) {
    db.prepare("UPDATE runs_jobs SET state='partial',claim=NULL,reason='capture-unavailable',token=? WHERE source=? AND state='running' AND root IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?)").run(randomUUID3(), source, source, directory);
    const roots = db.prepare("SELECT DISTINCT parent FROM runs_rows WHERE source=? AND terminal=0 AND child IS NOT NULL AND parent IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?) LIMIT 64").all(source, source, directory);
    for (const r of roots) {
      const old = db.prepare("SELECT state FROM runs_jobs WHERE source=? AND root=?").get(source, r.parent);
      if (old && ["pending", "running"].includes(String(old.state)))
        continue;
      if (Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get().n) >= RUN_LIMITS.jobs)
        break;
      if (!old && !capacity(db))
        break;
      if (old)
        db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(source, r.parent);
      db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(source, r.parent, randomUUID3(), runControl(db).generation);
    }
  }
  db.prepare("INSERT INTO runs_recovery_lease VALUES(?,?,?,?) ON CONFLICT(source,location) DO UPDATE SET producer=excluded.producer,at=excluded.at").run(source, location, producer, now);
}
function pendingRecoveryAt(db, source, directory, after, held) {
  if (!runControl(db).enabled)
    return null;
  const row = db.prepare(`SELECT root,request_id,rowid FROM runs_jobs WHERE source=? AND state='pending'
    AND root IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?)
    AND root NOT IN(SELECT value FROM json_each(?))
    ORDER BY (rowid<=?),rowid LIMIT 1`).get(source, source, directory, JSON.stringify(held), after);
  return row ? { root: String(row.root), requestId: String(row.request_id), position: Number(row.rowid) } : null;
}
function claimRecovery(db, source, root, requestId) {
  const c = runControl(db);
  if (!c.enabled)
    return null;
  const r = db.prepare("SELECT request_id,generation FROM runs_jobs WHERE source=? AND root=? AND state='pending'").get(source, root);
  if (!r || r.generation !== c.generation || requestId !== undefined && requestId !== r.request_id)
    return null;
  const claim = randomUUID3();
  db.prepare("UPDATE runs_jobs SET state='running',claim=? WHERE source=? AND root=?").run(claim, source, root);
  db.prepare("UPDATE runs_rows SET payload=json_set(payload,'$._refresh[1]',0) WHERE source=? AND parent=? AND json_extract(payload,'$._refresh[1]')=1").run(source, root);
  bump(db);
  return { source, root, generation: c.generation, claim, requestId: String(r.request_id) };
}
function recoveryAlive(db, j) {
  const c = runControl(db);
  return c.enabled && c.generation === j.generation && !!db.prepare("SELECT 1 FROM runs_jobs WHERE source=? AND root=? AND request_id=? AND claim=? AND state='running'").get(j.source, j.root, j.requestId, j.claim);
}
function publishHistory(db, j, sessions, authorized) {
  if (!recoveryAlive(db, j) || !authorized())
    return false;
  for (const s of sessions)
    publishSession(db, j, s);
  return true;
}
function publishSession(db, j, s) {
  requireProgress(identifier(s.id) && identifier(s.parent) && integer3(s.createdAt) && integer3(s.updatedAt) && (s.idleAt === null || integer3(s.idleAt)));
  const recorded = db.prepare("SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL ORDER BY at DESC LIMIT 2").all(j.source, s.id).map((v) => row(v.payload));
  if (recorded.length) {
    if (s.idleAt === null || s.outcome === null || recorded.some((r) => r.ran.endedAt === s.idleAt && r.ran.state === s.outcome))
      return;
  }
  const id = hash2(["history", j.source, s.id]), existing = db.prepare("SELECT at,payload FROM runs_rows WHERE id=?").get(id);
  if (existing) {
    const previous = row(existing.payload);
    if (previous.parentSessionId !== s.parent || existing.at !== s.createdAt || s.updatedAt <= previous.ran.updatedAt || s.idleAt === null || s.idleAt < s.createdAt || s.idleAt > s.updatedAt || s.idleAt < (previous.ran.endedAt ?? 0) || !["succeeded", "failed", "interrupted"].includes(String(s.outcome)))
      return;
    previous.ran = { ...previous.ran, state: s.outcome, endedAt: s.idleAt, updatedAt: s.updatedAt };
    save(db, previous);
    return;
  }
  if (!capacity(db, { source: j.source, parent: s.parent }))
    return;
  const ended = s.idleAt !== null && s.idleAt >= s.createdAt ? s.idleAt : null;
  const r = { id, kind: "historical-session", source: j.source, parentSessionId: s.parent, childSessionId: s.id, tool: null, agent: metadataString(s.agent, 80), description: metadataString(s.title, 200), dispatch: null, planContext: null, ran: { state: ended !== null && ["succeeded", "failed", "interrupted"].includes(String(s.outcome)) ? s.outcome : "unknown", dispatchState: "historical", startedAt: null, endedAt: ended, updatedAt: s.updatedAt, provenance: "native-session", eventId: null, sequence: null, errorType: null, interruptionReason: null }, claimed: null, accepted: null };
  const payload = JSON.stringify(r);
  if (Buffer.byteLength(payload) > RUN_LIMITS.dtoBytes) {
    loss(db);
    return;
  }
  db.prepare("INSERT INTO runs_rows VALUES(?,?,?,?,NULL,NULL,?,?,?,?)").run(id, j.source, s.parent, s.id, j.generation, Number(["succeeded", "failed", "interrupted"].includes(r.ran.state)), s.createdAt, payload);
  bump(db);
}
function finishRecovery(db, j, state) {
  if (!recoveryAlive(db, j))
    return;
  if (db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND parent=? AND json_extract(payload,'$._refresh[1]')=1 LIMIT 1").get(j.source, j.root)) {
    db.prepare("UPDATE runs_jobs SET request_id=?,state='pending',claim=NULL,token=NULL,reason=NULL WHERE source=? AND root=?").run(randomUUID3(), j.source, j.root);
    db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(j.source, j.root);
    bump(db);
    return;
  }
  db.prepare("UPDATE runs_jobs SET state=?,claim=NULL,token=?,reason=? WHERE source=? AND root=?").run(state, state === "complete" ? null : randomUUID3(), state === "partial" ? "budget" : state === "failed" ? "capture-unavailable" : null, j.source, j.root);
  bump(db);
  if (state === "complete")
    db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(j.source, j.root);
}

// shared/run-observation.ts
function dropCandidateStart(c, id) {
  if (c.start?.id === id) {
    c.start = null;
    c.ambiguous = false;
  }
  if (c.startEvidence)
    delete c.startEvidence[id];
}
function validKey(k) {
  requireProgress([k.source, k.parent, k.message, k.call].every(identifier));
}
function captureIdentity(db, actor) {
  if (db.prepare("SELECT 1 FROM sessions WHERE source=? AND id=?").get(actor.sourceId, actor.sessionId))
    return;
  const participant = db.prepare(`SELECT 1 FROM plans WHERE source=? AND (json_extract(snapshot,'$.sessionId')=?
    OR EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=?))
    UNION ALL SELECT 1 FROM contributions WHERE source=? AND json_extract(payload,'$.attributedSessionId')=? LIMIT 1`).get(actor.sourceId, actor.sessionId, actor.sessionId, actor.sourceId, actor.sessionId);
  if (!participant)
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(actor.sourceId, actor.sessionId, JSON.stringify(actor));
}
function associatedPlan(db, actor, at) {
  const visible = cleanupInstalled(db) ? " AND NOT EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=plans.source AND c.plan=plans.id AND c.state IN('archived','deleted'))" : "";
  const eligible = db.prepare(`SELECT id,revision FROM plans WHERE source=? AND json_extract(snapshot,'$.lifecycle')='active'${visible} AND
    (json_extract(snapshot,'$.sessionId')=? OR EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=? AND json_array_length(json_extract(l.value,'$.itemIds'))>0)) LIMIT 3`).all(actor.sourceId, actor.sessionId, actor.sessionId);
  if (eligible.length >= 3)
    return null;
  const incoming = db.prepare(`SELECT json_extract(payload,'$.planContext.plan') AS plan FROM runs_rows r WHERE source=? AND child=? AND terminal=0 AND json_extract(payload,'$.ran.state')='running' AND json_extract(payload,'$.planContext.plan') IS NOT NULL
    AND (SELECT loss FROM runs_format)=0 AND NOT EXISTS(SELECT 1 FROM runs_candidates c WHERE c.source=r.source AND c.child=r.child AND json_extract(c.payload,'$.start.at')!=json_extract(r.payload,'$.ran.startedAt')) LIMIT 2`).all(actor.sourceId, actor.sessionId);
  if (incoming.length === 1) {
    const plan = db.prepare("SELECT id,revision FROM plans WHERE source=? AND id=? AND json_extract(snapshot,'$.lifecycle')='active'").get(actor.sourceId, String(incoming[0].plan));
    if (plan && (!cleanupInstalled(db) || !["archived", "deleted"].includes(String(cleanupState(db, actor.sourceId, String(plan.id))?.state))))
      eligible.push(plan);
  }
  const unique = new Map(eligible.map((r) => [String(r.id), r]));
  const only = [...unique.values()][0];
  return unique.size === 1 ? { plan: String(only.id), revision: Number(only.revision), observedAt: at } : null;
}
function beforeRun(db, k, actor, tool, input, at, epoch = observationEpoch(db)) {
  validKey(k);
  requireProgress(integer3(at) && integer3(epoch));
  const control = runControl(db);
  if (!control.enabled)
    return;
  requireProgress(actor.verifiedSource && actor.sourceId === k.source && actor.sessionId === k.parent && actor.ancestry !== null, "binding");
  requireProgress(db.prepare("SELECT verified FROM sources WHERE id=?").get(k.source)?.verified === 1, "binding");
  const id = keyId(k);
  if (db.prepare("SELECT 1 FROM runs_rows WHERE id=?").get(id))
    return;
  if (!capacity(db, k))
    return;
  const i = obj(input) ? input : {};
  const label = tool === "subagent" ? dispatchLabel(i.description) : null;
  let intent = tool === "subagent" ? activeIntent(db, k.source, k.parent) ?? (label === null ? null : activeIntent(db, k.source, k.parent, label)) : null;
  if (intent?.request.label !== undefined) {
    const cleanup = cleanupInstalled(db) ? cleanupState(db, k.source, intent.request.plan) : undefined;
    const replay = db.prepare(`SELECT 1 FROM receipts WHERE source=? AND json_type(receipt,'$.labelledDelegation.dispatchId')='text'
      AND json_extract(receipt,'$.labelledDelegation.dispatchId')=? LIMIT 1`).get(k.source, id);
    if (intent.request.label !== label || labelledFenceReason(intent, control.generation, Number(cleanup?.generation ?? 0)) || replay)
      intent = null;
  }
  const r = { id, kind: "dispatch", source: k.source, parentSessionId: k.parent, childSessionId: null, tool, agent: metadataString(i.agent, 80), description: metadataString(i.description ?? i.title, 200), dispatch: { messageId: k.message, callId: k.call, at }, planContext: intent && !intent.dispatch ? { plan: intent.request.plan, revision: intent.request.rev, observedAt: at } : associatedPlan(db, actor, at), ran: { state: "unknown", dispatchState: "pending", startedAt: null, endedAt: null, updatedAt: at, provenance: "dispatch", eventId: null, sequence: null, errorType: null, interruptionReason: null }, claimed: null, accepted: null };
  const payload = JSON.stringify({ ...r, _epoch: epoch });
  if (Buffer.byteLength(payload) > RUN_LIMITS.dtoBytes) {
    runCaptureUnavailable(db);
    return;
  }
  db.prepare("INSERT INTO runs_rows VALUES(?,?,?,?,?,?,?,?,?,?)").run(id, k.source, k.parent, null, k.message, k.call, control.generation, 0, at, payload);
  if (intent && !intent.dispatch) {
    if (intent.request.label === undefined)
      db.prepare("UPDATE runs_intents SET dispatch=? WHERE source=? AND parent=? AND dispatch IS NULL").run(id, k.source, k.parent);
    else
      db.prepare("UPDATE delegation_labels SET dispatch=? WHERE source=? AND parent=? AND label=? AND dispatch IS NULL").run(id, k.source, k.parent, intent.request.label);
    intentDisposition(db, intent, "reserved", undefined, id);
  }
  captureIdentity(db, actor);
  bump(db);
}
function saveCandidate(db, source, child, c, generation = runControl(db).generation) {
  const payload = JSON.stringify(c);
  if (Buffer.byteLength(payload) > RUN_LIMITS.dtoBytes) {
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(source, child);
    runCaptureUnavailable(db);
    return false;
  }
  db.prepare("INSERT INTO runs_candidates VALUES(?,?,?,?) ON CONFLICT(source,child) DO UPDATE SET generation=excluded.generation,payload=excluded.payload").run(source, child, generation, payload);
  return true;
}
var verifiedRootIdentity = `json_extract(s.actor,'$.verifiedSource')=1
  AND json_extract(s.actor,'$.sourceId')=s.source AND json_extract(s.actor,'$.sessionId')=s.id
  AND json_type(s.actor,'$.parentId')='null' AND json_type(s.actor,'$.ancestry')='array'
  AND json_array_length(s.actor,'$.ancestry')=0`;
function adopt(db, r, c) {
  if (!r.dispatch || !r.childSessionId || !c.start || c.ambiguous || c.start.at < r.dispatch.at)
    return false;
  if (r.ran.startedAt !== null && r.ran.startedAt !== c.start.at)
    return false;
  if (r.ran.startedAt === null) {
    const generation = runControl(db).generation;
    const stored = db.prepare("SELECT generation,json_extract(payload,'$._epoch') AS epoch FROM runs_rows WHERE id=?").get(r.id);
    if (stored?.generation !== generation || !integer3(stored.epoch) || !factContinuity([stored.epoch], eventEpochs(c, "start")))
      return false;
    const staged = candidate(db, r.source, r.childSessionId);
    if (staged && candidateStarts(staged).some((s) => s.event.sequence < c.start.sequence && s.event.at >= r.dispatch.at && !db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$._startEvent[0]')=? LIMIT 1").get(r.source, r.childSessionId, s.event.id)))
      return false;
    if (db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND parent=? AND id!=? AND generation=? AND json_extract(payload,'$._epoch')=? AND child IS NULL AND json_extract(payload,'$.tool')='subagent' AND json_extract(payload,'$.ran.dispatchState')='pending' AND at<=? LIMIT 1").get(r.source, r.parentSessionId, r.id, generation, stored.epoch, c.start.at))
      return false;
    if (db.prepare(`SELECT 1 FROM (SELECT terminal,at,generation,json_extract(payload,'$._epoch') AS epoch,json_extract(payload,'$.ran.startedAt') AS started,
      coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
      FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND id!=?)
       WHERE (terminal=0 AND generation=? AND epoch=? AND started IS NULL AND at<=?) OR sequence=? OR (sequence>? AND started<?) OR (sequence<? AND started>?) LIMIT 1`).get(r.source, r.childSessionId, r.id, generation, stored.epoch, c.start.at, c.start.sequence, c.start.sequence, c.start.at, c.start.sequence, c.start.at))
      return false;
  }
  const e = c.end && c.end.sequence > c.start.sequence && c.end.at >= c.start.at ? c.end : c.start;
  if (e !== c.start && !factContinuity(eventEpochs(c, "start"), eventEpochs(c, "end"), c.start.sequence, e.sequence)) {
    loss(db);
    return false;
  }
  if (r.ran.endedAt !== null) {
    if (e === c.start || e.sequence >= Number(r.ran.sequence))
      return false;
  } else if (r.ran.sequence !== null && e.sequence <= r.ran.sequence) {
    attachClaim(db, r);
    return false;
  }
  return recomputeInterval(db, r, c.start, e === c.start ? null : e, { start: eventEpochs(c, "start"), end: eventEpochs(c, "end") }).saved ? "saved" : "dropped";
}
function recomputeInterval(db, r, start, end, evidence) {
  const next = nextStart(db, start);
  const wrongOwner = end && (end.sequence <= start.sequence || next && end.sequence >= next.sequence);
  const badClock = next && next.at < start.at || end && (end.at < start.at || !wrongOwner && next && end.at > next.at);
  if (badClock)
    loss(db);
  const displaced = end && (wrongOwner || badClock) ? end : null;
  if (displaced)
    end = null;
  const e = end ?? start;
  const state = !end && r.ran.startedAt !== null && r.ran.state === "unknown" ? "unknown" : e.state;
  r.ran = { ...r.ran, state, startedAt: start.at, endedAt: end?.at ?? null, updatedAt: e.at, provenance: "native-event", eventId: e.id, sequence: e.sequence, errorType: e.errorType, interruptionReason: e.interruptionReason };
  return { saved: saveFacts(db, r, start, evidence), displaced };
}
function provenEnd(r) {
  return r.childSessionId && r.ran.endedAt !== null && r.ran.eventId && r.ran.sequence !== null && ["succeeded", "failed", "interrupted"].includes(r.ran.state) ? { source: r.source, child: r.childSessionId, id: r.ran.eventId, sequence: r.ran.sequence, at: r.ran.endedAt, state: r.ran.state, errorType: r.ran.errorType, interruptionReason: r.ran.interruptionReason } : null;
}
function routeTerminal(db, e, observed) {
  const rows = db.prepare(`SELECT payload,generation,json_extract(payload,'$._epoch') AS epoch,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
    FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence<? ORDER BY sequence DESC LIMIT 2`).all(e.source, e.child, e.sequence);
  const r = rows[0] && row(rows[0].payload), start = r && provenStart(db, r);
  if (!r || !start)
    return { handled: false };
  if (rows[1]?.sequence === start.sequence) {
    loss(db);
    return { handled: false };
  }
  const pending = candidate(db, e.source, e.child)?.start;
  if (pending && pending.sequence > start.sequence && pending.sequence < e.sequence) {
    if (pending.at > e.at)
      loss(db);
    else if (r.ran.endedAt === null)
      refreshGapOutcome(db, r, e);
    return { handled: false };
  }
  const next = nextStart(db, start);
  if (next && next.sequence <= e.sequence) {
    loss(db);
    return { handled: false };
  }
  if (e.at < start.at || next && (next.at < start.at || e.at > next.at)) {
    loss(db);
    return { handled: false };
  }
  const prior = provenEnd(r);
  if (prior?.sequence === e.sequence) {
    if (prior.id !== e.id) {
      loss(db);
      return { handled: false };
    }
    const known = runEventEpochs(db, r, "end"), merged = mergeEpochs(db, known, observed);
    if (merged.length !== known.length)
      save(db, r, undefined, undefined, { end: merged });
    return { handled: true };
  }
  if (prior && prior.sequence < e.sequence)
    return { handled: false };
  const startEpochs = runEventEpochs(db, r, "start");
  if (!factContinuity(rows[0].generation === runControl(db).generation ? startEpochs : [], observed, start.sequence, e.sequence)) {
    if (r.ran.endedAt === null && r.ran.state !== "unknown") {
      r.ran.state = "unknown";
      saveFacts(db, r, start);
    }
    refreshGapOutcome(db, r, e);
    loss(db);
    return { handled: false };
  }
  const priorEpochs = prior ? runEventEpochs(db, r, "end") : undefined;
  const applied = adopt(db, r, { start, end: e, startEpochs, endEpochs: observed });
  return applied ? { handled: true, ...applied === "saved" && prior ? { displaced: prior, displacedEpochs: priorEpochs } : {} } : { handled: false };
}
function correlate(db, source, child) {
  const c = candidate(db, source, child);
  if (!c)
    return;
  for (const evidence of candidateStarts(c)) {
    const { event: start, epochs } = evidence;
    if (evidence.ambiguous)
      continue;
    const owners = epochs.length ? db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND generation=? AND json_extract(payload,'$._epoch') IN (${epochs.map(() => "?").join(",")}) AND message IS NOT NULL AND terminal=0
      AND json_extract(payload,'$.ran.startedAt') IS NULL AND at<=? LIMIT 2`).all(source, child, runControl(db).generation, ...epochs, start.at) : [];
    if (owners.length === 1 && adopt(db, row(owners[0].payload), { start, end: null, startEpochs: epochs }))
      dropCandidateStart(c, start.id);
  }
  while (c.end) {
    const routed = routeTerminal(db, c.end, eventEpochs(c, "end"));
    if (!routed.handled)
      break;
    c.end = routed.displaced ?? null;
    c.endEpochs = routed.displacedEpochs;
    c.endEpoch = undefined;
  }
  if (!candidateStarts(c).length && !c.end)
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(source, child);
  else
    saveCandidate(db, source, child, c);
}
function afterRun(db, k, generation, child, disposition) {
  validKey(k);
  const c = runControl(db);
  if (!c.enabled || c.generation !== generation)
    return;
  const stored = db.prepare("SELECT generation,payload FROM runs_rows WHERE id=?").get(keyId(k));
  if (!stored || stored.generation !== generation)
    return;
  const r = row(stored.payload);
  if (r.ran.dispatchState !== "pending" && !(r.ran.dispatchState === "unconfirmed" && r.childSessionId === null && child)) {
    if (child && r.childSessionId !== child.sessionId)
      loss(db);
    return;
  }
  if (child) {
    const parent = db.prepare("SELECT actor FROM sessions WHERE source=? AND id=?").get(k.source, k.parent);
    requireProgress(parent && typeof parent.actor === "string", "binding");
    const actor = JSON.parse(parent.actor);
    requireProgress(r.tool === "subagent" && child.verifiedSource && child.sourceId === k.source && identifier(child.sessionId) && child.parentId === k.parent && child.ancestry?.[0] === k.parent && child.directory === actor.directory && child.projectId === actor.projectId, "binding");
    r.childSessionId = child.sessionId;
  }
  r.ran.dispatchState = disposition;
  if (!save(db, r))
    return;
  if (child)
    captureIdentity(db, child);
  for (const other of db.prepare("SELECT DISTINCT child FROM runs_rows WHERE source=? AND parent=? AND child IS NOT NULL AND terminal=0 LIMIT 1024").all(k.source, k.parent))
    correlate(db, k.source, String(other.child));
}
function observeExecution(db, e, epoch = observationEpoch(db)) {
  const control = runControl(db);
  if (!control.enabled)
    return;
  requireProgress(integer3(epoch) && identifier(e.source) && identifier(e.child) && identifier(e.id) && integer3(e.sequence) && integer3(e.at) && ["running", "succeeded", "failed", "interrupted"].includes(e.state), "invalid");
  e = { source: e.source, child: e.child, id: e.id, sequence: e.sequence, at: e.at, state: e.state, errorType: e.state === "failed" ? safeErrorType(e.errorType) : null, interruptionReason: e.state === "interrupted" && ["user", "shutdown", "superseded", "inactivity"].includes(String(e.interruptionReason)) ? e.interruptionReason : e.state === "interrupted" ? "unknown" : null };
  if (e.state === "failed" || e.state === "interrupted") {
    for (const pending of db.prepare("SELECT payload FROM runs_rows WHERE source=? AND parent=? AND child IS NULL AND at<=? AND json_extract(payload,'$.ran.dispatchState')='pending' LIMIT 1024").all(e.source, e.child, e.at)) {
      const r = row(pending.payload), i = reservedById(db, e.source, e.child, r.id);
      r.ran.dispatchState = "unconfirmed";
      save(db, r);
      if (i)
        settleIntent(db, i, undefined, "parent-execution-ended");
    }
  }
  if (db.prepare(`SELECT 1 FROM sessions s WHERE s.source=? AND s.id=? AND ${verifiedRootIdentity}`).get(e.source, e.child)) {
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(e.source, e.child);
    return;
  }
  const c = candidate(db, e.source, e.child) ?? { start: null, end: null };
  let refine;
  let routed = false;
  if (e.state !== "running") {
    const result = routeTerminal(db, e, [epoch]);
    routed = result.handled;
    if (routed) {
      if (c.end?.sequence === e.sequence)
        c.end = null;
      if (result.displaced && (!c.end || result.displaced.sequence > c.end.sequence)) {
        c.end = result.displaced;
        c.endEpochs = result.displacedEpochs;
        c.endEpoch = undefined;
      }
    }
  } else {
    const retained = db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND
      coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END)=? LIMIT 1`).get(e.source, e.child, e.sequence);
    if (retained) {
      const r = row(retained.payload), proof = provenStart(db, r);
      if (proof.id !== e.id || proof.at !== e.at) {
        loss(db);
        return;
      }
      const known = runEventEpochs(db, r, "start"), merged = mergeEpochs(db, known, [epoch]);
      if (merged.length !== known.length)
        save(db, r, undefined, undefined, { start: merged });
      correlate(db, e.source, e.child);
      return;
    }
    const previous = db.prepare(`SELECT payload,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
      FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence<? ORDER BY sequence DESC LIMIT 2`).all(e.source, e.child, e.sequence);
    if (previous[0] && previous[1]?.sequence !== previous[0].sequence)
      refine = row(previous[0].payload);
    else if (previous.length > 1)
      loss(db);
    if (!refine && db.prepare(`SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.ran.startedAt')>?
      AND coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END)>? LIMIT 1`).get(e.source, e.child, e.at, e.sequence) && !db.prepare(`SELECT 1 FROM runs_rows WHERE source=? AND terminal=0 AND at<=? AND json_extract(payload,'$.ran.startedAt') IS NULL
        AND (child=? OR (child IS NULL AND json_extract(payload,'$.tool')='subagent')) LIMIT 1`).get(e.source, e.at, e.child)) {
      correlate(db, e.source, e.child);
      return;
    }
  }
  if (!routed) {
    const archived = e.state === "running" && c.startEvidence && Object.hasOwn(c.startEvidence, e.id) ? c.startEvidence[e.id] : undefined;
    const duplicate = e.state === "running" ? c.start?.id === e.id || !!archived : c.end?.id === e.id;
    if (duplicate) {
      const stored = e.state === "running" ? archived?.event ?? c.start : c.end;
      if (stored.sequence !== e.sequence || stored.at !== e.at || stored.state !== e.state) {
        loss(db);
        return;
      }
      if (archived)
        archived.epochs = mergeEpochs(db, archived.epochs, [epoch]);
      else if (e.state === "running")
        c.startEpochs = mergeEpochs(db, eventEpochs(c, "start"), [epoch]);
      else
        c.endEpochs = mergeEpochs(db, eventEpochs(c, "end"), [epoch]);
    } else {
      const latest = Math.max(c.start?.sequence ?? -1, c.end?.sequence ?? -1);
      if (e.state !== "running" && e.sequence <= latest)
        return;
      if (e.state === "running") {
        if (c.start && e.sequence < c.start.sequence) {
          c.startEvidence ??= Object.create(null);
          c.startEvidence[e.id] = { event: e, epochs: [epoch] };
        } else {
          if (c.start) {
            c.startEvidence ??= Object.create(null);
            c.startEvidence[c.start.id] = { event: c.start, epochs: eventEpochs(c, "start"), ambiguous: c.ambiguous };
          }
          if (c.start && !eventEpochs(c, "start").includes(epoch)) {
            c.start = e;
            c.end = c.end && c.end.sequence > e.sequence ? c.end : null;
            c.ambiguous = false;
            loss(db);
          } else if (c.start && c.end) {
            if (e.sequence > c.end.sequence)
              c.end = null;
            c.start = e;
            c.ambiguous = false;
          } else if (!c.start)
            c.start = e;
          else {
            c.ambiguous = true;
            if (c.startEvidence)
              for (const s of Object.values(c.startEvidence))
                s.ambiguous = true;
            c.start = e;
            c.end = null;
          }
          c.startEpoch = epoch;
          c.startEpochs = [epoch];
        }
      } else {
        c.end = e;
        c.endEpoch = epoch;
        c.endEpochs = [epoch];
      }
    }
  }
  if (!candidateStarts(c).length && !c.end) {
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(e.source, e.child);
    return;
  }
  if (!candidate(db, e.source, e.child) && Number(db.prepare("SELECT count(*) AS n FROM runs_candidates").get().n) >= RUN_LIMITS.candidates) {
    const victim = db.prepare(`SELECT c.source,c.child,coalesce((${verifiedRootIdentity}),0) AS root,
      coalesce((c.source=? AND json_extract(c.payload,'$.end.state') IN ('succeeded','failed','interrupted')
        AND json_type(c.payload,'$.end.at')='integer' AND json_extract(c.payload,'$.end.at')<?),0) AS stale
      FROM runs_candidates c LEFT JOIN sessions s ON s.source=c.source AND s.id=c.child WHERE NOT EXISTS
      (SELECT 1 FROM runs_rows r WHERE r.source=c.source AND r.child=c.child AND r.message IS NOT NULL AND r.terminal=0)
      ORDER BY root DESC,stale DESC,c.rowid LIMIT 1`).get(e.source, e.at - RUN_LIMITS.candidateAdoptionMs);
    if (!victim) {
      runCaptureUnavailable(db);
      return observationEpoch(db);
    }
    if (!victim.root && !victim.stale) {
      runCaptureUnavailable(db);
      epoch = observationEpoch(db);
      if (e.state === "running") {
        c.startEpoch = epoch;
        c.startEpochs = [epoch];
      } else {
        c.endEpoch = epoch;
        c.endEpochs = [epoch];
      }
    }
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(victim.source, victim.child);
  }
  const project = (v) => v ? { source: e.source, child: e.child, id: v.id, sequence: v.sequence, at: v.at, state: v.state, errorType: v.state === "failed" ? safeErrorType(v.errorType) : null, interruptionReason: v.state === "interrupted" && ["user", "shutdown", "superseded", "inactivity"].includes(String(v.interruptionReason)) ? v.interruptionReason : v.state === "interrupted" ? "unknown" : null } : null;
  const safe = { start: project(c.start), end: project(c.end), startEpochs: c.start ? eventEpochs(c, "start") : undefined, endEpochs: c.end ? eventEpochs(c, "end") : undefined, startEvidence: c.startEvidence ? Object.fromEntries(Object.entries(c.startEvidence).map(([id, s]) => [id, { event: project(s.event), epochs: epochList(s.epochs), ambiguous: s.ambiguous ?? false }])) : undefined, ambiguous: c.ambiguous ?? false };
  if (!saveCandidate(db, e.source, e.child, safe, control.generation))
    return observationEpoch(db);
  if (refine) {
    const start = provenStart(db, refine);
    const endEpochs = runEventEpochs(db, refine, "end");
    const refined = recomputeInterval(db, refine, start, provenEnd(refine));
    if (!refined.saved) {
      db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(e.source, e.child);
      return observationEpoch(db);
    }
    const displaced = refined.displaced;
    if (displaced) {
      const held = candidate(db, e.source, e.child);
      if (!held.end || displaced.sequence > held.end.sequence) {
        held.end = displaced;
        held.endEpochs = endEpochs;
        held.endEpoch = undefined;
      } else if (displaced.sequence !== held.end.sequence)
        loss(db);
      if (!saveCandidate(db, e.source, e.child, held))
        return observationEpoch(db);
    }
  }
  correlate(db, e.source, e.child);
  return epoch;
}
// shared/delegation-validation.ts
var DELEGATION_PROOF_LIMITS = { snapshots: DIGEST_LIMITS.snapshots, bytes: DIGEST_LIMITS.bytes };
function plan(value, source, id, revision, owner) {
  const p = value;
  requireProgress(validateDigestSnapshot(p, source, id, revision), "conflict");
  requireProgress(p.sessionId === owner && typeof p.directory === "string" && p.directory.length <= 4096 && (p.projectId === undefined || typeof p.projectId === "string") && Array.isArray(p.links) && p.links.length <= 64, "conflict");
  requireProgress(p.lifecycle === "active", "closed");
  const sessions = new Set, assigned = new Map;
  const items = new Map(p.items.map((i) => [i.id, i]));
  for (const link of p.links) {
    requireProgress(link && identifier(link.sessionId) && link.sessionId !== owner && !sessions.has(link.sessionId) && Array.isArray(link.itemIds) && link.itemIds.length > 0 && link.itemIds.length <= 1000, "conflict");
    sessions.add(link.sessionId);
    for (const id of link.itemIds) {
      requireProgress(identifier(id) && !assigned.has(id) && items.get(id)?.kind === "task" && items.get(id)?.assigneeSessionId === link.sessionId, "conflict");
      assigned.set(id, link.sessionId);
    }
  }
  for (const item of p.items)
    if (item.assigneeSessionId !== undefined)
      requireProgress(identifier(item.assigneeSessionId) && assigned.get(item.id) === item.assigneeSessionId, "conflict");
  return p;
}
function taskFacts(item, p) {
  const copy = { ...item };
  if (copy.blocker !== undefined) {
    requireProgress(item.kind === "task" && item.status === "blocked" && validBlockerAnnotation(copy.blocker, p.revision), "conflict");
    copy.blocker = { ...copy.blocker, validAtRevision: 0 };
  }
  if (copy.assignmentBinding !== undefined) {
    requireProgress(currentBinding(copy.assignmentBinding, p, item.id), "conflict");
    copy.assignmentBinding = { ...copy.assignmentBinding, validAtRevision: 0 };
  }
  return canonical(copy);
}
function disjointLink(previous, next, c, assigned) {
  requireProgress(c.mode === "direct" && c.reporterSessionId === previous.sessionId && c.attributedSessionId === previous.sessionId, "conflict");
  const oldLinks = new Map(previous.links.map((l) => [l.sessionId, l]));
  const newLinks = new Map(next.links.map((l) => [l.sessionId, l]));
  const changed = [...new Set([...oldLinks.keys(), ...newLinks.keys()])].filter((id) => canonical(oldLinks.get(id) ?? null) !== canonical(newLinks.get(id) ?? null));
  requireProgress(changed.length === 1, "conflict");
  const child = changed[0], oldLink = oldLinks.get(child), newLink = newLinks.get(child);
  const { itemIds: _old, ...oldFacts } = oldLink ?? { sessionId: child, itemIds: [] };
  const { itemIds: _new, ...newFacts } = newLink ?? { sessionId: child, itemIds: [] };
  requireProgress(canonical(oldFacts) === canonical(newFacts), "conflict");
  const scope = new Set([...oldLink?.itemIds ?? [], ...newLink?.itemIds ?? []]);
  requireProgress(scope.size > 0 && assigned.every((id) => !scope.has(id)), "conflict");
  requireProgress(canonical(next.links) === canonical([...previous.links.filter((l) => l.sessionId !== child), ...newLink ? [newLink] : []]), "conflict");
  const bound = next.items.filter((i) => i.assignmentBinding?.boundRevision === next.revision);
  if (bound.length) {
    requireProgress(bound.length <= 50 && next.reportedAt === previous.reportedAt && canonical(next.document) === canonical(previous.document), "conflict");
    const first = bound[0].assignmentBinding;
    for (const item of bound) {
      const b = item.assignmentBinding;
      requireProgress(currentBinding(b, next, item.id) && b.childSessionId === child && b.boundAt === c.reportedAt && b.messageId === first.messageId && b.callId === first.callId && b.observedAt === first.observedAt && previous.items.find((i) => i.id === item.id)?.assigneeSessionId === undefined, "conflict");
    }
    requireProgress(newLink && newLink.itemIds.length === (oldLink?.itemIds.length ?? 0) + bound.length && (oldLink?.itemIds ?? []).every((id, index) => newLink.itemIds[index] === id) && bound.every((i) => newLink.itemIds.includes(i.id)), "conflict");
  } else
    requireProgress(c.reportedAt === next.reportedAt, "conflict");
  for (let index = 0;index < previous.items.length; index++) {
    const a = previous.items[index], b = next.items[index];
    taskFacts(a, previous);
    const expected = structuredClone(a);
    if (scope.has(a.id)) {
      if (newLink?.itemIds.includes(a.id))
        expected.assigneeSessionId = child;
      else
        delete expected.assigneeSessionId;
      if (!bound.length)
        delete expected.assignmentBinding;
      else if (bound.some((i) => i.id === a.id))
        expected.assignmentBinding = b.assignmentBinding;
    }
    if (expected.blocker)
      expected.blocker.validAtRevision = next.revision;
    if (expected.assignmentBinding)
      expected.assignmentBinding.validAtRevision = next.revision;
    requireProgress(taskFacts(expected, next) === taskFacts(b, next), "conflict");
  }
}
function delegationRevision(db, binding, intent, budget) {
  const r = parseRequest(intent.request), source = intent.caller.sourceId, owner = intent.caller.sessionId;
  requireProgress(r.op === "delegate" && r.assign.length > 0 && identifier(source) && identifier(owner), "conflict");
  const receipt = db.prepare("SELECT payload_hash FROM receipts WHERE source=? AND plan=? AND oid=?").get(source, r.plan, r.oid);
  requireProgress(receipt?.payload_hash === createHash5("sha256").update(canonical([r, source, owner])).digest("hex"), "conflict");
  requireProgress(binding.verified && binding.sourceId === source && db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified === 1, "source-unverified");
  const control = runControl(db);
  requireProgress(control.enabled && control.generation === intent.generation, "disabled");
  const cleanup = cleanupInstalled(db) ? cleanupState(db, source, r.plan) : undefined;
  requireProgress(cleanup?.state !== "deleted", "not-found");
  requireProgress(cleanup?.state !== "archived", "closed");
  let bytes = 0;
  const admit = (text) => {
    requireProgress(typeof text === "string", "conflict");
    bytes += Buffer.byteLength(text);
    if (budget) {
      budget.remaining -= Buffer.byteLength(text);
      requireProgress(budget.remaining >= 0, "busy");
    }
    requireProgress(bytes <= DELEGATION_PROOF_LIMITS.bytes, "conflict");
    try {
      return JSON.parse(text);
    } catch {
      requireProgress(false, "conflict");
    }
  };
  const live = db.prepare("SELECT revision,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?").get(DELEGATION_PROOF_LIMITS.bytes, source, r.plan);
  requireProgress(live, "not-found");
  const revision = Number(live.revision);
  const current = plan(admit(live.snapshot), source, r.plan, revision, owner);
  requireProgress(r.assign.every((id) => current.items.some((i) => i.id === id && i.kind === "task" && i.assigneeSessionId === undefined)), "assignment");
  if (revision === r.rev)
    return revision;
  requireProgress(revision > r.rev && revision - r.rev < DELEGATION_PROOF_LIMITS.snapshots, "conflict");
  const snapshot = db.prepare("SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM revisions WHERE source=? AND plan=? AND revision=?");
  const contribution = db.prepare("SELECT CASE WHEN length(CAST(payload AS BLOB))<=? THEN payload END AS payload FROM contributions WHERE source=? AND plan=? AND revision=?");
  let previous;
  for (let rev = r.rev;rev <= revision; rev++) {
    const next = plan(admit(snapshot.get(DELEGATION_PROOF_LIMITS.bytes - bytes, source, r.plan, rev)?.snapshot), source, r.plan, rev, owner);
    requireProgress(next.structuralRevision === current.structuralRevision, "conflict");
    if (previous) {
      const c = admit(contribution.get(DELEGATION_PROOF_LIMITS.bytes - bytes, source, r.plan, rev)?.payload);
      requireProgress(c && c.revision === rev && identifier(c.reporterSessionId) && identifier(c.attributedSessionId) && ["direct", "parent-relay"].includes(c.mode) && typeof c.reportedAt === "string" && Array.isArray(c.itemIds) && c.itemIds.length <= 50 && new Set(c.itemIds).size === c.itemIds.length && c.itemIds.every((id) => identifier(id) && !r.assign.includes(id) && next.items.some((i) => i.id === id && i.kind === "task")), "conflict");
      requireProgress(c.mode === "direct" ? c.reporterSessionId === c.attributedSessionId : c.reporterSessionId === owner && c.attributedSessionId !== owner, "conflict");
      if (c.attributedSessionId !== owner)
        requireProgress(previous.links.some((l) => l.sessionId === c.attributedSessionId && c.itemIds.every((id) => l.itemIds.includes(id))), "conflict");
      const { revision: _a, reportedAt: _b, items: _c, document: _d, links: _q, ...before } = previous;
      const { revision: _e, reportedAt: _f, items: _g, document: _h, links: _r, ...after } = next;
      requireProgress(canonical(before) === canonical(after) && previous.reportedAt <= next.reportedAt && previous.items.length === next.items.length, "conflict");
      if (c.itemIds.length === 0)
        disjointLink(previous, next, c, r.assign);
      else {
        requireProgress(c.reportedAt === next.reportedAt && canonical(previous.links) === canonical(next.links), "conflict");
        for (let index = 0;index < previous.items.length; index++) {
          const a = previous.items[index], b = next.items[index];
          const { status: _i, reporterSessionId: _j, blocker: _k, assignmentBinding: _l, ...aStructure } = a;
          const { status: _m, reporterSessionId: _n, blocker: _o, assignmentBinding: _p, ...bStructure } = b;
          requireProgress(canonical(aStructure) === canonical(bStructure), "conflict");
          if (r.assign.includes(a.id))
            requireProgress(taskFacts(a, previous) === taskFacts(b, next), "conflict");
        }
      }
    }
    previous = next;
  }
  requireProgress(canonical(previous) === canonical(current), "conflict");
  return revision;
}

// shared/store-mutations.ts
import path4 from "node:path";

// shared/openspec.ts
var OPENSPEC_LIMITS = {
  replyBytes: 512 * 1024,
  activeChangesPerPage: 8,
  archivedChangesPerPage: 50,
  filesPerChange: 200,
  tasksPerChange: 1000,
  walkEntries: 2000,
  walkDepth: 8,
  documentBytes: LIMITS.documentBytes,
  directoryChars: 4096,
  relativePathChars: 1024,
  entryNameChars: 255,
  commandDeadlineMs: 1e4,
  requestDeadlineMs: 15000,
  commandOutputBytes: 4 * 1024 * 1024,
  concurrentCommands: 2,
  workedOnEntries: 50,
  manifestBytes: 64 * 1024,
  scriptHeadBytes: 256,
  executableHeadBytes: 64,
  manifestSearchFolders: 3
};
if (OPENSPEC_LIMITS.replyBytes >= LIMITS.responseBytes)
  throw new Error("OpenSpec reply budget must stay below the service reply limit");
var TRUNCATION_MARK = "…";
var TEXT_CAPS = {
  label: 80,
  artifactId: 128,
  heading: 256,
  taskText: 1024,
  filePath: OPENSPEC_LIMITS.relativePathChars,
  documentPage: 32 * 1024,
  schemaName: 128
};
function capText(value, cap) {
  if (!Number.isSafeInteger(cap) || cap < 1)
    throw new RangeError("cap");
  if (value.length <= cap)
    return { text: value, truncated: false };
  let end = cap - TRUNCATION_MARK.length;
  if (end > 0 && /[\ud800-\udbff]/.test(value[end - 1]))
    end -= 1;
  return { text: value.slice(0, Math.max(0, end)) + TRUNCATION_MARK, truncated: true };
}
var encoder = new TextEncoder;
var ROUTE_REASONS = [
  "command-not-found",
  "command-disabled",
  "form-not-supported",
  "version-not-tested",
  "version-not-plain",
  "version-mismatch",
  "version-check-failed",
  "link-not-created",
  "runtime-folder-unusable",
  "runtime-folder-in-root"
];
var VERSION_CHECK_FAILURES = ["command-failed", "command-timed-out", "output-too-large", "reply-unusable"];
var INCOMPLETE_REASONS = [
  ...VERSION_CHECK_FAILURES,
  "request-timed-out",
  "file-unreadable",
  "file-oversized",
  "file-not-text",
  "file-linked",
  "path-refused",
  "schema-unresolved",
  "schema-not-default",
  "bound-reached",
  "budget-reached"
];
var STATE_REASONS = [
  "no-openspec-folder",
  "openspec-folder-unusable",
  "store-not-registered",
  "stores-need-command",
  "archived-from-files",
  "recorded-path-ambiguous",
  "moved-with-archive",
  "source-unverified",
  "store-unavailable"
];
var REASON_CODES = [...ROUTE_REASONS, ...INCOMPLETE_REASONS, ...STATE_REASONS, "conflict"];
var FACT_ONLY_REASONS = new Set(["archived-from-files", "moved-with-archive", "stores-need-command", "recorded-path-ambiguous", "source-unverified"]);
var FORBIDDEN_WIRE_KEYS = ["canonicalPath", "realPath", "resolvedPath", "absolutePath", "confinementBase", "rootPath", "runFolder", "linkPath", "linkSpellings"];
var FORBIDDEN_REPLY_KEYS = [...FORBIDDEN_WIRE_KEYS, "directory"];
var RUNTIME_FOLDER = {
  name: "agent-progress-runtime",
  runsName: "runs",
  linkName: "openspec",
  namePattern: /^[0-9a-f]{32}$/,
  nameBytes: 16,
  clearMarginMs: 60000
};
var RUN_FOLDER_CLEAR_AFTER_MS = OPENSPEC_LIMITS.requestDeadlineMs + RUNTIME_FOLDER.clearMarginMs;

// shared/task-discovery.ts
var tasks2 = "SELECT json_extract(value,'$.id') FROM json_each(NEW.snapshot,'$.items') WHERE json_extract(value,'$.kind')='task'";
var schema = {
  task_discovery_origins: `CREATE TABLE task_discovery_origins (source TEXT NOT NULL, plan TEXT NOT NULL, task TEXT NOT NULL, origin TEXT NOT NULL,
    PRIMARY KEY(source,plan,task), CHECK(task<>origin)) WITHOUT ROWID`,
  task_discovery_revise: `CREATE TRIGGER task_discovery_revise AFTER UPDATE OF snapshot ON plans
    WHEN json_extract(OLD.snapshot,'$.structuralRevision') <> json_extract(NEW.snapshot,'$.structuralRevision')
    BEGIN DELETE FROM task_discovery_origins WHERE source=OLD.source AND plan=OLD.id AND (task NOT IN (${tasks2}) OR origin NOT IN (${tasks2})); END`,
  task_discovery_delete: `CREATE TRIGGER task_discovery_delete AFTER DELETE ON plans
    BEGIN DELETE FROM task_discovery_origins WHERE source=OLD.source AND plan=OLD.id; END`
};
function installed(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'task_discovery_*'").all();
  if (!rows.length)
    return false;
  requireProgress(rows.length === Object.keys(schema).length && rows.every((r) => typeof r.name === "string" && Object.hasOwn(schema, r.name) && r.sql === schema[r.name]), "schema");
  return true;
}
function editDiscovery(db, plan, task, origin, remove) {
  requireProgress(task !== origin && [task, origin].every((id) => plan.items.some((item) => item.kind === "task" && item.id === id)));
  const exists = installed(db);
  if (remove) {
    requireProgress(exists && db.prepare("DELETE FROM task_discovery_origins WHERE source=? AND plan=? AND task=? AND origin=?").run(plan.sourceId, plan.id, task, origin).changes === 1, "not-found");
    return;
  }
  if (!exists)
    for (const sql of Object.values(schema))
      db.exec(sql);
  db.prepare(`INSERT INTO task_discovery_origins (source,plan,task,origin) VALUES(?,?,?,?)
    ON CONFLICT(source,plan,task) DO UPDATE SET origin=excluded.origin`).run(plan.sourceId, plan.id, task, origin);
}
function discoveryOrigins(db, source, plan, ids) {
  const origins = new Map;
  if (!ids.length || !installed(db))
    return origins;
  const rows = db.prepare("SELECT task,origin FROM task_discovery_origins WHERE source=? AND plan=? AND task IN (SELECT value FROM json_each(?))").all(source, plan, JSON.stringify(ids));
  for (const row of rows)
    origins.set(String(row.task), String(row.origin));
  return origins;
}

// shared/plan-relation-store.ts
import { createHash as createHash6 } from "node:crypto";

// shared/dependency-derivation.ts
var prerequisiteKey = (fact) => fact.kind !== "not-task" && fact.plan ? `${fact.plan}/${fact.id}` : fact.id;
function singleUnmet(status, facts) {
  if (status !== "pending")
    return;
  let only;
  for (const fact of facts) {
    if (fact.kind !== "task")
      return;
    if (fact.status === "done")
      continue;
    if (only && prerequisiteKey(only) !== prerequisiteKey(fact))
      return;
    only = fact;
  }
  return only;
}
function externalPrerequisite(r) {
  const key = { id: r.target.item, plan: r.target.plan };
  return r.observed ? { ...key, kind: "task", status: r.observed.status } : { ...key, kind: "unresolved" };
}

// shared/plan-relation-store.ts
var table = "plan_relation_edges";
var retainedTasks = `SELECT json_extract(value,'$.id') FROM json_each(NEW.snapshot,'$.items')
  WHERE json_extract(value,'$.kind')='task' AND json_type(value,'$.id')='text'`;
var definitions4 = {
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
  END`
};
var normalize3 = (sql) => sql.trim().replace(/\s+/g, " ");
function installed2(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'plan_relation_*'").all();
  if (!rows.length)
    return false;
  const schema = definitions4;
  requireProgress(rows.length === Object.keys(schema).length && rows.every((r) => typeof r.name === "string" && Object.hasOwn(schema, r.name) && normalize3(String(r.sql)) === normalize3(schema[r.name])), "schema");
  return true;
}
var unknown = Symbol("unknown relation snapshot");
var columns = "plan,item,target_plan,target_item,live";
var target = (r) => ({ plan: r.target_plan, item: r.target_item });
var dependent = (r) => ({ plan: r.plan, item: r.item });
var keyOf = (e) => `${e.plan}/${e.item}`;

class RelationGraph {
  snapshots = new Map;
  outgoing = new Map;
  checked = new Set;
  cleanup;
  db;
  source;
  bytes = RELATION_LIMITS.snapshotBytes;
  visits = 0;
  limited = false;
  constructor(db, source) {
    this.db = db;
    this.source = source;
    this.cleanup = cleanupInstalled(db);
  }
  snapshot(plan) {
    if (this.snapshots.has(plan))
      return this.snapshots.get(plan);
    if (this.snapshots.size >= RELATION_LIMITS.plans) {
      this.limited = true;
      return unknown;
    }
    const raw = this.db.prepare(`SELECT revision,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM plans WHERE source=? AND id=?`).get(this.bytes, this.source, plan);
    const state = this.cleanup ? cleanupState(this.db, this.source, plan) : undefined;
    let snapshot = null;
    if (raw && state?.state !== "deleted") {
      snapshot = unknown;
      if (typeof raw.snapshot === "string") {
        this.bytes -= Buffer.byteLength(raw.snapshot);
        try {
          const p = JSON.parse(raw.snapshot);
          if (p?.sourceId === this.source && p.id === plan && p.revision === raw.revision && Number.isSafeInteger(p.revision) && p.revision > 0 && ["active", "finished", "cancelled", "failed"].includes(p.lifecycle)) {
            snapshot = {
              revision: p.revision,
              cleanupRev: Number(state?.generation ?? 0),
              visible: state?.state !== "archived",
              active: p.lifecycle === "active",
              owner: p.sessionId,
              items: new Map(graphItems(p.items).map((i) => [i.id, i]))
            };
          }
        } catch (error) {
          if (!(error instanceof SyntaxError) && !(error instanceof ProgressError && error.code === "corrupt"))
            throw error;
        }
      }
      if (snapshot === unknown)
        this.limited = true;
    }
    this.snapshots.set(plan, snapshot);
    return snapshot;
  }
  edges(e) {
    let cached = this.outgoing.get(e.plan);
    if (!cached) {
      cached = new Map;
      const rows = this.db.prepare(`SELECT ${columns} FROM ${table} WHERE source=? AND plan=? AND kind='requires'
        ORDER BY item,target_plan,target_item LIMIT ?`).all(this.source, e.plan, RELATION_LIMITS.edges + 1);
      if (rows.length > RELATION_LIMITS.edges)
        this.limited = true;
      for (const row of rows) {
        const edges = cached.get(row.item) ?? [];
        edges.push(row);
        cached.set(row.item, edges);
      }
      this.outgoing.set(e.plan, cached);
    }
    return cached.get(e.item) ?? [];
  }
  observe(e) {
    const p = this.snapshot(e.plan);
    if (!p || p === unknown || !p.visible)
      return null;
    const i = p.items.get(e.item);
    return i?.kind === "task" ? { revision: p.revision, cleanupRev: p.cleanupRev, status: i.status } : null;
  }
  acyclic(start) {
    const visiting = new Set;
    const stack = [{ e: start, exit: false }];
    while (stack.length) {
      if (++this.visits > RELATION_LIMITS.visits || this.limited) {
        this.limited = true;
        return false;
      }
      const { e, exit } = stack.pop();
      const key = keyOf(e);
      if (exit) {
        visiting.delete(key);
        this.checked.add(key);
        continue;
      }
      if (this.checked.has(key))
        continue;
      if (visiting.has(key))
        return false;
      const p = this.snapshot(e.plan);
      if (!p || p === unknown || p.items.get(e.item)?.kind !== "task") {
        this.limited = true;
        return false;
      }
      visiting.add(key);
      stack.push({ e, exit: true });
      for (const id of p.items.get(e.item).dependencies)
        stack.push({ e: { plan: e.plan, item: id }, exit: false });
      for (const edge of this.edges(e))
        if (edge.live)
          stack.push({ e: target(edge), exit: false });
    }
    return true;
  }
  unlocks(edge) {
    const p = this.snapshot(edge.plan);
    if (!p || p === unknown || !p.visible || !p.active)
      return false;
    const i = p.items.get(edge.item);
    if (i?.kind !== "task" || i.status !== "pending")
      return false;
    const facts = i.dependencies.map((id) => {
      const task = p.items.get(id);
      return { kind: "task", id, status: task.status };
    });
    for (const r of this.edges(dependent(edge)))
      facts.push(externalPrerequisite({ item: r.item, target: target(r), observed: r.live ? this.observe(target(r)) : null }));
    const only = singleUnmet(i.status, facts);
    return only?.kind === "task" && only.id === edge.target_item && only.plan === edge.target_plan;
  }
}
function editPlanRelation(db, local, r, child) {
  const link = r.relation;
  if (link.kind === "discovered-from")
    return editDiscovery(db, local, r.item, link.item, r.action === "remove");
  requireProgress(local.items.some((i) => i.id === r.item && i.kind === "task"));
  const values = [local.sourceId, local.id, link.kind, r.item, link.plan, link.kind === "requires" ? link.item : ""];
  const hasStorage = installed2(db);
  if (r.action === "remove") {
    requireProgress(hasStorage && db.prepare(`DELETE FROM ${table} WHERE source=? AND plan=? AND kind=? AND item=? AND target_plan=? AND target_item=?`).run(...values).changes === 1, "not-found");
    return;
  }
  if (!hasStorage)
    for (const sql of Object.values(definitions4))
      db.exec(sql);
  const graph = new RelationGraph(db, local.sourceId);
  const p = graph.snapshot(link.plan);
  requireProgress(p !== unknown && (!p || p.visible), "conflict");
  let live;
  if (link.kind === "child-plan") {
    requireProgress(p && p.revision === link.targetRev, "conflict");
    requireProgress(identifier(p.owner) && (p.owner === local.sessionId || child?.sessionId === p.owner && child.sourceId === local.sourceId && child.verifiedSource && child.ancestry?.includes(local.sessionId)), "assignment");
    const occupied = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind='child-plan' AND item=? AND target_plan<>? LIMIT 1`);
    const incoming = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND target_plan=? AND kind='child-plan' AND live=1 LIMIT 1`);
    const outgoing = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind='child-plan' AND live=1 LIMIT 1`);
    requireProgress(!occupied.get(local.sourceId, local.id, r.item, link.plan) && !incoming.get(local.sourceId, local.id) && !outgoing.get(local.sourceId, link.plan), "invalid");
    live = true;
  } else {
    live = p?.items.get(link.item)?.kind === "task";
    requireProgress(link.targetRev === (live ? p.revision : 0), "conflict");
  }
  db.prepare(`INSERT INTO ${table}(source,plan,kind,item,target_plan,target_item,live) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(source,plan,kind,item,target_plan,target_item) DO UPDATE SET live=excluded.live`).run(...values, Number(live));
  const count = db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind=? LIMIT ?)`).get(local.sourceId, local.id, link.kind, RELATION_LIMITS.edges + 1);
  requireProgress(Number(count?.n) <= RELATION_LIMITS.edges, "invalid");
  if (live && link.kind === "requires")
    requireProgress(graph.acyclic({ plan: local.id, item: r.item }), "invalid");
}
function childObserver(db, source) {
  const graph = new RelationGraph(db, source);
  const facts = new Map;
  return (plan, live) => {
    if (!live)
      return null;
    if (!facts.has(plan)) {
      const p = graph.snapshot(plan);
      if (p && p !== unknown && p.visible) {
        const items = [...p.items.values()];
        const { done, total } = countItems(items);
        facts.set(plan, {
          revision: p.revision,
          cleanupRev: p.cleanupRev,
          done,
          total,
          blocked: p.active && items.some((i) => i.kind === "task" && i.status === "blocked")
        });
      } else
        facts.set(plan, null);
    }
    return facts.get(plan) ?? null;
  };
}
function readChildTasks(db, source, plan) {
  const outgoing = db.prepare(`SELECT ${columns} FROM ${table} WHERE source=? AND plan=? AND kind='child-plan'
    ORDER BY item,target_plan LIMIT ?`);
  const edges = outgoing.all(source, plan, RELATION_LIMITS.edges + 1);
  if (!edges.length)
    return;
  const observe = childObserver(db, source);
  const rows = edges.slice(0, RELATION_LIMITS.edges).map((e) => ({ plan: e.target_plan, item: e.item, observed: observe(e.target_plan, e.live === 1) }));
  return { coverage: edges.length <= RELATION_LIMITS.edges && rows.every((r) => r.observed !== null) ? "complete" : "partial", rows };
}
function childPlanRollups(db, source) {
  if (!installed2(db))
    return () => {
      return;
    };
  const observe = childObserver(db, source);
  const targets = db.prepare(`SELECT target_plan, max(live) AS live FROM ${table} WHERE source=? AND plan=? AND kind='child-plan'
    GROUP BY target_plan ORDER BY target_plan LIMIT ?`);
  return (plan) => {
    const rows = targets.all(source, plan, RELATION_LIMITS.plans + 1);
    if (!rows.length)
      return;
    const plans = rows.slice(0, RELATION_LIMITS.plans).map((r) => ({ plan: r.target_plan, observed: observe(r.target_plan, r.live === 1) }));
    return { coverage: rows.length <= RELATION_LIMITS.plans && plans.every((r) => r.observed !== null) ? "complete" : "partial", plans };
  };
}
function projectPlanRelations(db, pin) {
  const { source, plan } = pin;
  const requires = [], requiredBy = [];
  let coverage = "complete";
  let children;
  if (installed2(db)) {
    children = readChildTasks(db, source, plan);
    const read = (column, live) => db.prepare(`SELECT ${columns} FROM ${table}
      WHERE source=? AND ${column}=? AND kind='requires' ${live} ORDER BY plan,item,target_plan,target_item LIMIT ?`).all(source, plan, RELATION_LIMITS.edges + 1);
    const outgoing = read("plan", ""), incoming = read("target_plan", "AND live=1");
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
      requiredBy.push({
        item: r.target_item,
        dependent: dependent(r),
        observed: sound ? observed : null,
        unlocks: sound && observed !== null && graph.observe(target(r)) !== null && graph.unlocks(r)
      });
    }
    if (!valid || graph.limited) {
      coverage = "partial";
      for (const r of requiredBy)
        r.unlocks = false;
    }
  }
  const facts = { version: PLAN_RELATIONS, ...pin, coverage, requires, requiredBy, ...children ? { children } : {} };
  return { ...facts, token: createHash6("sha256").update(JSON.stringify(facts)).digest("hex") };
}

// shared/staged-uploads.ts
var UPLOAD_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;
var UPLOAD_SWEEP = { chunks: 32, dated: 4, staged: 1024, following: 256 };
function pruneUploads(db, source, plan, revision, now = Date.now(), position = Math.random()) {
  db.prepare("DELETE FROM chunks WHERE source=? AND plan=? AND expected<?").run(source, plan, revision);
  const range = db.prepare("SELECT (SELECT min(rowid) FROM chunks) AS low,(SELECT max(rowid) FROM chunks) AS high").get();
  if (range.low === null)
    return;
  const start = Number(range.low) + Math.floor(position * (Number(range.high) - Number(range.low) + 1));
  const read = (bound, limit) => db.prepare(`SELECT rowid AS id,source,plan,owner,upload,expected FROM chunks WHERE rowid${bound}? ORDER BY rowid LIMIT ?`).all(start, limit);
  const window = read(">=", UPLOAD_SWEEP.chunks);
  window.push(...read("<", UPLOAD_SWEEP.chunks - window.length));
  const current = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?");
  const orphans = new Map;
  for (const row of window) {
    const key = [String(row.source), String(row.plan), String(row.owner), String(row.upload)];
    const owner = current.get(key[0], key[1]);
    if (!owner) {
      if (orphans.size < UPLOAD_SWEEP.dated)
        orphans.set(JSON.stringify(key), key);
    } else if (Number(owner.revision) > Number(row.expected))
      db.prepare("DELETE FROM chunks WHERE rowid=?").run(row.id);
  }
  for (const key of orphans.values())
    if (lastStagedBefore(db, key[0], key[1], now - UPLOAD_EXPIRY_MS))
      db.prepare("DELETE FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=?").run(...key);
}
function lastStagedBefore(db, source, plan, cutoff) {
  const staged = db.prepare("SELECT max(id) AS id,count(*) AS n FROM (SELECT rowid AS id FROM receipts WHERE source=? AND plan=? LIMIT ?)").get(source, plan, UPLOAD_SWEEP.staged + 1);
  if (staged.id === null || Number(staged.n) > UPLOAD_SWEEP.staged)
    return false;
  const next = db.prepare(`SELECT json_extract(c.payload,'$.reportedAt') AS at
    FROM (SELECT rowid AS id,source,plan,receipt FROM receipts WHERE rowid>? ORDER BY rowid LIMIT ?) r CROSS JOIN contributions c
    WHERE json_type(r.receipt,'$.staged') IS NULL AND json_type(r.receipt,'$.structuralRev')='integer'
      AND c.source=r.source AND c.plan=r.plan AND c.revision=json_extract(r.receipt,'$.rev')
    ORDER BY r.id LIMIT 1`).get(staged.id, UPLOAD_SWEEP.following);
  return Date.parse(String(next?.at)) < cutoff;
}

// shared/user-cancel.ts
var PLAN_USER_CANCEL_MAX_BYTES = 16384;
var USER_CANCEL_ACTOR = { kind: "user", action: "cancel" };
var record2 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var integer4 = (v, min) => typeof v === "number" && Number.isSafeInteger(v) && v >= min;
function parseUserCancel(v) {
  requireProgress(record2(v) && Object.keys(v).length === 8);
  const { storeId, binding, source, plan, rev, cleanupRev, oid, confirmed } = v;
  requireProgress(identifier(storeId) && identifier(source) && identifier(plan) && identifier(oid));
  requireProgress(integer4(rev, 1) && integer4(cleanupRev, 0) && confirmed === true);
  requireProgress(record2(binding) && Object.keys(binding).length === 2);
  const { sourceId, verified } = binding;
  requireProgress((sourceId === null || identifier(sourceId)) && typeof verified === "boolean");
  return { storeId, binding: { sourceId, verified }, source, plan, rev, cleanupRev, oid, confirmed };
}

// shared/store-plans.ts
var userCancelActor = JSON.stringify(USER_CANCEL_ACTOR);
function matchesReadBinding(readBinding, binding) {
  return binding.sourceId === readBinding.sourceId && binding.verified === readBinding.verified;
}
function raw(db, source, id) {
  const row = db.prepare("SELECT snapshot FROM plans WHERE source=? AND id=?").get(source, id);
  try {
    if (!row)
      return;
    const p = JSON.parse(String(row.snapshot));
    requireProgress(p.sourceId === source && p.id === id && Array.isArray(p.items) && Array.isArray(p.links), "corrupt");
    for (const item of p.items)
      if (!currentBinding(item.assignmentBinding, p, item.id))
        delete item.assignmentBinding;
    return p;
  } catch {
    throw new ProgressError("corrupt");
  }
}
function mainSessionKind(db, source, session) {
  const row = db.prepare("SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?").get(source, session);
  try {
    const a = JSON.parse(String(row?.actor));
    if (!a || a.sourceId !== source || a.sessionId !== session)
      return "unknown";
    if (a.parentId === null)
      return "top-level";
    return identifier(a.parentId) ? "subagent" : "unknown";
  } catch {
    return "unknown";
  }
}
function summary(db, p) {
  const { items, links: _links, boundCanonicalPath: _bound, turnObservation: _turn, childPlans: _children, ...rest } = p;
  const state = cleanupInstalled(db) ? cleanupState(db, p.sourceId, p.id) : undefined;
  return { ...rest, mainSessionKind: mainSessionKind(db, p.sourceId, p.sessionId), ...state ? { cleanup: { state: state.state, revision: Number(state.generation) } } : {}, counts: countItems(items), working: items.filter((i) => i.kind === "task" && i.status === "working").map((i) => i.id) };
}
function metadata(db, readBinding) {
  const meta = db.prepare("SELECT * FROM meta WHERE singleton=1").get();
  const sources = db.prepare("SELECT * FROM sources ORDER BY id").all().map((r) => ({ id: String(r.id), configRoot: String(r.config_root), dataRoot: String(r.data_root), verified: Boolean(r.verified) }));
  return { protocolVersion: VERSION, schemaVersion: VERSION, storeId: String(meta.store_id), sources, sourceBinding: { ...readBinding }, captureEnabled: Boolean(meta.enabled), coverage: "recorded-only", diagnostics: [...!meta.enabled ? ["capture-disabled"] : [], ...sources.some((s) => !s.verified) ? ["source-unverified"] : [], ...!readBinding.verified ? ["host-source-binding-unverified"] : []] };
}

// shared/store-transaction.ts
function storageError(e) {
  if (e instanceof ProgressError)
    return e;
  const err = e;
  if ([5, 6].includes(err?.errcode ?? 0) || /locked|busy/i.test(err?.message ?? ""))
    return new ProgressError("busy");
  if ([11, 26].includes(err?.errcode ?? 0) || /malformed|not a database/i.test(err?.message ?? ""))
    return new ProgressError("corrupt");
  return new ProgressError("storage");
}
function transaction(db, write, action) {
  try {
    db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
  } catch (e) {
    throw storageError(e);
  }
  try {
    requireProgress(Number(db.prepare("PRAGMA user_version").get().user_version) === VERSION, "schema");
    const value = action();
    db.exec("COMMIT");
    return value;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw storageError(e);
  }
}

// shared/store-mutations.ts
function delegationControl(db) {
  const row = db.prepare("SELECT enabled,generation FROM meta JOIN delegation_control USING(singleton)").get();
  return { enabled: row.enabled === 1, generation: Number(row.generation) };
}
function validateDeclaration(db, readBinding, value, actor) {
  const r = parseRequest(value);
  requireProgress(r.op === "delegate");
  return transaction(db, false, () => validateDeclarationMutation(db, readBinding, r, actor));
}
function validateDeclarationMutation(db, readBinding, r, actor) {
  requireProgress(delegationControl(db).enabled, "disabled");
  const source = db.prepare("SELECT verified FROM sources WHERE id=?").get(actor.sourceId);
  requireProgress(actor.verifiedSource && source?.verified === 1 && readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
  const state = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.plan) : undefined;
  requireProgress(state?.state !== "deleted", "not-found");
  requireProgress(state?.state !== "archived", "closed");
  const p = raw(db, actor.sourceId, r.plan);
  requireProgress(p, "not-found");
  requireProgress(p.sessionId === actor.sessionId, "assignment");
  requireProgress(p.lifecycle === "active", "closed");
  requireProgress(p.revision === r.rev, "conflict", p.revision);
  assignmentIDs(p, r.assign);
  requireProgress(p.links.every((l) => l.itemIds.every((id) => !r.assign.includes(id))), "assignment");
  return delegationControl(db).generation;
}
function cancelPlan(db, readBinding, value) {
  const r = parseUserCancel(value);
  const hash = digest(canonical(["plan-user-cancel-v1", r]));
  return transaction(db, true, () => {
    const meta = db.prepare("SELECT store_id,enabled FROM meta WHERE singleton=1").get();
    requireProgress(meta, "corrupt");
    const sourceBinding = { ...readBinding };
    requireProgress(meta.store_id === r.storeId && sourceBinding.sourceId === r.binding.sourceId && sourceBinding.verified === r.binding.verified, "binding");
    requireProgress(sourceBinding.verified && r.source === sourceBinding.sourceId && db.prepare("SELECT verified FROM sources WHERE id=?").get(r.source)?.verified === 1, "source-unverified");
    requireProgress(meta.enabled === 1, "disabled");
    const cleanup = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    requireProgress(cleanup?.state !== "archived", "closed");
    const p = raw(db, r.source, r.plan);
    requireProgress(p, "not-found");
    const replay = db.prepare("SELECT payload_hash,CASE WHEN length(CAST(receipt AS BLOB))<=? THEN receipt END AS receipt FROM receipts WHERE source=? AND plan=? AND oid=?").get(PLAN_USER_CANCEL_MAX_BYTES, r.source, r.plan, r.oid);
    const receiptFor = (rev, structuralRev, reportedAt) => ({
      storeId: r.storeId,
      sourceBinding,
      source: r.source,
      plan: r.plan,
      oid: r.oid,
      rev,
      structuralRev,
      lifecycle: "cancelled",
      actor: "user",
      reportedAt
    });
    if (replay) {
      requireProgress(replay.payload_hash === hash, "operation-reused");
      requireProgress(typeof replay.receipt === "string", "corrupt");
      let saved;
      try {
        saved = JSON.parse(replay.receipt);
      } catch {
        throw new ProgressError("corrupt");
      }
      requireProgress(saved && saved.rev === r.rev + 1 && Number.isSafeInteger(saved.rev) && typeof saved.structuralRev === "number" && Number.isSafeInteger(saved.structuralRev) && saved.structuralRev >= 1 && saved.structuralRev <= r.rev && typeof saved.reportedAt === "string" && Number.isFinite(Date.parse(saved.reportedAt)) && new Date(saved.reportedAt).toISOString() === saved.reportedAt, "corrupt");
      const receipt = receiptFor(saved.rev, saved.structuralRev, saved.reportedAt);
      requireProgress(canonical(saved) === canonical(receipt), "corrupt");
      return receipt;
    }
    requireProgress((cleanup?.generation ?? 0) === r.cleanupRev && p.revision === r.rev, "conflict", p.revision);
    requireProgress(["active", "finished", "failed", "cancelled"].includes(p.lifecycle), "corrupt");
    requireProgress(p.lifecycle === "active", "closed");
    requireProgress(p.revision < Number.MAX_SAFE_INTEGER && Number.isSafeInteger(p.structuralRevision) && p.structuralRevision >= 1 && p.structuralRevision <= p.revision, "corrupt");
    p.revision++;
    p.lifecycle = "cancelled";
    p.reportedAt = new Date().toISOString();
    for (const item of p.items) {
      delete item.blocker;
      if (item.assignmentBinding)
        item.assignmentBinding.validAtRevision = p.revision;
    }
    const snapshot = JSON.stringify(p);
    const updated = db.prepare("UPDATE plans SET revision=?,snapshot=? WHERE source=? AND id=? AND revision=?").run(p.revision, snapshot, r.source, r.plan, r.rev);
    requireProgress(updated.changes === 1, "corrupt");
    db.prepare("INSERT INTO revisions VALUES(?,?,?,?,?)").run(r.source, r.plan, p.revision, snapshot, userCancelActor);
    const receipt = receiptFor(p.revision, p.structuralRevision, p.reportedAt);
    db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)").run(r.source, r.plan, r.oid, hash, JSON.stringify(receipt));
    return receipt;
  });
}
function applyMutation(db, readBinding, value, actor, capture, child, binding, card = false) {
  const r = parseRequest(value);
  requireProgress(r.op !== "read" && r.op !== "delegate");
  const hash = digest(canonical({ request: r, session: actor.sessionId, source: actor.sourceId, ...binding ? { binding } : {} }));
  const receiptStatement = db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)");
  return (() => {
    requireProgress(Boolean(db.prepare("SELECT enabled FROM meta WHERE singleton=1").get().enabled), "disabled");
    if (binding) {
      requireProgress(r.op === "link" && delegationControl(db).generation === binding.generation, "disabled");
      requireProgress(readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
      requireProgress(child?.parentId === actor.sessionId && child.ancestry !== null && child.directory === actor.directory && child.projectId === actor.projectId, "assignment");
    }
    const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    requireProgress(cleanup?.state !== "archived", "closed");
    const source = db.prepare("SELECT verified FROM sources WHERE id=?").get(actor.sourceId);
    requireProgress(source, "binding");
    if (r.op === "relate")
      requireProgress(actor.verifiedSource && source.verified === 1 && readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
    const replay = db.prepare("SELECT * FROM receipts WHERE source=? AND plan=? AND oid=?").get(actor.sourceId, r.plan, r.oid);
    if (replay) {
      requireProgress(replay.payload_hash === hash, "operation-reused");
      return JSON.parse(String(replay.receipt));
    }
    const previous = raw(db, actor.sourceId, r.plan);
    const revision = previous?.revision ?? 0;
    requireProgress(r.rev === revision, "conflict", revision);
    const coordinator = !previous || previous.sessionId === actor.sessionId;
    if (!coordinator)
      requireProgress(r.op === "change", "assignment");
    if (previous?.lifecycle !== undefined && previous.lifecycle !== "active")
      requireProgress(coordinator && ["revise", "commit", "stage"].includes(r.op) && r.reopen, "closed");
    const now = new Date().toISOString();
    if (r.op === "stage") {
      requireProgress(coordinator, "assignment");
      const old = db.prepare("SELECT payload,expected FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=? AND chunk=?").get(actor.sourceId, r.plan, actor.sessionId, r.upload, r.chunk);
      if (old)
        requireProgress(String(old.payload) === canonical(r.items) && Number(old.expected) === revision, "operation-reused");
      else
        db.prepare("INSERT INTO chunks VALUES(?,?,?,?,?,?,?)").run(actor.sourceId, r.plan, actor.sessionId, r.upload, r.chunk, revision, canonical(r.items));
      return saveReceipt({ plan: r.plan, rev: revision, structuralRev: previous?.structuralRevision ?? 0, staged: r.chunk });
    }
    let items = r.items;
    if (r.op === "commit") {
      const chunks = db.prepare("SELECT chunk,payload,expected FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=? ORDER BY chunk").all(actor.sourceId, r.plan, actor.sessionId, r.upload);
      requireProgress(chunks.length === r.chunks && chunks.every((c, i) => c.chunk === i && c.expected === revision), "stage-incomplete");
      items = chunks.flatMap((c) => JSON.parse(String(c.payload)));
    }
    if (!previous)
      requireProgress(["start", "commit"].includes(r.op) && !!r.title && !!items, "not-found");
    else
      requireProgress(r.op !== "start", "invalid");
    const p = previous ? structuredClone(previous) : { id: r.plan, sourceId: actor.sourceId, title: r.title, sessionId: actor.sessionId, revision: 0, structuralRevision: 0, lifecycle: "active", reportedAt: now, directory: actor.directory, projectId: actor.projectId, items: [], links: [], document: { state: "unbound", checklistSynchronized: false, currentFile: "not-rechecked" } };
    for (const item of p.items)
      if (previous?.lifecycle !== "active" || item.kind !== "task" || item.status !== "blocked" || !validBlockerAnnotation(item.blocker, revision))
        delete item.blocker;
    requireProgress(p.revision < Number.MAX_SAFE_INTEGER);
    p.revision++;
    const annotate = (item, input) => {
      if (input !== undefined) {
        requireProgress(item.kind === "task" && (input === null || item.status === "blocked" && validBlockerInput(input)));
        if (input === null)
          delete item.blocker;
        else
          item.blocker = { ...input, reportedRevision: p.revision, reportedAt: now, reporterSessionId: actor.sessionId, attributedSessionId: r.attributed ?? actor.sessionId, mode: r.attributed ? "parent-relay" : "direct", validAtRevision: p.revision };
      }
      if (item.kind !== "task" || item.status !== "blocked")
        delete item.blocker;
    };
    if (coordinator) {
      p.directory = actor.directory;
      p.projectId = actor.projectId;
    }
    if (!binding)
      p.reportedAt = now;
    const structural = ["start", "revise", "commit"].includes(r.op);
    if (structural) {
      p.structuralRevision++;
      if (r.title)
        p.title = r.title;
      if (r.reopen)
        p.lifecycle = "active";
      if (items) {
        requireProgress(items.length <= LIMITS.planItems);
        const old = new Map(p.items.map((i) => [i.id, i]));
        p.items = items.map((i) => {
          const { blocker, ...fields } = i;
          const retained = old.get(i.id);
          const item = { ...fields, status: i.status ?? retained?.status ?? "pending", assigneeSessionId: i.kind === "task" ? retained?.assigneeSessionId : undefined, reporterSessionId: i.status !== undefined || !old.has(i.id) ? actor.sessionId : retained?.reporterSessionId };
          if (retained?.kind === "task" && retained.status === "blocked" && item.kind === "task" && item.status === "blocked" && retained.blocker)
            item.blocker = retained.blocker;
          if (retained?.kind === "task" && item.kind === "task" && retained.assignmentBinding)
            item.assignmentBinding = retained.assignmentBinding;
          annotate(item, blocker);
          return item;
        });
        requireProgress(validItemGraph(p.items));
        const ids = new Set(p.items.filter((i) => i.kind === "task").map((i) => i.id));
        p.links = p.links.map((l) => ({ ...l, itemIds: l.itemIds.filter((id) => ids.has(id)) })).filter((l) => l.itemIds.length > 0);
      }
    }
    let changed;
    if (r.op === "relate")
      editPlanRelation(db, previous, r, child);
    if (r.op === "change" || r.op === "finish" && r.changes) {
      const attributed = r.attributed ?? actor.sessionId;
      if (r.attributed)
        requireProgress(coordinator && r.attributed !== actor.sessionId, "assignment");
      if (!coordinator || r.attributed) {
        requireProgress(actor.verifiedSource && Boolean(source.verified), "source-unverified");
        const link = p.links.find((l) => l.sessionId === attributed);
        requireProgress(link && r.changes.every((c) => link.itemIds.includes(c.id)), "assignment");
        if (r.attributed)
          requireProgress(child?.sessionId === attributed && child.sourceId === actor.sourceId && child.verifiedSource && child.ancestry?.includes(p.sessionId), "assignment");
        else
          requireProgress(actor.ancestry?.includes(p.sessionId), "assignment");
      }
      requireProgress(new Set(r.changes.map((c) => c.id)).size === r.changes.length);
      for (const c of r.changes) {
        const item = p.items.find((i) => i.id === c.id);
        validRequest(item?.kind === "task", "change");
        item.status = c.status;
        item.reporterSessionId = actor.sessionId;
        annotate(item, c.blocker);
      }
      changed = r.changes.map((c) => c.id);
    }
    if (r.op === "link") {
      requireProgress(actor.verifiedSource && Boolean(source.verified), "source-unverified");
      requireProgress(child && child.sessionId === r.child && child.sourceId === actor.sourceId && child.verifiedSource && child.ancestry?.includes(actor.sessionId), "assignment");
      assignmentIDs(p, r.assign);
      const declared = [...r.assign];
      if (binding)
        r.assign = [...new Set([...p.links.find((l) => l.sessionId === r.child)?.itemIds ?? [], ...declared])];
      const other = p.links.filter((l) => l.sessionId !== r.child);
      requireProgress(other.every((l) => l.itemIds.every((id) => !r.assign.includes(id))), "assignment");
      p.links = [...other, ...r.assign.length ? [{ sessionId: r.child, itemIds: r.assign }] : []];
      requireProgress(p.links.length <= 64);
      for (const item of p.items) {
        if (item.assigneeSessionId === r.child)
          delete item.assigneeSessionId;
        if (r.assign.includes(item.id))
          item.assigneeSessionId = r.child;
      }
      for (const item of p.items) {
        if (!binding && (item.assignmentBinding?.childSessionId === r.child || r.assign.includes(item.id)))
          delete item.assignmentBinding;
        if (binding && declared.includes(item.id))
          item.assignmentBinding = { coordinatorSessionId: actor.sessionId, childSessionId: r.child, planId: p.id, itemId: item.id, tool: "subagent", messageId: binding.messageId, callId: binding.callId, observedAt: binding.observedAt, boundAt: now, boundRevision: p.revision, validAtRevision: p.revision };
      }
    }
    if (r.op === "finish") {
      if (r.outcome === "finished") {
        const counts = countItems(p.items);
        requireProgress(counts.total > 0 && counts.remaining === 0, "unfinished");
      }
      p.lifecycle = r.outcome;
    }
    if (r.op === "bind" || r.op === "start" && r.source) {
      requireProgress(capture && path4.isAbsolute(capture.path), "invalid");
      p.document = { ...p.document, path: capture.path, checklistSynchronized: false };
      p.boundCanonicalPath = capture.canonicalPath;
    }
    if (p.document.path && !binding && r.op !== "relate") {
      requireProgress(capture?.path === p.document.path, "binding");
      const oldHash = p.document.hash;
      p.document.state = capture.state;
      p.document.checkedAt = capture.checkedAt;
      if (capture.state === "captured") {
        requireProgress(capture.text !== undefined && capture.hash === digest(capture.text) && !!capture.canonicalPath && Buffer.byteLength(capture.text) <= LIMITS.documentBytes);
        const unchanged = oldHash === capture.hash && p.document.canonicalPath === capture.canonicalPath && p.document.captureId !== undefined;
        const captureId = unchanged ? p.document.captureId : Number(db.prepare("INSERT INTO captures(source,plan,revision,hash,text,captured_at,canonical_path) VALUES(?,?,?,?,?,?,?)").run(actor.sourceId, r.plan, p.revision, capture.hash, capture.text, capture.checkedAt, capture.canonicalPath).lastInsertRowid);
        p.document = {
          ...p.document,
          captureId,
          hash: capture.hash,
          capturedAt: unchanged ? p.document.capturedAt : capture.checkedAt,
          canonicalPath: capture.canonicalPath,
          checklistSynchronized: structural && !!items || r.op === "bind" && r.confirm === true || oldHash === capture.hash && p.document.checklistSynchronized
        };
        p.boundCanonicalPath ??= capture.canonicalPath;
      } else
        p.document.checklistSynchronized = false;
    }
    for (const item of p.items) {
      if (item.assignmentBinding) {
        item.assignmentBinding.validAtRevision = p.revision;
        if (!currentBinding(item.assignmentBinding, p, item.id))
          delete item.assignmentBinding;
      }
      if (p.lifecycle !== "active" || item.kind !== "task" || item.status !== "blocked")
        delete item.blocker;
      else if (item.blocker)
        item.blocker.validAtRevision = p.revision;
    }
    const snapshot = JSON.stringify(p);
    db.prepare("INSERT INTO plans VALUES(?,?,?,?) ON CONFLICT(source,id) DO UPDATE SET revision=excluded.revision,snapshot=excluded.snapshot").run(actor.sourceId, r.plan, p.revision, snapshot);
    db.prepare("INSERT INTO revisions VALUES(?,?,?,?,?)").run(actor.sourceId, r.plan, p.revision, snapshot, JSON.stringify(actor));
    db.prepare("INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(source,id) DO UPDATE SET actor=excluded.actor").run(actor.sourceId, actor.sessionId, JSON.stringify(actor));
    if (child)
      db.prepare("INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(source,id) DO UPDATE SET actor=excluded.actor").run(actor.sourceId, child.sessionId, JSON.stringify(child));
    const contribution = { revision: p.revision, reporterSessionId: actor.sessionId, reporterAgent: actor.agent, attributedSessionId: r.attributed ?? actor.sessionId, mode: r.attributed ? "parent-relay" : "direct", itemIds: changed ?? [], reportedAt: now };
    db.prepare("INSERT INTO contributions VALUES(?,?,?,?)").run(actor.sourceId, r.plan, p.revision, JSON.stringify(contribution));
    return saveReceipt({ plan: r.plan, rev: p.revision, structuralRev: p.structuralRevision, ...changed ? { changed } : {}, ...card ? cardFacts(p) : {} });
    function saveReceipt(receipt) {
      save(receipt);
      pruneUploads(db, actor.sourceId, r.plan, receipt.rev);
      return receipt;
    }
    function save(receipt) {
      receiptStatement.run(actor.sourceId, r.plan, r.oid, hash, JSON.stringify(receipt));
    }
  })();
}
function cardFacts(p) {
  const { done, total } = countItems(p.items);
  return { title: capText(p.title.replace(/\s+/g, " ").trim(), 80).text, ...total ? { done: `${done}/${total}` } : {} };
}
function assignmentIDs(p, ids) {
  requireProgress(new Set(ids).size === ids.length && ids.every((id) => p.items.some((i) => i.id === id && i.kind === "task")));
}

// shared/store-handoffs.ts
function afterRun2(db, readBinding, key, generation, child, disposition) {
  return transaction(db, true, () => {
    const i = reservedIntent(db, key);
    const prior = i?.request.label === undefined ? undefined : reservationObservation(db, i);
    afterRun(db, key, generation, child, disposition);
    if (!i || i.request.label !== undefined && generation !== i.generation)
      return;
    const observation = i.request.label === undefined ? undefined : reservationObservation(db, i);
    if (!child || disposition !== "returned" || !runControlInTransaction(db, i.generation) || i.request.label !== undefined && (prior?.state !== "pending" || observation?.state !== "returned" || observation.child !== child.sessionId)) {
      settleIntent(db, i, undefined, "dispatch-unconfirmed");
      return;
    }
    db.exec("SAVEPOINT run_binding");
    try {
      requireProgress(i.caller.sourceId === key.source && i.caller.sessionId === key.parent, "binding");
      const stored = db.prepare("SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?").get(i.caller.sourceId, i.caller.sessionId);
      requireProgress(typeof stored?.actor === "string", "binding");
      const actor = JSON.parse(stored.actor);
      requireProgress(actor.sourceId === i.caller.sourceId && actor.sessionId === i.caller.sessionId, "binding");
      const at = db.prepare("SELECT json_extract(payload,'$.dispatch.at') AS at FROM runs_rows WHERE id=?").get(i.dispatch);
      requireProgress(Number.isSafeInteger(at?.at), "corrupt");
      const rev = delegationRevision(db, readBinding, i);
      const receipt = applyMutation(db, readBinding, { op: "link", plan: i.request.plan, oid: i.bindOid, rev, child: child.sessionId, assign: i.request.assign }, actor, undefined, child, { generation: delegationControl(db).generation, messageId: key.message, callId: key.call, observedAt: new Date(Number(at.at)).toISOString() });
      db.exec("RELEASE run_binding");
      settleIntent(db, i, receipt);
    } catch (e) {
      db.exec("ROLLBACK TO run_binding; RELEASE run_binding");
      settleIntent(db, i, undefined, storageError(e).code);
    }
  });
}
function runControlInTransaction(db, generation) {
  const c = runControl(db);
  return c.enabled && c.generation === generation;
}
function handoff2(db, readBinding, value, actor, now = Date.now(), epoch, capture) {
  const r = parseReportRequest(value);
  requireProgress(r.op === "handoff");
  requireProgress(readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
  const result = transaction(db, true, () => {
    requireProgress(runControl(db).enabled, "disabled");
    if (r.taskUpdate) {
      const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.taskUpdate.plan) : undefined;
      requireProgress(cleanup?.state !== "deleted", "not-found");
      requireProgress(cleanup?.state !== "archived", "closed");
    }
    const old = db.prepare("SELECT plan,payload_hash,receipt FROM receipts WHERE source=? AND oid=? AND json_extract(receipt,'$._handoffChild')=? LIMIT 1").get(actor.sourceId, r.oid, actor.sessionId);
    const hash = digest(canonical({ request: r, session: actor.sessionId, source: actor.sourceId }));
    if (old) {
      requireProgress(old.payload_hash === hash, "operation-reused");
      const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, String(old.plan)) : undefined;
      requireProgress(cleanup?.state !== "deleted", "not-found");
      requireProgress(cleanup?.state !== "archived", "closed");
      requireProgress(knownHandoff(db, actor.sourceId, actor.sessionId, r.oid), "not-found");
      const claim = handoff(db, r, actor, now, epoch);
      if ("error" in claim)
        return claim;
      const { _handoffChild, ...receipt } = JSON.parse(String(old.receipt));
      return receipt;
    }
    if (!r.taskUpdate)
      return handoff(db, r, actor, now, epoch);
    requireProgress(!knownHandoff(db, actor.sourceId, actor.sessionId, r.oid), "operation-reused");
    const t = r.taskUpdate;
    requireProgress(!db.prepare("SELECT 1 FROM receipts WHERE source=? AND plan=? AND oid=?").get(actor.sourceId, t.plan, r.oid), "operation-reused");
    const previous = raw(db, actor.sourceId, t.plan);
    requireProgress(previous, "not-found");
    requireProgress(previous.sessionId !== actor.sessionId, "assignment");
    const taskReceipt = applyMutation(db, readBinding, { op: "change", oid: r.oid, ...t }, actor, capture);
    const claim = handoff(db, r, actor, now, epoch);
    if ("error" in claim)
      requireProgress(false, claim.error);
    const receipt = { ...claim, taskReceipt };
    db.prepare("UPDATE receipts SET payload_hash=?,receipt=? WHERE source=? AND plan=? AND oid=?").run(hash, JSON.stringify({ ...receipt, _handoffChild: actor.sessionId }), actor.sourceId, t.plan, r.oid);
    return receipt;
  });
  if ("error" in result)
    requireProgress(false, result.error);
  return result;
}

// shared/store-history.ts
import { createHmac, randomBytes } from "node:crypto";
var taskCursorKey = randomBytes(32);
function activityTime(value) {
  return typeof value === "string" && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function history(db, readBinding, source, id, cursor = 0, limit = LIMITS.pageSize, scopeCounts = false, afterRevision) {
  return transaction(db, false, () => {
    requireProgress(Number.isSafeInteger(cursor) && cursor >= 0 && Number.isInteger(limit) && limit > 0 && limit <= LIMITS.maxPageSize);
    requireProgress(raw(db, source, id), "not-found");
    if (afterRevision !== undefined)
      requireProgress(scopeCounts && Number.isSafeInteger(afterRevision) && afterRevision >= 0);
    const rows = afterRevision === undefined ? db.prepare("SELECT snapshot, actor=? AS user_cancel FROM revisions WHERE source=? AND plan=? ORDER BY revision LIMIT ? OFFSET ?").all(userCancelActor, source, id, limit + 1, cursor) : db.prepare("SELECT snapshot, actor=? AS user_cancel FROM revisions WHERE source=? AND plan=? AND revision>? AND revision<=? ORDER BY revision LIMIT ?").all(userCancelActor, source, id, afterRevision, afterRevision + limit, limit);
    return { ...metadata(db, readBinding), data: rows.slice(0, limit).map((r) => {
      const p = JSON.parse(String(r.snapshot));
      const attribution = r.user_cancel === 1 ? { actor: "user" } : {};
      return { revision: p.revision, structuralRevision: p.structuralRevision, lifecycle: p.lifecycle, reportedAt: p.reportedAt, ...scopeCounts ? { counts: countItems(p.items) } : {}, ...attribution };
    }), nextCursor: rows.length > limit ? String(cursor + limit) : null };
  });
}
function planActivity(db, readBinding, source, plan, through) {
  requireProgress(identifier(source) && identifier(plan) && Number.isSafeInteger(through) && through > 0);
  return transaction(db, false, () => activityRows(db, readBinding, source, plan, through));
}
function activityRows(db, readBinding, source, plan, through, first) {
  const live = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(source, plan);
  const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
  requireProgress(live && cleanup?.state !== "deleted", "not-found");
  const cleanupRev = cleanup?.generation ?? 0;
  requireProgress(graphInteger(live.revision, 1) && graphInteger(cleanupRev), "corrupt");
  requireProgress(through <= live.revision);
  const oldest = first ?? Math.max(1, through - LIMITS.pageSize + 1);
  const revisions = db.prepare(`
    SELECT r.revision, r.actor=? AS user_cancel,
      CASE WHEN length(json_extract(r.snapshot,'$.reportedAt'))=24 THEN json_extract(r.snapshot,'$.reportedAt') END AS recorded_at,
      CASE WHEN length(json_extract(r.actor,'$.sessionId'))<=80 THEN json_extract(r.actor,'$.sessionId') END AS reporter,
      json_extract(r.actor,'$.sourceId')=r.source AS matching_actor_source,
      json_extract(r.actor,'$.sessionId')=json_extract(r.snapshot,'$.sessionId') AS coordinator,
      json_extract(r.snapshot,'$.lifecycle')='cancelled' AS cancelled,
      CASE WHEN json_extract(r.snapshot,'$.id')=r.plan AND json_extract(r.snapshot,'$.sourceId')=r.source
        AND json_extract(r.snapshot,'$.revision')=r.revision THEN 1 END AS matching_snapshot,
      c.revision AS contribution_revision,
      CASE WHEN length(CAST(c.payload AS BLOB))<=? THEN c.payload END AS contribution
    FROM revisions r LEFT JOIN contributions c ON c.source=r.source AND c.plan=r.plan AND c.revision=r.revision
    WHERE r.source=? AND r.plan=? AND r.revision BETWEEN ? AND ?
    ORDER BY r.revision DESC
  `).all(userCancelActor, LIMITS.requestBytes, source, plan, oldest, through);
  requireProgress(revisions.length === through - oldest + 1, "corrupt");
  const rows = revisions.map((r, i) => {
    const revision = through - i;
    requireProgress(r.revision === revision && r.matching_snapshot === 1, "corrupt");
    if (r.user_cancel === 1 || r.contribution_revision === null) {
      requireProgress(r.contribution_revision === null && (r.user_cancel !== 1 || r.cancelled === 1) && activityTime(r.recorded_at), "corrupt");
      return { revision, reportedAt: r.recorded_at, kind: r.user_cancel === 1 ? "user" : "unavailable" };
    }
    requireProgress(typeof r.contribution === "string", "corrupt");
    const c = JSON.parse(r.contribution);
    requireProgress(graphRecord(c) && c.revision === revision && activityTime(c.reportedAt) && identifier(c.reporterSessionId) && c.reporterSessionId === r.reporter && r.matching_actor_source === 1 && identifier(c.attributedSessionId) && (c.mode === "direct" && c.reporterSessionId === c.attributedSessionId || c.mode === "parent-relay" && r.coordinator === 1 && c.reporterSessionId !== c.attributedSessionId) && Array.isArray(c.itemIds) && c.itemIds.length <= 50 && c.itemIds.every(identifier) && new Set(c.itemIds).size === c.itemIds.length, "corrupt");
    return {
      revision,
      reportedAt: c.reportedAt,
      kind: "report",
      mode: c.mode,
      reporterSessionId: c.reporterSessionId,
      attributedSessionId: c.attributedSessionId,
      itemIds: c.itemIds
    };
  });
  const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
  requireProgress(identifier(storeId), "corrupt");
  return {
    protocolVersion: VERSION,
    schemaVersion: VERSION,
    planActivity: 1,
    storeId,
    sourceBinding: { ...readBinding },
    source,
    plan,
    cleanupRev,
    rows,
    nextThrough: oldest === 1 ? null : oldest - 1
  };
}
function taskReportHistory(db, readBinding, source, plan, item, revision, cursor) {
  requireProgress(identifier(source) && identifier(plan) && identifier(item) && Number.isSafeInteger(revision) && revision > 0);
  return transaction(db, false, () => {
    const live = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(source, plan);
    requireProgress(live, "not-found");
    requireProgress(live.revision === revision, "conflict");
    const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
    requireProgress(identifier(storeId), "corrupt");
    const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    const cleanupRev = cleanup?.generation ?? 0;
    const cursorFor = (from, seed = "") => {
      const fields = [storeId, readBinding, cleanupRev, source, plan, item, revision, from, seed];
      const signature = createHmac("sha256", taskCursorKey).update(JSON.stringify(fields)).digest("hex");
      return [from, signature, ...seed ? [seed] : []].join(".");
    };
    const [position, , seed = ""] = cursor?.split(".") ?? [];
    const from = cursor === undefined ? revision : Number(position);
    requireProgress(cursor === undefined || cursor.length <= 8192 && Number.isSafeInteger(from) && from > 0 && (from < revision || from === revision && seed) && cursor === cursorFor(from, seed), "conflict");
    const lookup = db.prepare(`SELECT length(CAST(snapshot AS BLOB)) AS bytes,
      CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM revisions WHERE source=? AND plan=? AND revision=?`);
    let budget = DIGEST_LIMITS.bytes;
    let complete = false;
    const samples = [];
    let itemIndex = -1;
    if (seed) {
      const prefix = "$.items[" + seed + "]";
      const row = db.prepare(`SELECT json_extract(snapshot, ?) AS id, json_extract(snapshot, ?) AS kind,
        json_extract(snapshot, ?) AS status,
        CASE WHEN json_type(snapshot, ?) = 'object' AND length(CAST(json_extract(snapshot, ?) AS BLOB)) <= 8192
          THEN json_extract(snapshot, ?) END AS blocker FROM revisions
        WHERE source=? AND plan=? AND revision=?`).get(prefix + ".id", prefix + ".kind", prefix + ".status", prefix + ".blocker", prefix + ".blocker", prefix + ".blocker", source, plan, from);
      requireProgress(row && row.id === item && row.kind === "task" && ["pending", "working", "blocked", "done", "skipped"].includes(String(row.status)), "corrupt");
      const blocker = typeof row.blocker === "string" ? JSON.parse(row.blocker) : null;
      const reason = row.status === "blocked" && validBlockerAnnotation(blocker, from) ? blocker.reason : undefined;
      samples.push({ revision: from, status: row.status, ...reason ? { reason } : {} });
    }
    let budgetBoundary = false;
    for (let rev = from - samples.length;rev >= 1 && samples.length <= LIMITS.pageSize; rev--) {
      const row = lookup.get(budget, source, plan, rev);
      if (!row || typeof row.snapshot !== "string") {
        budgetBoundary = !!row && Number(row.bytes) > budget && Number(row.bytes) <= DIGEST_LIMITS.bytes;
        break;
      }
      budget -= Number(row.bytes);
      let snapshot;
      let raw;
      try {
        raw = JSON.parse(row.snapshot);
        snapshot = validateDigestSnapshot(raw, source, plan, rev);
      } catch {
        break;
      }
      if (!snapshot)
        break;
      itemIndex = snapshot.items.findIndex((i) => i.id === item && i.kind === "task");
      const current = snapshot.items[itemIndex];
      if (!current) {
        requireProgress(rev !== revision, "not-found");
        complete = true;
        break;
      }
      const blocker = raw.items[itemIndex].blocker;
      const reason = current.status === "blocked" && validBlockerAnnotation(blocker, rev) ? blocker.reason : undefined;
      samples.push({ revision: rev, status: current.status, ...reason ? { reason } : {} });
      if (rev === 1)
        complete = true;
    }
    requireProgress(samples.length, "corrupt");
    const identity = {
      protocolVersion: VERSION,
      schemaVersion: VERSION,
      taskHistory: 1,
      storeId,
      sourceBinding: { ...readBinding },
      cleanupRev,
      source,
      plan,
      item,
      revision,
      from
    };
    if (budgetBoundary && samples.length === 1) {
      const resume = cursorFor(from, String(itemIndex));
      return { ...identity, oldest: from, complete: false, rows: [], missingAttribution: false, nextCursor: null, resume };
    }
    const page = budgetBoundary ? samples.slice(0, -1) : samples.slice(0, LIMITS.pageSize);
    const oldest = page[page.length - 1].revision;
    const nextCursor = samples.length > page.length ? cursorFor(oldest - 1) : null;
    if (nextCursor)
      complete = false;
    const activity = activityRows(db, readBinding, source, plan, from, oldest);
    const rows = page.flatMap((sample, i) => {
      const event = activity.rows[i];
      const report = event.kind === "report" && event.itemIds.includes(item) ? { mode: event.mode, reporterSessionId: event.reporterSessionId, attributedSessionId: event.attributedSessionId } : null;
      const before = samples[i + 1]?.status ?? null;
      const added = complete && i === samples.length - 1;
      if (!report && !added && (before === null || before === sample.status))
        return [];
      return [{ ...sample, before, added, report, reportedAt: event.reportedAt }];
    });
    return { ...identity, oldest, nextCursor, complete, rows, missingAttribution: activity.rows.some((row) => row.kind === "unavailable") };
  });
}
function closedPlanInsights(db, readBinding, source, plan, revision) {
  requireProgress(identifier(source) && identifier(plan) && Number.isSafeInteger(revision) && revision > 0);
  return transaction(db, false, () => {
    const live = db.prepare("SELECT revision,json_extract(snapshot,'$.lifecycle') AS lifecycle,json_extract(snapshot,'$.id') AS id,json_extract(snapshot,'$.sourceId') AS source,json_extract(snapshot,'$.revision') AS head FROM plans WHERE source=? AND id=?").get(source, plan);
    requireProgress(live, "not-found");
    requireProgress(live.id === plan && live.source === source && live.head === live.revision, "corrupt");
    requireProgress(live.revision === revision && live.lifecycle !== "active", "conflict");
    requireProgress(["finished", "failed", "cancelled"].includes(String(live.lifecycle)), "corrupt");
    const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
    requireProgress(identifier(storeId), "corrupt");
    const lookup = db.prepare(`SELECT actor=? AS user_cancel,
      CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM revisions WHERE source=? AND plan=? AND revision=?`);
    let budget = DIGEST_LIMITS.bytes;
    let oldest = null, firstTime = null, lastReport = null;
    let next = null, nextWasReport = false;
    let blockedMs = 0, measuredInterval = false;
    const now = Date.now();
    for (let r = revision;r > 0 && revision - r < DIGEST_LIMITS.snapshots; r--) {
      const row = lookup.get(userCancelActor, budget, source, plan, r);
      if (typeof row?.snapshot !== "string")
        break;
      budget -= Buffer.byteLength(row.snapshot);
      let current;
      try {
        current = validateDigestSnapshot(JSON.parse(row.snapshot), source, plan, r);
      } catch {
        break;
      }
      if (!current || r === revision && current.lifecycle !== live.lifecycle)
        break;
      const report = row.user_cancel !== 1;
      if (!report && current.lifecycle !== "cancelled")
        break;
      const time = Date.parse(current.reportedAt);
      if (time > now || firstTime !== null && time > firstTime)
        break;
      if (report && nextWasReport && next && firstTime !== null && current.lifecycle === "active" && time < firstTime) {
        const endTasks = new Set(next.items.filter((i) => i.kind === "task").map((i) => i.id));
        const blocked = current.items.filter((i) => i.kind === "task" && i.status === "blocked" && endTasks.has(i.id));
        blockedMs += blocked.length * (firstTime - time);
        measuredInterval = true;
      }
      if (report)
        lastReport ??= time;
      oldest = r;
      firstTime = time;
      next = current;
      nextWasReport = report;
    }
    const span = oldest === 1 && lastReport !== null && firstTime !== null ? lastReport - firstTime : null;
    return {
      protocolVersion: VERSION,
      schemaVersion: VERSION,
      planInsights: 1,
      storeId,
      sourceBinding: { ...readBinding },
      source,
      plan,
      revision,
      cleanupRev: cleanup?.generation ?? 0,
      oldest,
      spanMs: span !== null && span > 0 && Number.isSafeInteger(span) ? span : null,
      blockedMs: measuredInterval && Number.isSafeInteger(blockedMs) ? blockedMs : null
    };
  });
}
function changeDigest(db, readBinding, request) {
  const { source, plan, to, after, cleanupRev } = request;
  requireProgress(Number.isSafeInteger(to) && to > 0 && (after === undefined || Number.isSafeInteger(after) && after > 0 && after <= to) && Number.isSafeInteger(cleanupRev) && cleanupRev >= 0);
  return transaction(db, false, () => {
    const storeId = String(db.prepare("SELECT store_id FROM meta WHERE singleton=1").get().store_id);
    requireProgress(storeId === request.storeId, "conflict");
    const live = db.prepare("SELECT revision,json_extract(snapshot,'$.lifecycle') AS lifecycle,json_extract(snapshot,'$.id') AS id,json_extract(snapshot,'$.sourceId') AS sourceId,json_extract(snapshot,'$.revision') AS snapshotRevision FROM plans WHERE source=? AND id=?").get(source, plan);
    requireProgress(live, "not-found");
    requireProgress(live.id === plan && live.sourceId === source && live.snapshotRevision === live.revision && Number.isSafeInteger(live.revision) && Number(live.revision) > 0 && ["active", "finished", "cancelled", "failed"].includes(String(live.lifecycle)), "corrupt");
    const state = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    requireProgress(state?.state !== "deleted", "not-found");
    const cleanup = { state: state?.state ?? "visible", revision: Number(state?.generation ?? 0) };
    requireProgress(cleanup.revision === cleanupRev, "conflict");
    requireProgress(to <= Number(live.revision));
    const result = {
      protocolVersion: 2,
      schemaVersion: 2,
      storeId,
      sourceBinding: { ...readBinding },
      source,
      plan,
      cleanup,
      interval: { after: after ?? null, to, targetLifecycle: null, targetReportedAt: null, latestRevision: Number(live.revision), currentLifecycle: live.lifecycle, coverageStart: null, coverageEnd: null, coverageStartReportedAt: null, coverageEndReportedAt: null },
      availability: "target-unavailable",
      complete: false,
      reasons: [],
      validTarget: false,
      counts: { before: null, after: null, scope: null },
      summary: { unit: "transitions", events: emptyEvents() },
      tasks: [],
      details: { omittedTasks: false, omittedTaskCount: 0, truncated: false },
      work: { intervalSnapshots: 0, baselineLookups: 0, inputBytes: 0 }
    };
    const reason = (r) => {
      if (!result.reasons.includes(r))
        result.reasons.push(r);
    };
    const load = (revision, baseline = false) => {
      if (baseline)
        result.work.baselineLookups++;
      else
        result.work.intervalSnapshots++;
      const remaining = DIGEST_LIMITS.bytes - result.work.inputBytes;
      const row = db.prepare("SELECT length(CAST(snapshot AS BLOB)) AS bytes,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot ELSE NULL END AS snapshot FROM revisions WHERE source=? AND plan=? AND revision=?").get(remaining, source, plan, revision);
      if (!row) {
        reason("missing-snapshot");
        return null;
      }
      if (Number(row.bytes) > remaining) {
        reason("byte-bound");
        return null;
      }
      result.work.inputBytes += Number(row.bytes);
      let p = null;
      try {
        p = validateDigestSnapshot(JSON.parse(String(row.snapshot)), source, plan, revision);
      } catch {}
      if (!p)
        reason("invalid-snapshot");
      return p;
    };
    const target = load(to);
    if (!target)
      return result;
    result.validTarget = true;
    result.interval.targetLifecycle = target.lifecycle;
    result.interval.targetReportedAt = target.reportedAt;
    result.interval.coverageStart = result.interval.coverageEnd = to;
    result.interval.coverageStartReportedAt = result.interval.coverageEndReportedAt = target.reportedAt;
    result.counts.after = countItems(target.items);
    if (after === undefined) {
      result.availability = "initial";
      result.complete = true;
      return result;
    }
    const baseline = after === to ? target : load(after, true);
    result.availability = baseline ? "comparison" : "baseline-unavailable";
    if (baseline)
      result.counts = endpointCounts(baseline, target);
    let newer = target;
    while (newer.revision > after) {
      if (result.work.intervalSnapshots >= DIGEST_LIMITS.snapshots) {
        reason("revision-bound");
        break;
      }
      const expected = newer.revision - 1;
      let older;
      if (expected === after) {
        result.work.intervalSnapshots++;
        older = baseline;
      } else
        older = load(expected);
      if (!older) {
        if (expected !== after)
          reason("gap");
        break;
      }
      if (older.reportedAt > newer.reportedAt || older.structuralRevision > newer.structuralRevision || newer.structuralRevision - older.structuralRevision > 1) {
        reason("invalid-snapshot");
        break;
      }
      aggregatePair(result, older, newer, target);
      newer = older;
      result.interval.coverageStart = older.revision;
      result.interval.coverageStartReportedAt = older.reportedAt;
    }
    result.complete = !!baseline && newer.revision === after;
    return capDigest(result);
  });
}

// shared/store-lists.ts
function recordedDirectorySpelling(value) {
  return windows ? value.replaceAll("\\", "/").replace(/^[a-z]:/i, (drive) => drive.toUpperCase()) : value;
}
function directoryFilter(value) {
  return value === undefined ? undefined : recordedDirectorySpelling(value);
}
function directoryExpression(expression, native) {
  if (!native)
    return expression;
  const separators = `replace(${expression},char(92),'/')`;
  return `(CASE WHEN substr(${expression},1,1) GLOB '[A-Za-z]' AND substr(${expression},2,1)=':' THEN upper(substr(${expression},1,1))||substr(${separators},2) ELSE ${separators} END)`;
}
function directoryMatch(native = windows) {
  const session = (id) => `s.source=plans.source AND s.id=${id} AND ${directoryExpression("json_extract(s.actor,'$.directory')", native)} IN (?,?)`;
  return `(${directoryExpression("json_extract(plans.snapshot,'$.directory')", native)} IN (?,?)
  OR EXISTS(SELECT 1 FROM sessions s WHERE ${session("json_extract(plans.snapshot,'$.sessionId')")})
  OR EXISTS(SELECT 1 FROM json_each(plans.snapshot,'$.links') j CROSS JOIN sessions s WHERE ${session("json_extract(j.value,'$.sessionId')")})
  OR EXISTS(SELECT 1 FROM contributions c CROSS JOIN sessions s WHERE c.source=plans.source AND c.plan=plans.id AND ${session("json_extract(c.payload,'$.attributedSessionId')")}))`;
}
function directoryMatchParameters(first, second) {
  return Array.from({ length: 4 }, () => [first, second]).flat();
}
var OPEN_SPEC_CANDIDATE_LIMITS = { pageSize: LIMITS.maxPageSize, firstPassPages: 4, secondPassPages: 10 };
function mentionCandidates(db, readBinding, directory, alive = () => true) {
  requireProgress(directory === null || typeof directory === "string" && directory.length <= 4096 && !directory.includes("\x00"));
  const started = performance.now();
  return transaction(db, false, () => {
    const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
    requireProgress(typeof storeId === "string" && storeId.length > 0, "corrupt");
    const r = { storeId, binding: { ...readBinding }, candidates: [], limited: false, work: { planSlots: 0, sessionSlots: 0, inputBytes: 0 } };
    const checkpoint = () => {
      requireProgress(alive(), "storage");
      if (performance.now() - started >= 500) {
        r.limited = true;
        return false;
      }
      return true;
    };
    const normalized = directoryFilter(directory ?? undefined), projects = new Set;
    let sessionsComplete = false, projectUnknown = false;
    if (normalized !== undefined && readBinding.verified && readBinding.sourceId) {
      let after = "";
      const next = db.prepare("SELECT id,length(CAST(actor AS BLOB)) AS bytes,CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id>? ORDER BY id LIMIT 1");
      while (r.work.sessionSlots < 512 && checkpoint()) {
        const row = next.get(readBinding.sourceId, after);
        if (!row) {
          sessionsComplete = true;
          break;
        }
        r.work.sessionSlots++;
        after = String(row.id);
        if (typeof row.actor !== "string" || r.work.inputBytes + Number(row.bytes) > 16 * 1024 * 1024) {
          r.limited = true;
          break;
        }
        r.work.inputBytes += Number(row.bytes);
        let a;
        try {
          a = JSON.parse(row.actor);
        } catch {
          throw new ProgressError("corrupt");
        }
        requireProgress(a.sourceId === readBinding.sourceId && a.sessionId === row.id && typeof a.directory === "string", "corrupt");
        if (directoryFilter(a.directory) === normalized) {
          if (typeof a.projectId === "string" && a.projectId.length > 0 && a.projectId.length <= 4096)
            projects.add(a.projectId);
          else
            projectUnknown = true;
        }
      }
      if (!sessionsComplete)
        r.limited = true;
    }
    const project = sessionsComplete && !projectUnknown && projects.size === 1 ? [...projects][0] : undefined;
    let source = "", id = "";
    const installed = cleanupInstalled(db);
    const next = db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE (source,id)>(?,?) ORDER BY source,id LIMIT 1");
    const snapshot = db.prepare("SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?");
    let exhausted = false;
    while (r.work.planSlots < 512 && checkpoint()) {
      const row = next.get(source, id);
      if (!row) {
        exhausted = true;
        break;
      }
      r.work.planSlots++;
      source = String(row.source);
      id = String(row.id);
      requireProgress(identifier(source) && identifier(id), "corrupt");
      const state = installed ? cleanupState(db, source, id) : undefined;
      if (state && state.state !== "visible")
        continue;
      const bytes = Number(row.bytes);
      if (bytes > 1024 * 1024) {
        r.limited = true;
        continue;
      }
      if (r.work.inputBytes + bytes > 16 * 1024 * 1024) {
        r.limited = true;
        break;
      }
      const text = snapshot.get(Math.min(1024 * 1024, 16 * 1024 * 1024 - r.work.inputBytes), source, id)?.snapshot;
      requireProgress(typeof text === "string", "corrupt");
      r.work.inputBytes += bytes;
      let p;
      try {
        p = JSON.parse(text);
      } catch {
        throw new ProgressError("corrupt");
      }
      if (!validateDigestSnapshot(p, source, id, Number(row.revision)) || typeof p.title !== "string" || !p.title.trim() || p.title.length > 256 || typeof p.directory !== "string" || p.directory.length > 4096 || !Array.isArray(p.links) || p.links.length > 64) {
        r.limited = true;
        continue;
      }
      const verified = db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified === 1;
      const locality = normalized !== undefined && directoryFilter(p.directory) === normalized ? 0 : project && verified && source === readBinding.sourceId && p.projectId === project ? 1 : 2;
      r.candidates.push({ plan: summary(db, p), verified, locality });
    }
    r.limited ||= !exhausted;
    return r;
  });
}
function list(db, readBinding, options = {}) {
  return transaction(db, false, () => {
    const limit = options.limit ?? LIMITS.pageSize;
    const cursor = options.cursor ?? 0;
    requireProgress(options.archived === undefined || options.archived === "exclude" || options.archived === "only");
    const installed = cleanupInstalled(db);
    const cleanupWhere = installed ? ` AND ${options.archived === "only" ? "" : "NOT "}EXISTS(SELECT 1 FROM cleanup_state cs WHERE cs.source=plans.source AND cs.plan=plans.id AND cs.state='archived')` : options.archived === "only" ? " AND 0" : "";
    requireProgress(Number.isSafeInteger(cursor) && cursor >= 0 && Number.isInteger(limit) && limit > 0 && limit <= LIMITS.maxPageSize);
    const where = ["(? IS NULL OR source=?)", `(? IS NULL OR json_extract(snapshot,'$.sessionId')=? OR EXISTS(SELECT 1 FROM json_each(plans.snapshot,'$.links') j WHERE json_extract(j.value,'$.sessionId')=?) OR EXISTS(SELECT 1 FROM contributions c WHERE c.source=plans.source AND c.plan=plans.id AND json_extract(c.payload,'$.attributedSessionId')=?))`, `(? IS NULL OR ${directoryMatch()})`].join(" AND ");
    const directory = directoryFilter(options.directory) ?? null;
    const rows = db.prepare(`SELECT snapshot FROM plans WHERE ${where}${cleanupWhere} ORDER BY source,id LIMIT ? OFFSET ?`).all(options.source ?? null, options.source ?? null, options.session ?? null, options.session ?? null, options.session ?? null, options.session ?? null, directory, ...directoryMatchParameters(directory, directory), limit + 1, cursor);
    const binding = readBinding;
    const childRollup = options.childPlans && binding.verified && binding.sourceId && db.prepare("SELECT verified FROM sources WHERE id=?").get(binding.sourceId)?.verified === 1 ? childPlanRollups(db, binding.sourceId) : null;
    const data = rows.slice(0, limit).map((r) => {
      const plan = summary(db, JSON.parse(String(r.snapshot)));
      const childPlans = plan.sourceId === binding.sourceId ? childRollup?.(plan.id) : undefined;
      return childPlans ? { ...plan, childPlans } : plan;
    });
    return { ...metadata(db, readBinding), data, nextCursor: rows.length > limit ? String(cursor + limit) : null };
  });
}
function openSpecCandidates(db, readBinding, r) {
  return transaction(db, false, () => {
    const { pageSize, firstPassPages, secondPassPages } = r;
    requireProgress(Number.isInteger(pageSize) && pageSize > 0 && pageSize <= OPEN_SPEC_CANDIDATE_LIMITS.pageSize && Number.isInteger(firstPassPages) && firstPassPages >= 0 && firstPassPages <= OPEN_SPEC_CANDIDATE_LIMITS.firstPassPages && Number.isInteger(secondPassPages) && secondPassPages >= 0 && secondPassPages <= OPEN_SPEC_CANDIDATE_LIMITS.secondPassPages);
    requireProgress(matchesReadBinding(readBinding, r.binding) && db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id === r.storeId, "binding");
    const { sourceId, verified } = r.binding;
    requireProgress(verified && sourceId !== null && db.prepare("SELECT verified FROM sources WHERE id=?").get(sourceId)?.verified === 1, "source-unverified");
    const installed = cleanupInstalled(db);
    const first = recordedDirectorySpelling(r.directories[0]);
    const second = directoryFilter(r.directories[1]) ?? first;
    const candidates = [];
    const seen = new Set;
    let limited = false, failed = false, readPage = false;
    for (const local of [true, false]) {
      const pages = local ? firstPassPages : secondPassPages;
      for (const archived of [false, true]) {
        if (!installed && archived)
          continue;
        try {
          if (!pages) {
            if (!local)
              limited = true;
            continue;
          }
          const cleanupJoin = installed ? " LEFT JOIN cleanup_state cs ON cs.source=plans.source AND cs.plan=plans.id" : "";
          const membership = installed ? archived ? " AND cs.state='archived'" : " AND (cs.state IS NULL OR cs.state='visible')" : "";
          const statement = db.prepare(`SELECT plans.id, plans.revision,
            json_extract(plans.snapshot,'$.title') AS title,
            json_extract(plans.snapshot,'$.reportedAt') AS reported_at,
            json_extract(plans.snapshot,'$.lifecycle') AS lifecycle,
            json_extract(plans.snapshot,'$.document.canonicalPath') AS canonical_path,
            json_extract(plans.snapshot,'$.document.captureId') AS capture_id,
            json_extract(plans.snapshot,'$.boundCanonicalPath') AS bound_path,
            ${installed ? "cs.state, cs.generation" : "NULL AS state, NULL AS generation"}
            FROM plans${cleanupJoin} WHERE plans.source=?${membership}${local ? ` AND ${directoryMatch()}` : ""}
            ORDER BY plans.id LIMIT ? OFFSET ?`);
          for (let page = 0;page < pages; page++) {
            const rows = statement.all(sourceId, ...local ? directoryMatchParameters(first, second) : [], pageSize + 1, page * pageSize);
            for (const row of rows.slice(0, pageSize)) {
              const { id, revision, title, reported_at: reportedAt, lifecycle, canonical_path: canonicalPath } = row;
              requireProgress(typeof id === "string" && typeof revision === "number", "corrupt");
              if (seen.has(id))
                continue;
              if (!row.capture_id || typeof canonicalPath !== "string" || !canonicalPath || row.bound_path !== canonicalPath)
                continue;
              requireProgress(typeof title === "string" && typeof reportedAt === "string" && (lifecycle === "active" || lifecycle === "finished" || lifecycle === "failed" || lifecycle === "cancelled"), "corrupt");
              seen.add(id);
              const cleanup = row.state == null ? undefined : { state: archived ? "archived" : "visible", revision: Number(row.generation) };
              candidates.push({ id, sourceId, revision, title, reportedAt, lifecycle, canonicalPath, cleanup });
            }
            readPage = true;
            if (rows.length <= pageSize)
              break;
            if (!local && page === pages - 1)
              limited = true;
          }
        } catch (error) {
          if (!readPage)
            throw error;
          failed = true;
        }
      }
    }
    return { candidates, limited, failed };
  });
}
function currentOpenSpecCandidates(db, candidates) {
  return transaction(db, false, () => {
    const installed = cleanupInstalled(db);
    const revision = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?");
    const current = new Set;
    for (const p of candidates) {
      const row = revision.get(p.sourceId, p.id);
      const cleanup = installed ? cleanupState(db, p.sourceId, p.id) : undefined;
      if (row?.revision === p.revision && cleanup?.state !== "deleted" && (cleanup?.generation ?? 0) === (p.cleanup?.revision ?? 0))
        current.add(p.id);
    }
    return current;
  });
}

// shared/store-open.ts
import { randomUUID as randomUUID4 } from "node:crypto";
import { chmodSync, closeSync as closeSync3, fstatSync, lstatSync as lstatSync4, openSync as openSync3, realpathSync as realpathSync4 } from "node:fs";
import path5 from "node:path";
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";
import { pathToFileURL } from "node:url";
var SCHEMA = `
CREATE TABLE meta(singleton INTEGER PRIMARY KEY CHECK(singleton=1), store_id TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL CHECK(enabled IN(0,1)), product TEXT NOT NULL CHECK(product='openchamber-agent-progress'));
CREATE TABLE sources(id TEXT PRIMARY KEY, config_root TEXT NOT NULL, data_root TEXT NOT NULL, verified INTEGER NOT NULL CHECK(verified IN(0,1)), UNIQUE(config_root,data_root));
CREATE TABLE plans(source TEXT NOT NULL REFERENCES sources(id), id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), PRIMARY KEY(source,id));
CREATE TABLE revisions(source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), actor TEXT NOT NULL CHECK(json_valid(actor)), PRIMARY KEY(source,plan,revision), FOREIGN KEY(source,plan) REFERENCES plans(source,id));
CREATE TABLE receipts(source TEXT NOT NULL REFERENCES sources(id), plan TEXT NOT NULL, oid TEXT NOT NULL, payload_hash TEXT NOT NULL, receipt TEXT NOT NULL CHECK(json_valid(receipt)), PRIMARY KEY(source,plan,oid));
CREATE TABLE sessions(source TEXT NOT NULL REFERENCES sources(id), id TEXT NOT NULL, actor TEXT NOT NULL CHECK(json_valid(actor)), PRIMARY KEY(source,id));
CREATE TABLE chunks(source TEXT NOT NULL REFERENCES sources(id), plan TEXT NOT NULL, owner TEXT NOT NULL, upload TEXT NOT NULL, chunk INTEGER NOT NULL CHECK(chunk>=0 AND chunk<32), expected INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(source,plan,owner,upload,chunk));
CREATE TABLE captures(id INTEGER PRIMARY KEY, source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL, hash TEXT NOT NULL, text TEXT NOT NULL, captured_at TEXT NOT NULL, canonical_path TEXT NOT NULL);
CREATE TABLE contributions(source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(source,plan,revision), FOREIGN KEY(source,plan,revision) REFERENCES revisions(source,plan,revision));
PRAGMA user_version=2;`;
var freshStoreToken = Symbol("fresh-store-initialization");
var storeObject = (s) => [s.dev, s.ino, s.birthtimeNs].join(":");
var MIN_DATABASE_BYTES = 512n;
function needsStoreObject(stat, directory) {
  requireProgress((directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n) && (!windows || stat.ino !== 0n) && (windows || stat.uid === BigInt(process.getuid?.() ?? -1) && (stat.mode & 0o777n) === (directory ? 0o700n : 0o600n)), "binding");
}
function windowsStoreIdentity(file, stat, optional = false) {
  const canonical = windowsPath(file, optional);
  if (optional || canonical !== file) {
    const fresh = lstatSync4(canonical, { bigint: true });
    if (optional)
      needsStoreObject(fresh, false);
    requireProgress(storeObject(fresh) === storeObject(stat), "binding");
  }
}
function hasDatabaseHeader(file) {
  const address = pathToFileURL(file);
  address.searchParams.set("immutable", "1");
  let probe;
  try {
    probe = new DatabaseSync2(address, { readOnly: true });
    probe.prepare("PRAGMA user_version").get();
    return true;
  } catch (e) {
    const { errcode, message = "" } = e;
    if (errcode === 26 || /not a database/i.test(message))
      return false;
    if (errcode === 11 || /malformed/i.test(message))
      return true;
    throw e;
  } finally {
    probe?.close();
  }
}
function admitStoreFilesystem(file, allowMissing = false) {
  try {
    if (windows)
      file = windowsPath(file, true);
    requireProgress(path5.isAbsolute(file), "binding");
    const directory = path5.dirname(file), parent = lstatSync4(directory, { bigint: true });
    needsStoreObject(parent, true);
    if (windows)
      windowsStoreIdentity(directory, parent);
    else
      requireProgress(realpathSync4(directory) === directory, "binding");
    const database = lstatSync4(file, { bigint: true, throwIfNoEntry: false });
    requireProgress(database || allowMissing, "not-found");
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const sidecar = file + suffix, stat = lstatSync4(sidecar, { bigint: true, throwIfNoEntry: false });
      if (!stat)
        continue;
      needsStoreObject(stat, false);
      if (windows)
        withOptionalSqliteSidecar(file, sidecar, () => windowsStoreIdentity(sidecar, stat, true), () => windowsStoreIdentity(directory, parent));
    }
    if (!database)
      return { file, identity: null };
    needsStoreObject(database, false);
    const identity = storeObject(database);
    const sound = database.size >= MIN_DATABASE_BYTES && hasDatabaseHeader(file);
    const checked = lstatSync4(file, { bigint: true });
    needsStoreObject(checked, false);
    requireProgress(storeObject(checked) === identity, "binding");
    requireProgress(sound, "corrupt");
    return { file, identity: `${storeObject(parent)}/${identity}` };
  } catch (e) {
    throw e instanceof PlatformError ? e : storageError(e);
  }
}
function openStore(file, options, fresh) {
  let db, filesystemIdentity = null;
  try {
    if (fresh) {
      requirePlatformWriteBoundary();
      requireProgress(fresh.token === freshStoreToken && storeObject(lstatSync4(file, { bigint: true })) === fresh.object, "binding");
      const directory = path5.dirname(file);
      needsStoreObject(lstatSync4(directory, { bigint: true }), true);
      if (!windows)
        requireProgress(realpathSync4(directory) === directory, "binding");
    } else {
      const admission = admitStoreFilesystem(file, options.create === true && !options.readOnly);
      file = admission.file;
      filesystemIdentity = admission.identity;
    }
    const existed = !!fresh || filesystemIdentity !== null;
    db = new DatabaseSync2(file, { readOnly: options.readOnly ?? false });
    if (fresh)
      requireProgress(storeObject(lstatSync4(file, { bigint: true })) === fresh.object, "binding");
    else if (existed) {
      const opened = lstatSync4(file, { bigint: true });
      needsStoreObject(opened, false);
      requireProgress(`${storeObject(lstatSync4(path5.dirname(file), { bigint: true }))}/${storeObject(opened)}` === filesystemIdentity, "binding");
    }
    if (!existed) {
      if (windows)
        requireProgress(privatePaths([file]), "binding");
      else
        chmodSync(file, 384);
    }
    db.exec(`PRAGMA busy_timeout=${Math.max(0, Math.min(5000, options.busyMs ?? 1000))}; PRAGMA foreign_keys=ON;`);
    const version = Number(db.prepare("PRAGMA user_version").get().user_version);
    if (!existed || fresh) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.exec(SCHEMA);
        db.prepare("INSERT INTO meta VALUES(1,?,?,'openchamber-agent-progress')").run(fresh?.storeId ?? randomUUID4(), fresh ? 0 : 1);
        installReceiptIndex(db);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    } else
      requireProgress(version === VERSION, "schema");
    requireProgress(db.prepare("PRAGMA table_info(meta)").all().some((r) => r.name === "product"), "corrupt");
    requireProgress(db.prepare("SELECT product FROM meta WHERE singleton=1").get()?.product === "openchamber-agent-progress", "corrupt");
    transaction(db, false, () => receiptIndexInstalled(db));
    return { db, file, filesystemIdentity };
  } catch (e) {
    db?.close();
    if (e instanceof PlatformError)
      throw e;
    throw storageError(e);
  }
}
function createFresh(file, options, open) {
  requirePlatformWriteBoundary();
  requirePlatformStoreFence(file);
  requireProgress(identifier(options.storeId) && typeof options.validate === "function", "binding");
  const parent = path5.dirname(file), sidecars = SQLITE_SIDECAR_SUFFIXES.map((s) => file + s);
  const directory = (() => {
    options.validate();
    requireProgress(path5.isAbsolute(file) && path5.resolve(file) === file && path5.basename(file) === "progress.sqlite", "binding");
    if (windows)
      requireProgress(windowsPaths([parent, file, ...sidecars], true, file).every((p, i) => p === [parent, file, ...sidecars][i]), "binding");
    else
      requireProgress(realpathSync4(parent) === parent, "binding");
    const stat = lstatSync4(parent, { bigint: true });
    requireProgress(stat.isDirectory() && !stat.isSymbolicLink() && privatePaths([parent]), "binding");
    requireProgress(![file, ...sidecars].some((p) => lstatSync4(p, { throwIfNoEntry: false })), "binding");
    return storeObject(stat);
  })();
  requirePlatformWriteBoundary(STEP_HEADROOM_MS);
  const fd = openSync3(file, "wx", 384);
  const reserved = (() => {
    try {
      return storeObject(fstatSync(fd, { bigint: true }));
    } finally {
      closeSync3(fd);
    }
  })();
  if (windows)
    windowsPaths([parent, file, ...sidecars], true, file);
  const stat = lstatSync4(file, { bigint: true });
  requireProgress(storeObject(lstatSync4(parent, { bigint: true })) === directory && storeObject(stat) === reserved && stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n && stat.size === 0n && privatePaths([parent, file]) && !sidecars.some((p) => lstatSync4(p, { throwIfNoEntry: false })), "binding");
  requirePlatformWriteBoundary();
  const store = open({ token: freshStoreToken, storeId: options.storeId, object: reserved });
  try {
    syncDirectory(parent);
    return store;
  } catch (e) {
    store.close();
    throw e;
  }
}

// shared/store-reads.ts
function planRelations(db, readBinding, r) {
  return transaction(db, false, () => {
    requireProgress(identifier(r.source) && identifier(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    requireProgress(matchesReadBinding(readBinding, r.binding) && db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id === r.storeId, "conflict");
    const row = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(r.source, r.plan);
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress(row && state?.state !== "deleted", "not-found");
    requireProgress(row.revision === r.revision && (state?.generation ?? 0) === r.cleanupRev, "conflict");
    return relationsAt(db, readBinding, r);
  });
}
function relationsAt(db, readBinding, { source, plan, revision, cleanupRev }) {
  if (!readBinding.verified || db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified !== 1)
    return null;
  return projectPlanRelations(db, { source, plan, revision, cleanupRev });
}
function planGraph(db, readBinding, r) {
  return transaction(db, false, () => {
    requireProgress(identifier(r.storeId) && identifier(r.source) && identifier(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    requireProgress(r.binding && r.binding.sourceId === readBinding.sourceId && r.binding.verified === readBinding.verified, "conflict");
    const meta = db.prepare("SELECT CASE WHEN length(store_id)<=80 THEN store_id END AS store_id FROM meta WHERE singleton=1").get();
    requireProgress(meta?.store_id === r.storeId, "conflict");
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress(state?.state !== "deleted", "not-found");
    const row = db.prepare("SELECT revision, CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?").get(GRAPH_LIMITS.inputBytes, r.source, r.plan);
    requireProgress(row, "not-found");
    graphCheck(typeof row.snapshot === "string");
    let p;
    try {
      p = JSON.parse(row.snapshot);
    } catch {
      throw new ProgressError("corrupt");
    }
    graphCheck(graphRecord(p) && p.id === r.plan && p.sourceId === r.source && p.revision === row.revision);
    graphCheck(graphInteger(p.revision, 1) && graphInteger(p.structuralRevision, 1) && p.structuralRevision <= p.revision);
    const generation = state?.generation ?? 0;
    graphCheck(graphInteger(generation) && (!state || state.state === "visible" || state.state === "archived"));
    requireProgress(p.revision === r.revision && generation === r.cleanupRev, "conflict");
    const items = graphItems(p.items);
    return {
      protocolVersion: 2,
      schemaVersion: 2,
      planGraph: 1,
      storeId: r.storeId,
      sourceBinding: { ...readBinding },
      source: r.source,
      plan: r.plan,
      revision: p.revision,
      structuralRevision: p.structuralRevision,
      cleanup: { state: state?.state === "archived" ? "archived" : "visible", revision: generation },
      complete: true,
      itemCount: items.length,
      items
    };
  });
}
function detailPage(db, readBinding, source, id, page, snapshotBytes, relations = false) {
  return transaction(db, false, () => {
    if (snapshotBytes !== undefined) {
      const row = db.prepare("SELECT length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id=?").get(source, id);
      requireProgress(row, "not-found");
      requireProgress(Number(row.bytes) <= snapshotBytes, "storage");
    }
    requireProgress(Number.isSafeInteger(page) && page >= 0);
    const p = raw(db, source, id);
    requireProgress(p, "not-found");
    const start = page * LIMITS.pageSize;
    const rows = snapshotBytes === undefined ? db.prepare("SELECT payload FROM contributions WHERE source=? AND plan=? ORDER BY revision LIMIT ? OFFSET ?").all(source, id, LIMITS.pageSize + 1, start) : db.prepare(`
          SELECT r.revision, r.actor=? AS user_cancel, c.revision AS contribution_revision,
            CASE WHEN length(CAST(c.payload AS BLOB))<=16384 THEN c.payload END AS payload
          FROM revisions r LEFT JOIN contributions c ON c.source=r.source AND c.plan=r.plan AND c.revision=r.revision
          WHERE r.source=? AND r.plan=? AND r.revision>? ORDER BY r.revision LIMIT ?
        `).all(userCancelActor, source, id, start, LIMITS.pageSize + 1);
    if (snapshotBytes !== undefined)
      for (const [i, r] of rows.entries()) {
        requireProgress(r.revision === start + i + 1, "conflict");
        if (r.user_cancel === 1)
          requireProgress(r.contribution_revision === null, "conflict");
        else {
          requireProgress(r.contribution_revision !== null, "conflict");
          requireProgress(typeof r.payload === "string", "storage");
        }
      }
    const contributions = [], userCancelRevisions = [];
    for (const r of rows.slice(0, LIMITS.pageSize)) {
      if (r.user_cancel === 1)
        userCancelRevisions.push(Number(r.revision));
      else
        contributions.push(JSON.parse(String(r.payload)));
    }
    const plan = summary(db, p);
    const pageItems = p.items.slice(start, start + LIMITS.pageSize);
    const origins = snapshotBytes === undefined ? discoveryOrigins(db, source, id, pageItems.map((i) => i.id)) : new Map;
    return {
      ...metadata(db, readBinding),
      ...snapshotBytes === undefined ? {} : { assembly: { itemCount: p.items.length, userCancelRevisions } },
      plan,
      links: p.links,
      ...relations && page === 0 ? { planRelations: relationsAt(db, readBinding, { source, plan: id, revision: p.revision, cleanupRev: plan.cleanup?.revision ?? 0 }) } : {},
      items: { data: pageItems.map((i) => {
        const { blocker, ...base } = i;
        const origin = origins.get(i.id);
        const item = origin ? { ...base, discoveredFrom: origin } : base;
        return p.lifecycle === "active" && i.kind === "task" && i.status === "blocked" && validBlockerAnnotation(blocker, p.revision) ? { ...item, blocker } : item;
      }), nextCursor: p.items.length > start + LIMITS.pageSize ? String(page + 1) : null },
      contributions: { data: contributions, nextCursor: rows.length > LIMITS.pageSize ? String(page + 1) : null }
    };
  });
}
function document(db, readBinding, source, id, cursor = 0, captureId) {
  return transaction(db, false, () => {
    requireProgress(Number.isSafeInteger(cursor) && cursor >= 0);
    const p = raw(db, source, id);
    requireProgress(p, "not-found");
    if (captureId !== undefined)
      requireProgress(Number.isSafeInteger(captureId) && captureId > 0);
    const chosen = captureId ?? p.document.captureId;
    const capture = chosen === undefined ? undefined : db.prepare("SELECT * FROM captures WHERE id=? AND source=? AND plan=?").get(chosen, source, id);
    if (captureId !== undefined)
      requireProgress(capture, "not-found");
    const historical = capture && chosen !== p.document.captureId;
    const envelope = metadata(db, readBinding);
    if (historical)
      envelope.diagnostics.push("historical-capture");
    const document = historical ? { state: "captured", path: String(capture.canonical_path), canonicalPath: String(capture.canonical_path), captureId: Number(capture.id), hash: String(capture.hash), capturedAt: String(capture.captured_at), checklistSynchronized: false, currentFile: "not-rechecked" } : p.document;
    const chars = capture ? Array.from(String(capture.text)) : null;
    return { ...envelope, document, text: chars ? chars.slice(cursor, cursor + 16384).join("") : null, nextCursor: chars && chars.length > cursor + 16384 ? String(cursor + 16384) : null };
  });
}

// shared/store.ts
class Store {
  db;
  file;
  filesystemIdentity;
  readOnly;
  readBinding = { sourceId: null, verified: false };
  constructor(file, options = {}, fresh) {
    this.readOnly = options.readOnly ?? false;
    const opened = openStore(file, options, fresh);
    this.db = opened.db;
    this.file = opened.file;
    this.filesystemIdentity = opened.filesystemIdentity;
  }
  static createFresh(file, options) {
    return createFresh(file, options, (fresh) => new Store(file, {}, fresh));
  }
  close() {
    this.db.close();
  }
  installSubagentRuns() {
    return this.transaction(true, () => {
      installReceiptIndex(this.db);
      installRuns(this.db);
    });
  }
  subagentRunsAvailable() {
    return this.transaction(false, () => runsInstalled(this.db));
  }
  subagentRunStorage() {
    return this.transaction(false, () => runStorageCompatibility(this.db));
  }
  runControl() {
    return this.transaction(false, () => runControl(this.db));
  }
  beginRunObservation() {
    return this.transaction(true, () => beginObservation(this.db));
  }
  runObservationEpoch() {
    return this.transaction(false, () => observationEpoch(this.db));
  }
  runObservationInterrupted(epoch) {
    return this.transaction(false, () => observationInterrupted(this.db, epoch));
  }
  runCaptureUnavailable() {
    return this.transaction(true, () => runCaptureUnavailable(this.db));
  }
  beforeRun(key, actor, tool, input, at, epoch) {
    return this.transaction(true, () => beforeRun(this.db, key, actor, tool, input, at, epoch));
  }
  afterRun(key, generation, child, disposition) {
    return afterRun2(this.db, this.readBinding, key, generation, child, disposition);
  }
  declareDelegation(value, actor) {
    const r = parseRequest(value);
    requireProgress(r.op === "delegate");
    return this.transaction(true, () => declareIntent(this.db, r, actor, () => validateDeclarationMutation(this.db, this.readBinding, r, actor)));
  }
  delegationRefusals(sourceId, sessionId) {
    return this.transaction(false, () => delegationRefusals(this.db, this.readBinding, sourceId, sessionId));
  }
  assertReportable(sourceId, plan, handoff = false) {
    if (handoff)
      requireProgress(this.readBinding.verified && this.readBinding.sourceId === sourceId, "source-unverified");
    this.transaction(false, () => {
      requireProgress(Boolean(this.db.prepare("SELECT enabled FROM meta WHERE singleton=1").get().enabled), "disabled");
      const state = cleanupInstalled(this.db) ? cleanupState(this.db, sourceId, plan) : undefined;
      requireProgress(state?.state !== "deleted", "not-found");
      requireProgress(state?.state !== "archived", "closed");
    });
  }
  handoff(value, actor, now, epoch, capture) {
    return handoff2(this.db, this.readBinding, value, actor, now, epoch, capture);
  }
  observeExecution(event, epoch) {
    return this.transaction(true, () => {
      const observed = epoch === undefined ? observationEpoch(this.db) : observationInterrupted(this.db, epoch) ? beginObservation(this.db) : epoch;
      return observeExecution(this.db, event, observed) ?? observed;
    });
  }
  subagentRuns(request, now) {
    return this.transaction(false, () => readRuns(this.db, this.readBinding, request, now));
  }
  requestRunReconciliation(request) {
    return this.transaction(true, () => requestReconciliation(this.db, this.readBinding, request));
  }
  dismissRunLoss(request, now) {
    return this.transaction(true, () => dismissLoss(this.db, this.readBinding, request, now));
  }
  pendingRunRecovery(source) {
    return this.transaction(false, () => pendingRecovery(this.db, source));
  }
  pendingRunRecoveryAt(source, directory, after = 0, held = []) {
    return this.transaction(false, () => pendingRecoveryAt(this.db, source, directory, after, held));
  }
  maintainRunRecovery(source, directory, producer, now = Date.now()) {
    if (this.transaction(false, () => recoveryMaintenanceDue(this.db, source, directory, producer, now)))
      this.transaction(true, () => recoveryMaintenance(this.db, source, directory, producer, now));
  }
  runRecoveryWork(job) {
    return this.transaction(false, () => recoveryWork(this.db, job));
  }
  saveRunRecoveryWork(job, work) {
    return this.transaction(true, () => saveRecoveryWork(this.db, job, work));
  }
  claimRunRecovery(source, root, requestId) {
    return this.transaction(true, () => claimRecovery(this.db, source, root, requestId));
  }
  runRecoveryAlive(job) {
    return this.transaction(false, () => recoveryAlive(this.db, job));
  }
  publishRunHistory(job, sessions, authorized = () => true) {
    return this.transaction(true, () => publishHistory(this.db, job, sessions, authorized));
  }
  finishRunRecovery(job, state) {
    return this.transaction(true, () => finishRecovery(this.db, job, state));
  }
  documentCaptures(r, cursor) {
    return this.transaction(false, () => captureIndex(this.db, this.readBinding, r, cursor));
  }
  documentComparison(r, before, after) {
    return this.transaction(false, () => captureComparison(this.db, this.readBinding, r, before, after));
  }
  search(options = {}) {
    return this.transaction(false, () => searchWindow(this.db, this.readBinding, options));
  }
  searchState(storeId, keys, relations = false) {
    return this.transaction(false, () => {
      const state = searchState(this.db, this.readBinding, storeId, keys);
      if (!relations)
        return state;
      const row = state.data[0];
      return { ...state, planRelations: row.exists && row.revision !== null ? relationsAt(this.db, this.readBinding, { source: row.source, plan: row.plan, revision: row.revision, cleanupRev: row.cleanup.revision }) : null };
    });
  }
  mentionCandidates(directory, alive) {
    return mentionCandidates(this.db, this.readBinding, directory, alive);
  }
  resumePlans(request, options = {}) {
    return this.transaction(false, () => resumeSelection(this.db, this.readBinding, request, options.now));
  }
  observeLoaded(source, installId, fingerprint) {
    this.transaction(true, () => {
      this.db.exec("CREATE TABLE IF NOT EXISTS loaded_activation(source TEXT PRIMARY KEY REFERENCES sources(id), install_id TEXT NOT NULL, fingerprint TEXT NOT NULL)");
      this.db.prepare("INSERT INTO loaded_activation VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET install_id=excluded.install_id,fingerprint=excluded.fingerprint").run(source, installId, fingerprint);
    });
  }
  loadedFingerprint(source, installId) {
    return this.transaction(false, () => {
      if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='loaded_activation'").get())
        return null;
      const row = this.db.prepare("SELECT fingerprint FROM loaded_activation WHERE source=? AND install_id=?").get(source, installId);
      return row ? String(row.fingerprint) : null;
    });
  }
  bindReads(sourceId, verified) {
    const source = this.db.prepare("SELECT verified FROM sources WHERE id=?").get(sourceId);
    requireProgress(source, "binding");
    this.readBinding = { sourceId, verified: verified && Boolean(source.verified) };
  }
  matchesReadBinding(binding) {
    return matchesReadBinding(this.readBinding, binding);
  }
  verifiedReadSource() {
    return this.readBinding.verified ? this.readBinding.sourceId : null;
  }
  read(action) {
    this.db.exec("BEGIN");
    try {
      const value = action();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {}
      throw error;
    }
  }
  transaction(write, action) {
    return transaction(this.db, write, action);
  }
  registerSource(source) {
    this.transaction(true, () => {
      const old = this.db.prepare("SELECT * FROM sources WHERE id=?").get(source.id);
      if (old)
        requireProgress(old.config_root === source.configRoot && old.data_root === source.dataRoot && Boolean(old.verified) === source.verified, "binding");
      else
        this.db.prepare("INSERT INTO sources VALUES(?,?,?,?)").run(source.id, source.configRoot, source.dataRoot, Number(source.verified));
    });
  }
  setEnabled(enabled) {
    this.transaction(true, () => {
      this.db.prepare("UPDATE meta SET enabled=? WHERE singleton=1").run(Number(enabled));
    });
  }
  disableCaptureIfSupported() {
    this.transaction(true, () => {
      runStorageCompatibility(this.db);
      this.db.prepare("UPDATE meta SET enabled=0 WHERE singleton=1").run();
    });
  }
  installDelegationControl() {
    this.transaction(true, () => this.db.exec(`CREATE TABLE IF NOT EXISTS delegation_control(singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation INTEGER NOT NULL);
      INSERT OR IGNORE INTO delegation_control VALUES(1,0);
      CREATE TRIGGER IF NOT EXISTS delegation_capture_epoch AFTER UPDATE OF enabled ON meta WHEN NEW.enabled != OLD.enabled
      BEGIN UPDATE delegation_control SET generation=generation+1 WHERE singleton=1; END;`));
  }
  delegationControl() {
    return delegationControl(this.db);
  }
  validateDeclaration(value, actor) {
    return validateDeclaration(this.db, this.readBinding, value, actor);
  }
  get(source, id) {
    return this.transaction(false, () => raw(this.db, source, id));
  }
  planRelations(r) {
    return planRelations(this.db, this.readBinding, r);
  }
  planGraph(r) {
    return planGraph(this.db, this.readBinding, r);
  }
  cleanup(action, value) {
    requireProgress(!this.readOnly, "storage");
    const request = parseCleanup(action, value);
    try {
      return mutateCleanup(this.db, this.file, action, request, (write, fn) => this.transaction(write, () => {
        const result = fn();
        if (write && action === "archive" && request.active === true)
          retireCleanupIntent(this.db, request.source, request.plan);
        return result;
      }));
    } catch (e) {
      throw storageError(e);
    }
  }
  mainSessionKind(source, session) {
    return mainSessionKind(this.db, source, session);
  }
  list(options) {
    return list(this.db, this.readBinding, options);
  }
  openSpecCandidates(r) {
    return openSpecCandidates(this.db, this.readBinding, r);
  }
  currentOpenSpecCandidates(candidates) {
    return currentOpenSpecCandidates(this.db, candidates);
  }
  detail(source, id, page = 0, relations = false) {
    return detailPage(this.db, this.readBinding, source, id, page, undefined, relations);
  }
  mentionDetail(source, id, page = 0) {
    return detailPage(this.db, this.readBinding, source, id, page, 1024 * 1024);
  }
  document(source, id, cursor, captureId) {
    return document(this.db, this.readBinding, source, id, cursor, captureId);
  }
  history(source, id, cursor, limit, scopeCounts, afterRevision) {
    return history(this.db, this.readBinding, source, id, cursor, limit, scopeCounts, afterRevision);
  }
  planActivity(source, plan, through) {
    return planActivity(this.db, this.readBinding, source, plan, through);
  }
  taskReportHistory(source, plan, item, revision, cursor) {
    return taskReportHistory(this.db, this.readBinding, source, plan, item, revision, cursor);
  }
  closedPlanInsights(source, plan, revision) {
    return closedPlanInsights(this.db, this.readBinding, source, plan, revision);
  }
  changeDigest(request) {
    return changeDigest(this.db, this.readBinding, request);
  }
  cancelPlan(value) {
    requireProgress(!this.readOnly, "storage");
    return cancelPlan(this.db, this.readBinding, value);
  }
  apply(value, actor, capture, child, binding) {
    return this.transaction(true, () => applyMutation(this.db, this.readBinding, value, actor, capture, child, binding, true));
  }
}

// shared/activation.ts
function activationFingerprint(binding, plugin, guidance) {
  return digest(canonical({ binding, plugin: digest(plugin), guidance: digest(guidance) }));
}

// setup/setup-error.ts
class SetupError extends Error {
  code;
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// setup/lifecycle.ts
function normalizeTargets(targets) {
  if (windows)
    try {
      const [configRoot, dataRoot, storeRoot] = windowsPaths([targets.configRoot, targets.dataRoot, targets.storeRoot, path6.join(targets.configRoot, "plugins", "agent-progress"), path6.join(targets.storeRoot, "payloads")], true);
      return { ...targets, configRoot, dataRoot, storeRoot };
    } catch (e) {
      throw e instanceof PlatformError ? new SetupError(e.code) : e;
    }
  const trim = (value) => {
    const root = path6.parse(value).root;
    while (value.length > root.length && value.endsWith(path6.sep))
      value = value.slice(0, -1);
    return value;
  };
  return { ...targets, configRoot: trim(targets.configRoot), dataRoot: trim(targets.dataRoot), storeRoot: trim(targets.storeRoot) };
}
function need(v, code) {
  if (!v)
    throw new SetupError(code);
}
function safe2(p, allowMissing = false) {
  if (windows) {
    try {
      windowsPath(p, allowMissing);
      return;
    } catch (e) {
      throw e instanceof PlatformError ? new SetupError(e.code) : e;
    }
  }
  need(path6.isAbsolute(p) && path6.resolve(p) === p, "path-unverified");
  let current = p;
  while (!existsSync2(current)) {
    need(allowMissing, "path-unverified");
    const parent = path6.dirname(current);
    need(parent !== current, "path-unverified");
    current = parent;
  }
  need(realpathSync5(current) === current && !lstatSync5(current).isSymbolicLink(), "symlink-escape");
}
function fsyncDir(dir) {
  syncDirectory(dir);
}
function atomic(file, content, stagingRoot) {
  if (windows)
    stagingRoot = path6.dirname(file);
  const tmp = path6.join(stagingRoot, `.agent-progress-activation-${randomUUID5()}`);
  try {
    writeFileSync(tmp, content, { mode: 384, flag: "wx" });
    syncFile(tmp);
    renameSync(tmp, file);
    fsyncDir(path6.dirname(file));
  } finally {
    if (existsSync2(tmp))
      rmSync(tmp);
  }
}
function writeFiles(root, files) {
  privateDirectory(root);
  for (const [name, body] of Object.entries(files)) {
    need(/^[A-Za-z0-9_.-]+$/.test(name), "payload-invalid");
    writeFileSync(path6.join(root, name), body, { mode: 384, flag: "wx" });
    syncFile(path6.join(root, name));
  }
  fsyncDir(root);
}
function hashes(files) {
  return Object.fromEntries(Object.entries(files).map(([name, body]) => [name, digest(body)]));
}
function releasePayload(binding, payload) {
  const files = { "index.js": payload.plugin, "SKILL.md": payload.guidance, "progress-binding.json": JSON.stringify({ ...binding, version: payload.version }) };
  const releaseHash = hashes(files);
  return { files, releaseHash, release: digest(canonical(releaseHash)) };
}
function versionParts(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([a-z0-9.-]+))?$/i.exec(version);
  return match ? { core: match.slice(1, 4).map(BigInt), pre: match[4]?.split(".") } : undefined;
}
function compareVersions(a, b) {
  const left = versionParts(a), right = versionParts(b);
  if (!left || !right)
    return;
  for (let i = 0;i < 3; i++)
    if (left.core[i] !== right.core[i])
      return left.core[i] > right.core[i] ? 1 : -1;
  if (!left.pre || !right.pre)
    return left.pre ? -1 : right.pre ? 1 : 0;
  for (let i = 0;i < Math.max(left.pre.length, right.pre.length); i++) {
    const x = left.pre[i], y = right.pre[i];
    if (x === y)
      continue;
    if (x === undefined)
      return -1;
    if (y === undefined)
      return 1;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) {
      if (BigInt(x) !== BigInt(y))
        return BigInt(x) > BigInt(y) ? 1 : -1;
      continue;
    }
    if (xn !== yn)
      return xn ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}
function updatePreview(o, payload) {
  const comparison = compareVersions(payload.version, o.manifest.releases[o.manifest.active].version);
  if (comparison === undefined || !payload.plugin || !payload.guidance)
    return;
  const rootPackage = JSON.parse(readFileSync2(path6.join(o.root, "package.json"), "utf8"));
  return { state: releasePayload(o.binding, payload).release === o.manifest.active ? "current" : comparison < 0 ? "newer-installed" : "available", candidateVersion: payload.version, rootVersion: typeof rootPackage.version === "string" ? rootPackage.version : null };
}
function verifyFiles(root, expected, extras = []) {
  if (!windows)
    safe2(root);
  need(lstatSync5(root).isDirectory(), "collision");
  need(readdirSync(root).every((name) => Object.hasOwn(expected, name) || extras.includes(name)), "foreign-files");
  const files = Object.keys(expected).map((name) => path6.join(root, name));
  if (windows) {
    const extraFiles = extras.map((name) => path6.join(root, name)).filter(existsSync2), all = [root, ...files, ...extraFiles];
    need(windowsPaths(all).every((v, i) => sameWindowsObject(v, all[i])) && privatePaths(all) && extraFiles.every((p) => lstatSync5(p).isFile()), "modified-owned-files");
  }
  for (const [name, hash] of Object.entries(expected)) {
    const file = path6.join(root, name);
    need(existsSync2(file), "modified-owned-files");
    if (!windows)
      safe2(file);
    const st = lstatSync5(file);
    need(st.isFile() && (windows || st.uid === process.getuid?.() && (st.mode & 511) === 384) && digest(readFileSync2(file)) === hash, "modified-owned-files");
  }
}
function inspect(targets) {
  targets = normalizeTargets(targets);
  safe2(targets.configRoot);
  safe2(targets.dataRoot);
  safe2(targets.storeRoot, true);
  for (const root of [targets.configRoot, targets.dataRoot])
    need(lstatSync5(root).isDirectory() && isOwned(root), "path-unverified");
  const packageRoot = path6.join(targets.configRoot, "plugins", "agent-progress");
  safe2(packageRoot, true);
  if (existsSync2(targets.storeRoot))
    need(lstatSync5(targets.storeRoot).isDirectory() && (windows ? privatePaths([targets.storeRoot]) : (lstatSync5(targets.storeRoot).mode & 511) === 448), "store-permissions");
  const payloadRoot = path6.join(targets.storeRoot, "payloads");
  safe2(payloadRoot, true);
  if (windows && existsSync2(payloadRoot))
    need(privatePaths([payloadRoot]), "store-permissions");
  if (windows) {
    const historyFile = path6.join(targets.storeRoot, "installation-history.jsonl");
    safe2(historyFile, true);
    if (existsSync2(historyFile))
      need(lstatSync5(historyFile).isFile() && privatePaths([historyFile]), "store-permissions");
  }
  return {
    targets,
    packageRoot,
    verified: targets.confirmed,
    installed: existsSync2(packageRoot),
    version: null,
    fingerprint: null,
    diagnostics: [],
    activation: "unknown",
    separateLifecycle: true,
    historyRetained: true,
    recovery: { stagedPackages: readdirSync(windows && existsSync2(path6.dirname(packageRoot)) ? path6.dirname(packageRoot) : targets.configRoot).filter((n) => n.startsWith(".agent-progress-stage-")).length, stagedActivations: readdirSync(windows && existsSync2(packageRoot) ? packageRoot : targets.configRoot).filter((n) => n.startsWith(".agent-progress-activation-")).length, stagedReleases: existsSync2(payloadRoot) ? readdirSync(payloadRoot).filter((n) => n.startsWith(".staged-")).length : 0 }
  };
}
function owned(targets) {
  const info = inspect(targets);
  need(info.installed, "not-installed");
  const manifestFile = path6.join(info.packageRoot, ".ownership.json");
  need(existsSync2(manifestFile), "collision");
  safe2(manifestFile);
  if (windows)
    need(privatePaths([info.packageRoot, manifestFile]), "ownership-invalid");
  let m;
  try {
    m = JSON.parse(readFileSync2(manifestFile, "utf8"));
  } catch {
    throw new SetupError("ownership-invalid");
  }
  need(m.product === "openchamber-agent-progress" && typeof m.installId === "string" && /^[a-f0-9]{64}$/.test(m.active) && m.releases?.[m.active], "collision");
  need(Object.keys(m.files).sort().join(",") === "SKILL.md,index.js,package.json,progress-binding.json,remove.js", "ownership-invalid");
  const staged = windows ? readdirSync(info.packageRoot).filter((n) => /^\.agent-progress-activation-[a-f0-9-]{36}$/.test(n)) : [];
  verifyFiles(info.packageRoot, m.files, [".ownership.json", ...staged]);
  const b = readBinding(path6.join(info.packageRoot, "progress-binding.json"));
  need(b.installId === m.installId && (windows ? sameWindowsDirectory(b.source.configRoot, targets.configRoot) && sameWindowsDirectory(b.source.dataRoot, targets.dataRoot) && sameWindowsDirectory(path6.dirname(b.database), targets.storeRoot) : b.source.configRoot === targets.configRoot && b.source.dataRoot === targets.dataRoot && path6.dirname(b.database) === targets.storeRoot), "ownership-invalid");
  for (const [id, release] of Object.entries(m.releases)) {
    need(/^[a-f0-9]{64}$/.test(id) && Object.keys(release.files).sort().join(",") === "SKILL.md,index.js,progress-binding.json", "ownership-invalid");
    verifyFiles(path6.join(targets.storeRoot, "payloads", id), release.files);
  }
  return { root: info.packageRoot, manifest: m, binding: b, staged };
}
function removableSelectors(o) {
  return o.staged.map((name) => {
    const file = path6.join(o.root, name);
    let m;
    try {
      m = JSON.parse(readFileSync2(file, "utf8"));
    } catch {
      throw new SetupError("staged-activation-retained");
    }
    need(m.product === o.manifest.product && m.installId === o.manifest.installId && canonical(m.files) === canonical(o.manifest.files) && /^[a-f0-9]{64}$/.test(m.active) && m.releases?.[m.active] && Object.entries(o.manifest.releases).every(([id, r]) => canonical(m.releases[id]) === canonical(r)), "staged-activation-retained");
    return file;
  });
}
function history2(targets, event) {
  const file = path6.join(targets.storeRoot, "installation-history.jsonl");
  safe2(file, true);
  if (windows && existsSync2(file))
    need(privatePaths([file]), "store-permissions");
  appendFileSync(file, JSON.stringify(event) + `
`, { mode: 384 });
  syncFile(file);
}
function matchesRetainedSource(source, targets) {
  if (!windows)
    return source.configRoot === targets.configRoot && source.dataRoot === targets.dataRoot;
  try {
    return sameWindowsDirectory(source.configRoot, targets.configRoot) && sameWindowsDirectory(source.dataRoot, targets.dataRoot);
  } catch (e) {
    if (e instanceof PlatformError) {
      if (["path-unverified", "symlink-escape", "unsafe-parent"].includes(e.code))
        return false;
      throw e;
    }
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM", "ELOOP", "ENAMETOOLONG"].includes(e?.code ?? ""))
      return false;
    throw e;
  }
}
function lifecycle(action, targets, payload, testBoundary) {
  try {
    return lifecycleInner(action, targets, payload, testBoundary);
  } catch (e) {
    throw e instanceof PlatformError ? new SetupError(e.code) : e;
  }
}
function lifecycleInner(action, targets, payload, testBoundary) {
  const info = inspect(targets);
  targets = info.targets;
  if (action === "inspect" || action === "dry-run") {
    const o = info.installed ? owned(targets) : undefined;
    const payloadRoot = path6.join(targets.storeRoot, "payloads");
    const unreferenced = existsSync2(payloadRoot) && readdirSync(payloadRoot).some((id) => {
      if (!/^[a-f0-9]{64}$/.test(id) || o?.manifest.releases[id])
        return false;
      try {
        safe2(path6.join(payloadRoot, id));
        const b = readBinding(path6.join(payloadRoot, id, "progress-binding.json"));
        return b.source.configRoot === targets.configRoot && b.source.dataRoot === targets.dataRoot;
      } catch {
        return !!o;
      }
    });
    const active = o ? path6.join(payloadRoot, o.manifest.active) : undefined;
    const fingerprint = active ? activationFingerprint(readBinding(path6.join(active, "progress-binding.json")), readFileSync2(path6.join(active, "index.js")), readFileSync2(path6.join(active, "SKILL.md"))) : null;
    return { ...info, fingerprint, version: o ? o.manifest.releases[o.manifest.active].version : null, ...o && targets.confirmed && o.binding.source.verified && payload ? { update: updatePreview(o, payload) } : {}, action, writes: false, diagnostics: [...!targets.confirmed ? ["targets-unverified"] : [], ...o && Object.keys(o.manifest.releases).length > 1 ? ["rollback-payloads-retained"] : [], ...unreferenced ? ["unreferenced-payloads-retained"] : [], ...info.recovery.stagedPackages || info.recovery.stagedActivations || info.recovery.stagedReleases ? ["staged-payloads-present"] : []] };
  }
  need(targets.confirmed, "confirmation-required");
  if (action === "disable" || action === "enable" || action === "remove-capture") {
    const file = path6.join(targets.storeRoot, "progress.sqlite");
    need(existsSync2(file), "not-installed");
    const store = new Store(file);
    try {
      if (action === "remove-capture") {
        const controlBinding = readBinding(path6.join(info.packageRoot, "progress-binding.json"));
        need(windows ? sameWindowsObject(controlBinding.database, file) && sameWindowsDirectory(controlBinding.source.configRoot, targets.configRoot) && sameWindowsDirectory(controlBinding.source.dataRoot, targets.dataRoot) : controlBinding.database === file && controlBinding.source.configRoot === targets.configRoot && controlBinding.source.dataRoot === targets.dataRoot, "ownership-invalid");
        verifyStore(store, controlBinding);
        store.setEnabled(false);
        const o = owned(targets);
        verifyStore(store, o.binding);
        const selectors = removableSelectors(o);
        for (const file of selectors)
          rmSync(file);
        for (const name of Object.keys(o.manifest.files))
          rmSync(path6.join(o.root, name));
        rmSync(path6.join(o.root, ".ownership.json"));
        rmdirSync(o.root);
        fsyncDir(path6.dirname(o.root));
        history2(targets, { action, at: new Date().toISOString(), installId: o.manifest.installId });
      } else {
        const o = owned(targets);
        verifyStore(store, o.binding);
        store.setEnabled(action === "enable");
        history2(targets, { action, at: new Date().toISOString(), installId: o.manifest.installId });
      }
      return { ...info, action, writes: true, captureEnabled: action === "enable", activation: action === "remove-capture" ? "removed-reload-may-be-required" : "control-applies-to-loaded-instances", historyRetained: true };
    } finally {
      store.close();
    }
  }
  need(action === "install" || action === "update", "action-invalid");
  need(payload && typeof payload.plugin === "string" && payload.plugin.length > 0 && payload.guidance.length > 0 && payload.removal.length > 0 && /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(payload.version), "payload-invalid");
  need(action === "update" ? info.installed : !info.installed, action === "update" ? "not-installed" : "collision");
  const old = info.installed ? owned(targets) : undefined;
  if (old && !readFileSync2(path6.join(old.root, "index.js"), "utf8").includes("plugin.setupLegacy?"))
    throw new SetupError("legacy-update-requires-managed-migration");
  if (!existsSync2(targets.storeRoot))
    privateDirectory(targets.storeRoot, true);
  const store = new Store(path6.join(targets.storeRoot, "progress.sqlite"), { create: true });
  let binding;
  try {
    if (old) {
      binding = { ...old.binding, version: payload.version };
      verifyStore(store, binding);
    } else {
      const source = store.list({ limit: 1 }).sources.find((s) => matchesRetainedSource(s, targets)) ?? { id: randomUUID5(), configRoot: targets.configRoot, dataRoot: targets.dataRoot, verified: true };
      store.registerSource(source);
      binding = { protocolVersion: VERSION, schemaVersion: VERSION, installId: randomUUID5(), version: payload.version, database: store.file, storeId: store.list({ limit: 1 }).storeId, source };
    }
  } finally {
    store.close();
  }
  const { files, releaseHash, release } = releasePayload(binding, payload);
  const payloadRoot = path6.join(targets.storeRoot, "payloads");
  safe2(payloadRoot, true);
  privateDirectory(payloadRoot, true);
  const releaseRoot = path6.join(payloadRoot, release);
  if (existsSync2(releaseRoot))
    verifyFiles(releaseRoot, releaseHash);
  else {
    const stage = path6.join(payloadRoot, `.staged-${randomUUID5()}`);
    writeFiles(stage, files);
    testBoundary?.("release-staged");
    renameSync(stage, releaseRoot);
    fsyncDir(payloadRoot);
  }
  let manifest;
  if (old) {
    manifest = { ...old.manifest, active: release, releases: { ...old.manifest.releases, [release]: { version: payload.version, files: releaseHash } } };
  } else {
    const loader = `import{readFileSync,lstatSync,realpathSync}from'node:fs';import{createHash}from'node:crypto';import{pathToFileURL}from'node:url';import path from'node:path';function same(file){const a=lstatSync(file,{bigint:true}),b=lstatSync(realpathSync(file),{bigint:true});return a.nlink===1n&&a.ino!==0n&&a.dev===b.dev&&a.ino===b.ino;}export default{id:'agent-progress',async setup(ctx){const selector=new URL('./.ownership.json',import.meta.url);if(process.platform==='win32'&&lstatSync(selector,{bigint:true}).nlink>1n)throw new Error('agent-progress-installation-invalid');const m=JSON.parse(readFileSync(selector,'utf8'));if(m.product!=='openchamber-agent-progress'||m.installId!==${javascriptLiteral(binding.installId)}||!/^[a-f0-9]{64}$/.test(m.active)||!m.releases[m.active])throw new Error('agent-progress-installation-invalid');const dir=path.join(${javascriptLiteral(payloadRoot)},m.active);for(const[name,hash]of Object.entries(m.releases[m.active].files)){const file=path.join(dir,name);if(!/^[A-Za-z0-9_.-]+$/.test(name)||(process.platform==='win32'?!same(file):realpathSync(file)!==file)||!lstatSync(file).isFile()||createHash('sha256').update(readFileSync(file)).digest('hex')!==hash)throw new Error('agent-progress-payload-modified');}const plugin=await import(pathToFileURL(path.join(dir,'index.js')).href);return plugin.setupLegacy?plugin.setupLegacy(ctx,path.join(dir,'progress-binding.json')):plugin.default.setup(ctx);}};`;
    const rootFiles = { "index.js": loader, "package.json": JSON.stringify({ name: "openchamber-agent-progress", version: payload.version, type: "module", exports: { ".": "./index.js" } }), "progress-binding.json": JSON.stringify(binding), "remove.js": payload.removal, "SKILL.md": payload.guidance };
    manifest = { product: "openchamber-agent-progress", installId: binding.installId, active: release, files: hashes(rootFiles), releases: { [release]: { version: payload.version, files: releaseHash } } };
    const plugins = path6.dirname(info.packageRoot);
    safe2(plugins, true);
    if (windows && !existsSync2(plugins))
      privateDirectory(plugins, true);
    const stage = path6.join(windows ? plugins : targets.configRoot, `.agent-progress-stage-${randomUUID5()}`);
    writeFiles(stage, { ...rootFiles, ".ownership.json": JSON.stringify(manifest) });
    testBoundary?.("before-activation");
    if (!windows)
      mkdirSync2(plugins, { recursive: true, mode: 448 });
    need(!existsSync2(info.packageRoot), "collision");
    renameSync(stage, info.packageRoot);
    fsyncDir(plugins);
  }
  if (old) {
    testBoundary?.("before-activation");
    const current = owned(targets);
    need(canonical(current.manifest) === canonical(old.manifest), "installation-changed");
    atomic(path6.join(old.root, ".ownership.json"), JSON.stringify(manifest), targets.configRoot);
  }
  testBoundary?.("after-activation");
  history2(targets, { action, at: new Date().toISOString(), installId: binding.installId, active: release, version: payload.version });
  return { ...info, installed: true, action, writes: true, activation: "reload-required", active: release, version: payload.version, historyRetained: true };
}

// shared/release.ts
var RELEASE = "2.0.1";

// setup/cli.ts
try {
  const action = process.argv[2];
  if (!["inspect", "dry-run", "install", "update", "disable", "enable", "remove-capture"].includes(action))
    throw new SetupError("action-invalid");
  const flags = new Map;
  for (const arg of process.argv.slice(3)) {
    const match = /^--(config-root|data-root|store-root|confirm)=(.+)$/.exec(arg);
    if (!match || flags.has(match[1]))
      throw new SetupError("arguments-invalid");
    flags.set(match[1], match[2]);
  }
  let targets;
  if (flags.size) {
    if (!flags.has("config-root") || !flags.has("data-root") || !flags.has("store-root"))
      throw new SetupError("targets-unverified");
    targets = { configRoot: flags.get("config-root"), dataRoot: flags.get("data-root"), storeRoot: flags.get("store-root"), confirmed: flags.get("confirm") === "true" };
  } else {
    const b = readBinding(new URL("./progress-binding.json", import.meta.url));
    targets = { configRoot: b.source.configRoot, dataRoot: b.source.dataRoot, storeRoot: path7.dirname(b.database), confirmed: true };
  }
  let payload;
  if (action === "install" || action === "update") {
    const dir = path7.dirname(fileURLToPath2(import.meta.url));
    payload = { plugin: readFileSync3(path7.join(dir, "../companion/index.js"), "utf8"), guidance: readFileSync3(path7.join(dir, "../companion/SKILL.md"), "utf8"), removal: readFileSync3(fileURLToPath2(import.meta.url), "utf8"), version: RELEASE };
  }
  console.log(JSON.stringify(lifecycle(action, targets, payload)));
} catch (e) {
  console.log(JSON.stringify({ error: e instanceof SetupError || e instanceof PlatformError ? e.code : "setup-unavailable" }));
  process.exitCode = 1;
}
