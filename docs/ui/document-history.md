# Document and History

## Plan document

- **Document** is among the views only when the plan has one: a capture, or one that could not be read. A plan without a linked document does not offer an empty page. A Document view that is open when the link goes away says so until the reader leaves it; focus that would return to the missing choice goes to the current view.
- The view shows the saved capture, never the live file. It loads when opened. The current file is always described as not rechecked; age never proves that it is out of date. The shown age is the capture time, not the last check or report. A retained earlier capture is labelled.
- A saved `.md` path shows a formatted preview with read-only checklist marks. Other files, and Markdown too complex to preview, show as literal text. HTML is inert and images show only their alternative text. Only an explicit press on a valid absolute HTTP(S) link asks the host to open it ([document rules](../contracts.md#dto-meanings)). A refusal shows an error toast.
- Text belongs to its capture. A later revision with the same capture keeps the text without a read. A new capture replaces it after a loading state; a body never appears as another capture's. If a newer capture lands during a read, the text says that it is the earlier one.
- Positions in Map, List and Document last for the current reading only and are never stored. An explicit reveal wins.
- Document opens at its heading. Back, or an unused Escape, returns to the previous view and focuses the Document button. Back, the file name and capture warnings stay outside the scrolling text.

### Find

- Ctrl+F or Cmd+F opens Find only while focus is inside the reader; elsewhere it stays with the host. Escape closes Find, and the next Escape is Back. Closing returns focus to the Find icon.
- It matches the shown text, case-insensitively and literally. It never joins separate blocks or cells, and never searches link targets, warnings, the comparison or another plan.
- Highlights are painted over the text, so links, marks, scrolling and copied text do not change. Next and Previous wrap and keep focus in Find. Typing starts at the first match in view, so it does not scroll the reader. Only highlights in view are painted, so large tables stay fast. Browsers without the Highlight API get inert boxes behind the text.
- The query belongs to the open reading. A repaint of the same capture keeps the field, its focus and the current match, without a count until the text is back. A new capture, another plan or leaving Document starts empty. Find sends no request and stores nothing. A pending, failed or missing read never shows a result.

## Compare recorded document captures

Only the board's Document has **Compare versions**. The rail and Work Status never request it. Limits are in the [contract](../contracts.md#recorded-document-comparison-additive-revision-1).

- Discovery reads at most ten windows per action. An empty window does not prove that there is no history: only a complete, successful search may say that there are too few versions to compare. A failed window keeps the choices already found and offers **Retry**; focus follows the [retry rule](shared.md#repainting). The option page keeps 50 entries and the two selected. Refresh finds new versions without changing the pair. A reversed pair is refused.
- One frame-local visit is bound to account, store, binding, plan, scope and cleanup generation. Leaving Document, a changed context, hiding, cleanup and disposal retire it before the next paint. A 404 clears the data. A plan missing from a filtered list is not deleted. There is no polling, storage or write.
- The result is literal text: line numbers, + and − prefixes, three context lines and stated omissions, with LF, CRLF and missing final newline distinguished. Limits say why no diff is shown; a partial diff never appears.
- Equal captures do not prove that the live file is unchanged. A comparison never proves approval or completion.

![Two recorded captures with timestamps, synchronization labels and a literal unified diff](../images/document-capture-comparison.png)

## Revisions and Activity

- Where the [timeline](#timeline) is drawn, everything in this section stands under **All updates and details**, closed at first, with the board's digest; the short [updates](#updates) are above it. Opening a task's report history opens it. With an older service, or a timeline that cannot be read, it is shown directly.
- History shows the newest 250 updates through the listed revision, newest first, and says when older ones are not shown. The suffix must be contiguous and end at that revision; otherwise the read fails. The first row of a cut suffix is never called the first report. Later reports wait for the list.
- **Activity** is a closed section under Revisions. It reads up to 20 updates only when opened, pinned to the listed revision ([contract](../contracts.md#plan-activity-additive-revision-1)). It is never polled, retried automatically or saved. It never marks History reviewed. **Try again** returns focus to itself after another failure and to the section's heading after a read. Task IDs are those named in the report, even if since removed. They stay hidden until **Show task IDs**.
- **Scope and completions** charts up to 250 revisions with the header's counting rules. Missing observations break the lines and a notice says so. A row shows a count only where it changed; full totals are in its accessible text. They are also visible on the oldest shown row and after a missing revision. The plot is hidden from screen readers; the rows are its text form, and their **Inspect revision** buttons do what its points do.
- **Task report history** follows one task to its first appearance. A change such as **Blocked → In progress** shows only when the earlier status is known; otherwise the row says **Reported** with the status. A reused ID starts a new history. Gaps are flagged. If a service restart interrupts paging, **Latest reports** starts afresh. See the [contract](../contracts.md#task-report-history).

![Chart of counted and completed tasks across reported revisions](../images/scope-and-completions.png)

![Report history of a task that was blocked, resumed and later reopened](../images/task-report-history.png)

### From History to Map

**Show on map** selects a task from a blocker report, prerequisite change or digest on the current map. The map names the event's revision and its own. A reported blocker adds no arrow. **Back to History** returns to the entry. If the graph is unavailable or the task was removed, History says why. If a new revision arrives, the reader returns to History. After a structural change, old entries are checked against the current task's recorded lifetime, so a reused ID never opens another task.

![A revision 10 prerequisite change shown on the current map at revision 11](../images/history-show-on-map.png)

## Timeline

Where the service has the [timeline read](../contracts.md#plan-timeline), History on the rail and the board opens with a drawing of when each task was in progress and when it was blocked, then the [updates](#updates). The [strip under the map](#replay) draws the same reading. With an older service History is only its revisions, and the map has no strip.

- **Only reports are drawn.** A stretch lasts from the report that put a task in progress or blocked it until the report that changed it. An unfinished stretch ends at the last report and says so; nothing is drawn up to now. Nothing is estimated, scored or predicted.
- **Silence is not work.** When two reports are more than 60 minutes apart, the time between them is hatched, never coloured as work and never counted as work. A task that stays in progress across it has two stretches. The 60 minutes are a display rule of this page, not a recorded fact.
- **Blocked runs through silence.** A task stays blocked until a report changes it, as in its [blocked time](../contracts.md#separate-reported-blocked-timing) in the List and in the closed-plan insights, so its stretch covers the silence and its text gives the full length.
- A revision that cannot be read, and a closed plan, end every stretch, blocked ones too. That time is hatched; a closed plan is named as closed.
- Long silent parts are drawn at a small fixed width, blocked bars included, and the page says so. A part in which a sub-agent run is recorded keeps its scale.
- **Whole plan** is in progress while any task is, and blocked only while a task is blocked and none is in progress. Across a silence it is blocked by the same rule, but unknown if a task was in progress. **No reports** counts only the unknown time. Its marks are the reports, left out above 60 reports. The amounts at the top are this row's.
- **Sub-agent runs** stand under a task when their session was assigned to it while they ran. An automatic assignment counts from the sub-agent call it was made for, not from the report before it, so a session that is used again shows under the next task only from then on. If the session was named only with a later report, its latest run before that report does. A session with several tasks shows under each. Other runs are in a row of their own. A run without a recorded end stops at its last record and says so. A failed run also says so in words.
- **Reading it without the drawing.** Each row names its times in words, and opens to every stretch with start, end, length, blocker reason and what came next. The drawing itself is hidden from screen readers. In progress is solid, green once the task is done, and blocked is striped, so colour is never the only sign; forced colours keep the difference.
- Tasks are in order of their first stretch, 60 at a time. A sentence counts the tasks that were never in progress or blocked.
- **One bounded read**, only while the timeline or the strip is shown, and shared by both: up to the newest 250 revisions in at most 40 replies, drawn once all are in. If there are more, the page says that earlier ones are missing. A refresh reads only what is newer and keeps the timeline on screen, with its open rows, focus and scroll. Two replies are joined only at a report that both list. If the newest one on screen cannot be placed any more, because the clock was set back, a refresh reads the whole window again; between the replies of one read, the timeline is cut there. A hidden frame drops its read and starts no other until it is visible again. A failed refresh keeps what is shown with **Try again** and is not repeated by itself until the plan moves on.
- One report, a history that can no longer be read, and reports without any task in progress or blocked are each one sentence instead of an empty drawing.

### Updates

**What changed** lists the reports that changed a task, newest first, 20 at a time: the state's mark, the task, the new state and the clock time, with a line for each day when there are several. A row names three tasks and counts the others; the plan's first report says only how many tasks it had. Added and removed tasks and a closed or reopened plan are said too. Reports that changed no task's state have no row here; they are among the revisions. After an update that could not be read, the next one says that its changes are unknown instead of taking them for its own, and a task that is done behind such a gap has no finish time.

A row is a button that shows [the map as that report had it](#replay), at its first task. Focus goes to that task's card, or for a row without a task of the plan to the slider, which says the moment. Where the plan has no map, or while its task list still loads, rows are text; they are drawn at once, so that nothing below them moves.

### Replay

Under the plan's map, `plan-replay.ts` draws the timeline as a strip: one lane per task, in order of first stretch, on the timeline's own scale. Only whole lanes are shown: where they scroll, they are a little higher, so that they fill the room. A lane selects its task on the map and scrolls into view when its task is selected. From a strip 320 px wide its task's name stands before it, also beside the details of a selected task. In a strip under about 370 px the way back wraps and the last change has its own line, so that no word is broken in any language.

- **Winding back.** A labelled slider over the lanes shows the plan as the last report at or before that point had it: map, count, bar and lanes follow together. The strip says which moment is shown and its place in the order, and dims what came later. Where the timeline does not reach the plan's first report, the place counts the reports shown (`update 2 of the last 250`), and Play does not promise the first one. **Back to now**, for a closed plan **Back to the end**, returns, as does the slider's right end.
- **Play** (`replay-pace.ts`) from now winds back to the first report in under a second and goes on from there; from an earlier moment it goes on from the handle. Every report that changed something visible gets at least half a second, the last one a full second before the plan is back at now. Reports that changed nothing are passed while the handle moves. The whole takes about 6 to 20 seconds by the number of changes. Where there are more than that gives each its half second, the changes that lie closest together are shown as one, none is left out, and the words name one task and count the others. The handle moves evenly from change to change and never back, so it is always at a true place on the scale. At the end the button says **Play again**. Only reported states are drawn, each from its report on; nothing is filled in between them. A task the plan did not have yet is faded.
- **The map goes along.** Only while it plays by itself, and only when a card that changes is not whole in view, the map moves it there just before the change (0.4 s, which the change gets on top): never a zoom, no further than needed, the card the words name first and as many of the others as fit with it. It begins at the work under way in the first report. Back at now the map returns to where the reader had it. Any pan, zoom, scroll or selection of theirs ends this for that replay, and then the view is theirs and stays. The slider, a lane and an update chosen in History never move the map this way. With reduced motion **Next update** puts such a card into view at once.
- **What happened.** Beside the time stands the change: its mark, one task by name, its state, and `+2` for others. A task that waits comes first, then what was finished, then what began. While playing the words stay until the next change. A moment chosen by hand whose report changed nothing says its place in the order. While it plays, the map [points once](map.md#an-earlier-moment) at each change.
- **Only what is proven.** The plan's state word follows the reports: closed, waiting for the reader, blocked as a whole, otherwise in progress. **Needs you** stands in the past where the [timeline](../contracts.md#plan-timeline) says that the report waited for the person and the plan belongs to the connected OpenCode, otherwise **Blocked**. What is only known about now, the sub-agents and the Needs you count, is not wound back; it stands back (`data-past` on the surface) and still works.
- **Lanes.** At rest the newest lanes are in view, and a reader's own place is kept. Wound back, the lanes of that moment's work scroll into view. After a reader has scrolled while it plays, the lanes stay where they are, also at the end. On touch a lane is 28 px high, lower than the 44 px of the other controls: ten tasks would otherwise need a screen of their own, and the same task can be chosen on its card.
- **Keys.** The arrows go one report, Page Up and Page Down a tenth, Home and End to the ends. The slider's text says the moment, its place and the count. Nothing is announced while it plays, and the slider's text waits until it stops. **Back to now** says once that the plan is at now.
- **By hand** the plan is there at once: no holds, no winding back, no marks on the map.
- **Reduced motion.** Nothing plays by itself. From now the button is **First update** and goes to the first report; then it is **Next update** and goes one change on, after the last one back to now. Each press says once what the slider's text says.
- **New reports** do not move the reader: they stay at the report they wound back to while the scale grows. Another plan, session, view or panel, and a hidden frame, end the replay and its timers. It is never stored.
- It waits until the state of every task is known: the timeline leaves out tasks that never changed, and their state comes from complete detail at the same revision. While the detail of a newer revision is read, the one before still names and counts them. It does not where the timeline had to be read again as a whole and now leaves out a task it named before, or lists no report as old as that detail: then the replay waits for the new detail.
- **No strip**, and the room for the map, when there is nothing to draw: an older service, fewer than two readable reports, no task in progress or blocked, or a failed first read. The failure and its **Try again** are in History. A [low row](map.md#opening-view-and-canvas) then says what is under way and what can start.


## Change digests

The board's History shows what changed between the revision a person **marked reviewed** and a pinned target. The read is frozen in the [contract](../contracts.md#plan-change-digests-frozen-additive-read-contract). It changes no task, revision, document or service row.

- **Explicit review only.** Only a real press on **Mark reviewed** on a loaded, visible digest counts, and only for its **displayed** target. Mounting, polls, repaints, focus, dwell, reads and script clicks never do. Hiding the frame before the save is sent cancels it, and a fresh press is needed.
- Before saving, one bounded live read checks store, binding, plan, cleanup state and lifecycle. A newer revision does not move the target. A higher review point from another window is never rewound. Nothing retries automatically. A partial digest can be marked, and says that earlier changes will not be recovered.
- **Review points** are device records: `rv1.<sha256 of account, store, binding, source, plan>.<revision>` with `{v, id, revision}` only, no titles or digest text. The account value is a partition, not a security boundary; a missing one is an explicit `null`. Only lower revisions of the same context are compacted. The button's description says that the point belongs to this browser profile and account and changes nothing in the plan.
- Unsupported, denied, full, malformed or disagreeing storage is **checkpoint unavailable**. It is never a first visit, and it disables Mark reviewed. A failed write keeps the previous point. A point newer than the plan's latest revision is unavailable, never a reversed comparison.
- **Pinned visit.** One digest is read when the full record opens, which it does by itself while the dot shows a new revision. Unchanged polls do nothing. A newer revision offers **Refresh digest** and never replaces text under the reader. Returning to the frame rereads only the review point; a newer one from another window is named and offers Refresh.
- Leaving, another selection, a changed account, store or binding, hiding and disposal retire replies and controls. Archive and restore start a new visit with the same review point. Reopening or finishing needs a Refresh first. A confirmed delete or a 404 removes the markers, best effort; a plan missing from a list does not.
- The board's dot on History shows only for a valid saved point older than the listed revision. It uses the saved point and sends no digest read.
- Baseline unavailable, target unavailable, partial, empty and failed are distinct. Unknown history is never zero, and limit numbers stay in Advanced details.
- **Scope** changes stay apart from **Completion** changes. Counts are per recorded change, not per task. "No longer reported blocked" is never "resolved". Omitted rows are disclosed. Removed tasks stay historical and never return to the live tree. Zero totals show no percentage. Prerequisites follow the `No prerequisites recorded` rule. An omitted list and an empty one are not a change. **View current task** waits for complete current detail; if the task is gone, History stays and says so.

## Since you last looked

The rail and Work Status show one line about completions and blockers across up to four eligible plans of the session. It counts recorded transitions, not tasks. Empty or unknown comparisons show nothing; partial ones have a plus.

- It uses the digest read and the ordinary refresh, with a limited read budget per visit. The rail leaves out plans hidden as quiet.
- Its **seen point** (`sv1.*`) is a separate device record. A first visit starts from a valid review point, else the first observed revision. Opening the details saves only the displayed targets. It never marks History reviewed.
- A failed save keeps the details readable, and **Try again** retries only what is pending. It then moves focus to **Close**. Closing returns focus to the line, or to the plan title if the line is gone. A save does not resume by itself after the list was unavailable.
- A confirmed deletion or an authoritative not-found reply removes the plan's seen and review markers, best effort. A plan missing from a list never does.
