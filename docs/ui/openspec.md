# OpenSpec changes

The rail and the board can read the OpenSpec changes of a worktree. They show a stage board and, for one change, Map, List, Document and History, plus four workflow drafts. Work Status never has the entry. The read routes, their bounds and the command rules are in the [contract](../contracts.md#openspec-change-reading-additive-v2-read-revision-1), the [backend guide](../backend.md#openspec-change-reading) and the [setup guide](../setup.md#openspec-changes-command-permission-and-runtime-folder).

- **Read-only.** No view writes a file, ticks a task, renames or deletes a change, or stores anything on the device.
- **Gate.** The entry shows only while ready health advertises OpenSpec reading, and as [Planning tools](shared.md#planning-tools) says. If the service stops advertising it, the entry goes and the reading closes.
- **Switch and permission.** `ui/shared/openspec-shell.ts` carries `agent-progress-openspec-entry=on`, and so do the built rail and board bundles. The manifest declares `openspec`, `node` and `taskkill` in `service.permissions.exec`, beside the `bd` of [Beads issues](beads.md). The packaging check fails when the switch and this declaration disagree. On POSIX the approved `node` entry may start a native file named `nodejs` when `node` links to it.
- After an update from a release without this permission, the person reviews the service's permissions once. Until then the host refuses the service and the views show the ordinary service-unavailable state.

## Shell seam

- `openspec-shell.ts` holds the switch, the change reading (`OpenSpecReading`, beside the plan reading) and four slots. The change and its evidence are two reads, so a refused evidence read never hides the change. Everything stays in memory; the reading has no storage handle.
- View modules fill the slots: board, map, reading views and drafts. They import only types from the shell (the board also takes the pure `identityKey`) and never import each other. Each brings its own words in three languages and its own styles.
- A slot gets the language, its placement (`rail`, `board` or `board-narrow`) and fixed calls: open a plan, go back, go back to the plan it was opened from, refresh, refresh the list, choose a change, open a link, name a session, announce, and compose a draft. It gets nothing that reads or writes elsewhere.
- Optional hooks are `sync`, `afterPaint`, `refreshed` and `retire`. View-local state lives in the module and `retire` drops it.
- Crossing the 820 px browse breakpoint repaints. On the wide board the stage board is in the list column and the change, or **Choose a change**, in the detail column. On the narrow board the detail column holds whichever is shown.

### Entry and leaving

- **Rail.** The entry opens a temporary panel. **Back** and Escape return focus to **More**. Of the plan only its [title, More and the switch](plan-header.md#header-line) stay, so its progress is not read as the change's. While a change is open, the plan's rows in More, its summary dialog and Finish as cancelled are absent. Choosing the entry again returns to the stage board.
- **Board.** The entry is the last row of the Plans menu. The stage board replaces the plan list and its menu; **Back to plans** returns both with search, filters and selection untouched. Focus goes to the menu, or to the list's heading if the menu went with its last entry. Changing Current/Archived, the filters, the submitted search or the Insights page closes the reading. Selecting another plan does not.

### Retiring a reading

- The frame offers its context on every paint and before it accepts each reply, so a change of context retires replies at once.
- A different account or session closes the reading. A session change outranks a folder move.
- On the rail, a changed frame folder reads the stage board of the new folder. On the board, a changed host workspace list or a new folder or repository choice does the same.
- A folder that leaves a *settled* host list says **This worktree is no longer listed by OpenChamber.** It reads nothing until the person chooses again. A loading list, or a failed project list, is not settled, so the last settled one stands. A failed worktree list costs that project only: worktrees it listed before stand, others are not offered, and the rest of the list counts.
- Back, a plan opened from a change, a cache reset (account, store or binding), a service that stops advertising the reading, and disposal all close it.
- Starting a read retires the older read of the same key. A late reply paints nothing.

### Opening a plan from a change

**Open plan** opens the plan first and leaves OpenSpec only when it is open. If it cannot open, the reading stays and the reason is said once, in the status line and a toast. The reasons are: no longer recorded; could not be read (also a reply for another store or source, or Archived plans not offered); not among this session's current plans (rail); or hidden by the quiet-plans filter (rail, and the filter is never changed for the person). A later request replaces an earlier one. An answer after the reading closed says nothing.

- **Board.** A listed plan is selected at once. During a search, a plan in the results becomes the search's selection; otherwise the search is left first. Any other plan is read by its own source and ID, in either archive state. The board changes Current/Archived and clears filters only when the archive state differs. The plan is shown as the selection even when the list does not hold it, and its head is read again on the list's cadence. Leaving OpenSpec during that read stops the move.
- **Rail.** Only a plan listed for the session can open. The rail never widens its list.

### From a plan

**Plan | OpenSpec** in the plan header goes to the OpenSpec change the plan follows, and back (`readingSwitch`).

- A plan follows a change when its recorded document lies in `openspec/changes/<name>/`, or in the archive, of a folder the host lists. Only the path's text is compared (`recordedTarget`, the rule the evidence read uses). The plan's title, tasks and session prove nothing.
- Pressing **OpenSpec** first asks for the change by its name. What is shown stays until the change is found, and the button is marked busy. A change that was archived since is found too: the entry the path names, else the active change, else the one archived last. A change that is gone, or could not be read, is said once and moves nothing. Another plan, session or account, or opening OpenSpec by hand, drops the request.
- The change is read before the list beside it, because the service reads one thing of a root at a time.
- **Rail.** The switch stays above the panel in the same place, so it is one control. While Beads issues, Setup or Troubleshooting is open neither side is pressed and **Plan** leads back too. It is also there for a plan that follows no change, wherever More offers OpenSpec changes, and then opens the list. The panel reads the folder the change lies in, which need not be the session's.
- **Board.** Only a plan that follows a change has it. The change's header paints it in the same place, and only while that change is the one the plan opened. **Plan** returns with search, filters and selection untouched.
- Focus stays on the switch both ways. **Hide** in [Planning tools](shared.md#planning-tools) removes it.

![The rail in dark theme with a plan and, in its header, the switch between Plan and OpenSpec, with OpenSpec chosen: below it the OpenSpec changes panel shows the plan's own change with its stage, counts and Map (synthetic example)](../images/openspec-switch-rail.png)

## Stage board

- **Scope.** Only a folder the host lists exactly (a project root or a ready worktree) is read, under the host's own spelling. A subfolder, an unlisted folder or no folder sends nothing. The rail reads the session's folder, or the folder of the change a plan follows. The board starts on the listed folder that is its own directory, else the first.
- **Scope choice (board only).** **Show changes of** lists project folders, worktrees and the registered OpenSpec repositories named by the active listing. A repository is read through the current folder. A choice retires what was read. Names are literal and never translated.
- **Stages** have a fixed order: Planning, Ready, In progress, Complete, Archived, then **Stage not known** when needed. A heading has its count, with a plus while the active list has another page. Empty stages take no room.
- **Rows** show artifact and task counts, which are never combined. A lower bound has a plus. A task file that was not read is named. Unknown counts say so. An archived change also says how many tasks are unchecked. Names lose control and direction characters and are cut when long; the full name is in the tooltip and accessible name. The open change has `aria-current`.
- **Archived** is closed, has no count and is not read until opened. Then it is read once and kept. Closing it is remembered for that scope. It has its own paging, failure and incomplete note, and is always read from files.
- **Show more changes** adds a page. Changes join by full identity, so a repeated change is held once. The listing is incomplete if any page was. A failed page keeps the rows and offers **Try again**.
- **Empty and failed** are different: no OpenSpec folder, an empty folder, and **OpenSpec changes could not be read.** with **Try again**.
- **Returned to the board.** A change read refused as a conflict, not found, invalid or unsupported returns to the stage board. A conflict says the change moved and the new list replaces the old one. Any other failure is said in place and removes nothing.

![The OpenSpec changes panel on the rail in dark theme: Back, the heading, the scope line Project folder Studio site, Explore and Propose, the route line Read by openspec 2.3.0 with just now and Refresh, then the Planning, In progress and Complete groups, one change each with its artifact and task counts, and the closed Archived fold (synthetic example)](../images/openspec-stage-board-rail.png)

## Change header

- A row opens the change in Map. The view, the unfinished-only choice and the selected document belong to that reading, in memory only.
- The header has the name (a focusable heading, level 3 on the rail and 2 on the board), the stage, both counts, the scope (board), the route line, Apply and Archive. While the change is read again, its row's stage and counts stand in.
- On the wide board the stage board is the chooser. On the rail and narrow board the name is a select (`openspec-chooser`) with each change's stage as a hint, the open change first if the list read so far does not hold it, a full accessible name, and a visually hidden heading that stays for assistive technology.

## Route line

- It states how the changes were read, and why when files were read directly: **Read by openspec {version}** or **Files read directly, standard layout only** with a plain reason. Reading an archived change from files is not a failure and has its own sentence. The line has no permission state.
- An unsupported version is named only when it was validated. A mismatch between command and package versions shows no number. **Refresh** checks again.
- When the command failed, the reason is **openspec stopped with an error**. When a file it would read was refused, no command was started, and the reason is **openspec was not started because of a file it would read**. With neither reason known, the files sentence stands alone.
- A failed version check says what happened (failed to run, timed out, too much data, unreadable reply), marks the reading incomplete and keeps **Refresh**. It never guesses why an installation failed and never shows command output.
- Qualifications follow: distinct files not read, **the list may be incomplete**, and the reading's age. An open change says the list may be incomplete only when its reply was cut short; its other gaps are counted. One quiet timer updates the age and stops when no age is painted.
- **Refresh** on the stage board reads the list (and Archived, if opened) and keeps an open change. On a change it reads the change and its evidence and drops the documents read. It is `aria-busy` while reading, and focus returns to it.
- A failed Refresh keeps the last facts, says so in place and keeps Refresh as the retry.
- **Try again** on a part that could not be read (a list, the change, a document, updates from agents) goes away while it is read, so focus rests on the loading line. It goes on to the change's name, the Archived line or the stage board's heading, or back to Try again if the read fails (`openspec-recovery.ts`).
- The frame's status line says a result once, only for a refresh the person asked for or a new failure state. The views have no live region of their own.

## List, Document and History

- **Oversized change.** It opens with full counts and stage, an incomplete notice and the rows that fit. A task keeps its real file name even if that file's entry did not fit. Only text cut to length shows a shortening mark. Altered text or a partial task set never confirms a match on a visible task; History keeps those matches apart from updates that match nothing.
- **List.** Tasks are grouped by file and heading. The checkbox is disabled and mirrors the file; it cannot be ticked. What agents reported is a separate line that never changes the mark. **Unfinished** hides checked tasks. With nothing left it says **Every task is checked.**, or **Every task that was read is checked.** when a file was not read or the list was cut. No task file, no task list in the schema, unknown tasks, an unread file (larger than 256 KB or other) and an unwritten file each have their own sentence.
- **Document.** Text is read when chosen, once per request; a failed read is repeated only by **Try again**. The document choice marks a document that is not written or was not read. Markdown is formatted and other files are literal. Links work only for http and https, through the host opener. Shortened text says **Only the first part of this document is shown.** **Back** and Escape return to Map.
- **History.** It says **This view does not show the history of the files themselves.** Reports from the progress store stay apart from the files: plans for this change, updates that match no task (also when the task's file or text has changed since), and plans that may belong here (shown for an active and an archived change of the same name). Incomplete, empty, unavailable and unverified-setup states are distinct.

![A change open on the rail in List: the change chooser add-export with its In progress chip and counts, the route line, Apply and Archive with Tasks still unchecked: 2, then the tasks grouped under Export core and Documentation with disabled checkboxes, and an Agents line with status, session and age under each task an agent reported (synthetic example)](../images/openspec-change-list-rail.png)

## Workflow drafts

- **Explore** and **Propose** are on the stage board; **Apply** and **Archive** are in an open active change's header. Each appends a fixed sentence to the active chat's composer through the host's compose call in append mode. This and the [draft of a Beads issue](beads.md#draft-prompt) are the only calls of the two readings that change anything outside the interface. Nothing is sent, started, run or written. The person sends the draft. The row of buttons and the outcomes are in `compose-draft.ts`, which both use.
- There is one template per action and language. It names the upstream skill and, for Apply and Archive, the change and the registered repository's ID. No file content, task text, path or count enters a draft.
- **Apply** needs an active change whose apply step waits on no artifact and whose tasks are not all checked; otherwise the header says why. **Archive** is offered for any active change and says how many tasks are unchecked, or that this is not known. The draft text is the same either way. Neither is offered for an archived change or before the change is read.
- If an apply list was cut to fit, Archive stays, Apply is withheld and the header says that not all prerequisites are shown.
- Apply and Archive need a change name (and repository ID) matching `^[a-z0-9][a-z0-9._-]{0,63}$`. Any other name gets no draft and an explanation.
- **Outcomes.** Added: the draft is in the active chat, which can differ from the shown worktree's session, and was not sent. Refused: the same text in a read-only box with **Copy**, which [asks the host](summaries-sessions.md#preview-and-copy) and, if that is refused, selects the text. Uncertain: check the chat before trying again, with no copy offer. There is no automatic retry and one draft at a time per row. Buttons are `aria-disabled` while the host is asked. The result is said once and is dropped with the reading or when the change or scope changes.

## Map for an OpenSpec change

The change map uses the plan map's canvas, toolbar, keyboard, touch and announcement rules ([map guide](map.md)). It never writes an artifact.

![The wide board with the stage board beside an open change: Back to plans, the Show changes of choice and the stage groups with add-export selected on the left; on the right the change's header, route line, Apply and Archive, the Map, List, Document and History switch, the unlock line Every artifact is written. Tasks can be worked on., and the Map with proposal, specs, design and tasks marked Written and arrows leading to Apply tasks with 2/4 tasks done (synthetic example)](../images/openspec-change-map-board.png)

- **Bundles.** `createMapFrame` registers this map's frame, so only the rail and board carry map code. Work Status links the slot but must carry none. A change map has no Follow work, and Fit counts artifacts.
- **Cards.** One per artifact in the reading's order, then **Apply tasks**. An artifact is **Written**, **Can be written now**, **Waiting** or **Skipped**. The accessible name has the full name, the state and every missing prerequisite. A card without a prerequisite line may use three title lines; plan cards keep two.
- **Arrows.** Every prerequisite draws one. It is faint once the prerequisite is written or skipped, and dashed when skipped.
- **Prerequisite line.** A waiting card states only what it still needs: one name when it fits, otherwise a count.
- **Unlock line.** One line above the map says what can be written now and what that unlocks, or that tasks can be worked on. It is absent when nothing can be written and something waits, or when every task is checked.
- **Unknown.** If the schema or artifacts cannot be read, a prerequisite is not an artifact of the reading, an apply list was cut, or the graph cannot be laid out, no graph is drawn. The Map says why; it never shows a map with a missing arrow or a guessed Apply card.
- **State.** Pan, zoom, selection and focus belong to one change in one worktree (`scopeKey`). They survive view switches and Refresh. A Refresh returns focus to the focused card once the reply is drawn, and a resize keeps it on the focused card or tool. Card IDs follow the artifact. If the selected artifact is removed, selection moves to the next card. A retired reading drops everything.
- **Size.** The plan limit on prerequisites per task does not apply; the OpenSpec reply budget bounds the graph. Duplicate cards, prerequisites that are not cards, and cycles are refused.
