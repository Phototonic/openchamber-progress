import { createHash } from 'node:crypto';
import { DELEGATION_VIEW_LIMITS as L, LABELLED_DELEGATIONS, type DelegationDeclaration, type DelegationDisposition, type DelegationView, type LabelledDelegationEntry, type LabelledDelegationsView } from '../shared/delegation-view.ts';
import { delegationRevision } from '../shared/delegation-validation.ts';
import { activeIntent, delegationAssignmentRecovery, labelledFenceReason, labelledIntentCount, reservationObservation, runStorageCompatibility } from '../shared/subagent-runs.ts';
import { cleanupInstalled, cleanupState } from '../shared/cleanup.ts';
import { identifier, ProgressError, requireProgress as need, type Envelope, type PlanSummary } from '../shared/progress.ts';
import type { Store } from '../shared/store.ts';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const integer = (value: unknown, min = 0): value is number => Number.isSafeInteger(value) && Number(value) >= min;
const id = (value: unknown): value is string => typeof value === 'string' && value.length <= L.identifierCodeUnits && identifier(value);
const refusalReasons = new Set(['relevant-change','conflict','structural-change','closed','assignment','source-unverified','unverified','incomplete-proof','missing-proof','budget']);
const refusalReason = (reason: unknown) => typeof reason === 'string' && refusalReasons.has(reason) ? reason
  : reason === 'busy' ? 'budget' : reason === 'not-found' ? 'missing-proof' : 'unverified';

function declaration(value: any, oid: string, owner: string, revision: number): DelegationDeclaration | undefined {
  if (!value || value.oid !== oid || !id(value.oid) || value.coordinatorSessionId !== owner || !integer(value.declaredRevision, 1) || value.declaredRevision > revision ||
      !Array.isArray(value.taskIds) || value.taskIds.length > L.tasks || !value.taskIds.every(id) || new Set(value.taskIds).size !== value.taskIds.length ||
      value.dispatch !== null && (!value.dispatch || !['subagent','task'].includes(value.dispatch.tool) || !id(value.dispatch.messageId) || !id(value.dispatch.callId))) return;
  return { oid, coordinatorSessionId: owner, declaredRevision: value.declaredRevision, taskIds: [...value.taskIds],
    dispatch: value.dispatch === null ? null : { tool: value.dispatch.tool, messageId: value.dispatch.messageId, callId: value.dispatch.callId } };
}

/** Service-only read projection. No intent settlement, Store discovery, schema
 * installation or actor lookup. Tokens and overlays use exactly the same read.
 * Each plan admits at most 128 receipts/16 KiB each and the existing bounded
 * history predicate. Incomplete evidence never becomes an eligible intent.
 */
export function delegationView(store: Store, envelope: Envelope, plan: PlanSummary, now = new Date(), plural = false): { token: string; view?: DelegationView; labelledView?: LabelledDelegationsView } {
  const identity = [envelope.storeId, envelope.sourceBinding, plan.sourceId, plan.id, plan.sessionId, plan.revision, plan.structuralRevision, plan.cleanup ?? { state: 'visible', revision: 0 }];
  // Ordinary lists can contain other sources. Do not inspect their receipts or
  // pretend that a verified binding for one source verifies another.
  if (!envelope.sourceBinding.verified || envelope.sourceBinding.sourceId !== plan.sourceId)
    return { token: hash([identity, 'unverified']) };
  const db = store.db;
  db.exec('BEGIN');
  try {
    need(Number(db.prepare('PRAGMA user_version').get()!.user_version) === 2, 'schema');
    const meta = db.prepare('SELECT store_id,enabled FROM meta WHERE singleton=1').get()!;
    need(meta.store_id === envelope.storeId && Boolean(meta.enabled) === envelope.captureEnabled && db.prepare('SELECT verified FROM sources WHERE id=?').get(plan.sourceId)?.verified === 1, 'conflict');
    const live = db.prepare("SELECT revision,json_extract(snapshot,'$.structuralRevision') AS structural,json_extract(snapshot,'$.sessionId') AS owner FROM plans WHERE source=? AND id=?").get(plan.sourceId, plan.id);
    const cleanup = cleanupInstalled(db) ? cleanupState(db, plan.sourceId, plan.id) : undefined;
    need(live && live.revision === plan.revision && live.structural === plan.structuralRevision && live.owner === plan.sessionId &&
      (cleanup?.state ?? 'visible') === (plan.cleanup?.state ?? 'visible') && Number(cleanup?.generation ?? 0) === (plan.cleanup?.revision ?? 0), 'conflict');
    const storage = runStorageCompatibility(db);
    const control = storage === 'current' ? db.prepare('SELECT generation,loss,loss_sequence FROM runs_format WHERE singleton=1').get() : undefined;
    const facts: unknown[] = [identity, envelope.captureEnabled, storage, control];
    type Unavailable = Extract<DelegationView['result'], { availability: 'unavailable' }>;
    const unavailable = (reason: Unavailable['reason']): Unavailable => ({ availability: 'unavailable', complete: false, reason });
    const ready = (disposition: DelegationDisposition): DelegationView['result'] => ({ availability: 'ready', complete: true, disposition });
    let result: DelegationView['result'] = unavailable('legacy');
    let labelledResult: LabelledDelegationsView['result'] = result;
    if (control && meta.enabled) {
      const intentRow = db.prepare('SELECT plan,oid,dispatch,length(CAST(payload AS BLOB)) AS bytes,CASE WHEN length(CAST(payload AS BLOB))<=16384 THEN payload END AS payload FROM runs_intents WHERE source=? AND parent=?').get(plan.sourceId, plan.sessionId);
      facts.push(intentRow);
      const labelCount = labelledIntentCount(db, plan.sourceId, plan.sessionId);
      const rows = db.prepare('SELECT rowid,oid,length(CAST(receipt AS BLOB)) AS bytes,CASE WHEN length(CAST(receipt AS BLOB))<=16384 THEN receipt END AS receipt FROM receipts WHERE source=? AND plan=? ORDER BY rowid DESC LIMIT ?').all(plan.sourceId, plan.id, L.receipts + 1);
      facts.push(rows);
      const budget = { remaining: L.inputBytes - rows.reduce((n, row) => n + Number(row.bytes), 0) };
      const evaluate = (r: any, d: any, oid: string, label?: string): DelegationView['result'] => {
        const a = declaration(d.declaration, oid, plan.sessionId, plan.revision);
        if (!a) return unavailable(d.declaration ? 'invalid' : 'legacy');
        if (d.sourceId !== plan.sourceId || r.plan !== plan.id || r.rev !== a.declaredRevision) return unavailable('invalid');
        const refused = (reason: unknown) => {
          const recovery = delegationAssignmentRecovery(db, plan.sourceId, plan.id, plan.sessionId, a, plural ? budget.remaining : L.inputBytes);
          if (plural) { budget.remaining -= recovery.bytes; if (!recovery.complete) return unavailable('budget'); }
          facts.push(recovery);
          return ready(recovery.recovered ? { state: 'none' } : { state: 'refused', declaration: a, reason: refusalReason(reason), recovery: 'redeclare-or-link' });
        };
        const disabled = () => ready({ state: 'invalidated', declaration: a, reason: 'capture-disabled' });
        if (d.state === 'pending' || d.state === 'reserved') {
          if (!a.taskIds.length || (d.state === 'pending') !== (a.dispatch === null)) return unavailable('invalid');
          if (label !== undefined) {
            const fence = labelledFenceReason(d, Number(control.generation), Number(cleanup?.generation ?? 0));
            if (fence === 'invalid') return unavailable('invalid');
            if (fence === 'capture-disabled') return disabled();
            if (fence === 'closed') return refused(fence);
          } else if (!intentRow || intentRow.plan !== plan.id || intentRow.oid !== a.oid) {
            // An explicit restore explains an otherwise orphaned singleton.
            return cleanup?.state === 'visible' ? refused('closed') : unavailable('invalid');
          } else if (typeof intentRow.payload !== 'string') return unavailable('invalid');
          try {
            const intent = activeIntent(db, plan.sourceId, plan.sessionId, label);
            if (!intent || intent.request.oid !== a.oid)
              return label !== undefined && a.dispatch && identifier(d.dispatchId) ? refused('missing-proof') : unavailable('invalid');
            need(intent.caller.sourceId === plan.sourceId && intent.caller.sessionId === plan.sessionId && intent.request.plan === plan.id && intent.request.rev === a.declaredRevision &&
              intent.request.label === label && JSON.stringify(intent.request.assign) === JSON.stringify(a.taskIds) && (intent.dispatch === null) === (a.dispatch === null), 'conflict');
            if (a.dispatch) {
              need(d.dispatchId === intent.dispatch, 'binding');
              const dispatch = reservationObservation(db, intent);
              need(dispatch?.message === a.dispatch.messageId && dispatch.call === a.dispatch.callId &&
                (label === undefined || dispatch.state === 'pending'), 'binding');
            }
            delegationRevision(db, envelope.sourceBinding, intent, plural ? budget : undefined);
            return ready({ state: d.state, eligible: true, declaration: a });
          } catch (error) {
            if (!(error instanceof ProgressError)) return unavailable('invalid');
            if (error.code === 'disabled') return disabled();
            if (plural && budget.remaining < 0) return unavailable('budget');
            return refused(error.code);
          }
        }
        if (d.state === 'retired') {
          if (d.reason === 'cancelled') return ready({ state: 'cancelled', declaration: a, reason: 'cancelled' });
          if (d.reason === 'disabled' || d.reason === 'capture-disabled') return disabled();
          return a.taskIds.length ? refused(d.reason) : unavailable('invalid');
        }
        if (d.state === 'bound' && a.taskIds.length && a.dispatch && id(d.childSessionId) && d.receipt?.plan === plan.id && integer(d.receipt.rev, a.declaredRevision) && d.receipt.rev <= plan.revision)
          return ready({ state: 'bound', declaration: a, childSessionId: d.childSessionId, boundRevision: d.receipt.rev });
        return unavailable('invalid');
      };
      result = ready({ state: 'none' });
      const entries: LabelledDelegationEntry[] = [];
      const seen = new Set<string>();
      let complete = rows.length <= L.receipts, sawMode = false, sawLegacy = false;
      for (const row of rows.slice(0, L.receipts)) {
        if (typeof row.receipt !== 'string' || plural && budget.remaining < 0) { if (!sawMode) result = unavailable('budget'); complete = false; break; }
        let r: any; try { r = JSON.parse(row.receipt); } catch { if (!sawMode) result = unavailable('invalid'); complete = false; break; }
        if (!r || typeof r !== 'object' || Array.isArray(r)) { if (!sawMode) result = unavailable('invalid'); complete = false; break; }
        const labelled = r.labelledDelegation !== undefined;
        const d = labelled ? r.labelledDelegation : r.delegation;
        if (!d) { if (labelled) { complete = false; if (!sawMode) result = unavailable('invalid'); break; } continue; }
        if (d.declaration?.coordinatorSessionId && d.declaration.coordinatorSessionId !== plan.sessionId) continue;
        const first = !sawMode;
        sawMode = true;
        if (!plural) {
          result = labelled || labelCount ? unavailable('labelled') : evaluate(r, d, String(row.oid));
          break;
        }
        let label: string | undefined;
        if (labelled) {
          if (!identifier(d.label)) { complete = false; break; }
          const seenLabel = d.label;
          if (seen.has(seenLabel)) continue;
          seen.add(seenLabel);
          label = seenLabel;
        } else {
          if (sawLegacy || labelCount || !first && intentRow?.oid !== row.oid) continue;
          sawLegacy = true;
        }
        const projected = evaluate(r, d, String(row.oid), label);
        if (projected.availability !== 'ready') complete = false;
        else if (projected.disposition.state !== 'none') entries.push({ label: label ?? null, disposition: projected.disposition });
      }
      if (labelCount) result = unavailable('labelled');
      else if (!sawMode && (rows.length > L.receipts || intentRow?.plan === plan.id) && result.availability === 'ready') result = unavailable('budget');
      if ((labelCount && seen.size < labelledIntentCount(db, plan.sourceId, plan.sessionId, plan.id)) || (intentRow?.plan === plan.id && !sawLegacy)) complete = false;
      // Preserve independent known dispositions under a bounded/incomplete
      // window. An incomplete empty set never means no assignment.
      while (Buffer.byteLength(JSON.stringify(entries)) > L.responseBytes / 2) { entries.pop(); complete = false; }
      labelledResult = { availability: 'ready', complete, entries };
    } else if (control) result = labelledResult = unavailable('capture-unavailable');
    // Include eligibility in equality, not readAt. Thus history gaps/relevant
    // changes invalidate cached waiting notes even without a declaration write.
    const token = hash([facts, plural ? labelledResult : result]);
    const body = {
      protocolVersion: 2 as const, schemaVersion: 2 as const, storeId: envelope.storeId,
      sourceBinding: { sourceId: plan.sourceId, verified: true as const }, source: plan.sourceId, plan: plan.id,
      revision: plan.revision, structuralRevision: plan.structuralRevision, cleanup: { state: 'visible' as const, revision: plan.cleanup?.revision ?? 0 },
      token, readAt: now.toISOString(),
    };
    db.exec('COMMIT');
    if ((plan.cleanup?.state ?? 'visible') !== 'visible') return { token };
    return plural ? { token, labelledView: { ...body, labelledDelegations: LABELLED_DELEGATIONS, result: labelledResult } }
      : { token, view: { ...body, delegationIntent: 1, result } };
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
