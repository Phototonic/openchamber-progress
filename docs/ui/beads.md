# Beads issues

[Project plans](project-plans.md) lists the Beads epics of a project and shows for one epic Map and List: what can be picked up now, what waits and for what, and what finishing an issue would release. The entry, the folder, the cards, Refresh, the way back and the frame of an open plan are shared by all planning tools and described there; this page has what is Beads' own. The two reads, their bounds and the meaning of every state are in the [contract](../contracts.md#beads-issue-reading-additive-v2-read-revision-1).

- **Read-only.** No view claims, closes or edits an issue, and nothing is stored on the device. [Draft prompt](#draft-prompt) puts a sentence in the chat box and sends nothing; what an agent then does with the issue is between the person and the agent.
- **Beads' own states.** An issue's state is the one `bd` gave, never calculated here. It is never a plan's progress and never counts as reported work. `dependency-derivation.ts` decides nothing on this map.
- **Gate.** Epics are read only while ready health advertises `beadsIssues: 1`, and as [Planning tools](shared.md#planning-tools) says.

## Modules

| Module in `ui/shared` | Role |
| --- | --- |
| `beads.ts` | One reply as a tree: groups, arrows, what an issue releases, stable keys |
| `beads-copy.ts` | All words in three languages, with one sentence for each reason |
| `beads-shell.ts` | `BeadsReading`, one of the readers of Project plans: reads, what a failure leaves, retiring |
| `beads-epics-view.ts` | An epic as a card, and the header of an open one |
| `beads-list-view.ts`, `beads-map-view.ts` | List, and the words of Map |
| `beads-details.ts` | One issue in full, the same in List and Map |
| `beads-draft.ts` | The draft of a ready issue, in its details and on its card under the map |

Map is drawn by `dependency-map-supplied*.ts`, which every tool's plans share ([Dependency map](map.md#maps-with-supplied-states)).

## Reading and Refresh

- Reads happen when Project plans or an epic is opened, when **Finished** is opened for the first time, and on **Refresh**. There is no polling.
- What was read stays on screen while it is read again. **Refresh** keeps the epic, the selection, scroll and focus: every issue has a key made from the account, the store and its exact id.
- **What a failed read leaves.** A refused service, a store that is being written, or a reply without an epic keeps the last reading, with its own time and the reason above it. A store that can no longer be shown (gone, moved, another version) drops it.
- **Replaced and renamed.** Another store under the same folder sends the reader back to the list and says so. Finished epics of one store never stand beside the list of another: the older of the two is dropped and read again. An epic that is no longer listed says it was removed or renamed and the list is read again. A selected issue that left the epic says so once.

## Epics

- A card has the title, how many issues are done of how many and the bar; its accessible name also says how many are ready. Issues outside any epic are counted behind the list's ⓘ, or in the open when there is no unfinished epic, so a project of single tasks never looks empty.
- **The small map and Needs you on a card** come from the epic's own graph, read for the [first cards and those in view](project-plans.md#list), and only when the list was read whole. The service answers that from the reading it already keeps, without another `bd` run. If the store changed in between, it makes the one shared copy that opening the epic would make. **Needs you** means that the epic has an open gate that `bd` keeps for a person; the list alone does not know that, so it comes with the small map.
- The header has the epic's state only when it says more than its counts: waiting, on hold, done, unknown or a state of the project's own. An epic that is ready goes without saying.
- Which `bd` read them, and a store of the main checkout or of another listed folder, is behind the list's ⓘ.
- On the wide board the list's Refresh reads the open epic too. On the rail and the narrow board an open epic has its own. Its age is behind its ⓘ. A reason that list and epic share is said once.
- A folder without Beads, listed because Beads is set to **Always show**, says **No Beads plans in this folder.**
- Each reason has one short sentence that says what to do. Rare ones share a sentence, and their exact cause is behind the ⓘ.

## List

- One line for each issue, grouped by state in a fixed order: Needs a person, Ready, In progress, Waiting, On hold, Unknown, Not tasks, Outside this epic, Done. Empty groups take no room and Done is folded.
- Under the title is one line: what it waits for, or **Finishing this releases…**, else the issue it belongs to and its assignee, always marked as the one in Beads. The accessible name and the details, which open in place, have all of it.
- Every issue named in its details leads to that issue's row, which is opened and focused.

## Map

- One card for each issue with its state as icon and one short line. Arrows go from what comes first to what waits for it, without [those other arrows already say](map.md#arrows); conditional ones and those from children always stay. A pinned issue holds nothing back, so what it waits for is no reason to leave one out. Nesting is never an arrow; what an issue belongs to is in its accessible name and details. Related and discovered-from links are in the details only.
- An issue outside the epic, shown because it holds something back, has a dashed card and says **Outside epic**, or **By a person**. Something Beads does not list, or that is in another project, has such a card too.
- A link that counts only after a failure is dashed, and one that waits for the issues in another issue is dotted. Both are named below the map when they are on it, and in the details.
- A waiting issue says for how many things it waits, and **Deferred** where it only waits for a date. The arrows lead to them, some through other issues; the accessible name and the details say each of them, also those that come from an issue above.
- Cards without an arrow stand in rows below the linked ones, or [beside them](map.md#placing-the-cards) in a narrow frame, so a flat epic does not become one tall column. They have no numbers: `bd` gives no order.
- **Under the map** are up to three issues, by `bd`'s own states: **Ready**, **Needs a person**, **In progress**. A ready one has **Do this**; one that needs a person says that an agent cannot do it.
- Map and List share the selected issue. When the issues wait for each other in a circle, Map says so and offers List.

## Draft prompt

- An issue that `bd` calls ready has **Do this**, in its details and on its card under the map. No other state has it, and an epic as a whole has no draft. It is not on the closed rows, where one button for each ready issue would outweigh the titles.
- It appends one fixed sentence to the active chat's composer: read the issue with `bd show <id>` first, then work on it. Nothing is sent. How it is added, refused or left uncertain is [the same for every tool](project-plans.md#draft-prompt).
- **The id is the only thing from Beads in the sentence.** Titles, descriptions and names are written by others and could carry instructions, so none of them enters a draft, nor a path or a count.
- An id needs 1 to 64 letters, digits, `.`, `_` or `-`, with a letter or digit at both ends; `app-a3f8.1.2` is one. `bd` allows any text, and another id could read as an option of the command. Such an issue gets no draft and the details say so.
- List and Map share the result. Another issue, a state that is no longer ready, or leaving the epic drops it.

## Waiting and releasing

- A waiting issue names what holds it. A wait it has from an issue above it says that this one is held back: **Its parent … is waiting for …**; a gate says whether a person, a timer or a condition is needed; a wait for the issues in another issue says so, because that issue itself may already be closed.
- One link can give two waits for the same issue (the issue and those in it). Never key a wait by its issue id alone.
- **Finishing this releases** is said only when nothing else holds the other issue, or anything it belongs to, in what was read. Otherwise the issue is under **Also waiting for this**.
- An unknown state says why in one sentence. It is never shown as ready or waiting.
