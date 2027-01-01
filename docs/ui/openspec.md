# OpenSpec changes

[Project plans](project-plans.md) lists the OpenSpec changes of a worktree and shows for one change its stage, Map, List, Document and History, plus four workflow drafts. The entry, the folder, the cards, Refresh, the way back and the frame of an open plan are shared by all planning tools and described there; this page has what is OpenSpec's own. The read routes, their bounds and the command rules are in the [contract](../contracts.md#openspec-change-reading-additive-v2-read-revision-1), the [backend guide](../backend.md#openspec-change-reading) and the [setup guide](../setup.md#openspec-changes-command-permission-and-runtime-folder).

- **Read-only.** No view writes a file, ticks a task, renames or deletes a change, or stores anything on the device.
- **Gate.** Changes are read only while ready health advertises OpenSpec reading, and as [Planning tools](shared.md#planning-tools) says.
- **Switch and permission.** `ui/shared/openspec-shell.ts` carries `agent-progress-openspec-entry=on`, and so do the built rail and board bundles. The manifest declares `openspec`, `node` and `taskkill` in `service.permissions.exec`, beside the `bd` of [Beads issues](beads.md). The packaging check fails when the switch and this declaration disagree. On POSIX the approved `node` entry may start a native file named `nodejs` when `node` links to it.
- After an update from a release without this permission, the person reviews the service's permissions once. Until then the host refuses the service and the views show the ordinary service-unavailable state.

## Reader seam

- `openspec-shell.ts` holds the switch, the change reading (`OpenSpecReading`, one of the readers of [Project plans](project-plans.md#modules)) and four slots. The change and its evidence are two reads, so a refused evidence read never hides the change. Everything stays in memory; the reading has no storage handle.
- View modules fill the slots: board (cards, header and how it was read), map, reading views and drafts. They import only types from the reader and never import each other. Each brings its own words in three languages and its own styles.
- A slot gets the language, its placement (`rail`, `board` or `board-narrow`) and fixed calls: open a plan, go back to the plan it was opened from, refresh, open a link, name a session, announce, and compose a draft. It gets nothing that reads or writes elsewhere.
- Optional hooks are `sync`, `afterPaint`, `refreshed` and `retire`. View-local state lives in the module and `retire` drops it.
- A plan opened from a change closes the reading, beside what [retires every reading](project-plans.md#retiring-a-reading).

## To and from a plan

### Opening a plan from a change

**Open plan** opens the plan first and leaves OpenSpec only when it is open. If it cannot open, the reading stays and the reason is said once, in the status line and a toast. The reasons are: no longer recorded; could not be read (also a reply for another store or source, or Archived plans not offered); not among this session's current plans (rail); or hidden by the quiet-plans filter (rail, and the filter is never changed for the person). A later request replaces an earlier one. An answer after the reading closed says nothing.

- **Board.** A listed plan is selected at once. During a search, a plan in the results becomes the search's selection; otherwise the search is left first. Any other plan is read by its own source and ID, in either archive state. The board changes Current/Archived and clears filters only when the archive state differs. The plan is shown as the selection even when the list does not hold it, and its head is read again on the list's cadence. Leaving OpenSpec during that read stops the move.
- **Rail.** Only a plan listed for the session can open. The rail never widens its list.

### From a plan

**Plan | OpenSpec** in the plan header goes to the OpenSpec change the plan follows, and back (`readingSwitch`).

- A plan follows a change when its recorded document lies in `openspec/changes/<name>/`, or in the archive, of a folder the host lists. Only the path's text is compared (`recordedTarget`, the rule the evidence read uses). The plan's title, tasks and session prove nothing.
- Pressing **OpenSpec** first asks for the change by its name. What is shown stays until the change is found, and the button is marked busy. A change that was archived since is found too: the entry the path names, else the active change, else the one archived last. A change that is gone, or could not be read, is said once and moves nothing. Another plan, session or account, or opening OpenSpec by hand, drops the request.
- The change is read before the list beside it, because the service reads one thing of a root at a time.
- **Rail.** Over the panel the switch takes the line of the plan's title, and it is one control that keeps focus. While the list or another plan is open it is **Plan | Project plans**, as for a plan that follows no change. While Setup or Troubleshooting is open neither side is pressed and **Plan** leads back too. The panel reads the folder the change lies in, which need not be the session's.
- **Board.** Only a plan that follows a change has it. The change's header paints it in the same place, and only while that change is the one the plan opened. **Plan** returns with search, filters and selection untouched.
- Focus stays on the switch both ways. **Hide** in [Planning tools](shared.md#planning-tools) removes it.

![The rail in dark theme with, at the top, the switch between Plan and OpenSpec, with OpenSpec chosen: below it the plan's own change trim-notes with 2 of 2 tasks done, its Map, its documents as little pages and Design as what comes next (synthetic example)](../images/openspec-switch-rail.png)

## Changes in the list

- **Order and word.** A change's stage gives its place among [all plans](project-plans.md#list): In progress, Ready, Planning, then those whose stage is not known, and Complete, which only has to be archived. The stage is in the card's accessible name, and seen on it where the bar cannot say it. The tasks are its count: a lower bound has a plus, and unknown counts are not shown as zero. A change without tasks says **Still being written**.
- **Small map.** Its documents and then its task groups, read as when the change is opened, without what agents reported. The service reads one thing of a folder at a time, so everything asked for meanwhile waits for it. Names lose control and direction characters and are cut when long; the full name is in the tooltip and accessible name.
- **Archived** changes are behind the list's one fold. It has no count and is not read until opened. Then it is read once and kept. It has its own paging, failure and incomplete note, and is always read from files.
- **Show more changes** adds a page. Changes join by full identity, so a repeated change is held once. The listing is incomplete if any page was. A failed page keeps the rows and offers **Try again**; a failed list is read again by the list's Refresh.
- **Empty and failed** are different: no OpenSpec folder, an empty folder, and **OpenSpec changes could not be read.**
- **Registered repositories** named by the active listing are choices of **Show plans of** on the board. A repository is read through the current folder and holds OpenSpec changes only.
- **How they were read**, by the command or directly from files and why, is behind the list's ⓘ.
- **Returned to the list.** A change read refused as a conflict, not found, invalid or unsupported returns to the list. A conflict says the change moved and the new list replaces the old one. Any other failure is said in place and removes nothing.

## Change header

- A card opens the change in Map. The view, the unfinished-only choice and the selected document belong to that reading, in memory only.
- The header has the name (a focusable heading, level 3 on the rail and 2 on the board), **Continue in chat**, **Archive**, the ⓘ with Refresh, the task count with its bar and, where the bar cannot say it, the stage. The count of documents is behind the ⓘ; the pages under the map show it, with a page for each document that the schema asks for and that has no file yet, as on the map. While the change is read again, its card's stage and counts stand in.

## How a change was read

- The ⓘ of the list and of a change states how the changes were read, and why when files were read directly: **Read by openspec {version}** or **Files read directly, standard layout only** with a plain reason. Reading an archived change from files is not a failure and has its own sentence. It has no permission state. It is marked while something was not read or may be missing.
- An unsupported version is named only when it was validated. A mismatch between command and package versions shows no number. **Refresh** checks again.
- When the command failed, the reason is **openspec stopped with an error**. When a file it would read was refused, no command was started, and the reason is **openspec was not started because of a file it would read**. With neither reason known, the files sentence stands alone.
- A failed version check says what happened (failed to run, timed out, too much data, unreadable reply), marks the reading incomplete and keeps **Refresh**. It never guesses why an installation failed and never shows command output.
- Qualifications follow: distinct files not read, **the list may be incomplete**, and the reading's age. An open change says the list may be incomplete only when its reply was cut short; its other gaps are counted. One quiet timer updates the age and stops when no age is painted.
- The list's Refresh reads Archived too, if it was opened, and keeps an open change. The service runs one command read per folder at a time, so these two go one after the other, and what the reader opens meanwhile waits for them. **Refresh** on a change reads the change and its evidence and drops the documents read. It is `aria-busy` while reading, and focus returns to it.
- A failed Refresh keeps the last facts, says so in place and keeps Refresh as the retry.
- **Try again** on a part that could not be read (a further page, Archived, the change, a document, updates from agents) goes away while it is read, so focus rests on the loading line. It goes on to the change's name, the Archived line or the list's heading, or back to Try again if the read fails (`openspec-recovery.ts`).
- The frame's status line says a result once, only for a refresh the person asked for or a new failure state. The views have no live region of their own.

## List, Document and History

- **Oversized change.** It opens with full counts and stage, an incomplete notice and the rows that fit. A task keeps its real file name even if that file's entry did not fit. Only text cut to length shows a shortening mark. Altered text or a partial task set never confirms a match on a visible task; History keeps those matches apart from updates that match nothing.
- **List.** Tasks are grouped by file and heading. One line for each group shows its mark, title and bar; it opens in place to its tasks. A box is a [picture of the file](project-plans.md#an-open-plan). What agents reported is a separate line that never changes the mark, and an unread or unwritten file is said in the group's place. **Unfinished** hides checked tasks. With nothing left it says **Every task is checked.**, or **Every task that was read is checked.** when a file was not read or the list was cut. No task file, no task list in the schema, unknown tasks, an unread file (larger than 256 KB or other) and an unwritten file each have their own sentence.
- **Document.** A page for each document, and the task file as [sections](project-plans.md#an-open-plan) unless its tasks are not all known. Text is read when chosen, once per request; a failed read is repeated only by **Try again**. A page says when its document is not written or was not read. Markdown is formatted and other files are literal. Links work only for http and https, through the host opener. Shortened text says **Only the first part of this document is shown.** **Back** and Escape return to Map.
- **History.** It says **This view does not show the history of the files themselves.** Reports from the progress store stay apart from the files: plans for this change, updates that match no task (also when the task's file or text has changed since), and plans that may belong here (shown for an active and an archived change of the same name). Incomplete, empty, unavailable and unverified-setup states are distinct.

![A change open on the rail in List: an arrow back to all plans beside the name add-export, Continue in chat and Archive, 2 of 4 tasks with a bar, then the group Export core with a ring, its count and ticked and empty boxes, a line with status, session and age under each task an agent reported, and the closed group Documentation (synthetic example)](../images/openspec-change-list-rail.png)

## Workflow drafts

- **Explore an idea** and **Propose a change** (the upstream explore and propose workflows) are on the last card, [**Start something new**](project-plans.md#list), also in a folder with OpenSpec and no change yet; **Continue in chat** (the upstream apply workflow) and **Archive** are in an open active change's header. The first is the main button, and Archive once every task is checked. Each appends a fixed sentence to the active chat's composer through the host's compose call in append mode. Drafts are the only calls of Project plans that change anything outside the interface. Nothing is sent, started, run or written. The person sends the draft.
- There is one template per action and language. It names the upstream skill and, for Apply and Archive, the change and the registered repository's ID. No file content, task text, path or count enters a draft.
- **Continue in chat** needs an active change whose apply step waits on no artifact and whose tasks are not all checked; otherwise the header says why. **Archive** is offered for any active change and says how many tasks are unchecked, that none are written yet, or that this is not known. A change whose schema has no task list gets no such line. The draft text is the same in every case. Neither is offered for an archived change or before the change is read. On an archived change's map a document without a file is **Not written**: nothing waits there and nothing can be begun.
- If an apply list was cut to fit, Archive stays, Continue in chat is withheld and the header says that not all prerequisites are shown.
- There is no draft for one task or group: their names are written by others and may not enter a draft.
- Both need a change name (and repository ID) matching `^[a-z0-9][a-z0-9._-]{0,63}$`. Any other name gets no draft and an explanation.
- [Outcomes](project-plans.md#draft-prompt) are the same for every tool's drafts.

## Map for an OpenSpec change

The change map uses the plan map's canvas, toolbar, keyboard, touch and announcement rules ([map guide](map.md)). It never writes an artifact.

![The wide board with an open change beside the cards: on the left the plans as small maps with add-export selected and Start something new; on the right 2 of 4 tasks with a bar, the views Map, List, Document and History, the Map open on the work at hand, with arrows from Specs and Design to Tasks and on to the groups Export core and Documentation, and under it the documents as little pages beside what comes next with its boxes (synthetic example)](../images/openspec-change-map-board.png)

- **Bundles.** `createMapFrame` registers this map's frame, so only the rail and board carry map code. Work Status links the slot but must carry none. A change map has no Follow work.
- **Cards.** One per artifact in the reading's order, then one per group of tasks (a heading of a task file) with its ticks and how many are left. An artifact is **Written**, **Can be written now**, **Waiting** or **Skipped**; one that is not written has a dashed card. Tasks that are known only in part stand as one card without a total. The accessible name has the full name, the state and every missing prerequisite. A title takes two lines at most and is whole in its tooltip. The number of a group's heading is left out on compact cards, so the words have the room; the accessible name keeps it.
- **Arrows.** They come from the prerequisites the schema records, without [those other arrows already say](map.md#arrows). A group has arrows from what the schema asks for before the tasks, and none from another group, because no file records an order between groups. It is green once the prerequisite is written, and dashed when it was skipped.
- **What it waits for.** A waiting card counts only what it still needs (**Waits for 2**), and one that can be written now says **To write**; a written or skipped prerequisite does not count.
- **Under the map** stand the documents as pages, and beside them what comes next: the first group that is not done, with its boxes, once tasks can be worked on; before that the document that can be written now and what it unlocks. An archived change has the pages only.
- **Unknown.** If the schema or artifacts cannot be read, a prerequisite is not an artifact of the reading, an apply list was cut, or the graph cannot be laid out, no graph is drawn. The Map says why; it never shows a map with a missing arrow or a guessed group.
- **State.** Pan, zoom, selection and focus belong to one change in one worktree (`scopeKey`). They survive view switches and Refresh. A Refresh returns focus to the focused card once the reply is drawn, and a resize keeps it on the focused card or tool. A card's ID follows its artifact or group. If the selected one is removed, the selection goes with it and focus moves to the next card. A retired reading drops everything.
- **Size.** The plan limit on prerequisites per task does not apply; the OpenSpec reply budget bounds the graph. Duplicate cards, prerequisites that are not cards, and cycles are refused.
