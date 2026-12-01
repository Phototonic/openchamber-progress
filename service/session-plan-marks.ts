import { channel } from 'node:diagnostics_channel';
import { cleanupInstalled } from '../shared/cleanup.ts';
import { validateDigestSnapshot } from '../shared/change-digest.ts';
import { isNeedsYou, type MainSessionKind } from '../shared/needs-you.ts';
import { countItems, identifier, requireProgress as need, validBlockerAnnotation, type PlanState } from '../shared/progress.ts';
import { storageError, type Store } from '../shared/store.ts';
import {
  compareSessionPlanMarks, SESSION_PLAN_MARK_LIMITS as LIMITS,
  type SessionPlanMark, type SessionPlanMarksScope, type SessionPlanMarksSnapshot,
} from './session-plan-marks-contract.ts';

const coverage = channel('agent-progress.session-plan-marks.coverage');
type Gap = 'plan-slots' | 'snapshot-bytes';
const unbound: SessionPlanMarksSnapshot = Object.freeze({ scope: null, marks: Object.freeze([]) });

function readMarks(store: Store, scope: SessionPlanMarksScope, now: number): { marks: SessionPlanMark[]; gap?: Gap } {
  const db = store.db, source = scope.sourceId, installed = cleanupInstalled(db);
  const cutoff = new Date(now - LIMITS.quietMs);
  const cutoffText = Number.isFinite(cutoff.getTime()) ? cutoff.toISOString() : '';
  const reportedAt = "json_extract(p.snapshot,'$.reportedAt')";
  const owner = "json_extract(p.snapshot,'$.sessionId')";
  const eligible = `CASE
      ${installed ? "WHEN EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=p.source AND c.plan=p.id AND c.state<>'visible') THEN 0" : ''}
      WHEN json_extract(p.snapshot,'$.lifecycle') IS NOT 'active' THEN 0
      WHEN ? IS NOT NULL AND length(${reportedAt})=24 AND ${reportedAt}<=? THEN 0
      ELSE 1 END`;
  const dates = [cutoffText.length === 24 ? cutoffText : null, cutoffText] as const;
  // The primary key streams a single source in ID order. SQLite may examine
  // many closed/quiet rows, but only candidate metadata crosses this boundary.
  const candidates = db.prepare(`
    SELECT p.id, p.revision, octet_length(p.snapshot) AS bytes,
      CASE WHEN typeof(${owner})='text' AND length(${owner})<=80 THEN ${owner} END AS owner
    FROM plans p WHERE p.source=? AND ${eligible}
    ORDER BY p.id LIMIT ?
  `).all(source, ...dates, LIMITS.planSlots);
  // Probe only for existence past the candidate boundary. Without an owner
  // index, an unread tail could contain a better plan for any admitted owner.
  if (candidates.length === LIMITS.planSlots) {
    const last = candidates[candidates.length - 1]!.id!;
    const more = db.prepare(`SELECT 1 FROM plans p WHERE p.source=? AND p.id>? AND ${eligible} LIMIT 1`).get(source, last, ...dates);
    if (more) return { marks: [], gap: 'plan-slots' };
  }

  const body = db.prepare('SELECT CASE WHEN octet_length(snapshot)<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?');
  const actor = db.prepare('SELECT CASE WHEN octet_length(actor)<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?');
  const kinds = new Map<string, MainSessionKind | null>();
  function verifiedOwner(session: string): MainSessionKind | null {
    if (!kinds.has(session)) {
      const text = actor.get(source, session)?.actor;
      let kind: MainSessionKind | null = null;
      if (typeof text === 'string') {
        try {
          const a = JSON.parse(text);
          if (a?.sourceId === source && a.sessionId === session && a.verifiedSource === true)
            kind = a.parentId === null ? 'top-level' : identifier(a.parentId) ? 'subagent' : 'unknown';
        } catch { /* Invalid identity cannot establish a target. */ }
      }
      kinds.set(session, kind);
    }
    return kinds.get(session)!;
  }

  const winners = new Map<string, SessionPlanMark>(), incomplete = new Set<string>();
  let bytesLeft: number = LIMITS.inputBytes;
  for (const row of candidates) {
    if (!identifier(row.id) || !identifier(row.owner) || incomplete.has(row.owner)) continue;
    const sessionId = row.owner;
    const kind = verifiedOwner(sessionId);
    if (!kind) continue;
    need(typeof row.bytes === 'number' && row.bytes > 0, 'corrupt');
    if (row.bytes > bytesLeft) {
      incomplete.add(sessionId);
      winners.delete(sessionId);
      continue;
    }
    const text = body.get(bytesLeft, source, row.id)?.snapshot;
    need(typeof text === 'string', 'corrupt');
    bytesLeft -= row.bytes;
    let plan: PlanState;
    try { plan = JSON.parse(text); } catch { continue; }
    if (!validateDigestSnapshot(plan, source, row.id, Number(row.revision)) ||
        plan.sessionId !== sessionId || plan.lifecycle !== 'active' ||
        typeof plan.title !== 'string' || !plan.title.trim() || plan.title.length > 256) continue;
    const reportedAtMs = Date.parse(plan.reportedAt);
    if (now - reportedAtMs >= LIMITS.quietMs) continue;
    const { done, total, remaining } = countItems(plan.items);
    const blocked = plan.items.filter(item => item.kind === 'task' && item.status === 'blocked');
    const needsYou = blocked.some(({ blocker }) => validBlockerAnnotation(blocker, plan.revision) &&
      isNeedsYou(blocker.category, blocker.reporterSessionId, sessionId, kind));
    const mark: SessionPlanMark = {
      target: { sessionId }, planId: plan.id, reportedAtMs,
      state: needsYou ? 'needs-you' : remaining > 0 && blocked.length === remaining ? 'blocked' : 'in-progress',
      counts: { done, total },
    };
    const previous = winners.get(sessionId);
    if (!previous || compareSessionPlanMarks(mark, previous) < 0) winners.set(sessionId, mark);
  }
  return {
    marks: [...winners.values()].sort(compareSessionPlanMarks).slice(0, LIMITS.targets),
    ...(incomplete.size ? { gap: 'snapshot-bytes' } : {}),
  };
}

/** Read one desired snapshot from the controller-admitted Store; retain no handle or result. */
export function projectSessionPlanMarks(store: Store | undefined, bindingGeneration: number, now = Date.now()): SessionPlanMarksSnapshot {
  const sourceId = store?.verifiedReadSource();
  if (!store || !identifier(sourceId)) return unbound;
  need(Number.isSafeInteger(bindingGeneration) && bindingGeneration >= 0 && Number.isFinite(new Date(now).getTime()));
  const db = store.db;
  let snapshot: SessionPlanMarksSnapshot = unbound, gap: Gap | undefined;
  try { db.exec('BEGIN'); } catch (error) { throw storageError(error); }
  try {
    // cleanupInstalled also validates v2 inside this transaction, even on legacy
    // stores without cleanup. Read identity and plan bodies from the same view.
    const current = db.prepare('SELECT verified FROM sources WHERE id=?').get(sourceId);
    if (current?.verified === 1) {
      const storeId = db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id;
      need(identifier(storeId), 'corrupt');
      const scope = { storeId, sourceId, bindingGeneration };
      const read = readMarks(store, scope, now);
      snapshot = { scope, marks: read.marks };
      gap = read.gap;
    }
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* Preserve the original failure. */ }
    throw storageError(error);
  }
  if (gap) coverage.publish({ reason: gap });
  return snapshot;
}
