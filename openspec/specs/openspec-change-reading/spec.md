# openspec-change-reading Specification

## Purpose

Read the OpenSpec changes of a worktree through the service, by the installed command when it is a tested release and otherwise from files, within fixed bounds and without writing.

## Requirements

### Requirement: Read-only reading of a worktree's changes

The service SHALL read the OpenSpec changes of one worktree through authenticated read routes and MUST NOT create, edit, move, archive or delete anything in a worktree, a store or OpenSpec's own registry. Ready health SHALL advertise `openspecChanges:1`; the protocol and schema versions SHALL stay 2. A consumer MUST NOT treat a missing flag as a worktree without changes.

#### Scenario: Nothing is written
- **WHEN** the list of changes and every change of a fixture worktree are read through either route
- **THEN** every file and folder under the worktree keeps its bytes, name and modification time, and no new file or folder exists there

#### Scenario: Service without the flag
- **WHEN** the interface talks to a service whose ready health does not advertise the flag
- **THEN** Project plans shows no OpenSpec change and no OpenSpec request is sent
- **AND** nothing on any surface says that a worktree has no changes

#### Scenario: No OpenSpec folder
- **WHEN** the named worktree has no `openspec` folder
- **THEN** the reply says so as its own state, distinct from an empty list of changes and from a failed read

### Requirement: Every request names and revalidates its worktree

Each request SHALL name one absolute local directory. On every request the service SHALL resolve it, require a real `openspec` directory directly inside it, not a link, and open only regular files inside that folder without following any link. A reply SHALL carry an opaque root token that reveals no path; a later request whose token no longer matches SHALL be refused as a conflict.

#### Scenario: Malformed directory
- **WHEN** the directory is relative, is a network share or a device path, contains a NUL character or exceeds the path limit
- **THEN** the request is refused as invalid with a fixed code, without touching the file system and without echoing the input

#### Scenario: The OpenSpec folder is a link
- **WHEN** the `openspec` entry of the named directory is a symbolic link or a junction
- **THEN** nothing behind it is read, and the reply states that the directory has no usable OpenSpec folder

#### Scenario: A link inside a change
- **WHEN** a change folder contains a symbolic link to a file or a folder, wherever its target lies
- **THEN** the link is not followed and none of its target's content is returned
- **AND** the part of the reading that depended on it is marked as not read

#### Scenario: A file changes kind while it is opened
- **WHEN** a path that was a regular file is replaced by a link, a device or a pipe between lookup and opening
- **THEN** the service does not block, reads nothing from it and marks that file as not read

#### Scenario: A link along the path on Windows
- **WHEN** on Windows a folder or the file along a path below the `openspec` folder is a link, a junction or another reparse point
- **THEN** it is refused before anything is opened, and that part of the reading is marked as not read
- **AND** the guides distinguish this requirement from the limits of production detection: symbolic links and junctions are checked, but other reparse points are not independently identified

#### Scenario: Files are named only below the OpenSpec folder
- **WHEN** any part of the service asks for a file of a root
- **THEN** it names the file by its path below that root's `openspec` folder, and a path that is absolute or contains `..` is refused without touching the file system

#### Scenario: The root was replaced
- **WHEN** the directory is replaced by another folder after the list was read and before a change is opened
- **THEN** the request for the change is refused as a conflict and the interface reads the list again instead of showing the change

#### Scenario: No path leaves the service
- **WHEN** any reply of the four reads is inspected
- **THEN** it holds no absolute path: the root token is opaque, files are named by their path inside the change or the OpenSpec folder, and documents by ids the service resolves itself

### Requirement: A change is identified by its origin, root, name and archive state

A change SHALL be identified by its origin (the worktree or a registered store), its root, its name, and its archive entry name when archived. On the wire the root SHALL be the directory the request itself named, or the store id, bound by the root token; its canonical path MUST NOT leave the service. A name alone MUST NOT identify a change. Selections, held readings and evidence links SHALL use the full identity.

#### Scenario: The same name in two worktrees
- **WHEN** two worktrees of one project each hold a change named `add-export` with different tasks
- **THEN** each worktree's reading shows only its own change, and neither one's artifacts, tasks, counts or evidence appear in the other

#### Scenario: The same name in the worktree and in a store
- **WHEN** the worktree holds `add-export` and a registered store holds a change with the same name
- **THEN** the two are separate changes with separate identities, and the store's change carries the store id

#### Scenario: The same name active and archived
- **WHEN** an archive entry has the name of an active change once its leading date is removed
- **THEN** the archived change and the active change are separate, and opening one never shows the other's files

#### Scenario: Two changes at once
- **WHEN** a worktree holds two active changes and both are read in turn
- **THEN** each reading keeps its own artifacts, tasks, counts and stage

### Requirement: Registered stores are read only through the command route

When the command route is in use, the reading SHALL list the stores the command reports as registered and SHALL read a chosen store by its id. A store's changes SHALL carry the store id and stay apart from the worktree's own changes. Without the command route, stores SHALL be reported as unavailable with the reason, never as none.

#### Scenario: A store is chosen
- **WHEN** the command reports a registered store `shared-specs` and the reader chooses it
- **THEN** the list shows that store's changes, each identified with the store id
- **AND** files are opened only inside the real `openspec` folder of the store root the command reported, under the same rules as a worktree's

#### Scenario: File route
- **WHEN** the file route is in use
- **THEN** the reading says that listing registered stores needs the `openspec` command, and offers no store

#### Scenario: The store is no longer registered
- **WHEN** a chosen store is missing from the command's list on the next read
- **THEN** the reading ends with that reason and is not shown as an empty store

### Requirement: Two routes produce one reading and the route is stated

The service SHALL use the command route when the command is usable, and otherwise the file route, which applies only the default schema's rules. Both SHALL produce the same reading shape. Every reading SHALL name its route and, on the file route, why the command was not used. A failed version check SHALL allow an explicitly incomplete worktree file reading within the remaining request budget. A failed command MUST NOT be replaced by a file reading presented as complete.

#### Scenario: Command not found
- **WHEN** no usable `openspec` command is found
- **THEN** the reading comes from the file route, with the reason that the command was not found, and is marked as limited to the default schema

#### Scenario: Command present but not started
- **WHEN** the first `openspec` on the search path is in a form the service does not start, or the command cannot be used for this root
- **THEN** the reading comes from the file route with that fixed reason, and no later match is tried

#### Scenario: Both routes agree on a default-schema change
- **WHEN** a default-schema fixture change is read through each route
- **THEN** the two readings agree on artifacts, statuses, tasks, both counts and the stage
- **AND** both agree with the pinned upstream `status` and apply replies for that fixture

#### Scenario: The command fails during a read
- **WHEN** the command exits with an error, exceeds its deadline or returns an unusable reply
- **THEN** the reading is marked incomplete with that reason, and anything shown from the files is marked as limited to the default schema

#### Scenario: Version report failed before route selection
- **WHEN** the worktree remains valid and the command's version check fails or its brief cached failure applies
- **THEN** the list and open change can show the bounded file reading, with no claimed command version, the failure reason and incomplete coverage, including on continuation
- **AND** stores are unavailable rather than empty, an unresolved schema stays unknown and no worktree is substituted for a requested store

#### Scenario: Fallback does not bypass a refusal
- **WHEN** a root token conflicts or a request has already ended
- **THEN** the service preserves the conflict or deadline outcome instead of starting a fallback read

#### Scenario: Archived change
- **WHEN** an archived change is opened while the command route is in use
- **THEN** its artifacts and tasks are read from its files, because the command reports only counts for archived changes, and the reading says so

### Requirement: Coverage stays unknown unless everything needed was read

A reading SHALL be complete only when its schema was resolved and every file it depends on was read within bounds. An unreadable, oversized, non-text or out-of-root file, a schema the file route cannot resolve, a reached bound or an unusable command reply SHALL leave the affected part unknown: its counts become lower bounds, no completion or stage is claimed from it, and the reason is stated.

#### Scenario: One of two task files cannot be read
- **WHEN** a schema tracks two task files and one of them is unreadable
- **THEN** the tasks of the readable file are listed, the task count is marked as a lower bound and the change is not shown as complete
- **AND** the unread file is named by its path inside the change, with the reason

#### Scenario: Custom schema on the file route
- **WHEN** the worktree's configuration or the change's metadata names a schema other than the default and the file route is in use
- **THEN** the artifacts and the stage are reported as unknown, with the reason
- **AND** documents that exist under the default names are still listed as documents

#### Scenario: More changes than the bound
- **WHEN** a worktree holds more changes than one reply may list
- **THEN** the reply says that more exist and offers a continuation, and no total is claimed from the partial list

### Requirement: Artifacts follow the schema, including skipped ones

A change reading SHALL list the schema's artifacts in schema order, each with its prerequisite artifacts and one status: done, ready, blocked with the prerequisites still missing, or skipped. A skipped artifact SHALL count as neither done nor missing and SHALL satisfy what depends on it. The reading SHALL also name the artifacts the apply step requires and those still missing.

#### Scenario: Proposal only
- **WHEN** a default-schema change holds only `proposal.md`
- **THEN** the proposal is done, specs and design are ready, tasks is blocked on specs and design, and the apply step is missing tasks

#### Scenario: Custom schema through the command
- **WHEN** the command reports a schema with the artifacts `brief`, `research-notes` and `build-plan` and their own prerequisites
- **THEN** the reading lists exactly those artifacts and prerequisites and assumes nothing from the default schema

#### Scenario: Specs are skipped on purpose
- **WHEN** a change's metadata marks its specs as skipped
- **THEN** specs is reported as skipped, tasks is not blocked by it, and it is counted apart from done and missing artifacts

### Requirement: Tasks keep their files, sections and checkboxes

The reading SHALL list the checkbox tasks of every tracked task file in upstream order, each with its text, checked state, file, line and the nearest preceding heading of that file. The upstream task number SHALL be given for display only and MUST NOT be used as an identity. With no task tracking configured, the reading SHALL say so instead of reporting zero tasks.

#### Scenario: Several task files
- **WHEN** a schema tracks `tasks/*.md` and two files match
- **THEN** the tasks are grouped by file and then by heading, and their numbers continue across the files as upstream numbers them

#### Scenario: A task is inserted before a checked task
- **WHEN** a new unchecked task is inserted above an already checked task and the change is read again
- **THEN** every later task's number is one higher, and each task keeps its own text and checked state

#### Scenario: No task tracking
- **WHEN** the schema tracks no task file
- **THEN** the reading says that this schema has no task tracking and reports the artifact facts unchanged

#### Scenario: Task file not written yet
- **WHEN** the schema tracks a task file that does not exist yet
- **THEN** the reading says that the task file is not written yet, which is distinct from no task tracking and from zero tasks

### Requirement: Artifact progress and task progress are separate counts

Every change summary and reading SHALL give artifact progress and task progress as two counts, each with its unit, and MUST NOT combine them into one number, bar or percentage. Skipped artifacts SHALL be stated apart from the artifact total. A count affected by unknown coverage SHALL be marked as a lower bound.

#### Scenario: Both counts
- **WHEN** three of four artifacts are done and twelve of fifty-nine tasks are checked
- **THEN** the summary reads as 3 of 4 artifacts and 12 of 59 tasks, each number beside its unit

#### Scenario: Skipped artifact
- **WHEN** three artifacts are done and one is skipped
- **THEN** the summary reads as 3 of 3 artifacts with 1 skipped stated apart

#### Scenario: No task tracking
- **WHEN** the schema tracks no task file
- **THEN** the summary gives the artifact count and says that there is no task tracking, with no task number

#### Scenario: Lower bound
- **WHEN** a tracked task file was not read and five tasks are checked in the files that were
- **THEN** the reading gives 5 checked as a lower bound, with no total and no completion claim, and the interface shows it with the plus mark it uses for incomplete counts

### Requirement: Each change has one stage, or an unknown stage

A change SHALL be placed in exactly one stage by one fixed rule: Archived when it lies in the archive; otherwise Planning while an artifact the apply step requires is missing; Complete when tracked tasks exist and every one is checked; In progress when at least one task is checked; and Ready in every other case. When a fact the rule needs is unknown, the stage SHALL be unknown.

#### Scenario: Planning
- **WHEN** an active change holds only a proposal and the apply step requires tasks
- **THEN** its stage is Planning

#### Scenario: Ready, In progress and Complete
- **WHEN** the apply step's required artifacts exist
- **THEN** the stage is Ready with no task checked, In progress with some tasks checked and Complete with every tracked task checked

#### Scenario: Ready without task tracking
- **WHEN** the required artifacts exist and the schema tracks no task file, or the tracked file holds no task
- **THEN** the stage is Ready with that statement, and never Complete

#### Scenario: Archived with unfinished work
- **WHEN** an archived change still has three unchecked tasks
- **THEN** its stage is Archived and its summary states the three unchecked tasks

#### Scenario: Unknown
- **WHEN** a tracked task file of an active change could not be read, or its schema could not be resolved
- **THEN** the stage is unknown and the change is not placed in any of the five stages
- **AND** an archived change stays Archived, with its unread or unknown parts stated

### Requirement: Reads are bounded and happen only on request

Reads SHALL be bounded in changes, files, folder entries, bytes and time, and SHALL happen only when the reader opens a list of changes or a change, or asks to refresh. A reply that would exceed its budget SHALL carry what fits and be marked incomplete, not refused. The extension MUST NOT add a timer, watcher or polling for OpenSpec, and the idle refresh traffic of the plan views SHALL be unchanged. Archived changes SHALL be read only when the reader opens them.

#### Scenario: Idle with a change open
- **WHEN** a change stays open while the frame's ordinary refresh cycles run
- **THEN** those cycles send no OpenSpec request, and the reading shows when it was read

#### Scenario: Hidden frame
- **WHEN** the frame is hidden
- **THEN** it sends no OpenSpec request

#### Scenario: Large archive
- **WHEN** a worktree holds forty archived changes
- **THEN** none of them is read until the reader opens the Archived stage, and they are then listed within the page bound with a continuation

#### Scenario: A change larger than one reply
- **WHEN** a change holds more tasks or longer text than one reply may carry
- **THEN** the reply holds what fits, is marked incomplete, marks shortened text as shortened, and is not refused as too large

#### Scenario: A very large or deep folder
- **WHEN** a change folder holds more entries or deeper nesting than the walk bound
- **THEN** the walk stops at the bound, follows no folder link, and the reading is marked incomplete

#### Scenario: Requests for the same root at once
- **WHEN** several requests for one root arrive while a read of it is running
- **THEN** they share that read or are refused as busy, and no further command is started for them

### Requirement: Reply limits preserve a usable partial reading

The service and guest SHALL distinguish list omissions caused by the change reply budget from malformed data. Each retained entry MUST remain valid. Missing entries MUST NOT be interpreted as absent requirements, satisfied prerequisites, untracked tasks or evidence of completion.

#### Scenario: Apply lists are shortened
- **WHEN** one or both apply lists are cut to fit and the reply reports `budget-reached`
- **THEN** the guest shows the partial reading and its limitation without treating the retained lists as a complete graph or claiming readiness from an omission

#### Scenario: Tracked file list is shortened
- **WHEN** a task's valid source file falls outside the retained file list in a budget-limited reply
- **THEN** the reading remains usable with incomplete coverage and no row is attributed to a different file

#### Scenario: Malformed data remains invalid
- **WHEN** a reply has contradictory complete lists, or an invalid path even in a shortened list
- **THEN** the guest does not accept those facts as a valid reading

#### Scenario: Blocked without a tracked file
- **WHEN** the same blocked apply with a tracked file not yet written is read in a summary and in detail
- **THEN** both report not written, distinct from no tracking and from a written empty file

### Requirement: Text cleaning is distinct from shortening

A task row SHALL distinguish cleaning that changes source text (`lossy`) from a length cut (`textTruncated`). A change with either kind of loss in the source task set MUST NOT supply text matches as if the source set were intact.

#### Scenario: Only cleaned
- **WHEN** a control or zero-width character is replaced without cutting the task to length
- **THEN** the row reports cleaning, not truncation, the display adds no shortening marker and the text is excluded from matching

#### Scenario: Cut with or without cleaning
- **WHEN** a task is shortened by the runner or the reading boundary
- **THEN** the shortening marker is preserved even if cleaning also occurred
- **AND** a guest receiving an older row without a cleaning flag still respects its truncation flag
