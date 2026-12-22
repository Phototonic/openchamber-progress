# Board search

The board finds reported plans and tasks by title or stable ID across the whole recorded store, not only the loaded list. The reads are frozen in the [contract](../contracts.md#plantask-search-revision-1-frozen-additive-v2-read-contract). The rail and Work Status have no search and send no search requests. Without `planTaskSearch: 1` the board says that search is unavailable, never zero results. Search never claims, starts, assigns or completes a task, opens a session or writes a report.

![Board search for "pages" with a matching task opened beside the results (synthetic example)](../images/board-search-results.png)

## Form and filters

- Typing changes a frame-local draft: no request, no repaint. **Search** or Enter submits. Enter during IME composition only commits text. The clear button and Escape in the field empty the draft and do not search.
- No document-level key is handled, so host shortcuts such as Ctrl/Cmd+F and Ctrl/Cmd+K stay with the host.
- Text over 256 characters or 16 words is refused with a message, never cut. Search needs words, a plan status, a task status or a source; board filters alone are ordinary browsing.
- Every word must appear in the same plan's or task's own title or ID, in any order. Case is ignored; accents are not.
- While the form differs from the results, "Not searched yet" stays visible.
- **Filters** is a non-modal dialog after its trigger in Tab order. Plan status, task status and source are drafts until Search. Project, worktree and session apply on choice. It also holds Current/Archived and Hide quiet, and a scope line for a submitted search. Problems, chips, outcomes and warnings stay outside it.
- Opening Filters focuses its heading. Close, Escape and Search inside it return focus to the trigger. An outside press closes it without moving focus, after the press reaches its target, and does not repaint the board or close a menu that the press opened. Focus leaving by keyboard closes it and does not take focus back.
- Filters stays open over repaints, location choices and new runs. It closes when account, store, binding or Current/Archived changes. A retired control cannot submit, change a draft or reopen it. A service without search keeps the Filters locations, Current/Archived and Hide quiet.
- Each submitted constraint is a removable chip. Removing one searches again; removing a project removes its worktree; removing the last search constraint returns to browsing. **Clear search and filters** also clears the selection and keeps Current/Archived. A value this window no longer knows stays as a chip marked "(not available here)". A session filter uses that session's own label; a kept title never moves to another session.

## Scope and locations

- The scope line names what is searched. The host's selected session never narrows it. Archived plans are searched only in Archived plans. Switching ends the search and resets the filters.
- Each submitted search freezes the location membership. It is applied to every candidate **before** counting, so a match elsewhere never makes an empty page. Location choices show no counts, because those would describe loaded plans, not the library.
- A location this window cannot classify never runs and is never widened to All. **Missing** (settled discovery proves it absent), **loading** and **unknown** (discovery failed or never ran) stay distinct. The person can retry, remove the project or worktree filter, or clear everything.
- A settled change that could classify an already seen plan differently retires a narrowed search with **Refresh search**. Counts are never silently reclassified. New sessions that own no seen plan, titles and activity change nothing. Past 1,000 distinct owners every live session record is compared. While discovery loads nothing is judged.

![Narrowed search blocked because the chosen worktree is not available, with its chip kept and recovery actions (synthetic example)](../images/board-search-unavailable-worktree.png)

## Results

- Only Search, Load more results, Continue searching and Retry read. Each sends at most 10 sequential windows of up to 50 and stops at 50 hits, exhaustion or failure. Nothing continues by itself. There is no 500-plan limit.
- A pause without hits says that more plans remain unchecked, never "No results".
- Results are grouped by plan, with nothing invented. An identifier shows only when the query matched through it. At most two pages are kept.
- "Found P plans, T matching tasks." counts only accepted windows. It is announced once per explicit outcome and is stable while paging and polling. Only incomplete, unreadable or changed results get a short qualification. An exhausted search is not a live census.
- **Opening.** A plan row selects the plan. A task row waits for complete current detail, checks run, source, plan, revision and archive mode, then reveals the task once. A missing task, a moved plan or a failed read is announced and the plan stays readable. The detail pane never uses the search summary. Summary preview and the History digest need the same revision in the loaded list.
- While searching, part caches keep only the selection and the three plans opened before it. An evicted read in flight cannot refill the cache.

## Freshness and retirement

- While results show, the frame's one poll sends `/v1/search-state` for the shown plans and the selection **instead of** the list read: at most two reads of 50 keys. With nothing shown it reads the list.
- A missing, deleted or archive-moved plan leaves the results and the selection. A new revision or cleanup generation is marked "Changed since found". Both retire continuation and counts and offer **Refresh search**. A store or binding conflict falls back to the list read, which resets the frame.
- A reply certifies only the result page it was asked about, by its number in the search, and only when it covered every plan on that page when it arrives. A page from Load more starts unchecked. A page without plans has nothing to check.
- A cleanup in this frame retires freshness reads already sent. One in another frame retires nothing here. Missing or malformed capture data, or batches that disagree, fail the poll and apply nothing. A failed read keeps results under the stale banner.
- A changed capture state refreshes the selected detail and an open preview, even at the same revision. Unchanged metadata causes no repaint or extra read.
- A run is keyed by account, store, binding, criteria and a submit counter. New criteria, Refresh, clear, a mode switch, a cache reset, a membership change, hiding and disposal retire it: a held reply adds nothing and no further window is sent. Hiding pauses; the person continues explicitly. Overlap is one retired and one current window, with one queued.
- `search-announcer`, one polite region outside the repainted root, speaks each explicit outcome once. When an action removes its own control, focus moves once to **Search results** or **Plans**.
- **Saved views are not built.** Host storage has no proven isolation between signed-in users. Search stores nothing.
