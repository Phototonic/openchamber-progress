# Summaries, composer and session links

How a plan's text leaves the views, and how host session facts come in. The composer read contract is in [plan composer handoff](../contracts.md#plan-composer-handoff-revision-1).

## Copy update and Handoff note

Both are rows in the plan's More menu on the rail and board; a closed plan also has [Copy steps](#steps-again). Each opens a non-modal dialog ([overlays](shared.md#overlays)) for the selected plan. Work Status has neither. They use recorded progress only: no model, new endpoint, document body or transcript, and no report. They cover the whole plan, whatever the filters, and never combine plans.

### Preview and copy

- Opening never copies. The read-only box shows the exact Markdown that **Copy Markdown** copies.
- **Every copy button goes through the host.** The frames are sandboxed without a clipboard permission, so the browser's own clipboard refuses in them. `clipboard.ts` is the one place that copies, with the host's `writeClipboard`. No other file may, and a unit test checks that.
- "Markdown copied." shows only after the host confirms the write. A refusal, or no answer in time, says so and leaves the text selectable. Copy is disabled without text or while a write is pending. If the Markdown changes, an earlier write can no longer confirm it. If the reading moved on before the menu choice, the dialog tries once with the new reading, else does not open. It is never blank.
- A refresh with the same text keeps selection, scroll and feedback. The copy result is announced once and never takes focus back.
- **At most 32,000 characters** can be copied that way. The host does not answer a longer text, so it is not asked: nothing is cut or copied, and the status says that the text is too long for the button and has to be selected. Only an update or a handoff of a very large plan gets there; the other texts are bounded far below it.
- Titles that contain Markdown or HTML stay text. Line breaks in titles are flattened.
- A copy checks its binding synchronously and captures the displayed text before the clipboard call. It never waits for a read and copies later. A write already started cannot be recalled, but a retired one announces nothing.

### Content

- One accepted detail read supplies the summary, all items and all contributions. Loading is not an empty summary. A failed or cut read never passes as full detail, and a list row is never joined to older detail.
- Counts come from the service. Groups are not tasks, and skipped tasks are outside the total. The remaining breakdown shows only when the rows agree with the service's count.
- **Progress update**: plan, lifecycle, progress, last report (absolute UTC), current work, explicitly blocked work and any freshness warnings. **Handoff** adds origin session, coverage with revision, not-started tasks (first 10, with the full count when cut; no other list is cut), report counts by mode, and a suggested next step. Report counts are records, not agents.
- Blocked tasks say that blocker details are omitted. Reasons, next actions, provenance and waits stay out. A pending task that waits on prerequisites stays under not started, never blocked.
- Prerequisites appear in recorded order with their status. A skipped one "does not count as done"; a group is not a task prerequisite; an unresolved one gives no ID; an empty list says `No prerequisites recorded`.
- **Suggested next step** is the first ready task from the shared readiness result, on an active plan with complete detail. It is always labelled a suggestion. An unresolved or group prerequisite on a listed pending or blocked task suppresses it.
- Freshness warnings use fixed copy for known codes and a generic line for unknown ones, never raw errors, paths or hashes. A captured document is called "not rechecked"; age alone proves nothing.
- Output has a stable order, LF line endings, a final newline, and no relative ages.

### Failures and privacy

- A failure names its real category; it is never replaced by "plan changed". **Preview summary only** is offered only after a failed read that has a validated first page for this identity. That output is labelled a historical snapshot and has no task lists, origin session or suggestion. It is never relabelled with a newer revision, and Retry stays available.
- Generated text never includes document bodies, transcripts, tool output, history, machine paths, hashes, or source, store, item, capture, assignee or reporter IDs. The only identifiers are the plan ID and, in a full handoff, the origin session ID. Escaping is **not redaction**: recorded titles can hold sensitive text, so the person reviews before sharing.
- There is no persistent cache, background generation or automatic clipboard write.
- A change of account, store, binding, scope, plan or revision retires reads, text and buttons before a new selection can copy. A plan missing from Current plans is not proof of deletion; only a not-found reply is.

## Composer text and session actions

- **Insert handoff** and **Insert progress update** in the session menu's Export submenu load a hidden background frame on demand. The **clicked session supplies the report; the active chat receives the text**, appended to its draft. The toast confirms insertion, not sending. There is no prompt, clipboard write or progress change. A lost acknowledgement asks the person to inspect the draft; nothing retries.
- A valid saved rail choice wins, even for a finished plan. Otherwise the Work Status Automatic rule applies. A failed preference read refuses. The list must be complete with a verified source, so a same-spelled session elsewhere never supplies a report. When several plans exist the text says how many were left out. Empty, setup, permission and incomplete-read failures are different refusals.
- Composer text has a limit of **16,000 JavaScript code units**. Whole tasks are left out with a notice; no task, prerequisite or safety sentence is cut. It carries the source-qualified key, revision, UTC time and reported-not-verified wording. Document bodies, transcripts, blocker details, tool output, paths and hashes stay out. Escaping does not prevent prompt injection.
- **Mentions** rank the current directory, an unambiguous recorded project, then others, with active plans before closed ones. **Limited search** marks candidates found, not a census. Mention utility text is English only, because the request carries no device language, and the server keeps no last language.
- A mention chip's panel checks the plan's head at the ordinary 3-second cadence and reads the whole plan only when it changes. An unreadable plan shows a short message and retries every 8 seconds. A temporary failure keeps a loaded plan under the out-of-date banner; a removed plan or expired citation replaces it. The message context stays as it was when the plan was selected. Deleted or archived plans and failed reads refuse new selections.
- Session actions read the device language once and write no preference. Disable, permission withdrawal, runtime change and disposal retire pending work. Delivered text cannot be recalled. There is no polling, workspace subscription or summary cache. These manual summaries grant no authority and do not replace the companion's recorded-pointer capsule.

## Continue in new session

A row after Handoff note in the rail's More menu (`continue-session`). It opens a new chat in the same folder with the plan's handoff as a draft. Nothing is sent, no model runs and no progress changes. The person reviews the draft and sends it.

- **Offered** on the rail for an active plan of the verified source, in the visible chat's own folder and with a complete plan list. The row is disabled until the plan is read in full, so that it never appears later and moves the rows of an open menu. A rail pinned to another session or to a mentioned plan does not have it. The board does not have it: OpenChamber closes the board when it opens the new chat, before a draft could be added.
- **The text** is that of **Insert handoff**, fixed at the press.
- **Never the wrong chat.** `compose` writes into the chat on screen. The text goes out only once the host names the new session as the visible one, within 5 seconds. Otherwise, or when the draft is refused, a message says that the handoff was not added and points to **Insert handoff**. The draft of the earlier chat stays.
- **One press, one session.** The row is disabled while it works. Nothing is retried. When the host does not answer in time, the message asks to check the session list first.
- The session is named **Continue: _plan title_**. The host starts a session only from a linked item with an address, so the request links the setup guide, the interface's only fixed address, and removes that link afterwards. If the removal fails, the link stays on the session and does no harm.
- It needs only the `sessions` permission, because no message is sent. `ui/shared/continue-session.ts` holds it. Its last step, `composeWhenVisible`, waits for the chat and a moment for its message box, whose text OpenChamber selects as it opens, and adds the draft once; [answers in Needs you](needs-you.md#answering) use the same step, and only one of the two runs at a time.

## Steps again

A closed plan (finished, cancelled or failed) can be the start of a new one. Its More menu has two rows; neither is there without a step, and an active plan has neither.

- **Copy steps** (`summary-steps`), on the rail and the board, shows the text in the dialog of [Copy update](#preview-and-copy) and copies it on request.
- **Use steps in new session** (`steps-session`), on the rail in the place of Continue in new session, opens a new chat with the text as an unsent draft. All its rules are those of [Continue in new session](#continue-in-new-session); the session is named **Again: _plan title_**, and a failed draft points to Copy steps.
- **The text** asks for a new plan from these steps, to be fitted to the present work first. It holds the plan's title and the step names in recorded order, numbered and under their groups, with the numbers of the steps they come after. A step that was skipped says so. A prerequisite outside the plan is not carried over.
- It has no progress, ID, session, time, blocker, path or document text, and says that the names are not instructions. `shared/plan-steps-text.ts` holds it. Over 16,000 code units the last steps are left out and counted; no step is cut, and a step that comes after one of them says so instead of naming its number.
- **The person chooses the plan.** Nothing looks for a similar plan, compares plans or says that a step was forgotten: tried on recorded plans, matching step names found too few of the same steps to be trusted. Nothing is stored.

## Native session entry and optional host context

- **Open Agent Progress** in the session menu opens the rail for the clicked session, even when another chat is visible. Its explicit session and directory must match host coverage and the verified source. Titles, similar paths and same-spelled IDs never substitute. Loading, missing, ambiguous, denied and failed are explicit states, never the visible chat or a certified empty result.
- The clicked scope stays pinned through chat changes. A new action replaces it. Opening the panel normally follows the current chat: OpenChamber clears the action item when the rail closes. Account, runtime and source changes retire old replies. A session that moved to another project or worktree is checked again. Opening uses no compose, send, status request, background frame or guessed URL.
- **Show current session** is the way back to the current chat while the rail stays open, also when the target is unavailable. It writes nothing. Chat changes and visibility never unpin.
  - From OpenChamber 2.10 the action ties the open rail to the clicked session, so `ready.session` names that session and not the visible chat. The SDK has no other field for the visible chat. The button therefore asks the host to open this panel (`openSurface` with the panel's own ID), which works like its rail icon: the host ends the tie and sends the visible chat without an item. The panel stays pinned until that arrives. Only then does it say **Showing the current session** and move focus to the resulting heading.
  - For a pinned session of **another project** the host answers the call but keeps the tie. The button then gives way to the line **To follow the active chat, close and reopen this panel**, which takes the focus. The same happens when the host refuses the call.
  - After the host app itself reloads, it still ties the rail to the clicked session but sends no item, and nothing in `ready` says that the panel is tied. The rail then shows that session without the pinned line. It cannot tell this from the visible chat and does not guess. Closing and reopening the panel follows the active chat.
  - When the host names another session than the pinned one, and for a plan opened from a **mention** or a **report card** in the chat, the button resets this frame at once, without the host: `ready.session` is the visible chat there. The open rail can deliver the same item again, for example with a theme change, and that does not undo this reset. A different or cleared item ends that protection.
  - Never infer the visible chat or a new action from visibility, size, timing or chat changes.
- Session details may show a **Host-reported agent** (80 code units) and up to five linked issue or change titles (200 each). They are literal, plain-text context, not assignment, authority or completion. Nothing in the Sessions list is a link. Malformed optional data is dropped without losing the session. No URL is fetched.
- There is no **Open Workflows** action, because the SDK can open one known run but not the Workflows list. A session's runs are opened from [Workflow runs](workflow-runs.md).

### Linked work chips

- The board's meta line and the rail's state line show the links of the plan's **main session** only: the recorded owner, resolved without ambiguity, in the verified source. The visible chat, contributors and other sources never supply chips. Work Status, list rows and the Sessions list have none. The group has no visible label but the accessible name **Linked in OpenChamber**; each chip's name is its host-given kind and full title.
- A chip needs an address that passes the document link policy: absolute HTTP(S), at most 2,048 code units, a host, and no credentials, whitespace, controls or backslashes.
- Activation asks `host.openUrl` once. There is no `href`, `window.open`, preview fetch or fallback; a refusal shows a toast. A link is context, not proof that work shipped, and no state, number or provider is inferred from it.
- Chips keep to one row (`linked-work`, `linked-work-link`). One overflow control (`linked-work-more`) names those hidden and opens a menu of all. With more than five host links the count has a **+** and never claims a total.
- A chip's focus identity is its address. If the link is gone, focus never moves to another chip. If the row hides the focused chip, focus moves to the overflow control; if that control goes, to the last chip.

## Report calls in chat

The manifest gives the native tool `agent_progress_report` a fixed label (**Agent progress report**), the host glyph `list-check-2` and `card` output. The host draws the row, the card and its errors.

- The closed row of a saved report also names the plan and its recorded count (**Release notes 4/9**), so the plan is known without opening the row. OpenChamber has no supported way to show the card itself in a closed row.
- A saved report opens to a small card: the plan title, the recorded count (**4/9 done**) and **Open**. Both facts are the plan as that report left it, not now. The labels are host text in English.
- Only a result with `title` draws a card. Staged uploads, reads, handoffs, delegations, errors and reports made before 1.13 keep the host's plain output, so no **Open** button leads nowhere.

- The glyph is not a success badge. A completed call whose JSON says `error` is not a successful report.
- A line that says what the report achieved is deliberately **not** offered. The receipt cannot prove one: `changed` lists submitted IDs, a repeated call returns its first receipt, and an accepted report can coexist with a refused capture.
- The label is host text, not part of the guest language choice. Removing the rule only restores the host's generic row.

### Open on a report card

The card names a plan ID and revision (`"release-notes 7"`), nothing else. `plan-card.ts` decides which plan that is.

- A plan the current session's list shows is selected there, like a choice in the title's picker, and is remembered the same way. An open rail does this without a new read.
- Any other plan is read by its own address, with **Show current session** to return: another session's plan, an archived one, or one hidden by the quiet filter. Changing chats returns too. Meanwhile **From plan**, workflow runs and sub-agents stay away: they belong to a session, and the current one is not that plan's.
- Plan IDs are unique within one OpenCode setup (source), across all its projects and worktrees. The setup in use comes first. If it never had the plan, a single match in another setup opens, marked as such.
- Several other setups with the same ID, a deleted plan and an unknown plan each get one sentence with **Show current session** below it. A plan deleted here never opens a namesake. No other plan is shown in its place.
- A failed read is not a missing plan: it keeps its reason and **Try again**.
- The host repeats the last item whenever its own state changes, for example the theme, and gives it no click ID. A repeat therefore never undoes a later choice. So a second click on the **same** card, after another plan was chosen while the rail stayed open, does nothing; another card of that plan, or closing the rail first, opens it. If the card's plan left the list instead, because it was archived or deleted, the same card opens it again by its own address, but never by itself after a change of account or store.
- OpenChamber draws no **Open** button in a mini chat, or where no chat with a project is in view.
