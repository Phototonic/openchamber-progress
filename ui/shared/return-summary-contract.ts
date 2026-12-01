import { DIGEST_LIMITS } from '../../shared/change-digest.ts';
import type { DeviceStorage } from './change-digest-checkpoint.ts';
import type { PlanView, StoreRead } from './model.ts';
import type { ServiceHost } from './source.ts';

/**
 * One visible, claimed session/context visit; revisions and changes to the admitted plans do not
 * replenish it. Service work is serial (one request in flight, even when a visit is retired).
 * Digest admission reserves worst-case cost even on failure: at most 128 MiB service digest input
 * and 4 MiB digest replies in total. Acknowledgement uses at most 16 first-page plan checks
 * (at most 16 MiB replies), with no continuation. No History traversal or new timer.
 */
export const RETURN_SUMMARY_LIMITS = {
  plans: 4, digests: 16, headReads: 16, concurrency: 1,
  digestInputBytes: 16 * DIGEST_LIMITS.bytes, digestReplyBytes: 16 * DIGEST_LIMITS.responseBytes,
  checkpointKeys: 2000, checkpointDeletesPerWrite: 4, checkpointWrites: 20,
} as const;

export type ReturnSummaryCounts = Readonly<{ completed: number; blocked: number }>;

export interface ReturnSummaryPlan {
  readonly key: string;
  readonly title: string;
  readonly after: number;
  readonly to: number;
  readonly coverageFrom: number;
  readonly partial: boolean;
  readonly counts: ReturnSummaryCounts;
}

export interface ReturnSummaryContent {
  readonly counts: ReturnSummaryCounts;
  readonly plans: readonly ReturnSummaryPlan[];
  /** Counts describe witnessed transitions only; other intervals or library pages may be missing. */
  readonly partial: boolean;
}

export type ReturnSummaryView =
  | { state: 'hidden' }
  | { state: 'summary'; content: ReturnSummaryContent }
  | { state: 'details'; content: ReturnSummaryContent; save: 'pending' | 'saved' | 'failed' };

export interface ReturnSummaryActivation { readonly isTrusted: boolean }
export interface ReturnSummaryPanel {
  readonly view: ReturnSummaryView;
  /** Call only on the actual open action (trusted click, including keyboard/touch synthesis). */
  readonly openDetails: (activation: ReturnSummaryActivation) => void;
  readonly closeDetails: () => void;
  /** While details remain open, deliberately retry any unsuccessful saves. */
  readonly retrySave: (activation: ReturnSummaryActivation) => void;
}

export interface ReturnSummaryClaim {
  /** Opaque, stable selected-session reading identity, including its location/action scope. */
  scope: string;
  integrationAccount: string | null;
  read: Pick<StoreRead, 'storeId' | 'binding' | 'sources' | 'truncated' | 'multiPage'>;
  /**
   * Ordered, server-session-scoped list (owners then participants), not the picker selection.
   * Pass the rail's quiet-filtered list or the Work Status session's list, never a library list.
   * Only unique, visible plans on the verified bound source qualify. Take the first four.
   */
  plans: readonly PlanView[];
  capable: boolean;
  fresh: boolean;
}

export interface ReturnSummaryHost {
  service: (current: () => boolean) => ServiceHost;
  storage: DeviceStorage;
  deviceStorage: () => boolean;
  visible: () => boolean;
  /** Only open, close and retry are UI actions. Comparisons and save results are background data. */
  changed: (kind: 'action' | 'data') => void;
}

export interface ReturnSummaryReading {
  /** Claim on eligible paints. An unclaimed paint parks and retires the visit. */
  beginPaint(): void;
  claim(claim: ReturnSummaryClaim): ReturnSummaryPanel;
  endPaint(): void;
  /** Existing successful list-refresh cadence, after painting/claiming the new read. */
  refresh(): void;
  hidden(): void;
  dispose(): void;
}

/**
 * Separate `sv1` device points (the SDK namespace partitions installations). No History writes:
 * use its valid saved point only as an initial seed, otherwise initialize once at the first
 * observed revision. No revision zero or initial digest. Compare non-overlapping `(after, to]`
 * intervals per plan. Count `completed` and `blocked` transitions, even when later reversed.
 * No line for empty/unknown alone. Never advance a plan with no displayed positive highlights.
 * A positive partial suffix can be saved only when its qualification is displayed with it.
 *
 * Each refresh coalesces checkpoint work: one bounded namespace inventory (one full reread
 * on a raced record), with highest values only, independently validated for both namespaces.
 * An activation pins displayed plan targets; later revisions do not advance them. Scope,
 * membership, binding, cleanup, account and hidden transitions retire pending actions. A
 * dispatched device write can finish only under its captured identity. Keep the open details
 * readable after a successful save; once closed, aggregates reflect any unacknowledged targets.
 */
