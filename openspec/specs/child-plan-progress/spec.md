# child-plan-progress Specification

## Purpose

Show a linked child plan's progress beside its parent task without changing the parent plan's own counts, state or finish rules.

## Requirements

### Requirement: Link an owned child plan to an existing parent task

The parent coordinator SHALL explicitly link a child plan by exact key and verified plan/session ownership. Only one level of nesting SHALL be admitted. Neither a matching title nor a session assignment alone SHALL establish that a specific child plan was linked.

#### Scenario: Owned plan or verified child's plan
- **WHEN** the coordinator identifies a child plan it owns or one owned by a verified child session of that coordinator in the same source
- **THEN** the existing parent task represents exactly that plan as one row
- **AND** the declaration does not assign a session, dispatch work, or grant writes on either side

#### Scenario: Link would be ambiguous or exceed one level
- **WHEN** the target owner cannot be verified, the plan links to itself, or the link would create a cycle or a grandchild in either insertion order
- **THEN** refuse the entire edit without changing either plan

### Requirement: Separate child progress from parent reports

Map and List SHALL show the child's reported fraction and attention on its existing row. The board and compact Work Status SHALL identify child-derived progress separately from the parent's own fraction and state. Missing coverage SHALL be qualified, not assumed zero, complete or satisfied. There SHALL be no new card or recursively expanded graph.

#### Scenario: Parent and child disagree
- **WHEN** the parent's linked task is reported pending while its child has two of three tasks done
- **THEN** the reading identifies the child's 2/3 separately; the parent retains its own pending task, counts, report age and explicit finish rules
- **AND** a later child report refreshes that display without a parent report or synthetic history

#### Scenario: Child blocked or Needs you
- **WHEN** a linked child has a current visible qualifying Needs-you request
- **THEN** its parent row and compact child display may reflect that request as the child's, without adding a second request or changing the parent's own state word
- **AND** a blocked child that fails the existing top-level reporting predicate shows blocked, not Needs you; a hidden request does not become visible again through its parent

#### Scenario: Incomplete child reading
- **WHEN** the parent is readable but a linked child cannot be read or its target is retired
- **THEN** the local reading remains usable, with unknown or partial child progress rather than a stale fraction, false All done or inferred absence of blockers
