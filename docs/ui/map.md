# Dependency map

The map shows one reported plan as task cards with arrows from prerequisites to their dependents. It is on the board and the rail; Work Status has no map and loads no map code. It observes reports. It never schedules, starts, assigns or completes work. The task list stays the accessible alternative in each frame. The reply is specified in [plan graph](../contracts.md#plan-graph-revision-1-additive-v2-read).

- **One renderer.** `dependency-map-view.ts` draws both frames, which keep independent reading state. It hands each paint to the plan drawing or the one with [supplied states](#maps-with-supplied-states). `dependency-map-canvas.ts` and `dependency-map-speech.ts` own everything that outlives a paint, for both kinds of map; `dependency-map-frame.ts` and `dependency-map-supplied-frame.ts` are what the board and the rail mount. It never recomputes or filters geometry. Every recorded string goes through `textContent`.
- **Nothing is persisted.** View, selection, filters, zoom and position are frame-local, with no preference or URL switch.

## Choosing Map or List

- A new reading opens on Map when `planGraph === 1` and a complete, matching detail has at least one dependency from a task to another recorded task. Group metadata, missing targets and edgeless plans do not count.
- An unsupported service selects List and sends no graph request. No graph request is made only to decide the default.
- While this is undecided, List is provisional and shows a loading placeholder. A failed detail read shows its error and **Try again**; a later success may still choose Map.
- The automatic choice never moves focus or announces a task.
- Any explicit choice, including choosing the provisional List again, wins over later data. A settled choice survives revisions of the same reading, even when edges are added or removed. A new account, store, binding, scope, source, plan or cleanup generation resets it. On the rail a session or plan change also resets it. A host-session notification alone does not reset the board.

## Snapshot and geometry

- **When it reads.** A frame requests the graph only while its own Map is shown and the frame is visible, pinned to the complete detail it already holds. Leaving Map, hiding and disposal retire the work. A settled map sends nothing on unchanged polls. An unsettled one tries once per successful refresh through `ViewSpec.refreshed`, with no poller of its own.
- **`readPlanGraph`** sends one pinned request only when health says `planGraph === 1`. It has no health fetch, paging, retry, fallback, polling or cache. The adapter checks size, envelope, counts, identity and graph invariants. A failure gives no usable graph. Only a validated graph with zero items is "empty".
- **Identity.** A claim binds account, store, service binding (verified or not), reading scope, source, plan and cleanup generation. Board scope is its filters or search, not its host session. Rail scope is the selected session: leaving and returning starts afresh, while added directory data for the same session does not. A late stored plan choice never overrides newer navigation and never restores map state.
- **One picture.** Structural revision, cleanup state, item coverage and order, and common fields must match between detail and graph. Header, detail, contributions, links, graph and dependency facts belong to one picture: never a new header on old cards. A first page of a failed read is never complete detail.
- **When it cannot match.** A newer or conflicting candidate keeps only the last picture of the same identity, marked Updating, without readiness emphasis or live overlays. Not found clears the picture. A changed identity or cleanup state resets at once.
- **Layout** has two stages, both of the full plan. `dependency-map-layout.ts` gives every task its step. Its key is the ordered task identities, prerequisite pairs and card metrics. `dependency-map-arrange.ts` then [places the cards](#placing-the-cards). Neither reads status, title, attribution or time, so status changes and filters never move or resize a card. Groups add no vertices or inherited edges. Invalid graphs fail closed.
- **Large plans** keep the same cards and look. With more than 200 cards, a map with no measured size first paints its canvas alone and draws its cards once, in the paint that follows the measurement; a hidden frame does so when it is shown. A paint also leaves the document's `lang` alone unless the language changed, and the edge fade's widths are not inherited, because either would restyle every card.
- State and geometry live outside the replaced root. The map article never carries the task list's `data-reading` marker. A graph completion, measurement or passive refresh uses background invalidation, so it never closes an open picker.

### Placing the cards

- **Direction and card size.** Steps run across or down, with full (236 × 104 px) or compact (150 × 82 px) cards. Both have room for a title of three lines. The frame takes the direction that shows the whole plan largest: across unless down is clearly larger. Comfort comes before the overview: a canvas of 624 px or wider (592 px by touch) always has full cards, and a plan that does not fit is moved about in. Compact cards are only for a narrower canvas in which full ones would have to shrink.
- **It is chosen rarely.** The choice is made when the canvas is first measured and again only when a side of it becomes 20% longer or shorter. How a drawn map is arranged (across, down, or down with the cards without arrows beside it) then stays, unless the one it would open with now shows the plan at least 25% larger, or shows the whole plan at 80% where the drawn one no longer does. So a small resize never flips it. In a narrow canvas full cards become compact ones, and the other way round, only 10% past the size where their text stops being readable; the plan is then arranged anew. A drawn plan that stays under 40% either way, one of hundreds of tasks, is not turned at all.
- **A map that nobody has seen is not a drawn one.** A closed rail and a board that is mounted hidden may be laid out, and measured, at a size that nobody ever sees. Until the canvas is first on screen (`dependency-map-sight.ts`, an `IntersectionObserver`), a clearly other size, any other width or a revised plan arranges the map as if it opened then. From then on the rule above holds, also when the frame is hidden and shown again. The browser cannot tell when a host shows a frame under full transparency, so such a map counts as seen.
- **Reading well.** Steps are centred and cards are drawn towards the ones they are linked to. Neighbours swap places while that uncrosses arrows, with a fixed number of passes and less work for a large plan. Room that is left over goes between the cards, up to a limit.
- **Survivors stay.** After a revision, a card that is still on its step keeps its place, and a new card takes the free place nearest its neighbours. A removed task's place is forgotten, so a reused ID starts fresh.
- **Spare room** goes between the cards, up to a point, only where the whole plan is shown: at 80% or more, by touch at 85% with compact cards and 100% with full ones. In a plan that is moved about in, the cards stand no further apart than they need.
- **Cards without arrows** stand in list order, in rows below the linked ones and below the lanes of arrows that pass outside those, so no arrow runs behind one. A row holds as many as the linked cards are wide, or another number where that shows more of the plan at once. A plan without any arrow is a grid with the number of columns that suits the frame. On a [map with supplied states](#maps-with-supplied-states) whose canvas is under 624 px wide, with a mouse, they may stand beside a plan that runs down instead, in rows from its top and past its arrows, in as few columns as its length has room for. A map opens so only where the whole plan is then shown, and more than 10% larger. Once it is drawn they stay beside or below by the rule for the whole arrangement, also when the canvas becomes wider, and rows below take in more or fewer cards only where that shows the plan larger. A new card without an arrow moves no linked one.

## Cards and words

- A card has its state's mark, the literal title on up to three lines over its whole width and one line at the bottom, which begins with the mark. That line has who works on it and the reported time where they are known; otherwise it has the state in a few words, such as **Waits for 2**. A linked child plan adds its progress. Group labels, report authors and unlock chips are not on cards. A shortened title is whole on hover and in the card's name.
- State tints the fill and the border, with host colours. **Who** is a round badge with one letter. Its colour comes from the name, so an agent looks the same on every card. It appears only under the [assignment rules](#assigned-sessions-on-the-map). A small square on it is session activity. Beside a badge a waiting task says **Waiting**; the details have the number.
- The accessible name has the full title, state and direct relationship counts. The non-live description gives the current unlock count.
- While a picture revalidates, the focused card keeps its name until focus leaves or the picture settles. Stale unlock guidance is withdrawn at once.
- Shape and words carry the meaning; colour only supports it.
- The map region's accessible name has the plan title, the number of tasks and the count of each state. The plan header above it shows progress, so the map adds no second heading, count row, participant filter or roster.

| Words | When | Mark |
| --- | --- | --- |
| In progress | working | ring with centre dot |
| Ready | active, current, every recorded prerequisite done | ring with right-pointing triangle |
| Waiting | active, current, an unfinished prerequisite | ring with clock hands |
| Waiting on skipped task | active, current, a prerequisite was skipped | dashed ring with clock hands |
| Needs you / Blocked | blocked; only the shared `itemNeedsYou` predicate gives Needs you | filled disc with “!” |
| Done | done | filled disc with check |
| Skipped | skipped; never counts as done and unlocks nothing | dashed ring with dash |
| Not started | pending on a closed plan, or the picture is not current | plain ring |

**States.** Loading shows no partial cards. **Updating…** keeps the last consistent picture, names its revision, hides Ready and unlock guidance and offers **Try again**. It lies on the lower edge of the canvas and moves nothing, because every report brings it for a moment; what is hidden meanwhile is in its tooltip and read by screen readers. A read failure keeps the picture under the same rules with a warning. Unavailable (no capability or usable identity) and not found show no diagram, even if an older picture is held, and report no revision and zero counts.

A plan without recorded prerequisites says so and places cards in list order without arrows. Group-only prerequisites are named as group context, never drawn or inherited. A filter that matches nothing offers **Show all tasks**. A chosen group that was removed is reported, not widened. **Group context** lists every group's path and recorded prerequisites as text, and opens by itself when there are no task cards or arrows.

**Key.** With a mouse, a wide map lists the marks that are on it beside the tools. It is decorative, because every card says its own state, and it leaves out what does not fit.

## Arrows

- Arrows are decorative SVG (`aria-hidden`); the relationships are in card names and the details. They run from the prerequisite's far side to the dependent's near side, right or down with the plan. An arrow past several steps keeps to a lane through the gaps and never runs behind a card; in a very large plan it goes around the outside. Done prerequisites are quieter and skipped ones dashed. A hidden endpoint hides the whole arrow without changing counts or layout.
- **What other arrows already say has none** (`impliedLinks`). When B needs A and C needs both, the map draws A → B → C and no line from A to C. The prerequisite stays recorded: counts, accessible names, `[` and `]`, the selection chain and the details have it. The line is drawn where it says something: when B was finished or skipped before A, so that C still waits for A, when a filter hides B, and for an arrow with a [style of its own](#maps-with-supplied-states). A skipped A stays a wait here, so its line stays; with [supplied states](#maps-with-supplied-states) it is none. A completion preview counts an assumed task between two others as finished and keeps the arrows from an assumed one, and the replay adds the lines that only its moment needs. The lane of each is always kept free, so no card moves when a line comes or goes. The small maps on the cards of Project plans follow the same rule.
- **Arrow state** (`arrowCue`) applies only to an active, unarchived plan with a current picture. It uses the two reported statuses in that picture only, never session activity or report age, and changes no other fact.

  | Prerequisite → dependent | working | pending or blocked | done or skipped |
  | --- | --- | --- | --- |
  | done, working or pending | blue dashes | quiet when done, else plain | quiet when done, else plain |
  | blocked | stop bar | stop bar | plain |
  | skipped | grey dashes | grey dashes | grey dashes |

- **Blue dashes** run into a task that is reported in progress, so the eye goes to where the work is. They do not mean progress made. **A stop bar** is a warning-coloured line with a bar; it never moves and does not say that the dependent is blocked. Arrows of the selected chain take the accent colour and keep their dashes or bar.
- **Motion** needs the eligible picture, the reported-work gate (`showsLiveness`), a visible Map, no reduced motion and every cost bound. The region then has `data-motion="on"`. Otherwise the dashes stand still with the same meaning. Hiding, leaving or disposal revokes it in place; only a repaint after revalidation restores it. Speed never depends on arrow length, age or counts.
- **Cost bounds** (`MAP_MOTION_LIMITS`): at most 300 arrows in the full plan (filters do not lower it), at most 24 visible working arrows and as many cards in progress (only the chain's while a task is selected), and zoom of at least 50%. Past any bound everything stands still (`data-motion-fallback`); an arbitrary subset never moves. The bounds exist because moving dashes repaint their layer on every frame. Coming back within every bound resumes them without a new read.
- Each arrow stays one `path[data-from][data-to]`. The dashes are separate decorative paths in the `.ap-map-flows` layer, without pointer events. They and the ring of a card in progress share one steady 2.4 s cycle, the only loops on the map.
- **State changes** of a card fade over 0.3 s where motion is allowed; its place and size do not change. Pans, zooms and fits are instant.

## Opening view and canvas

- **Opening**, once per reading after the canvas is measured and [on screen](#placing-the-cards): the whole plan if its text can be read, at 80% or more (compact cards on touch 85%, full ones 100%). Otherwise current work: in-progress and Needs you cards with direct neighbours if they fit, else the first in-progress card, then Needs you, then ready. Current work opens at 100%. With no current work, fit all. Opening never selects, moves focus or repeats on polls.
- **While the picture is being checked** its current work is not known, for example when a frame is shown just as a report is being read. The whole plan is then shown, and the map opens as above once the picture is current. A pan, a zoom, a selection or any other map action before that makes the view the reader's, and it stays. A card that has the keyboard focus by then stays in view: the map opens at its usual zoom and moves only as far as that card needs. An opened map whose canvas changes during such a check stays on the work that was last known.
- **While nobody can see the canvas** the opening is not settled either. A map in a closed rail follows the work, and opens on what is current when it is first seen. From then on a report no longer moves it.
- **Staying on the plan** (`clampedFrame`). An axis that fits is centred. Otherwise the target is centred on both axes, clamped so that no empty canvas shows past the content. Content means the visible cards. Where a card would then end just inside an edge or lose only a sliver to it (`openingFrame`), the view moves by the little that frees it, or opens up to 10% smaller. Opening and **Focus current work** give the same frame.
- **Fit** shows every visible card, and the arrows that pass outside them, also those of a moment of the replay, without changing filters. It enlarges a small plan so that it uses the canvas: up to 125%, 120% for compact cards and 115% for one or two cards. A single row on touch stays at 100%, so there is background to pan by. It leaves 32 px around the cards on a fine-pointer canvas at least 640 px wide and 16 px elsewhere. Its accessible name carries the count.
- **Height.** With a mouse the canvas takes the height that is left in the frame after the header, the toolbar, the row under the canvas and the footer. What stands around it is measured after each paint. It does not depend on the plan's size, nor on the selection where the row under it has a strip, so nothing below it moves. The board's open [Needs you list](needs-you.md) is not counted: it moves the map down the page and takes no height from it. In a very short frame it keeps 180 px and the page scrolls, but on the rail it always ends above the footer bar. A plan's map keeps the bar's place while there is none, because a task that starts or blocks brings it; Project plans never have a bar, so their maps use that space. On touch it takes at most 56% of the frame and 480 px, and no more than the plan needs, so the page keeps scroll handles. It also leaves the strip's play bar and handle in view under it, unless that would make it lower than 200 px. An empty plan has a low canvas.
- **Edge fade.** Content fades over 36 px where it continues past an edge. The mask is on `.ap-map-layer`, never on `map-viewport`. It clears for a focused or selected card that reaches the strip, so a focus ring is never dimmed. Forced colours use no mask.
- **Under the canvas** (`map-under`) is the owner's strip, if it gives one, and the selected task's [details](#selected-task-details). At 760 px or wider they stand side by side in a row of fixed height (28% of the frame, 150 to 226 px; on touch 226 px), the strip on 36% of its width and the details on the rest, and scroll inside; a strip that needs less may make the row lower, and the map gets the rest. In a narrower frame the [timeline strip](document-history.md#replay) takes at most 25% of it (150 to 320 px), except on touch, and the details take its place while a task is selected. So the whole strip, its times included, stands above the footer bar. Selecting never resizes the canvas, except for a request with its [answer box](#selected-task-details) in a narrow frame; it never moves cards or changes zoom, and nothing covers the canvas.
- **Without a timeline to draw** the strip of a reported plan is a low row, `plan-next` (`next-cards.ts`, the cards of [Project plans](project-plans.md)): a blocked task, one in progress as **Now** and one that is ready as **Next**, three at most, by their titles. A card selects its task. With nothing to say there is no row, and the map has the room. An active plan's next report brings the timeline, so its map is laid out and framed above the room that this will take (`foot`), and nothing moves when it comes. The empty part of the canvas is also where the details open. Then, and in place of the low row, the details of a selected task take their height from the canvas and give it back: the cards stay where they are, and only a selected one that would be hidden is moved into view.
- When a repaint changes the header height on a scrolled page, the canvas stays where it was on screen.

## Selecting and moving

- **State lifetime.** One controller per frame lives outside the replaced root, keyed by `mapReadingKey`. A new revision keeps transform, selection, roving card and filters; a new identity forgets them and any pending list target. A structural change keeps the selected card's screen position where possible. A removed selection moves to the next surviving visible card, then the previous one, then the heading, with one notice only if the frame owned focus. A resize keeps the zoom, the selection and its visibility, or the centre point when nothing is selected.
- **Canvas semantics.** It is a named region of native buttons, described by the key help, with exactly one `tabindex="0"`: the selected card, else the last one used, else the first visible one. A plan without task cards makes the canvas itself one named target; when filters match nothing, **Show all tasks** is the only target. It has no application, tree, grid or listbox role. Tabbing to an off-screen card pans to it without selecting. A press moves nothing until its click: only then is a card at the edge brought in whole. Passive focus restoration never pans. `overflow: clip` stops focus from scrolling the canvas under its transform.
- **Keys** work only while a card or the empty target has focus, never with Ctrl, Cmd or Alt and never in fields: arrows move to the nearest visible card without wrapping; `[` and `]` go to the first recorded prerequisite or dependent and reveal it; Escape clears, and with nothing selected is left to what stands around the map; `F` fits; `+` and `-` zoom by 1.2. Tab and Shift+Tab leave normally. The page scrolls only when the focused card is outside the frame.
- **Mouse and pen.** A click on empty canvas clears the selection; the clear waits for the click, and a click displaced by the page moving is swallowed once. A drag of 5 px or more pans and never clears. Wheel and trackpad pan; Ctrl/Cmd wheel stays browser zoom. Panning stops while a shown card is still within 48 px (`MAP_REACH`), so the plan cannot be lost; a filter or layout change never moves the view for this. Cards never drag. A drag survives a repaint, and ends without jumping back on release, cancel, lost capture, leaving Map or hiding. A cancelled gesture never clears.
- **Touch.** The event's own `pointerType` decides. One finger pans from background or card; under 10 px (`MAP_TOUCH.slop`) it is a tap. The canvas captures a finger on a card only once it pans, so a tap keeps the card's own click. Two fingers pinch around their middle, up to 200% and not below 10% or an already lower zoom. A third finger is ignored. Lifting one finger never jumps or clears. A click after a pan or pinch is ignored; keyboard clicks never are. A long press opens no callout and clears nothing. The page scrolls normally outside the canvas.
- **Coarse pointer.** The host hint wins when it is `coarse` or `fine`; otherwise the media query decides, the same rule as the root `data-device-pointer` hook. It affects presentation only, never identity or permission. Map controls are then at least 44 × 44 px, except the strip's [lanes](document-history.md#replay), and the group select uses 16 px text.
- **Selection chain.** Every direct or indirect prerequisite and dependent keeps its colours and gets an accent border and accent arrows; the other cards recede. Which side a card is on is where it stands, and its accessible name says **Upstream** or **Downstream**. Outlines and focus rings grow as the map zooms out, so they stay visible.
- **Focus ownership.** Focus commands carry a generation. A stale one, or one for a frame whose document lacks focus, is dropped. Focus elsewhere or a window blur retires a pending handoff. A focus action ends with its turn, so a later poll never pulls focus back.
- **Native focus.** Where `Element.moveBefore` exists, a repaint keeps the focused card connected, so a refresh causes no blur and focus pair. The canonical List row has the same rule. Older engines use the logical fallback.

### Handoff with List

Opening Map uses the latest explicit task target from List once: it selects and frames the task, and focuses it only while the Map button still owns focus. Map → List reveals the selected task once in the same frame, or leaves focus on the List button when there is none. Moving focus, another reading or a failed list read retires a pending reveal. Nothing passes between frames.

## Toolbar, filters and help

- The toolbar has the view switch, the key and the tools in one row where there is room, never over the cards; otherwise the tools take a second row. Tools are zoom out, zoom in, Fit, Focus current work, Follow work and **Map help and filters**, each an icon with a name and a tooltip. Tab reaches them in page order, before the canvas. The view switch stays available above the message when no picture can be drawn. Zoom feedback is brief. Focus current work changes no selection, focus or filter; with nothing current it fits all and announces that.
- Unfinished uses the list's predicate. The group filter follows containment only, never prerequisites. An active filter marks the help trigger and shows one shown/total line with **Clear** outside it.
- Help holds the key reference, arrow meanings, filters and a touch line. It starts closed, fits without its own scrollbar from 320 px in all three languages, stays open over repaints of the same reading, and closes on Escape (focus returns to its trigger), outside activation or leaving Map.
- **Follow work** keeps a reported in-progress task in view, and stays with it until its report changes. Any other map action ends it: a pan, zoom, Fit, filter or selection, or leaving Map. Selection and focus stay with the reader.

![Map toolbar with Follow work enabled](../images/follow-reported-work.png)

## Selected-task details

`map-inspector` is not modal, never resizes a canvas with a strip under it and keeps its scroll for the same task. It follows the canvas in Tab order and can be scrolled with the keyboard. It has the mark and the whole title with **Open session** beside them, one line with the state, who and how long, the blocker's literal reason and next action, a proven running assignee with its latest tool call, and the direct relationships. For a task that needs the person, the button opens the chat that asked.

While such a task is in Needs you, the [answer box](needs-you.md#answering) stands beside the blocker's reason and next action, or under them in a narrow frame, and its button takes the place of the other one. Beside the timeline the details keep their 64% of the row. The box stays in view whatever the length of the request, which scrolls behind it. In a frame too low for the box and the canvas, choosing the card scrolls the page to the box. Details fade at their lower edge where the text goes on; a box below its request stands on that edge instead. In a map under 760 px these details have one height (29% of the frame, 190 to 380 px); what the strip does not have, the canvas lends, and the cards stay. There is none while the task's item is open in Needs you, which has the same box (the details keep their height), nor at [an earlier moment](#an-earlier-moment); the words are kept. If the task stops waiting while the box holds words that went nowhere, the box stays until the person selects something else. If the task itself leaves the plan, the map selects another card and a notice offers the words to copy. There are no explanatory sentences, relationship counts or empty sections.

![A selected task on the wide board in dark theme: under the map its details with state, prerequisites and dependents take most of the row, beside the smaller How it’s going strip (synthetic example)](../images/map-task-details.png)

- Every direct prerequisite and dependent is a chip with its mark, and a button. It clears only the filter hiding that task, selects it and focuses its card. Hidden tasks say so. The state in words is in the chip's accessible name and tooltip.
- A second mark, Ready, and a green border show a dependent that this task would unlock, and its name says **Ready after this**. It is guidance from recorded prerequisites, not permission to start.
- `Prerequisite information is incomplete.` shows when a pending task records a group or missing local ID. Missing or invalid blocker parts stay qualified.
- Ancestor groups' own prerequisites are listed as group metadata. Report authorship, assignment binding and links are in Advanced details.
- **Close task details**, Escape on the canvas and a background click clear the selection. Close returns focus to the card.

## Assigned sessions on the map

The map is stricter than the list. A name needs a verified delegation for the displayed revision that matches assignee and coordinator in the verified source, or the current host-backed assignment ([task assignments](tasks.md#verified-task-assignments)), which takes precedence. An unverified assignee, a link or a report author is never on a card. Missing proof shows no badge, never "unassigned".

- The [latest tool call](tasks.md#latest-tool-call) of the running assigned session is in the selected task's details only. A card has a fixed size, and one more line there would take the title's second line. Where the run records do not name the session, the line brings its **Assigned to …** words along.
- Assignment and activity never change status, readiness, counts, filters, geometry or Needs you.
- The small square on the badge (filled for active, outlined for waiting for input) needs a current picture and the bound child's loaded, consistently latest, verified run in this frame's own run visit. The details say the same in words. An ended run shows no square unless a resume was observed. It describes the session, not which task it works on. It never animates or moves the card, and its accessible name says "session activity only".
- A rail rooted in a contributing child shows nothing for a child outside its subtree, even if the board does.
- **Open session** also needs the source-bound host-session gate. It sends no message and changes no status.

## An earlier moment

A replay can show the plan as it was. `MapFrame.showMoment` gives each task the status it had then and changes the painted cards and arrows in place, without a paint, so it can run many times a second. The `moment` of a paint says the same.

- The arrangement, selection and zoom stay, and so does focus. The view stays too, except that a replay that plays by itself may [move it to a change](document-history.md#replay) (`MapFrame.camera`) and puts it back. Only marks, words, tints and arrows change. The region has `data-moment`.
- A task that was not in the plan yet is faint with a plain ring, and so are its arrows.
- **Ready** and **Waits for 2** appear only where the statuses and prerequisites of that moment prove them. The arrows are those of now, with the lines that [only that moment needs](#arrows). A task whose own prerequisites, or those of a group around it, were changed later has the plain mark of its status then, and the arrows into it are faint and no reason to leave out another. A prerequisite in another plan that was removed since leaves no trace in the reports, so it is not known here. **Needs you** needs the report's own proof ([replay](document-history.md#replay)). Session activity and unlock guidance describe now, so they are left out, and nothing loops. The arrow into work of that moment is one whole blue line.
- **Who** is the agent of the session the task was assigned to in that report, where the host lists that session below the plan's own. **How long** follows the rules of the present times ([tasks](tasks.md)), counted to that report: in progress without a break, or, once done, the whole attempt. A missing revision, or an attempt that began before the oldest report read, proves no time, and the state's word stands there.
- **While a replay plays** each change is marked once: a ring opens around the cards that changed or joined the plan (0.6 s), and a light runs along the arrows from a task that was finished to those it opens (0.7 s). Changes shown together are marked together. It is left out past 24 cards or arrows (`MAP_MOTION_LIMITS`). Reduced motion shows none of it. No card changes its place in the arrangement.
- A card's name then has the time shown and, as at now, **Upstream** or **Downstream**, and the region's name has the counts of that report and its time. The map announces no change by itself. The strip's **Next update** and **Back to now** [say once](document-history.md#replay) where they went, in the map's live region. `null` gives back the current picture exactly, with its permitted motion.

## Announcements

One polite `map-announcer` per map-capable frame lives outside the replaced root. A deliberate selection speaks once: through the card's name when focus moves, otherwise through the live region. Clearing, filters, Fit, zoom and a finished pinch announce once. Clearing an empty selection is silent. A repeated message is emptied and set again on the next frame, or a screen reader would skip it. Polls, motion, repaints, unchanged selections and other frames say nothing. A newer action, leaving, hiding or disposal retires a queued message.

## Accessibility and layout limits

- At 200% and 400% zoom the header, tools, inspector and list wrap without page-level horizontal scrolling. Only the canvas scrolls in two directions. No task or arrow is dropped at any width.
- Six tools share one row on 320–430 px phones; if six touch targets do not fit, a second row is used. The rail's view switch stacks when two touch targets cannot fit.
- Forced colours keep distinct shapes, a `Highlight` selection and chain with thicker borders, bars and dashes. The thicker border of a card takes its room from the padding, not from the text. Reduced motion stops the loops and the fades.
- Map styles are one `<style data-map-style>` in the document head, so repaints do not duplicate them.

![A plan of one chain on the phone: its four cards run down the middle of the map and are all in view](../images/phone-single-row-map.png)

## Child plans

When a coordinator links a separate plan to a task, List and Map show **Child plan** with the child's reported fraction on that task. The map adds no child cards or arrows. The board row and Work Status show **Child plans**: done and total over distinct, directly linked plans. The parent's own fraction, state and finish never roll up. For example, a parent can stay **In progress · 0/1** beside **Child plans: 2/3**. See the [contract](../contracts.md#child-plan-display-childplanprogress1).

**Needs you** on a child reflects a current, visible inbox request of that child. It creates no second request and does not raise the parent's badge or the inbox count. Hiding the request on this device also removes the label; a child with blocked work can then show **Blocked**. Unread children show **Progress unknown** or **Partial**, never zero. The existing refresh picks up child-only reports.

## Completion preview

In an active plan, **More → Preview completions** opens the preview in List. On Map, select an unfinished task and choose **Preview completion**. Assumed completions show which tasks **Would become ready**, which are **Already ready** and which are **Still waiting**. Dashed arrows mark assumed prerequisites and solid emphasised ones what still remains.

- The preview is read-only and changes nothing reported. A dependent that would become ready is not itself assumed complete.
- Map and List share the assumptions within one reading. A new revision or changed relations closes it.
- **Exit preview**, or Escape on the canvas, returns to the reported map in place.
- List shows its **Preview task completions** toggle only as the close control. Incomplete relation coverage makes the preview unavailable, and List says so.

![Read-only map preview with two assumed prerequisites and a newly ready task](../images/map-completion-preview.png)

![Completion preview with Code review and Migration test selected](../images/joint-completion-preview.png)

## Maps with supplied states

An OpenSpec change ([map](openspec.md#map-for-an-openspec-change)), a Beads epic ([map](beads.md#map)) and a [plan kept in files](project-plans.md#plans-kept-in-files) are drawn by `dependency-map-supplied.ts` on the same canvas, with the same toolbar, keys, gestures, help and live region. `dependency-map-supplied-frame.ts` lays them out and holds each one's pan, zoom and focus.

- The owner gives finished cards: state, words, accessible name and prerequisites. Nothing here works out or corrects a state. The controller's own task statuses only choose what the opening view frames.
- A card says its state once: the mark and one short line, such as **Waits for 2**. What it waits for, what it releases and where it belongs are in its accessible name and its details, so the cards stay low and the picture carries the map. A state with no short form is shortened by the card.
- A card may have `ticks`, the steps ticked inside it: a small square for each up to eight, then a short bar, with the count; beside the word of a state that needs attention only the count. It may have a `number`, its place in a file that has an order but no prerequisites. An order is never drawn as an arrow; such a plan is a numbered grid.
- A card may be `fresh`: settled since its owner's earlier reading ([plans kept in files](project-plans.md#done-since-the-last-reading)). It has a small filled dot over its top end corner, which changes no size and covers no word, and in forced colours is as dark as the text. The words of the dot are in its tooltip and in the card's name, and the key has a row for it only while such a card is on the map.
- The key beside the tools has the owner's words too (`keyWord`), each true of every card with that state. One mark can stand for two of them, such as **Written** and **Done**. A task of a plan file is **Not done** or **After another task** there, never not started, ready or blocked.
- **Opening.** Cards have the sizes of a plan's map. With a mouse the plan reads across unless downwards is much larger (30%). It opens whole from the same zoom as a plan's map, with compact cards from 75%, and gives up margin for that. When that is too small it opens on whole cards (`wholeCardsFrame`): the zoom between 85% and 100%, and the place, at which no card stands half across an edge, with the first card that can be worked on always whole. Fades at the edges are 10 px here.
- The owner may give its switch of views (`viewSwitch`). It stands in the toolbar, as on a plan's map, so the canvas has its line. Where no map can be drawn it stands above the reason (`withViews`).
- Selecting repaints nothing: the cards and arrows stay and change their emphasis at once, and only the row under the canvas is replaced. The head of the details has the card's own mark, with the part that is ticked.
- An owner may add its own arrow styles with a legend, cards marked as outside, rows for cards without an arrow, and details of the selected card. The plan's filters, follow control and assigned sessions do not exist here.
- An owner can open a card from outside the canvas (`open`, focus goes to the card) and close the details (`close`).
- With details the owner holds the selection, so another view of the same reading can share it. Adopting a selection made elsewhere never moves focus and says nothing.
- A graph that cannot be laid out returns nothing, and the owner says why.
