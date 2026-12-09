# Follow OpenSpec changes in Agent Progress

## Why

Many projects that use Agent Progress plan their work as OpenSpec changes. Today the extension knows nothing about them: the companion only notices that a change's task list or proposal may have been written, and the reader has to leave the progress views to see which changes exist, how far their planning has come and which tasks are ticked.

A reader should be able to pick a change of the worktree they are working in and read it where they already read plans: what has been written, what can be written next, which tasks are done, and what agents reported about that work. They should also be able to start the next OpenSpec step from there without the extension doing anything on their behalf.

## What Changes

| Area | Change |
|---|---|
| Read route | The service gains authenticated, read-only routes that read the OpenSpec changes of one worktree. It runs the `openspec` command when that is approved, present and a supported version, and otherwise reads the files itself with the default schema's rules and says that coverage is limited. |
| Permission | The package declares `openspec` as the one executable its service may run. The host shows this in its approval dialog and asks again on update. The service enforces the boundary itself: a fixed list of read-only commands, no shell, a deadline, an output limit and no process on Windows. |
| Source identity | A change is identified by where it comes from (a worktree or a registered store), that root, its name and whether it is archived. Equal names in two worktrees, in a store, or in the archive never merge. |
| Stage board | The rail and the board each offer one entry that lists a worktree's changes as plain rows under Planning, Ready, In progress, Complete and Archived. |
| Change view | A chosen change opens in the existing shell and views. Map draws the schema's artifacts with their prerequisites and says what unlocks next. List keeps the task files' sections and source checkboxes. Document shows the proposal, the design, each capability's spec delta and the task files. History lists what agents reported. |
| Progress | Artifact progress and task progress are shown as two counts, each with its unit. A change that has only a proposal is already readable. |
| Coverage | Custom schemas, several task files, skipped artifacts, missing task tracking and unreadable files are stated as what they are. An unreadable file leaves coverage unknown. |
| Reported evidence | Verified reports stay separate evidence for assignment, blockers and timing. A reported plan is linked to a change only by its recorded document, and a reported task to a source task only by its text, never by position. |
| Workflow drafts | Explore, Propose, Apply and Archive put a fixed draft into the chat composer. The reader sends it. |
| Contracts | The guides record the supported upstream versions, the read permission and the source-identity rules. |

## Capabilities

**New:** `openspec-change-reading` (what is read, the two routes, coverage, identity, stages and counts); `openspec-cli-permission` (the declared executable and how the service confines its use); `openspec-change-views` (stage board, picker and the change in Map, List, Document and History); `openspec-workflow-drafts` (the four composer drafts); `openspec-report-evidence` (how verified reports are attached).

**Modified:** None. Every requirement is added in a new capability. If the approved design mock places an entry where an existing requirement lists a menu's contents exactly, this change is amended with that one modified requirement before interface work starts, and is archived after the change that last restated it.

## Scope

**IN:** The service's OpenSpec read routes and their validation, the command runner and its manifest declaration, the file route, the evidence lookup, the rail and board surfaces for picking and reading a change, the four workflow drafts, their tests and rendered checks, and the contract, backend, interface, setup and compatibility guides.

### Must NOT have

No write of any kind to an OpenSpec folder, store or registry: no edit, tick, create, move, archive or delete. No Goal or Labels field and no generated text. No sending of a message, no session start and no new host capability beyond the declared executable. No timer, watcher or polling for OpenSpec, and no change to the plan views' idle refresh traffic. No change to reports, the report tool, the companion's hints, the Store schema or the protocol and schema versions. No new view family, card, banner or bank of controls. No OpenSpec content in Work Status, sidebar marks, mentions or session actions. No process started on Windows, and none by health, Setup, capture or reporting on any system. No support for other planning formats or trackers. No copied third-party code and no new runtime dependency. No release, version bump or generated runtime output on the development branch.

## Impact

Updating from a release without the declared executable widens the host's "run a local service" approval, so the host asks every installation to review permissions once; until that is approved the host refuses the service, as it did when turn observations were added. The setup and compatibility guides say so. Rollback is a revert: nothing is stored, migrated or written outside the extension's existing data.
