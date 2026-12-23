# Beads issues

The rail and the board can read the Beads issues of a project. They show its epics and, for one epic, Map and List: what can be picked up now, what waits and for what, and what finishing an issue would release. Work Status never has the entry. The two reads, their bounds and the meaning of every state are in the [contract](../contracts.md#beads-issue-reading-additive-v2-read-revision-1).

- **Read-only.** No view claims, closes or edits an issue, and nothing is stored on the device. [Draft prompt](#draft-prompt) puts a sentence in the chat box and sends nothing; what an agent then does with the issue is between the person and the agent.
- **Beads' own states.** An issue's state is the one `bd` gave, never calculated here. It is never a plan's progress and never counts as reported work. `dependency-derivation.ts` decides nothing on this map.
- **Gate.** The entry shows only while ready health advertises `beadsIssues: 1`, and as [Planning tools](shared.md#planning-tools) says. If the service stops advertising it, the entry goes and the reading closes.

## Modules

| Module in `ui/shared` | Role |
| --- | --- |
| `beads.ts` | One reply as a tree: groups, arrows, what an issue releases, stable keys |
| `beads-copy.ts` | All words in three languages, with one sentence for each reason |
| `beads-shell.ts` | `BeadsReading`: entry, reads, Refresh, scope, retiring |
| `beads-epics-view.ts` | List of epics, chooser, header, the reading line |
| `beads-list-view.ts`, `beads-map-view.ts` | List, and the words of Map |
| `beads-details.ts` | One issue in full, the same in List and Map |
| `beads-draft.ts` | The draft of a ready issue; its row and result are `compose-draft.ts`'s, which OpenSpec changes use too |

Map is drawn by `dependency-map-supplied*.ts`, which it shares with OpenSpec changes ([Dependency map](map.md#maps-with-supplied-states)). The Beads and OpenSpec views never import each other; the shell takes the reading gate and the folder rules from the OpenSpec shell.

## Entry, scope and leaving

- The entry stands beside OpenSpec changes: in **More** on the rail and in the Plans menu on the board. Only one of the two is open at a time. Back, Escape, the 820 px breakpoint and what closes the reading are as for [OpenSpec changes](openspec.md#entry-and-leaving).
- Only a folder the host lists exactly is read. The rail reads the session's folder. The board starts on its own folder, else the first listed. If that one is known not to use Beads, it starts on the first that does. **Show Beads issues of** changes it.
- A project without Beads says one line, **This project does not use Beads.** The wide board then has no second column, as there is no epic to choose. Nothing of Beads is read before the entry is opened.

## Reading and Refresh

- Reads happen when the list or an epic is opened, when **Finished epics** is opened for the first time, and on **Refresh**. There is no polling.
- What was read stays on screen while it is read again. **Refresh** keeps the epic, the selection, scroll and focus: every issue has a key made from the account, the store and its exact id.
- **What a failed read leaves.** A refused service, a store that is being written, or a reply without an epic keeps the last reading, with its own time and the reason above it. A store that can no longer be shown (gone, moved, another version) drops it.
- **Replaced and renamed.** Another store under the same folder sends the reader back to the list and says so. Finished epics of one store never stand beside the list of another: the older of the two is dropped and read again. An epic that is no longer listed says it was removed or renamed and the list is read again. A selected issue that left the epic says so once.
- A different account or session closes the reading. Another folder drops it and reads the list. A late reply paints nothing.

## Epics

- A row has the title, how many issues are ready and how many are done. Finished epics are folded and read only when opened. Issues outside any epic are counted in one line, so a project of single tasks never looks empty.
- The header has the epic's state only when it says more than its counts: waiting, on hold, done, unknown or a state of the project's own. An epic that is ready goes without saying.
- The line above the epics says which `bd` read them, whether from the main checkout or another listed folder, when, and has **Refresh**. On the wide board that one Refresh reads the list and the open epic, and the epic shows its own age only when it differs by a minute or more. On the rail and the narrow board an open epic has its own age and Refresh, with **All epics** beside them. A reason that both share is said once.
- Each reason has one short sentence that says what to do. Rare ones share a sentence, and their exact cause is behind the ⓘ.

## List

- Issues are grouped by state in a fixed order: Ready, In progress, Waiting, On hold, Unknown, Not tasks, Outside this epic, Done. Empty groups take no room and Done is folded.
- Under the title: what it waits for, or **Finishing this releases…**, then the issue it belongs to and its assignee. An assignee is always marked as the one in Beads.
- A row opens in place. Every issue named in its details leads to that issue's row, which is opened and focused.

## Map

- One card for each issue with its state as icon and word. Arrows go from what comes first to what waits for it. Nesting is the line **In …** and never an arrow. Related and discovered-from links are in the details only.
- An issue outside the epic, shown because it holds something back, has a dashed card and says **Outside this epic**. Something Beads does not list, or that is in another project, has such a card too.
- A link that counts only after a failure is dashed, and one that waits for the issues in another issue is dotted. Both are named below the map when they are on it, and in the details.
- A long reason takes a second line on its card before it is shortened. It takes the place of the line below it, unless that line says how many more waits there are. A compact card has no line below and keeps a long reason on one line under a two-line title. The accessible name and the details always say all of it.
- Cards without an arrow stand in rows below the linked ones, so a flat epic does not become one tall column.
- Map and List share the selected issue. When the issues wait for each other in a circle, Map says so and offers List.

## Draft prompt

- The details of an issue that `bd` calls ready have **Draft prompt**, in List and in Map. No other state has it. It is not on the closed rows, where one button for each ready issue would outweigh the titles.
- It appends one fixed sentence to the active chat's composer: read the issue with `bd show <id>` first, then work on it. Nothing is sent. How the draft is added, refused or left uncertain is as for [workflow drafts](openspec.md#workflow-drafts), and so is the active chat, which can work in another folder than the one shown.
- **The id is the only thing from Beads in the sentence.** Titles, descriptions and names are written by others and could carry instructions, so none of them enters a draft, nor a path or a count.
- An id needs 1 to 64 letters, digits, `.`, `_` or `-`, with a letter or digit at both ends; `app-a3f8.1.2` is one. `bd` allows any text, and another id could read as an option of the command. Such an issue gets no draft and the details say so.
- List and Map share the result. Another issue, a state that is no longer ready, or leaving the epic drops it.

## Waiting and releasing

- A waiting issue names what holds it. A wait it has from an issue above it says that this one is held back: **Its parent … is waiting for …**; a gate says whether a person, a timer or a condition is needed; a wait for the issues in another issue says so, because that issue itself may already be closed.
- One link can give two waits for the same issue (the issue and those in it). Never key a wait by its issue id alone.
- **Finishing this releases** is said only when nothing else holds the other issue, or anything it belongs to, in what was read. Otherwise the issue is under **Also waiting for this**.
- An unknown state says why in one sentence. It is never shown as ready or waiting.
