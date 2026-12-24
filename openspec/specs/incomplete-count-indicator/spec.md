# incomplete-count-indicator Specification

## Purpose
Show every count that may be low through one calm indicator, never presenting a possibly low count as exact, while keeping the reasons and limits available to support.

## Requirements

### Requirement: One calm indicator for possibly incomplete counts

When any count on the rail or board may be low and no first read is pending, the surface SHALL show exactly one neutral one-sentence indicator, last in its content, replacing the Partial cue and every coverage, truncation, traversal, history-partial, not-checked and not-loaded notice. It MUST NOT use warning colour or state limit numbers. While Project plans or a plan opened from it is shown, it SHALL be absent, except beside an incomplete zero count in the rail footer or the board's top bar.

#### Scenario: Several reasons at once
- **WHEN** older history is partly loaded, the host lists more sub-agents than are checked and some plans are unchecked
- **THEN** one indicator appears with one sentence, not one notice per reason

#### Scenario: Nothing incomplete
- **WHEN** every count on the surface is complete
- **THEN** no indicator is shown

#### Scenario: Expanded
- **WHEN** the user expands the indicator
- **THEN** one further sentence appears, with Load more when more can be loaded
- **AND** Load more requests one further bounded read and reports a failure in one line with a retry

#### Scenario: Screen reader
- **WHEN** the indicator appears or its expanded state changes
- **THEN** it is exposed as a named, expandable control, and its appearance is announced politely at most once per refresh

#### Scenario: Project plans or a change shown
- **WHEN** the reader opens Project plans or a change, on the rail or the board, while a count read for plans may be low
- **THEN** no indicator is shown with it, and every count still shown that may be low keeps its plus mark
- **AND** a possibly low count of the change itself carries the plus mark, with its reason stated in its card's accessible name or behind its information control
- **AND** the indicator is shown again under its existing rules, dismissal included, when the reader returns to plans

#### Scenario: Incomplete zero while OpenSpec is shown
- **WHEN** Project plans or a change is shown and the rail footer or the board's top bar holds an incomplete zero count
- **THEN** that count shows no number and the indicator is still shown there, so the zero is never read as nothing waiting

### Requirement: A read under way is not announced as incomplete

While a first read of sub-agent runs, or a history request, is unanswered and no indicator stands for that store, the surface SHALL NOT draw or announce the indicator. Counts that may be low SHALL carry their plus mark meanwhile. An indicator that already stands SHALL stay until the read ends. A failed read SHALL keep its own line. A host session list that is still loading SHALL NOT by itself hold the indicator back.

#### Scenario: First read under way
- **WHEN** a plan opens and the first read of its sub-agent runs has not been answered
- **THEN** no indicator is drawn or announced and no space is kept for it, while every positive count that may be low has its plus mark
- **AND** when the reply leaves every count complete, the indicator never appeared and the map kept its height

#### Scenario: First read answered with a gap
- **WHEN** the first read has ended, failed or not, and a count may still be low
- **THEN** the indicator appears and is announced once

#### Scenario: Load more on a standing indicator
- **WHEN** the user activates Load more in the indicator and earlier history is being requested
- **THEN** the indicator stays in place and Load more keeps keyboard focus

### Requirement: Possibly low counts are never shown as exact

A positive count that an active reason can raise SHALL carry a plus mark directly after the number, in all three languages, dismissed or not. A plus mark MUST NOT appear on zero or on a count that no active reason can raise, and a zero count SHALL have no badge. A count MUST NOT be shown as an exact positive number, nor a zero as a verified empty result, unless its own coverage is complete. When it cannot be shown that a reason leaves a count unaffected, that count SHALL stay marked.

#### Scenario: Partial Needs you count
- **WHEN** five items are known and some plans of the scope are unchecked
- **THEN** the line reads five-plus, and the longest wait reads as a lower bound

#### Scenario: Incomplete zero
- **WHEN** no item is known yet and some plans of the scope are unchecked
- **THEN** no number and no plus mark are shown, the surface does not say that nothing needs the user, and the incomplete-count indicator is available once no first read is under way

#### Scenario: Plan rows on the board
- **WHEN** the Needs you read is incomplete and the board lists plans with two, one and no known items
- **THEN** only the first two rows show a count and the third shows no badge
- **AND** a row whose plan's items were fully read shows its number without a plus mark, while a row whose plan may have more shows the plus

#### Scenario: Partial sub-agent count
- **WHEN** recorded history is only partly reconciled, while the host's current session list is complete and every recorded child is loaded
- **THEN** the finished, failed, interrupted and unknown counts that are positive carry the plus mark
- **AND** the running and waiting counts do not, because every currently active child is either recorded or listed by the host

#### Scenario: Sub-agent counts with incomplete current activity
- **WHEN** the host's session list is cut short or unavailable while recorded history is complete
- **THEN** the running and waiting counts that are positive carry the plus mark and the completed counts do not

#### Scenario: Work Status
- **WHEN** the selected session's Needs you count is zero and the read is incomplete
- **THEN** Work Status shows no Needs you part, not a zero with a plus mark

#### Scenario: Dismissed indicator
- **WHEN** the user has dismissed the indicator
- **THEN** affected counts keep their plus mark

### Requirement: Dismissal is remembered until the reasons change

The indicator SHALL be dismissible. Dismissal SHALL be remembered on the device until the set of reasons changes, then the indicator SHALL show again. A recording gap that needs attention SHALL be a reason of its own for each detection.

#### Scenario: Same reasons after reload
- **WHEN** the indicator was dismissed and the same reasons hold after a reload
- **THEN** it stays dismissed

#### Scenario: New reason
- **WHEN** a reason starts that was not active at dismissal, including a newer recording gap
- **THEN** the indicator shows again

#### Scenario: Recording gap while dismissing
- **WHEN** the indicator is dismissed while a recording gap needing attention is among its reasons
- **THEN** its expanded text names the gap, and dismissal also sends the existing store-wide acknowledgement
- **AND** a refused or failed acknowledgement leaves the indicator shown and says so

### Requirement: States that change what the user can do keep their own line

A failed or stale read, recording being off, and a plan from another OpenCode install MUST NOT be folded into the indicator. A failed read SHALL always be shown, SHALL NOT be dismissible and SHALL offer a retry.

#### Scenario: Failed read
- **WHEN** the latest read failed
- **THEN** a separate line states the time of the last successful update and offers a retry, whatever the indicator's state

#### Scenario: Recording off
- **WHEN** recording is off
- **THEN** a separate line says new progress is not saved and links to Setup

### Requirement: Limits and reasons stay available for support

The numeric limits and the kinds of active reasons SHALL NOT appear in default visible text. They SHALL be listed in Advanced details and in the support summary's appended lines.

#### Scenario: Support request
- **WHEN** a user with possibly incomplete counts copies the support summary
- **THEN** it names each active reason by a fixed word and states this build's limits
