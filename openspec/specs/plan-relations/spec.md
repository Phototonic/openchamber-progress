# plan-relations Specification

## Purpose

Let coordinators link related plans by verified identity and account for work in another plan when showing task readiness, without granting authority over the linked plan.

## Requirements

### Requirement: Report a source-qualified relation deliberately

A verified coordinator SHALL be able to attach or remove a relation on an existing task by exact plan and item identifiers in the same store and source. External prerequisites and child plans SHALL share this reporting format. Each accepted edit SHALL use the local expected revision, be atomic and bind replay to the complete input and caller. A relation MUST NOT confer target write authority or change target progress.

#### Scenario: Two plans have the same title and task IDs
- **WHEN** the coordinator declares a prerequisite in one exact target plan
- **THEN** only that plan's task is referenced; the other plan is not searched, joined or changed
- **AND** an unverified caller, non-owner, foreign source or stale local revision cannot commit the edit

#### Scenario: Retry or remove a declaration
- **WHEN** an accepted declaration is retried identically, changed under the same operation ID, or explicitly removed at a fresh revision
- **THEN** respectively return the recorded receipt, refuse altered reuse, or remove only that edge
- **AND** no retry resurrects a retired endpoint

### Requirement: Missing or reused endpoints remain unknown

Continuously retained task IDs SHALL survive ordinary status updates, renames, moves and uncommitted staging. A missing, deleted, stale, unreadable or no-longer-continuous target MUST NOT satisfy a prerequisite, even after an older writer edits the plan. A removed local task SHALL NOT pass its relations to a later task with the same ID.

#### Scenario: Target removed and re-added as done
- **WHEN** a committed replacement removes the target or converts it to a group, and a later committed replacement reuses the ID for a done task
- **THEN** the incoming prerequisite remains visible as unknown until deliberately relinked
- **AND** deletion of the target plan also leaves an unknown prerequisite, not a task with nothing left to wait for

#### Scenario: The other plan changes alone
- **WHEN** its current task changes from working to done, or is archived/deleted, while the local plan's revision stays fixed
- **THEN** the next current reading uses the new fact or shows unknown; superseded responses cannot restore an obsolete Ready or Unlocks result

### Requirement: Account for remote prerequisites in readiness

Capable readers SHALL use declared local and remote tasks together for Ready, Unlocks next and suggestions based on readiness. Only a positively resolved done task SHALL satisfy a prerequisite. The selected plan's map SHALL show a compact source-qualified stub, never the other plan's whole graph. Readiness is advice, not an execution gate or a reported task status.

#### Scenario: Last unmet prerequisite is in another plan
- **WHEN** a pending task has one done local prerequisite and one working remote prerequisite
- **THEN** it waits; the remote task's Unlocks next identifies that dependent in its plan, and the selected map shows the remote stub
- **AND** once the remote task is reported done, the pending task becomes Ready without a local status change

#### Scenario: Several prerequisites or insufficient evidence
- **WHEN** another distinct prerequisite is also unfinished, a target is unknown, or the projection is incomplete
- **THEN** no single task is claimed to unlock that dependent, and an unknown is not counted as satisfied
- **AND** skipped is not done; an explicitly blocked task does not become Ready even when all its prerequisites are done

### Requirement: Preserve the base format and identify the downgrade limit

The new readings SHALL be negotiated within schema/protocol 2. The existing local-only graph, counts, finish rules and unlinked plans SHALL remain usable without backfill. Read-only access SHALL NOT install relation storage. Documentation SHALL identify the consequence of older clients ignoring an external prerequisite.

#### Scenario: Rollback with retained relations
- **WHEN** a 1.9.0 reader opens a store with linked plans
- **THEN** the ordinary plans remain readable without data conversion, but the old reader may incorrectly show Ready to start or Unlocks next until upgraded
- **AND** an older reporter cannot falsely accept unsupported relation input as a successful report
