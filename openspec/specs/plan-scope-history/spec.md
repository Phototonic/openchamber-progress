# plan-scope-history Specification

## Purpose

Compare the scope of a plan with the work completed at each retained revision.

## Requirements

### Requirement: Scope and completions
History SHALL expose counted scope and completed tasks at retained revisions with an accessible text equivalent.

#### Scenario: Scope grows while tasks finish
- **GIVEN** Scope grows while tasks finish
- **WHEN** the plan moves from six of eight to eight of fourteen
- **THEN** both counts are inspectable and a missing revision interrupts the line.
