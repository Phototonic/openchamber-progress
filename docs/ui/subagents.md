# Sub-agents and count qualification

One card per sub-agent of the plan in scope. The run read is specified in [sub-agent runs](../contracts.md#sub-agent-runs-revision-1--read-seam).

## Three separate facts

- **Run**: host facts about the run (dispatch, native events or session history), refined by current host activity for an open run.
- **Says**: the child's own optional handoff line. Absence is ordinary and says nothing.
- **Task**: the status explicitly reported in this plan.

None is inferred from another. A finished run is not a finished task, and a claim is not acceptance.

![The Sub-agents sheet: one card per sub-agent with a state chip (waiting for you, failed, running, interrupted), and the finished and unknown runs in a quiet group below (synthetic example)](../images/subagent-runs-rail.png)

## Scope

- **A plan in scope is required.** Rail: the plan shown for the session. Work Status: the featured plan. Board: the selected plan, rooted in its coordinator, verified source only. Without one there is no section, read or reconciliation, however many children the host runs. Losing the plan retires the visit. With a plan, the section is still absent when no child is running, waiting, linked to a task or recorded. The companion keeps recording regardless.
- Rail and Work Status follow the selected session's own subtree and never climb to its parent. Lineage is the exact `parentId` in the root's project stream. Identity conflicts and root cycles are left out. The census is bounded at 2,000 records and depth 32.
- The rail opens the roster in a footer sheet. The board has one line that expands in place. Work Status has only counts. History and Plan document have no roster.
- Totals, Now, readiness, featured plan and plan reads ignore the roster. It adds no participant, assignment or authority.
- **Open** needs the verified source and a host-listed child, and is not offered for the session already open.

## Counts

- The open sheet's lead line shows waiting, running, failed and interrupted. The rail entry and the board's closed line leave waiting out beside another count, and say it quietly (**1 sub-agent waiting**) when it is the only one: the one call for attention is Needs you. The cards keep **Waiting for you**. Finished and unknown are the quiet group's line. Zero parts are omitted. **Nothing running now** becomes **None seen running** when the count could be low; never **0+**.
- Each child is in exactly one part, and waiting wins. Each waiting child is one entry in [Needs you](needs-you.md#waits-openchamber-shows). A recorded child is counted once, loaded or not. A host child without a record is added only when every recorded child is loaded. Until then a waiting child may be one of the recorded running ones, so it lowers the known running count and both parts keep a plus. Running is never lower than the Running rows shown.
- "Finished" means that the host run succeeded, never task progress.

## Cards

- A card has a title, one state chip and one line: parent, agent type, time. Order: waiting, failed, running, idle, interrupted, then unknown. A launch that was not confirmed is counted as unknown and sits in the quiet group; a replaced run sits there uncounted; **Failed** is only for runs counted as failed.
- **not seen in OpenChamber now** qualifies a recorded Running run whose child is absent from a complete, current census. Missing, stale, truncated or conflicting data never proves absence. The qualifier changes no outcome or count.
- A card that shows its child running, by the correlation and coverage rules below, adds the child's [latest tool call](tasks.md#latest-tool-call) while the host itself reports that session as running. It is no fourth fact about the run or the task.
- An opened card lists Run, Says and Task with clock times. "not matched to one run" and **No link to this plan recorded** are said where they apply. A failure shows a safe error-type token, never a message.
- A card whose child is an agent of a shown [workflow run](workflow-runs.md#sub-agents) names that workflow and links to it.
- The quiet group holds finished and unknown recorded runs. Its pager stays while the service holds a cursor, so every recorded row can be reached. Focus stays on the pager as rows arrive. Pages and history are read only on request.

## Time and state

- **Nothing expires.** Ages are host times. "Started" and a duration need a proven start; otherwise the words are "request sent" and "after dispatch". The time a frame received a snapshot is never shown. A Running row stays Running until a terminal event, a newer record of the same child or a different host activity. There is no per-row timer or heartbeat.
- "Idle now; outcome unknown" needs an active → idle change that this window saw *after* it first showed that execution. A first idle snapshot, a cached value, a reload or an earlier execution proves nothing.
- **Replaced.** A run whose end was never recorded, for example because OpenCode restarted, stops being Running once the service marks it `superseded`: a newer record of exactly that child session stands for it. It says **Replaced by a newer record**, shows its proven start and no end, sits in the quiet group and is in no count on any surface or the map. The newer record carries the child's task facts and current activity. Both stay in history.
- With no newer record the run stays Running: the stored facts cannot tell a restart from another OpenChamber window or project starting to record, so no "last seen" claim is made.
- **Coverage gate.** Host activity counts only from a ready snapshot with complete directory coverage, including a reload of the same subscription without failed directories. Otherwise host words are withheld, affected counts get a plus, and recorded facts stay.
- **Correlation.** Only the child ID on a run record joins it to a host session. An unconfirmed launch and a new host child stay separate cards. Task facts and host activity go only to the row the service marks `latestForChild`. If that row is not loaded or marks disagree, no row gets them.
- **Running again now** needs an idle → active change seen after the latest run ended. A Running value that the host still holds from the ended run is not a resume. The recorded run is not rewritten.
- The first eligible view of an unreconciled root asks for one bounded, metadata-only reconciliation; none while recording is off. Transient failures get at most three attempts on ordinary refreshes. A successful request is never repeated by a poll or repaint.
- A visit is identified by account, store, binding, source, root, plan and cleanup generation. Any change retires it. Hidden frames read nothing and drop replies in flight.

## Waiting delegation notes

- A pending handoff adds **Next sub-agent will take this** (or **Waiting for sub-agent handoff** with a label) to its declared tasks only. A refused one says **Sub-agent handoff refused** with its reason and recovery. No work has started and nobody is assigned. Notes never change status, assignment, counts, readiness, filters, summaries or Needs you.
- Bound, cancelled, invalidated or absent declarations show nothing. Doubtful, mismatched or unreadable proof never becomes a waiting claim. Cancelling one label clears only its own tasks.
- Rail and board ask for `delegationIntent=2` on the list and first detail read only when health advertises `labelledDelegations: 1`. With only `delegationIntent: 1` they ask for the older single view and never present it as one of several. Work Status never asks.
- A changed `delegationToken` retires the old note and reads detail again. During search only the open plan's head is read. A confirmed head updates only the token and overlay, and an unchanged poll needs one head. A cancelled note never outlives the head that retired it. An overtaken head never overwrites newer detail. There is no extra poll, write or dispatch. See the [contract](../contracts.md#waiting-delegation-projection-additive-v2-read).

## Incomplete counts

The meaning of the plus and of dismissal is fixed in [count qualification](../contracts.md#count-qualification-and-device-dismissal).

- A positive count has a plus only when an active reason can raise **that** count. Zero has no plus or badge, and an incomplete zero is not a verified empty result. When it cannot be proved that a count is unaffected, it stays marked.

| Count | Reasons that qualify it |
| --- | --- |
| Needs you and other blocked work, session or all plans | incomplete or gapped inbox read, stale read, incomplete session plan list; for Needs you also what qualifies waiting below, and a list of workflow runs that may lack some |
| Needs you on a board row | failed refresh, or that plan's items may not all be read; older unloaded plans do not count |
| Needs you, selected plan | its items may not all be read, including any incomplete source-wide read |
| Running, waiting | incomplete host census, recorded children not all loaded, or a cut run traversal; not other incomplete history |
| Finished, failed, interrupted, unknown, total | incomplete history or reconciliation, traversal bound or recording gap; not a partial host census |
| Plan position totals, Finished folds | older plans not loaded |

- Map and task counts are exact, because partial detail is withheld.
- The rail and board end with one **Counts may be incomplete.** control (`incomplete-counts`). It expands to one sentence and offers **Load more** only when a bounded read is available; one press asks for one window. Its appearance is announced once. It is not drawn while the first read of sub-agent runs, or a history request, is unanswered: the pluses already say it, and the map does not change height for a read in progress. No space is kept for it. One that already stands stays until the read ends, with its focus. A history request ends with the run read after it; if that read reports the pass as still at work, the control appears until a later poll reports it complete. A host session list that is still loading does not hold it back, because a panel in its own window may never get one. If its focused control goes, focus moves to what is left of the indicator or to More, only in the same reading. Work Status has no indicator or pager.
- **Dismiss note** is kept per surface in the device record, keyed by store, reasons and detection sequence. A new reason or detection brings it back. Dismissal never removes a plus or access to Load more. A failed write leaves the note.
- **Recording gaps** stay a reason forever, store-wide. Narrowing that would need service evidence of what the gap affected. The service owns the 24-hour attention window. During it, dismissal first sends the store-wide acknowledgement for the shown detection; a failure or newer gap leaves the note. Each failed attempt is announced, even with the same text, and a language change never brings back an older message. No progress or history changes.
- Recording off, failed or stale reads and other-installation limits are separate lines that cannot be dismissed. A failed continuation keeps its own retry, which repeats that read only.
- Beside an OpenSpec view the indicator is hidden, but pluses stay. One exception: an incomplete zero Needs you entry on the board still shows it.
- Advanced details and the support summary list reasons, limits, records and the stored detection time, never a receipt time.
