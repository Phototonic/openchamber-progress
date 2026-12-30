# Progress views

Agent Progress has three guest frames: the right rail (`ui/panel`), Work Status (`ui/status`) and the full-page board (`ui/page`). These guides hold the interface rules that a change must keep. [contracts.md](contracts.md) is the authority for data, permissions and wire formats; where the two overlap, it wins.

Read [shared rules](ui/shared.md) first, then the guide for the part you change. Change the guide in the same commit as the behaviour. Write the current rule and its reason. Leave out history, test lists and what the code already says.

| You are changing | Read |
| --- | --- |
| Refresh, polling, caches, repaint, focus restoration, storage, source trust, failure states, menus, overlays, test hooks | [Shared rules](ui/shared.md) |
| Title line, **From plan**, state word, quiet plans, turn note, Finish as cancelled, sidebar marks | [Plan header and status](ui/plan-header.md) |
| Rail scope, plan choice, More menu, footer bar and sheets | [Right rail](ui/rail.md) |
| Plan list, projects, Filters, Plans menu, Insights, Plans & to-dos, Today | [Board](ui/board.md) |
| Search form, scope, results and freshness | [Board search](ui/search.md) |
| Compact card, Automatic choice, height | [Work Status](ui/work-status.md) |
| Task rows, readiness, assignments, motion, elapsed time and durations | [Tasks](ui/tasks.md) |
| Map layout, arrows, gestures, keyboard, child plans, completion preview | [Dependency map](ui/map.md) |
| Document, Find, capture comparison, History, Timeline, digests, Since you last looked | [Document and History](ui/document-history.md) |
| Inbox membership and counts, Hide, blockers, device records | [Needs you and Blocked](ui/needs-you.md) |
| Sub-agent cards, delegation notes, the plus on counts | [Sub-agents and count qualification](ui/subagents.md) |
| OpenChamber's workflow runs of a session, opening one | [Workflow runs](ui/workflow-runs.md) |
| Copy update, Handoff note, composer text, session menu, linked work | [Summaries and sessions](ui/summaries-sessions.md) |
| The one list of all planning tools' plans, and plans kept in files | [Project plans](ui/project-plans.md) |
| Change views, workflow drafts, change map | [OpenSpec changes](ui/openspec.md) |
| Beads epics, their issues in Map and List, what waits and what is released | [Beads issues](ui/beads.md) |
| Setup, migration, Troubleshooting | [Setup screens](ui/setup.md) |
| Archive, restore, delete, Tidy, Select, Undo | [Closed-plan cleanup](ui/cleanup.md) |
| Words, languages, accessibility, phones | [Language, accessibility and phones](ui/language-accessibility.md) |
| Drivers, performance limits, what a check proves | [Testing](ui/testing.md) |

## Composer mentions and session actions

A mention adds a plan's recorded progress to your message. Type `@` and a plan title or ID in the composer, then choose a row. A chip with a short code and the plan title appears in the draft.

- Click the chip to see the plan's current progress in the Agent Progress panel. Choose **Show current session**, or switch chats, to return.
- **Open Agent Progress**, in the session menu's **Export** submenu, shows that session in the panel and keeps it there when you switch chats. Choose **Show current session** to follow your chats again. If the session belongs to another project, that may not work: the panel then asks you to close and reopen it.
- The message carries the progress as it was when you chose the plan. Delete the chip to leave it out.
- The link in the draft opens this page. It is not a copy of your plan, and it gives nobody access to it.
- If the plan cannot be read, the panel says so and tries again.
- **Insert handoff** and **Insert progress update**, in the session menu's **Export** submenu, add the clicked session's plan to the active chat's draft. Nothing is sent until you send it. Review recorded titles before you share them.

A saved progress report in the chat opens to a card with the plan's title and an **Open** button, which shows that plan in the panel.

The rules behind this are in [composer text and session actions](ui/summaries-sessions.md#composer-text-and-session-actions).

## Modules

| Module in `ui/shared` | Role |
| --- | --- |
| `app.ts`, `refresh.ts` | Frame lifecycle, list refresh and when to paint |
| `view-context.ts` | The types between a surface and the frame: `ViewSpec`, `ViewContext` and the parts they name |
| `plan-details.ts`, `plan-documents.ts`, `plan-activity.ts`, `plan-cleanup.ts`, `summary-preview.ts`, `setup-status.ts` | One job of the frame each: its state, limits and disposal |
| `paint-hold.ts`, `reading-continuity.ts`, `focus-handoff.ts`, `focus-targets.ts` | What a repaint must not disturb |
| `adapter.ts`, `source.ts` | Wire validation (only here) and paged reads |
| `model.ts`, `progress-projection.ts`, `dependency-derivation.ts`, `readiness.ts` | Pure view model and readiness |
| `clipboard.ts` | The one way to copy text, through the host |
| `components.ts`, `primitives.ts`, `overlay.ts`, `*style.ts`, `phone-layout.ts` | Small DOM pieces and styles |
| `progress-shell.ts`, `reading-ui.ts` | Frame around a plan: menus, panels, open explanations |
| `plan-pane.ts` | One builder of Map, List, Document and History for the rail and the board |
| `plan-detail.ts`, `plan-header.ts`, `plan-links.ts`, `task-rows.ts`, `completion-view.ts` | One plan's task list, heading, sessions and rows |
| `document-view.ts`, `history-view.ts`, `notices.ts`, `view-copy.ts` | Document, History, loading and failure notices, and their words |
| `live.ts`, `scope.ts`, `census*.ts`, `runs.ts`, `subagents.ts` | Host sessions, placement and sub-agents |
| `plan-card.ts` | Which plan a report card in the chat opens |
| `host-reads.ts` | OpenChamber's own project knowledge and workflow runs |
| `project-knowledge.ts`, `session-plan-link.ts` | The project knowledge a frame follows, and the **From plan** line. The board's view of it is `ui/page/project-plans.ts` |
| `workflow-runs*.ts` | The runs of the session on screen: state, then rail sheet and board line |
| `observed-waits*.ts` | Sub-agents and runs that wait for the person: what they are and how they count, then their rows in Needs you |
| `dependency-map*.ts` | Map logic, layout, interaction and renderer |
| `search*.ts`, `cleanup*.ts`, `inbox*.ts`, `change-digest*.ts`, `capture-comparison*.ts`, `return-summary*.ts`, `summary.ts` | One feature each: logic, and its view where split |
| `project-plans-*.ts` | Project plans: shell, list, shared parts and the reader of plans kept in files ([modules](ui/project-plans.md#modules)) |
| `openspec*.ts` | OpenSpec model, reader and its four views |
| `beads*.ts` | Beads model, words, reader and views ([modules](ui/beads.md#modules)) |
| `setup*.ts`, `managed-copy.ts`, `storage-care.ts`, `reporting-health*.ts` | Setup, its Storage part and Troubleshooting |
| `i18n.ts`, `language.ts`, `format.ts` | Language and formatting |

## Host subscriptions

OpenChamber accepts 32 live subscriptions per frame, counted over every kind, and refuses the next one.
`live.ts` uses at most 30: one for the project list, the surface's session streams (Board 16, sidebar 4,
Work status 2) and the rest for finding worktrees. The other two (`RESERVED_SUBSCRIPTIONS`) stay free for
one project's knowledge and one session's workflow runs.

Worktrees are therefore looked up for the first 13 configured projects on the Board, 25 in the sidebar and
27 in Work status, in OpenChamber's project order. For a later project, a plan recorded in one of its linked
worktrees is matched to it only through a session the host lists; otherwise its project stays unknown.
Plans recorded in the project's main folder are not affected.

## Project knowledge and workflow runs

`host-reads.ts` is the only place that calls these host reads. It checks and bounds every snapshot.

- `watchKnowledge` and `watchWorkflowRuns` follow **one** project or session, the one on screen, and hold one
  slot each. Changing it drops the old data at once and ignores late replies. Dispose them with the frame,
  and call `restart` wherever `LiveWorkspace.restart` is called, or `reset` when the account, store or binding
  changed.
- A reading says what it is: `loading`, `ready`, `failed` (with the last data, if the host kept any),
  `unavailable` (workflows are switched off), `missing` (project or session gone), `not-approved` or
  `unsupported`. Show "none" only when `provenEmpty` is true.
- `coverage` is `partial` when entries are missing and `unproven` when the host does not vouch for the list. It never
  vouches for one of more than 200 entries (`longKnowledge`), so that case has its own words. On a single page the
  missing word has a cause, such as an unreadable shared plans folder.
- A project ID encodes the project's folder path. Never put one in a handoff, an export, a log, a URL or
  stored state, and never show the host's own error message.

`project-knowledge.ts` holds the frame's one knowledge watch (`vc.knowledge`; Work Status has none). After each
paint the frame asks the view's `wantKnowledge` for the project on screen.

- The subscription carries only the first 200 plans and to-dos. A longer project is read page by page before
  anything is shown, and again after a change, at most once per ordinary refresh. OpenChamber announces only changes to
  those first 200, so a longer project is also read again once a minute while the frame is visible: a renamed plan
  further down can show its old title for that long. If a read fails, the
  last full one stays as not current and the read is tried again. Without one, what was read stands as incomplete.
- A hidden frame reads nothing: the read in flight stops before its next page and starts over when the frame is shown.
- A session change only registers again (`restart`). A new account, store or binding calls `reset`, which drops
  everything read before at once, also for the same project ID.
- `projectOf` places a session. After a restart it keeps the same session's project until the host's list is back.
- Open a plan with `openPlan` only. It says once why OpenChamber did not open it.
