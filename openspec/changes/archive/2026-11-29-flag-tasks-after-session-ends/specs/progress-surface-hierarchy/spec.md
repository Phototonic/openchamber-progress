## ADDED Requirements

### Requirement: Qualify reported working tasks after a verified turn end

The rail and board SHALL show at most one quiet freshness note for the selected visible active plan when an approved host turn-finished or turn-failed observation matches that plan's verified main session or a currently linked, verified sub-agent and at least one applicable task is still marked working. The note SHALL distinguish an observed turn outcome from reported task state. It MUST NOT change task status, counts, assignment, report time, plan lifecycle, history or receipts.

#### Scenario: No window open when the main session finishes
- **WHEN** the running host delivers a turn finish with no window open, and the verified coordinator has three unassigned tasks it reported working plus a working group and a working task assigned to a child
- **THEN** opening the plan later, including after the service's ordinary idle restart, shows one line such as “Turn ended; 3 tasks still marked working”
- **AND** the working group and child's task do not inflate the number, and the recorded plan is unchanged

#### Scenario: A verified sub-agent fails its turn
- **WHEN** a linked sub-agent's turn fails while one of its assigned tasks is marked working and its other assigned task is done
- **THEN** the note identifies a sub-agent turn failure and one task still marked working, without including another session's tasks or showing error text
- **AND** another qualifying end on the same plan can replace, but never stack with, this note

#### Scenario: Superficial matches
- **WHEN** only a title, directory, same-spelled ID in another source, parent relationship, historical contribution or attached issue matches, or the current binding, actor or assignment cannot be verified
- **THEN** the event produces no note for that plan; a partial task page or a working count alone is not sufficient evidence

#### Scenario: Nothing to qualify
- **WHEN** all applicable tasks have moved out of working, the plan is closed or archived, or the host supplies no terminal event
- **THEN** no new note is produced; silence and an aborted turn are not evidence of either success or failure

### Requirement: Clear the observation without a synthetic update

The service and guests SHALL invalidate a turn observation on a newer committed report for the plan, a later observed start for the same session, or loss of the task, link, lifecycle, recording or identity facts that justified it. The selected plan SHALL update on its ordinary refresh even when its report revision did not change. Existing report-age, read-failure and quiet-filter semantics SHALL remain independent.

#### Scenario: Report arrives or the task moves on
- **WHEN** a newer report reconfirms working, changes the task to blocked or done, removes it or reassigns it, even between the turn's occurrence and its delivery
- **THEN** the old end does not qualify the newer revision; later re-entry into working needs a fresh qualifying end
- **AND** merely reading the plan or replaying an identical receipt does not clear a current note

#### Scenario: Starts and retries
- **WHEN** the same session begins another observed turn without reporting, then a delayed duplicate of the earlier end arrives with another delivery ID
- **THEN** the note clears without a revision change and the retry cannot revive it; a different session starting alone does not clear it

#### Scenario: Freshness and selection
- **WHEN** the observation is present on a fresh or hour-old report, or the reader switches plans, changes source, opens a search result or encounters a failed refresh
- **THEN** only a matching current reading shows the localized line, regardless of task filters; it does not reset report age, override Hide quiet, or mask recording-off or failed-read feedback
- **AND** there is no new card, badge, action or Work Status row

### Requirement: Approval and bounded background delivery

The existing service SHALL receive only the three subscribed turn event types without transcript content and SHALL use turn starts solely for invalidation and ordering. Broadening the service grant SHALL require host re-approval. Event admission, work per delivery, deduplication and retained observations SHALL all have finite bounds independent of session history size; the extension MUST NOT journal the host stream.

#### Scenario: Update from an already approved installation
- **WHEN** a person installs the update on the minimum supported host with the previous service scope approved
- **THEN** the host requires approval for the widened all-project event scope before delivery, with no transcript permission; a supporting, approved service can receive events without a guest window

#### Scenario: Delivery gaps and bounded state
- **WHEN** the host drops a delivery, a verified match cannot be established within the budget, or a retained observation is evicted
- **THEN** missing evidence is not reconstructed from session activity, a partial count or report age, and there is no unbounded catch-up or event log
- **AND** duplicate deliveries do not multiply the count, create progress revisions or retain external resource links or conversation text
