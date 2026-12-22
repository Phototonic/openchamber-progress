# Document and History

## Plan document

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

- History shows the newest 250 updates through the listed revision, newest first, and says when older ones are not shown. The suffix must be contiguous and end at that revision; otherwise the read fails. The first row of a cut suffix is never called the first report. Later reports wait for the list.
- **Activity** is a closed section under Revisions. It reads up to 20 updates only when opened, pinned to the listed revision ([contract](../contracts.md#plan-activity-additive-revision-1)). It is never polled, retried automatically or saved. It never marks History reviewed. **Try again** returns focus to itself after another failure and to the section's heading after a read. Task IDs are those named in the report, even if since removed. They stay hidden until **Show task IDs**.
- **Scope and completions** charts up to 250 revisions with the header's counting rules. Missing observations break the lines and a notice says so. A row shows a count only where it changed; full totals are in its accessible text. They are also visible on the oldest shown row and after a missing revision. The plot is hidden from screen readers; the rows are its text form, and their **Inspect revision** buttons do what its points do.
- **Task report history** follows one task to its first appearance. A change such as **Blocked → In progress** shows only when the earlier status is known; otherwise the row says **Reported** with the status. A reused ID starts a new history. Gaps are flagged. If a service restart interrupts paging, **Latest reports** starts afresh. See the [contract](../contracts.md#task-report-history).

![Chart of counted and completed tasks across reported revisions](../images/scope-and-completions.png)

![Report history of a task that was blocked, resumed and later reopened](../images/task-report-history.png)

### From History to Map

**Show on map** selects a task from a blocker report, prerequisite change or digest on the current map. The map names the event's revision and its own. A reported blocker adds no arrow. **Back to History** returns to the entry. If the graph is unavailable or the task was removed, History says why. If a new revision arrives, the reader returns to History. After a structural change, old entries are checked against the current task's recorded lifetime, so a reused ID never opens another task.

![A revision 10 prerequisite change shown on the current map at revision 11](../images/history-show-on-map.png)

## Change digests

The board's History shows what changed between the revision a person **marked reviewed** and a pinned target. The read is frozen in the [contract](../contracts.md#plan-change-digests-frozen-additive-read-contract). It changes no task, revision, document or service row.

- **Explicit review only.** Only a real press on **Mark reviewed** on a loaded, visible digest counts, and only for its **displayed** target. Mounting, polls, repaints, focus, dwell, reads and script clicks never do. Hiding the frame before the save is sent cancels it, and a fresh press is needed.
- Before saving, one bounded live read checks store, binding, plan, cleanup state and lifecycle. A newer revision does not move the target. A higher review point from another window is never rewound. Nothing retries automatically. A partial digest can be marked, and says that earlier changes will not be recovered.
- **Review points** are device records: `rv1.<sha256 of account, store, binding, source, plan>.<revision>` with `{v, id, revision}` only, no titles or digest text. The account value is a partition, not a security boundary; a missing one is an explicit `null`. Only lower revisions of the same context are compacted. The button's description says that the point belongs to this browser profile and account and changes nothing in the plan.
- Unsupported, denied, full, malformed or disagreeing storage is **checkpoint unavailable**. It is never a first visit, and it disables Mark reviewed. A failed write keeps the previous point. A point newer than the plan's latest revision is unavailable, never a reversed comparison.
- **Pinned visit.** One digest is read on entry. Unchanged polls do nothing. A newer revision offers **Refresh digest** and never replaces text under the reader. Returning to the frame rereads only the review point; a newer one from another window is named and offers Refresh.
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
