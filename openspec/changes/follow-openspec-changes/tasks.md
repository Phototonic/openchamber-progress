## 1. Design mock and approval

Sections 8 to 12 start only after this section is approved. Sections 2 to 7 do not wait for it.

- [ ] 1.1 Capture the current build's rail and board from real rendered frames at rail width (390 and 320 CSS pixels), phone width (375 CSS pixels with a touch pointer) and board width, in light and dark, as the base every mock is built on; draw nothing by hand.
- [ ] 1.2 Mock, on those captures, the entry in each surface's menu, the stage board with all five stages and an unknown-stage row, the worktree and store choice on the board, the change header with its chooser, stage chip and both counts, and the route line in each of its states (command, file route for each reason, failed read, unavailable).
- [ ] 1.3 Mock a change in Map, List, Document and History for a proposal-only change, a change in progress, a custom schema with long artifact names, a skipped artifact, several task files, an unread file and an archived change with unchecked tasks.
- [ ] 1.4 Mock the four workflow drafts: where each button sits, the notice after a draft is added, the copy fallback, and the draft wording in English, Russian and Simplified Chinese.
- [ ] 1.5 Show by measurement that every Map card, stage row and header line fits its text at rail and phone widths in the three languages with the longest labels, and record the string table, worded under the existing plain-language rule.
- [ ] 1.6 Obtain the project owner's approval of the mock. If the approved placement changes an existing requirement, amend this change and validate it strictly before any interface task starts.

## 2. Shared contract and fixtures

- [ ] 2.1 Add the shared reading types, limits, reason codes, stage rule and change identity in one module used by the service and the interface, with unit tests for the stage rule and for identity equality across worktree, store and archive.
- [ ] 2.2 Add a corpus of synthetic OpenSpec roots: two active changes, a proposal-only change, a custom schema, globbed task files, skipped specs, a schema without task tracking, an unreadable and an oversized file, a link that leaves the root, an archived change with unchecked tasks, a task list before and after an insertion, the same change name in two worktrees, and task files with wrapped text, nested items, numbered markers, an empty checkbox and a checkbox inside a code fence.
- [ ] 2.3 Pin the upstream `version`, `list`, `status` and apply replies for that corpus from a supported command, with a store list from a disposable data home, as sanitized files with a synthetic root; add the script that regenerates them and a check that no pinned file holds an absolute path outside the synthetic root.
- [ ] 2.4 Add a recording stand-in for the command that replays the pinned replies, can hang, overflow, fail and report other versions, and records every invocation with its arguments, working directory and environment.

## 3. File route

- [ ] 3.1 Read a root's changes from files with the default schema's rules: artifact existence, prerequisites, the skipped-specs marker, the apply requirement and the tracked task file; report a custom or overridden schema as unknown artifacts and stage with documents still listed.
- [ ] 3.2 Parse tasks with headings, files and lines, and prove artifacts, tasks, both counts and the stage equal to the pinned upstream replies for every default-schema fixture.
- [ ] 3.3 Read archived changes, list documents by artifact and capability, page a document's text, and mark unreadable, oversized, non-text and out-of-root files as not read, with tests for each.

## 4. Command route

- [ ] 4.1 Resolve the executable from absolute search-path entries outside the root, start it without a shell with fixed arguments, closed input, the explicit environment, a deadline and an output limit, and never on Windows; test each rule with the stand-in, including a look-alike inside the worktree, a hostile change name, a hang and an oversized reply.
- [ ] 4.2 Map the version, list, status, apply and store replies into the shared reading with tolerant parsing, the supported-version rule, fixed reason codes and validation of every returned path and name; prove the mapping against the pinned replies, including the custom schema, globbed task files, skipped specs, no task tracking and an unread task file.
- [ ] 4.3 Record every invocation across the corpus and assert that each matches the fixed list exactly and carries only the allowed environment.
- [ ] 4.4 Add an opt-in comparison against a real installed supported command that reports a skip when none is installed.

## 5. Manifest permission

- [ ] 5.1 Declare `openspec` as the service's only executable in the manifest and, in the same pull request, connect the command route to the running service; leave the declared capabilities unchanged and update the test that pins the service contribution. This follows 7.4 and the guide text of 13.1.
- [ ] 5.2 Add a check, run against an extracted supported host when one is provided, that the earlier service approval no longer counts as effective for the new manifest and that an approval of the new scope does; report a skip without a host.

## 6. Service routes

- [ ] 6.1 Add the four authenticated POST reads with strict bodies, fixed failure codes, `no-store` replies and the reply limit, and advertise `openspecChanges:1` in ready health once all four answer.
- [ ] 6.2 Validate the directory on every request, derive and check the root token, confine every opened file to the root, choose the route and state it with its reason, and share or refuse concurrent reads of one root.
- [ ] 6.3 Test over authenticated HTTP: malformed directories, a missing OpenSpec folder, a replaced root, a link out of the root, an unknown change, a stale token, bounds and continuations, and no absolute path in any reply.
- [ ] 6.4 Extend the portable process check so that health, Setup, plan reads and the Windows path of an OpenSpec read are shown to start no process.

## 7. Reported evidence

- [ ] 7.1 Find the plans of the verified source whose recorded document lies inside a change's folder in the same root, within fixed bounds and through existing Store reads only, first among the plans recorded for the root and then across the rest of the source; follow an archive move only when the active change is gone and exactly one archive entry matches; list an ambiguous plan as not attached.
- [ ] 7.2 Match reported tasks to source tasks by normalised text that is unique on both sides, and return reported status, assignment, blocker and timing for matched tasks and the unmatched reported tasks apart.
- [ ] 7.3 Test the same name in two worktrees, a task inserted before a checked task, an identifier equal to a position, edited and repeated text, a change archived with unfinished work, a reopened plan, a change restored from the archive, a reused name, a bound reached and an unavailable Store; assert that the Store is unchanged afterwards.
- [ ] 7.4 Connect the routes, the file route and the evidence lookup to the running service, and prove the whole backend together over HTTP with both routes (the command route through the stand-in): two simultaneous changes, the corpus's edge cases, a store from a disposable data home, and every file under the fixture roots unchanged in bytes, names and times.

## 8. Interface data layer and mount

- [ ] 8.1 Add the wire adapter, the source functions and the view model for change lists, a change, a document page and evidence, including the artifact graph for Map and the grouped task list, with unit tests; no rendering and no strings.
- [ ] 8.2 Add the change reading to the frame beside the plan reading: keyed by account, directory and change identity, never stored, retired with its replies in flight on a change of session, worktree, store, account or workspace list, and restoring the plan reading on return.
- [ ] 8.3 Add the approved entry to each surface, shown only with the health flag, and let the shell present a change through its existing view switch; leave plan behaviour, the rail footer and the idle refresh traffic unchanged, with tests.

## 9. Stage board and change header

- [ ] 9.1 Build the stage board as plain rows under the five stages with counts, the unknown-stage group, the closed Archived group that reads on opening, continuation, the empty and failed states, and the route line with Refresh.
- [ ] 9.2 Scope the rail's stage board to the selected session's worktree and give the board the choice of host-listed roots, ready worktrees and registered stores; send nothing for a directory outside the host's list.
- [ ] 9.3 Build the change header with the chooser grouped by stage, the stage chip, both counts and the return to plans, in three languages with plural forms.

## 10. Change views

- [ ] 10.1 Draw the artifact graph and the apply card in Map with statuses in words, the skipped state, the unknown-artifacts state and the line that says what can be written now and what it unlocks; leave out the plan-only parts of the map.
- [ ] 10.2 Show the tasks in List under their files and headings with read-only checkbox marks, upstream numbers, the unfinished-only toggle, unread files and the two no-task states.
- [ ] 10.3 Show the proposal, the design, each capability's spec delta and each task file in Document through the existing reader and Find, with not-written and not-read entries and inert content.
- [ ] 10.4 Show linked plans, unmatched reported tasks and unattached plans in History, the evidence line on matched tasks in List, and the unavailable and possibly-incomplete states.

## 11. Workflow drafts

- [ ] 11.1 Add the four actions with fixed templates in three languages that name the upstream workflow and the validated change and store names only, appended through the host's compose call.
- [ ] 11.2 Apply the availability rules, state unchecked tasks or unknown coverage on Archive, show the added notice, and offer the same text to copy when the host cannot place the draft, without retrying.
- [ ] 11.3 Test that no draft contains file content, that hostile file content cannot reach a draft, and that no file, session or command results from any action.

## 12. Rendered proof

- [ ] 12.1 Add a rendered driver for the stage board and the change views on the rail and the board over the fixture corpus with the stand-in command and with the file route, covering two simultaneous changes, the same name in two worktrees, an inserted task, an archived change with unfinished work, reopening and a reload.
- [ ] 12.2 Assert fit by measurement at 390, 375 and 320 CSS pixels in English, Russian and Simplified Chinese for the stage board, the header and Map with long artifact names; check keyboard order, accessible names, the plain-language wording rule, coarse targets, forced colours and reduced motion.
- [ ] 12.3 Rehearse against this repository's own changes with a real supported command and with the file route, on the rail and the board, and confirm that the repository's files are unchanged afterwards.
- [ ] 12.4 Confirm that the idle-traffic gate, the reading-views, quiet-plans and plan-activity drivers pass unchanged with a change open and closed.

## 13. Guides, illustrations and release checks

- [ ] 13.1 Record in the contract guide the read routes and their bounds, the supported upstream versions, the read permission and its enforcement, and the source-identity and evidence rules; update the system-boundary and no-process statements to name the one exception.
- [ ] 13.2 Update the backend guide (the command runner and file route as components behind a trust boundary), the interface guide (stage board, change views, drafts, test hooks), the setup and compatibility guides (the permission review on update, Windows, unsupported versions) and the README.
- [ ] 13.3 Regenerate the guide illustrations that show the menus and add illustrations of the stage board and a change, from rendered captures with synthetic data.
- [ ] 13.4 Run type checks, the fast and backend suites, a full build with the reproducibility check, the weekly rendered drivers and the new driver against the development branch; validate this change strictly; confirm that no generated output, version bump or private detail is committed.
