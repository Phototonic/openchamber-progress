# Board

`ui/page` is the full-page library of plans. Rules for all views are in [shared rules](shared.md); search has its [own guide](search.md).

## Scope

- It reads all plans (50 per page, up to 10 pages) and is independent of the host's selected session. Host session changes never narrow the list or reset filters.
- The session filter goes to the service. Project and worktree filters are local. Location choices are built when Filters opens.
- Current and Archived plans never share a cache key. An older service is not asked for archived plans, and that is never shown as an empty archive.

## Plan list

- Each project is one listbox. A row has a named status mark, title, whole-plan count and a small [progress bar](plan-header.md#progress-bar), which is decoration. Location, owner session and live state are in its name. Failed, Cancelled, Unverified setup and Other setup stay visible as badges.
- In Current plans each project's Finished and Cancelled plans fold into **Finished · N**, closed at first. N counts loaded plans, not the library. The list header counts active plans only, so failed ones are left out. Failed plans stay outside the fold. Selecting a folded plan opens its fold once; closing the fold never deselects, archives or filters. A new scope or search starts with folds closed. Archived plans has no folds.
- **Continuity.** A background paint keeps the same connected list. Recency, counts, age and live text update inside it, and arrow keys follow the new order. Only membership, selection, title, group, language or badge changes rebuild a listbox. The selected option itself is never moved. A new account, store, binding, filter, mode or search replaces the reading at once.
- A listbox takes its active option only from a selected plan in that exact list. Enter without an active option does nothing. When a focused plan moves into a closed Finished fold, focus moves once to the fold's button with one explanation.
- **A plan that waits for the person** has the needs-you mark, **Waiting for you**, before what else goes on in it, its blocked tasks have their colour in the bar, and its badge has the same one. All of this comes from the Needs you reading; while there is none, the row shows what the list knows.
- **Needs you badges** count visible, count-authoritative inbox rows. Zero has none. The plus means that this plan's items may not all be read, never that older plans are unloaded.

## Layout and menus

- From 820 px the list sits beside the detail. Below it, rows collapse into a chooser named by plan title and active count. Selecting a plan there brings its detail into view once, unless the reader has scrolled or moved focus.
- The bar has search, **Filters**, **Needs you** and **Settings** (Language, [Planning tools](shared.md#planning-tools), Setup, Troubleshooting). Settings stays available in empty, setup and failed states. Setup or Troubleshooting opened before there is a plan stays open when the first list or the first plan arrives. Another account, store, list or plan closes it.
- The **Plans menu** ends the list header: Select plans, Tidy, Insights, [Plans & to-dos](#plans--to-dos) and [Today](#today), each only when it is offered. It is painted only with the plan list. The plan's **More** holds plan actions only.
- **Plan | Project plans** stands first in the plan column, over the list's heading and beside the Plans menu, and leads to [Project plans](project-plans.md#entry-and-leaving) and back. A project without a planning tool has no such line.
- During search the results own navigation and the chooser is absent.

![The top of the board's plan list in dark theme: the switch Plan and Project plans, and beside it the open Plans menu with Select plans, Archive closed plans…, Insights, Plans & to-dos and Today (synthetic example)](../images/board-plans-menu-project-plans.png)

## Plans & to-dos

**Plans & to-dos** shows one project's OpenChamber plans and to-dos in place of the plan detail, beside the reported plans. It is read-only: nothing can be created, ticked or synced.

- The entry beside a project's name in the plan list opens it. A project gets one once it is known to have plans or to-dos. Only the project of the selected plan is read (on an empty board, of the host's folder), and what was found is kept in the frame's memory for the visit, so entries do not come and go with the selection. Below 820 px, where the rows are hidden, the selected plan's project has it under the chooser. The Plans menu opens it for any project. All are absent without a listed project, during a search and when the host does not offer the reading.

- It opens on the project of the project filter, else of the selected plan, else of the host's folder, else the first one. **Project** switches; only the project shown is followed. While it is open, that project is marked in the list and no plan is selected. Entries are never joined across projects: two checkouts of one repository return the same entries, and unrelated projects can reuse a `shared:` ID.
- **Ready, Blocked, Done** follow OpenChamber: a to-do is blocked while any to-do in `dependsOn` is open, and an unknown ID counts as met. **Waits for** names the open ones. They use the task marks. A plan's to-dos stand together under its name.
- To-dos come first; from 640 px of width the plans stand beside them. Done to-dos, and plans with every step ticked, are folded at first. Plans under way come first, then those not started, then those without steps.
- A plan's thin bar and count are the plan file's own ticks. The tooltip and the spoken text say so. They never join a reported count. A plan without checkboxes has neither.
- An empty project is one line, and only when the host vouches for it. An incomplete list says so, with its numbers when they are known. Of a project with more than 200 plans or to-dos that was read to its end, it says that every reported entry is here and that OpenChamber doesn’t confirm so long a list is complete. Each group shows 20 entries, then **Show all**. A failed read keeps the last entries and offers **Try again**, a [retry that can clear by itself](shared.md#repainting).
- Opening it, or switching project, asks the host once, because it notices a plan edited as a file only when asked. Later edits of that kind can arrive late.
- **Back to plans**, a chosen plan, a filter, search, Insights or Project plans closes it. Opening moves focus to its heading, Back to the Plans menu. Below 820 px it takes the place of the rows. The project and the open groups are kept only while it is open.

## Today

**Today** takes the board's place and answers three questions across every project: what finished today, what is moving, and what is stuck or waits for the person. It is read-only and is on the board only. It uses only what agents reported, and has no score, streak or ranking.

- **Finished** has the tasks recorded as done in the chosen day, by plan, newest first, and the plans that closed that day. A task finished twice counts once, at its last finish, also when that is on a later day. One that was reopened, skipped or removed since keeps its row, says so and is not counted. A plan reopened since is not named as closed. A plan shows five tasks and a list twenty entries, then **Show all**, or 200 more at a time in a very long list.
- **Moving** has the tasks reported in progress, with who reported them and how long ago. Where no report that names the task can be proved to be its last one, the row says when the plan last reported. Tasks of [quiet plans](plan-header.md) stand in a fold of their own.
- **Stuck or waiting for you** is the [Needs you](needs-you.md) reading: the same rows, rule and count as its button. It leaves out rows hidden on this device and says how many. While that reading is incomplete it says so and offers **Load more**. A second rule for what waits must not be added here.
- The day is the reader's own, from midnight to midnight on this device; **Today** and **Yesterday** choose it. The page sends its two instants, so a day with a clock change is 23 or 25 hours long, and after midnight the day moves on. **Yesterday** changes only Finished. The other two sections say that they are about now.
- It shows every project whatever the board's filters are, and says so while a filter, a search or Archived plans is on. Archived plans appear only on the day they closed, marked **Archived**. Plans of another OpenCode setup are left out, with a line that says it.
- If anything was cut or unreadable, it says it is incomplete, counts carry a plus sign, an unread time is **Time unknown**, and an empty section does not claim that there is nothing.
- A row opens its plan at that task, on the view the plan opens on by itself: on the [Map](map.md) with the task's card chosen, focused and in view where tasks are linked, else at its row in the List. The view the plan was left on does not matter. A plan the list does not hold is read first, as from [Project plans](project-plans.md); if it cannot be opened, Today stays and says so.
- The day is read when Today opens and asked for again on the ordinary refresh, with the stamp of what is held. An unchanged day is one short reply and paints nothing. A refresh keeps focus, open folds and the row at the top of the window where it is. Nothing is read while Today is closed or the frame is hidden, and a late reply for another day, account or store is dropped.
- **Back to plans** returns to the board with its search, filters and selection as they were, and moves focus to the Plans menu. A filter, a search, Insights or Project plans closes Today too. The chosen day and open folds are kept only while it is open.
- The entry is there only when the service announces the [Today read](../contracts.md#today-additive-v2-read) and the OpenCode setup is verified.

![Today on the board: finished tasks by plan on the left, moving and waiting work on the right (synthetic example)](../images/board-today.png)

## Closed-plan Insights

**Insights** takes the board's place, with **Back to plans** beside its heading as in Today; focus then goes to the Plans menu. It compares up to six closed plans per page under the current filters, one page read at a time. If the page or filters change during a read, the page then shown is read next. An unknown duration reads **Unknown** and a measured zero **0 min**. Partial blocked time says **Covered revisions only**. Two tasks blocked for the same minute give two task-minutes. Selecting a title opens its History. There the median reported span of completed tasks always stands beside how many of them have timing evidence. Missed-report rates and reporter rankings are not offered, because the store does not keep the evidence. See the [contract](../contracts.md#closed-plan-insights).

![Closed plans with their reported spans, blocked task time and revision coverage](../images/closed-plan-insights.png)

![The same plans stacked on a phone, including unknown timing and measured zero](../images/closed-plan-insights-phone.png)
