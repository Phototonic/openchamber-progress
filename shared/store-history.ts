/** Reads over the recorded revisions of one plan. */
import { createHmac, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { aggregatePair, capDigest, DIGEST_LIMITS, emptyEvents, endpointCounts, validateDigestSnapshot, type ChangeDigest, type DigestReason, type DigestSnapshot } from './change-digest.ts';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { graphInteger, graphRecord } from './plan-graph.ts';
import { countItems, identifier, LIMITS, requireProgress as need, validBlockerAnnotation, VERSION, type Item, type PlanActivityRow, type PlanActivityWindow, type PlanState } from './progress.ts';
import { metadata, raw, userCancelActor, type ReadBinding } from './store-plans.ts';
import { transaction } from './store-transaction.ts';
import type { HistoryAttribution } from './user-cancel.ts';

const taskCursorKey = randomBytes(32);
function activityTime(value: unknown): value is string {
  return typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
export type ChangeDigestRequest = { storeId: string; source: string; plan: string; to: number; after?: number; cleanupRev: number };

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
