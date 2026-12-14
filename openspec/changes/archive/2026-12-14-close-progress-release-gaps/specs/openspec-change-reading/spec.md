## MODIFIED Requirements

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

## ADDED Requirements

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
