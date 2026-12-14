## ADDED Requirements

### Requirement: Explicit rail footer outcomes

The rail SHALL make an explicit retry visibly and accessibly busy while pending, prevent duplicate activation of that attempt, and report its outcome once even when the failure text repeats. A failed device hide SHALL keep the item available, give the reason inside the open sheet and retain meaningful focus. Refreshes and retired readings MUST NOT replay feedback.

#### Scenario: Retry fails the same way
- **WHEN** the reader retries a failed Needs you, saved-choice or sub-agent read and the same failure returns
- **THEN** the pending state ends, the failure remains visible and is announced again for this action, and the retry remains reachable with focus if the reader stayed there

#### Scenario: Retry succeeds
- **WHEN** the retry succeeds and its focused control disappears
- **THEN** focus moves to the relevant surviving entry or reading fallback and the existing recovery notice is announced once

#### Scenario: Hide is not saved
- **WHEN** the reader hides an item in the Needs you sheet and the device write fails
- **THEN** the sheet stays open, the item is not presented as hidden, the failure is visible and announced once and focus stays at the affected action or a nearby available target inside the sheet
- **AND** no successful hide or Undo is claimed for that attempt

#### Scenario: Reading changed
- **WHEN** the reader leaves the reading before a pending action ends
- **THEN** its completion neither moves focus nor announces a result in the new reading

## MODIFIED Requirements

### Requirement: Advanced controls leave the default UI without losing facts

The default UI MUST NOT show the Details disclosure, reporting-health panel, diagnostic footer disclosures, task view options, participant filter, order toggle, expand/collapse all, per-task copy, map heading and count line, or scope and coverage sentences. Every diagnostic fact they showed SHALL remain reachable under Troubleshooting → Advanced details. No service data or route except the retired update compatibility reply SHALL be removed.

#### Scenario: Advanced details
- **WHEN** the user opens Troubleshooting and expands Advanced details
- **THEN** the plan and store identifiers, recording state, document state, live-session count, report authorship and health observations that Details and Reporting health showed are present

#### Scenario: Support summary
- **WHEN** the user copies the support summary
- **THEN** every line it contained before this change is present with the same text, order and values
- **AND** appended lines state the active incomplete-count reasons and this build's limits using fixed vocabulary, with no plan text, identifiers or paths

#### Scenario: Troubleshooting panel
- **WHEN** Troubleshooting opens
- **THEN** it shows one sentence stating that the summary contains no plan text or file paths, Copy support summary, Check again and collapsed Advanced details

#### Scenario: Unfinished filter
- **WHEN** the user wants only unfinished tasks
- **THEN** List offers one filter toggle at the end of the view row, named for showing unfinished tasks only and exposing its pressed state, and Map keeps Show all / Unfinished in its help-and-filters control
