import type { DatabaseSync } from 'node:sqlite';
import { cleanupInstalled, cleanupState, mutateCleanup, parseCleanup, type CleanupAction } from './cleanup.ts';
import { captureComparison, captureIndex } from './document-captures.ts';
import type { CaptureRequest } from './document-comparison.ts';
import { searchState, searchWindow } from './plan-task-search.ts';
import { resumeSelection, type ResumeRequest } from './progress-resume.ts';
import { parseRequest, requireProgress as need, type Actor, type Capture, type Envelope, type PlanGraphRequest, type Receipt, type SearchKey, type SearchOptions, type Source } from './progress.ts';
import { installReceiptIndex } from './receipt-index.ts';
import { afterRun, handoff } from './store-handoffs.ts';
import { changeDigest, closedPlanInsights, history, planActivity, taskReportHistory, type ChangeDigestRequest } from './store-history.ts';
import { currentOpenSpecCandidates, list, mentionCandidates, openSpecCandidates, type ListOptions, type OpenSpecCandidateKeys, type OpenSpecCandidateRequest } from './store-lists.ts';
import { applyMutation, cancelPlan, delegationControl, validateDeclaration, validateDeclarationMutation } from './store-mutations.ts';
import { createFresh, openStore, type FreshStoreInitialization, type FreshStoreOptions, type StoreOptions } from './store-open.ts';
import { mainSessionKind, matchesReadBinding, raw, type ReadBinding } from './store-plans.ts';
import { detailPage, document, planGraph, planRelations, relationsAt, type DetailPage, type MentionDetailPage } from './store-reads.ts';
import { storageError, transaction } from './store-transaction.ts';
import * as runs from './subagent-runs.ts';

export { canonical, digest } from './canonical.ts';
export { directoryMatch, directoryMatchParameters, OPEN_SPEC_CANDIDATE_LIMITS, recordedDirectorySpelling, type OpenSpecCandidate } from './store-lists.ts';
export { admitStoreFilesystem } from './store-open.ts';
export { storageError } from './store-transaction.ts';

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
    return this.transaction(true,()=>applyMutation(this.db, this.readBinding, value,actor,capture,child,binding,true));
  }
}
