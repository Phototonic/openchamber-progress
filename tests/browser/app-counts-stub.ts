import * as counts from '../../ui/shared/incomplete-counts.ts';
import * as quiet from '../../ui/shared/quiet-plans.ts';
import * as cancellation from '../../ui/shared/plan-user-cancel.ts';
import { childAttention } from '../../ui/shared/child-plan-progress.ts';
import { delegationVersion } from '../../ui/shared/adapter.ts';

// Controller harnesses stub presentation, but retain the real count derivation.
// The real indicator DOM and interactions are covered by the rendered driver.
class IncompleteCounts {
  facts = counts.emptyCountFacts();
  paint(_root: unknown, options: { facts: counts.CountFacts }) { this.facts = options.facts; }
  dispose() {}
}

export const appCountsModules: Record<string, unknown> = {
  './incomplete-counts.ts': counts,
  './incomplete-counts-view.ts': { IncompleteCounts, COUNT_CSS: '' },
  './quiet-plans.ts': quiet,
  './plan-user-cancel.ts': cancellation,
  './child-plan-progress.ts': { childAttention },
  './adapter.ts': { delegationVersion },
};
