import { DatabaseSync } from 'node:sqlite';
import { GRAPH_LIMITS, graphCheck, graphInteger, graphItems, graphRecord, validItemGraph } from './plan-graph.ts';
import { identifier, type PlanActivityRow, type PlanActivityWindow, type PlanGraphRequest, type PlanGraphRead } from './progress.ts';
import * as runs from './subagent-runs.ts';
import { installReceiptIndex, receiptIndexInstalled } from './receipt-index.ts';
import { childPlanRollups, editPlanRelation, projectPlanRelations } from './plan-relation-store.ts';
import { discoveryOrigins } from './task-discovery.ts';
import type { PlanRelationsRead } from './plan-relations.ts';
import { parseReportRequest, type Request } from './progress.ts';
import { currentBinding } from './assignment-binding.ts';
import { delegationRevision } from './delegation-validation.ts';
import { parseUserCancel, PLAN_USER_CANCEL_MAX_BYTES, USER_CANCEL_ACTOR, type HistoryAttribution, type UserCancelReceipt } from './user-cancel.ts';
import { captureIndex, captureComparison } from './document-captures.ts';
import type { CaptureRequest } from './document-comparison.ts';
import { randomUUID, createHash, createHmac, randomBytes } from 'node:crypto';
import { lstatSync, openSync, readSync, closeSync, realpathSync, chmodSync, fstatSync, fsyncSync, type BigIntStats } from 'node:fs';
import path from 'node:path';
import { pruneUploads } from './staged-uploads.ts';
import { cleanupInstalled, cleanupState, mutateCleanup, parseCleanup, type CleanupAction } from './cleanup.ts';
import { searchWindow, searchState } from './plan-task-search.ts';
import { resumeSelection, type ResumeRequest } from './progress-resume.ts';
import type { SearchOptions, SearchKey } from './progress.ts';
import { DIGEST_LIMITS, aggregatePair, capDigest, emptyEvents, endpointCounts, validateDigestSnapshot, type ChangeDigest, type DigestReason, type DigestSnapshot } from './change-digest.ts';
import { windows, windowsPath, windowsPaths, privatePaths, requirePlatformWriteBoundary,
  requirePlatformStoreFence, STEP_HEADROOM_MS, syncDirectory, PlatformError, SQLITE_SIDECAR_SUFFIXES, withOptionalSqliteSidecar } from './platform.ts';
import { VERSION, LIMITS, ProgressError, requireProgress as need, validRequest, parseRequest, countItems, validBlockerAnnotation, validBlockerInput, type BlockerInput, type BlockerItemInput, type Actor, type Source, type Capture, type PlanState, type PlanSummary, type Receipt, type Item, type Envelope, type PlanRead, type DocumentRead, type Contribution } from './progress.ts';

import { canonical } from './canonical.ts';
export { canonical } from './canonical.ts';
export function digest(value: string | Uint8Array) { return createHash('sha256').update(value).digest('hex'); }
const taskCursorKey = randomBytes(32);
export const userCancelActor = JSON.stringify(USER_CANCEL_ACTOR);
function activityTime(value: unknown): value is string {
  return typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
/** Presentation-only Windows spelling equivalence; never case-fold directory names. */
export function recordedDirectorySpelling(value:string) {return windows?value.replaceAll('\\','/').replace(/^[a-z]:/i,drive=>drive.toUpperCase()):value;}
function directoryFilter(value:string|undefined) {return value===undefined?undefined:recordedDirectorySpelling(value);}
function directoryExpression(expression:string,native:boolean) {
  if(!native)return expression;
  const separators=`replace(${expression},char(92),'/')`;
  return `(CASE WHEN substr(${expression},1,1) GLOB '[A-Za-z]' AND substr(${expression},2,1)=':' THEN upper(substr(${expression},1,1))||substr(${separators},2) ELSE ${separators} END)`;
}
/** Plans recorded in a directory, or with a coordinator, linked or contributing
 * session recorded there. Each arm starts from the plan's own few sessions and
 * looks each one up by primary key: starting from the directory's sessions costs
 * plans x sessions x contributions. CROSS JOIN keeps SQLite on that order. */
export function directoryMatch(native=windows) {
  const session=(id:string)=>`s.source=plans.source AND s.id=${id} AND ${directoryExpression("json_extract(s.actor,'$.directory')",native)} IN (?,?)`;
  return `(${directoryExpression("json_extract(plans.snapshot,'$.directory')",native)} IN (?,?)
  OR EXISTS(SELECT 1 FROM sessions s WHERE ${session("json_extract(plans.snapshot,'$.sessionId')")})
  OR EXISTS(SELECT 1 FROM json_each(plans.snapshot,'$.links') j CROSS JOIN sessions s WHERE ${session("json_extract(j.value,'$.sessionId')")})
  OR EXISTS(SELECT 1 FROM contributions c CROSS JOIN sessions s WHERE c.source=plans.source AND c.plan=plans.id AND ${session("json_extract(c.payload,'$.attributedSessionId')")}))`;
}
/** One directory pair for each IN (?,?) above, in order. */
export function directoryMatchParameters<T extends string|null>(first:T,second:T) {return Array.from({length:4},()=>[first,second]).flat();}
export function storageError(e: unknown): ProgressError {
  if (e instanceof ProgressError) return e;
  const err = e as { errcode?: number; message?: string };
  if ([5,6].includes(err?.errcode ?? 0) || /locked|busy/i.test(err?.message ?? '')) return new ProgressError('busy');
  if ([11,26].includes(err?.errcode ?? 0) || /malformed|not a database/i.test(err?.message ?? '')) return new ProgressError('corrupt');
  return new ProgressError('storage');
}
const SCHEMA = `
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
export type StoredPlan = PlanState & { boundCanonicalPath?: string };
export const OPEN_SPEC_CANDIDATE_LIMITS = { pageSize: LIMITS.maxPageSize, firstPassPages: 4, secondPassPages: 10 } as const;
export type OpenSpecCandidate = Pick<PlanSummary, 'id' | 'sourceId' | 'revision' | 'title' | 'reportedAt' | 'lifecycle' | 'cleanup'> & { canonicalPath: string };
export type OpenSpecCandidateRequest = {
  storeId: string; binding: Envelope['sourceBinding']; directories: readonly [string, string?];
  pageSize: number; firstPassPages: number; secondPassPages: number;
};
interface MentionCandidate { plan: PlanSummary; verified: boolean; locality:number }
export type DetailPage = Envelope & PlanRead & { planRelations?: PlanRelationsRead | null };
export type MentionDetailPage = Envelope & PlanRead & { assembly?: { itemCount:number; userCancelRevisions:number[] } };
interface MentionSearchRead {
  storeId: string;
  binding: {sourceId:string|null;verified:boolean}; candidates: MentionCandidate[]; limited: boolean;
  work: {planSlots:number;sessionSlots:number;inputBytes:number};
}
const freshStoreToken=Symbol('fresh-store-initialization');
export type FreshStoreInitialization={token:typeof freshStoreToken;storeId:string;object:string};
const storeObject=(s:BigIntStats)=>[s.dev,s.ino,s.birthtimeNs].join(':');

function needsStoreObject(stat: BigIntStats, directory: boolean) {
  need((directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n) &&
    (!windows || stat.ino !== 0n) &&
    (windows || stat.uid === BigInt(process.getuid?.() ?? -1) && (stat.mode & 0o777n) === (directory ? 0o700n : 0o600n)), 'binding');
}
function windowsStoreIdentity(file: string, stat: BigIntStats, optional = false) {
  const canonical = windowsPath(file, optional); // Validates the full chain, including junctions.
  if (optional || canonical !== file) {
    const fresh = lstatSync(canonical, { bigint: true });
    if (optional) needsStoreObject(fresh, false);
    need(storeObject(fresh) === storeObject(stat), 'binding');
  }
}

/** The fresh-open filesystem gate, also used before reusing a SQLite handle.
 * The persistent identity excludes transient SQLite sidecars; every present
 * sidecar still has to pass admission on each check. */
export function admitStoreFilesystem(file: string): { file: string; identity: string };
export function admitStoreFilesystem(file: string, allowMissing: boolean): { file: string; identity: string | null };
export function admitStoreFilesystem(file: string, allowMissing = false) {
  try {
    if (windows) file = windowsPath(file, true);
    need(path.isAbsolute(file), 'binding');
    const directory = path.dirname(file), parent = lstatSync(directory, { bigint: true });
    needsStoreObject(parent, true);
    if (windows) windowsStoreIdentity(directory, parent);
    else need(realpathSync(directory) === directory, 'binding');
    const database = lstatSync(file, { bigint: true, throwIfNoEntry: false });
    need(database || allowMissing, 'not-found');
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const sidecar = file + suffix, stat = lstatSync(sidecar, { bigint: true, throwIfNoEntry: false });
      if (!stat) continue;
      needsStoreObject(stat, false);
      if (windows) withOptionalSqliteSidecar(file, sidecar, () => windowsStoreIdentity(sidecar, stat, true), () => windowsStoreIdentity(directory, parent));
    }
    if (!database) return { file, identity: null };
    needsStoreObject(database, false);
    const identity = storeObject(database);
    const fd = openSync(file, 'r'), head = Buffer.alloc(16);
    try {
      const opened = fstatSync(fd, { bigint: true });
      needsStoreObject(opened, false);
      need(storeObject(opened) === identity, 'binding');
      readSync(fd, head, 0, head.length, 0);
    } finally { closeSync(fd); }
    need(head.toString('binary') === 'SQLite format 3\0', 'corrupt');
    return { file, identity: `${storeObject(parent)}/${identity}` };
  } catch (e) { throw e instanceof PlatformError ? e : storageError(e); }
}
export type StoreOptions = { create?: boolean; busyMs?: number; readOnly?: boolean };
export type FreshStoreOptions = {storeId:string;validate:()=>void};
export type ReadBinding = Envelope['sourceBinding'];
export type ListOptions = { cursor?: number; limit?: number; source?: string; session?: string; directory?: string; archived?:'exclude'|'only'; childPlans?: boolean };
export type ChangeDigestRequest = { storeId: string; source: string; plan: string; to: number; after?: number; cleanupRev: number };
export type OpenSpecCandidateKeys = readonly Pick<OpenSpecCandidate, 'sourceId' | 'id' | 'revision' | 'cleanup'>[];

export class Store {
  readonly db: DatabaseSync;
  readonly file: string;
  readonly filesystemIdentity: string | null;
  private readonly readOnly:boolean;
  private readBinding: ReadBinding={sourceId:null,verified:false};
  constructor(file: string, options: StoreOptions = {}, fresh?:FreshStoreInitialization) {
    this.readOnly=options.readOnly??false;
    const opened = openStore(file, options, fresh);
    this.db = opened.db;
    this.file = opened.file;
    this.filesystemIdentity = opened.filesystemIdentity;
  }
  static createFresh(file:string,options:FreshStoreOptions):Store {
    return createFresh(file,options,fresh=>new Store(file,{},fresh));
  }
  close() { this.db.close(); }
  installSubagentRuns() { return this.transaction(true,()=>{ installReceiptIndex(this.db); runs.installRuns(this.db); }); }
  subagentRunsAvailable() { return this.transaction(false,()=>runs.runsInstalled(this.db)); }
  subagentRunStorage() { return this.transaction(false,()=>runs.runStorageCompatibility(this.db)); }
  runControl() { return this.transaction(false,()=>runs.runControl(this.db)); }
  beginRunObservation() {return this.transaction(true,()=>runs.beginObservation(this.db));}
  runObservationEpoch() {return this.transaction(false,()=>runs.observationEpoch(this.db));}
  runObservationInterrupted(epoch:number) {return this.transaction(false,()=>runs.observationInterrupted(this.db,epoch));}
  runCaptureUnavailable() { return this.transaction(true,()=>runs.runCaptureUnavailable(this.db)); }
  beforeRun(key:runs.DispatchKey,actor:Actor,tool:'subagent'|'task',input:unknown,at:number,epoch?:number) { return this.transaction(true,()=>runs.beforeRun(this.db,key,actor,tool,input,at,epoch)); }
  afterRun(key:runs.DispatchKey,generation:number,child:Actor|undefined,disposition:'returned'|'failed-unconfirmed'|'unconfirmed') { return afterRun(this.db,this.readBinding,key,generation,child,disposition); }
  declareDelegation(value:unknown,actor:Actor) {const r=parseRequest(value);need(r.op==='delegate');return this.transaction(true,()=>runs.declareIntent(this.db,r,actor,()=>validateDeclarationMutation(this.db, this.readBinding, r,actor)));}
  delegationRefusals(sourceId:string,sessionId:string) {return this.transaction(false,()=>runs.delegationRefusals(this.db,this.readBinding,sourceId,sessionId));}
  /** Early refusal so a companion never asks for document access a write cannot use. Same precedence as the write path: a handoff checks the source binding first, then paused capture is `disabled`, then a cleanup-fenced plan is `closed`/`not-found`. The write path still checks inside its transaction. */
  assertReportable(sourceId:string,plan:string,handoff=false) {
    if(handoff)need(this.readBinding.verified&&this.readBinding.sourceId===sourceId,'source-unverified');
    this.transaction(false,()=>{need(Boolean(this.db.prepare('SELECT enabled FROM meta WHERE singleton=1').get()!.enabled),'disabled');const state=cleanupInstalled(this.db)?cleanupState(this.db,sourceId,plan):undefined;need(state?.state!=='deleted','not-found');need(state?.state!=='archived','closed');});
  }
  handoff(value:unknown,actor:Actor,now?:number,epoch?:number,capture?:Capture) { return handoff(this.db,this.readBinding,value,actor,now,epoch,capture); }
  observeExecution(event:runs.ExecutionObservation,epoch?:number) { return this.transaction(true,()=>{
    const observed=epoch===undefined?runs.observationEpoch(this.db):runs.observationInterrupted(this.db,epoch)?runs.beginObservation(this.db):epoch;
    return runs.observeExecution(this.db,event,observed)??observed;
  }); }
  subagentRuns(request:runs.RunRequest,now?:number) { return this.transaction(false,()=>runs.readRuns(this.db,this.readBinding,request,now)); }
  requestRunReconciliation(request:runs.ReconcileRequest) { return this.transaction(true,()=>runs.requestReconciliation(this.db,this.readBinding,request)); }
  dismissRunLoss(request:runs.DismissLossRequest,now?:number) { return this.transaction(true,()=>runs.dismissLoss(this.db,this.readBinding,request,now)); }
  pendingRunRecovery(source:string) { return this.transaction(false,()=>runs.pendingRecovery(this.db,source)); }
  pendingRunRecoveryAt(source:string,directory:string,after=0,held:string[]=[]) {return this.transaction(false,()=>runs.pendingRecoveryAt(this.db,source,directory,after,held));}
  maintainRunRecovery(source:string,directory:string,producer:string,now=Date.now()) {if(this.transaction(false,()=>runs.recoveryMaintenanceDue(this.db,source,directory,producer,now)))this.transaction(true,()=>runs.recoveryMaintenance(this.db,source,directory,producer,now));}
  runRecoveryWork(job:runs.RecoveryJob) {return this.transaction(false,()=>runs.recoveryWork(this.db,job));}
  saveRunRecoveryWork(job:runs.RecoveryJob,work:runs.RecoveryWork) {return this.transaction(true,()=>runs.saveRecoveryWork(this.db,job,work));}
  claimRunRecovery(source:string,root:string,requestId?:string) { return this.transaction(true,()=>runs.claimRecovery(this.db,source,root,requestId)); }
  runRecoveryAlive(job:runs.RecoveryJob) { return this.transaction(false,()=>runs.recoveryAlive(this.db,job)); }
  publishRunHistory(job:runs.RecoveryJob,sessions:runs.HistoricalSession[],authorized=()=>true) { return this.transaction(true,()=>runs.publishHistory(this.db,job,sessions,authorized)); }
  finishRunRecovery(job:runs.RecoveryJob,state:'complete'|'partial'|'failed') { return this.transaction(true,()=>runs.finishRecovery(this.db,job,state)); }
  documentCaptures(r: CaptureRequest, cursor?: string) { return this.transaction(false, () => captureIndex(this.db, this.readBinding, r, cursor)); }
  documentComparison(r: CaptureRequest, before: number, after: number) { return this.transaction(false, () => captureComparison(this.db, this.readBinding, r, before, after)); }
  search(options: SearchOptions = {}) { return this.transaction(false, () => searchWindow(this.db, this.readBinding, options)); }
  searchState(storeId: string, keys: SearchKey[], relations = false) {
    return this.transaction(false, () => {
      const state = searchState(this.db, this.readBinding, storeId, keys);
      if (!relations) return state;
      // The selected key is first. Keep the other result keys as cheap point lookups.
      const row = state.data[0];
      return { ...state, planRelations: row.exists && row.revision !== null
        ? relationsAt(this.db, this.readBinding, { source: row.source, plan: row.plan, revision: row.revision, cleanupRev: row.cleanup.revision })
        : null };
    });
  }
  mentionCandidates(directory:string|null,alive?:()=>boolean) { return mentionCandidates(this.db,this.readBinding,directory,alive); }
  resumePlans(request: ResumeRequest, options: { now?: () => number } = {}) { return this.transaction(false, () => resumeSelection(this.db, this.readBinding, request, options.now)); }
  observeLoaded(source:string,installId:string,fingerprint:string) {
    this.transaction(true,()=>{
      // Optional additive runtime metadata: old v2 stores/readers remain valid.
      this.db.exec('CREATE TABLE IF NOT EXISTS loaded_activation(source TEXT PRIMARY KEY REFERENCES sources(id), install_id TEXT NOT NULL, fingerprint TEXT NOT NULL)');
      this.db.prepare('INSERT INTO loaded_activation VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET install_id=excluded.install_id,fingerprint=excluded.fingerprint').run(source,installId,fingerprint);
    });
  }
  loadedFingerprint(source:string,installId:string):string|null {
    return this.transaction(false,()=>{
      if(!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='loaded_activation'").get())return null;
      const row=this.db.prepare('SELECT fingerprint FROM loaded_activation WHERE source=? AND install_id=?').get(source,installId);
      return row?String(row.fingerprint):null;
    });
  }
  bindReads(sourceId:string,verified:boolean) {const source=this.db.prepare('SELECT verified FROM sources WHERE id=?').get(sourceId);need(source,'binding');this.readBinding={sourceId,verified:verified&&Boolean(source.verified)};}
  matchesReadBinding(binding: Envelope['sourceBinding']): boolean { return matchesReadBinding(this.readBinding, binding); }
  /** Source admitted by the service binding; callers still check current Store evidence. */
  verifiedReadSource(): string | null {
    return this.readBinding.verified ? this.readBinding.sourceId : null;
  }
  /** One consistent snapshot for a service projection that queries `db` itself.
   * It never nests: inside another transaction BEGIN fails and that transaction stays open.
   * Errors, a busy BEGIN included, reach the caller as thrown, and the schema version is its own check. */
  read<T>(action: () => T): T {
    this.db.exec('BEGIN');
    try { const value = action(); this.db.exec('COMMIT'); return value; }
    catch (error) { try { this.db.exec('ROLLBACK'); } catch { /* original diagnostic wins */ } throw error; }
  }
  private transaction<T>(write: boolean, action: () => T): T { return transaction(this.db, write, action); }
  registerSource(source: Source) {
    this.transaction(true, () => {
      const old = this.db.prepare('SELECT * FROM sources WHERE id=?').get(source.id);
      if (old) need(old.config_root === source.configRoot && old.data_root === source.dataRoot && Boolean(old.verified) === source.verified, 'binding');
      else this.db.prepare('INSERT INTO sources VALUES(?,?,?,?)').run(source.id,source.configRoot,source.dataRoot,Number(source.verified));
    });
  }
  setEnabled(enabled: boolean) { this.transaction(true, () => { this.db.prepare('UPDATE meta SET enabled=? WHERE singleton=1').run(Number(enabled)); }); }
  disableCaptureIfSupported() {
    this.transaction(true,()=>{
      runs.runStorageCompatibility(this.db);
      this.db.prepare('UPDATE meta SET enabled=0 WHERE singleton=1').run();
    });
  }
  /** Capture generation survives even an off/on interval between observations, including old writers. */
  installDelegationControl() {
    this.transaction(true, () => this.db.exec(`CREATE TABLE IF NOT EXISTS delegation_control(singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation INTEGER NOT NULL);
      INSERT OR IGNORE INTO delegation_control VALUES(1,0);
      CREATE TRIGGER IF NOT EXISTS delegation_capture_epoch AFTER UPDATE OF enabled ON meta WHEN NEW.enabled != OLD.enabled
      BEGIN UPDATE delegation_control SET generation=generation+1 WHERE singleton=1; END;`));
  }
  delegationControl() { return delegationControl(this.db); }
  validateDeclaration(value: unknown, actor: Actor) { return validateDeclaration(this.db, this.readBinding, value, actor); }
  get(source: string, id: string) { return this.transaction(false, () => raw(this.db, source,id)); }
  planRelations(r: PlanGraphRequest) { return planRelations(this.db, this.readBinding, r); }
  planGraph(r: PlanGraphRequest) { return planGraph(this.db, this.readBinding, r); }
  cleanup(action:CleanupAction,value:unknown) {
    need(!this.readOnly,'storage');
    const request=parseCleanup(action,value);
    try{return mutateCleanup(this.db,this.file,action,request,(write,fn)=>this.transaction(write,()=>{
      const result=fn();
      if(write&&action==='archive'&&request.active===true)runs.retireCleanupIntent(this.db,request.source,request.plan);
      return result;
    }));}catch(e){throw storageError(e);}
  }
  mainSessionKind(source: string, session: string) { return mainSessionKind(this.db, source, session); }
  list(options?: ListOptions) { return list(this.db, this.readBinding, options); }
  openSpecCandidates(r: OpenSpecCandidateRequest) { return openSpecCandidates(this.db, this.readBinding, r); }
  currentOpenSpecCandidates(candidates: OpenSpecCandidateKeys) { return currentOpenSpecCandidates(this.db, candidates); }
  detail(source: string, id: string, page = 0, relations = false): DetailPage { return detailPage(this.db, this.readBinding, source,id,page,undefined,relations); }
  /** Service-only bounded admission, sharing the unchanged legacy projection owner. */
  mentionDetail(source:string,id:string,page=0):MentionDetailPage { return detailPage(this.db, this.readBinding, source,id,page,1024*1024); }
  document(source: string, id: string, cursor?: number, captureId?: number) { return document(this.db, this.readBinding, source, id, cursor, captureId); }
  history(source: string, id: string, cursor?: number, limit?: number, scopeCounts?: boolean, afterRevision?: number) { return history(this.db, this.readBinding, source, id, cursor, limit, scopeCounts, afterRevision); }
  planActivity(source: string, plan: string, through: number) { return planActivity(this.db, this.readBinding, source, plan, through); }
  taskReportHistory(source: string, plan: string, item: string, revision: number, cursor?: string) { return taskReportHistory(this.db, this.readBinding, source, plan, item, revision, cursor); }
  closedPlanInsights(source: string, plan: string, revision: number) { return closedPlanInsights(this.db, this.readBinding, source, plan, revision); }
  changeDigest(request: ChangeDigestRequest) { return changeDigest(this.db, this.readBinding, request); }
  cancelPlan(value: unknown) { need(!this.readOnly,'storage'); return cancelPlan(this.db, this.readBinding, value); }
  apply(value: unknown, actor: Actor, capture?: Capture, child?: Actor, binding?: { generation: number; messageId: string; callId: string; observedAt: string }) : Receipt {
    return this.transaction(true,()=>applyMutation(this.db, this.readBinding, value,actor,capture,child,binding));
  }
}

export function openStore(file: string, options: StoreOptions, fresh?:FreshStoreInitialization) {
  let db: DatabaseSync | undefined, filesystemIdentity: string | null = null;
  try {
    if(fresh){
      requirePlatformWriteBoundary();
      need(fresh.token===freshStoreToken&&storeObject(lstatSync(file,{bigint:true}))===fresh.object,'binding');
      const directory = path.dirname(file);
      needsStoreObject(lstatSync(directory, { bigint: true }), true);
      if (!windows) need(realpathSync(directory) === directory, 'binding');
    } else {
      const admission = admitStoreFilesystem(file, options.create === true && !options.readOnly);
      file = admission.file;
      filesystemIdentity = admission.identity;
    }
    const existed = !!fresh || filesystemIdentity !== null;
    db = new DatabaseSync(file, { readOnly: options.readOnly ?? false });
    if(fresh)need(storeObject(lstatSync(file,{bigint:true}))===fresh.object,'binding');
    if (!existed) {if(windows)need(privatePaths([file]),'binding');else chmodSync(file, 0o600);}
    db.exec(`PRAGMA busy_timeout=${Math.max(0, Math.min(5000, options.busyMs ?? 1000))}; PRAGMA foreign_keys=ON;`);
    const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
    if (!existed||fresh) {
      db.exec('BEGIN IMMEDIATE');
      try { db.exec(SCHEMA); db.prepare("INSERT INTO meta VALUES(1,?,?,'openchamber-agent-progress')").run(fresh?.storeId??randomUUID(),fresh?0:1); installReceiptIndex(db); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    } else need(version === VERSION, 'schema');
    need(db.prepare('PRAGMA table_info(meta)').all().some(r=>r.name==='product'),'corrupt');
    need(db.prepare('SELECT product FROM meta WHERE singleton=1').get()?.product==='openchamber-agent-progress', 'corrupt');
    // Ordinary opens (including writable service handles) validate, never migrate.
    transaction(db, false,()=>receiptIndexInstalled(db!));
    return { db, file, filesystemIdentity };
  } catch (e) { db?.close(); if(e instanceof PlatformError)throw e;throw storageError(e); }
}
/** Journaled fresh creation only: exclusive reservation followed by NEW object
 * admission before the initial off/schema transaction. Partial files survive
 * failure and are never initialized by an ordinary create/open retry. */
export function createFresh<T extends {close():void}>(file:string,options:FreshStoreOptions,open:(fresh:FreshStoreInitialization)=>T):T {
  requirePlatformWriteBoundary();requirePlatformStoreFence(file);
  need(identifier(options.storeId)&&typeof options.validate==='function','binding');
  const parent=path.dirname(file),sidecars=SQLITE_SIDECAR_SUFFIXES.map(s=>file+s);
  const directory=(()=>{
    options.validate();
    need(path.isAbsolute(file)&&path.resolve(file)===file&&path.basename(file)==='progress.sqlite','binding');
    if(windows)need(windowsPaths([parent,file,...sidecars],true,file).every((p,i)=>p===[parent,file,...sidecars][i]),'binding');
    else need(realpathSync(parent)===parent,'binding');
    const stat=lstatSync(parent,{bigint:true});need(stat.isDirectory()&&!stat.isSymbolicLink()&&privatePaths([parent]),'binding');
    need(![file,...sidecars].some(p=>lstatSync(p,{throwIfNoEntry:false})),'binding');
    return storeObject(stat);
  })();
  requirePlatformWriteBoundary(STEP_HEADROOM_MS);
  const fd=openSync(file,'wx',0o600);
  try{
    const reserved=storeObject(fstatSync(fd,{bigint:true}));
    {
      if(windows)windowsPaths([parent,file,...sidecars],true,file);
      const stat=lstatSync(file,{bigint:true});
      need(storeObject(lstatSync(parent,{bigint:true}))===directory&&storeObject(stat)===reserved&&stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1n&&
        stat.size===0n&&privatePaths([parent,file])&&!sidecars.some(p=>lstatSync(p,{throwIfNoEntry:false})),'binding');
    }
    requirePlatformWriteBoundary();
    const store=open({token:freshStoreToken,storeId:options.storeId,object:reserved});
    try{fsyncSync(fd);syncDirectory(parent);return store;}catch(e){store.close();throw e;}
  }finally{closeSync(fd);}
}
export function afterRun(db: DatabaseSync, readBinding: ReadBinding, key:runs.DispatchKey,generation:number,child:Actor|undefined,disposition:'returned'|'failed-unconfirmed'|'unconfirmed') { return transaction(db, true,()=>{
  const i=runs.reservedIntent(db,key);
  const prior=i?.request.label===undefined?undefined:runs.reservationObservation(db,i);
  runs.afterRun(db,key,generation,child,disposition);
  if(!i||i.request.label!==undefined&&generation!==i.generation)return;
  const observation=i.request.label===undefined?undefined:runs.reservationObservation(db,i);
  if(!child||disposition!=='returned'||!runControlInTransaction(db, i.generation)||
    i.request.label!==undefined&&(prior?.state!=='pending'||observation?.state!=='returned'||observation.child!==child.sessionId)){
    runs.settleIntent(db,i,undefined,'dispatch-unconfirmed');return;
  }
  db.exec('SAVEPOINT run_binding');
  try{
    need(i.caller.sourceId===key.source&&i.caller.sessionId===key.parent,'binding');
    // Resolve through the existing identity owner populated by native before
    // capture; intent stores IDs only, never a duplicate private Actor snapshot.
    const stored=db.prepare('SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?').get(i.caller.sourceId,i.caller.sessionId);need(typeof stored?.actor==='string','binding');
    const actor=JSON.parse(stored.actor) as Actor;need(actor.sourceId===i.caller.sourceId&&actor.sessionId===i.caller.sessionId,'binding');
    const at=db.prepare("SELECT json_extract(payload,'$.dispatch.at') AS at FROM runs_rows WHERE id=?").get(i.dispatch!);need(Number.isSafeInteger(at?.at),'corrupt');
    // Preserve declaration/replay identity. Only the derived link may use the
    // current revision after complete transaction-local irrelevance proof.
    const rev=delegationRevision(db,readBinding,i);
    const receipt=applyMutation(db, readBinding, {op:'link',plan:i.request.plan,oid:i.bindOid,rev,child:child.sessionId,assign:i.request.assign},actor,undefined,child,{generation:delegationControl(db).generation,messageId:key.message,callId:key.call,observedAt:new Date(Number(at!.at)).toISOString()});db.exec('RELEASE run_binding');runs.settleIntent(db,i,receipt);
  }
  catch(e){db.exec('ROLLBACK TO run_binding; RELEASE run_binding');runs.settleIntent(db,i,undefined,storageError(e).code);}
}); }
function runControlInTransaction(db: DatabaseSync, generation:number){const c=runs.runControl(db);return c.enabled&&c.generation===generation;}
export function handoff(db: DatabaseSync, readBinding: ReadBinding, value:unknown,actor:Actor,now=Date.now(),epoch?:number,capture?:Capture) {
  const r=parseReportRequest(value);need(r.op==='handoff');need(readBinding.verified&&readBinding.sourceId===actor.sourceId,'source-unverified');
  const result=transaction(db, true,()=>{
    need(runs.runControl(db).enabled,'disabled');
    if(r.taskUpdate){
      const cleanup=cleanupInstalled(db)?cleanupState(db,actor.sourceId,r.taskUpdate.plan):undefined;
      need(cleanup?.state!=='deleted','not-found');need(cleanup?.state!=='archived','closed');
    }
    // Private replay bookkeeping lives in existing plan receipts, not public run claims.
    const old=db.prepare("SELECT plan,payload_hash,receipt FROM receipts WHERE source=? AND oid=? AND json_extract(receipt,'$._handoffChild')=? LIMIT 1").get(actor.sourceId,r.oid,actor.sessionId);
    const hash=digest(canonical({request:r,session:actor.sessionId,source:actor.sourceId}));
    if(old){
      need(old.payload_hash===hash,'operation-reused');
      const cleanup=cleanupInstalled(db)?cleanupState(db,actor.sourceId,String(old.plan)):undefined;
      need(cleanup?.state!=='deleted','not-found');need(cleanup?.state!=='archived','closed');
      need(runs.knownHandoff(db,actor.sourceId,actor.sessionId,r.oid),'not-found');
      const claim=runs.handoff(db,r,actor,now,epoch);
      if('error' in claim)return claim;
      const {_handoffChild,...receipt}=JSON.parse(String(old.receipt));
      return receipt;
    }
    if(!r.taskUpdate)return runs.handoff(db,r,actor,now,epoch);
    // Bare/legacy claims cannot certify a task mutation, even with identical prose.
    need(!runs.knownHandoff(db,actor.sourceId,actor.sessionId,r.oid),'operation-reused');
    const t=r.taskUpdate;
    need(!db.prepare('SELECT 1 FROM receipts WHERE source=? AND plan=? AND oid=?').get(actor.sourceId,t.plan,r.oid),'operation-reused');
    const previous=raw(db, actor.sourceId,t.plan);need(previous,'not-found');
    need(previous.sessionId!==actor.sessionId,'assignment');
    const taskReceipt=applyMutation(db, readBinding, {op:'change',oid:r.oid,...t},actor,capture);
    const claim=runs.handoff(db,r,actor,now,epoch);
    // Throw here: a claim refusal must roll back the tentative task change too.
    if('error' in claim)need(false,claim.error);
    const receipt={...claim,taskReceipt};
    db.prepare('UPDATE receipts SET payload_hash=?,receipt=? WHERE source=? AND plan=? AND oid=?').run(hash,JSON.stringify({...receipt,_handoffChild:actor.sessionId}),actor.sourceId,t.plan,r.oid);
    return receipt;
  });
  // A rejected retry can still have corrected an unsupported association.
  // Only expected caller refusals cross this boundary; storage faults roll back.
  if('error' in result)need(false,result.error);
  return result;
}
/** Bounded plan-only discovery; service owns query matching, ordering and display. */
export function mentionCandidates(db: DatabaseSync, readBinding: ReadBinding, directory:string|null,alive:()=>boolean=()=>true):MentionSearchRead {
  need(directory===null||typeof directory==='string'&&directory.length<=4096&&!directory.includes('\0'));
  const started=performance.now();
  return transaction(db, false,()=>{
    const storeId=db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id;
    need(typeof storeId==='string'&&storeId.length>0,'corrupt');
    const r:MentionSearchRead={storeId,binding:{...readBinding},candidates:[],limited:false,work:{planSlots:0,sessionSlots:0,inputBytes:0}};
    const checkpoint=()=>{need(alive(),'storage');if(performance.now()-started>=500){r.limited=true;return false;}return true;};
    const normalized=directoryFilter(directory??undefined),projects=new Set<string>();
    // Project association is trusted only after a complete bounded recorded-session scan.
    let sessionsComplete=false,projectUnknown=false;
    if(normalized!==undefined&&readBinding.verified&&readBinding.sourceId){
      let after='';
      const next=db.prepare('SELECT id,length(CAST(actor AS BLOB)) AS bytes,CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id>? ORDER BY id LIMIT 1');
      while(r.work.sessionSlots<512&&checkpoint()){
        const row=next.get(readBinding.sourceId,after);if(!row){sessionsComplete=true;break;}r.work.sessionSlots++;after=String(row.id);
        if(typeof row.actor!=='string'||r.work.inputBytes+Number(row.bytes)>16*1024*1024){r.limited=true;break;}
        r.work.inputBytes+=Number(row.bytes);
        let a:Actor;try{a=JSON.parse(row.actor);}catch{throw new ProgressError('corrupt');}
        need(a.sourceId===readBinding.sourceId&&a.sessionId===row.id&&typeof a.directory==='string','corrupt');
        if(directoryFilter(a.directory)===normalized){if(typeof a.projectId==='string'&&a.projectId.length>0&&a.projectId.length<=4096)projects.add(a.projectId);else projectUnknown=true;}
      }
      if(!sessionsComplete)r.limited=true;
    }
    const project=sessionsComplete&&!projectUnknown&&projects.size===1?[...projects][0]:undefined;
    let source='',id='';const installed=cleanupInstalled(db);
    const next=db.prepare('SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE (source,id)>(?,?) ORDER BY source,id LIMIT 1');
    const snapshot=db.prepare('SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?');
    let exhausted=false;
    while(r.work.planSlots<512&&checkpoint()){
      const row=next.get(source,id);if(!row){exhausted=true;break;}r.work.planSlots++;source=String(row.source);id=String(row.id);
      need(identifier(source)&&identifier(id),'corrupt');
      const state=installed?cleanupState(db,source,id):undefined;if(state&&state.state!=='visible')continue;
      const bytes=Number(row.bytes);if(bytes>1024*1024){r.limited=true;continue;}if(r.work.inputBytes+bytes>16*1024*1024){r.limited=true;break;}
      const text=snapshot.get(Math.min(1024*1024,16*1024*1024-r.work.inputBytes),source,id)?.snapshot;
      need(typeof text==='string','corrupt');r.work.inputBytes+=bytes;
      let p:PlanState;try{p=JSON.parse(text);}catch{throw new ProgressError('corrupt');}
      if(!validateDigestSnapshot(p,source,id,Number(row.revision))||typeof p.title!=='string'||!p.title.trim()||p.title.length>256||typeof p.directory!=='string'||p.directory.length>4096||!Array.isArray(p.links)||p.links.length>64){r.limited=true;continue;}
      const verified=db.prepare('SELECT verified FROM sources WHERE id=?').get(source)?.verified===1;
      const locality=normalized!==undefined&&directoryFilter(p.directory)===normalized?0:project&&verified&&source===readBinding.sourceId&&p.projectId===project?1:2;
      r.candidates.push({plan:summary(db, p),verified,locality});
    }
    r.limited ||= !exhausted;
    return r;
  });
}
export function matchesReadBinding(readBinding: ReadBinding, binding: Envelope['sourceBinding']): boolean {
  return binding.sourceId === readBinding.sourceId && binding.verified === readBinding.verified;
}
export function transaction<T>(db: DatabaseSync, write: boolean, action: () => T): T {
  try { db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN'); }
  catch (e) { throw storageError(e); }
  try { need(Number(db.prepare('PRAGMA user_version').get()!.user_version)===VERSION,'schema');const value = action(); db.exec('COMMIT'); return value; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* original diagnostic wins */ } throw storageError(e); }
}
export function delegationControl(db: DatabaseSync) {
  const row = db.prepare('SELECT enabled,generation FROM meta JOIN delegation_control USING(singleton)').get()!;
  return { enabled: row.enabled === 1, generation: Number(row.generation) };
}
export function validateDeclaration(db: DatabaseSync, readBinding: ReadBinding, value: unknown, actor: Actor) {
  const r = parseRequest(value); need(r.op === 'delegate');
  return transaction(db, false,()=>validateDeclarationMutation(db, readBinding, r,actor));
}
export function validateDeclarationMutation(db: DatabaseSync, readBinding: ReadBinding, r:Request,actor:Actor) {
    need(delegationControl(db).enabled, 'disabled');
    const source = db.prepare('SELECT verified FROM sources WHERE id=?').get(actor.sourceId);
    need(actor.verifiedSource && source?.verified === 1 && readBinding.verified && readBinding.sourceId === actor.sourceId, 'source-unverified');
    const state = cleanupInstalled(db) ? cleanupState(db,actor.sourceId,r.plan) : undefined;
    need(state?.state !== 'deleted','not-found'); need(state?.state !== 'archived','closed');
    const p = raw(db, actor.sourceId,r.plan); need(p,'not-found');
    need(p.sessionId === actor.sessionId,'assignment'); need(p.lifecycle === 'active','closed'); need(p.revision === r.rev,'conflict',p.revision);
    assignmentIDs(p,r.assign!);
    need(p.links.every(l => l.itemIds.every(id => !r.assign!.includes(id))), 'assignment');
    return delegationControl(db).generation;
}
export function raw(db: DatabaseSync, source: string, id: string): StoredPlan | undefined {
  const row = db.prepare('SELECT snapshot FROM plans WHERE source=? AND id=?').get(source,id);
  try { if(!row)return undefined;const p=JSON.parse(String(row.snapshot)) as StoredPlan;need(p.sourceId===source&&p.id===id&&Array.isArray(p.items)&&Array.isArray(p.links),'corrupt');for(const item of p.items)if(!currentBinding(item.assignmentBinding,p,item.id))delete item.assignmentBinding;return p; } catch { throw new ProgressError('corrupt'); }
}
export function planRelations(db: DatabaseSync, readBinding: ReadBinding, r: PlanGraphRequest) {
  return transaction(db, false, () => {
    need(identifier(r.source) && identifier(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    need(matchesReadBinding(readBinding, r.binding) &&
      db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id === r.storeId, 'conflict');
    const row = db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(r.source, r.plan);
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    need(row && state?.state !== 'deleted', 'not-found');
    need(row.revision === r.revision && (state?.generation ?? 0) === r.cleanupRev, 'conflict');
    return relationsAt(db, readBinding, r);
  });
}
export function relationsAt(db: DatabaseSync, readBinding: ReadBinding, { source, plan, revision, cleanupRev }: Pick<PlanGraphRequest, 'source' | 'plan' | 'revision' | 'cleanupRev'>) {
  if (!readBinding.verified || db.prepare('SELECT verified FROM sources WHERE id=?').get(source)?.verified !== 1) return null;
  return projectPlanRelations(db, { source, plan, revision, cleanupRev });
}
export function planGraph(db: DatabaseSync, readBinding: ReadBinding, r: PlanGraphRequest): PlanGraphRead {
  return transaction(db, false, () => {
    need(identifier(r.storeId) && identifier(r.source) && identifier(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    need(r.binding && r.binding.sourceId === readBinding.sourceId && r.binding.verified === readBinding.verified, 'conflict');
    const meta = db.prepare('SELECT CASE WHEN length(store_id)<=80 THEN store_id END AS store_id FROM meta WHERE singleton=1').get();
    need(meta?.store_id === r.storeId, 'conflict');
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    need(state?.state !== 'deleted', 'not-found');
    const row = db.prepare('SELECT revision, CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?').get(GRAPH_LIMITS.inputBytes, r.source, r.plan);
    need(row, 'not-found'); graphCheck(typeof row.snapshot === 'string');
    let p: unknown; try { p = JSON.parse(row.snapshot); } catch { throw new ProgressError('corrupt'); }
    graphCheck(graphRecord(p) && p.id === r.plan && p.sourceId === r.source && p.revision === row.revision);
    graphCheck(graphInteger(p.revision, 1) && graphInteger(p.structuralRevision, 1) && p.structuralRevision <= p.revision);
    const generation = state?.generation ?? 0;
    graphCheck(graphInteger(generation) && (!state || state.state === 'visible' || state.state === 'archived'));
    need(p.revision === r.revision && generation === r.cleanupRev, 'conflict');
    const items = graphItems(p.items);
    return { protocolVersion: 2, schemaVersion: 2, planGraph: 1, storeId: r.storeId, sourceBinding: { ...readBinding }, source: r.source, plan: r.plan,
      revision: p.revision, structuralRevision: p.structuralRevision, cleanup: { state: state?.state === 'archived' ? 'archived' : 'visible', revision: generation }, complete: true, itemCount: items.length, items };
  });
}
/** One bounded keyed read per plan. Missing/malformed parent identity is never top-level. */
export function mainSessionKind(db: DatabaseSync, source: string, session: string): import('./needs-you.ts').MainSessionKind {
  const row = db.prepare('SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?').get(source, session);
  try {
    const a = JSON.parse(String(row?.actor));
    if (!a || a.sourceId !== source || a.sessionId !== session) return 'unknown';
    if (a.parentId === null) return 'top-level';
    return identifier(a.parentId) ? 'subagent' : 'unknown';
  } catch { return 'unknown'; }
}
export function summary(db: DatabaseSync, p: StoredPlan): PlanSummary {
  // The service-only annotation is never trusted from a stored snapshot.
  const { items, links: _links, boundCanonicalPath:_bound, turnObservation:_turn, childPlans:_children, ...rest } = p as StoredPlan & {turnObservation?: unknown; childPlans?: unknown};
  const state=cleanupInstalled(db)?cleanupState(db,p.sourceId,p.id):undefined;
  return { ...rest, mainSessionKind: mainSessionKind(db, p.sourceId, p.sessionId), ...(state?{cleanup:{state:state.state as 'visible'|'archived',revision:Number(state.generation)}}:{}), counts: countItems(items), working: items.filter(i => i.kind === 'task' && i.status === 'working').map(i => i.id) };
}
export function metadata(db: DatabaseSync, readBinding: ReadBinding): Envelope {
  const meta = db.prepare('SELECT * FROM meta WHERE singleton=1').get()!;
  const sources = db.prepare('SELECT * FROM sources ORDER BY id').all().map(r => ({ id: String(r.id), configRoot: String(r.config_root), dataRoot: String(r.data_root), verified: Boolean(r.verified) }));
  return { protocolVersion: VERSION, schemaVersion: VERSION, storeId: String(meta.store_id), sources, sourceBinding:{...readBinding}, captureEnabled: Boolean(meta.enabled), coverage: 'recorded-only', diagnostics: [...(!meta.enabled ? ['capture-disabled'] : []), ...(sources.some(s => !s.verified) ? ['source-unverified'] : []),...(!readBinding.verified?['host-source-binding-unverified']:[])] };
}
export function list(db: DatabaseSync, readBinding: ReadBinding, options: ListOptions = {}) {
  return transaction(db, false, () => {
    const limit = options.limit ?? LIMITS.pageSize; const cursor = options.cursor ?? 0;
    need(options.archived===undefined||options.archived==='exclude'||options.archived==='only');
    const installed=cleanupInstalled(db);
    const cleanupWhere=installed?` AND ${options.archived==='only'?'':'NOT '}EXISTS(SELECT 1 FROM cleanup_state cs WHERE cs.source=plans.source AND cs.plan=plans.id AND cs.state='archived')`:options.archived==='only'?' AND 0':'';
    need(Number.isSafeInteger(cursor) && cursor >= 0 && Number.isInteger(limit) && limit > 0 && limit <= LIMITS.maxPageSize);
    // JSON predicates select only known fields; values always remain bound parameters.
    const where = ['(? IS NULL OR source=?)',`(? IS NULL OR json_extract(snapshot,'$.sessionId')=? OR EXISTS(SELECT 1 FROM json_each(plans.snapshot,'$.links') j WHERE json_extract(j.value,'$.sessionId')=?) OR EXISTS(SELECT 1 FROM contributions c WHERE c.source=plans.source AND c.plan=plans.id AND json_extract(c.payload,'$.attributedSessionId')=?))`,`(? IS NULL OR ${directoryMatch()})`].join(' AND ');
    const directory=directoryFilter(options.directory)??null;
    const rows = db.prepare(`SELECT snapshot FROM plans WHERE ${where}${cleanupWhere} ORDER BY source,id LIMIT ? OFFSET ?`).all(options.source ?? null,options.source ?? null,options.session ?? null,options.session ?? null,options.session ?? null,options.session ?? null,directory,...directoryMatchParameters(directory,directory),limit+1,cursor);
    const binding = readBinding;
    const childRollup = options.childPlans && binding.verified && binding.sourceId &&
      db.prepare('SELECT verified FROM sources WHERE id=?').get(binding.sourceId)?.verified === 1
      ? childPlanRollups(db, binding.sourceId) : null;
    const data = rows.slice(0,limit).map(r => {
      const plan = summary(db, JSON.parse(String(r.snapshot)));
      const childPlans = plan.sourceId === binding.sourceId ? childRollup?.(plan.id) : undefined;
      return childPlans ? { ...plan, childPlans } : plan;
    });
    return { ...metadata(db, readBinding), data, nextCursor: rows.length > limit ? String(cursor+limit) : null };
  });
}
/** Service-only: both passes and archive states share one snapshot, including binding and cleanup facts. */
export function openSpecCandidates(db: DatabaseSync, readBinding: ReadBinding, r: OpenSpecCandidateRequest): { candidates: OpenSpecCandidate[]; limited: boolean; failed: boolean } {
  return transaction(db, false, () => {
    const { pageSize, firstPassPages, secondPassPages } = r;
    need(Number.isInteger(pageSize) && pageSize > 0 && pageSize <= OPEN_SPEC_CANDIDATE_LIMITS.pageSize &&
      Number.isInteger(firstPassPages) && firstPassPages >= 0 && firstPassPages <= OPEN_SPEC_CANDIDATE_LIMITS.firstPassPages &&
      Number.isInteger(secondPassPages) && secondPassPages >= 0 && secondPassPages <= OPEN_SPEC_CANDIDATE_LIMITS.secondPassPages);
    need(matchesReadBinding(readBinding, r.binding) && db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id === r.storeId, 'binding');
    const { sourceId, verified } = r.binding;
    need(verified && sourceId !== null && db.prepare('SELECT verified FROM sources WHERE id=?').get(sourceId)?.verified === 1, 'source-unverified');

    const installed = cleanupInstalled(db);
    const first = recordedDirectorySpelling(r.directories[0]);
    const second = directoryFilter(r.directories[1]) ?? first;
    const candidates: OpenSpecCandidate[] = [];
    const seen = new Set<string>();
    let limited = false, failed = false, readPage = false;
    for (const local of [true, false]) {
      const pages = local ? firstPassPages : secondPassPages;
      for (const archived of [false, true]) {
        if (!installed && archived) continue;
        try {
          if (!pages) { if (!local) limited = true; continue; }
          const cleanupJoin = installed ? ' LEFT JOIN cleanup_state cs ON cs.source=plans.source AND cs.plan=plans.id' : '';
          const membership = installed ? archived ? " AND cs.state='archived'" : " AND (cs.state IS NULL OR cs.state='visible')" : '';
          const statement = db.prepare(`SELECT plans.id, plans.revision,
            json_extract(plans.snapshot,'$.title') AS title,
            json_extract(plans.snapshot,'$.reportedAt') AS reported_at,
            json_extract(plans.snapshot,'$.lifecycle') AS lifecycle,
            json_extract(plans.snapshot,'$.document.canonicalPath') AS canonical_path,
            json_extract(plans.snapshot,'$.document.captureId') AS capture_id,
            json_extract(plans.snapshot,'$.boundCanonicalPath') AS bound_path,
            ${installed ? 'cs.state, cs.generation' : 'NULL AS state, NULL AS generation'}
            FROM plans${cleanupJoin} WHERE plans.source=?${membership}${local ? ` AND ${directoryMatch()}` : ''}
            ORDER BY plans.id LIMIT ? OFFSET ?`);
          for (let page = 0; page < pages; page++) {
            const rows = statement.all(sourceId, ...(local ? directoryMatchParameters(first, second) : []), pageSize + 1, page * pageSize);
            for (const row of rows.slice(0, pageSize)) {
              const { id, revision, title, reported_at: reportedAt, lifecycle, canonical_path: canonicalPath } = row;
              need(typeof id === 'string' && typeof revision === 'number', 'corrupt');
              if (seen.has(id)) continue;
              // A failed rebind can retain the previous capture. The private binding
              // must positively identify its canonical path; never return that binding.
              if (!row.capture_id || typeof canonicalPath !== 'string' || !canonicalPath || row.bound_path !== canonicalPath) continue;
              need(typeof title === 'string' && typeof reportedAt === 'string' &&
                (lifecycle === 'active' || lifecycle === 'finished' || lifecycle === 'failed' || lifecycle === 'cancelled'), 'corrupt');
              seen.add(id);
              const cleanup = row.state == null ? undefined : { state: archived ? 'archived' as const : 'visible' as const, revision: Number(row.generation) };
              candidates.push({ id, sourceId, revision, title, reportedAt, lifecycle, canonicalPath, cleanup });
            }
            readPage = true;
            if (rows.length <= pageSize) break;
            if (!local && page === pages - 1) limited = true;
          }
        } catch (error) {
          if (!readPage) throw error;
          failed = true;
        }
      }
    }
    return { candidates, limited, failed };
  });
}
/** Recheck associations after later detail/history reads, even for ambiguous plans. */
export function currentOpenSpecCandidates(db: DatabaseSync, candidates: OpenSpecCandidateKeys): Set<string> {
  return transaction(db, false, () => {
    const installed = cleanupInstalled(db);
    const revision = db.prepare('SELECT revision FROM plans WHERE source=? AND id=?');
    const current = new Set<string>();
    for (const p of candidates) {
      const row = revision.get(p.sourceId, p.id);
      const cleanup = installed ? cleanupState(db, p.sourceId, p.id) : undefined;
      if (row?.revision === p.revision && cleanup?.state !== 'deleted' && (cleanup?.generation ?? 0) === (p.cleanup?.revision ?? 0)) current.add(p.id);
    }
    return current;
  });
}
export function detailPage(db: DatabaseSync, readBinding: ReadBinding, source: string, id: string, page: number, snapshotBytes?:number, relations = false): MentionDetailPage & DetailPage {
  return transaction(db, false, () => {
    if(snapshotBytes!==undefined){const row=db.prepare('SELECT length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id=?').get(source,id);need(row,'not-found');need(Number(row.bytes)<=snapshotBytes,'storage');}
    need(Number.isSafeInteger(page) && page >= 0); const p = raw(db, source,id); need(p, 'not-found');
    const start = page * LIMITS.pageSize;
    // Mention pages cover revision slots, not just reports. Verify cancellations
    // in the same transaction using the fixed actor marker, not a missing report.
    const rows = snapshotBytes===undefined
      ? db.prepare('SELECT payload FROM contributions WHERE source=? AND plan=? ORDER BY revision LIMIT ? OFFSET ?').all(source,id,LIMITS.pageSize+1,start)
      : db.prepare(`
          SELECT r.revision, r.actor=? AS user_cancel, c.revision AS contribution_revision,
            CASE WHEN length(CAST(c.payload AS BLOB))<=16384 THEN c.payload END AS payload
          FROM revisions r LEFT JOIN contributions c ON c.source=r.source AND c.plan=r.plan AND c.revision=r.revision
          WHERE r.source=? AND r.plan=? AND r.revision>? ORDER BY r.revision LIMIT ?
        `).all(userCancelActor,source,id,start,LIMITS.pageSize+1);
    if(snapshotBytes!==undefined)for(const [i,r] of rows.entries()){
      need(r.revision===start+i+1,'conflict');
      if(r.user_cancel===1)need(r.contribution_revision===null,'conflict');
      else {need(r.contribution_revision!==null,'conflict');need(typeof r.payload==='string','storage');}
    }
    const contributions:Contribution[]=[],userCancelRevisions:number[]=[];
    for(const r of rows.slice(0,LIMITS.pageSize)){
      if(r.user_cancel===1)userCancelRevisions.push(Number(r.revision));
      else contributions.push(JSON.parse(String(r.payload)) as Contribution);
    }
    const plan = summary(db, p);
    const pageItems = p.items.slice(start,start+LIMITS.pageSize);
    const origins = snapshotBytes === undefined ? discoveryOrigins(db,source,id,pageItems.map(i => i.id)) : new Map<string,string>();
    return { ...metadata(db, readBinding), ...(snapshotBytes===undefined?{}:{assembly:{itemCount:p.items.length,userCancelRevisions}}), plan, links: p.links,
      ...(relations && page === 0 ? { planRelations: relationsAt(db, readBinding, { source, plan: id, revision: p.revision, cleanupRev: plan.cleanup?.revision ?? 0 }) } : {}),
      items: { data: pageItems.map(i => {
        const { blocker, ...base } = i;
        const origin = origins.get(i.id);
        const item = origin ? { ...base, discoveredFrom: origin } : base;
        return p.lifecycle === 'active' && i.kind === 'task' && i.status === 'blocked' && validBlockerAnnotation(blocker,p.revision) ? { ...item,blocker } : item;
      }), nextCursor: p.items.length > start+LIMITS.pageSize ? String(page+1) : null },
      contributions: { data: contributions, nextCursor: rows.length > LIMITS.pageSize ? String(page+1) : null },
    };
  });
}
export function document(db: DatabaseSync, readBinding: ReadBinding, source: string, id: string, cursor = 0, captureId?: number): Envelope & DocumentRead {
  return transaction(db, false, () => {
    need(Number.isSafeInteger(cursor) && cursor >= 0); const p = raw(db, source,id); need(p,'not-found');
    if(captureId!==undefined)need(Number.isSafeInteger(captureId)&&captureId>0);
    const chosen = captureId ?? p.document.captureId;
    const capture = chosen === undefined ? undefined : db.prepare('SELECT * FROM captures WHERE id=? AND source=? AND plan=?').get(chosen,source,id);
    if(captureId!==undefined)need(capture,'not-found');
    const historical = capture && chosen !== p.document.captureId;
    const envelope = metadata(db, readBinding);if(historical)envelope.diagnostics.push('historical-capture');
    const document = historical ? {state:'captured' as const,path:String(capture.canonical_path),canonicalPath:String(capture.canonical_path),captureId:Number(capture.id),hash:String(capture.hash),capturedAt:String(capture.captured_at),checklistSynchronized:false,currentFile:'not-rechecked' as const} : p.document;
    const chars = capture ? Array.from(String(capture.text)) : null;
    return { ...envelope, document, text: chars ? chars.slice(cursor,cursor+16_384).join('') : null, nextCursor: chars && chars.length > cursor+16_384 ? String(cursor+16_384) : null };
  });
}
export function history(db: DatabaseSync, readBinding: ReadBinding, source: string, id: string, cursor = 0, limit = LIMITS.pageSize as number, scopeCounts = false, afterRevision?: number) {
  return transaction(db, false, () => {
    need(Number.isSafeInteger(cursor) && cursor >= 0 && Number.isInteger(limit) && limit > 0 && limit <= LIMITS.maxPageSize);
    need(raw(db, source,id),'not-found');
    if (afterRevision !== undefined) need(scopeCounts && Number.isSafeInteger(afterRevision) && afterRevision >= 0);
    const rows = afterRevision === undefined
      ? db.prepare('SELECT snapshot, actor=? AS user_cancel FROM revisions WHERE source=? AND plan=? ORDER BY revision LIMIT ? OFFSET ?').all(userCancelActor,source,id,limit+1,cursor)
      : db.prepare('SELECT snapshot, actor=? AS user_cancel FROM revisions WHERE source=? AND plan=? AND revision>? AND revision<=? ORDER BY revision LIMIT ?').all(userCancelActor,source,id,afterRevision,afterRevision+limit,limit);

    return { ...metadata(db, readBinding), data: rows.slice(0,limit).map(r => {
      const p = JSON.parse(String(r.snapshot)) as PlanState;
      const attribution: HistoryAttribution = r.user_cancel === 1 ? {actor:'user'} : {};
      return { revision:p.revision,structuralRevision:p.structuralRevision,lifecycle:p.lifecycle,reportedAt:p.reportedAt,...(scopeCounts ? { counts: countItems(p.items) } : {}),...attribution };
    }), nextCursor: rows.length > limit ? String(cursor+limit) : null };
  });
}
export function planActivity(db: DatabaseSync, readBinding: ReadBinding, source: string, plan: string, through: number): PlanActivityWindow {
  need(identifier(source) && identifier(plan) && Number.isSafeInteger(through) && through > 0);
  return transaction(db, false, () => activityRows(db, readBinding, source, plan, through));
}
function activityRows(db: DatabaseSync, readBinding: ReadBinding, source: string, plan: string, through: number, first?: number): PlanActivityWindow {
  const live = db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(source, plan);
  const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
  need(live && cleanup?.state !== 'deleted', 'not-found');
  const cleanupRev = cleanup?.generation ?? 0;
  need(graphInteger(live.revision, 1) && graphInteger(cleanupRev), 'corrupt');
  need(through <= live.revision);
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
  need(revisions.length === through - oldest + 1, 'corrupt');
  const rows = revisions.map((r, i): PlanActivityRow => {
    const revision = through - i;
    need(r.revision === revision && r.matching_snapshot === 1, 'corrupt');
    if (r.user_cancel === 1 || r.contribution_revision === null) {
      need(r.contribution_revision === null && (r.user_cancel !== 1 || r.cancelled === 1) && activityTime(r.recorded_at), 'corrupt');
      return { revision, reportedAt: r.recorded_at, kind: r.user_cancel === 1 ? 'user' : 'unavailable' };
    }
    need(typeof r.contribution === 'string', 'corrupt');
    const c: unknown = JSON.parse(r.contribution);
    need(graphRecord(c) && c.revision === revision && activityTime(c.reportedAt) &&
      identifier(c.reporterSessionId) && c.reporterSessionId === r.reporter && r.matching_actor_source === 1 &&
      identifier(c.attributedSessionId) &&
      (c.mode === 'direct' && c.reporterSessionId === c.attributedSessionId ||
        c.mode === 'parent-relay' && r.coordinator === 1 && c.reporterSessionId !== c.attributedSessionId) &&
      Array.isArray(c.itemIds) && c.itemIds.length <= 50 && c.itemIds.every(identifier) &&
      new Set(c.itemIds).size === c.itemIds.length, 'corrupt');
    return { revision, reportedAt: c.reportedAt, kind: 'report', mode: c.mode,
      reporterSessionId: c.reporterSessionId, attributedSessionId: c.attributedSessionId, itemIds: c.itemIds };
  });
  const storeId = db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id;
  need(identifier(storeId), 'corrupt');
  return { protocolVersion: VERSION, schemaVersion: VERSION, planActivity: 1,
    storeId, sourceBinding: { ...readBinding }, source, plan, cleanupRev, rows, nextThrough: oldest === 1 ? null : oldest - 1 };
}
export function taskReportHistory(db: DatabaseSync, readBinding: ReadBinding, source: string, plan: string, item: string, revision: number, cursor?: string) {
  need(identifier(source) && identifier(plan) && identifier(item) && Number.isSafeInteger(revision) && revision > 0);
  return transaction(db, false, () => {
    const live = db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(source, plan);
    need(live, 'not-found');
    need(live.revision === revision, 'conflict');
    const storeId = db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id;
    need(identifier(storeId), 'corrupt');
    const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    need(cleanup?.state !== 'deleted', 'not-found');
    const cleanupRev = cleanup?.generation ?? 0;
    type Sample = { revision: number; status: Item['status']; reason?: string };
    const cursorFor = (from: number, seed = '') => {
      const fields = [storeId, readBinding, cleanupRev, source, plan, item, revision, from, seed];
      const signature = createHmac('sha256', taskCursorKey).update(JSON.stringify(fields)).digest('hex');
      return [from, signature, ...(seed ? [seed] : [])].join('.');
    };
    const [position, , seed = ''] = cursor?.split('.') ?? [];
    const from = cursor === undefined ? revision : Number(position);
    need(cursor === undefined || (cursor.length <= 8192 && Number.isSafeInteger(from) && from > 0 &&
      (from < revision || (from === revision && seed)) && cursor === cursorFor(from, seed)), 'conflict');
    const lookup = db.prepare(`SELECT length(CAST(snapshot AS BLOB)) AS bytes,
      CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM revisions WHERE source=? AND plan=? AND revision=?`);
    let budget: number = DIGEST_LIMITS.bytes;
    let complete = false;
    // A signed, already-validated sample lets two large adjacent snapshots be compared
    // across requests without raising the per-request byte budget.
    const samples: Sample[] = [];
    let itemIndex = -1;
    if (seed) {
      // The cursor contains only an array index. Keep task text and blocker reasons out of URLs.
      const prefix = '$.items[' + seed + ']';
      const row = db.prepare(`SELECT json_extract(snapshot, ?) AS id, json_extract(snapshot, ?) AS kind,
        json_extract(snapshot, ?) AS status,
        CASE WHEN json_type(snapshot, ?) = 'object' AND length(CAST(json_extract(snapshot, ?) AS BLOB)) <= 8192
          THEN json_extract(snapshot, ?) END AS blocker FROM revisions
        WHERE source=? AND plan=? AND revision=?`).get(prefix + '.id', prefix + '.kind', prefix + '.status',
          prefix + '.blocker', prefix + '.blocker', prefix + '.blocker', source, plan, from);
      need(row && row.id === item && row.kind === 'task' && ['pending','working','blocked','done','skipped'].includes(String(row.status)), 'corrupt');
      const blocker = typeof row.blocker === 'string' ? JSON.parse(row.blocker) : null;
      const reason = row.status === 'blocked' && validBlockerAnnotation(blocker, from) ? blocker.reason : undefined;
      samples.push({ revision: from, status: row.status as Item['status'], ...(reason ? { reason } : {}) });
    }
    let budgetBoundary = false;
    for (let rev = from - samples.length; rev >= 1 && samples.length <= LIMITS.pageSize; rev--) {
      const row = lookup.get(budget, source, plan, rev);
      if (!row || typeof row.snapshot !== 'string') {
        budgetBoundary = !!row && Number(row.bytes) > budget && Number(row.bytes) <= DIGEST_LIMITS.bytes;
        break;
      }
      budget -= Number(row.bytes);
      let snapshot: DigestSnapshot | null;
      let raw: PlanState;
      try { raw = JSON.parse(row.snapshot); snapshot = validateDigestSnapshot(raw, source, plan, rev); } catch { break; }
      if (!snapshot) break;
      itemIndex = snapshot.items.findIndex(i => i.id === item && i.kind === 'task');
      const current = snapshot.items[itemIndex];
      if (!current) { need(rev !== revision, 'not-found'); complete = true; break; }
      const blocker = raw.items[itemIndex].blocker;
      const reason = current.status === 'blocked' && validBlockerAnnotation(blocker, rev) ? blocker.reason : undefined;
      samples.push({ revision: rev, status: current.status, ...(reason ? { reason } : {}) });
      if (rev === 1) complete = true;
    }
    need(samples.length, 'corrupt');
    const identity = { protocolVersion: VERSION, schemaVersion: VERSION, taskHistory: 1, storeId,
      sourceBinding: { ...readBinding }, cleanupRev, source, plan, item, revision, from };
    if (budgetBoundary && samples.length === 1) {
      const resume = cursorFor(from, String(itemIndex));
      return { ...identity, oldest: from, complete: false, rows: [], missingAttribution: false, nextCursor: null, resume };
    }
    const page = budgetBoundary ? samples.slice(0, -1) : samples.slice(0, LIMITS.pageSize);
    const oldest = page[page.length - 1].revision;
    const nextCursor = samples.length > page.length ? cursorFor(oldest - 1) : null;
    if (nextCursor) complete = false;
    const activity = activityRows(db, readBinding, source, plan, from, oldest);
    const rows = page.flatMap((sample, i) => {
      const event = activity.rows[i];
      const report = event.kind === 'report' && event.itemIds.includes(item)
        ? { mode: event.mode, reporterSessionId: event.reporterSessionId, attributedSessionId: event.attributedSessionId } : null;
      const before = samples[i + 1]?.status ?? null;
      const added = complete && i === samples.length - 1;
      if (!report && !added && (before === null || before === sample.status)) return [];
      return [{ ...sample, before, added, report, reportedAt: event.reportedAt }];
    });
    return { ...identity, oldest, nextCursor, complete, rows, missingAttribution: activity.rows.some(row => row.kind === 'unavailable') };
  });
}
export function closedPlanInsights(db: DatabaseSync, readBinding: ReadBinding, source: string, plan: string, revision: number) {
  need(identifier(source) && identifier(plan) && Number.isSafeInteger(revision) && revision > 0);
  return transaction(db, false, () => {
    const live = db.prepare("SELECT revision,json_extract(snapshot,'$.lifecycle') AS lifecycle,json_extract(snapshot,'$.id') AS id,json_extract(snapshot,'$.sourceId') AS source,json_extract(snapshot,'$.revision') AS head FROM plans WHERE source=? AND id=?").get(source, plan);
    need(live, 'not-found');
    need(live.id === plan && live.source === source && live.head === live.revision, 'corrupt');
    need(live.revision === revision && live.lifecycle !== 'active', 'conflict');
    need(['finished', 'failed', 'cancelled'].includes(String(live.lifecycle)), 'corrupt');
    const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    need(cleanup?.state !== 'deleted', 'not-found');
    const storeId = db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id;
    need(identifier(storeId), 'corrupt');
    const lookup = db.prepare(`SELECT actor=? AS user_cancel,
      CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM revisions WHERE source=? AND plan=? AND revision=?`);
    let budget: number = DIGEST_LIMITS.bytes;
    let oldest: number | null = null, firstTime: number | null = null, lastReport: number | null = null;
    let next: DigestSnapshot | null = null, nextWasReport = false;
    let blockedMs = 0, measuredInterval = false;
    const now = Date.now();
    for (let r = revision; r > 0 && revision - r < DIGEST_LIMITS.snapshots; r--) {
      const row = lookup.get(userCancelActor, budget, source, plan, r);
      if (typeof row?.snapshot !== 'string') break;
      budget -= Buffer.byteLength(row.snapshot);
      let current: DigestSnapshot | null;
      try { current = validateDigestSnapshot(JSON.parse(row.snapshot), source, plan, r); } catch { break; }
      if (!current || (r === revision && current.lifecycle !== live.lifecycle)) break;
      const report = row.user_cancel !== 1;
      if (!report && current.lifecycle !== 'cancelled') break;
      const time = Date.parse(current.reportedAt);
      if (time > now || (firstTime !== null && time > firstTime)) break;
      if (report && nextWasReport && next && firstTime !== null && current.lifecycle === 'active' && time < firstTime) {
        const endTasks = new Set(next.items.filter(i => i.kind === 'task').map(i => i.id));
        const blocked = current.items.filter(i => i.kind === 'task' && i.status === 'blocked' && endTasks.has(i.id));
        blockedMs += blocked.length * (firstTime - time);
        measuredInterval = true;
      }
      if (report) lastReport ??= time;
      oldest = r; firstTime = time; next = current; nextWasReport = report;
    }
    const span = oldest === 1 && lastReport !== null && firstTime !== null ? lastReport - firstTime : null;
    return { protocolVersion: VERSION, schemaVersion: VERSION, planInsights: 1, storeId, sourceBinding: { ...readBinding },
      source, plan, revision, cleanupRev: cleanup?.generation ?? 0, oldest,
      spanMs: span !== null && span > 0 && Number.isSafeInteger(span) ? span : null,
      blockedMs: measuredInterval && Number.isSafeInteger(blockedMs) ? blockedMs : null };
  });
}
export function changeDigest(db: DatabaseSync, readBinding: ReadBinding, request: ChangeDigestRequest): ChangeDigest {
  const { source, plan, to, after, cleanupRev } = request;
  need(Number.isSafeInteger(to) && to > 0 && (after === undefined || Number.isSafeInteger(after) && after > 0 && after <= to) && Number.isSafeInteger(cleanupRev) && cleanupRev >= 0);
  return transaction(db, false, () => {
    const storeId = String(db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()!.store_id);
    need(storeId === request.storeId, 'conflict');
    const live = db.prepare("SELECT revision,json_extract(snapshot,'$.lifecycle') AS lifecycle,json_extract(snapshot,'$.id') AS id,json_extract(snapshot,'$.sourceId') AS sourceId,json_extract(snapshot,'$.revision') AS snapshotRevision FROM plans WHERE source=? AND id=?").get(source, plan);
    need(live, 'not-found');
    need(live.id === plan && live.sourceId === source && live.snapshotRevision === live.revision && Number.isSafeInteger(live.revision) && Number(live.revision) > 0 && ['active','finished','cancelled','failed'].includes(String(live.lifecycle)), 'corrupt');
    const state = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    need(state?.state !== 'deleted', 'not-found');
    const cleanup = { state: (state?.state ?? 'visible') as 'visible' | 'archived', revision: Number(state?.generation ?? 0) };
    need(cleanup.revision === cleanupRev, 'conflict'); need(to <= Number(live.revision));
    const result: ChangeDigest = {
      protocolVersion: 2, schemaVersion: 2, storeId, sourceBinding: { ...readBinding }, source, plan, cleanup,
      interval: { after: after ?? null, to, targetLifecycle: null, targetReportedAt: null, latestRevision: Number(live.revision), currentLifecycle: live.lifecycle as ChangeDigest['interval']['currentLifecycle'], coverageStart: null, coverageEnd: null, coverageStartReportedAt: null, coverageEndReportedAt: null },
      availability: 'target-unavailable', complete: false, reasons: [], validTarget: false,
      counts: { before: null, after: null, scope: null }, summary: { unit: 'transitions', events: emptyEvents() }, tasks: [],
      details: { omittedTasks: false, omittedTaskCount: 0, truncated: false }, work: { intervalSnapshots: 0, baselineLookups: 0, inputBytes: 0 },
    };
    const reason = (r: DigestReason) => { if (!result.reasons.includes(r)) result.reasons.push(r); };
    const load = (revision: number, baseline = false): DigestSnapshot | null => {
      if (baseline) result.work.baselineLookups++; else result.work.intervalSnapshots++;
      const remaining = DIGEST_LIMITS.bytes - result.work.inputBytes;
      // SQLite measures before returning text; oversized input never reaches JSON.parse.
      const row = db.prepare('SELECT length(CAST(snapshot AS BLOB)) AS bytes,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot ELSE NULL END AS snapshot FROM revisions WHERE source=? AND plan=? AND revision=?').get(remaining, source, plan, revision);
      if (!row) { reason('missing-snapshot'); return null; }
      if (Number(row.bytes) > remaining) { reason('byte-bound'); return null; }
      result.work.inputBytes += Number(row.bytes);
      let p: DigestSnapshot | null = null;
      try { p = validateDigestSnapshot(JSON.parse(String(row.snapshot)), source, plan, revision); } catch { /* qualified below */ }
      if (!p) reason('invalid-snapshot');
      return p;
    };
    const target = load(to);
    if (!target) return result;
    result.validTarget = true; result.interval.targetLifecycle = target.lifecycle; result.interval.targetReportedAt = target.reportedAt;
    result.interval.coverageStart = result.interval.coverageEnd = to;
    result.interval.coverageStartReportedAt = result.interval.coverageEndReportedAt = target.reportedAt;
    result.counts.after = countItems(target.items);
    if (after === undefined) { result.availability = 'initial'; result.complete = true; return result; }
    const baseline = after === to ? target : load(after, true);
    result.availability = baseline ? 'comparison' : 'baseline-unavailable';
    if (baseline) result.counts = endpointCounts(baseline, target);
    let newer = target;
    while (newer.revision > after) {
      if (result.work.intervalSnapshots >= DIGEST_LIMITS.snapshots) { reason('revision-bound'); break; }
      const expected = newer.revision - 1;
      // A separately loaded baseline may close only an adjacent pair, never a gap.
      let older: DigestSnapshot | null;
      if (expected === after) { result.work.intervalSnapshots++; older = baseline; }
      else older = load(expected);
      if (!older) { if (expected !== after) reason('gap'); break; }
      if (older.reportedAt > newer.reportedAt || older.structuralRevision > newer.structuralRevision || newer.structuralRevision - older.structuralRevision > 1) { reason('invalid-snapshot'); break; }
      aggregatePair(result, older, newer, target);
      newer = older;
      result.interval.coverageStart = older.revision; result.interval.coverageStartReportedAt = older.reportedAt;
    }
    result.complete = !!baseline && newer.revision === after;
    return capDigest(result);
  });
}
/** Host user control, not an OpenCode report or a document capture. */
export function cancelPlan(db: DatabaseSync, readBinding: ReadBinding, value: unknown): UserCancelReceipt {
  const r = parseUserCancel(value);
  const hash = digest(canonical(['plan-user-cancel-v1',r]));
  return transaction(db, true,()=>{
    const meta = db.prepare('SELECT store_id,enabled FROM meta WHERE singleton=1').get();
    need(meta,'corrupt');
    const sourceBinding = {...readBinding};
    need(meta.store_id === r.storeId && sourceBinding.sourceId === r.binding.sourceId &&
      sourceBinding.verified === r.binding.verified,'binding');
    need(sourceBinding.verified && r.source === sourceBinding.sourceId &&
      db.prepare('SELECT verified FROM sources WHERE id=?').get(r.source)?.verified === 1,'source-unverified');
    need(meta.enabled === 1,'disabled');
    const cleanup = cleanupInstalled(db) ? cleanupState(db,r.source,r.plan) : undefined;
    need(cleanup?.state !== 'deleted','not-found');
    need(cleanup?.state !== 'archived','closed');
    const p = raw(db, r.source,r.plan);
    need(p,'not-found');
    const replay = db.prepare('SELECT payload_hash,CASE WHEN length(CAST(receipt AS BLOB))<=? THEN receipt END AS receipt FROM receipts WHERE source=? AND plan=? AND oid=?')
      .get(PLAN_USER_CANCEL_MAX_BYTES,r.source,r.plan,r.oid);
    const receiptFor = (rev:number, structuralRev:number, reportedAt:string): UserCancelReceipt => ({
      storeId:r.storeId,sourceBinding,source:r.source,plan:r.plan,oid:r.oid,
      rev,structuralRev,lifecycle:'cancelled',actor:'user',reportedAt,
    });
    if (replay) {
      need(replay.payload_hash === hash,'operation-reused');
      need(typeof replay.receipt === 'string','corrupt');
      let saved: Partial<UserCancelReceipt> | null;
      try { saved = JSON.parse(replay.receipt); }
      catch { throw new ProgressError('corrupt'); }
      need(saved && saved.rev === r.rev+1 && Number.isSafeInteger(saved.rev) &&
        typeof saved.structuralRev === 'number' && Number.isSafeInteger(saved.structuralRev) &&
        saved.structuralRev >= 1 && saved.structuralRev <= r.rev &&
        typeof saved.reportedAt === 'string' && Number.isFinite(Date.parse(saved.reportedAt)) &&
        new Date(saved.reportedAt).toISOString() === saved.reportedAt,'corrupt');
      const receipt = receiptFor(saved.rev,saved.structuralRev,saved.reportedAt);
      need(canonical(saved) === canonical(receipt),'corrupt');
      return receipt;
    }
    need((cleanup?.generation ?? 0) === r.cleanupRev && p.revision === r.rev,'conflict',p.revision);
    need(['active','finished','failed','cancelled'].includes(p.lifecycle),'corrupt');
    need(p.lifecycle === 'active','closed');
    need(p.revision < Number.MAX_SAFE_INTEGER && Number.isSafeInteger(p.structuralRevision) &&
      p.structuralRevision >= 1 && p.structuralRevision <= p.revision,'corrupt');
    p.revision++;
    p.lifecycle = 'cancelled';
    p.reportedAt = new Date().toISOString();
    for (const item of p.items) {
      delete item.blocker;
      // raw() has already removed stale assignment proofs. Carry only valid ones.
      if (item.assignmentBinding) item.assignmentBinding.validAtRevision = p.revision;
    }
    // Existing dispatch binding requires an active snapshot and a complete
    // proof across intervening revisions; neither permits crossing closure.
    const snapshot = JSON.stringify(p);
    const updated = db.prepare('UPDATE plans SET revision=?,snapshot=? WHERE source=? AND id=? AND revision=?')
      .run(p.revision,snapshot,r.source,r.plan,r.rev);
    need(updated.changes === 1,'corrupt');
    db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?)').run(r.source,r.plan,p.revision,snapshot,userCancelActor);
    const receipt = receiptFor(p.revision,p.structuralRevision,p.reportedAt);
    db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)').run(r.source,r.plan,r.oid,hash,JSON.stringify(receipt));
    return receipt;
  });
}
export function applyMutation(db: DatabaseSync, readBinding: ReadBinding, value: unknown, actor: Actor, capture?: Capture, child?: Actor, binding?: { generation: number; messageId: string; callId: string; observedAt: string }) : Receipt {
  const r = parseRequest(value); need(r.op !== 'read' && r.op !== 'delegate');
  const hash = digest(canonical({ request:r, session:actor.sessionId, source:actor.sourceId, ...(binding ? {binding} : {}) }));
  const receiptStatement = db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)');
  return (() => {
    need(Boolean(db.prepare('SELECT enabled FROM meta WHERE singleton=1').get()!.enabled),'disabled');
    if (binding) {
      need(r.op === 'link' && delegationControl(db).generation === binding.generation,'disabled');
      need(readBinding.verified && readBinding.sourceId === actor.sourceId,'source-unverified');
      need(child?.parentId === actor.sessionId && child.ancestry !== null && child.directory === actor.directory && child.projectId === actor.projectId,'assignment');
    }
    const cleanup=cleanupInstalled(db)?cleanupState(db,actor.sourceId,r.plan):undefined;
    need(cleanup?.state!=='deleted','not-found');need(cleanup?.state!=='archived','closed');
    const source = db.prepare('SELECT verified FROM sources WHERE id=?').get(actor.sourceId); need(source,'binding');
    if (r.op === 'relate') need(actor.verifiedSource && source.verified === 1 && readBinding.verified && readBinding.sourceId === actor.sourceId, 'source-unverified');
    const replay = db.prepare('SELECT * FROM receipts WHERE source=? AND plan=? AND oid=?').get(actor.sourceId,r.plan,r.oid!);
    if (replay) { need(replay.payload_hash === hash,'operation-reused'); return JSON.parse(String(replay.receipt)) as Receipt; }
    const previous = raw(db, actor.sourceId,r.plan); const revision = previous?.revision ?? 0;
    need(r.rev === revision,'conflict',revision);
    const coordinator = !previous || previous.sessionId === actor.sessionId;
    if (!coordinator) need(r.op === 'change','assignment');
    if (previous?.lifecycle !== undefined && previous.lifecycle !== 'active') need(coordinator && ['revise','commit','stage'].includes(r.op) && r.reopen,'closed');
    const now = new Date().toISOString();
    if (r.op === 'stage') {
      need(coordinator,'assignment');
      const old = db.prepare('SELECT payload,expected FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=? AND chunk=?').get(actor.sourceId,r.plan,actor.sessionId,r.upload!,r.chunk!);
      if (old) need(String(old.payload) === canonical(r.items) && Number(old.expected) === revision,'operation-reused');
      else db.prepare('INSERT INTO chunks VALUES(?,?,?,?,?,?,?)').run(actor.sourceId,r.plan,actor.sessionId,r.upload!,r.chunk!,revision,canonical(r.items));
      return saveReceipt({ plan:r.plan,rev:revision,structuralRev:previous?.structuralRevision ?? 0,staged:r.chunk });
    }
    let items = r.items;
    if (r.op === 'commit') {
      const chunks = db.prepare('SELECT chunk,payload,expected FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=? ORDER BY chunk').all(actor.sourceId,r.plan,actor.sessionId,r.upload!);
      need(chunks.length === r.chunks && chunks.every((c,i) => c.chunk === i && c.expected === revision),'stage-incomplete');
      items = chunks.flatMap(c => JSON.parse(String(c.payload)) as BlockerItemInput[]);
    }
    if (!previous) need(['start','commit'].includes(r.op) && !!r.title && !!items,'not-found');
    else need(r.op !== 'start','invalid');
    const p: StoredPlan = previous ? structuredClone(previous) : { id:r.plan,sourceId:actor.sourceId,title:r.title!,sessionId:actor.sessionId,revision:0,structuralRevision:0,lifecycle:'active',reportedAt:now,directory:actor.directory,projectId:actor.projectId,items:[],links:[],document:{ state:'unbound',checklistSynchronized:false,currentFile:'not-rechecked' } };
    // Validate against the OLD revision before advancing. An old writer cannot
    // advance this marker, and a new neutral write must never recertify it.
    for (const item of p.items) if (previous?.lifecycle !== 'active' || item.kind !== 'task' || item.status !== 'blocked' || !validBlockerAnnotation(item.blocker,revision)) delete item.blocker;
    need(p.revision<Number.MAX_SAFE_INTEGER);p.revision++;
    const annotate = (item: Item, input: BlockerInput | null | undefined) => {
      if (input !== undefined) {
        need(item.kind === 'task' && (input === null || item.status === 'blocked' && validBlockerInput(input)));
        if (input === null) delete item.blocker;
        else item.blocker = { ...input,reportedRevision:p.revision,reportedAt:now,reporterSessionId:actor.sessionId,attributedSessionId:r.attributed ?? actor.sessionId,mode:r.attributed ? 'parent-relay' : 'direct',validAtRevision:p.revision };
      }
      if (item.kind !== 'task' || item.status !== 'blocked') delete item.blocker;
    };
    if (coordinator) { p.directory = actor.directory; p.projectId = actor.projectId; }
    if (!binding) p.reportedAt = now;
    const structural = ['start','revise','commit'].includes(r.op);
    if (structural) {
      p.structuralRevision++;
      if (r.title) p.title = r.title;
      if (r.reopen) p.lifecycle = 'active';
      if (items) {
        need(items.length <= LIMITS.planItems);
        const old = new Map(p.items.map(i => [i.id,i]));
        p.items = items.map(i => {
          const { blocker, ...fields } = i; const retained = old.get(i.id);
          const item: Item = { ...fields, status:i.status ?? retained?.status ?? 'pending', assigneeSessionId:i.kind==='task'?retained?.assigneeSessionId:undefined,reporterSessionId:i.status!==undefined||!old.has(i.id)?actor.sessionId:retained?.reporterSessionId };
          if (retained?.kind === 'task' && retained.status === 'blocked' && item.kind === 'task' && item.status === 'blocked' && retained.blocker) item.blocker = retained.blocker;
          if (retained?.kind === 'task' && item.kind === 'task' && retained.assignmentBinding) item.assignmentBinding = retained.assignmentBinding;
          annotate(item,blocker); return item;
        });
        need(validItemGraph(p.items));
        const ids = new Set(p.items.filter(i => i.kind === 'task').map(i => i.id));
        p.links = p.links.map(l => ({ ...l,itemIds:l.itemIds.filter(id => ids.has(id)) })).filter(l => l.itemIds.length > 0);
      }
    }
    let changed: string[] | undefined;
    if (r.op === 'relate') editPlanRelation(db, previous!, r, child);
    if (r.op === 'change' || r.op === 'finish' && r.changes) {
      const attributed = r.attributed ?? actor.sessionId;
      if (r.attributed) need(coordinator && r.attributed !== actor.sessionId,'assignment');
      if (!coordinator || r.attributed) {
        need(actor.verifiedSource && Boolean(source.verified),'source-unverified');
        const link = p.links.find(l => l.sessionId === attributed);
        need(link && r.changes!.every(c => link.itemIds.includes(c.id)),'assignment');
        if (r.attributed) need(child?.sessionId === attributed && child.sourceId === actor.sourceId && child.verifiedSource && child.ancestry?.includes(p.sessionId),'assignment');
        else need(actor.ancestry?.includes(p.sessionId),'assignment');
      }
      need(new Set(r.changes!.map(c => c.id)).size === r.changes!.length);
      for (const c of r.changes!) { const item = p.items.find(i => i.id === c.id); validRequest(item?.kind === 'task','change'); item.status = c.status; item.reporterSessionId=actor.sessionId; annotate(item,c.blocker); }
      changed = r.changes!.map(c => c.id);
    }
    if (r.op === 'link') {
      need(actor.verifiedSource && Boolean(source.verified),'source-unverified');
      need(child && child.sessionId === r.child && child.sourceId === actor.sourceId && child.verifiedSource && child.ancestry?.includes(actor.sessionId),'assignment');
      assignmentIDs(p,r.assign!);
      const declared = [...r.assign!];
      if (binding) r.assign = [...new Set([...p.links.find(l => l.sessionId === r.child)?.itemIds ?? [], ...declared])];
      const other = p.links.filter(l => l.sessionId !== r.child);
      need(other.every(l => l.itemIds.every(id => !r.assign!.includes(id))),'assignment');
      p.links = [...other,...(r.assign!.length ? [{sessionId:r.child!,itemIds:r.assign!}] : [])]; need(p.links.length <= 64);
      for (const item of p.items) { if (item.assigneeSessionId === r.child) delete item.assigneeSessionId; if (r.assign!.includes(item.id)) item.assigneeSessionId = r.child; }
      for (const item of p.items) {
        if (!binding && (item.assignmentBinding?.childSessionId === r.child || r.assign!.includes(item.id))) delete item.assignmentBinding;
        if (binding && declared.includes(item.id)) item.assignmentBinding = { coordinatorSessionId: actor.sessionId, childSessionId: r.child!, planId: p.id, itemId: item.id, tool: 'subagent', messageId: binding.messageId, callId: binding.callId, observedAt: binding.observedAt, boundAt: now, boundRevision: p.revision, validAtRevision: p.revision };
      }
    }
    if (r.op === 'finish') {
      if (r.outcome === 'finished') { const counts = countItems(p.items); need(counts.total > 0 && counts.remaining === 0,'unfinished'); }
      p.lifecycle = r.outcome!;
    }
    if (r.op === 'bind' || r.op === 'start' && r.source) {
      need(capture && path.isAbsolute(capture.path),'invalid');
      p.document = { ...p.document,path:capture.path,checklistSynchronized:false };
      p.boundCanonicalPath = capture.canonicalPath;
    }
    if (p.document.path && !binding && r.op !== 'relate') {
      need(capture?.path === p.document.path,'binding');
      const oldHash = p.document.hash;
      p.document.state = capture.state; p.document.checkedAt = capture.checkedAt;
      if (capture.state === 'captured') {
        need(capture.text !== undefined && capture.hash === digest(capture.text) && !!capture.canonicalPath && Buffer.byteLength(capture.text) <= LIMITS.documentBytes);
        const unchanged=oldHash===capture.hash&&p.document.canonicalPath===capture.canonicalPath&&p.document.captureId!==undefined;
        const captureId=unchanged?p.document.captureId!:Number(db.prepare('INSERT INTO captures(source,plan,revision,hash,text,captured_at,canonical_path) VALUES(?,?,?,?,?,?,?)').run(actor.sourceId,r.plan,p.revision,capture.hash,capture.text,capture.checkedAt,capture.canonicalPath).lastInsertRowid);
        p.document = { ...p.document,captureId,hash:capture.hash,capturedAt:unchanged?p.document.capturedAt:capture.checkedAt,canonicalPath:capture.canonicalPath,
          checklistSynchronized: structural && !!items || r.op === 'bind' && r.confirm === true || oldHash === capture.hash && p.document.checklistSynchronized };
        p.boundCanonicalPath ??= capture.canonicalPath;
      } else p.document.checklistSynchronized = false;
    }
    for (const item of p.items) {
      if (item.assignmentBinding) {
        item.assignmentBinding.validAtRevision = p.revision;
        if (!currentBinding(item.assignmentBinding,p,item.id)) delete item.assignmentBinding;
      }
      if (p.lifecycle !== 'active' || item.kind !== 'task' || item.status !== 'blocked') delete item.blocker;
      else if (item.blocker) item.blocker.validAtRevision = p.revision;
    }
    const snapshot = JSON.stringify(p);
    db.prepare('INSERT INTO plans VALUES(?,?,?,?) ON CONFLICT(source,id) DO UPDATE SET revision=excluded.revision,snapshot=excluded.snapshot').run(actor.sourceId,r.plan,p.revision,snapshot);
    db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?)').run(actor.sourceId,r.plan,p.revision,snapshot,JSON.stringify(actor));
    db.prepare('INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(source,id) DO UPDATE SET actor=excluded.actor').run(actor.sourceId,actor.sessionId,JSON.stringify(actor));
    if(child)db.prepare('INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(source,id) DO UPDATE SET actor=excluded.actor').run(actor.sourceId,child.sessionId,JSON.stringify(child));
    const contribution: Contribution = { revision:p.revision,reporterSessionId:actor.sessionId,reporterAgent:actor.agent,attributedSessionId:r.attributed ?? actor.sessionId,mode:r.attributed ? 'parent-relay' : 'direct',itemIds:changed ?? [],reportedAt:now };
    db.prepare('INSERT INTO contributions VALUES(?,?,?,?)').run(actor.sourceId,r.plan,p.revision,JSON.stringify(contribution));
    return saveReceipt({plan:r.plan,rev:p.revision,structuralRev:p.structuralRevision,...(changed ? {changed} : {})});
    function saveReceipt(receipt: Receipt): Receipt {
      // Bound below to this connection; only reached inside this transaction.
      save(receipt); pruneUploads(db,actor.sourceId,r.plan,receipt.rev); return receipt;
    }
    function save(receipt: Receipt) { receiptStatement.run(actor.sourceId,r.plan,r.oid!,hash,JSON.stringify(receipt)); }
  })();
}
function assignmentIDs(p: PlanState, ids: string[]) {
  need(new Set(ids).size === ids.length && ids.every(id => p.items.some(i => i.id === id && i.kind === 'task')));
}
