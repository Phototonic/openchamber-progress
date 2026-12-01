import { DIGEST_LIMITS } from '../../shared/change-digest.ts';
import { LIMITS } from '../../shared/progress.ts';
import { SeenPointStore, type CheckpointIdentity } from './change-digest-checkpoint.ts';
import type { PlanView } from './model.ts';
import {
  RETURN_SUMMARY_LIMITS as B, type ReturnSummaryClaim, type ReturnSummaryContent, type ReturnSummaryHost,
  type ReturnSummaryPanel, type ReturnSummaryPlan, type ReturnSummaryReading, type ReturnSummaryView,
} from './return-summary-contract.ts';
import { readChangeDigest, readPlanHead } from './source.ts';

type Budget = { digests: number; heads: number; writes: number };
type PlanRead = {
  identity: CheckpointIdentity;
  originAt: number;
  triedOrigin: boolean;
  point: number | null;
  attempt?: { after: number; to: number; complete: boolean; row?: ReturnSummaryPlan };
};
type Details = {
  content: ReturnSummaryContent;
  remaining: readonly ReturnSummaryPlan[];
  save: 'pending' | 'saved' | 'failed';
  shown: boolean;
};
type Reading = {
  membership: string;
  plans: PlanView[];
  planReads: Map<string, PlanRead>;
  omitted: boolean;
  reread: boolean;
  details: Details | null;
  saveQueued: boolean;
  budget: Budget;
  reportedView: string;
};

const hiddenPanel: ReturnSummaryPanel = {
  view: { state: 'hidden' }, openDetails: () => {}, closeDetails: () => {}, retrySave: () => {},
};
const hiddenViewKey = JSON.stringify(hiddenPanel.view);
const cleanup = (plan: PlanView) => plan.cleanup?.revision ?? 0;
const visiblePlan = (plan: PlanView) => (plan.cleanup?.state ?? 'visible') === 'visible';
const sameBinding = (a: CheckpointIdentity['binding'], b: CheckpointIdentity['binding']) =>
  a.sourceId === b.sourceId && a.verified === b.verified;

/** Guest-only return summary; `refresh` borrows the app's list cadence, not a new timer. */
export class ReturnSummaryController implements ReturnSummaryReading {
  private readonly host: ReturnSummaryHost;
  private readonly points: SeenPointStore;
  private visit: { key: string; budget: Budget } | null = null;
  private reading: Reading | null = null;
  private claimed = false;
  private running = false;
  private disposed = false;

  constructor(host: ReturnSummaryHost) {
    this.host = host;
    this.points = new SeenPointStore(host.storage, host.deviceStorage, B.checkpointDeletesPerWrite);
  }

  beginPaint() { this.claimed = false; }
  endPaint() { if (!this.claimed) this.hidden(); }
  hidden() { this.reading = this.visit = null; }
  dispose() { this.disposed = true; this.hidden(); }

  claim(claim: ReturnSummaryClaim): ReturnSummaryPanel {
    this.claimed = true;
    if (this.disposed) return hiddenPanel;
    const { scope, read, integrationAccount } = claim;
    const { storeId, binding } = read;
    const key = JSON.stringify([scope, integrationAccount || null, storeId, binding.sourceId, binding.verified]);
    if (this.visit?.key !== key) {
      this.visit = { key, budget: { digests: B.digests, heads: B.headReads, writes: B.checkpointWrites } };
      this.reading = null;
    }
    if (!scope || !claim.fresh || !claim.capable || !this.host.visible() || !this.host.deviceStorage() ||
      !binding.verified || !binding.sourceId || !read.sources.some(s => s.id === binding.sourceId && s.verified)) {
      this.reading = null;
      return hiddenPanel;
    }
    const unique = new Map<string, PlanView>();
    for (const p of claim.plans) if (p.sourceId === binding.sourceId && visiblePlan(p) && !unique.has(p.key)) unique.set(p.key, p);
    const plans = [...unique.values()].slice(0, B.plans);
    const omitted = !!(read.truncated || read.multiPage || unique.size > B.plans);
    // Picker/order changes alone do not retire a reading. Membership and cleanup/lifecycle do.
    const membership = JSON.stringify(plans.map(p => [p.key, cleanup(p), p.lifecycle] as const).sort(([a], [b]) => a.localeCompare(b)));
    const prior = this.reading;
    if (!prior || prior.membership !== membership) {
      // Retain matching reductions on admission changes, but never retain callbacks or details.
      const planReads = new Map(plans.map(p => {
        const old = prior?.plans.find(o => o.key === p.key && cleanup(o) === cleanup(p) && o.lifecycle === p.lifecycle);
        return [p.key, old ? prior!.planReads.get(p.key)! : {
          identity: { integrationAccount, storeId, binding: { ...binding }, source: p.sourceId, plan: p.id },
          originAt: p.revision, triedOrigin: false, point: null,
        }] as const;
      }));
      this.reading = { membership, plans, planReads, omitted, reread: true, details: null, saveQueued: false, budget: this.visit.budget, reportedView: hiddenViewKey };
    } else {
      if (plans.some(p => prior.plans.find(old => old.key === p.key)?.revision !== p.revision)) prior.reread = true;
      prior.plans = plans;
      prior.omitted = omitted;
    }
    const reading = this.reading!;
    this.schedule();
    return this.panel(reading);
  }

  refresh() {
    if (this.reading && this.current(this.reading)) {
      this.reading.reread = true;
      this.schedule();
    }
  }

  private current(reading: Reading) {
    return !this.disposed && this.reading === reading && this.host.visible() && this.host.deviceStorage();
  }

  private schedule() {
    if (this.running || !this.reading || (!this.reading.reread && !this.reading.saveQueued)) return;
    this.running = true;
    queueMicrotask(() => { void this.drain(); });
  }

  private async drain() {
    let saving: Reading | null = null;
    try {
      let r: Reading | null;
      while ((r = this.reading) && this.current(r)) {
        if (r.saveQueued && r.details) {
          const details = r.details;
          saving = r;
          r.saveQueued = false;
          await this.save(r, details);
          if (details.save === 'pending') break;
          saving = null;
        } else if (r.reread) {
          r.reread = false;
          await this.compare(r);
        } else break;
      }
    } finally {
      this.running = false;
      const reading = this.reading;
      // Authority can drop before the next paint, at any save boundary. A consumed save
      // that never settled must not be revived as pending or retried on recovery.
      if (reading && (reading === saving || !this.current(reading))) {
        this.reading = null;
        if (reading.reportedView !== hiddenViewKey) this.host.changed('data');
      } else this.schedule();
    }
  }

  private boundedService(r: Reading, bytes: number) {
    const current = () => this.current(r);
    const service = this.host.service(current);
    return {
      serviceRequest: async (request: Parameters<typeof service.serviceRequest>[0]) => {
        if (!current()) throw new Error('The return-summary reading ended.');
        const reply = await service.serviceRequest(request);
        if (!current() || reply.body.length > bytes || new TextEncoder().encode(reply.body).length > bytes) {
          throw new Error('The return-summary reply is retired or too large.');
        }
        return reply;
      },
    };
  }

  private async compare(r: Reading) {
    const plans = r.plans, current = () => this.current(r);
    if (!plans.length) return;
    const reads = plans.map(p => r.planReads.get(p.key)!);
    const points = await this.points.read(reads.map(s => s.identity), current, true);
    if (!current()) return;
    for (const [i, s] of reads.entries()) {
      if (!current() || r.saveQueued) return;
      const { point, seed } = points[i];
      const p = plans[i];
      if (point.state === 'unavailable') { s.point = null; continue; }
      if (point.state === 'absent') {
        s.point = null;
        if (s.triedOrigin || !r.budget.writes) continue;
        s.triedOrigin = true;
        const origin = seed ?? s.originAt;
        r.budget.writes--;
        const written = await this.points.write(s.identity, origin, true, current);
        if (!current()) return;
        if (!written.ok) continue;
        s.point = origin;
      } else {
        s.triedOrigin = true;
        s.point = point.revision;
      }
      if (s.point >= p.revision || r.saveQueued || r.plans.find(live => live.key === p.key)?.revision !== p.revision) continue;
      if ((s.attempt?.after === s.point && s.attempt.to === p.revision) || !r.budget.digests) continue;
      const after = s.point, to = p.revision;
      r.budget.digests--;
      const result = await readChangeDigest(this.boundedService(r, DIGEST_LIMITS.responseBytes), {
        storeId: s.identity.storeId, source: s.identity.source, plan: s.identity.plan, to, cleanupRev: cleanup(p), after,
      });
      if (!current()) return;
      const attempt: NonNullable<PlanRead['attempt']> = s.attempt = { after, to, complete: false };
      if (!result.ok) continue;
      const d = result.digest;
      if (!d.validTarget || d.interval.targetLifecycle !== p.lifecycle || d.interval.currentLifecycle !== p.lifecycle ||
        d.cleanup.state !== 'visible' || !sameBinding(d.sourceBinding, s.identity.binding) || d.interval.coverageStart === null ||
        d.work.inputBytes > DIGEST_LIMITS.bytes || d.work.intervalSnapshots > DIGEST_LIMITS.snapshots || d.work.baselineLookups > 1) continue;
      const { completed, blocked } = d.summary.events;
      const maxEvents = Math.min(to - d.interval.coverageStart, DIGEST_LIMITS.snapshots) * LIMITS.planItems;
      if (completed > maxEvents || blocked > maxEvents) continue;
      attempt.complete = d.complete && d.availability === 'comparison';
      if (completed || blocked) attempt.row = {
        key: p.key, title: p.title, after, to, coverageFrom: d.interval.coverageStart,
        partial: !attempt.complete, counts: { completed, blocked },
      };
    }
    if (current()) this.notify(r, 'data');
  }

  private content(r: Reading): ReturnSummaryContent | null {
    let partial = r.omitted, completed = 0, blocked = 0;
    const plans: ReturnSummaryPlan[] = [];
    for (const p of r.plans) {
      const { point, attempt } = r.planReads.get(p.key)!;
      if (point === p.revision) continue;
      if (point === null || attempt?.after !== point || attempt.to !== p.revision || !attempt.complete) partial = true;
      if (point === null || attempt?.after !== point || attempt.to !== p.revision || !attempt.row) continue;
      plans.push(attempt.row);
      completed += attempt.row.counts.completed;
      blocked += attempt.row.counts.blocked;
    }
    return plans.length ? { counts: { completed, blocked }, plans, partial } : null;
  }

  private view(r: Reading): ReturnSummaryView {
    const details = r.details;
    if (details?.shown) return { state: 'details', content: details.content, save: details.save };
    const content = details?.save === 'pending' ? null : this.content(r);
    return content ? { state: 'summary', content } : hiddenPanel.view;
  }

  private notify(r: Reading, kind: Parameters<ReturnSummaryHost['changed']>[0]) {
    // Compare only the bounded visible projection, not checkpoint or request bookkeeping.
    // An unrelated paint may already have rendered it while a comparison was in flight.
    const key = JSON.stringify(this.view(r));
    if (key === r.reportedView) return;
    r.reportedView = key;
    this.host.changed(kind);
  }

  private panel(r: Reading): ReturnSummaryPanel {
    const view = this.view(r);
    r.reportedView = JSON.stringify(view);
    const details = r.details;
    if (view.state === 'details' && details) return {
      ...hiddenPanel,
      view,
      closeDetails: () => {
        if (!this.current(r) || r.details !== details) return;
        details.shown = false;
        if (details.save !== 'pending') r.details = null;
        this.notify(r, 'action');
      },
      retrySave: (event) => {
        if (!event.isTrusted || !this.current(r) || r.details !== details || !details.shown || details.save !== 'failed') return;
        this.enqueueSave(r, details);
      },
    };
    if (view.state !== 'summary') return hiddenPanel;
    const { content } = view;
    return {
      ...hiddenPanel,
      view,
      openDetails: (event) => {
        if (!event.isTrusted || !this.current(r) || r.details || JSON.stringify(content) !== JSON.stringify(this.content(r))) return;
        this.enqueueSave(r, r.details = { content, remaining: content.plans, save: 'pending', shown: true });
      },
    };
  }

  private enqueueSave(r: Reading, details: Details) {
    details.save = 'pending';
    r.saveQueued = true;
    this.notify(r, 'action');
    this.schedule();
  }

  private async save(r: Reading, details: Details) {
    const current = () => this.current(r), targets = details.remaining;
    const reads = targets.map(row => r.planReads.get(row.key)!);
    const remaining: ReturnSummaryPlan[] = [];
    const checked = new Map<string, PlanView>();
    for (const row of targets) {
      if (!current()) return;
      const p = r.plans.find(plan => plan.key === row.key)!;
      if (p.revision < row.to || !r.budget.heads) continue;
      r.budget.heads--;
      const head = await readPlanHead(this.boundedService(r, LIMITS.responseBytes), p);
      if (!current()) return;
      const { identity } = r.planReads.get(row.key)!;
      if (head.ok && head.envelope.storeId === identity.storeId && sameBinding(identity.binding, head.envelope.binding) &&
        visiblePlan(head.plan) && cleanup(p) === cleanup(head.plan) && p.lifecycle === head.plan.lifecycle && head.plan.revision >= row.to) {
        checked.set(row.key, p);
      }
    }
    const checks = targets.flatMap((row, i) => checked.has(row.key) ? [reads[i].identity] : []);
    const points = checks.length ? await this.points.read(checks, current) : [];
    if (!current()) return;
    let check = 0;
    for (const [i, row] of targets.entries()) {
      if (!current()) return;
      if (!checked.has(row.key)) { remaining.push(row); continue; }
      const { point } = points[check++];
      const s = reads[i];
      // An absent or earlier point no longer represents exactly what was displayed.
      if (point.state !== 'saved' || point.revision < row.after || r.plans.find(p => p.key === row.key)!.revision < row.to) {
        remaining.push(row); continue;
      }
      if (point.revision >= row.to) { s.point = point.revision; continue; }
      if (!r.budget.writes) { remaining.push(row); continue; }
      r.budget.writes--;
      const saved = await this.points.write(s.identity, row.to, false, current);
      if (!current()) return;
      if (saved.ok) s.point = row.to; else remaining.push(row);
    }
    details.remaining = remaining;
    details.save = remaining.length ? 'failed' : 'saved';
    if (!details.shown) r.details = null;
    r.reread = true;
    this.notify(r, 'data');
  }
}
