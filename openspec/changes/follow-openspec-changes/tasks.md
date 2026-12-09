## 1. Design mock and approval

Sections 10 to 13 start only after this section is approved. Sections 2 to 9 do not wait for it.

- [ ] 1.1 Capture the current build's rail and board from real rendered frames at rail width (390 and 320 CSS pixels), phone width (375 CSS pixels with a touch pointer) and board width, in light and dark, as the base every mock is built on; draw nothing by hand.
- [ ] 1.2 Mock, on those captures, the entry in each surface's menu, the stage board with all five stages and an unknown-stage row, the worktree and store choice on the board, the change header with its chooser, stage chip and both counts, and the route line in each of its states (command, file route for each reason, failed read, unavailable).
- [ ] 1.3 Mock a change in Map, List, Document and History for a proposal-only change, a change in progress, a custom schema with long artifact names, a skipped artifact, several task files, an unread file and an archived change with unchecked tasks.
- [ ] 1.4 Mock the four workflow drafts: where each button sits, the notice after a draft is added, the copy fallback, and the draft wording in English, Russian and Simplified Chinese.
- [ ] 1.5 Show by measurement that every Map card, stage row and header line fits its text at rail and phone widths in the three languages with the longest labels, and record the string table, worded under the existing plain-language rule.
- [ ] 1.6 Obtain the project owner's approval of the mock. Then amend this change with the modified requirements of `progress-surface-hierarchy` that list the rail's More menu and the board's Plans menu, restated from their latest text with the approved entry, and validate it strictly before any interface task starts. This change is archived after the change that last restated those requirements.

## 2. Shared contract and fixtures

- [ ] 2.1 Add the shared reading types, limits, the reply budget and text caps, reason codes, the name pattern, the stage rule and change identity (with the root as an opaque token on the wire) in one module used by the service and the interface, together with the interfaces of the confined root reader, the file route, the command route and the reading facade; unit-test the stage rule, the name pattern and identity equality across worktree, store and archive.
- [ ] 2.2 Add a corpus of synthetic OpenSpec roots: two active changes, a proposal-only change, a custom schema, globbed task files, skipped specs, a schema without task tracking, an unreadable and an oversized file, links inside a change, a root whose `openspec` entry is a link, a root whose top folder holds working-directory configuration naming a start-up file, a change whose name does not match the pattern, an archived change with unchecked tasks, a task list before and after an insertion, the same change name in two worktrees, and task files with wrapped text, nested items, numbered markers, an empty checkbox and a checkbox inside a code fence.
- [ ] 2.3 Pin the upstream `version`, `list`, `status` and apply replies for that corpus from a supported command run through the private-folder arrangement, with a store list from a disposable data home, as sanitized files with a synthetic root; add the script that regenerates them and a check that no pinned file holds an absolute path outside the synthetic root.
- [ ] 2.4 Add a recording stand-in for the command in the Node-script form, which the fixture helper assembles at run time in a temporary folder as an npm installation for Linux, macOS and Windows (the repository ignores dependency folders, so that layout cannot be committed), and which replays the pinned replies and records every invocation with its arguments, working directory and environment; add variants that hang, start a child of their own, overflow, fail and report other versions, and one for each refused form: a script for another interpreter, a shell wrapper, a shim folder, a `.bat` file and a `.cmd` file with no package beside it.

## 3. Confined root reader

- [ ] 3.1 Validate a named directory (absolute, local, bounded, no network or device form), require a real `openspec` directory directly inside it by inspecting the entry itself and comparing resolved paths, and derive the opaque, keyed root token from the resolved path and the folder's device, file id and change or creation time.
- [ ] 3.2 Open files without following links and without blocking, confirm on the open handle that each is the regular file that was looked up, read at most one byte past the limit, walk folders within entry and depth bounds without following folder links, and confine a change's files to that change's folder.
- [ ] 3.3 Test a linked `openspec` entry, links to files and folders inside a change, a file replaced by a link, a pipe or a device, an oversized and a non-text file, a replaced root, network and device path forms, and that no returned value contains an absolute path.

## 4. File route

- [ ] 4.1 Read a root's changes through the confined root reader with the default schema's rules: artifact existence, prerequisites, the skipped-specs marker, the apply requirement and the tracked task file; report a custom or overridden schema as unknown artifacts and stage with documents still listed.
- [ ] 4.2 Parse tasks with headings, files and lines as a pure function over text that the reading facade can also apply to the command route's tasks, and prove artifacts, tasks, both counts and the stage equal to the pinned upstream replies for every default-schema fixture.
- [ ] 4.3 Read archived changes, list documents by artifact and capability under opaque ids, page a document's text, and mark unreadable, oversized, non-text and linked files as not read, with tests for each.

## 5. Command route

- [ ] 5.1 Resolve the command from absolute local search-path entries outside the root, with the extension list on Windows; accept only the first match and only as a native program or OpenSpec's own Node entry script started through a native `node`; refuse every other form with a fixed reason. Test each rule with the stand-ins, including a look-alike inside the worktree and a later supported match behind an unsupported first one.
- [ ] 5.2 Start the command in a private folder of the service's data folder that holds only a link to the root's `openspec` folder, or an empty one for reads that need no root; remove the link non-recursively at the end of the read and at start-up; skip the command route when that folder would lie inside the root. Prove with the start-up-configuration fixture that nothing from the worktree's top folder is loaded, and that the root is unchanged in bytes, names and times after removal.
- [ ] 5.3 Start with fixed arguments, no shell, closed input and the explicit environment; stop the process group on Linux and macOS and the process tree on Windows at the deadline or output limit, end the request on its own timer, discard error output and run at most two commands at once. Test a hang, a command that starts a child, oversized output and five roots at once.
- [ ] 5.4 Map the version, store, list, status and apply replies into the shared reading with tolerant parsing, the supported-version rule, fixed reason codes, the name pattern, and validation of every returned path against the confinement base, dropping a task whose file lies outside its change. Prove the mapping against the pinned replies, including the custom schema, globbed task files, skipped specs, no task tracking and an unread task file.
- [ ] 5.5 Record every invocation across the corpus and assert that each matches the fixed list exactly and carries only the allowed environment; narrow the static source check so that exactly this one service module may refer to a process-starting interface, including the runtime's own spawn interface.
- [ ] 5.6 Add an opt-in comparison against a real installed supported command that reports a skip when none is installed, and run it once where the standalone build is installed, since the native form cannot be imitated by a stand-in.

## 6. Windows command route proof

- [ ] 6.1 Cover the Windows decision logic portably with stand-ins: lookup order through the search path and extension list, the npm layout beside `openspec.cmd`, refusal of `.bat`, foreign `.cmd`, network and device paths, the no-shell argument list, the tree-ending tool by full system path, and that no launcher or command interpreter is ever started.
- [ ] 6.2 Add a native Windows test, run by the existing native Windows job, that starts the Node-script stand-in through a real `node.exe`, creates and removes the junction with the root unchanged, stops a stand-in that started a child, and refuses each unsupported form; update the checks that pin that job's file list.
- [ ] 6.3 State in the test's own description what stays unverified, for the compatibility guide to record in 16.2: a real standalone `openspec.exe` on Windows, other package managers' layouts and the real command on Windows.

## 7. Service routes

- [ ] 7.1 Add the four authenticated POST reads with strict bodies, fixed failure codes and `no-store` replies, and advertise `openspecChanges:1` in ready health once all four answer.
- [ ] 7.2 Build the reading facade: choose the route and state it with its reason, apply heading enrichment to the command route's tasks, send every archived detail to the file route, share or refuse concurrent reads of one root, end each request on its timer, and assemble every reply within the reply budget, marked incomplete instead of refused when it does not fit.
- [ ] 7.3 Test over authenticated HTTP: malformed directories, a missing or linked OpenSpec folder, a replaced root, an unknown change, a stale token, bounds and continuations, a change larger than one reply, and no absolute path in any reply.
- [ ] 7.4 Show with every process entry point observed that the routes start nothing when given readers that start nothing, and that health, Setup, a plan list and a plan detail start nothing.

## 8. Reported evidence

- [ ] 8.1 Find the plans of the verified source whose recorded document, compared as text and never opened or resolved, lies inside a change's folder in the same root, within fixed bounds and through existing Store reads only, first among the plans recorded for the root and then across the rest of the source; follow an archive move only when the active change is gone and exactly one archive entry matches; list an ambiguous plan as not attached.
- [ ] 8.2 Match reported tasks to source tasks by normalised text that is unique on both sides, and return reported status, assignment, blocker and timing for matched tasks and the unmatched reported tasks apart.
- [ ] 8.3 Test the same name in two worktrees, a task inserted before a checked task, an identifier equal to a position, edited and repeated text, a change archived with unfinished work, a reopened plan, a change restored from the archive, a reused name, a recorded path through a link, a removed reporting worktree, a bound reached and an unavailable Store; assert that the Store is unchanged afterwards.

## 9. Backend wiring

- [ ] 9.1 Connect the routes, the confined root reader, the file route and the evidence lookup to the running service, without the command route, and prove the whole backend together over HTTP with both routes (the command route injected through the stand-in): two simultaneous changes, the corpus's edge cases, a store from a disposable data home, and every file under the fixture roots unchanged in bytes, names and times.

## 10. Interface data layer and mount

- [ ] 10.1 Add the wire adapter, the source functions and the view model for change lists, a change, a document page and evidence, including the artifact graph for Map, the grouped task list and the cleaned label for unusual names, with unit tests; no rendering and no strings.
- [ ] 10.2 Add the change reading to the frame beside the plan reading: keyed by account, directory and change identity, never stored, retired with its replies in flight on a change of session, worktree, store, account or workspace list, and restoring the plan reading on return.
- [ ] 10.3 Add the approved entry to each surface behind a switch that stays off and whose state the built bundles expose for the packaging check of 14.2, and let the shell present a change through its existing view switch with fixed callbacks for opening a plan, going back, refreshing, choosing a change and composing a draft; leave plan behaviour, the rail footer and the idle refresh traffic unchanged, with tests.

## 11. Stage board and change header

- [ ] 11.1 Build the stage board as plain rows under the five stages with counts, the unknown-stage group, the closed Archived group that reads on opening, continuation, the empty and failed states, cleaned labels for unusual names, and the route line with Refresh.
- [ ] 11.2 Scope the rail's stage board to the selected session's worktree and give the board the choice of host-listed roots, ready worktrees and registered stores; send nothing for a directory outside the host's list.
- [ ] 11.3 Build the change header with the chooser grouped by stage, the stage chip, both counts and the return to plans, in three languages with plural forms.

## 12. Change views

- [ ] 12.1 Draw the artifact graph and the apply card in Map with statuses in words, the skipped state, the unknown-artifacts state and the line that says what can be written now and what it unlocks; leave out the plan-only parts of the map.
- [ ] 12.2 Show the tasks in List under their files and headings with read-only checkbox marks, upstream numbers, the unfinished-only toggle, unread files and the two no-task states.
- [ ] 12.3 Show the proposal, the design, each capability's spec delta and each task file in Document through the existing reader and Find, with not-written and not-read entries, inert content, and only `http` and `https` links able to be activated.
- [ ] 12.4 Show linked plans, unmatched reported tasks and unattached plans in History, the evidence line on matched tasks in List, and the unavailable and possibly-incomplete states.

## 13. Workflow drafts

- [ ] 13.1 Add the four actions with fixed templates in three languages that name the upstream workflow and the validated change and store names only, appended through the host's compose call through the shell's callback.
- [ ] 13.2 Apply the availability rules, including the name pattern, state unchecked tasks or unknown coverage on Archive, show the added notice, and offer the same text to copy when the host cannot place the draft, without retrying.
- [ ] 13.3 Test that no draft contains file content, that hostile file content cannot reach a draft, that a name with a line break and a name with a right-to-left override get no draft, and that no file, session or command results from any action.

## 14. Going live

This section follows sections 5 to 9, 11 to 13 and the guide text of 16.1 to 16.3, and is one pull request.

- [ ] 14.1 Declare `openspec` as the service's only executable in the manifest, connect the command route to the running service and switch the interface entry on, together; leave the declared capabilities unchanged and update the test that pins the service contribution.
- [ ] 14.2 Add the packaging check that fails when the manifest declares the executable while the rail or board bundle lacks the OpenSpec entry, or the reverse.
- [ ] 14.3 Rewrite the process checks for the real wiring, portable and native: health, Setup, a plan list and a plan detail start nothing on the Linux and Windows code paths, and an OpenSpec read starts only allowlisted invocations of the declared command, with the tree-ending tool appearing on Windows only after a deadline.
- [ ] 14.4 Run the host scope check once against an extracted supported host package, not skipped, and record the result: the earlier service approval no longer counts as effective for the new manifest, and an approval of the new scope does.

## 15. Rendered proof

- [ ] 15.1 Add a rendered driver for the stage board and the change views on the rail and the board over the fixture corpus with the stand-in command and with the file route, covering two simultaneous changes, the same name in two worktrees, an inserted task, an archived change with unfinished work, reopening and a reload.
- [ ] 15.2 Assert fit by measurement at 390, 375 and 320 CSS pixels in English, Russian and Simplified Chinese for the stage board, the header and Map with long artifact names; check keyboard order, accessible names, the plain-language wording rule, coarse targets, forced colours and reduced motion.
- [ ] 15.3 Rehearse against this repository's own changes with a real supported command and with the file route, on the rail and the board, and confirm that the repository's files are unchanged afterwards.
- [ ] 15.4 Confirm that the idle-traffic gate, the reading-views, quiet-plans and plan-activity drivers pass unchanged with a change open and closed.

## 16. Guides, illustrations and release checks

- [ ] 16.1 Record in the contract guide the read routes, their bounds and reply budget, the supported upstream versions, the read permission and its enforcement (working directory, supported forms, stopping), the name pattern, and the source-identity and evidence rules.
- [ ] 16.2 Amend, by name, the statements this change alters: in the contributing, backend, setup, compatibility and contract guides, every statement that the runtime or Windows starts no process now states the one exception and its limits; the backend guide's statement that the service never exposes project files states its one exception, read-only text under a named directory's `openspec` folder; the setup and compatibility guides describe the permission review on update, the Windows command route with what is and is not verified, and unsupported versions and forms.
- [ ] 16.3 Update the backend guide (the confined root reader, the command runner and the file route as components behind a trust boundary), the interface guide (stage board, change views, drafts, test hooks) and the README.
- [ ] 16.4 Regenerate the guide illustrations that show the menus, add illustrations of the stage board and a change from rendered captures with synthetic data, and add their references to the interface guide.
- [ ] 16.5 Run type checks, the fast and backend suites, a full build with the reproducibility check, the native Windows job, the weekly rendered drivers and the new driver against the development branch; validate this change strictly; confirm that no generated output, version bump or private detail is committed.
