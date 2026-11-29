## ADDED Requirements

### Requirement: One reported state for the displayed plan

Work Status, the rail and the board’s current-plan detail header SHALL lead the displayed plan with one short state label immediately followed by its whole-plan count in visual and accessible reading order. The word SHALL describe the recorded plan, not live activity, approval or independently verified completion.

#### Scenario: Choose the first supported state
- **WHEN** a reader views a reported plan in English, Russian or Simplified Chinese
- **THEN** the first applicable rule supplies the label in the reader’s language:

| Reported fact for this plan | Label |
| --- | --- |
| Lifecycle is `finished`, `failed` or `cancelled` | **Done**, **Failed** or **Cancelled**, respectively |
| Active; at least one open Needs you item for this plan is visible on this device and eligible to count | **Waiting for you** |
| Active; complete matching detail shows at least one remaining actionable task and every remaining actionable task is explicitly blocked | **Blocked** |
| Active; the existing quiet rule finds at least seven whole elapsed 24-hour days since its valid stored report time, by the viewer clock | **Idle** |
| Otherwise the recorded lifecycle is active | **In progress** |

#### Scenario: Requests take precedence and stay with their plan
- **WHEN** an active quiet plan in the verified source has one countable decision or review request from its top-level main session that is still open at the displayed revision, even if that is its only remaining task or the inbox traversal is incomplete
- **THEN** its word is Waiting for you; no exact inbox total is needed
- **AND** selecting a different, recently reported active plan with only pending tasks shows In progress, even when the session or board inbox count stays positive or a live sub-agent is waiting

#### Scenario: A blocked plan is not the same as a blocked task
- **WHEN** the only unfinished tasks are explicitly blocked on external work, with no qualifying request for the reader
- **THEN** the label is Blocked, even on a quiet plan; a hidden decision item also remains a blocked task without triggering Waiting for you
- **AND** if one task is reported working and one remains blocked in a fresh report with no qualifying request, the plan says In progress; neither status alters the counts

#### Scenario: Quiet follows report age
- **WHEN** an active plan without a higher-priority label crosses seven elapsed days during the ordinary visible refresh
- **THEN** In progress becomes Idle without a further report; a new recent report removes Idle on refresh
- **AND** one hour without a report, invalid or future time, or an idle host session cannot by itself produce Idle; the age qualification and Hide quiet behaviour do not change

#### Scenario: Finishing is explicit
- **WHEN** the last actionable task is reported done on a recently updated, still-active plan and later a finished outcome is recorded
- **THEN** the count can stay the same while In progress becomes Done
- **AND** a failed or cancelled outcome says Failed or Cancelled regardless of remaining tasks or earlier attention; a failed viewer read is not a failed plan

#### Scenario: Missing evidence or a new reading
- **WHEN** inbox or task detail is unavailable, belongs to a previous revision or cleanup generation, or is held from a different selected plan with the same local ID
- **THEN** it cannot establish Waiting for you or Blocked; only independently supported rules apply, and applicable unavailable, stale or recording-off notices remain
- **AND** a display-only row retained during inbox recheck cannot establish Waiting for you; missing or partial evidence is not a claim of no blockers, no requests or success
- **AND** a loading, failed or empty view without a plan never displays a stand-in state or count

#### Scenario: Keep the surrounding views quiet
- **WHEN** the reader views the same non-archived plan with the same reported facts on the rail, board detail and Work Status
- **THEN** each leads with the same word and whole-plan count, readable as text without colour; the count is not repeated as a second fraction in the plan header
- **AND** library rows, picker options, archived readings, search results, session activity and inbox counts keep their existing meanings and scopes

## MODIFIED Requirements

### Requirement: Map-first plan reading order

The rail and board SHALL show one selected-plan header, whole-plan done/total, a bar and text legend, then one segmented control (Map, List, Document, History) and its selected view. For non-archived plans the header SHALL lead with state and count together. The rail SHALL retain session-scoped Needs you after Map/List; the board SHALL use its library-level inbox instead. Sub-agents and applicable incomplete-count indicators SHALL remain available.

#### Scenario: Plan with prerequisites
- **WHEN** complete supported detail includes a task-to-task prerequisite in a new reading at least 320 CSS pixels wide
- **THEN** Map opens under progress without an extra action

#### Scenario: Plan without prerequisites
- **WHEN** complete detail has no task-to-task prerequisite or the graph is unsupported
- **THEN** List opens and the view controls remain available

#### Scenario: Very narrow frame
- **WHEN** a new reading opens below 320 CSS pixels
- **THEN** it starts on List; all four views remain reachable without whole-page horizontal scrolling

#### Scenario: Wide board
- **WHEN** a plan with available summaries is selected
- **THEN** the header shows its title, one compact metadata line, Copy update as the single primary header action, Handoff note as a secondary action, and plan More
- **AND** both summary actions open the existing respective previews; only explicit Copy copies their displayed text
- **AND** at 820 CSS pixels or wider the board's list is a left column with per-plan attention counts and this header belongs to the detail column

#### Scenario: Plan actions on the rail
- **WHEN** the rail shows a selectable plan with available summaries
- **THEN** its plan switcher shares the first line with Settings and plan More; the next line starts with the quiet-plan switch and ends with Copy update and Handoff note as small buttons, which wrap below the switch when the rail is too narrow, and the four segments form one full-width group
- **AND** the quiet-plan switch is accessible with plan choice, including with a single choice, without adding an entry to either menu

#### Scenario: Explicit choice
- **WHEN** the reader explicitly selects a view while task detail is loading
- **THEN** the choice holds for the reading and is not persisted; completion does not switch back to the default or turn failure into empty success

#### Scenario: Open and close the document
- **WHEN** the reader selects Document
- **THEN** Document is the selected segment, the reader can choose another segment directly, and the document header receives focus on explicit entry
- **AND** Back or an unhandled Escape returns to the preceding plan view and restores focus to Document; a background repaint does not repeat the focus move

#### Scenario: Selected-plan History
- **WHEN** the reader selects History on either surface
- **THEN** History shows the bounded revisions of that selected source-qualified plan, newest first with existing truncation and failure qualifications, not events from all plans
- **AND** on the board its eligible pinned digest stays above Revisions, with explicit Refresh, Mark reviewed and View current task; opening History alone never acknowledges review
- **AND** on the rail History shows recorded revisions only, without reading a digest or review point or offering review actions; List Activity stays separate

### Requirement: Compact Work Status

Work Status SHALL lead with the featured plan’s state and count, keeping the bar and accessible progress summary. The normal card SHALL fit in at most five rows including the title/picker, optional activity, qualification and Open progress, within the host height cap; read failures keep their recovery lines. It MUST NOT add a row for the word, state chips, focus or current-task lines, sub-agent rows or a more-plans line.

#### Scenario: Active plan
- **WHEN** the featured plan is active with two running sub-agents and one Needs you item in the selected session's plans
- **THEN** the activity line states two running and one needing the user, each part only when nonzero

#### Scenario: Sub-agent waiting for the user
- **WHEN** the host shows a sub-agent session waiting on a question or permission
- **THEN** the activity line states it as a sub-agent waiting for the user, apart from the Needs you count

#### Scenario: Stale only when stale
- **WHEN** an active plan's last report is more than one hour old
- **THEN** the qualification line states the age of the last update
- **AND** a fresher plan shows no time, and a failed read shows its own undismissable line with a retry

#### Scenario: Recording off or plan closed
- **WHEN** recording is off, or the featured plan is finished, cancelled or failed
- **THEN** the recording-off qualification remains when applicable; the closed plan’s outcome is the leading word, not repeated on the activity line

#### Scenario: Possibly incomplete counts
- **WHEN** a sub-agent or Needs you count may be low
- **THEN** a positive number carries a plus mark and no indicator line is added; an incomplete zero shows no number

#### Scenario: Narrow and translated
- **WHEN** the card is 190 CSS pixels wide in English, Russian or Simplified Chinese
- **THEN** the state and count remain readable without horizontal overflow, numeric fractions stay unbroken, zero-total prose can wrap and content height does not exceed the host's 480 pixel section maximum

#### Scenario: Open from the count
- **WHEN** the user selects the Needs you count or Open progress
- **THEN** the rail opens with no task payload and no host-session change, and the rail's Needs you shows in its saved state
