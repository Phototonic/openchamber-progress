# Shared rules

These rules hold for every view. Each frame (rail, board, Work Status) is a separate document with its own state.

## Data into the views

- `ui/shared/adapter.ts` is the only module that knows the wire format. A protocol or schema other than 2 is incompatible. All requests go through `host.serviceRequest`. There are no runtime dependencies, remote assets or CDN loads.
- **Identity.** A plan key is `${sourceId}/${id}`. The cache identity is frame generation, store and source binding; a change resets view state and every cache. Equal IDs from another source, store or read are never the same thing.
- **Counts** in rows and summaries come from the service. Contributions never change counts.
- **Detail** loads only for the shown plan. Every page must match the first page's store, binding and plan. If the revision or cleanup generation changes, the read restarts, within bounds. A failed continuation or exhausted page limit is an error, never a partial detail.
- `dependencies`, when present, must be an array of nonempty strings, or the reply is refused. Optional annotations (blocker, timing, delegation) are validated again and dropped when doubtful; the plain fact stays, and a dropped delegation never reads as "unassigned".
- **Document** pages pin the first reply's capture and are checked against store, binding and source. A mismatch discards the text.
- **Optional features** depend on the exact health capability. Without it the view explains or hides the feature and sends no request.
- **Source trust.** Host titles, live state and live placement apply only to plans of the verified bound source. Other plans use plain "Session …" labels, "from another OpenCode setup", and their recorded location, even when a host session has the same ID. A session this window does not list keeps the plain label with "Not open in this window" or "Live state unavailable". **Open session** also needs the session in this host's current snapshot.
- **Paths.** Drive-qualified Windows paths compare equal across slash direction and drive-letter case. Folder-name case is kept, similar prefixes prove nothing, and POSIX backslashes are ordinary characters. Paths are shown as received.
- Reported text is always set as text, never as HTML.
- An item ID matches rows only within its store, source and plan. It is not a lifetime token ([item identity](../contracts.md#item-identity-and-structural-revisions)).

## Honest states

Every state below is distinct. An empty result is claimed only after a successful complete read.

| State | Shown as | Hook |
| --- | --- | --- |
| Loading | "Loading progress" | `state-loading` |
| Not set up | "Agent Progress is not set up yet" with **Set up**, which only opens Setup and reads its status (from Work Status it opens the rail) | `setup-needed` |
| Setup refused with a conflict | "Progress couldn’t verify this setup"; points to Settings → Setup and reads no plans | `state-setup-refused` |
| Not approved, paused, disconnected, unavailable, busy, damaged, incompatible or unreadable | banner with **Try again** | `state-<kind>` |
| Refresh failed after good data | the last data with its time and "may be out of date" | `stale-banner` |
| Setup lost after good data | the last data with its own banner | `stale-banner` |
| Recording off | quiet warning line | `capture-off` |
| No reports, or no plans | empty state | `empty-state` |
| No session selected | "No session selected"; reads health only | `unscoped-state` |
| Filters match nothing | empty detail | `filtered-empty` |
| Other or unverified setup | text or badge on the plan | `other-source`, `unverified-source` |

- `ready: false` is never an empty board. Other HTTP failures keep their own class and are not proof of a Setup problem.
- When two panels start together, one can receive a 503 `managed-step-port-busy`. It shows **Progress is busy** and tries again on the 8-second cadence.
- **Recording is off** appears once per surface. The inbox, the sub-agent roster and the footer do not repeat it.
- Live session state is always separate from task status. Age is information only; nothing is inferred from it.

![Draft sidebar with no session selected (synthetic example)](../images/no-session-draft.png)

## Refresh and memory

- **Polling**: every 3 seconds, 8 seconds after a failure, paused while hidden, stopped on `pagehide`. There is one poll per frame. A feature that needs fresh data rides on it (`ViewSpec.freshness`, `ViewSpec.refreshed`); do not add a timer. The only other timer is the 30-second text-only label ticker.
- **Latest context wins.** Session and directory are adopted together before any read. A context notice reads again only when the list scope changes. An obsolete read is retired, not awaited. At most one obsolete and one current read overlap, with one queued follow-up.
- **Hidden frames** start no reads, paint nothing and retire detail reads in flight. A frame paints once when it becomes visible. Some hosts report a closed rail as visible; its polling then continues within the same bounds.
- **Before the host is ready** no view context is built and no read starts. No fallback locale is invented.
- **Scoped memory.** A frame remembers the last complete read of up to 8 scopes, keyed by account, store, binding and scope. A known scope paints at once and revalidates quietly. An unseen scope shows loading, never another scope's data. A store or binding change, setup action or disposal clears it.
- Details are kept for up to eight recent plans; a shown plan or a read in flight is never dropped. A failed detail read is retried once per successful refresh, never per repaint. A reply newer than the list waits until the list names that revision, so there is at most one re-read per revision change.
- A reply read under an old capture state is discarded and read again.
- **Workspace streams.** One project stream; session streams are limited to 4 on the rail, 2 in Work Status and 16 on the board; the total is 32. This reads host discovery and never opens projects or starts discovery. Membership needs an exact configured checkout or an unambiguous ready worktree; anything else is grouped by recorded directory. It is never placed in an enclosing project such as the home folder, and recorded repository IDs are not compared with host project IDs. A replacement stream waits until the old one is released. Streams restart after each session or directory notice, because the host clears them silently.

## Repainting

- `app.ts` decides when to paint and delegates the rest. Each part it delegates to owns its state, limits and timers, is told only what it needs, and is disposed with the frame; do not share one mutable context object between them.
- A repaint replaces the root, and only when data, live state, context or view state changed.
- **A running session's latest tool call is no reason to paint.** It changes with every call, so `latest-call.ts` writes the new text into the lines on screen and touches nothing else: no request, timer, live region or focus change. A reading that is gone leaves its line blank at the same height until the next paint. Only a line that has no room yet, or whose text the reader is selecting, asks for a background paint. A hidden frame writes nothing and catches up when it is visible.
- **A `:has()` rule names what it styles.** Its last part carries a tag, class, id or attribute. With `.a:has(.b)>:not(.c)` or `.a:has(.b)>*`, Chromium styles every element of the frame again after any change to a text or element, several times per press on a large map. `tests/browser/stylesheet-has-rules.test.ts` checks this.
- **Background paints wait** while a kit popup is open, a control is pressed (until release, cancel or window blur, also outside the frame), or text is selected (at most 15 seconds, `SELECTION_HOLD_MS`). They also wait while an [answer field](needs-you.md#answering) has focus, until 15 seconds after its last change or until focus leaves it: a new field would end an input method's composition. The frame's own live popups (More, and Filters with its dropdowns) do not hold paints: they update in place, so freshness, capture and deletion are never delayed. A touch or pen press is held until its click, at most 0.4 seconds after release (`TOUCH_CLICK_MS`): that click can come several frames later, and a repaint before it would move the control away from the finger. Surfaces without selectable text, such as the map canvas, keep painting while dragged. Context, scope and authority changes paint at once, so retired content cannot stay usable. Use the background lane (`invalidate()`) for data and an explicit view update for a person's action. After an `await`, pass `updateUi` a function, so it merges into the latest state.
- Focus, scroll, disclosures and typed fields survive. A repaint alone never moves focus to a heading and never takes focus into a frame that does not own it. Focus returns only within the same plan and source.
- **Reading identity** is account, store, binding, view scope and plan key. A revision keeps it. A new identity clears filters, disclosures, positions and explanations, and equal IDs never carry them over. This state is frame-local and never stored. A control from a retired identity does nothing.
- **Restoration.** Focus on a removed task falls back to the nearest shown ancestor, then the Tasks heading, never an unrelated task, with a short notice. A row that a filter hid can fall back to the next or previous shown task first. During a loading gap focus waits at the Tasks heading. A visible task row keeps its viewport offset, within the page's scroll range. If open facts cross the top of the view, the facts keep their offset instead. With no task in view the page offset is kept, so an off-screen task never pulls the page. A complete revision without items forgets all disclosures.
- **Controls that remove themselves** hand focus once to their section heading with a short notice (`focus-handoff-notice`). The hand-off is dropped if focus moved or the store changed. A control that was only disabled while it worked gets its focus back.
- **A retry whose problem clears by itself** does the same. Mark it with `recovers(control, landing)` (`focus-handoff.ts`). If a repaint takes it away while it has focus, focus goes to the heading a successful press would reach, with the same notice, even when a background refresh recovered first and nobody pressed it. While the part is only read again, focus waits, and it returns to the retry if that read fails too. With `waiting` in the landing it rests on that part's loading line meanwhile, so a press never drops it. Focus elsewhere is never moved. Mark every retry that a background refresh can remove. For a part of a plan (task details, Document, History, task report history) use `readAgain(line)` (`notices.ts`): focus rests on that loading line and goes on to the plan's title. Activity goes on to its own heading, the capture search to the document's title, and the summary dialog to its heading without a notice. **Refresh digest** comes back with the digest, so it keeps its focus. Search and Insights retries follow the same rule: while they read, focus rests on **Search results** and on the loading line. The counts retry stays in place, busy, until its read worked. An expiring bulk result is [Cleanup's](cleanup.md#running-a-batch) own.
- **A control that only reads** (no failure, no notice) never drops focus either. If it stays, keep it focusable while busy (`aria-disabled` and a guarded press), as **Compare** and **Refresh captures** do. If it goes while its part is read, as **Older reports** and **Latest reports** do, mark it with `recovers` and rest on the loading line. Focus then returns to it, or goes to the part's retry or to what stays of the part.
- Every reveal (jumps, prerequisites, search hits, History) uses one navigation path inside the current plan article. It scrolls instantly. A target that no longer exists gives a local notice. A target hidden by a filter clears the task filters and says so once. A poll or repaint never repeats a reveal.
- **Element.moveBefore** keeps focused rows and cards connected where the browser has it.

## What may be stored

Only the following is stored, and only through SDK storage. Everything else is frame-local.

| Record | Scope | Content |
| --- | --- | --- |
| `interface-language.v1` | device | language choice |
| `planning-tool-<tool>.v1`, one for each planning tool | device | Automatic, Always show or Hide |
| `quiet-plans.v1` | device | quiet-plan filter |
| `progress-view.v1` | device | hidden inbox items, board inbox expansion, dismissed count notes |
| `rv1.*`, `sv1.*` | device | reviewed and seen revisions |
| `plan-seen.v1` | device | what was last read of each plan kept in files: scrambled ids, counts and times, at most 120 plans and 32 KiB ([rules](project-plans.md#done-since-the-last-reading)) |
| `rail-plan:<sessionId>` | host storage | the plan chosen on the rail |

Device records need `features.deviceStorage`. There is no browser-storage, instance or server fallback. The host separates them by browser profile, runtime, extension and installation. They are not isolated per signed-in person and not synchronised across devices.

There is no button that clears them. They lie in the storage the browser or the desktop app keeps for OpenChamber: clearing its site data removes them, together with everything else OpenChamber keeps there. After the extension is uninstalled they can no longer be reached, and a new installation starts without them. Losing them changes no report and no file.

## Planning tools

**Settings → Planning tools** decides whose plans [Project plans](project-plans.md) shows, and by that whether the switch and the rail's menu row are there. `planning-tools.ts` holds the choices and what is known about the folders; `ToolPlansRow` in `progress-shell.ts` gives the rail's More the row.

- Each tool the service can read has a row in that menu, by name, with its choice; the row opens **Automatic** (default), **Always show** and **Hide**. Automatic counts when a folder uses the tool: the session's folder on the rail, any listed folder on the board. The service answers that ([contract](../contracts.md#planning-tools-in-use-additive-v2-read-revision-1)). For Superpowers a plan in one of the [other usual places](project-plans.md#plans-kept-in-files) counts too, where the service advertises `superpowersElsewhere:1`; only then does the question carry `elsewhere`.
- Project plans is offered when at least one tool is. Inside it, a tool set to Automatic is listed only in a folder that uses it.
- Only tools set to Automatic are asked about, in one look for all, again after 60 seconds at the earliest and only with the frame's own refresh. At most 256 folders are looked at. A service that cannot read plan files is asked about OpenSpec and Beads only, because it refuses the other names.
- **Doubt shows the entry.** An older service or a look that failed hides nothing. Only a choice that is not read yet keeps the row away for that moment.
- The row stays while Project plans is open, also after **Hide**. While a menu is open it neither comes nor goes; a late answer waits until the menu is closed.
- Without device storage the choices are disabled and Automatic counts. A choice is shown as set only once the device has kept it.

## Shared primitives

`primitives.ts` pieces only present. They read nothing, store nothing and start no timer.

- **Tokens.** Only host `--oc-*` tokens; no fixed palette or font. Orange is kept for Blocked, primary actions and focus. Selection uses the neutral selection token.
- **Status marks** have one shape per state. A mark without words has a name; one beside words is hidden from assistive technology. Working is named **In progress**, never "Running".
- **Segmented bar.** Segments are done, working and blocked over the total. Each is at least 3 px wide, so a small count stays visible. Skipped is outside the total. No bar is drawn for a zero total. Its label names every nonzero count.
- **State chips** show the count they are given and never recount. Zero draws nothing. Only an interactive chip is a button.
- **ⓘ disclosures** are for general explanations, never warnings. They open on keyboard focus or click and are no dialog. They have no `aria-haspopup`, so they never hold a repaint, and the closed text still describes the trigger to screen readers. A pointer press opens on the click only, so one press cannot open and close it. Escape closes it, keeps focus and leaves it closed until a new focus or click. Whoever removes or replaces their root must call `dispose()`, also for those never opened. Disposal is not a close by the person: the same reading opens them again on the next paint.
- **Menus** (`moreMenu`) can hold headings, notes and radio rows, whose name says the group too. They use native buttons with roving focus, arrows, Home/End and type-ahead. In menus and pickers, a row that moves under a still pointer never replaces the keyboard choice; only real pointer movement does. Only one popup is open per frame. A refresh keeps the menu and its level open. Focus stays on the same row, or goes to the first enabled row if that one is disabled. The menu closes when its trigger goes or a new reading starts. The accessible label of a text trigger begins with its visible text. Escape returns focus to the trigger.
- **Warnings** are visible lines whose words carry the meaning.

### Overlays

`overlay.ts` draws non-modal dialogs and sheets without backdrop or focus trap. One `OverlayOwner` per frame keeps the open state, because nodes are replaced on every paint.

- One overlay is open at a time. A new reading closes it, moves no focus and retires its token. A late reply must check `live(token)` before it paints.
- `commit(root)` runs after each paint is attached and after the frame's own focus restoration.
- Opening moves focus to the heading once. Close and an unhandled Escape return it to the opener, but only if the overlay held focus or focus was lost. Nothing is stored.
- Overlay entries never set `aria-haspopup`; that would defer repaints.

## Test hooks

Browser tests find elements by `data-testid`. The source is the list; these rules hold:

- Existing hooks are stable. Rename one only together with its tests.
- The same plan ID can come from two sources, so match `data-source` as well. Scope map and OpenSpec selectors to their frame.
- `progress-group-needs-you` and the per-task `needs-you-*` hooks belong to the List's **Blocked** group, not to the inbox.
- Search hits never use the canonical `item-*` hooks.
- Overlay, menu and state hooks are composed from an ID: `<id>-heading`, `<id>-close`, `<identity>-trigger`, `<identity>-<row>`, `state-<kind>`, `<id>-action`.
