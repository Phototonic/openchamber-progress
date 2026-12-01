import { performance } from 'node:perf_hooks';
import { ServiceHostError, type ServiceHost } from '@openchamber/sdk';
import { sessionPlanMarkPayload } from './session-plan-mark-design.ts';
import {
  SESSION_PLAN_MARK_LIMITS as LIMITS,
  type SessionPlanMarkPayload, type SessionPlanMarksScope, type SessionPlanMarksSnapshot,
} from './session-plan-marks-contract.ts';

export const MARK_CHECK_MS = 1_000;
export interface MarkSource {
  read(): SessionPlanMarksSnapshot;
  /** Cheap batch fence. A changed input is read afresh on the next check. */
  isCurrent(): boolean;
  close(): void;
}

function sameScope(a: SessionPlanMarksScope | null, b: SessionPlanMarksScope | null) {
  return a === b || !!(a && b && a.storeId === b.storeId && a.sourceId === b.sourceId &&
    a.bindingGeneration === b.bindingGeneration);
}

export class SessionPlanMarkPublisher {
  // A null entry reserves a possibly held target after an ambiguous transport
  // error, but never serves as an acknowledgement of any payload.
  private readonly held = new Map<string, SessionPlanMarkPayload | null>();
  private readonly writes: number[] = [];
  private scope: SessionPlanMarksScope | null = null;
  private retryAt = 0;
  private stopped = false;
  private active = false;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly source: MarkSource;
  private readonly host: Pick<ServiceHost, 'setMark'>;
  private readonly clock: () => number;

  constructor(
    source: MarkSource,
    host: Pick<ServiceHost, 'setMark'>,
    clock: () => number = () => performance.now(),
  ) {
    this.source = source;
    this.host = host;
    this.clock = clock;
  }

  start() {
    if (this.stopped || this.timer) return;
    const tick = () => {
      this.timer = setTimeout(tick, MARK_CHECK_MS).unref();
      void this.reconcile();
    };
    this.timer = setTimeout(tick, 0).unref();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.timer);
    this.held.clear();
    this.writes.length = 0;
    this.source.close();
    // The token and its marks belong to the host; do not clear on stop.
  }

  async reconcile() {
    if (this.active || this.stopped || this.clock() < this.retryAt) return;
    this.active = true;
    try {
      const snapshot = this.source.read();
      const desired = new Map<string, SessionPlanMarkPayload>();
      if (snapshot.scope) {
        for (const { target, state, counts } of snapshot.marks.slice(0, LIMITS.targets)) {
          // The service SDK has no guest device-storage reader.
          desired.set(target.sessionId, sessionPlanMarkPayload({ state, counts }));
        }
      }
      const same = sameScope(this.scope, snapshot.scope);
      for (const sessionId of this.held.keys()) {
        if ((!same || !desired.has(sessionId)) && !await this.send(sessionId, null)) return;
      }
      if (this.stopped) return;
      this.scope = snapshot.scope;
      for (const [sessionId, mark] of desired) {
        const current = this.held.get(sessionId);
        if (current?.icon === mark.icon && current.tone === mark.tone && current.text === mark.text) continue;
        if (!await this.send(sessionId, mark)) return;
      }
    } catch {
      // A read fault is not a deletion and cannot authorize new writes.
    } finally {
      this.active = false;
    }
  }

  private async send(sessionId: string, mark: SessionPlanMarkPayload | null) {
    if (this.stopped) return false;
    const now = this.clock();
    while (this.writes.length && now - this.writes[0]! >= LIMITS.changeWindowMs) this.writes.shift();
    if (this.writes.length >= LIMITS.changes || !this.source.isCurrent()) return false;
    let saved: boolean;
    try {
      saved = (await this.host.setMark({ sessionId }, mark)).saved === true;
    } catch (error) {
      if (this.stopped) return false;
      if (error instanceof ServiceHostError) {
        if (error.status === 401 || error.status === 403) {
          this.stop();
          return false;
        }
        if (error.code === 'TOO_MANY_EVENTS' || error.code === 'TOO_MANY_MARKS') {
          this.retryAt = this.clock() + (error.code === 'TOO_MANY_EVENTS' ? LIMITS.changeWindowMs : MARK_CHECK_MS);
          return false;
        }
      }
      saved = false;
    }
    if (this.stopped) return false;
    // Count at response time so a delayed callback cannot shorten the window.
    this.writes.push(this.clock());
    if (!saved) {
      this.held.set(sessionId, null);
      this.retryAt = this.clock() + MARK_CHECK_MS;
      return false;
    }
    if (mark) this.held.set(sessionId, mark);
    else this.held.delete(sessionId);
    return true;
  }
}
