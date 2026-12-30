# Right rail

`ui/panel` shows the plans of one selected session, never merged. Rules for all views are in [shared rules](shared.md).

![The selected session's plan on the rail: title with a plan picker and More, the state word with the whole-plan bar and fraction, the plan view switch with its Map, and the footer bar with Nothing running now and Needs you (synthetic example)](../images/session-selected.png)

## Scope and choice

- It reads `/v1/plans?session=<id>` only for an explicit selected session. Without one it reads health only. A successful empty read is **No plan yet**.
- The service includes plans the session takes part in; the chooser marks another owner's plan with **helping**. A fork without recorded membership inherits nothing.
- Without a visible manual choice the rail uses the [Automatic rule](work-status.md#which-plan). An automatic choice is never saved. A manual choice is saved per session (`rail-plan:<sessionId>`). The frame also remembers recent choices by source-qualified key, until account, store or source changes. A plan observed to be removed clears its saved choice. A late preference reply never overrides a newer choice and waits while the picker is open. The rail and Work Status do not change each other's choice.
- Nothing on the rail opens or synchronises with the board; the host has no page opener. The panel ID stays `agent-progress-probe`.
- While the rail is closed, its icon can carry the host's dot for [items that newly need the person](needs-you.md#mark-on-the-closed-panels-icon). The rail draws nothing for it.
- A new reading below 320 px starts on List. Later resizes do not change the view.

## Order and panels

- Reading order: chooser and More, plan header, turn note, optional [Since you last looked](document-history.md#since-you-last-looked), [progress bar](plan-header.md#progress-bar), view switch, view, count indicator, footer bar.
- The plan's view switch has one size and one place in every view and while the map loads, on the rail and the board, so that no choice moves under the pointer.
- **More** holds Copy update, Handoff note, [Continue in new session](summaries-sessions.md#continue-in-new-session) or, for a closed plan, [Copy steps and Use steps in new session](summaries-sessions.md#steps-again), Preview completions, Sessions, [Project plans](project-plans.md), Hide quiet plans, Settings, and last Finish as cancelled or, for a closed plan, [Archive or Restore and Delete permanently](cleanup.md#one-plan). Without a plan it keeps Project plans, Hide quiet plans and Settings, so Language, [Planning tools](shared.md#planning-tools), Setup and Troubleshooting are always reachable. Project plans is there only as Planning tools says. If Preview completions is no longer possible when chosen, focus moves to the note that says why.
- Sessions, Setup and Troubleshooting are temporary panels with **Back**, not views. Back or Escape returns focus to the control that opened the panel. Project plans is one too, but the switch **Plan | Project plans** leads [in and back](project-plans.md#entry-and-leaving). Setup or Troubleshooting opened before the session has a plan stays open when its first list or first plan arrives. Another account, store, session, project or plan closes a panel. Leaving Setup retires its step display but does not cancel an operation or change its journal ([setup](setup.md)). Above Setup and Troubleshooting the plan is [reduced to its title](plan-header.md#header-line); Project plans has not even that.

![The rail's More menu open over a plan in dark theme: Copy update, Handoff note, Preview completions, Sessions with its count of 3, Project plans, then a separator, the checked Hide quiet plans row, Settings, and Finish as cancelled last (synthetic example)](../images/rail-more-menu-project-plans.png)

## Rail footer bar

Every plan view ends with one bar (`rail-footer`) with up to three entries: sub-agents, [workflows](workflow-runs.md), then Needs you. An entry follows its own presence rule; with none, there is no bar. Temporary panels have no bar.

- **Entries** show counts with a plus for a lower bound. Everything that waits for the reader is in the Needs you count; the other two say what runs. Without running work the words are **Nothing running now** or **None seen running**, never **0+**. Accessible names keep the parts apart.
- **Sheets.** An entry opens a sheet above the bar. Opening one closes the other. The sheet scrolls inside itself and stays below the top of the rail and above the keyboard and bar. Before the bar is measured it is assumed to take half the free space, so the heading and Close stay on screen. It would lie over the details of a task, so choosing one on the map (a card, a link in the details, an arrow key) closes it, and the card keeps the focus; an open item and its typed answer are kept. Opening an item's task from the sheet leaves the sheet open.
- **Lifetime.** A repaint of the same reading keeps the sheet and its scroll. A new session, plan or account closes it. A sheet whose entry is not painted closes. Nothing is stored.
- **Alerts** stay at the bar with the sheet closed (`rail-footer-alerts`). An explicit Retry stays focusable but cannot run twice, and its result is announced once; ordinary refreshes announce nothing.
- **Count indicator** stays directly above the bar.
- **Scroll room.** Focused and revealed targets land above the bar and an open sheet. The padding is capped at the frame height less 48 px. Focus on a bar or sheet control does not scroll the reading.
- **Map room.** The map canvas ends at or above the bar at scroll 0, never below 96 px. With a mouse it also leaves the row under it on the first screen, unless that would make it lower than 180 px, and it keeps the bar's place (49 px) free while there is no bar, so a bar that appears never moves the plan. Without a bar, or before it is measured, the limit itself does not apply. The board's map is never bounded by the bar.

### Selected task

The details of the selected task are in the row under the canvas ([map guide](map.md)). From 760 px of map width that row has a fixed height and its content scrolls inside. On a narrower rail the details take the strip's place, if there is one, with a ceiling of at least 340 px. If stale details shorten it, the same task returns to its earlier scroll position when they come back, unless the reader has scrolled on.
