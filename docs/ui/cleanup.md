# Closed-plan cleanup

Archive, restore and permanent deletion on the rail and board. The requests, receipts and replay guard are in the [contract](../contracts.md#closed-plan-cleanup-additive-contract), which wins where the two overlap. Nothing is ever cleaned up automatically. Removing capture in Setup keeps history; only a separately confirmed deletion removes stored plan content.

## One plan

- The actions end the selected plan's **More** menu. The question before a deletion stands under the plan's header. **Archive** is for a closed plan (Finished, Cancelled or Failed). It hides the plan from ordinary lists and keeps its tasks, counts, document and history. An archived plan accepts no reports until restored. **Restore** keeps lifecycle and history.
- A visible in-progress plan has no per-plan cleanup action; it can be acted on only through selection on the board. Deleting any in-progress plan needs `planCleanupActive: 1`.
- **Delete permanently…** opens an inline confirmation that names the plan, what is removed (tasks, history, copied document), what stays (the original file), that it cannot be undone, the minimal replay guard, and that this is not secure erasure of backups or recovery files. Opening and cancelling send nothing. Cancel has first focus; Enter there or Escape cancels and returns focus to More.
- **Binding.** The confirmation holds store, source, plan, progress revision and cleanup generation. A change to these, the account or the selection invalidates it. An old callback cannot act on a newer dialog. The controller checks again before sending, and the server stays the authority. Duplicate submissions are refused.
- The busy state belongs to its own request. An account, store or binding change releases it, and the late answer can neither complete, release nor reset a newer one.

![Archived synthetic plan with Restore, a separate Delete permanently action and a note that restoring preserves its status and history](../images/archived-plan-actions.png)

## Tidy

- The Plans menu has one Tidy entry: **Archive closed plans…** in Current plans (which offers Archive and Delete) or **Delete archived plans permanently…** in Archived plans (Delete only). Neither the rail nor More has bulk cleanup.
- It covers closed plans that match the current search and filters, including plans not loaded. It never targets in-progress plans. It needs `planCleanup: 1`, and is disabled, not hidden, during a run, a shown failure or a search that must be refreshed. With nothing to clean it stays enabled and the panel says so.
- **Counting.** A complete loaded list needs no read. Otherwise a separate bounded scan counts with the same effective filters, without filling the ordinary caches. When browsing, a plan is placed by its recorded directory; only a search also needs the chosen location to be discoverable now. One scan stops at 2,000 plan slots or 40 windows. **Check more** continues with a fresh budget. A confirmation holds at most 1,000 targets.
- **Never claim more than was proved.** "More remain" appears only after a further match was found; an unread cursor says that more plans were not checked. A list read in several pages says that some plans may have been missed, because its pages are not one snapshot. A list read in one page is exact, and so are rows chosen one by one. Each browse page starts one row early and must match the previous page's last plan, otherwise the count fails.
- **Confirming.** Opening and cancelling send nothing. Cancel has first focus and Enter never defaults to a destructive action. Deletion has its own second step, which repeats any count limit and says that it cannot be undone.

## Selecting plans

- Only the full page has **Select plans**. Rows become toggle buttons; Space toggles, and **Done** stays visible. The count is a live status, announced once per change, not a Tab stop. Below 820 px rows replace the detail until Done.
- A selection belongs to the account, store, binding, Current/Archived, filters and submitted search. It survives refreshes, loses departed plans and is never stored. It ends when the service stops offering cleanup. A result already shown stays, but its Undo and Try again are then unavailable.
- **Select all** is a rule over every matching plan, loaded or not. A deselected row stays excluded until it is clicked or Select all is pressed again. If the board falls back to all locations, Select all is retired.
- A departed plan returns to the rule only when an Undo receipt restores it, a verified read lists it again, the person clicks its row, or a fresh count finds it at a newer cleanup generation. A cached search page is not evidence.
- Chosen plans are validated by point lookups of at most 50 when `planTaskSearch: 1` allows. A plan with a moved revision is counted at its current revision, except under search or session criteria, where it is skipped as changed.
- Actions here cover any lifecycle. Only in-progress Archive and Delete requests carry `active: true`, and only with `planCleanupActive: 1`; without it these plans are excluded before the 1,000-target limit and counted apart. Restore and Undo never carry it.

## Running a batch

- One request at a time, each bound to its captured revision and cleanup generation. Right before each request the view checks again that the plan is still in the confirmed scope; one that is not is skipped and never sent.
- A count, confirmation and run are bound to the *effective* scope the board displays. A refresh that changes it retires an open confirmation. During a run the scope stays fixed, so a session change cannot discard receipts.
- **Skipped** (changed, closed, reused operation, not found, busy, or not sent) and **unconfirmed** (sent, no valid answer) stay apart. An unconfirmed plan "may have been" changed. Neither is retried automatically.
- **Stop** ends after the request in flight, as does an account, store, binding or scope change.
- **Undo** restores exactly the plans with archive receipts, using each receipt's generation. Deletion has no Undo. After a partial Undo, **Try again** sends the same restores again; otherwise it recounts the skipped and unconfirmed plans and asks again. It never widens the scope.
- The result survives its own reconciliation read and lasts until the next action or refresh after it was painted. Start and result are announced once, never per plan.
- Progress and the end of a run are background paints: they wait for a held control or open picker. Explicit actions repaint at once. A deferred focus move is dropped as soon as the person focuses something else.
- Done, Tidy's Cancel, Stop and the end of a run, and a result that ends while one of its controls has focus, return focus to the Plans menu button, never to a menu row that is gone. Cancel in a selection action returns to that action.
- List reads pause while a run's panel is open, so a store change without an account change is first seen by the read after it.

## After a request

- Success or an ambiguous failure retires list and part reads, clears the caches and affected selections, and reads again once. Late replies cannot refill them. Other surfaces converge on their own polls; there is no extra channel.
- A conflict, busy or unavailable reply gives plain feedback and one authoritative read. An ambiguous request is never retried silently or called a success. A failed archive read is an error or stale data, never an empty archive.
- Cleanup is disabled while a read is stale or failed. Capture being off does not disable it. Support follows the latest accepted health reply, whichever remembered list is shown.
- After an observed account, store or binding change, a finished run or late answer touches nothing on the board shown: no cache reset, message, read or result.
- A confirmed deletion also removes that plan's review and seen markers on this device, best effort, under the account and store the run started in.
