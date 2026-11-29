## ADDED Requirements

### Requirement: Finished tasks show the span reported for their completed attempt

The selected plan's List on the rail and board SHALL show a Done task's reported wall time from its first working report in the completed attempt to its transition into done. It SHALL distinguish unknown time from a measured duration. It SHALL NOT treat task time as active labor or infer completion from plan closure.

#### Scenario: Waiting and repeated reports within an attempt
- **WHEN** a task is reported working at 09:00, blocked at 09:02, working again at 09:05 and done at 09:08, and another report keeps it done at 09:11
- **THEN** its Done row shows eight minutes of reported time, including the wait, not three, eleven or a ticking counter

#### Scenario: A second completion
- **WHEN** a done task returns to pending, is reported working at 10:10 and reaches done in a combined finish report at 10:14
- **THEN** the old duration disappears while the task is open, and the new Done row shows four reported minutes
- **AND** if the new attempt went directly from pending to done, its time is unknown

#### Scenario: Identity and lifecycle boundaries
- **WHEN** a prior working task is skipped, removed, or replaced by a group, and a task with that ID subsequently appears as done without a new working report
- **THEN** it cannot borrow the earlier working time; a skipped row itself shows no completion duration
- **AND** reopening a plan cannot carry unfinished working time across its closure, but a task that stayed done keeps its original completion endpoints when provable

### Requirement: A closed plan shows first-to-last reported wall time

The selected-plan header on the rail and board SHALL show a finished, cancelled or failed plan's wall time from its first to its last accepted report at the displayed revision. While the plan is active it SHALL show no plan figure, neither a duration nor unknown. It SHALL NOT sum task durations, use time since the last report, or predict remaining time.

#### Scenario: Parallel work
- **WHEN** the first report at 11:00 shows two tasks working, and a report at 11:10 marks both done and finishes the plan
- **THEN** the header shows ten reported minutes, not twenty, even when a task filter hides one or both rows
- **AND** a task whose start cannot be proved does not change the plan figure

#### Scenario: Active plan
- **WHEN** the selected plan is still active, whether or not its reports establish a span
- **THEN** the header shows no plan figure and no unknown, so it never reads lower than the live timer of a task in progress, and the figure appears only once the plan is closed
- **AND** its Done rows still show their reported times or unknown

#### Scenario: Reports versus other events
- **WHEN** an automatic assignment binding and later a user cancellation follow the last agent report
- **THEN** the cancelled plan's span ends at that last report: neither event extends it or completes an unfinished task
- **AND** if a later explicit report reopens the plan, the header shows no figure while it is active, and once the plan closes again the span runs from the original first report, not from the cancellation or reopening time

#### Scenario: No measurable span
- **WHEN** a closed plan's endpoints coincide or a Done row's required timestamps are missing, invalid or out of order
- **THEN** the affected figure says unknown, not zero; a proven positive sub-minute span instead reads as less than one minute

### Requirement: Reported durations are bounded optional reading facts

Durations SHALL be read-only facts from one matching selected-plan detail revision. Derivation SHALL be bounded across tasks and pages; no partial scan SHALL be represented as an exact completed duration. The labels and units SHALL be readable in the effective English, Russian and Simplified Chinese UI with host theme tokens, without extending Work Status or changing the meaning of current working and blocked timing.

#### Scenario: Large plan and incomplete history
- **WHEN** a 1,000-item detail spans multiple pages and a task's first working report cannot be established within the history budget
- **THEN** the task reads unknown without a per-row query, repeated completion scan on continuation, or request for older History
- **AND** the plan may still show a known first-to-last span once it is closed; neither figure changes counts or writes to the store

#### Scenario: Legacy or superseded detail
- **WHEN** the service lacks duration support or a ready reply lacks usable duration data
- **THEN** ordinary detail stays readable, with unknown for each affected eligible figure and no unsupported request or clock-based fallback
- **AND** a revision restart or change to plan, store, binding or cleanup generation cannot attach an earlier reply's durations to the new reading

#### Scenario: Narrow localized reading
- **WHEN** a reader opens the Done fold in a narrow rail or board and changes the interface language
- **THEN** each done row and a closed plan's header retain their reported qualification, localized units or explicit unknown, without horizontal page scrolling or refetching to translate
- **AND** skipped rows, group summaries, Work Status and exports gain no completion-time claim
