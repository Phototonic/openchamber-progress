# Progress views

Agent Progress has three guest frames: the right rail (`ui/panel`), Work Status (`ui/status`) and the full-page board (`ui/page`). These guides hold the interface rules that a change must keep. [contracts.md](contracts.md) is the authority for data, permissions and wire formats; where the two overlap, it wins.

Read [shared rules](ui/shared.md) first, then the guide for the part you change. Change the guide in the same commit as the behaviour. Write the current rule and its reason. Leave out history, test lists and what the code already says.

| You are changing | Read |
| --- | --- |
| Refresh, polling, caches, repaint, focus restoration, storage, source trust, failure states, menus, overlays, test hooks | [Shared rules](ui/shared.md) |
| Title line, state word, quiet plans, turn note, Finish as cancelled, sidebar marks | [Plan header and status](ui/plan-header.md) |
| Rail scope, plan choice, More menu, footer bar and sheets | [Right rail](ui/rail.md) |
| Plan list, projects, Filters, Plans menu, Insights | [Board](ui/board.md) |
| Search form, scope, results and freshness | [Board search](ui/search.md) |
| Compact card, Automatic choice, height | [Work Status](ui/work-status.md) |
| Task rows, readiness, assignments, motion, elapsed time and durations | [Tasks](ui/tasks.md) |
| Map layout, arrows, gestures, keyboard, child plans, completion preview | [Dependency map](ui/map.md) |
| Document, Find, capture comparison, History, digests, Since you last looked | [Document and History](ui/document-history.md) |
| Inbox membership and counts, Hide, blockers, device records | [Needs you and Blocked](ui/needs-you.md) |
| Sub-agent cards, delegation notes, the plus on counts | [Sub-agents and count qualification](ui/subagents.md) |
| Copy update, Handoff note, composer text, session menu, linked work | [Summaries and sessions](ui/summaries-sessions.md) |
| Stage board, change views, workflow drafts, change map | [OpenSpec changes](ui/openspec.md) |
| Setup, migration, Troubleshooting | [Setup screens](ui/setup.md) |
| Archive, restore, delete, Tidy, Select, Undo | [Closed-plan cleanup](ui/cleanup.md) |
| Words, languages, accessibility, phones | [Language, accessibility and phones](ui/language-accessibility.md) |
| Drivers, performance limits, what a check proves | [Testing](ui/testing.md) |

## Composer mentions and session actions

A mention adds a plan's recorded progress to your message. Type `@` and a plan title or ID in the composer, then choose a row. A chip with a short code and the plan title appears in the draft.

- Click the chip to see the plan's current progress in the Agent Progress panel. Choose **Show current session**, or switch chats, to return.
- The message carries the progress as it was when you chose the plan. Delete the chip to leave it out.
- The link in the draft opens this page. It is not a copy of your plan, and it gives nobody access to it.
- If the plan cannot be read, the panel says so and tries again.
- **Insert handoff** and **Insert progress update**, in the session menu's **Export** submenu, add the clicked session's plan to the active chat's draft. Nothing is sent until you send it. Review recorded titles before you share them.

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
| `components.ts`, `primitives.ts`, `overlay.ts`, `*style.ts`, `phone-layout.ts` | Small DOM pieces and styles |
| `progress-shell.ts`, `reading-ui.ts` | Frame around a plan: menus, panels, open explanations |
| `plan-pane.ts` | One builder of Map, List, Document and History for the rail and the board |
| `plan-detail.ts`, `plan-header.ts`, `plan-links.ts`, `task-rows.ts`, `completion-view.ts` | One plan's task list, heading, sessions and rows |
| `document-view.ts`, `history-view.ts`, `notices.ts`, `view-copy.ts` | Document, History, loading and failure notices, and their words |
| `live.ts`, `scope.ts`, `census*.ts`, `runs.ts`, `subagents.ts` | Host sessions, placement and sub-agents |
| `dependency-map*.ts` | Map logic, layout, interaction and renderer |
| `search*.ts`, `cleanup*.ts`, `inbox*.ts`, `change-digest*.ts`, `capture-comparison*.ts`, `return-summary*.ts`, `summary.ts` | One feature each: logic, and its view where split |
| `openspec*.ts` | OpenSpec model, shell and its four views |
| `setup*.ts`, `managed-copy.ts`, `storage-care.ts`, `reporting-health*.ts` | Setup, its Storage part and Troubleshooting |
| `i18n.ts`, `language.ts`, `format.ts` | Language and formatting |
