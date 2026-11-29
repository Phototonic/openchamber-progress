# Lead with the plan’s reported state

## Why

“3/8” tells a reader how much has been reported done, but not whether the plan needs a decision. Put the reported state first and keep the count beside it so the reader can see both at a glance.

## What Changes

- Lead Work Status and the rail’s selected-plan header with one short, localized label and the existing whole-plan progress count, for example **Waiting for you · 3/8**.
- Use the same presentation in the board’s shared selected-plan header for current (non-archived) plans. Leave the library rows, pickers, search results and archived readings as they are.
- Distinguish a reported outcome, a request for the reader, blocked work and a gap in reporting. The label describes a plan report, not what a session is doing now.

### Non-goals

No new lifecycle, progress measure, colour scheme, badge, action, setting or notification. No change to plan selection, inbox membership, hiding, quiet filtering, exports or the report/service contract.

## Capabilities

### Modified Capabilities

- `progress-surface-hierarchy`: state and count lead the compact card and selected-plan reading without adding a new section.

## Impact

Guest presentation, translations, `docs/ui.md`, focused browser tests and rendered fixtures. No new dependency, permission, runtime entry or generated output.
