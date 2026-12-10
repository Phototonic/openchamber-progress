# plan-scope-history Specification

## Purpose

Compare the scope of a plan with the work completed at each retained revision.

## Requirements

### Requirement: Scope and completions
History SHALL expose counted scope and completed tasks at retained revisions with an accessible text equivalent. A revision row MAY show only what changed from the earlier retained row, provided every row keeps both totals as accessible text and the totals are shown in full on the oldest shown row and after a missing revision.

#### Scenario: Scope grows while tasks finish
- **GIVEN** Scope grows while tasks finish
- **WHEN** the plan moves from six of eight to eight of fourteen
- **THEN** both counts are inspectable and a missing revision interrupts the line.

#### Scenario: Rows state changes, totals stay available
- **GIVEN** three retained revisions where the second completes one task and the third changes neither count
- **WHEN** the reader lists them with assistive technology and by sight
- **THEN** the second row shows one more task done, the third shows no count, and each row's accessible text states its counted and completed totals.
