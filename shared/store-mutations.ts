/** Every change to a plan. A mutation that opens no transaction of its own runs inside its caller's. */
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { currentBinding } from './assignment-binding.ts';
import { canonical, digest } from './canonical.ts';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { capText } from './openspec.ts';
import { validItemGraph } from './plan-graph.ts';
import { editPlanRelation } from './plan-relation-store.ts';
import { countItems, LIMITS, parseRequest, ProgressError, requireProgress as need, validBlockerAnnotation, validBlockerInput, validRequest, type Actor, type BlockerInput, type BlockerItemInput, type Capture, type Contribution, type Item, type PlanState, type Receipt, type Request } from './progress.ts';
import { pruneUploads } from './staged-uploads.ts';
import { raw, userCancelActor, type ReadBinding, type StoredPlan } from './store-plans.ts';
import { transaction } from './store-transaction.ts';
import { parseUserCancel, PLAN_USER_CANCEL_MAX_BYTES, type UserCancelReceipt } from './user-cancel.ts';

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

export function applyMutation(db: DatabaseSync, readBinding: ReadBinding, value: unknown, actor: Actor, capture?: Capture, child?: Actor, binding?: { generation: number; messageId: string; callId: string; observedAt: string }, card = false) : Receipt {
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
    return saveReceipt({plan:r.plan,rev:p.revision,structuralRev:p.structuralRevision,...(changed ? {changed} : {}),...(card ? cardFacts(p) : {})});
    function saveReceipt(receipt: Receipt): Receipt {
      // Bound below to this connection; only reached inside this transaction.
      save(receipt); pruneUploads(db,actor.sourceId,r.plan,receipt.rev); return receipt;
    }
    function save(receipt: Receipt) { receiptStatement.run(actor.sourceId,r.plan,r.oid!,hash,JSON.stringify(receipt)); }
  })();
}
/** Fixed at this revision and stored with the receipt, so a replay answers the same. */
function cardFacts(p: PlanState) {
  const { done, total } = countItems(p.items);
  return { title: capText(p.title.replace(/\s+/g,' ').trim(),80).text, ...(total ? { done: `${done}/${total}` } : {}) };
}
function assignmentIDs(p: PlanState, ids: string[]) {
  need(new Set(ids).size === ids.length && ids.every(id => p.items.some(i => i.id === id && i.kind === 'task')));
}
