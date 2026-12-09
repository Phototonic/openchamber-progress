# Follow OpenSpec changes in Agent Progress

## Why

Many projects that use Agent Progress plan their work as OpenSpec changes. Today the extension knows nothing about them: the companion only notices that a change's task list or proposal may have been written, and the reader has to leave the progress views to see which changes exist, how far their planning has come and which tasks are ticked.

A reader should be able to pick a change of the worktree they are working in and read it where they already read plans: what has been written, what can be written next, which tasks are done, and what agents reported about that work. They should also be able to start the next OpenSpec step from there without the extension doing anything on their behalf.

## What Changes

| Area | Change |
|---|---|
| Read route | The service gains authenticated, read-only routes that read the OpenSpec changes of one worktree. It runs the `openspec` command when that is present, in a supported form and a tested release, and otherwise reads the files itself with the default schema's rules and says that only the standard layout was read. An installation that has not approved the permission gets no reading at all, because the host refuses the service; a reading therefore never states that approval is missing. |
| Permission | The package declares the executables its service starts: `openspec`; `node`, which only runs OpenSpec's own script when `openspec` is installed as an npm Node script; and `taskkill`, which only stops that command on Windows. The host shows all three in its approval dialog and asks again on update. The service enforces the boundary itself: a fixed list of read-only commands, no shell or launcher, only a native program or OpenSpec's own Node script (started through `node`), a working directory outside every worktree, a deadline that stops everything the command started, an output limit, and only upstream releases it was tested with. |
| Windows | The command route also works on Windows, by the owner's decision. This is a deliberate, stated exception to the documented rule that the runtime starts no process there, limited to this one command and `taskkill`, the system tool that stops it. Launcher scripts are never read or run. |
| Source identity | A change is identified by where it comes from (a worktree or a registered store), that root, its name and whether it is archived. Equal names in two worktrees, in a store, or in the archive never merge. No path of the machine leaves the service. |
| Stage board | The rail and the board each offer one entry, OpenSpec changes, that lists a worktree's changes as plain rows under Planning, Ready, In progress, Complete and Archived. On the rail the stage board is a temporary panel under the plan header, like Sessions. On the board it takes the plan list's column, and the detail column below the 820 CSS pixel breakpoint. |
| Menus | The rail's More menu lists the entry after Sessions; first when no plan is shown or a change is open. The board's Plans menu lists it last, after Insights, as a checked view entry, and exists whenever OpenSpec reading is available. Without OpenSpec reading both menus are as they are today. |
| Incomplete-count indicator | The plan reading's "Counts may be incomplete." indicator is not shown while the stage board or a change is shown. Plus marks stay, and a change states its own possibly low counts on its row and route line. |
| Change view | A chosen change opens in the existing shell and views. Map draws the schema's artifacts with their prerequisites and says what unlocks next; a waiting card names its prerequisite when there is one and it fits, and otherwise counts them. List keeps the task files' sections and source checkboxes. Document shows the proposal, the design, each capability's spec delta and the task files. History lists what agents reported. |
| Progress | Artifact progress and task progress are shown as two counts, each with its unit. A change that has only a proposal is already readable. |
| Coverage | Custom schemas, several task files, skipped artifacts, missing task tracking and unreadable files are stated as what they are. An unreadable file leaves coverage unknown. |
| Reported evidence | Verified reports stay separate evidence for assignment, blockers and timing. A reported plan is linked to a change only by its recorded document, and a reported task to a source task only by its text, never by position. |
| Workflow drafts | Explore, Propose, Apply and Archive put a fixed draft into the chat composer. The reader sends it. |
| Contracts | The guides record the supported upstream versions, the read permission and the source-identity rules, and name each statement this change amends: the runtime now starts one declared command during OpenSpec reads, the service now returns read-only text from a named directory's `openspec` folder, and the service contribution now declares three executables. They also name the service runtime folder, which is new. The interface guide's menu lists gain the entry, and it says where the incomplete-count indicator is not shown. |

## Capabilities

**New:** `openspec-change-reading` (what is read, the two routes, coverage, identity, stages and counts); `openspec-cli-permission` (the declared executables and how the service confines their use); `openspec-change-views` (stage board, picker and the change in Map, List, Document and History); `openspec-workflow-drafts` (the four composer drafts); `openspec-report-evidence` (how verified reports are attached).

**Modified:** `progress-surface-hierarchy`: the requirements "One More menu for secondary content" and "Library controls belong to the board" are restated in full from their latest text, which the unarchived change `slim-progress-surfaces` holds, with the OpenSpec changes entry where the approved design mock placed it. `incomplete-count-indicator`: "One calm indicator for possibly incomplete counts" is restated so that the indicator is absent while the stage board or a change is shown, except beside an incomplete zero count. `closed-plan-tidy`: "Tidy is always available on the full page" is restated from its latest text with one added scenario: while the stage board or a change is shown, the Plans menu and Tidy return with Back to plans. This change is archived after `slim-progress-surfaces`, so that its restatements are the ones applied last.

## Scope

**IN:** The service's OpenSpec read routes and their validation, the command runner on Linux, macOS and Windows and its manifest declaration, the file route, the evidence lookup, the rail and board surfaces for picking and reading a change, the four workflow drafts, their tests and rendered checks, and the contract, backend, interface, setup and compatibility guides.

### Must NOT have

No write of any kind to an OpenSpec folder, store or registry: no edit, tick, create, move, archive or delete. No Goal or Labels field and no generated text. No sending of a message, no session start and no new host capability beyond the declared executables. No timer, watcher or polling for OpenSpec, and no change to the plan views' idle refresh traffic. No change to reports, the report tool, the companion's hints, the Store schema or the protocol and schema versions. No new view family, card, banner or bank of controls; the stage board's one row of two draft buttons, Explore and Propose, is allowed and is not such a bank. No OpenSpec content in Work Status, sidebar marks, mentions or session actions. No process started by health, Setup, permission checks, capture, reporting or the companion on any system, and none but the declared command, the `node` program that runs it when it is a Node script and, on Windows, `taskkill` to stop it. No launcher script, shell or command interpreter started. No command started with a worktree or store as its working directory, and no recursive delete anywhere near a link into one. No command route for an upstream release that was not tested. No support for other planning formats or trackers. No copied third-party code and no new runtime dependency. No release, version bump or generated runtime output on the development branch.

## Impact

Updating from a release without the declared executables widens the host's "run a local service" approval, so the host asks every installation to review permissions once; until that is approved the host refuses the service, as it did when turn observations were added. The setup and compatibility guides say so.

The documented statement that the runtime starts no process, on Windows in particular, gains one owner-approved exception, and the backend guide's statement that the service never exposes project files gains one. Both are rewritten in the guides, by name, before the pull requests that make them true are merged, and the checks that proved the old statements are changed to prove the new ones: nothing starts on any other route, and an OpenSpec read starts only the allowlisted command.

The service gains one folder of its own, the service runtime folder under the user's state folder. It is created by the first OpenSpec read that starts the command and holds only short-lived run folders, each empty or holding one link. Health, Setup and status still create nothing.

A reader whose `openspec` command is newer than the tested releases reads through files, with that reason, until a release of this extension has tested the newer one.

Three existing requirements of the plan surfaces are restated: the two that list the rail's More menu and the board's Plans menu, and the one that says when the incomplete-count indicator is shown. With a service that does not advertise OpenSpec reading, both menus and the indicator behave exactly as before. The restated menu requirements build on text that an unarchived change still holds, so this change is archived after that one.

Rollback is a revert of code and guides together: nothing is stored or migrated, and nothing is written to a worktree, a store, the progress Store or the managed binding. The service runtime folder may remain and can be removed as the setup guide describes.
