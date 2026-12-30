# Needs you and Blocked

Needs you is the one list of what waits for the person: tasks reported in plans, and waits that OpenChamber itself shows. Blocked lists every reported blocker. Neither resolves, approves or changes progress. The read is specified in the [Needs you inbox](../contracts.md#needs-you-inbox-revision-1-additive-v2-read).

## Who gets in

Three kinds, each with its own label and way in. The rules for reported tasks are here; those for the other two are in [waits OpenChamber shows](#waits-openchamber-shows).

- **Reported tasks.** Only current **decision** or **review** details, reported by the plan's main session, when its recorded identity proves that it has no parent. A main session's relay counts. Direct sub-agent reports and sub-agent-owned plans do not. An unknown parent does not count.
- One pure predicate decides (`shared/needs-you.ts`; `itemNeedsYou` for plan tasks). Everything else stays in Blocked with its literal details. **N more blocked on other work** is only a count. Rows that support no current count show words without a number, never zero.
- A service whose rows lack `mainSessionKind` makes the inbox unavailable and asks for an update of extension and service together. It is never read as empty.

## Waits OpenChamber shows

- **Sub-agents** that wait for a permission or an answer: the ones the [sub-agent list](subagents.md) counts as waiting. A row has the title, **Permission** or **Question**, an unfinished task the plan already records for that sub-agent, the workflow it belongs to by exact session ID, and **Open session**.
- **Workflow runs** that need an approval or an answer: the ones the [runs of the session on screen](workflow-runs.md) hold. A row has the name, the state, the phase and the same **Open** as the run's card, with the same short reason after a refusal.
- They belong to one session: the selected one on the rail, the coordinator of the selected plan on the board. **All plans** widens only the reported tasks, so the group's heading names that session. The board has none in Insights, Project plans or Plans & to-dos.
- **Reported and observed stay apart.** The two groups have their own headings. An observed wait changes no task, plan state, plan count, badge, sidebar mark, handoff or stored record. It has no **Hide**, because nothing identifies it from one wait to the next, and no waiting time, because the host gives none.
- **Once each.** A run whose own agent waits is told by that agent alone, joined by exact session ID: the host does not say whether the run waits for something else too. The run comes back when its agent no longer waits. A reported task and an observed wait are never joined, because nothing proves that they are the same.
- **Order.** Reported tasks keep their order. Then sub-agents in the host's order (older first, a parent before its children), then runs, oldest first. A new wait therefore never moves the rows above it within its kind.
- **No read of its own.** The list uses what the frame already reads. On Document and History the board reads no run records and goes by the host's session list alone.
- **Sources.** A source that is off, refused, unsupported, or does not list the session adds nothing and says nothing. A list of runs that has not loaded cannot be told from one that is off, so it adds nothing either. Another source that may lack a wait gives the count a plus, and the list then says **Some waits may be missing.**
- When a row goes while its button has focus, focus goes to the sheet's heading or the board's button with a short notice.

## The inbox

- One count holds all three kinds. For reported tasks, the board's button counts every eligible item visible on this device, whatever the selected plan, filters, search or quiet-plan filter; **This plan** filters only the list. The rail and Work Status count the current session's plans, including those it helps with. Work Status adds the sub-agents that wait. It reads no workflow runs.
- A positive count is exact only after a complete, ungapped read (and complete session list) and while no other source may lack a wait; otherwise it has a plus. Zero has no number or badge. An incomplete zero says that nothing was found yet. An observed wait keeps the rail's entry; an incomplete zero of that kind alone does not. Failed, unverified and unsupported reads have their own line, never zero, and hide no observed wait: those are still listed and counted, with a plus.
- The board starts collapsed unless saved open. An open board stays open when the saved choices cannot be read, and shows that error with **Try again**. The rail's sheet always starts closed. One item opens at a time and quotes the agent's reason and request, untranslated. Escape closes it and returns focus to its row. Missing facts say Unknown. Opening an item also selects its task on Map or List, but keyboard focus stays in the inbox. That clears only the filters that hide the task.
- An opened item has one [answer box](#answering). Opening the item alone drafts, copies and opens nothing.
- **Hide** needs readable host device storage. It affects this device only, offers Undo, and is keyed by store, source, plan, task and blocker-details revision, so new details bring the item back. The inbox always offers a way to unhide. A failed save keeps the item and explains why. After a Hide, focus goes to the sheet's heading on the rail and to the inbox button on the board. If the save fails on the rail, focus stays on the action, the reason is announced and no Undo is offered.

![The Needs you sheet opened from the rail's footer bar over the plan in dark theme: the longest known wait, the This session and All plans switch, and an opened item with a typed answer, the line You press Send in the chat and the Add to chat button (synthetic example)](../images/needs-you-dark.png)

## Mark on the closed panel's icon

While the side panel is closed, OpenChamber draws its own small dot on the **Agent progress** icon when an agent newly asks for something. The tooltip adds the host's words, for example **2 items**. There is no sound, pop-up or setting. `rail-dot.ts` decides; what the host does with the number is in [Compatibility](../compatibility.md#mark-on-the-side-panels-icon).

- **What counts.** Reported decisions and reviews that were not there when the panel was last shown, in every plan of the verified source, as on the board's button. New blocker details make an item new again; another report of its plan does not. Items hidden on this device do not count. [Waits OpenChamber shows](#waits-openchamber-shows) never do.
- **When it goes.** On opening the panel, or by itself with the next reading after the items are answered, archived or hidden. What waits while the panel is shown is seen, so it never makes a dot later.
- **From which reading.** The one the panel's frame makes anyway, with no request, timer or stored value more. Only a settled list counts: while it is still being continued or checked, or after a failure, the dot stays as it is. The first settled reading is the baseline. The frame decides after each refresh and when the list has been continued or checked again between two of them. Another account clears the dot at once, even if nothing can be read for it. Another store does so with the first reading that names it. Both start over.
- **With unreadable plans.** Such a reading can add items; it cannot show that an item it lacks is gone. So items seen before stay seen until a complete reading replaces them: at most 1,000 beyond the reading, the oldest go first. A marked item stays marked while more plans are unreadable than when it was last read, because its own may be one of them. One that comes back with a newer report counts once. Otherwise it is taken as answered, and the dot goes. If it is read again later, it is marked again.
- **One writer.** The host keeps one number for the whole extension, so only the side panel's frame sets it, never the board or Work Status.

**No dot does not mean that nothing waits.** It needs a side panel that was opened once in this folder since the app loaded, and a selected session, because without one the panel reads no list. An item that arrives between closing the panel and its first reading after a quick look is part of the new baseline. A list too long to be read to its end makes no dot. Nor does a panel that was closed while it showed a plan opened from a [mention](summaries-sessions.md#composer-text-and-session-actions): it reads only that plan, not the list, until it shows the session's progress again. A panel that is only covered by another tab counts as shown, because the frame cannot tell the two apart: it makes no dot, and opening another tab in the closed panel's place takes a dot away. The [sidebar marks](plan-header.md#sidebar-marks) need no open panel.

## Answering

The person types an answer in the opened item and presses its one button. The chat of the session that asked opens with the answer in its message box, **unsent**. The person presses Send there. Agent Progress sends nothing, changes no task and removes no item: the item stays until the agent reports. "Added" is therefore never worded as sent or answered. `needs-you-reply.ts` holds the text and decides, `reply-box.ts` is the box, and a task has at most one box on screen: this one, or the one in [the map's details](map.md#selected-task-details) while this item is closed. Both hold the same words. Waits that OpenChamber shows have no box.

The button always names what it can do, before the press:

| Where | Button with text | What the press does |
| --- | --- | --- |
| The session is listed for the verified source, in the folder of the visible chat | **Add to chat** | Opens the chat, waits up to 5 seconds until the host names it as visible and a moment for its message box, then adds the text once after any draft that is there |
| The session is listed, but in another project or worktree, is a sub-agent's, or the rail is tied to one session | **Copy and open** | Copies the text, then opens the session for the person to paste. If the copy fails, nothing opens |
| The session is not available here. On the rail that includes every other project, because the rail lists the sessions of its own project only | **Copy reply** | Copies only |

- With an empty box the button is **Open session**; without a session it copies the first line alone. That line says which task and plan the answer is about, because one session can wait for several tasks. Titles stay literal, except that control, line-break and invisible format characters (except the joiners U+200C and U+200D) become a space.
- **Answering from the board opens the side panel and leaves it open.** The board closes as a chat opens, and a text added by then is lost or lands in the chat before it. So the board hands the answer to the rail, which adds it. If the side panel cannot take it, for example because it is docked at the bottom under the board, the board copies instead, and that answer is copied from then on. The host can give up the hand-over although the rail has the answer, with the code it also uses when no panel took it, so the board says that the outcome is unclear only if it is still open 6 seconds later. If it held another unsent answer then, the person stayed when the host asked, and the board says what the rail says: not added, whatever the host answered. An answer that the rail could not add stays in its box there. The same answer, edited on the board and added again, takes its place: each answer of a board has a random name that its edits keep. Anything else unsent there is kept beside a new one: words typed on the rail, and an answer from before the board was closed and opened again.
- One answer at a time, and not while **Continue in new session** runs. Nothing is retried. If the chat did not take the answer, a line says so, the words stay in the box, and a notice offers them to copy. After an unclear outcome the button only opens the session, so that the person looks first.
- **The rail opens itself without a tie first**, before every attempt: after a reload of the app it cannot tell that it is [tied to a session](summaries-sessions.md), and the host would go on naming that one. It also waits until it lists the session, which it never does in a window without a chat.
- **OpenChamber selects the whole message box** just after it opens a chat, so the next key would replace what is in it. The text is therefore added a quarter of a second after the chat is visible, which ends the selection. After **Open session** and **Copy and open** the host's selection stays, so a paste replaces an earlier draft in that chat.
- The answer has at most 7,000 characters. A longer one is never cut: the button waits until it is short enough. Its description says by how much, and a press says it once more.
- **If the request changes**, typed words stay with a note, and an answer that was already added or copied is cleared. **If the item leaves** while its open box holds words, the row stays without a count or Hide, and the words can be copied until it is closed. A closed row with an answer that went nowhere shows **Unsent answer** in place of its category.
- Enter adds a line and no key sends. Escape closes the item, except while an input method composes. The box never takes focus by itself. On a phone the sheet may use all the room above the keyboard while an item is open, and does not change its height when the field loses focus: a tap takes the focus before it clicks. In the rail's sheet the box stays at the lower edge while a longer request scrolls behind it, where the frame is at least 560 px high. The phone's sheet keeps the whole box in view, or, where the box does not fit, the last line of the text and as much of the button as there is room for.

The words live in the frame's memory, never in storage, a request to the service, a log or an export:

| Event | Typed answer |
| --- | --- |
| Item, sheet or list closed; Hide; another scope, language, plan or chat of the same project | Kept |
| Another account or store | Dropped, and a running attempt ends |
| Leaving the board | OpenChamber asks first and names the task (hosts with the page guard), also when copying the answer failed. A person who stays, after pressing the button of another answer, finds both answers still in their boxes |
| On the rail: a chat of another project or worktree on desktop, a reload, an extension update | **Lost** |

What Agent Progress cannot see or prevent:

- A side panel in its own window has no chat and lists no sessions. An answer typed there can only be copied. One from the board opens its chat but is not added: after 5 seconds a notice in the panel's window says so and offers it to copy, and the row there is marked.
- After a reload of the app, a rail tied to a session of another project cannot be told from an ordinary one, and its text can be lost.
- An expanded side thread takes the text instead of the main chat, and a read-only chat can leave it to the next one.
- If the person switches chats in the instant between the check and the draft, it can land in the chat they switched to.
- A board that is opened again does not remember an answer it handed over. The rail does. An answer typed on that board is a new one, also when the person means it as a correction, so the rail can then hold both.

## Reading it

- Health must advertise exactly `needsYouInbox: 1`. The first window rides on the frame's own list read (`needsYou=1`), or on the search-freshness read. Rail and board add `needsYouTiming=1`; Work Status does not. There is no extra timer or poll.
- A refresh can ask for one more window, up to eight per traversal; then **Load more** asks for one per press. A window holds up to 256 open plans, and closed plans take no place, so this takes some 2,000 open plans. Counts come from the distinct held rows through the shared predicate, not from the wire's category counts.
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
