/** Every rendered `*-qa.ts` file: how scripts/browser-drivers.ts runs it, or why it does not.
 * driver-manifest.test.ts fails when a file is missing here. */
export interface BrowserDriver {
  /** Name for `--only` and the artifact folder. */
  id: string;
  file: string;
  /** Extra arguments after `--chromium <path> --artifacts <dir>`. `{artifacts}` is the driver's own folder. */
  args?: string[];
  env?: Record<string, string>;
  /** Starts the built service, or only reads the built guests. Either way `bun run build:all` must run first. */
  build?: 'service' | 'guests';
  /** Must not share the machine with another driver, and why. Every fixture takes a free port. */
  alone?: string;
  /** Usual length, used to balance shards. */
  seconds: number;
  /** Seconds before the driver is stopped and counted as failed. */
  timeout: number;
}

const SOURCE = ['--source'];

export const DRIVERS: BrowserDriver[] = [
  { id: 'capture-comparison', file: 'capture-comparison-qa.ts', build: 'guests', seconds: 24, timeout: 180 },
  { id: 'change-digests', file: 'change-digests-qa.ts', build: 'guests', seconds: 60, timeout: 240 },
  { id: 'change-digests-prerequisites', file: 'change-digests-qa.ts', args: ['--only', 'prerequisites'], build: 'guests', seconds: 30, timeout: 180 },
  { id: 'change-digests-return-summary', file: 'change-digests-qa.ts', args: ['--only', 'return-summary'], build: 'guests', seconds: 30, timeout: 180 },
  { id: 'cleanup', file: 'cleanup-qa.ts', args: SOURCE, build: 'service', seconds: 60, timeout: 240 },
  { id: 'cleanup-selection', file: 'cleanup-selection-qa.ts', args: SOURCE, build: 'guests', seconds: 17, timeout: 120 },
  { id: 'cleanup-tidy', file: 'cleanup-tidy-qa.ts', args: SOURCE, build: 'guests', seconds: 49, timeout: 240 },
  { id: 'delegation-intent', file: 'delegation-intent-qa.ts', args: SOURCE, seconds: 38, timeout: 180 },
  { id: 'delegation-intent-real-service', file: 'delegation-intent-qa.ts', args: [...SOURCE, '--real-service'], seconds: 38, timeout: 180 },
  { id: 'dependency-map-accessibility', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-accessibility'], build: 'guests', seconds: 30, timeout: 240 },
  { id: 'dependency-map-attribution', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-attribution'], build: 'guests', seconds: 30, timeout: 240 },
  { id: 'dependency-map-controls', file: 'dependency-map-controls-qa.ts', seconds: 14, timeout: 120 },
  { id: 'dependency-map-final', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-final'], build: 'guests', seconds: 60, timeout: 300 },
  { id: 'dependency-map-interaction', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-interaction'], build: 'guests', seconds: 60, timeout: 300 },
  { id: 'dependency-map-large', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-large', '--measure'], build: 'guests', alone: 'measures timing', seconds: 60, timeout: 300 },
  { id: 'dependency-map-open', file: 'dependency-map-open-qa.ts', seconds: 9, timeout: 120 },
  { id: 'dependency-map-opening', file: 'dependency-map-opening-qa.ts', seconds: 79, timeout: 300 },
  { id: 'dependency-map-render', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-render'], build: 'guests', seconds: 30, timeout: 240 },
  // The rail and board slices also run everything in the primitives slice.
  { id: 'design-board', file: 'plan-task-search-qa.ts', args: ['--only', 'design-refactor', '--design-slice', 'board'], build: 'guests', seconds: 60, timeout: 300 },
  { id: 'design-rail', file: 'plan-task-search-qa.ts', args: ['--only', 'design-refactor', '--design-slice', 'rail'], build: 'guests', seconds: 60, timeout: 300 },
  { id: 'design-status', file: 'design-status-qa.ts', args: SOURCE, seconds: 12, timeout: 120 },
  { id: 'focus-controls', file: 'focus-controls-qa.ts', build: 'guests', seconds: 255, timeout: 480 },
  { id: 'follow-reported-work', file: 'follow-reported-work-qa.ts', env: { QA_SCREENSHOT: '{artifacts}/board.png' }, build: 'guests', seconds: 4, timeout: 90 },
  { id: 'fullscreen-layout', file: 'fullscreen-layout-qa.ts', env: { BOARD_LAYOUT_ARTIFACTS: '{artifacts}' }, build: 'guests', seconds: 14, timeout: 120 },
  { id: 'history', file: 'history-qa.ts', args: SOURCE, seconds: 4, timeout: 90 },
  { id: 'history-map', file: 'history-map-qa.ts', env: { HISTORY_MAP_SCREENSHOT: '{artifacts}/history-map.png' }, build: 'guests', seconds: 10, timeout: 90 },
  { id: 'interface-language', file: 'interface-language-qa.ts', build: 'guests', seconds: 15, timeout: 120 },
  { id: 'interface-language-reading', file: 'interface-language-reading-qa.ts', build: 'service', seconds: 20, timeout: 120 },
  { id: 'joint-readiness-preview', file: 'joint-readiness-preview-qa.ts', env: { MAP_PREVIEW_SCREENSHOT: '{artifacts}/map.png', PREVIEW_SCREENSHOT: '{artifacts}/preview.png' }, build: 'guests', seconds: 22, timeout: 120 },
  { id: 'keyboard-focus', file: 'plan-task-search-qa.ts', args: ['--only', 'keyboard-focus'], build: 'guests', seconds: 60, timeout: 300 },
  { id: 'keyboard-focus-replay', file: 'plan-task-search-qa.ts', args: ['--only', 'keyboard-focus-replay'], build: 'guests', seconds: 60, timeout: 300 },
  { id: 'large-library', file: 'large-library-qa.ts', args: SOURCE, build: 'service', alone: 'measures timing', seconds: 120, timeout: 360 },
  { id: 'large-plan', file: 'plan-task-search-qa.ts', args: ['--only', 'large-plan', '--built-service', '--measure'], build: 'service', alone: 'measures timing', seconds: 60, timeout: 300 },
  { id: 'managed-migration', file: 'managed-migration-qa.ts', args: SOURCE, seconds: 60, timeout: 240 },
  { id: 'needs-you', file: 'needs-you-qa.ts', build: 'guests', seconds: 122, timeout: 360 },
  { id: 'needs-you-inbox', file: 'needs-you-inbox-qa.ts', args: [...SOURCE, '--real-service'], build: 'guests', seconds: 91, timeout: 300 },
  { id: 'openspec-changes', file: 'openspec-changes-qa.ts', args: SOURCE, seconds: 180, timeout: 480 },
  { id: 'phone-layout', file: 'phone-layout-qa.ts', args: SOURCE, seconds: 27, timeout: 120 },
  { id: 'phone-map', file: 'phone-map-qa.ts', args: SOURCE, seconds: 30, timeout: 120 },
  { id: 'plan-activity', file: 'plan-activity-qa.ts', args: SOURCE, seconds: 20, timeout: 120 },
  { id: 'plan-document-markdown', file: 'plan-document-markdown-qa.ts', build: 'guests', seconds: 27, timeout: 150 },
  { id: 'plan-header', file: 'plan-header-qa.ts', args: SOURCE, seconds: 36, timeout: 180 },
  { id: 'plan-relations-children', file: 'plan-relations-qa.ts', args: [...SOURCE, '--case', 'children'], seconds: 10, timeout: 90 },
  { id: 'plan-relations-requires', file: 'plan-relations-qa.ts', args: [...SOURCE, '--case', 'requires'], seconds: 10, timeout: 90 },
  { id: 'plan-task-search', file: 'plan-task-search-qa.ts', args: ['--built-service'], build: 'service', seconds: 177, timeout: 480 },
  { id: 'preview-summaries', file: 'preview-summaries-qa.ts', build: 'service', seconds: 20, timeout: 120 },
  { id: 'quiet-plans', file: 'quiet-plans-qa.ts', args: SOURCE, seconds: 20, timeout: 120 },
  { id: 'rail-featured-plan', file: 'rail-featured-plan-qa.ts', args: SOURCE, seconds: 15, timeout: 120 },
  { id: 'rail-plan-choice', file: 'plan-task-search-qa.ts', args: ['--only', 'rail-plan-choice'], build: 'guests', seconds: 30, timeout: 240 },
  { id: 'reading-views', file: 'reading-views-qa.ts', args: SOURCE, seconds: 60, timeout: 240 },
  { id: 'ready-tasks', file: 'ready-tasks-qa.ts', build: 'guests', seconds: 77, timeout: 240 },
  { id: 'reported-durations', file: 'reported-durations-qa.ts', args: SOURCE, seconds: 49, timeout: 180 },
  { id: 'reporting-health', file: 'reporting-health-qa.ts', build: 'service', seconds: 18, timeout: 120 },
  { id: 'return-summary-view', file: 'return-summary-view-qa.ts', seconds: 3, timeout: 90 },
  { id: 'session-context', file: 'session-context-qa.ts', build: 'guests', seconds: 20, timeout: 120 },
  { id: 'setup-needed-action', file: 'setup-needed-action-qa.ts', args: SOURCE, build: 'service', seconds: 13, timeout: 120 },
  { id: 'single-row-map', file: 'single-row-map-qa.ts', env: { MAP_ROW_ARTIFACTS: '{artifacts}' }, build: 'guests', seconds: 11, timeout: 90 },
  { id: 'status-picker', file: 'status-picker-qa.ts', build: 'guests', seconds: 20, timeout: 120 },
  { id: 'subagent-activity', file: 'subagent-activity-qa.ts', args: SOURCE, seconds: 60, timeout: 240 },
  { id: 'summary-text-panel', file: 'summary-text-panel-qa.ts', args: SOURCE, seconds: 7, timeout: 90 },
  { id: 'surface-shell', file: 'surface-shell-qa.ts', args: SOURCE, build: 'guests', seconds: 53, timeout: 240 },
  { id: 'task-assignment-state', file: 'task-assignment-state-qa.ts', env: { ASSIGNMENT_SCREENSHOT: '{artifacts}/assignment.png' }, build: 'guests', seconds: 7, timeout: 90 },
  { id: 'task-discovery-origin', file: 'task-discovery-origin-qa.ts', env: { DISCOVERY_SCREENSHOT: '{artifacts}/discovery.png' }, build: 'guests', seconds: 4, timeout: 90 },
  { id: 'task-report-history', file: 'task-report-history-qa.ts', env: { TASK_HISTORY_SCREENSHOT: '{artifacts}/task-history.png' }, build: 'guests', seconds: 4, timeout: 90 },
  { id: 'turn-observation', file: 'turn-observation-qa.ts', args: SOURCE, build: 'service', seconds: 42, timeout: 180 },
];

/** Drivers that need a running host, by the name `--only` would take. The runner never starts them. */
export const REAL_HOST: Record<string, string> = {
  'managed-companion': 'driven by the managed-host backend fixtures',
  'native-extension-updates': 'driven by tests/fixtures/native-extension-updates-host.ts',
  'plan-composer': 'takes a disposable host and control URL; see docs/compatibility.md',
};

/** Modules a driver above imports; running one alone does nothing. */
export const HELPERS: string[] = [
  'board-qa.ts', 'dependency-map-arrows-qa.ts', 'dependency-map-final-qa.ts', 'design-board-lifetime-qa.ts', 'design-board-qa.ts',
  'design-board-review-qa.ts', 'design-d8-qa.ts', 'design-primitives-qa.ts', 'design-refactor-qa.ts', 'incomplete-counts-qa.ts',
  'progress-qa.ts', 'progress-retirement-qa.ts', 'refresh-traffic-qa.ts',
];
