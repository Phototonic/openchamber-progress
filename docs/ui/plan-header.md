# Plan header, status and cancellation

The header is shared by the rail and board. The [status word](#plan-status-word) is also used in Work Status and, as wording, in sidebar marks.

## Header line

- The title appears once: in the chooser, or as text when there is one plan. A long title is shortened visually and keeps its full text. `plan-title` stays as a focus target. The rail chooser's name includes the position.
- On the rail the state word, the chips and the switch stand beside the name while all of it fits; what does not fit goes on the next line, close under it, so that the map gets the height. More keeps its corner. Meta line and turn note take whole lines under them.
- The DOM order is state word, linked-work chips, then the [progress line](#progress-bar), which leads with the count. The whole-plan count is the header's only fraction; there is no counts line under the bar.
- The meta line holds location (board), a quiet or stale age, a closed plan's reported span and source warnings. Only an active plan with a report older than one hour shows an age. Items wrap whole. Separators are decoration and never start or end a line or enter a control's name.
- **Plan | OpenSpec** ends the state line when the plan [follows an OpenSpec change](openspec.md#from-a-plan); on the rail it is **Plan | Project plans** for any other plan while Project plans is offered. The board has that switch over its plan list.
- **From plan: …** is the last item (see [below](#from-plan)).
- The header keeps its height while detail loads; a failed read releases the reserved line.
- **Under a panel with its own subject** (Setup, Troubleshooting; on the rail and the board) only the title, muted, the chooser, More and the switch are left. State word, count, bar, chips, meta line, turn note and a closed plan's Archive and Delete in More are absent: two scores of different things would stand over each other, and two actions named Archive. The panel's name is the main heading. An open delete confirmation stays. Leaving the panel brings all of it back. Sessions is about the plan, so there the header stays whole. [Project plans](project-plans.md#entry-and-leaving) on the rail has the switch in the title's place.

## Progress bar

`progress-bar.ts` draws the plan's counts on the rail, the board, the board's plan list and Work Status, and those of [Project plans](project-plans.md) on their cards and heads. The count stands before it: done over total, large on the rail and board.

- **One block per task**, sorted by state: done, in progress, blocked, the rest, and skipped last, outlined and never counted as done. When blocks would be too narrow to tell apart, one part per state takes their place, in proportion. The width decides, not the number of tasks.
- **Buttons.** With complete task rows, blocks wide enough to press choose their task: on Map it is selected, elsewhere it is revealed in List. The bar is one Tab stop; the arrow keys, Home and End move inside it. A press just above or below a block counts as that block. Under a finger that makes a block at least 24 px wide and 44 px high. With counts only, narrow blocks, or in the plan list and Work Status, the bar is a drawing.
- **Words.** The bar's name says every count, whatever is drawn, and each button names its task and state. List holds the same tasks as text. Forced colours keep the states apart by fill and outline.
- On a rail up to 480 px high and at least 600 px wide (a phone on its side) the bar and its count are smaller, so that the map keeps the height.
- Blocks in progress shimmer only under the [reported-work gate](tasks.md#reported-in-progress-motion).
- While the map shows [an earlier moment](document-history.md#replay), the count, the bar and the state word show that moment too, without motion.

## From plan

When you start a session from an OpenChamber plan (**Implement** or **Improve**), OpenChamber stores that session on the plan. The line names these plans for the main session of the plan it stands under, also when the rail shows a plan that the selected session only helps with. Without a reported plan the rail names them for the selected session. A plan read by its own address (a mention or a chat card) has no line. Choosing a title opens the plan in OpenChamber's Project knowledge, which takes the place of the rail.

- OpenChamber keeps only the **last** session of a plan and does not check it. An older session loses its line, and several plans can name one session: the line shows the first title and **+N more**, which opens the rest in place. The line proves nothing about tasks, and nothing is derived from it.
- Without a match, or without a readable list, there is no line and no message.
- It appears only for the verified source. A plan opens only in the project OpenChamber currently shows; otherwise the reason is **Open a session in that project first.** A deleted plan says so.

## Plan status word

One word describes the plan's **report**. `plan-status.ts` decides it once. The first rule that applies wins:

| Reported fact for this plan | Word |
| --- | --- |
| Finished, failed or cancelled | **Done**, **Failed**, **Cancelled** |
| Active, with a Needs you request that counts on this device | **Waiting for you** |
| Active, and complete matching detail shows every remaining task blocked | **Blocked** |
| Active, and [quiet](#plans-with-no-recent-reports) | **Idle** |
| Otherwise active | **In progress** |

- Only this plan's own facts count. Another plan's request, live activity, chat questions and titles never change the word. Missing or stale evidence cannot prove Waiting for you or Blocked.
- In progress is the lifecycle, not a claim that something runs. Idle describes a gap in reports, not a stalled agent. A plan can read **In progress 3/3** until an outcome is recorded.
- No plan, loading or a failed first read shows no word. List rows, pickers, search, History and Archived plans keep the lifecycle wording.
- The word adds no read, timer or announcement, and reads without colour.

## Plans with no recent reports

- An active plan is quiet seven full 24-hour days after its stored report, by the browser clock. Invalid and future times do not count. The label **No reports for N days** describes a timestamp, not activity or an outcome. Its tooltip has the absolute time.
- **Hide quiet** is on at first. It applies to the rail's and board's choices, lists and search, never to Work Status or Needs you. If it hides the saved rail plan, the Automatic rule chooses among the rest and the saved choice is kept.
- When it leaves nothing, the view says so and offers **Show all plans**, which turns off only this filter.
- Changing it retires a search and offers **Refresh search**. Bulk cleanup is unavailable for that search until it is refreshed. Changing the choice back does not restore it. In search, quiet hits are removed before they are counted, with one cutoff time for the whole search.
- Its record and failures are described in [device records](needs-you.md#device-records).

## Turn ended with tasks still marked working

A valid [turn observation](../contracts.md#turn-observation-additive-v2-read) adds one muted sentence, such as **Turn ended; 3 tasks still marked working**. It never says that a session is stuck, idle or gone, or that a task failed. It changes no status, count, age, filter, export or row, and is not a live region or control.

- It shows only for an active, visible plan at the exact revision and cleanup generation, after a successful refresh, with recording on.
- Its source is the current list row, or during search the selection's latest freshness row. Remembered lists, search hits and cached details never supply it. A mismatched annotation is ignored without failing the read. A failed refresh hides the note.

## Finish a plan as cancelled

**More → Finish as cancelled** is separate from archive and delete. It shows only for the selected, visible, active plan of the verified source, with recording on and `planUserCancel: 1`. See the [contract](../contracts.md#quiet-plans-and-user-cancellation-additive-revision-1).

- The confirmation names the plan and says that unfinished tasks and history stay, running agents are not stopped, and the coordinator can reopen the plan on request. Focus starts on **Keep plan active**. Keeping it, or Escape, sends nothing. Focus then returns to **More**.
- The confirmation is bound to account, store, binding, selection, scope and both revisions. A change, hiding or a lost capability retires it. There is one request at a time, and a late reply changes nothing.
- A refusal and an unconfirmed result have different messages, and neither retries. Success makes one ordinary refresh.
- History says **Cancelled by user** only for a recorded user cancellation. Reopening is a coordinator report, not a UI action.

## Sidebar marks

OpenChamber draws the marks; no guest draws a badge. The rules are in the [contract](../contracts.md#host-sidebar-marks). `service/session-plan-mark-design.ts` makes a payload without a URL, plan title or task text.

| State | Host icon | Tone |
| --- | --- | --- |
| `needs-you` | `user` | `warning` |
| `blocked` | `pause` | `warning` |
| `in-progress` | `list-check-2` | `neutral` |

- Each state has its own shape, different from the host's own row icons. Blocked is not a lock, because that would suggest granting access. In progress is not blue, because blue is the host's live state.
- The tooltip says that the state was *reported*. The count is left out when the total is zero or inconsistent. A mark has one tooltip and the service cannot read the device language, so it is English.
- Marks are read-only for pointers: on hover the host covers them with its actions.
