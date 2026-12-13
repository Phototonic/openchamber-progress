## ADDED Requirements

### Requirement: Candidate selection respects the current binding and a stable read

The service SHALL gather candidates from the verified source within the existing read limits without silently skipping plans as archive membership changes. Priority SHALL include the validated request spelling as well as the resolved spelling of the root. Only the current document binding may establish the link; the service MUST NOT open or resolve a recorded path or treat a session directory as proof.

#### Scenario: Session recorded under an alias
- **WHEN** a session directory uses the validated unresolved spelling and its current captured document names this change under the resolved root
- **THEN** it participates in the first pass even when the wider pass would not reach it, and duplicate hits yield one link
- **AND** an unrelated document in the same session does not establish a link

#### Scenario: Archive or restore during paging
- **WHEN** archiving or restoring a plan would shift a page boundary during the lookup
- **THEN** the lookup uses consistent membership or identifies incomplete evidence rather than silently losing an otherwise eligible plan
- **AND** a later detail from another revision or cleanup generation cannot be mixed into that result

#### Scenario: Failed rebind
- **WHEN** a plan captured from one change is bound to a different document and that capture fails
- **THEN** the earlier saved text remains available under the existing capture rules but cannot attach the plan to the former change or prove the new link
- **AND** a subsequent successful capture can establish the new link

### Requirement: Numeric task content survives normalization

Matching SHALL ignore a leading outline marker but preserve a bare numeric word. Text must still match uniquely in both complete sets.

#### Scenario: Counts are meaningful
- **WHEN** the reported title is "3 retries" and a source task says "5 retries" or "retries"
- **THEN** they are not matched and the report remains visibly unmatched

#### Scenario: Outline is not content
- **WHEN** "1.2 Trim notes" and "Trim notes" are unique on their respective sides
- **THEN** they can match regardless of the upstream task position
