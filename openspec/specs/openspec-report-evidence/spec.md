# openspec-report-evidence Specification

## Purpose

Attach the plans agents reported for an OpenSpec change to its tasks, kept apart from what the files say.

## Requirements

### Requirement: Reports stay separate evidence

A change's artifacts, checkbox states, counts and stage SHALL come only from its OpenSpec files. Reported assignment, blockers and timing from verified Agent Progress reports SHALL be shown beside them as separate evidence, labelled as updates from agents, and MUST NOT change a checkbox, a count, a stage or a file. Evidence SHALL be shown only from the verified source.

#### Scenario: Reported done but not ticked
- **WHEN** a linked plan reports a task as done and the task file still has it unchecked
- **THEN** the task stays unchecked and uncounted, and a separate line labelled as coming from agents says done, with who sent it and when

#### Scenario: Blocker, assignment and timing
- **WHEN** a linked plan reports a matched task as blocked with a reason and assigned to a sub-agent, and the verified source records since when
- **THEN** the task shows that blocker, assignment and time on its line from agents, marking a time that is only a lower bound, without any change to its checkbox mark

#### Scenario: Unverified source
- **WHEN** the reporting source is not verified
- **THEN** no evidence is shown, and one line says that updates from agents are unavailable and why

### Requirement: A plan is linked to a change only by its recorded document

A reported plan SHALL be linked to a change only when the document path recorded for it in the verified source, compared as text with the root the service resolved, names a file inside that change's folder. The service MUST NOT open or resolve a recorded path. A link MUST NOT be made from a name, a title, a session, a directory alone or task order. When the recorded path could name more than one change, the plan SHALL be listed as not attached, with the reason.

#### Scenario: The same name in two worktrees
- **WHEN** two worktrees each hold a change `add-export` and one reported plan records the task file of the first
- **THEN** the plan is linked to the first worktree's change only, and the second shows no evidence from it

#### Scenario: Archived with the plan still open
- **WHEN** a change with unchecked tasks is archived, no active change has its name, and exactly one archive entry has that name once its leading date is removed
- **THEN** the plan stays linked to that archived change, marked as moved with the archive

#### Scenario: Reopening
- **WHEN** a linked plan is finished and later reopened, or an archived change is moved back to the active changes, or the frame is reloaded
- **THEN** the plan's history is shown on the same change as before, and on no other

#### Scenario: The recorded path is only compared
- **WHEN** a plan's recorded document path leads through a link, or names a file that no longer exists
- **THEN** it is compared as text only, and nothing is opened or resolved for it

#### Scenario: The reporting worktree was removed
- **WHEN** a plan was reported from a worktree that no longer exists, for a change that now lives in another worktree
- **THEN** the plan is linked to no change, and History does not claim that agents sent nothing

#### Scenario: A new change takes the archived one's name
- **WHEN** an archive entry has the name of an active change once its leading date is removed, and a plan records the active path
- **THEN** the plan is listed under both as a plan that may belong there, with the reason that an archived change has the same name

### Requirement: Reported tasks attach to source tasks only by matching text

Evidence SHALL be shown on a source task only when the reported task's title and the source task's text are equal after normalisation and each is the only one with that text in its plan and in the change. Position, the upstream task number and reporter-chosen identifiers MUST NOT attach evidence. Reported tasks without such a match SHALL be listed apart as not matched.

#### Scenario: A task is inserted before a checked task
- **WHEN** a task is inserted above tasks that carry reported evidence and the change is read again
- **THEN** each task still shows the evidence it showed before, although its upstream number changed
- **AND** the inserted task shows none

#### Scenario: Identifier equals a position
- **WHEN** a reported task's identifier equals the upstream number of a different source task
- **THEN** no evidence is attached on that ground

#### Scenario: Text was edited or repeated
- **WHEN** a source task's text no longer equals the reported title, or two source tasks share the same text
- **THEN** the evidence is not attached to any source task and the reported task is listed among the agent updates that match no task

### Requirement: History lists what was reported for the change

For a change, History SHALL list its linked plans with their state, last report time and an action that opens the plan, then the reported tasks that are not matched to a source task, then plans listed as not attached. It SHALL say that the files' own history is not shown here. It MUST NOT present the absence of linked plans as proof that nothing was reported.

#### Scenario: One linked plan
- **WHEN** one reported plan is linked to the open change
- **THEN** History lists it with its state and last report time
- **AND** on the board, opening it shows that plan in the plan reading with its own History, also when the plan is archived or lies outside the plans the board has loaded
- **AND** on the rail, opening it shows that plan when it is one of the session's current plans

#### Scenario: A linked plan that cannot be opened
- **WHEN** the reader opens a linked plan that is no longer recorded or cannot be read
- **THEN** the reader stays in the change and is told once that the plan could not be opened

#### Scenario: A linked plan the rail does not list
- **WHEN** the reader opens, on the rail, a linked plan that is archived or belongs to another session
- **THEN** the rail keeps the reader in the change and says that the plan is not among the session's current plans and is to be opened on the board

#### Scenario: Nothing linked
- **WHEN** no reported plan records a document of this change
- **THEN** History says that no plan from agents names this change's documents, and does not say that agents did no work

#### Scenario: Not matched
- **WHEN** a linked plan holds reported tasks whose titles match no source task
- **THEN** History lists them under a heading that says they are agent updates that match no task

#### Scenario: Headings
- **WHEN** History shows a change in English
- **THEN** its three lists are headed "Plans for this change", "Agent updates that match no task" and "Plans that may belong here"
- **AND** the History view's existing heading keeps its wording

### Requirement: The evidence lookup is bounded and read-only

The lookup SHALL use existing Store reads within fixed bounds and MUST NOT write, re-read a document, create a record or change a report. When a bound or a failed read stops it, evidence SHALL be marked as possibly incomplete. The lookup SHALL run only as part of opening or refreshing a change.

#### Scenario: Bound reached
- **WHEN** the source holds more plans than the lookup may inspect
- **THEN** the evidence found is shown and marked as possibly incomplete

#### Scenario: Store unavailable
- **WHEN** the Store cannot be read
- **THEN** the change's own facts are still shown, and one line says that updates from agents could not be read, with a retry

#### Scenario: Nothing recorded
- **WHEN** a change is opened and refreshed several times
- **THEN** the Store holds no new plan, revision, receipt, capture or contribution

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
