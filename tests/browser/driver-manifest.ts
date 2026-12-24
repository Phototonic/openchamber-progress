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
  { id: 'beads-draft', file: 'beads-qa.ts', args: [...SOURCE, '--only', 'draft'], seconds: 20, timeout: 180 },
  { id: 'beads-fit', file: 'beads-qa.ts', args: [...SOURCE, '--only', 'fit'], seconds: 60, timeout: 240 },
  { id: 'beads-flow', file: 'beads-qa.ts', args: [...SOURCE, '--only', 'flow'], seconds: 40, timeout: 180 },
  { id: 'beads-map', file: 'beads-qa.ts', args: [...SOURCE, '--only', 'map'], seconds: 30, timeout: 180 },
  { id: 'capture-comparison', file: 'capture-comparison-qa.ts', build: 'guests', seconds: 37, timeout: 180 },
  { id: 'change-digests', file: 'change-digests-qa.ts', build: 'guests', seconds: 54, timeout: 240 },
  { id: 'change-digests-prerequisites', file: 'change-digests-qa.ts', args: ['--only', 'prerequisites'], build: 'guests', seconds: 8, timeout: 180 },
  { id: 'change-digests-return-summary', file: 'change-digests-qa.ts', args: ['--only', 'return-summary'], build: 'guests', seconds: 14, timeout: 180 },
  { id: 'cleanup', file: 'cleanup-qa.ts', args: SOURCE, build: 'service', seconds: 84, timeout: 240 },
  { id: 'cleanup-selection', file: 'cleanup-selection-qa.ts', args: SOURCE, build: 'guests', seconds: 18, timeout: 120 },
  { id: 'cleanup-tidy', file: 'cleanup-tidy-qa.ts', args: SOURCE, build: 'guests', seconds: 61, timeout: 240 },
  { id: 'delegation-intent', file: 'delegation-intent-qa.ts', args: SOURCE, seconds: 38, timeout: 180 },
  { id: 'delegation-intent-real-service', file: 'delegation-intent-qa.ts', args: [...SOURCE, '--real-service'], seconds: 35, timeout: 180 },
  { id: 'dependency-map-accessibility', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-accessibility'], build: 'guests', seconds: 34, timeout: 240 },
  { id: 'dependency-map-attribution', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-attribution'], build: 'guests', seconds: 40, timeout: 240 },
  { id: 'dependency-map-controls', file: 'dependency-map-controls-qa.ts', seconds: 14, timeout: 120 },
  { id: 'dependency-map-final', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-final'], build: 'guests', seconds: 192, timeout: 480 },
  { id: 'dependency-map-first-shown', file: 'dependency-map-first-shown-qa.ts', seconds: 45, timeout: 240 },
  { id: 'dependency-map-interaction', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-interaction'], build: 'guests', seconds: 106, timeout: 300 },
  { id: 'dependency-map-large', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-large', '--measure'], build: 'guests', alone: 'measures timing', seconds: 193, timeout: 510 },
  { id: 'dependency-map-open', file: 'dependency-map-open-qa.ts', seconds: 10, timeout: 120 },
  { id: 'dependency-map-opening', file: 'dependency-map-opening-qa.ts', seconds: 83, timeout: 300 },
  { id: 'dependency-map-render', file: 'plan-task-search-qa.ts', args: ['--only', 'dependency-map-render'], build: 'guests', seconds: 16, timeout: 240 },
  // The rail and board slices also run everything in the primitives slice.
  { id: 'design-board', file: 'plan-task-search-qa.ts', args: ['--only', 'design-refactor', '--design-slice', 'board'], build: 'guests', seconds: 131, timeout: 300 },
  { id: 'design-rail', file: 'plan-task-search-qa.ts', args: ['--only', 'design-refactor', '--design-slice', 'rail'], build: 'guests', seconds: 44, timeout: 300 },
  { id: 'design-status', file: 'design-status-qa.ts', args: SOURCE, seconds: 14, timeout: 120 },
  { id: 'focus-controls', file: 'focus-controls-qa.ts', build: 'guests', seconds: 253, timeout: 660 },
  { id: 'follow-reported-work', file: 'follow-reported-work-qa.ts', env: { QA_SCREENSHOT: '{artifacts}/board.png' }, build: 'guests', seconds: 4, timeout: 90 },
  { id: 'fullscreen-layout', file: 'fullscreen-layout-qa.ts', env: { BOARD_LAYOUT_ARTIFACTS: '{artifacts}' }, build: 'guests', seconds: 14, timeout: 120 },
  { id: 'history', file: 'history-qa.ts', args: SOURCE, seconds: 4, timeout: 90 },
  { id: 'history-map', file: 'history-map-qa.ts', env: { HISTORY_MAP_SCREENSHOT: '{artifacts}/history-map.png' }, build: 'guests', seconds: 11, timeout: 90 },
  { id: 'plan-replay', file: 'plan-replay-qa.ts', args: SOURCE, seconds: 53, timeout: 180 },
  { id: 'plan-first-report', file: 'plan-first-report-qa.ts', args: SOURCE, seconds: 20, timeout: 180 },
  { id: 'timeline', file: 'timeline-qa.ts', args: SOURCE, seconds: 6, timeout: 120 },
  { id: 'interface-language', file: 'interface-language-qa.ts', build: 'guests', seconds: 15, timeout: 120 },
  { id: 'interface-language-reading', file: 'interface-language-reading-qa.ts', build: 'service', seconds: 14, timeout: 120 },
  { id: 'joint-readiness-preview', file: 'joint-readiness-preview-qa.ts', env: { MAP_PREVIEW_SCREENSHOT: '{artifacts}/map.png', PREVIEW_SCREENSHOT: '{artifacts}/preview.png' }, build: 'guests', seconds: 22, timeout: 120 },
  { id: 'keyboard-focus', file: 'plan-task-search-qa.ts', args: ['--only', 'keyboard-focus'], build: 'guests', seconds: 150, timeout: 390 },
  { id: 'keyboard-focus-replay', file: 'plan-task-search-qa.ts', args: ['--only', 'keyboard-focus-replay'], build: 'guests', seconds: 43, timeout: 300 },
  { id: 'large-library', file: 'large-library-qa.ts', args: SOURCE, build: 'service', alone: 'measures timing', seconds: 215, timeout: 540 },
  { id: 'large-plan', file: 'plan-task-search-qa.ts', args: ['--only', 'large-plan', '--built-service', '--measure'], build: 'service', alone: 'measures timing', seconds: 72, timeout: 300 },
  { id: 'managed-migration', file: 'managed-migration-qa.ts', args: SOURCE, seconds: 48, timeout: 240 },
  { id: 'native-parts-together', file: 'native-parts-together-qa.ts', args: SOURCE, seconds: 10, timeout: 120 },
  { id: 'needs-you', file: 'needs-you-qa.ts', build: 'guests', seconds: 134, timeout: 360 },
  { id: 'needs-you-inbox', file: 'needs-you-inbox-qa.ts', args: [...SOURCE, '--real-service'], build: 'guests', seconds: 285, timeout: 600 },
  { id: 'needs-you-map', file: 'needs-you-inbox-qa.ts', args: [...SOURCE, '--real-service', '--map'], build: 'guests', seconds: 90, timeout: 240 },
  { id: 'openspec-changes', file: 'openspec-changes-qa.ts', args: SOURCE, seconds: 274, timeout: 690 },
  { id: 'openspec-switch', file: 'openspec-changes-qa.ts', args: [...SOURCE, '--only', 'switch'], seconds: 40, timeout: 180 },
  { id: 'phone-layout', file: 'phone-layout-qa.ts', args: SOURCE, seconds: 28, timeout: 120 },
  { id: 'phone-map', file: 'phone-map-qa.ts', args: SOURCE, seconds: 23, timeout: 120 },
  { id: 'plan-activity', file: 'plan-activity-qa.ts', args: SOURCE, seconds: 12, timeout: 120 },
  { id: 'plan-document-markdown', file: 'plan-document-markdown-qa.ts', build: 'guests', seconds: 26, timeout: 150 },
  { id: 'plan-header', file: 'plan-header-qa.ts', args: SOURCE, seconds: 37, timeout: 180 },
  { id: 'plan-relations-children', file: 'plan-relations-qa.ts', args: [...SOURCE, '--case', 'children'], seconds: 14, timeout: 90 },
  { id: 'plan-relations-requires', file: 'plan-relations-qa.ts', args: [...SOURCE, '--case', 'requires'], seconds: 16, timeout: 90 },
  { id: 'plan-task-search', file: 'plan-task-search-qa.ts', args: ['--built-service'], build: 'service', seconds: 212, timeout: 540 },
  { id: 'preview-summaries', file: 'preview-summaries-qa.ts', build: 'service', seconds: 26, timeout: 120 },
  { id: 'quiet-plans', file: 'quiet-plans-qa.ts', args: SOURCE, seconds: 9, timeout: 120 },
  { id: 'rail-featured-plan', file: 'rail-featured-plan-qa.ts', args: SOURCE, seconds: 5, timeout: 120 },
  { id: 'rail-plan-choice', file: 'plan-task-search-qa.ts', args: ['--only', 'rail-plan-choice'], build: 'guests', seconds: 3, timeout: 240 },
  { id: 'retry-focus', file: 'retry-focus-qa.ts', build: 'guests', seconds: 118, timeout: 300 },
  { id: 'reading-views', file: 'reading-views-qa.ts', args: SOURCE, seconds: 58, timeout: 240 },
  { id: 'project-plans', file: 'project-plans-qa.ts', args: SOURCE, seconds: 25, timeout: 150 },
  { id: 'today', file: 'today-qa.ts', args: SOURCE, seconds: 25, timeout: 150 },
  { id: 'ready-tasks', file: 'ready-tasks-qa.ts', build: 'guests', seconds: 77, timeout: 240 },
  { id: 'reported-durations', file: 'reported-durations-qa.ts', args: SOURCE, seconds: 50, timeout: 180 },
  { id: 'reporting-health', file: 'reporting-health-qa.ts', build: 'service', seconds: 39, timeout: 120 },
  { id: 'return-summary-view', file: 'return-summary-view-qa.ts', seconds: 2, timeout: 90 },
  { id: 'session-context', file: 'session-context-qa.ts', build: 'guests', seconds: 22, timeout: 120 },
  { id: 'session-plan-link', file: 'session-plan-link-qa.ts', args: SOURCE, seconds: 15, timeout: 120 },
  { id: 'setup-needed-action', file: 'setup-needed-action-qa.ts', args: SOURCE, build: 'service', seconds: 21, timeout: 120 },
  { id: 'single-row-map', file: 'single-row-map-qa.ts', env: { MAP_ROW_ARTIFACTS: '{artifacts}' }, build: 'guests', seconds: 15, timeout: 90 },
  { id: 'status-picker', file: 'status-picker-qa.ts', build: 'guests', seconds: 48, timeout: 120 },
  { id: 'storage-care', file: 'storage-care-qa.ts', args: SOURCE, build: 'service', seconds: 30, timeout: 150 },
  { id: 'subagent-activity', file: 'subagent-activity-qa.ts', args: SOURCE, seconds: 123, timeout: 330 },
  { id: 'summary-text-panel', file: 'summary-text-panel-qa.ts', args: SOURCE, seconds: 7, timeout: 90 },
  { id: 'surface-shell', file: 'surface-shell-qa.ts', args: SOURCE, build: 'guests', seconds: 58, timeout: 240 },
  { id: 'task-assignment-state', file: 'task-assignment-state-qa.ts', env: { ASSIGNMENT_SCREENSHOT: '{artifacts}/assignment.png' }, build: 'guests', seconds: 5, timeout: 90 },
  { id: 'task-discovery-origin', file: 'task-discovery-origin-qa.ts', env: { DISCOVERY_SCREENSHOT: '{artifacts}/discovery.png' }, build: 'guests', seconds: 5, timeout: 90 },
  { id: 'task-report-history', file: 'task-report-history-qa.ts', env: { TASK_HISTORY_SCREENSHOT: '{artifacts}/task-history.png' }, build: 'guests', seconds: 5, timeout: 90 },
  { id: 'tool-plans-details', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'details'], seconds: 60, timeout: 240 },
  { id: 'tool-plans-draft', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'draft'], seconds: 20, timeout: 240 },
  { id: 'tool-plans-fit', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'fit'], seconds: 75, timeout: 240 },
  { id: 'tool-plans-flow', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'flow'], seconds: 45, timeout: 240 },
  { id: 'tool-plans-opening', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'opening'], seconds: 60, timeout: 240 },
  { id: 'tool-plans-pictures', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'pictures'], seconds: 45, timeout: 240 },
  { id: 'tool-plans-seen', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'seen'], seconds: 30, timeout: 240 },
  { id: 'tool-plans-service', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'service'], seconds: 15, timeout: 240 },
  { id: 'tool-plans-setting', file: 'tool-plans-qa.ts', args: [...SOURCE, '--only', 'setting'], seconds: 30, timeout: 240 },
  { id: 'turn-observation', file: 'turn-observation-qa.ts', args: SOURCE, build: 'service', seconds: 44, timeout: 180 },
  { id: 'workflow-runs', file: 'workflow-runs-qa.ts', args: SOURCE, seconds: 40, timeout: 180 },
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
