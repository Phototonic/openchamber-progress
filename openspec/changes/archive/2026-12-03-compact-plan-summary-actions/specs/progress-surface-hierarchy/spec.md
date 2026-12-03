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
- **THEN** the header shows its title, one compact metadata line, Copy update and Handoff note as compact secondary actions, and plan More
- **AND** both summary actions open the existing respective previews; only explicit Copy copies their displayed text
- **AND** at 820 CSS pixels or wider the board's list is a left column with per-plan attention counts and this header belongs to the detail column

#### Scenario: Plan actions on the rail
- **WHEN** the rail shows a selectable plan with available summaries
- **THEN** its plan switcher shares the first line with Settings and plan More; the next line starts with the quiet-plan switch and ends with Copy update and Handoff note as labelled secondary actions. The buttons wrap below the switch when the row is too narrow and provide at least 44 × 44 CSS px touch targets on coarse pointers. The four view segments form one full-width group.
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
