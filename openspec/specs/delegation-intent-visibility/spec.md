# delegation-intent-visibility Specification

## Purpose
Show eligible waiting delegations and identifiable refusal reasons without treating intent, dispatch or native activity as assignment authority or task progress.

## Requirements

### Requirement: Stored waiting intent only

Affected tasks SHALL show a subdued next-sub-agent note only from current valid durable pending/reserved delegation. This projection SHALL be read-only, source-qualified and independent of task status, assignment authority and native activity. Missing or unverifiable intent SHALL produce no pending claim.

#### Scenario: Declare before dispatch
- **WHEN** the coordinator records an eligible durable declaration
- **THEN** affected tasks display the waiting note on the ordinary refresh even though plan revision has not advanced
- **AND** no task status, count or assignment changes because of the note

#### Scenario: Intent is consumed or invalidated
- **WHEN** binding, cancellation, a relevant change, structural change, close, cleanup or capture invalidation ends eligibility
- **THEN** the pending note clears and cannot survive through a stale cached detail
- **AND** a conflict is labelled as refusal rather than still waiting

### Requirement: Understandable coordinator refusal

The next eligible coordinator context SHALL expose a genuine delegation refusal with affected scope, reason and recovery guidance from retained disposition evidence. Guidance MUST NOT silently grant authority, dispatch again, re-declare or link on the coordinator's behalf.

#### Scenario: Binding refused after declaration
- **WHEN** a dispatch cannot bind because relevant plan state changed or identity evidence is insufficient
- **THEN** the coordinator sees that the declaration was not applied and how to inspect/re-declare or explicitly link
- **AND** the unbound child receives no assignment-derived report authority

#### Scenario: Restricted context or bounded evidence gap
- **WHEN** the tool is restricted or disposition evidence cannot be established within its bounds
- **THEN** no permission is expanded and no successful binding is asserted
- **AND** no absence of conflicts is asserted: a refusal from incomplete evidence says so, and nothing is reported as cleared

### Requirement: Refusal guidance concerns the session's own delegations

Coordinator guidance SHALL be selected from the delegation receipts of plans the session coordinates, before the receipt window applies. Activity of other sessions and ordinary reports MUST NOT take part of that window. In a source with more plans than one read searches, the evidence is incomplete, and a plan with a recent declaration of the session MUST still be found. A refusal of a plan that has finished SHALL be left out unless closing the plan was its reason. Evidence that was not read or could not be verified MUST be treated as incomplete: it clears nothing, and it is mentioned only together with a refusal.

#### Scenario: A busy source and a session without delegations
- **WHEN** a source holds more receipts of other sessions than one read admits, and the session has declared no delegation
- **THEN** its evidence is complete and empty, and no note is added

#### Scenario: An older refusal in a busy source
- **WHEN** the session's latest declaration was refused and many later receipts belong to other sessions or are ordinary reports
- **THEN** the refusal is delivered

#### Scenario: An old plan still in use in a very large source
- **WHEN** a source holds more newer plans of other sessions than one read searches, and a declaration for an older plan of the session was just refused
- **THEN** the refusal is delivered, with the line about incomplete evidence

#### Scenario: The plan has finished
- **WHEN** a declaration was refused and the session later finished the plan
- **THEN** the refusal is no longer reported, and one already delivered is reported as cleared

#### Scenario: Incomplete evidence without a refusal
- **WHEN** a read reaches a limit or meets unreadable evidence and finds no refusal
- **THEN** nothing is added, and a refusal delivered earlier is not reported as cleared

### Requirement: Refusal guidance rests on validated receipt evidence

Before coordinator guidance infers from a delegation receipt that cleanup retired a waiting delegation, a pending or reserved receipt SHALL be checked as the per-plan reader checks it: pending names no dispatch, reserved names one, and both name at least one task. A receipt that fails MUST NOT produce a refusal; it SHALL make the guidance incomplete, as other unreadable evidence does. Other receipts SHALL be read as before. The check MUST NOT change a receipt, the store or any reply.

#### Scenario: Reserved without a dispatch
- **WHEN** a restored plan's latest delegation receipt says reserved and names no dispatch, and its intent is gone
- **THEN** coordinator guidance reports no `closed` refusal for it and is marked incomplete

#### Scenario: Pending with a dispatch
- **WHEN** a restored plan's latest delegation receipt says pending and names a dispatch
- **THEN** coordinator guidance reports no refusal for it and is marked incomplete

#### Scenario: Pending or reserved with no tasks
- **WHEN** a restored plan's latest delegation receipt says pending or reserved and declares no task, and its intent is gone
- **THEN** coordinator guidance reports no refusal for it and is marked incomplete

#### Scenario: Cancellation receipts are read as before
- **WHEN** a plan's latest delegation receipt is a cancellation, either the empty declaration that cancelled or the earlier declaration it retired, which keeps its tasks
- **THEN** coordinator guidance reads it as before this change: it reports no refusal for it and is not marked incomplete because of it

#### Scenario: Well-formed receipt after restore
- **WHEN** a restored plan's latest delegation receipt is pending without a dispatch, or reserved with one, names at least one task, its intent was retired by cleanup, and its declared tasks have not been verifiably recovered since
- **THEN** coordinator guidance reports the `closed` refusal as before

#### Scenario: Well-formed receipt whose tasks were recovered
- **WHEN** that same well-formed receipt is still the latest, and the plan's current assignment shows its declared tasks were explicitly linked since
- **THEN** coordinator guidance reports no refusal for it, as before this change

#### Scenario: Both readers agree
- **WHEN** the per-plan reader rejects a pending or reserved receipt because its dispatch disagrees with its state
- **THEN** coordinator guidance does not present that same receipt as complete evidence

### Requirement: Show each current labelled delegation on its own tasks

A capable reading and coordinator guidance SHALL distinguish the live assignments and retained refusals of one coordinator, including several in one plan. Projection SHALL remain bounded, read-only and explicit about incomplete evidence. Existing single-intent presentation SHALL remain usable without accepting a plural result as one sole assignment.

#### Scenario: One sibling binds or is cancelled
- **WHEN** two disjoint labelled declarations are waiting in one plan and only one binds or is cancelled
- **THEN** the notes on its tasks clear or change on refresh, while the other declaration's tasks retain their waiting note
- **AND** a newer receipt for a different label does not hide a current refusal or reproduce a retired waiting note

#### Scenario: Legacy reader or evidence gap
- **WHEN** plural projection is unavailable or cannot establish an eligible reservation
- **THEN** no false binding, complete empty set or invented next assignment is shown; fallback guidance is explicit link after verified dispatch or the supported unlabelled workflow
