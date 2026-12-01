import * as childPlanProgress from '../../ui/shared/child-plan-progress.ts';

// VM-transpiled shared components and guest entries use different relative
// specifiers. Both resolve to the complete production module, not stubs.
export const childPlanProgressModules: Readonly<Record<string, typeof childPlanProgress | undefined>> = {
  './child-plan-progress.ts': childPlanProgress,
  '../shared/child-plan-progress.ts': childPlanProgress,
};
