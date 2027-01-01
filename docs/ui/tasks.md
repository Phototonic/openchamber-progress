# Task list, readiness and times

The List on the rail and board. It is built from complete detail for one revision (`progress-projection.ts`). It reads nothing extra and stores nothing.

## Progress list

- **One row per task.** Every task has exactly one canonical row, and details open in that row. Attention order and plan order are never drawn together.
- **Groups** in attention order: **Now** (reported working), **Blocked**, **Up next** (pending), then **Done** and **Skipped**. These two are open in a plan of up to 20 tasks and folded in a longer one, until the reader chooses. Recorded order is kept inside each. Empty groups are not drawn. Closed plans and invalid readiness say In progress, Blocked, Pending, Done and Skipped. A plan with only groups shows its hierarchy. An item with an unknown parent stays at the top level; no ancestor is invented.
- **Counts** always cover the whole plan. There is no percentage. A zero total says "No tasks reported". **All done** needs a nonzero total with nothing remaining and nothing skipped. Skipped is never done.
- **Rows** are one compact line: a named status mark, the literal title, a bar, one time or readiness word and the assignee's badge. The bar compares the task's reported time with the longest in this plan; it is not progress, is hidden from assistive technology, and is empty without a time. If no task has a minute of reported time, no row has a bar. The badge has the agent's initial, or a person when no agent is known; its name is in the tooltip and the accessible text. A row has no chevron; activating it anywhere opens its facts. Its expanded state comes from native `details`, not from `aria-expanded`. Facts are built on opening and removed on closing. Filtered rows stay in the page as `hidden`.
- **Facts**: reason, next step, reported wait and reporter for a blocker; **Needs first** and **Unlocks** as chips with the state mark of each task; group; assignee; and child plans. What describes the record and not the work stands in a closed fold, **About this report**: who reported the task, that no prerequisites are recorded, how long it was reported in progress, and the way to its report history. A relayed report names both the reporter and the child. Unknown values say Unknown. The assignee line is absent when there is no recorded assignee and no link.
- **Filters** intersect. On an active plan with valid readiness, every blocker stays listed while a filter is active, marked "kept in view" and counted apart; it is never a match. A chosen state that has no tasks left stays chosen and says so. The **Show unfinished tasks only** toggle (`list-filter-unfinished`) shows only in List.
- **Not mounted.** The rail and board have no task-view panel, plan-order or participant switch, expand/collapse all or per-task copy. Some of that code remains for the projection and tests; do not describe it as a control.
- **Loading.** Without complete matching detail there are no rows, chips or completion marker, only loading or an error with **Try again**.
- **Focus.** `item-<id>` (`tabindex=-1`) is the only programmatic target of reveals. A chip keeps focus when it toggles.

## Readiness

Readiness classifies the tasks of an **active** plan from recorded prerequisites. It is not permission to start, proof that every real prerequisite is known, or a completion claim. Closed plans, Work Status, board rows, Document and History have none.

- **Input.** Complete detail at the same plan and revision. Only declared direct prerequisites count: local `dependencies`, or an opted-in `requires` reference to another plan in the same source. Nothing is inferred from activity, age, ancestry, titles or directories.
- **Precedence**, first match wins:
  1. plan not active: nothing; detail loading, failed or for another revision: no list;
  2. duplicate IDs, a self-prerequisite or a cycle: "Readiness is unavailable for this report", with tasks as reported and no repair;
  3. groups, and working, done or skipped tasks: not classified;
  4. reported `blocked`: **Blocked**, even when every prerequisite is done; never cleared automatically;
  5. a skipped prerequisite: **Waiting — skipped prerequisite**;
  6. any other prerequisite not explicitly done, unavailable or a group: **Waiting on prerequisites**;
  7. otherwise, with complete evidence: **Ready to start**.
- **Other plans.** A prerequisite in another plan shows as a source-qualified reference with its status or **Unknown**, never as a button to a local task with the same ID. Unknown keeps a task waiting. Remote cards and arrows never enter the graph. During search these facts ride on the freshness read. Older services give local advice only. See [cross-plan prerequisites](../contracts.md#cross-plan-prerequisites-planrelations1).
- **Shared derivation** (`dependency-derivation.ts`) serves the list, map and summaries. An invalid graph gives no partial result. Groups have no depth. An unresolved or group reference makes the depth unknown for all dependents. `unlocksNext` lists pending tasks whose only unfinished prerequisite is this task; it is hypothetical. Closures are walked on demand, never computed for all pairs.
- **Honest copy.** An omitted or empty list says `No prerequisites recorded` wherever it is named, in List under About this report, never "none" or "needs nothing". An unresolved ID says "Prerequisite task unavailable" without a link. Data kept under the stale banner is labelled as last reported, not a recommendation. A newer revision never reuses an older result. Nothing is classified while a detail page is pending.
- **Assignment** comes only from the item's recorded `assigneeSessionId`. A linked session reads "Linked to … (no recorded assignment)", on a line of its own under "Not recorded", and is never an assignee. "The selected session" needs the same recorded session and the verified source; the board uses it only with an explicit session filter. A plan from another or unverified source never borrows this host's titles. Reports are named apart from assignment and never add tasks or counts.
- **Navigation.** Prerequisite and Unlocks buttons act only inside their own plan article (same source, plan and revision). They clear the hiding filter, open ancestors and focus the row, with no request or route. A button from a replaced paint does nothing. A refresh never moves focus.

## Verified task assignments

Map cards and the opened facts of List rows can show, for example, **Assigned to reviewer · Running**. A closed List row has the assignee's badge, which says the same in its accessible text. The words after the name are the session's last reported state; task status still comes from reports. The plan needs a current recorded assignee and either a verified delegation for this revision or an explicit link between that session and task. The host must place the agent under the plan's owner in the verified source with complete project coverage. A routine refresh keeps the line while that coverage holds.

![List row of a ready task with the badge of its assigned reviewer](../images/task-assignment-state.png)

### Latest tool call

While the assigned session is running, the task's opened facts say what it called last, for example **Latest: edit · src/pages/home.tsx**. Sub-agent cards and the details of a selected map task show it as one quiet line ([Sub-agents](subagents.md#cards), [Map](map.md#assigned-sessions-on-the-map)).

- **What it is.** The host's optional `tool` of a session record: the call running now, or the one that ended last while the agent thinks. The word is therefore "Latest", never "now" or "working on", and there is no time, because the host gives none. The host never includes a shell command's text.
- **Whose.** Only a session that the rules above, or a sub-agent card's own, already prove and that is running. Never a link, an unverified assignee or a reporter.
- **When there is none.** An older host, no call, a session that is not running, a snapshot that is not current, or another project shows no line, never an earlier call. A routine reload of a complete snapshot keeps it, exactly as it keeps the word Running.
- **Values.** Checked where the session records are read (`live.ts`): a name of at most 64 characters and a path of at most 1,024, without control or direction characters. A doubtful name drops the line, a doubtful path only the path. They are kept beside the records, so nothing that compares, counts, copies, stores or sends sessions sees them.
- **Reading it.** One line of fixed height. A long path is cut on its left, so the file name stays; the whole path is in the title and in the text for assistive technology. In a card, which is itself a control, the line is hidden from assistive technology, because a focused control whose name keeps changing would be read again and again. Opened facts have it as **Latest** instead. A closed List row does not show it.
- **It never changes** status, counts, readiness, filters, summaries, copied text or stored data. How it is written: [Repainting](shared.md#repainting).

## Task discovery origins

An expanded task can show **Discovered while working on** and, on the original task, **Work discovered**. The coordinator records this explicitly. It never affects readiness or counts. Removing either task retires the link, even if its ID is reused. See the [contract](../contracts.md#task-discovery-origins).

![Migration task with its recorded installer origin](../images/task-discovery-origin.png)

## Reported in-progress motion

Motion marks work that agents **reported** as in progress. It never means that a model is running. Session chips stay still.

- **Gate** (`showsLiveness`): the plan is active with working tasks, the last read succeeded and capture is on. The plan then has `data-motion="on"`. Report age is not an input.
- One 2.4 s period moves the sheen of the bar's blocks in progress, the working mark's dot in Now, the status text and the map's dashes. List keyframes change only `transform` and `opacity`. Task titles are never tinted or pulsed. Widths, counts and arrows never grow, so motion cannot look like progress. There are no completion effects.
- The text pulse never drops below the text token's own contrast.
- A repaint keeps one phase, aligned to the document timeline, without a timer or animation-frame loop. Reduced motion and a hidden or disposed frame (`html[data-ap-hidden]`) remove every animation, pseudo-elements included.

## Elapsed time

The optional [`timing`](../contracts.md#optional-reported-working-timing) shows how long a task has been *reported* in progress. It is never CPU, token or model time, or proof that work continued.

- It shows on Now rows and their facts as whole minutes, never seconds. A lower bound has a plus. Work Status shows only the age of the last report.
- A reply without `timing` shows no label. A working task without a usable entry says "time unknown", never zero. That includes a start later than the reply's own read time.
- Each entry is anchored to the service clock plus local monotonic time, never browser wall time. The anchor lives in the detail cache.
- One 30-second ticker per frame updates ages and elapsed text in place. It runs only while the frame is visible and has such a label. It never repaints or sends a request.

## Reported durations

The optional [`reportedDurations`](../contracts.md#reported-durations-revision-1-additive-v2-detail-read) are fixed wall times between reports, not active work or estimates.

- Only the rail and board ask, on the first detail page, when health advertises `reportedDurations: 1`. A restarted read drops an earlier page's values. Spans join only current done tasks. Invalid values read as unknown and never fail the detail.
- A closed plan's header says how long it ran between reports. An active plan shows no plan figure, because a first-to-latest span can be shorter than a live timer.
- Done rows show their own span on active and closed plans. Skipped rows, groups, summaries, exports, counts and Work Status show none.
- Missing proof is "unknown", never zero. The labels are not ticked.
