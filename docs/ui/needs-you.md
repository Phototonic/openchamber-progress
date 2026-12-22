# Needs you and Blocked

Needs you lists what waits for the person. Blocked lists every reported blocker. Neither resolves, approves or changes progress. The read is specified in the [Needs you inbox](../contracts.md#needs-you-inbox-revision-1-additive-v2-read).

## Who gets in

- Only current **decision** or **review** details, reported by the plan's main session, when its recorded identity proves that it has no parent. A main session's relay counts. Direct sub-agent reports and sub-agent-owned plans do not. An unknown parent does not count.
- One pure predicate decides (`shared/needs-you.ts`; `itemNeedsYou` for plan tasks). Everything else stays in Blocked with its literal details. **N more blocked on other work** is only a count. Rows that support no current count show words without a number, never zero.
- A service whose rows lack `mainSessionKind` makes the inbox unavailable and asks for an update of extension and service together. It is never read as empty.

## The inbox

- The board's button counts every eligible item visible on this device, whatever the selected plan, filters, search or quiet-plan filter. **This plan** filters only the list. The rail and Work Status count the current session's plans, including those it helps with.
- A positive count is exact only after a complete, ungapped read (and complete session list); otherwise it has a plus. Zero has no number or badge. An incomplete zero says that nothing was found yet. Failed, unverified and unsupported reads have their own line, never zero.
- The board starts collapsed unless saved open. An open board stays open when the saved choices cannot be read, and shows that error with **Try again**. The rail's sheet always starts closed. One item opens at a time and quotes the agent's reason and request, untranslated. Escape closes it and returns focus to its row. Missing facts say Unknown. Opening an item also selects its task on Map or List, but keyboard focus stays in the inbox. That clears only the filters that hide the task.
- **Open session** needs the verified source and a host-listed session. **Copy reply** copies a short frame with the literal titles; it confirms only after the clipboard accepts, and otherwise offers the same text to select. Neither sends, drafts, resolves or changes anything. Copy feedback belongs to one item and its exact text and is never stored.
- **Hide** needs readable host device storage. It affects this device only, offers Undo, and is keyed by store, source, plan, task and blocker-details revision, so new details bring the item back. The inbox always offers a way to unhide. A failed save keeps the item and explains why. After a Hide, focus goes to the sheet's heading on the rail and to the inbox button on the board. If the save fails on the rail, focus stays on the action, the reason is announced and no Undo is offered.

![The Needs you sheet opened from the rail's footer bar over the plan in dark theme: the longest known wait, the This session and All plans switch, and a row with its category and waiting time (synthetic example)](../images/needs-you-dark.png)

## Reading it

- Health must advertise exactly `needsYouInbox: 1`. The first window rides on the frame's own list read (`needsYou=1`), or on the search-freshness read. Rail and board add `needsYouTiming=1`; Work Status does not. There is no extra timer or poll.
- A refresh can ask for one more window, up to eight per traversal; then **Load more** asks for one per press. Counts come from the distinct held rows through the shared predicate, not from the wire's category counts.
- A complete read stays exact while unchanged replies are checked, without a repaint. A changed or failed one withdraws exactness; later rows stay readable but do not count until checked again.
- A changed first window, cursor or identity, or a 409, restarts the list visibly. Revisions are never spliced. Hiding the frame retires held reads.
- Continuations are background paints; pressing Expand, Load more or Retry paints at once.

## Device records

- `progress-view.v1` holds hidden identities (at most 200, oldest dropped), the board's expansion, and one count-indicator dismissal per surface. The rail never reads or writes its expansion. Each write changes only its own field.
- `quiet-plans.v1` (`{v: 1, hide: boolean}`) holds the quiet-plan choice.
- Malformed records fall back to defaults and are not repaired. A choice changes only after its save is confirmed. Without device storage the choices last while the frame is open, and Hide is not offered. There is no browser or server fallback.
- People who share a browser profile, runtime and installation share these records. They are neither per-person nor synchronised across devices.

## Blocked

- The List's **Blocked** group holds every task explicitly reported `blocked` in an active plan with complete current detail, once each, in stored order. Pending tasks that wait on prerequisites are not in it. Filters never hide it. A task leaves when an agent reports another status, or the plan closes.
- With none, nothing is drawn. If the read is stale or capture is off, a line says that the empty result may be out of date. Rows shown while capture is off are labelled as the last reported blockers, not current guidance.
- Each row shows a category (or **Category unknown**, never mapped to a known one), the literal reason and next step or **Unknown**, the reported wait and who supplied the details. Unusable details give a fixed warning, never the rejected text. A marker from an earlier revision is not current. Other reports of the task never imply that they wrote the details.
- **Reported wait** comes from [`blockedTiming`](../contracts.md#separate-reported-blocked-timing): how long the task was *reported* blocked, not real waiting or work. Lower bounds have a plus, in accessible names too. The longest wait is also a lower bound while the inbox read is incomplete. A missing entry is **Unknown**; a service without the data gives **Unavailable**; never zero.
- Exports leave out reasons, next actions, provenance and waits.
