/** Plan lists and candidate windows, and the directory rules that filter them. */
import type { DatabaseSync } from 'node:sqlite';
import { validateDigestSnapshot } from './change-digest.ts';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { childPlanRollups } from './plan-relation-store.ts';
import { windows } from './platform.ts';
import { identifier, LIMITS, ProgressError, requireProgress as need, type Actor, type Envelope, type PlanState, type PlanSummary } from './progress.ts';
import { matchesReadBinding, metadata, summary, type ReadBinding } from './store-plans.ts';
import { transaction } from './store-transaction.ts';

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
export const OPEN_SPEC_CANDIDATE_LIMITS = { pageSize: LIMITS.maxPageSize, firstPassPages: 4, secondPassPages: 10 } as const;
export type OpenSpecCandidate = Pick<PlanSummary, 'id' | 'sourceId' | 'revision' | 'title' | 'reportedAt' | 'lifecycle' | 'cleanup'> & { canonicalPath: string };

export type OpenSpecCandidateRequest = {
  storeId: string; binding: Envelope['sourceBinding']; directories: readonly [string, string?];
  pageSize: number; firstPassPages: number; secondPassPages: number;
};
interface MentionCandidate { plan: PlanSummary; verified: boolean; locality:number }

interface MentionSearchRead {
  storeId: string;
  binding: {sourceId:string|null;verified:boolean}; candidates: MentionCandidate[]; limited: boolean;
  work: {planSlots:number;sessionSlots:number;inputBytes:number};
}
export type ListOptions = { cursor?: number; limit?: number; source?: string; session?: string; directory?: string; archived?:'exclude'|'only'; childPlans?: boolean };
export type OpenSpecCandidateKeys = readonly Pick<OpenSpecCandidate, 'sourceId' | 'id' | 'revision' | 'cleanup'>[];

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
