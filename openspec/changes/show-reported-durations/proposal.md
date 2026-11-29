# Show how much time the reports cover

## Why

The List shows elapsed time while a task is reported in progress, but that time disappears when the task is done. A reader looking back at a plan cannot tell whether its reports cover ten minutes or two days.

## What Changes

- Show reported time beside a Done task on the rail and fullscreen board: from its first working report in the completed attempt to the report that marked it done.
- Show one “ran for” figure for the selected plan once it is closed: wall time between its first and last reports. An active plan shows no plan figure, so it never reads lower than a task's live timer. Parallel tasks count once. Neither figure is a measure of effort. Show **unknown** when the reports do not establish a duration.

### Non-goals

No estimates, predictions, active-work accounting, live clock, new setting, Work Status row, export or change to counts. No new report input, stored timestamp, schema migration, backfill or host permission.

## Capabilities

### Modified Capabilities

- `progress-surface-hierarchy`: reported durations in the selected-plan header and Done rows, without changing the reading order or adding a view.

## Impact

An additive, opt-in read on the existing plan-detail route uses stored revision history. It affects the service, shared wire types, rail and board, localized text, focused service/browser checks and the contract, backend and UI guides. No new runtime entry or host version requirement.
