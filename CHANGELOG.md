# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/). Package versions are independent of the frozen protocol/schema version (currently 2). GitHub Releases carry curated user-facing notes and editorial contributor credits, without a generated per-PR list.

## [Unreleased]

## [2.0.1] - 2027-01-01

OpenChamber 2.10.2 and OpenCode 2.2.4 remain the minimum supported versions. Protocol and schema stay at version 2, and stored data is unchanged. The manifest declares the same permissions and programs as 2.0.0.

### Added

- Explain in the setup guide how to save plans from a damaged database with SQLite's `.recover`, and when to start again (#494).

### Changed

- Draw map cards at 236 × 104 px with titles of up to three lines, and at 150 × 82 px on narrow canvases. A plan that does not fit opens on its current work at a readable size instead of being shrunk, and Fit shows the whole plan (#495).
- Leave out a map arrow that other arrows already say: when B needs A and C needs both, the map draws A → B → C. The direct arrow is drawn when B was finished or skipped first, or a filter hides it. Details, counts and accessible names keep every prerequisite (#500, #501).
- Give a selected task's details 64% of the row they share with the timeline (#495).
- Read three more forms of OmO-Slim plans: other names of the prerequisites column, numbered checkboxes with a `Dependencies:` line, and a task table with one status column (#492).
- Put plan files without tasks behind one closed fold, **Notes without tasks**, through the additive field `note` of the plan reply (#492).
- Read a stray byte of an older encoding in a plan file as its character instead of refusing the file (#492).
- Update `markdown-it` to 15.1.0 and `linkify-it` to 6.1.2 (#494).

### Fixed

- Date an automatic assignment by its call in History, through the optional `reports[].assignedAt`, so that a session used again for another task no longer shows its earlier run there (#493).
- Stop marking Today and Yesterday incomplete for large plans with many sub-agent assignments (#493).
- Put "Not recorded" and "Linked to …" in the task details on lines of their own, and keep the Open button of a run at least 44 px wide by touch (#493).
- Read a Deepwork next step, goal or pass on where its line was broken (#492).
- Include arrows that run outside the cards when the map is fitted, and start cards without arrows past them (#495).
- Read prerequisites, titles and states of OmO-Slim plans at least as well as 2.0.0 did, and never call a plan finished while open or blocked work that was not read stands beside its tasks (#499).
- Keep a plan out of **Notes without tasks** when its tool's work record is broken or half written (#498).
- Keep the title clear of the status line on a selected or related card of a zoomed-out map (#495).

## [2.0.0] - 2026-12-30

OpenChamber 2.10.2 and OpenCode 2.2.4 remain the minimum supported versions. Protocol and schema stay at version 2, and stored data is unchanged. The manifest declares the same permissions and programs as 1.14.0.

### Added

- Redesign the map that a plan with recorded prerequisites opens on: a bar with a block per task above it, details under it and a strip that replays the plan's reports. A plan without prerequisites still opens on List (#464).
- Show the plans a project keeps in Beads, GSD, Oh My OpenAgent, OmO-Slim, OpenSpec, Spec Kit and Superpowers on one read-only screen, **Project plans**. Three new routes read the plan files, announced by `projectPlans: 1`, and `superpowersElsewhere: 1` announces the wider search for Superpowers plans (#459, #464, #465, #474, #477, #478).
- Answer a request on the map or in Needs you. The text goes, unsent, into the message box of the chat that asked, or is copied when that chat is in another project or worktree (#464).
- Draft a prompt for a plan or task kept in files with **Continue in chat** and **Do this** (#464).
- List reported decisions and reviews together with the waits OpenChamber shows for sub-agents and workflow runs, and mark the closed panel's icon when a plan newly needs the reader (#456, #468).
- Open History with a timeline of when each task was in progress or blocked, through `GET /v1/plan-timeline`, announced by `planTimeline: 1` (#460, #464).
- Add **Today** to the board, through `GET /v1/today`, announced by `planToday: 1` (#461).
- Continue a plan in a new session from the rail, and copy or reuse the steps of a closed plan (#457, #463).
- Show the latest tool call of a session proven to be running (#454).
- Draft a prompt from a Beads issue that `bd` calls ready (#458).
- Say what was done in a plan kept in files since it was last read on the device. One device record, `plan-seen.v1`, holds scrambled ids, counts and times (#479).

### Changed

- Redesign the Setup screens. Steps, consent, requests and stored data are unchanged (#453).
- Move OpenSpec changes and Beads issues into Project plans, where cards replace the OpenSpec stage board, and offer Automatic, Always show or Hide for all seven tools. Automatic reads the first 4 KB of possible Superpowers plans (#464, #478).
- Show one progress reading at a time on the rail (#458).
- In Project plans on the rail, open the plan that Oh My OpenAgent or OmO-Slim recorded as current for the session when several are unfinished (#472).
- In Project plans, let independent tasks stand beside the plan on narrow maps, and draw the small map of cards after the sixth once they are in view on wide frames, for up to 48 plans (#466, #469).
- Settle a map's opening view only once it is on screen (#476).
- Move Archive, Restore and Delete permanently for one closed plan into its **More** menu, fold the revision list of History, and offer Document only for plans that have one (#464).
- Remove two `:has()` style rules that made the browser restyle the whole frame after every small change, so that large maps answer sooner (#462).
- Say in the ⓘ of an open OpenSpec change, and in the accessible description of **Archive**, that it has no tasks yet (#470).

### Fixed

- Keep delivered notes on their message when OpenCode loads the companion again and when a request lacks the report tool. While the recording control cannot be read, a request still goes out without them, but they are no longer forgotten (#481).
- Select delegation refusals from the plans a session coordinates instead of the newest 128 receipts of the whole source, and add no note when evidence is incomplete without a refusal (#481).
- Copy through the host's clipboard, so that copy buttons work in sandboxed frames (#464).
- Keep closed plans from using up the Needs you read and the resume lookup, and list all OpenSpec changes from the files when the command fails (#462).
- Say that counts may be incomplete only after a read has ended (#467).

### Verification

- Test the length and form of every main OpenSpec requirement (#475).
- Publish the synthetic host only after its last frame, and refuse Setup ports outside the serial test group (#473).
- Update `postcss-selector-parser` to 7.1.8 for an advisory (#455) and two pinned CodeQL actions (#413).

## [1.14.0] - 2026-12-23

OpenChamber 2.10.2 and OpenCode 2.2.4 remain the minimum supported versions. Protocol and schema stay at version 2. The manifest declares one more program, `bd`, so the update needs one approval; the extension is off until then.

### Added

- Show a project's Beads epics read-only, and one epic as Map or List, through `bd` 1.4.0, 1.4.1 or 1.4.2 on a short-lived private copy. Every state is `bd`'s own; none counts as plan progress (#432, #433, #436, #437, #440, #442, #445).
- Switch between a plan and the OpenSpec change it follows from the plan header, on the rail and the board. The change is told by the plan's recorded document alone. List requests accept `named` (#447).
- **Settings → Planning tools**: Automatic, Always show or Hide for OpenSpec and Beads, kept on the device. Automatic asks the new `POST /v1/planning-tools` read which listed folders hold `openspec` or `.beads` (#446).

### Changed

- Shorten the agent guidance: 3,988 characters for ordinary reporting instead of 12,771, a second skill `agent-progress-coordination` for the rarer operations, and about 8,600 characters in every request instead of 12,257. Ask agents to build a plan from its OpenSpec change's `tasks.md` and to record that file as `source` (#448).
- List active OpenSpec changes by the time they were last worked on, edits under `specs/` included, and archived ones by the newest archive date (#447, #449).
- Name a project folder and a worktree apart on the rail (#449).
- Keep keyboard focus while retries, captures, comparisons and older task reports load (#450).

### Fixed

- Keep folders of other projects readable when OpenChamber cannot list the worktrees of one (#445).
- Do not take a late height answer for the current one in the Work Status section (#443).

### Verification

- Run the real `bd` 1.4.0, 1.4.1 and 1.4.2 in CI on Linux, Windows and macOS; the three pins carry the maintainer's written exception to the two-week wait (#441).
- Add `verify:host --beads`: update, approval, Beads issues, Planning tools, and the switch between a plan and its OpenSpec change (#445, #446, #447).

## [1.13.0] - 2026-12-22

The minimum supported OpenChamber version rises from 2.8.2 to 2.10.2; OpenCode 2.2.4 stays the minimum. Protocol and schema stay at version 2. Two new read-only host capabilities, `knowledge` and `workflows`, need approval after the update; the extension is off until then.

### Added

- Name the OpenChamber plans a session came from in the panel and board, and show a project's OpenChamber plans and to-dos read-only on the board (#420, #423).
- Show the OpenChamber workflow runs of the session on screen, with phase, agents and a way to open the exact run. They never count as plan progress (#424).
- Show a progress report in the chat as a card that opens exactly its plan (#425).
- Show the task count and the date and time it was read beside the folded Work Status section on hosts that report `features.statusSummary` (#426, #431).
- Show the size of the progress database in Setup, compact it with SQLite's `VACUUM`, and remove old clean-up backups after a confirmation (#417).

### Changed

- Require OpenChamber 2.10.2. Build with `@openchamber/sdk` 2.11.1 and `@opencode/plugin` 2.5.1. Two host subscriptions are reserved for the new reads, so linked-worktree discovery covers 13 projects on the board and 25 in the sidebar (#420, #426).
- Match the Work Status section to the host's own sidebar sections, plain and as cards, and follow the interface size (#418).
- Keep keyboard focus when an error clears by itself and during OpenSpec retries, and say when an OpenSpec command was not started (#416, #419). Retries in task details, Document, History and the summary dialog keep it too (#434).

### Fixed

- Mark an open sub-agent run as replaced when later evidence for the same child session stands for it, so a continued sub-agent no longer stays on Running (#421).
- Make **Show current session** work on OpenChamber 2.10 and later, which ties the open panel to the clicked session. For a session of another project, ask to close and reopen the panel (#427).
- Recover the Store after a process was killed in the middle of a commit, and start a companion that met a locked Store with a later report (#417).
- Let one setup action wait up to two seconds for a status read that is already running, instead of refusing it as busy (#430).
- Keep Setup and Troubleshooting open when the first plan arrives (#431).
- Keep Needs you open on the board when the choices saved on the device cannot be read (#419).

### Removed

- Unused legacy setup rendering, helpers, styles and copy (#416, #419).

### Verification

- Run the release, update, marks and mention journeys on both pinned hosts, and add the advisory `verify:newest` check with pictures against the newest published OpenChamber (#422, #427).
- Let the maintainer record a written exception to the two-week wait for one pinned host version. OpenChamber 2.10.2 and 2.11.1 and OpenCode 2.6.6 carry one for this release (#420, #422).

## [1.12.2] - 2026-12-22

OpenChamber 2.8.2 and OpenCode 2.2.4 remain the minimum supported versions. Protocol and schema stay at version 2, with no new permission.

### Fixed

- Open Store files only through SQLite. On Linux and macOS, versions 1.4.0 to 1.12.1 could lose SQLite's lock when a plan or capture change met an agent's report within milliseconds, which could damage the database. Reproduced in a stress test on Linux; macOS follows the same locking rule but was not tested. A database that is already damaged is not repaired (#402).
- Record every sub-agent when one message starts three or more, and recognize the text results of `write` and `edit` in OpenCode 2.3.0 and later, so the reminder after a plan-document edit works again (#401).
- Count a sub-agent recording gap only when an event could not be recorded; write less when idle, recover large sessions in batches, and refuse one call instead of stopping reporting after a brief file error (#389).
- Find active plans behind any number of closed ones for resume guidance and turn-ended notes (#390).
- Clear a map selection on the tap's click, so a tap on empty map space cannot press another control, and keep the rail's plan picker open when a stored choice arrives (#405).
- Hold a touched control until its click arrives, at most 0.4 seconds after release (#409).
- Stop repeated repaints after a failed detail read, keep selected text and an open document through background updates, and let a mentioned plan be retried (#393).
- Let the host's card show behind the Work Status section (#404).
- Check OpenSpec files before the `openspec` command reads them; one refused change no longer costs the whole list its command reading, and a list page that runs out of time continues where it stopped (#394).

### Changed

- Read directory plan lists by session key; in a synthetic library of 500 plans and 20,000 reports, every page together went from about 5.4 s to 0.03 s. Remove outdated staged upload chunks (#388).
- Keep a margin around short maps on the desktop rail (#386).
- Build with `@openchamber/sdk` 2.9.0 and `@opencode/plugin` 2.4.5, and keep the build SDK separate from the minimum host version (#395, #396).
- Split the Store, sub-agent run storage, dependency map, shared interface parts, board page and frame controller into focused modules. The rail and board draw a plan's views with one builder (#399, #407, #408, #409).
- Split the interface guide by view and shorten the backend and compatibility guides (#406).

### Removed

- Retired maintainer scripts for live credentials and probes, unused images, and interface code no surface reached (#391, #408).

### Verification

- Rehearse install, update and removal on released OpenChamber and OpenCode builds, without a network, before promotion (#397).
- Run every browser driver from one manifest, in four parallel shards each week, and make four of them independent of refresh timing (#400, #410).
- Run UI tests on one shared fake page and module loader (#403).
- Fix the cause of the intermittent native Windows failures: a test could end other tests' processes. Fix an occasional failure in the capture contention tests (#392, #398).
- Check dependencies weekly with Dependabot and `bun audit`, and clear an advisory in a package used only by source installs (#385, #396).

## [1.12.1] - 2026-12-14

OpenChamber 2.8.2 remains the minimum supported version. Protocol and schema stay at version 2.

### Changed

- Give small plans more Map height on wide boards and use the remaining rail height for selected-task details (#349, #356, #371).
- Let the view switch and Map tools share a row on landscape phone rails (#362).
- Shorten Map task details; mark each dependent the task would unlock **Ready after this** instead of a separate **Unlocks next** paragraph (#377).
- Show bounded OpenSpec readings without guessing missing facts; explain incomplete replies, altered text and command fallback, and read limited worktree files when a version check fails (#347, #357, #363).
- Accept Debian's `node` link; verify the official standalone Windows x64 OpenSpec releases in native CI (#345).

### Fixed

- Show rail Retry progress, failure and recovery, and leave failed Hide actions available (#354).
- Correct Russian phrases and narrow text fit; preserve button contrast across themes and avoid unchanged rail repaints and repeated Map announcements (#353, #358, #359, #361).
- Restore board filter focus, keep the narrow selection visible, preserve Markdown copy feedback through refreshes, reset empty attention folds and ignore unsolicited delegation tokens (#365, #367, #370, #372, #373, #375).
- Keep OpenSpec evidence tied to the current plan reading (#350).
- Close HTTP connections after replying without consuming the request body (#369).
- Restore inline plan mentions in the composer on OpenChamber 2.7.3 and later (#379).

### Removed

- Retire the old update-check URL and its test fixtures (#360, #376).

A panel left open from an older version may keep an old update notice until its next check; reopen it to clear it at once.

### Verification

- Repair rendered and native checks and explain the local command limits and current verification scope (#343, #344, #346, #355, #366, #374, #378, #380).
- Add sanitized diagnostics for OpenSpec run folders and native test failures. The intermittent Windows Setup connection reset and Windows OpenSpec exit-code-1 failure remain open (#348, #351, #352, #364, #368, #381).
- Read only complete observer-log lines in native tests to avoid parsing a record while it is still being written (#383).

## [1.12.0] - 2026-12-10

OpenChamber 2.8.2 remains the minimum supported version. Protocol and schema stay at version 2. This release declares a new service permission, so OpenChamber asks every existing installation to review permissions once after updating (see Added).

### Added

- Following OpenSpec changes, read-only. A stage board lists a worktree's changes under Planning, Ready, In progress, Complete and Archived, with the project folder, worktree or registered OpenSpec repository chosen on the board. For one change, Map draws its artifacts and apply step, List shows its tasks by file and heading, Document reads its proposal, design, spec deltas and task files, and History shows the plans agents reported for it, kept apart from what the files say. Explore, Propose, Apply and Archive add a fixed draft to the active chat and run nothing. The entry is under **More** on the rail and **Plans** on the board (#316, #320, #323-#329, #331).
- The service reads changes through the `openspec` command when it is installed in a supported form at a tested release (2.2.0 or 2.3.0), and otherwise reads the files itself with the default schema's rules, saying that only the standard layout was read. Reading is confined to the `openspec` folder of a named directory, bounded and never writes. The command runs from private run folders without a shell, at most two at a time, and is stopped at a deadline (#306-#315, #318, #321, #322).
- The service declares the permission `exec`: `openspec`, `node` and `taskkill`. `node` runs OpenSpec's own script when it is installed that way, and `taskkill` stops a command's process tree on Windows. Nothing else starts a process: health, Setup, plan reads and reporting still start none. Because the host compares the service's approval scope as a whole, every installation approved for an earlier release reviews permissions once after updating; until it does, the host refuses the service (#329).
- The command route also works on Windows. The `openspec.cmd` of a global npm installation is found through its package and the launcher itself is never read or run; `.bat` files, other launchers and network paths are refused. The native Windows job runs both tested releases through the command runner. A standalone `openspec.exe` is not yet verified on Windows (#317, #319, #329).
- Rendered driver for the stage board and change views, run weekly, and new guide illustrations of the entry, the stage board and a change (#330, #331).

### Changed

- Setup shows a **Set up** action on the rail and board when setup is not done, replacing unrelated board help. (#288).
- The plan title is shown once: on the rail in the chooser, with the state, linked plans and count on the line below; on the board beside the state and count. The separate title and counts lines are gone (#290).
- Setup, Troubleshooting and History panels carry less explanatory text (#291).
- Map frames its content, shows the task count in Fit and fades cut-off edges. Fullscreen plan views stay aligned, and single-row maps leave room to pan (#286, #292).
- Menus gain nested drill-in lists, and dialogs and sheets are painted with the same primitives (#293).
- Plan actions move into one **More** menu on the rail and board, and summaries open as a dialog (#295).
- The board's library controls gather into one **Plans** menu, with Hide quiet under Filters and search results listed by title (#296).
- List uses one unfinished-only toggle and shorter task rows. Activity opens collapsed under Revisions, History shows counts only where they change, and the captured document's age line is shorter (#298).
- The rail's sub-agents and Needs you move into a footer bar that opens sheets (#299).
- The board and rail show one card per sub-agent with a state chip and a quiet finished group (#302).
- Reporter phrases in blocker details and Activity are shorter (#301).
- The guide illustrations were regenerated and the summary text restyled (#304).

### Fixed

- The board shows no Needs you badge after a complete read that finds nothing (#289).
- Re-reading a plan's details no longer makes the next unchanged update repaint the rail or board (#303).
- Retry a quick no-reply failure of a read-only OpenSpec command once within the same deadline (#339).
- List custom-schema artifacts and task files in OpenSpec Document (#340).
- Open linked plans from OpenSpec History even outside the board's current list (#341).

### Verification

- Fix the change-digest detail-read and Needs you sheet timing in release checks (#333, #334).
- Pin Bun 1.4.5 for promotion and make intermittent cleanup and OpenSpec test failures easier to diagnose (#336, #337).

## [1.11.1] - 2026-12-03

### Changed

- Phone maps open with the current task and its direct prerequisites easier to find. Task titles lead each card, and the map tools keep Help on the same row at supported phone widths (#276, #277, #278).
- Map now shares List’s joint completion preview, showing which tasks would become ready and which prerequisites would still be outstanding (#279).
- Task report history leads with the recorded status change. Relevant History entries can select the affected task on the current map and return readers to the original entry (#280, #281).
- Closed-plan Insights aligns reported span, blocked task time and revision coverage across plans, with labeled values on phones (#282).
- Copy update and Handoff note use compact secondary controls on the board and rail (#275).

### Fixed

- The phone workspace panel no longer counts the host tab strip’s top inset twice (#274).
- A single row of map cards leaves room to start a touch pan above or below the row, including after Fit all (#283).

## [1.11.0] - 2026-12-03

OpenChamber 2.8.2 remains the minimum supported version. This release uses the existing permissions and keeps protocol and schema at version 2.

### Added

- Map’s **Follow work** keeps one reported in-progress task in view during parallel updates. Map and List can also show the assigned agent and session state when the assignment is verified (#264, #265).
- List can preview which tasks would become ready if several prerequisites finished together. Task details can show which task led to a discovery and which follow-ups it uncovered (#266, #267).
- History shows counted scope and completions at each retained revision. A task’s own report history distinguishes reported status from verified transitions and respects task ID reuse (#268, #269).
- Board Insights compares reported plan spans and observed blocked task time across closed plans. History shows the median reported span of completed tasks with timing evidence (#270).

### Fixed

- A stalled native session read or unusable metadata could hold up recovery for other sessions. Recovery now bounds reads, advances past gaps and reports partial coverage (#271).
- Document reads reject a store or capture change during pagination. Document and History limit retained readings, and rapid Insights paging loads the latest visible page (#271).
- Deeply nested plans take linear work to validate. The board builds Inbox cards when opened, reducing refresh work while the Inbox is closed (#271).

## [1.10.0] - 2026-12-02

Tasks can wait on work in other plans, show linked child-plan progress, and be handed off through several pending delegations. The OpenChamber minimum stays at 2.8.2, no new host permissions are required, and protocol and schema stay at 2.

### Added

- Cross-plan prerequisites affect Ready, Unlocks next and Handoff suggestions without changing task status or finish rules. Map shows a compact reference to the other plan; List shows what the task is waiting on. Missing, archived or deleted targets are shown as unknown, and a reused ID cannot satisfy the prerequisite without an explicit relink. Downgrading to 1.9.0 can show a task waiting only on another plan as Ready to start or in Unlocks next; upgrading again restores the correct view without migration (#259).
- A task can show one linked child plan's progress separately in Map, List, the board and Work Status. Child progress does not roll up into the parent plan's own counts or change its state or finish rules (#261).
- Coordinators can declare several pending delegations with distinct labels and task sets. `[ap:LABEL]` in the sub-agent description selects a pending delegation without replacing verified child binding. Each pending delegation has its own waiting or refusal note, and cancellation leaves the others intact. The unlabelled single-delegation workflow is unchanged (#260).

## [1.9.0] - 2026-12-01

OpenChamber sidebar rows can show reported plan state, and the rail and Work Status can show what changed since the last visit. Protocol and schema stay at 2.

### Added

- The service publishes one sidebar mark per verified session with an eligible active plan, prioritizing waiting for you, then blocked, then in progress. Quiet and closed plans do not contribute. Marks are bounded and process-owned; the host removes them when the service stops. The new `marks` capability requires one re-approval; the existing service grant is unchanged. On OpenChamber 2.8.2, row actions cover marks on hover, keyboard focus shows the English tooltip, and opening the panel from a mark was not observed (#250).
- The rail and Work Status summarize task completions and new blockers across up to four eligible plans in the session. Opening details marks only the displayed changes as seen on this device; later reports stay unseen and History's review point is unchanged (#248).

### Changed

- Agent Progress now requires OpenChamber 2.8.2 or later and builds with SDK 2.8.2. Use an earlier supported Agent Progress release if you cannot update OpenChamber (#249).

### Fixed

- The rail and Work Status share the automatic featured-plan rule. The rail still applies Hide quiet first and keeps manual choices independent; a saved rail choice is restored against the current load rather than dropped during store adoption (#244).
- The dependency map measures its own canvas once visible, so it responds to pan and zoom when the rail opens directly on Map (#245).
- The rail header reflows at 400% zoom without whole-rail horizontal scrolling. Rendered map checks now distinguish the view switch from the tool row and exercise List reveal and focus through the current controls (#246).
- The rail, Work Status and companion retry an eligible progress read once on explicit SQLite Store busy, within the original deadline and reading or binding. Persistent busy keeps the existing recovery path; Setup, permission, transport failures and mutations are not retried (#247).
- Setup, cleanup and Store admission treat an optional SQLite journal, WAL or SHM file that disappears between validation steps as absent instead of failing with `ENOENT`. Required files and ownership, mode, link and volume checks still refuse (#254).

### Security

- Pinned glob 13.0.7 and deduplicated gaxios 7.3.1 to clear glob GHSA-3g3m-2fjr-6pw4. Two moderate advisories remain in development installs only: glob GHSA-qxr8-q827-836c and minimatch GHSA-g3hv-75wg-m249. Neither affected dependency is bundled into or imported by the shipped extension or companion (#251).

## [1.8.0] - 2026-11-29

Find text in saved plan documents, see reported plan status and durations, and spot tasks still marked working after a verified session's turn ends. The minimum host and build SDK remain OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- The rail and board Document tab can find visible text in a saved capture. Matches are case-insensitive with a count and wrapping Previous/Next navigation. Ctrl/Cmd+F opens Find only inside the reader. Queries stay local to the current document reading; no service request or persistence is added (#235).
- Work Status and current-plan headers on the rail and board show a localized status beside the whole-plan fraction. Reported closure takes precedence over open Needs you items, fully blocked remaining work, seven days without reports, and the default In progress. Archived readings and library rows are unchanged (#237).
- Done rows show the elapsed span from the first working report in the completed attempt to the done report. Closed plan headers show wall time between the first and last accepted reports, not summed task time. Unproven spans show unknown. The rail and board request the optional `reportedDurations` projection on the first plan-detail page when advertised by health (#238).
- The rail and board can show one line when a verified main session or linked sub-agent finishes or fails a turn with applicable tasks still marked working. A later report or a new turn from the same session clears it; the observation does not change task or plan status. The optional `turnObservation` is exposed on plan list rows, first detail pages and search-state rows (#239).
- The manifest subscribes to metadata-only `turn-finished`, `turn-failed`, and `turn-started` events across projects under the existing **Run a local service** grant. Updating from the previous scope requires **Review permissions → Allow and enable** before delivery resumes under the new grant. There is no transcript access; deferral does not roll back the update or restore prior service approval (#239).

### Fixed

- A verified sub-agent waiting for the reader is counted once as waiting, not as running, even before its roster page is loaded. The incomplete-count qualifier and Needs you membership rules are unchanged (#236).

## [1.7.1] - 2026-11-28

The rail's copy actions take less space, linked work stays on one row, the Sub-agents line leads with current activity, and the board's Document view keeps the last plan rows reachable. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Changed

- Refreshed ten README and guide illustrations for the current layout, corrected navigation text and removed 26 unused images (#227).
- Updated the on-demand rendered QA drivers to use the current view switch and controls and wait for settled UI state. Updated the board's test-hook documentation; no runtime changes (#229).
- The worker-crash resume test now prints the step, crash order, sequence and response body on refusal; the assertion and runtime are unchanged (#225).
- Bumped the CodeQL `init` and `analyze` actions from 4.39.4 to 4.39.5 (#214).

### Fixed

- The rail's **Copy update** and **Handoff note** took two full-width rows under the plan title; they are now small buttons at the end of the **Hide quiet** row and wrap below the switch on a narrow rail. The board's copy actions are unchanged (#226).
- On the wide board in Document view, the plan list and search results scroll within their column so **Counts may be incomplete.** stays below the list and its link stays reachable. Narrow Select mode and wide phone landscape use normal page scrolling instead of pinning the board to the frame height (#228).
- The plan header's linked-work chips no longer wrap to a second row. Chips that fit stay; the rest move into a translated **N more** menu (or a single **N linked** control when none fit beside the label) with the More menu's keyboard model, opening each link through `host.openUrl`. Chips and the overflow control share one 22px pill with a 44px touch target; focus moves to a visible chip when the overflow control is removed, and Tab or Shift+Tab closes the menu (#232).
- The Sub-agents line leads with waiting, running, failed and interrupted counts and moves finished and unknown under **Show more**, keeping "+" qualifiers and the incomplete-counts note. Idle-only sections show **Nothing running now** or **None seen running**, and the running count is never lower than the visible Running rows (#231).

## [1.7.0] - 2026-11-28

The board and rail put plan actions and views in reach, and the selected plan can show its main session's linked pull requests and issues. Unfinished Setup can continue after a btrfs device number changes when the original disk and subvolume can be verified. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- The selected plan's board and rail headers show up to five admitted pull request or issue links from its verified main session, with an overflow marker when there are more. Titles stay literal, and explicit activation asks the host to open the URL. A refused open shows a localized message; links do not establish plan identity, assignment or progress (#219).
- The **Native btrfs Setup identity** CI workflow exercises real device renumbering, no-write refusal of a writable snapshot and an offline copy, and strict checks on unsupported storage layouts (#221).

### Changed

- The board top bar holds plan/task search, **Hide quiet**, **Filters**, the all-plans **Needs you** entry and **Settings**. The sidebar groups plans by project, with **Select** in the list header and **Tidy** by Finished. Both surfaces expose **Copy update** and **Handoff note** in the plan header; plan More holds only **Sessions** and eligible **Finish as cancelled**, while Settings holds **Language**, **Setup** and **Troubleshooting** (#215).
- A shared Map/List/Document/History control keeps History scoped to the selected plan; digest and review actions remain board-only. Document fills the available height, with a one-line header, a short saved-age note and independently scrollable wide tables. Map, List and Document retain separate in-frame positions for the same plan and capture, resetting when either changes. The legend reserves its space so History's Refresh does not shift, and the unsaved quiet-filter explanation moves to the switch's tooltip and accessible description (#215).
- Clarified that the companion retains bounded delivered note text in memory per session, not plan payloads, and does not persist that note text to disk. Documentation only (#217).
- Stabilized the subagent run pagination test, synchronized the managed-host release journey with the current controls and reporting state, and bounded the change-digest driver's Chromium shutdown and DevTools calls. Test-only; no runtime behavior changed (#218).

### Fixed

- Newly reviewed Setup operations can explicitly continue after a device-number change on directly mounted single-device Linux btrfs with kernel 6.7+ and an OS-reported disk WWN. Setup requires matching per-path evidence for the backing device or partition and exact subvolume before writing. Snapshots, block copies on different storage, and missing or mismatched recorded proof cannot be approved past the check. Older journals without evidence and unsupported layouts keep strict checks; completed read-only status is unchanged (#221, follow-up to #195 and #191).
- On systems without `statx`, Setup no longer reports **Waiting for another setup action** after successfully recovering an interrupted first journal save. After unlinking the verified staging name, it checks device, inode and the remaining link count rather than a timestamp that can change during unlink; pre-unlink validation and the journal reread are unchanged (#216).

## [1.6.0] - 2026-11-27

The rail and board can show captured plan documents as read-only previews, hide quiet plans, close plans deliberately, and show recorded activity. Setup can recover a proven interruption during its first save and keep completed setups working after device renumbering. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- **Plan document** beside Map and List on the rail and board opens the saved capture, not the live file. The preview bundles `markdown-it` 15.0.3 for read-only Markdown with inert HTML, image alt text and non-interactive checkboxes. Other formats and recorded-capture comparisons stay literal. A capture whose Markdown parse would exceed 48,000 tokens shows its complete text literally instead (#192, superseding #180; #210).
- Plan document links open through the host only on explicit activation. Destinations longer than 2,048 characters or containing a username or password are rejected; an actionable link's title shows the full destination, and a localized toast reports a failed open (#192).
- The rail and board label active plans with no stored report for at least seven days. A device preference, on by default, hides those plans in both views and keeps them out of board search results, bulk selection and cleanup. **Finish as cancelled** in the selected plan's More menu requires confirmation, records user attribution without changing tasks or captures, and can be reversed only by an explicit reopen from the coordinating agent (#181).
- Open **Activity** below the tasks in a plan's List to page through recorded updates, see who reported or relayed them, and read the task IDs they named. User cancellations are shown separately; History and review markers are unchanged (#187).

### Changed

- Updated the rendered browser drivers for previews, language and reading, change digests, and cleanup to follow the current interface. Added rendered coverage for bulk selection across search pages and cleanup results with skipped and unconfirmed plans (#189).
- Added a separate weekly and manually triggered CI workflow for rendered Chromium checks against `dev` by default. The schedule starts once the workflow reaches `main`; it does not run on pushes or pull requests (#190).
- The native companion fixture and real-host release journeys use current Setup routes and interface controls, and establish the package fingerprint before the integrity test edits installed files. Test-only; no product behavior changes (#199).

### Fixed

- Fresh unconfigured managed Setup status exposes the recommended private folder as the read-only `delivery.defaultStoreRoot` field. The guest shows the default without prefilling it, explains absolute custom paths, and provides guidance for relative paths and folder refusals; store admission and writes are unchanged (#206, fixes #204).
- Completed format-3 Setup status with a matching selected binding ignores only the historical device number when checking the store folder and database; inode, birth time, Store ID, source, schema and the other checks remain in force. No journal is rewritten, and Resume, inspection and removal receipts stay strict. A Setup refusal now points to Setup instead of saying Progress is not responding (#195, fixes #191).
- The board shows one empty message with **Show all plans** when the quiet filter hides every plan; other empty states are unchanged (#182).
- The composer mention resolver counts the stored user-cancel marker as a non-report revision while still refusing unexplained contribution gaps (#213).
- When Setup finishes but can't read the progress folder's current status, the finished card explains why recording isn't confirmed and keeps **Check status** available (#183).
- The board keeps bulk cleanup results visible through the refresh of search results or a list with quiet plans hidden. Counting, receipt validation and Undo are unchanged (#184).
- **View current task** in a History change digest switches to List and focuses the task even when the plan list hasn't changed; its filter-clear note appears once (#185, #197).
- The companion stops replaying stale assignment notes after a complete, verified read confirms that a sub-agent has no assignments left after unlink or deletion. It replaces the latest visible stale note with a neutral notice; failed or incomplete reads retire nothing (#186).
- Setup can show **Continue** after an interrupted first save that left both the published record and its verified temporary name. Status does not write; an explicit matching request removes only the verified temporary name. Unmarked folders and ambiguous leftovers still require manual attention (#188).
- The first managed journal save keeps its exclusive staging descriptor open and verifies device and inode identity through its own write, link and cleanup. Where `statx` is unavailable and Node reports the changing `ctime` as birth time, the save no longer refuses itself and leaves a staging file behind; read-only recovery validation is unchanged (#209).
- Setup leads with recording status, recovery guidance and the applicable action; technical explanations move into a collapsed **Details** section. Actions, diagnostics and consent are unchanged (#198).
- A `managed-step-port-busy` refusal on a panel GET shows **Progress is busy** rather than **Progress is not responding**; other unavailable responses and the retry cadence are unchanged (#200).
- Setup actions wait for the same panel's pending status read, while passive status reads defer during an action. Requests from another panel or process still meet the worker fence (#201).
- The rail and board keep More and its Language submenu open across panel repaints, preserving focus where possible; normal dismissal and context-change behavior remain (#202).

## [1.5.2] - 2026-11-19

Cleanup follow-ups from the 1.5.1 review and a companion system prompt section that stays identical across requests, so it no longer defeats a provider's prompt cache. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Changed

- Windows relies on the user profile's default per-user permissions. Windows no longer queries, applies or repairs ACLs, and no longer refuses a root for its owner, its permissions or the permissions of an ancestor, so a store or custom root in a folder other users can write to is accepted (stated in `docs/setup.md`). Windows keeps drive-qualified path syntax, canonical path, symbolic link and junction refusal, hard-link refusal for owned state files, content-ownership markers, hashes and schema validation; Linux and macOS uid and mode checks are unchanged, and existing installs whose roots carry private ACLs keep working with those ACLs untouched. The per-request spawn ceiling, the helper cold-start budgets and the PowerShell mutex barrier are removed; steps reserve a fixed 2.5 s of time headroom instead of spawn-count reservations, and the work and response deadlines, writer slots and fresh validation of every mutation stay. `accounting.securitySpawns` stays on the wire as a constant 0, and the retired diagnostic codes are still accepted but no longer produced (#175, reported in #172).
- The companion's system prompt section holds only the fixed activation guidance and is byte-identical on every request where it is present. The one-request hint after a dispatch or plan write, the sub-agent resume capsule and the delegation refusal note keep their text and eligibility but are delivered after the cacheable prefix: as a text part after a user message, or at the end of the last tool result of a tool message, never on the Code Mode `execute` wrapper's result or a non-text result, and otherwise on the next request with a valid carrier. A delivered note stays in the same place on later requests built from the same history, keyed per session and bounded to 128 sessions, 256 carriers and 128 KiB of note text per session; notes due together are joined in a fixed order, a capsule or refusal is delivered again when its text changed or its last carrier is gone, and one fixed line clears a refusal that no longer applies. Every path that removes the section removes the added notes. Providers that drop plugin system sections now also receive these notes. Cache hit rates were not measured; tests assert the byte-for-byte prefix (#165, #167; reported in #161).
- Companion inline and packaged guidance tells an agent to clear a task's dependency block against the plan's current prerequisites, read before a handoff and when a prerequisite finishes: a prerequisite the plan no longer lists no longer holds the task, and a skipped prerequisite that is still listed counts as unfinished. Decision, review and external blockers are left alone, and the guidance stays advisory (#162).
- Coordinator refusal guidance validates a pending or reserved delegation receipt against its dispatch and declared tasks before inferring that cleanup retired it, and reports incomplete guidance when the check fails. Cancellation receipts, bound receipts and the explicit-link recovery are read as before (#162).
- `docs/ui.md` and `docs/contracts.md` state when chosen plans are checked by `/v1/search-state` point lookup, when loaded rows or a list scan are used instead, and which revision a retry compares against (#162).
- The large-library gate bounds each timed window by request and reply offsets read in the browser evaluation that starts and stops it, counts cadence, list starts and both inbox forms by the requests sent inside it, and shows run reads per window as an informational row. It records how an artifact attributed its traffic, compares the list-carried inbox form on its own, and reports a budget it cannot compare as unverified with exit status 2 instead of passing it. QA tooling only; no shipped behaviour changes (#166).
- The `release-1-5-2` OpenSpec change records the proposal, design and tasks (#160). The 1.5.0, 1.5.1 and 1.5.2 changes are archived in that order with their task lists reconciled, the 1.5.1 deltas corrected to keep the scenario names and requirement lengths the specs hold, and a Purpose written for each of the ten capabilities the first two archives created; the third creates none. The `windows-default-permissions` change (#175) is archived after them and creates none either.
- Portable tests run faster, locally and in CI, with no test removed or relaxed. The serial backend group that takes Setup coordination ports runs beside a second lane (both typechecks, the parallel backend group, and the browser-model and automation tests) instead of before them, in one `--test-concurrency=1` invocation that nothing else joins; the second lane has its worker count capped at cores minus two and runs under `nice`. With `CP_BUILT_SERVICE=1`, the one file that takes ports moves into the serial group. New `bun run test:fast` (everything except the serial port-bound group) and `bun run test:all` (everything portable CI tests except packaging and the rebuild comparison) share one plan with CI through a POSIX-first runner whose stop path on Windows is best effort and was not run there. Node's compile cache, emptied at the start of each run, serves every step. The Linux jobs install the ZIP tools only when the image lacks them, and the Windows job starts its two native test files as two processes at once. The Linux test step fell from about 305 s to about 150 to 230 s in CI (#170).

### Fixed

- On Windows the companion no longer blocks OpenCode's event loop while loading, running tool hooks or answering status polls. Every ownership, privacy and ancestor check started Windows PowerShell synchronously (1 to 2.4 s each): about 10 to 20 times while loading, once per tool hook and twice per status inspection, which stalled OpenCode for 28 to 43 s, so its model catalogue request timed out and `/api/provider` answered 503. No product code now starts a child process, on any platform; the fix removes the Windows ACL queries from the companion, service and setup (#175, reported in #172).
- Tidy and Select all result lines separate plans that were skipped (refused as changed, closed, reused or not found, store busy, left out of the view or never sent after Stop) from plans whose request got no valid answer and may have been applied, in English, Russian and Simplified Chinese with plural rules. Undo still restores only validated receipts; Try again recounts skipped and unconfirmed plans together, or sends the restore again for the remainder after a partial Undo (#163).
- A bulk run that ends after an account, store or binding change the frame observed, including a switch away and back, no longer resets caches, changes the selection, closes the opened plan or shows a result on the board then shown; a validated Delete receipt still removes the review marker of the account and store the run started in. The busy state belongs to the request that set it, so an observed switch releases it and a late answer cannot complete, release or reset a newer run. Cleanup controls follow the latest health reply the controller accepted, whichever remembered list is shown, and a failed list read applies its health facts in both directions (#164).
- A count that finishes in the background, a run's progress and the end of a run with its result line repaint as background data and wait while a control is held, so a press on Stop or a click on another control is not lost; a refresh no longer expires a result that has not been painted yet. A deferred cleanup focus move is decided when it is applied and dropped if focus has moved to another control (#168).
- Tidy and Select all counts taken from a plan list read in more than one page say that plans may have been missed, on the count line and on the deletion step; a single-page list and rows chosen one by one stay exact, and Try again stays exact only when it found every plan it names. A search freshness reply certifies only the result page it was asked about by number, and only when it covered every plan that page shows; a page opened by Load more starts unchecked; a cleanup in the frame retires freshness replies in flight; and a plan a reply shows gone leaves the selection whichever page is shown. Under Select all, a plan taken out by a receipt or a reply carries the cleanup generation that took it out, so a plan restored elsewhere is counted again while a deselected plan stays out until its row is clicked or Select all is pressed again (#169).

## [1.5.1] - 2026-11-18

Full-page responsiveness with large libraries, visible Tidy and multi-select cleanup, and map and count fixes. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- Full-page Tidy archives or permanently deletes closed plans, including failed plans, matching the current search and filters. Identity scans include unloaded matches and stop at 2,000 plans or 40 request windows per explicit scan; Check more continues a stopped scan, and confirmations cover at most 1,000 targets. Runs use sequential revision- and generation-checked requests, Stop and receipt-bound archive Undo; the old More-menu bulk entry is removed (#148, #149).
- Full-page multi-select supports individual rows and all matching plans, with Archive/Delete in Current plans and Restore/Delete in Archived plans. In-progress cleanup has a warning and requires `planCleanupActive:1`; selection changes retire confirmations, and scope changes, including changes to effective normalized location filters, clear selection (#149).
- The service advertises `planCleanupActive:1` and accepts literal `active: true` only for in-progress Archive/Delete, with the acknowledgement included in request identity. Restore preserves lifecycle and refuses that field. Archived plans refuse all reports before receipt replay; archiving retires pending delegation intents atomically. A 1.5.0 service cannot restore archived in-progress plans; restore them before rollback if they must remain reportable (#144).

### Changed

- Full-page derivation uses frame-scoped session/project indexes, cached board scope and selection, on-demand filter options and one-pass Needs you row badges, without changing refresh routes or read budgets. In a synthetic 511-plan library, median cold selection fell from 6,010 ms to 188 ms and drag/wheel-pan p99 frame gaps from 1,000 ms to 16.8 ms (#147).
- Desktop rail maps grow with content from 320 px up to 60% of rail height; coarse-pointer maps retain their 300 px cap. Focus current work returns beside Fit, and map help is shortened in English, Russian and Simplified Chinese (#146).
- Companion inline and packaged guidance tells agents not to retry or recreate plans the user archived or deleted unless explicitly asked; ordinary continuation of agent-finished plans remains supported. Guidance is advisory and does not change tool validation (#143).
- Tidy and Select all bind counts, confirmations and per-request checks to the effective board scope, including the fallback to All when a saved project or worktree filter has no loaded plans. A refresh that changes the displayed scope retires an open confirmation; a started run keeps its confirmed filters and rechecks each plan before sending. Losing cleanup support also retires confirmations; a finished result stays visible, but Undo needs that support. Browse scans place plans by recorded directory, and receipt-confirmed plans leave a selection. Counts read each later page one row early and fail rather than skip plans when offsets shift, or say plans may have been missed. In searched or truncated scopes on a service advertising `planTaskSearch`, explicitly chosen plans and Try again use `/v1/search-state` point lookups (at most 50 keys per request), while complete browse lists use loaded rows; more-match wording needs a confirmed further match (#155).
- Map arrows from a working prerequisite into a working dependent show beads, with arrows into done or skipped tasks plain and all motion bounds unchanged. Focus current work with no target announces the Fit all overview (#158, #156).
- Companion guidance tells agents to mark a working task blocked with a `dependency` blocker, or set it back to pending if none of its own work was done, when work moves back to its prerequisites; existing blockers are left alone and the task is cleared once those prerequisites are done again (#158). The reopen stop-reporting advice applies to `closed` and `not-found` only; `conflict` and `stage-incomplete` are recoverable (#154).
- The `release-1-5-1` OpenSpec change records the proposal and ordered implementation tasks (#142).

### Fixed

- Full-page browse-list scroll containers and row listboxes survive background updates, preserving native scrollbar dragging (#147).
- Zero counts no longer carry `+`; positive Needs you counts retain it only while that count may be incomplete, and unrelated history coverage no longer qualifies current sub-agent counts. Accessible names match visible counts (#145, #147). Board rows show an exact Needs you count only from a fresh read, and a truncated run traversal qualifies Running and Waiting separately from history-only gaps (#153).
- Restoring an archived in-progress plan shows its retired delegation intents as `retired`/`closed` in `/v1/plan?delegationIntent=1` and coordinator guidance. Unlinked dispatch ignores archived plans when finding its visible active plan, and the companion refuses a report to an archived plan before asking for document read permission (#154).
- The large-library gate and map QA driver check idle polling against the refresh cadence, count inbox reads in both request forms and follow the compact map help (#156).

## [1.5.0] - 2026-11-17

Simple-by-default progress surfaces, session-scoped Needs you and source-only development builds. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- Tidy bulk-archives up to 50 finished or cancelled plans from the current surface list, with confirmation, sequential revision-checked requests and receipt-bound Undo. Failed and active plans are excluded; no delete route is used (#130).
- Needs you offers in-place details, Open session, Copy reply and device-local Hide with Undo. It defaults to the selected session's plans, offers other-plan navigation and shares counts with board rows and Work Status (#131).

### Changed

- Needs you includes decision/review details only when reported by the plan's top-level main session. Unknown or sub-agent main sessions are excluded without rewriting stored reports or hiding task blockers; reads add an optional main-session fact (#127).
- Rail and board use one More menu, in-place panels with Back, and Troubleshooting with Advanced details (#126). Plans open on a measured, readable map focused on current work when fit-all would be too small; Map | List, help, filters and cards are simplified (#133).
- One dismissible incomplete-counts indicator replaces coverage notices; affected counts retain `+`, with reasons and limits in Advanced details and the support summary (#135).
- Work Status uses a five-line layout with scoped activity counts, compact read failures and no task or sub-agent roster (#136).
- Fresh Setup groups existing resumable steps into four display steps without changing consent, routes or the journal; technical facts move into one disclosure (#125, #137).
- Plain-language English, Russian and Simplified Chinese copy covers default surfaces and accessible names; complete search results are announced once, with technical limits retained in Advanced details (#137). Possibly-low counts and waits use a trailing `+` instead of "at least", Needs you details read "Why" and "Asks you to", and a guard keeps "at least" out of default-state text (#140).
- Companion guidance leads with a plan-mirroring checklist and survives system-text-dropping providers through bounded tool descriptions and advisory notes on eligible direct tool results. Plan recognition covers OpenSpec change files and host-listed sibling worktrees; hints remain observational, not automatic reports (#128).
- Nine generated runtime outputs are no longer tracked on `dev`. Source checks build before tests and verify reproducibility; local promotion creates a two-parent commit containing accepted source plus built outputs for `main`, with strict distribution parity. `#dev` is no longer an installable Git ref (#132).
- Documentation-only PRs skip inapplicable CI and CodeQL checks (#124). Windows selection skips interface-only PRs and reserves slow released-migration and delayed-fresh journeys for promotion, `main`, weekly and manual runs; publication still requires full Windows checks (#134).
- The `release-1-5-0` OpenSpec change records the proposal, implementation and deferred acceptance (#123).

### Fixed

- Cancelled and failed plans support individual archive, restore and permanent deletion with the existing revision and confirmation checks; restoring preserves the lifecycle outcome (#122).
- Closing Setup retires its step presentation without cancelling an in-flight request; same-reading capture changes keep Setup open (#129).
- History loads the newest 250 revisions within its existing five-page budget and displays newest first, checking a contiguous tail before claiming success. The history route and cursor remain unchanged (#138).

## [1.4.1] - 2026-11-16

Short-step fresh Windows setup and clearer visibility for running sub-agents. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Fixed

- Fresh Windows setup uses bounded Setup-driven steps with progress and pause/resume, avoiding one long request that can exceed OpenChamber's 20-second limit on slow PowerShell. The old single-request routes refuse on Windows and remain available on Linux/macOS (#117).
- A sub-agent recorded as Running shows "not seen in OpenChamber now" only when OpenChamber's session list is complete and does not contain that session; the saved running state is unchanged (#118).

### Changed

- Reusable real-host release journeys provide test-only release verification, with no user-visible behavior change (#116).

## [1.4.0] - 2026-11-15

Windows startup and stepwise legacy migration, a source-wide Needs you inbox, and phone-ready progress surfaces. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- A bounded, read-only Needs you inbox across active plans in the verified source, with decision/review blockers, separate Also blocked entries, explicit coverage and task navigation (#102).
- Simplified Chinese interface and progress summaries alongside English and Russian; recorded user text is not translated (#108).
- Optional final task changes in `finish`, committed atomically with the plan outcome and normal revision/replay validation (#105).

### Changed

- Phone rail/board layouts, safe-area and keyboard accommodation, coarse-pointer controls and tap/pan/pinch dependency-map navigation (#104). Rail and board mobile contributions are enabled so they appear in OpenChamber on phones (#112); owner-operated physical-phone acceptance is deferred to the live release, not claimed from emulation.
- Pending delegations survive unrelated task reports only with complete bounded evidence; relevant changes still refuse binding. Combined handoff reports support other worktrees (#103).
- Waiting delegations show “Next sub-agent will take this”; identifiable refusal reasons are exposed without granting authority or changing task status (#107).
- Handoff receipt lookups use a transactionally installed `(source, oid)` index without changing logical schema or replay semantics (#106).
- CI runs on every pull request, retaining the existing duplicate-run gate for same-repository main/dev heads (#110).
- Setup, reporting and compatibility documentation is refreshed (#100). A lifecycle regression covers capture-enable refusal during unfinished migration (#111).
- The `release-1-4-0` OpenSpec change is archived into the capability specs, with deferred acceptance and follow-up work recorded separately.

### Fixed

- Windows cold service health avoids blocking security discovery; legacy migration runs through bounded, freshly validated Setup steps with durable pause/resume, honest capture state and precise diagnostics (#101, fixes #99). Fresh configuration remains on the older synchronous path; moving it to the step engine is follow-up work.
- Concurrent identical Setup reads share one in-flight status run, deadline and spawn budget; starting-phase admission tolerates only the transient unsettled response before its single health reread, avoiding a startup 503 without weakening mutation overlap refusal (#113).

## [1.3.0] - 2026-11-14

Progress reported by the sub-agents doing the work, and a direct way to open a session's progress. The minimum host remains OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- Verified, assigned sub-agents can report their own task statuses after their dispatch is bound to the plan. Direct reports retain the child's attribution in the rail and dependency map (#95).
  - Eligible post-binding contexts receive a bounded assigned-task brief. A first turn before binding does not gain reporting authority.
  - An optional `handoff.taskUpdate` combines the final handoff claim and explicit assigned-task changes atomically, with revision conflicts and replay checks preserved. A bare handoff remains claim-only; coordinators still own plan structure and finish.
- The **Open Agent Progress** session action opens the existing panel for the clicked session. **Show current session** explicitly resets its frame-local pinned scope, including when the target is unavailable (#95).
  - OpenChamber 2.7.1 retains the action item on close/reopen. After a reset, an identical action for the same session cannot be distinguished from a replay; select a different session's action first, then the original, or reload OpenChamber. See [the upstream issue](https://github.com/openchamber/openchamber/issues/6938).
- The `subagent-reporting-sessions` OpenSpec change is archived into the `session-progress-context` and `subagent-task-reporting` capability specs.

### Changed

- The advisory dispatch hint now tells coordinators to start a plan if none mirrors the work yet and to declare task assignments before the next dispatch. It remains advice only (#96).

### Fixed

- A refused `change` naming a group or unknown item now returns a recovery hint: `change` updates existing task IDs only; set group status or change structure with `revise` (#94).
- The expanded Sessions panel has one heading rather than a duplicate heading, without removing participant or host-context details (#95).

## [1.2.0] - 2026-11-14

Capture that comes with the extension, and progress you can hand to the agent. The minimum host is now OpenChamber 2.7.1. Protocol and schema stay at 2.

### Added

- The companion ships through OpenChamber's `contributes.opencodePlugin` and loads into the OpenCode the host manages (#89).
  - The service and the companion share one private binding in a dedicated folder under the canonical OpenCode data root derived from `XDG_DATA_HOME`. It is created only through explicit, confirmed `/v1/setup/managed-*` configuration, with no scanning, fallback roots or auto-adoption. `AGENT_PROGRESS_BINDING` no longer selects a production binding.
  - The companion stays dormant until it is configured, and retires synchronously on disable, removal or a binding change. Background sub-agent recovery is fenced as well.
  - A one-click, confirmed migration moves a validated legacy Setup install through remove-capture, keeping history. An interrupted removal remains a capture-off conflict, and a crash-retained configuration lock stays busy until it is cleared by hand.
  - Integrity is a warning only. The service records the expected companion fingerprint for each source in a private sidecar, and status reports `matching`, `different`, `not-observed` or `unknown`.
- An **Agent progress** `@` mention section, through `contributes.mentions`, `POST /mentions/search` and `POST /mentions/resolve`, plus the ready-health capability `planComposerHandoff:1` (#88).
  - Search returns at most 20 source-qualified rows, ranked by locality and lifecycle, within bounded work and input budgets.
  - Resolve returns a deterministic English summary of complete matching detail, capped at 16,000 characters with an explicit omitted-task count. Archived or deleted plans refuse.
- Background session actions **Insert handoff** and **Insert progress update** (`background.entry`, `mode: "background"`). They append the clicked session's bounded summary to the active chat through `host.compose`. The plan is the saved rail choice, otherwise the automatic featured plan, and other plans are counted. There is no message permission, polling or sending (#88).
- One shared, bounded summary builder in `shared/summary.ts` for previews, mentions and session actions (#88).
- English and Russian interface language selection: follow OpenChamber, English or Russian, kept in one shared device preference. The rail and board offer it, and Work Status follows. Recorded user text is never translated (#85).
- A `contributes.tools` entry for the exact `agent_progress_report` tool, with a neutral name, a checklist icon and `text` output. There is no subtitle, because receipts cannot distinguish effective from no-effect calls (#90).

### Changed

- `engines.openchamber` is now `>=2.7.1`. Older hosts refuse installation with their normal version message (#88).
- Setup's global install is no longer the normal path. Setup refuses to update a pre-change legacy loader and points to the migration instead (#89).
- Reporting health separates configuration, capture, loaded-companion observation and report freshness for managed delivery (#89).
- Updates rely on OpenChamber's native extension updates (#91).
  - The extension's official-version notice and its GitHub metadata check are removed, along with the extension's only network call.
  - `/v1/extension-update` remains for at least one release. It returns a fixed, network-free `unknown`/`unavailable` reply in the old shape, so older guests keep working.
- Restart guidance separates plugin add/remove/toggle under a caller-owned `OPENCODE_CONFIG`, which needs a restart, from updates to an installed extension, which may be picked up without one (#91).
- CI skips the pull-request run when the head is this repository's own `main` or `dev`, because the push run already checks that commit. Branch names are matched case-sensitively (#87).
- The 1.2.0 OpenSpec changes are archived into the capability specs: `plan-composer-handoff`, `managed-companion-delivery`, `native-extension-updates` and `report-tool-presentation`.

### Fixed

- Mention queries are bounded by their length rather than by the search token limit. A mention resolve takes the current store for each page, so a concurrent request reopening the store no longer breaks it (#88).
- A second managed scope that shares a store can configure and migrate, and capture can be switched off during a legacy conflict. Operational failures stay distinct from ownership conflicts (#89).
- The last open code-sanitization alert in a browser test driver is fixed at its cause with `javascriptLiteral` (#87).
- The native activity regression is refreshed for folded finished records and OpenChamber 2.7's extension-page menu. The post-release 1.1.1 native, versioned desktop companion-upgrade and extracted-host folder/ZIP installer checks are recorded on OpenCode 2.2.7 (#83).

## [1.1.1] - 2026-11-10

A roomier dependency map and quieter sub-agent warnings. Run storage moves to format 2; see Changed for the one-way upgrade.

Version 1.1.0 reached `main` without a tag or release, because the publisher could not read a compiled entry larger than 1 MiB from Git history. 1.1.1 is the same set of changes with that fixed, and is the first published release after 1.0.0.

### Added

- Dependency map arrows show the reported state of a dependency in the rail and on the board: travelling beads on an arrow from a prerequisite reported working, and a static warning-coloured line with a stop bar from an explicitly blocked one. Motion stops with capture off, a hidden frame, reduced motion, more than 300 arrows, more than 24 moving arrows or zoom below 50%. This replaces the map's earlier no-animation contract (#73).
- Sub-agent recording gaps are dated. The run store records when a gap was last detected; a gap under 24 hours old and not dismissed raises attention, and **Dismiss warning** quiets it for the whole store through `POST /v1/subagent-runs/dismiss-loss`, fenced by the detection sequence so a newer gap is never dismissed unseen. Reads add `capture.lossNotice` without changing protocol or schema versions (#70).
- A **Partial** cue beside the Sub-agents counts on the rail and board holds the routine coverage notes and the Load more history action in an inline disclosure. Notes about something unavailable or failing right now stay visible lines; Work Status keeps its single short line (#69).
- The dependency map's selection clears with a background click or Escape while keeping the panned view (#61), and its keys, definitions and qualifications sit in a collapsible **Map help** disclosure (#63).
- Curated, named GitHub releases: the publisher reads `release-notes/<version>.md` at the release commit, names the release `Agent Progress v<version>: <headline>` and uses only those notes, with editorial outside-contributor thanks and first-time contributor listings instead of a generated per-PR list. Portable CI requires the file when a change raises the package version; a separate non-blocking credit reminder assists the preparer and reviewer.
- Change proposals under `openspec/`, with the first capability spec, `subagent-loss-notices`. The guides in `docs/` remain the contract of record.
- A native rehearsal test of the 1.0.0 upgrade, reload and rollback on an isolated OpenCode runtime, a test that upgrades a store created by the released 1.0.0, and a recorded desktop rehearsal on an isolated OpenChamber 2.7.0 host (#72, #74).

### Changed

- **Run storage format 2, a one-way upgrade.** Companion activation migrates the store in one transaction; reads never migrate. An existing recording gap becomes undated. Older run-aware versions refuse the upgraded store, and an already-running older companion must be reloaded. `docs/setup.md` and `docs/compatibility.md` describe the boundary (#70).
- The fullscreen board uses up to 2400 px. On a wide board the Selected task inspector is a panel over the map's right edge shown only while a task is selected, selection keeps the card visible, and Fit all stops at 100% (#68).
- The segmented progress bar follows the look of the host kit's progress bar: a slimmer track, pill-shaped segments, and a success-coloured count with a done mark when every task is done and none are skipped (#67).
- The recording-gap note reads "Some run information wasn't recorded.", because the flag is also set for bounded payloads, capacity limits and dropped claims.
- Long featured-plan titles in Work Status wrap to the available width, with the picker below when needed (#62).
- The extension SDK pin is 2.7.0, and native runtime tests accept later Node 24.x and OpenCode 2.x releases (#64, #65). CI also runs on the newest Node 24, runs the SDK guest check and cancels superseded runs (#66).

### Fixed

- Release publication reads compiled entries from Git history in full. The eligibility check used Node's default 1 MiB child-output buffer, which the service entry now exceeds, so the 1.1.0 promotion was refused as unavailable history and nothing was published.
- A store whose run storage format is newer than the installed version supports is reported as incompatible ("Progress data needs an update") with setup reachable, not as a service that may still be starting. Run storage is classified read-only on admission; a companion install or update against an unsupported store is refused before anything changes, and the capture-disabling fallback checks and writes in one transaction (#75).
- The older activation-only format-1 run storage no longer fails the health check; it is admitted so its companion can be updated and migrate it (#75).
- Keyboard focus moves to the surviving cue or the Sub-agents heading when a background update removes a focused coverage control (#69).

## [1.0.0] - 2026-11-06

The first major release: a calmer, at-a-glance progress experience with an interactive dependency map.

### Added

- An interactive dependency map of the selected plan, in two places: a fourth **Map** tab in the fullscreen board's plan detail, and a **Plan view: List / Map** switch in the right rail. Both show the same full map: task cards with recorded prerequisite → dependent arrows, reported status in words and shapes, Ready and Unlocks next guidance for active plans (from recorded prerequisites only, never permission to start), Show all / Unfinished and group filters, pan, zoom, Fit all and Focus current work, keyboard navigation with one Tab stop, an inspector for each task's prerequisites, dependents, blocker and verified assignment, and a View as list action that reveals the selected task in the ordinary list. A task you reveal or select in the list opens selected in the map. New supported readings default to Map when complete detail records a task-to-task prerequisite, otherwise List/Progress. Pending detail shows a placeholder; failure shows its error and Retry. An explicit view choice wins for that reading, resetting on plan/scope/authority changes. Nothing about the map is stored, and graph data is read only while a Map view is shown. Older services default to List/Progress; explicitly opening Map shows an unavailable note and the lists keep working.
- The host can't open the fullscreen board from the rail, so the rail hosts the map itself; nothing opens, links or synchronizes between the two. The narrow Work Status sidebar has no map.

### Changed

- Work Status in the sidebar is compact. The featured plan's title is its picker. A bar and "3/8" sit with in-progress, needs-you, ready and waiting counts. Next come the first blocked and first working task, one line for age and live state, and "+N more plans", which opens the picker. Running sub-agents get one line each, with other records folded. Capture-off, stale and incomplete-data warnings stay visible, titles wrap instead of truncating, and it fits a 190 px sidebar.
- The fullscreen board is quieter. One bar holds Current plans, Archived plans, the search field and a **Filters** button. Plan and task status, source, project, worktree and session, the search help and scope, and Search open from Filters, while warnings, chips and the not-yet-searched notice stay visible. Plans are listed by project as compact rows with a status mark, done/total and a small bar. Each project's finished and cancelled plans fold into one **Finished · N** row, while failed plans stay in view. Search still finds folded plans, and Archived plans shows everything.
- The right rail and the board's Progress tab tell one calm progress story. One header has the plan title, which is the plan picker in the rail, and a ⋯ menu. Done/total sits beside the bar, and state chips act as both legend and filter. Every task appears once, grouped Now → Needs you → Up next, with Done and Skipped folded. A task's details open in its row: reason, next step and wait for a blocker, recorded prerequisites, what it unlocks, assignee, who reported it, and a Copy details preview. Copy progress update, Copy handoff, Task view options (Show all/Unfinished, participant, attention or plan order, expand/collapse, jumps), Plan document, Sessions and Details move into ⋯. Generic explanations sit behind ⓘ; stale, capture-off and incomplete-data warnings stay visible. Blocked tasks stay listed while you filter, counted apart from matches. Sessions are one compact row, and sub-agents show running ones on one line each with every other record folded. Ordinary links no longer use the orange accent.
- Task status marks are now crisp shapes drawn from the host theme's colours, one distinct shape per status, also in high-contrast (forced colours) mode, where the progress bar's segments now stay distinguishable too. The progress legend pairs each count with its mark. A working task's mark is announced as "Reported working". The map's Unlocks next highlight is neutral, so orange stays reserved for blocked tasks, primary actions and focus. Counts, layout and wording are otherwise unchanged.
- The README is rewritten for v1: a short, visual introduction to what Agent Progress does, with the technical detail kept in the guides under `docs/`.

### Fixed

- Rail Map → List handoffs now let Orca announce the selected task's native name before subsequent navigation and quiet repaints. All six isolated Orca speech-text scenarios pass; this is not human-listener acceptance or certification for other screen readers.
- Task-copy feedback belongs to the displayed text and never steals focus on completion. Task-parent summaries retain descendant progress, unreadable blocker details stay visibly qualified while collapsed, and roster explanations retire with their reading. Pressed controls retain native click delivery across background updates, including cancellation when released outside the guest frame.

## [0.7.0] - 2026-11-04

### Added

- A whole-plan graph read: `GET /v1/plan-graph` (advertised as `planGraph:1`) returns each item's id, kind, status, parent and recorded dependencies for the entire plan at one committed revision, produced inside a single transaction — never a mix across revisions — under the existing response ceiling. Older services report the read as unavailable and receive zero requests (#39).
- One shared, tested dependency derivation now owns dependency-derived facts: the existing readiness grouping with unchanged semantics, direct unlocks-next (a task's only distinct unfinished recorded prerequisite), longest-path depth and bounded upstream/downstream closures. The ready view delegates to it with identical behavior; future whole-plan consumers derive from the same module (#40).
- A deterministic large-plan dependency fixture (1,000 items, 2,000 dependency links, seeded status mix) loadable through real report operations into disposable stores, with a reusable status/structural replay sequence and recorded responsiveness baselines, for future performance and layout-stability QA (#41).
- CI safeguards for the public repository: full-history secrets scanning on every push and pull request to `main`/`dev` plus a weekly re-scan (checksum-verified Gitleaks CLI, including merge-commit resolutions), CodeQL analysis for JavaScript/TypeScript, and weekly Dependabot updates for GitHub Actions versions (#43).

### Changed

- History prerequisite wording distinguishes recorded information from the absence of prerequisites: `Recorded prerequisites: …` versus `No prerequisites recorded.`, with explicit Before/After phrasing on changes; unrecorded no longer reads as "requires none" (#37).
- Keyboard and focus behavior across the rail, page and Work Status: controls that remove themselves after acting (clear task filters, retry banners, search actions) hand focus to their owning section heading with a short one-shot notice; the setup confirmation returns focus to its opener like the cleanup confirmation; focus rings are visible on the plan listboxes, detail tabs, SDK buttons and the rail picker in both themes; a pending focus hand-off is cancelled when the store or binding changes, so background reads and stale actions never focus or announce in another store; the reading-position guarantee is documented with its physical bound (the page's maximum scroll) (#42).
- Report guidance asks agents to record task dependencies so readiness reflects real prerequisites (#36), and reminds them to include `op` in every report call and to resend the same call with `op` when a host rejects it with `op: Missing key` (some models occasionally omit the key).
- The durable contracts now define item identity and structural revisions: retained, removed and reused IDs, and `structuralRevision` as a count of structural report operations rather than a topology fingerprint (#38). The native task-capture runtime limitation is recorded (#35).

## [0.6.1] - 2026-11-02

### Fixed

- Stopping the progress service showed the permission banner ("Progress needs permission") on the first failed refresh before later polls on the same outage switched to "Progress service is not responding". A service outage now reads as not responding throughout; permission guidance is reserved for a genuinely missing grant, and reporting-health service facts classify it the same way.
- A configured progress store that could not be opened (corrupt, incompatible, busy or unreadable) failed service startup, so the host reported the extension's service as failed and the panel could only show "Progress service is not responding". The service now stays ready with an explicit not-ready health state and fixed diagnostics; store routes answer their documented fixed 503 codes, the damaged store state is reachable in the UI, store bytes are left untouched, and reads recover in place once the file is restored.

## [0.6.0] - 2026-10-31

### Added

- Durable sub-agent run records: the companion keeps a bounded record of each sub-agent dispatch (parent, child, agent type, dispatch description and times) and takes each run's outcome from host execution events — succeeded, failed with an error type, or interrupted with a reason — including background sub-agents that finish after their call returns. Prompts, outputs and transcripts are never stored (#31).
- Automatic plan association for sub-agents dispatched by a session with exactly one open plan, or by a delegation that names the plan. Association never assigns tasks or grants reporting authority (#31).
- An optional `handoff` report action that lets a sub-agent leave one short line and a claimed outcome (done, partial or blocked), shown as a claim rather than as task progress (#31).
- One-time, metadata-only history recovery for sub-agents that finished before capture, with a bounded automatic retry and a manual Retry history action (#31).
- Authenticated, side-effect-free `GET /v1/subagent-runs` and `POST /v1/subagent-runs/reconcile` service endpoints (#31).

### Changed

- The sub-agent section in the rail, Work Status and page now shows three separate layers per sub-agent — Ran (host fact), Claimed (the sub-agent's report) and Accepted (the plan's reported task status) — so a finished run is never presented as a completed task (#31).
- Only running, waiting-on-you and task-linked sub-agents are listed individually; the rest are summarised as counts with an expandable, pageable history, replacing the 128-row list and its routine incomplete-list warning (#31).
- Sub-agent times now come from recorded activity rather than the moment the view refreshed (#31).
- The sub-agent section is hidden entirely when no plan is in scope, including inside child sessions (#31).
- `delegate` now records a durable intent for the session's next sub-agent dispatch instead of a five-minute in-memory declaration; explicit `link` is unchanged (#31).
- Passive capture now covers sub-agent run state only; task progress still changes only through explicit reports (#31).

### Fixed

- Sub-agents that had finished showed as "Idle" and then "Unknown now", and genuinely running sub-agents decayed to unknown after about a minute; running sub-agents now stay Running until host evidence changes them (#31).
- The Work Status card could stay collapsed when the host dropped a height request; it now re-sends its height a bounded number of times (#31).

## [0.5.0] - 2026-10-30

### Added

- A Needs-you view that surfaces reported blockers and plan-specific items needing attention (#22).
- A bounded progress resume pointer delivered after session compaction, so plan state can be recovered without re-deriving it from history (#23).
- Native sub-agent activity display, with observed sub-agents shown and declared delegations bound to verified child sessions (#24).
- Explicit milestone reporting guidance on every guidance surface — including the report tool description, the only surface description-only (MCP) clients see — stating that tracker updates are not progress reports and naming PLAN_READY handoff, review approval, owner approval and actual work start as reporting boundaries; a delegated child's canonical plan write now also reminds its verified direct parent (#27).
- Conditional, fail-closed advisory hints when a dispatch or a tracker update is observed, coalesced into a single reminder per context (#28).

### Fixed

- Progress resume pointer delivery on OpenCode 2.2.2 hosts: compaction events are correlated independently of delivery ordering, restoring the pointer after real compactions (#25).
- Native verification truthfulness on current hosts: the builtin harness waits for assignment readiness before snapshotting and interacts only with genuinely actionable elements (#26).

### Development

- The native test host was re-pinned from OpenCode 2.1.4 (no longer obtainable from any public source) to 2.2.2, with archive provenance and mutability caveats recorded; the full validation aggregate now runs against the current host (#27).

## [0.4.0] - 2026-10-28

### Added

- Previewable progress updates and handoff summaries with explicit copy, privacy controls and freshness checks (#11).
- Since-last-reviewed plan change digests in the board History tab, with bounded revision reads and explicit review points (#12).
- Plan and task search across recorded history, with filters, reusable local views and results beyond the loaded plan list (#13).
- Comparison of two recorded document captures, with pinned selections, literal Unicode and line-ending diffs, bounded reads and deletion protections (#18).
- Optional reporting-health diagnostics in the board footer: compact status rows, expandable explanations and a previewable support summary that excludes private context (#19).

### Fixed

- Review-point identity uses integration-account terminology while retaining existing stored keys (#14).
- Active search refreshes capture state even when plan revisions do not change, keeping warnings and cached summaries current (#16).
- An expanded document-comparison disclosure no longer prevents background updates; pending comparison reads retire before navigation and after authoritative deletion (#18).

### Documentation

- Added regression coverage for unsupported change-item fields and clarified compact versus paged report reads (#10).
- Added the Agent Progress logo and themed README header (#15).
- Current installation and development guidance follows the selected manifest version and is separated from historical compatibility evidence (#17).
- Documented capture-comparison and reporting-health behavior, privacy boundaries and validation limits (#18, #19).

## [0.3.0] - 2026-10-27

### Added

- **Task readiness view with dependency explanations** (#7): active plans now have a Readiness section in the plan detail (session rail and fullscreen board Progress tab) grouping task items into Ready to start, Waiting on prerequisites (with a distinct skipped-prerequisite subgroup) and Blocked. Every recorded prerequisite is listed with its title and reported status, and selecting one reveals and focuses that task in the same plan; assignment labels come only from the recorded assignee. The section states that it is based on recorded prerequisites only; empty, partial, error and stale states stay distinct.
- **Focus controls for large plan hierarchies** (#9): the task view gains reading controls — Show all / Unfinished filtering with ancestors kept and labelled for context, a participant filter that distinguishes explicit assignment, links, direct reports and parent relay (the matching reason is shown on each row), Expand all / Collapse all, and Jump to in progress / Jump to blocked. Plan totals, Now and Readiness always cover the whole plan while the summary labels matching, context and hidden counts separately. The reading state (collapsed groups, focus, scroll) is scoped per view, never persisted, and survives new revisions. Navigation only — nothing changes status, assignment or readiness.

### Fixed

- Session chips in narrow sidebars (around 280 px) no longer squeeze the session name to a few characters: the state text can now wrap below the name, and a name that still cannot fit truncates with an ellipsis. Wide layouts are unchanged (#8).
- Paged plan-detail reads refuse a page from a different store, binding or plan instead of joining it; a malformed `dependencies` value refuses the reply instead of reading as "none recorded"; and a failed detail read keeps a stable error and is retried once per list refresh or on a new revision instead of being re-requested on every repaint (#7).
- A detail reply carrying a newer revision than the plan list no longer triggers a full re-read on every repaint (previously tens of thousands of requests in seconds, including from a hidden frame); host session names are shown only for plans of the verified bound source; tasks with subtasks now show their assignee and relay attribution in the summary; and a plan whose tasks were all removed is no longer treated as still loading (#9).

### Documentation

- Guides are self-contained for outside contributors: internal workflow references were removed, durable contracts (system boundaries, reporting participation, session-move/rebinding and capture-freshness rules) were consolidated into the tracked guides, and stale statements were corrected to match shipped behavior (#6).

## [0.2.9] - 2026-10-27

### Added

- Compact plan picker with management of finished plans (#4).
- Sidebar progress scoped to the selected session (#5).

## [0.2.8] - 2026-10-26

### Fixed

- Native Windows progress capture support, retained-source reinstallation, and clearer progress invocation and working-plan selection (#3).

## [0.2.7] - 2026-10-26

### Fixed

- External worktree project ownership: live grouping and coverage of external worktrees (#2).

## [0.2.6] - 2026-10-26

### Added

- First automated release from `main`: update awareness, live progress cues and proactive reporting (#1).

## 0.2.5 and earlier

Baseline before automated releases; see the repository history.

[Unreleased]: https://github.com/Phototonic/openchamber-progress/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.14.0...v2.0.0
[1.14.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.12.2...v1.13.0
[1.12.2]: https://github.com/Phototonic/openchamber-progress/compare/v1.12.1...v1.12.2
[1.12.1]: https://github.com/Phototonic/openchamber-progress/compare/v1.12.0...v1.12.1
[1.12.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.11.1...v1.12.0
[1.11.1]: https://github.com/Phototonic/openchamber-progress/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.7.1...v1.8.0
[1.7.1]: https://github.com/Phototonic/openchamber-progress/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.5.2...v1.6.0
[1.5.2]: https://github.com/Phototonic/openchamber-progress/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/Phototonic/openchamber-progress/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/Phototonic/openchamber-progress/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Phototonic/openchamber-progress/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/Phototonic/openchamber-progress/compare/v1.0.0...v1.1.1
[1.0.0]: https://github.com/Phototonic/openchamber-progress/compare/v0.7.0...v1.0.0
[0.7.0]: https://github.com/Phototonic/openchamber-progress/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/Phototonic/openchamber-progress/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/Phototonic/openchamber-progress/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Phototonic/openchamber-progress/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Phototonic/openchamber-progress/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Phototonic/openchamber-progress/compare/v0.2.9...v0.3.0
[0.2.9]: https://github.com/Phototonic/openchamber-progress/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/Phototonic/openchamber-progress/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/Phototonic/openchamber-progress/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/Phototonic/openchamber-progress/commits/v0.2.6
