// The one line the host shows in the section's heading while the section is folded (OpenChamber 2.11 or later).
// Folding unmounts this frame and the host keeps the last text, so nothing here can correct it afterwards: it says only
// what was counted and when it was read, never a state such as working or Needs you.
import { GUEST_STATUS_SUMMARY_MAX, type HostClient } from '@openchamber/sdk';
import type { ViewContext } from '../shared/view-context.ts';
import type { PlanView } from '../shared/model.ts';
import { summarize } from '../shared/model.ts';
import { formatCount } from '../shared/format.ts';
import { resolveLanguage } from '../shared/i18n.ts';

/**
 * The date is there because a section can stay folded for days. The host gives about 150 px at the usual width and cuts
 * the end, so the least important part is last and the count has no words, as in the host's own Tasks section.
 */
function readAt(ms: number, locale: string) {
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  // Without the comma of some languages: those few pixels are what lets the time fit.
  try { return new Intl.DateTimeFormat(locale || undefined, options).format(ms).replace(', ', ' '); } catch { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); }
}

/** Null unless the last read succeeded, is verified as this setup's own, and the plan has tasks to count. */
export function foldedText(vc: Pick<ViewContext<unknown>, 'read' | 'failure' | 'lastGoodAt' | 'env'>, plan: PlanView | null): string | null {
  if (!plan || !vc.read?.binding.verified || vc.failure || vc.lastGoodAt === null || plan.sourceId !== vc.env.boundSource) return null;
  const { done, total } = summarize(plan, null), language = resolveLanguage('auto', vc.env.locale);
  if (!total) return null;
  const text = `${formatCount(done, language)}/${formatCount(total, language)} · ${readAt(vc.lastGoodAt, vc.env.locale)}`;
  return text.length <= GUEST_STATUS_SUMMARY_MAX ? text : null;
}

type Client = Pick<HostClient, 'setStatusSummary'>;
export class FoldedSummary {
  /** What the host has for `scope`; undefined when that is not known. */
  private sent: string | null | undefined;
  private scope = '';
  /** The reading a successful refresh confirmed last. A remembered one is never published. */
  private confirmed = '';

  /** After a successful refresh. */
  refreshed(vc: ViewContext<unknown>, plan: PlanView | null) { this.confirmed = reading(vc); this.publish(vc, plan); }
  /** After a failed refresh, which a paint can wait behind, and after a paint, such as for a new choice of plan. */
  updated(vc: ViewContext<unknown>, plan: PlanView | null) { this.publish(vc, plan); }

  /** Another session or directory: coming back to this one needs a new read, even while it is still remembered. */
  moved(vc: ViewContext<unknown>) { if (this.confirmed !== reading(vc)) this.reset(vc); }

  /** Another account, store or binding: cleared at once, until something is read under the new one. */
  reset(vc: ViewContext<unknown>) { this.confirmed = ''; this.publish(vc, null); }

  private publish(vc: ViewContext<unknown>, plan: PlanView | null) {
    if (vc.ctx.features?.statusSummary !== true) return;
    const scope = JSON.stringify([vc.ctx.statusScope, vc.session?.id, vc.directory]);
    // The host forgets the text with the session or project it was for.
    if (scope !== this.scope) { this.scope = scope; this.sent = undefined; }
    const text = this.confirmed === reading(vc) ? foldedText(vc, plan) : null;
    if (text === this.sent) return;
    this.sent = text;
    const host: Client = vc.host;
    // Refused, for example because the session changed meanwhile: the next refresh or paint sends it again.
    host.setStatusSummary(text).catch(() => { if (this.scope === scope && this.sent === text) this.sent = undefined; });
  }
}
const reading = (vc: ViewContext<unknown>) => JSON.stringify([vc.ctx.connection?.account, vc.identity, vc.session?.id, vc.directory]);
