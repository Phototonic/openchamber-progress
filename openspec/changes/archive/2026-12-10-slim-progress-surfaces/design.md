# Design

## One change, several pull requests

The rail and board plan headers are painted by the same shell, and three requirements (reading order, the More menu, the state label) are changed by both rail and board items. A modified requirement is restated whole, so separate changes for rail and board would each carry a stale copy of the other's text. The work therefore lives in one change and lands as several pull requests with separate source files. Between those pull requests the development branch holds a mix of old and new placement; each pull request must leave every moved control reachable from at least one place, so no intermediate state loses an action.

## Shell, menus and overlays

Keep `ProgressShell` as the owner of the plan header on both surfaces and of the menus it mounts. The frame repaints its whole root on refresh and restores focus by the owning test ID and focusable index; menus already survive that because the shell owns and remounts them. New overlays follow the same rule: their open state lives in a frame-level owner keyed by the reading (account, source, session, plan), not in the painted nodes.

**Menu primitive.** Extend the existing surface menu rather than adding another. It needs: more than one drill-in list (Settings, and Language inside it) with a way back to the parent; a trailing value on a row (a count, or the checked state); and a caller-supplied identity so a third instance (the board's Plans menu) has its own trigger and popup test IDs. Existing row IDs (`more-sessions`, `more-finish-cancelled`, language rows) stay. Only one popup is open at a time across all instances.

**Rail More.** With a plan: Copy update and Handoff note (when summaries are available), Preview completions (when List offers it), Sessions with its count; then Hide quiet plans as a checked entry and Settings; then Finish as cancelled when eligible. Without a plan (no session, setup not done, loading, failed read, everything filtered) the menu keeps Hide quiet plans and Settings only. The quiet entry keeps the existing tooltip and accessible description, including the temporary-choice caveat on hosts without device storage. Setup and Troubleshooting opened from the rail return focus to More.

**Preview completions.** List no longer shows a preview opener. The More entry switches to List and opens the preview; while it is open, List shows its existing toggle as the control that closes it. The switch goes through `ProgressShell`, which keeps the view-change callback it was given in `switchView`, so neither surface's page code needs a new route; the board's switch behaves exactly as if the reader had chosen the List segment. With incomplete coverage the entry still opens List and the existing preview-unavailable note appears in place of the preview.

Settings on the rail is one level deeper than the former gear. Two things keep first-run setup short: the setup-not-done state gets a direct Set up action, and the recording-off line keeps its existing link to Setup.

**Board.** The Settings gear stays in the top bar and plan More holds plan actions only; Hide quiet plans lives in Filters. The language note shown when the host has no device storage stays as the one accessible explanation the localization requirement asks for; it does not appear on hosts that support the choice.

**Summary dialog.** Copy update and Handoff note open a painted, non-modal dialog labelled by its title (Progress update, Handoff note), reusing the existing summary controller and its loading, retry and summary-only states. Focus moves to the dialog heading on explicit open only. Close and an unhandled Escape return focus to More. The text area keeps an accessible name; Copy still copies exactly the displayed text. A repaint keeps the dialog, its scroll position and focus because the controller, not the node, holds the state.

**Sheets.** The rail footer's two sheets are painted, non-modal regions anchored above the bar, each controlled by its entry (`aria-expanded`, `aria-controls`). At most one is open. Opening is an explicit action; a repaint of the same reading keeps the open sheet, its scroll position, scope choice and focused control through stable test IDs. A change of reading closes it and retires any reply still in flight. Nothing about a sheet is stored.

## Header line and reading order

On the rail the chooser occupies the first line with More. The second line carries the state pill, the linked chips and the whole-plan count. The DOM order is label, count, chips; the count is placed at the end of the line visually. Assistive technology therefore still reads the label immediately followed by the count, as the state requirement asks. The pill is text on a quiet tinted background and reads without colour; in forced colours it is plain bordered text.

The chooser shows the title and keeps "plan N of M" in its accessible name and option list on the rail. With a single plan the same line shows the title as text, so the title has one home either way.

**Title heading.** The rail keeps its `plan-title` heading (focusable, tabindex -1) holding the plan's literal title. It remains the focus target after a recovered read and the fallback for the return summary. With a plan chooser it is visually hidden, because the chooser shows the title; with a single plan it is the visible title on the header line. On the narrow board the chooser carries the title in the same way and the header line keeps the pill, count and More. Long titles shorten with an ellipsis on one line; the full title is in the accessible name, the tooltip and the options.

**Metadata facts.** The rail's metadata line keeps the facts that qualify the reading: the quiet or stale "Updated …" age, a closed plan's reported span, "From another OpenCode setup" and "OpenCode install not connected", and the turn-observation note. They wrap as whole items or onto a line beneath, and the board's metadata line carries the same items beside its location and session link, so source and trust warnings never disappear for the sake of a single line.

The visible "Linked in OpenChamber" label goes. The chip group keeps it as its accessible name and each chip keeps its host-given kind in its name and tooltip, so the host attribution survives without a visible line.

The counts line under the bar is removed. The bar's accessible summary keeps all per-state counts; List group headings show them. Because nothing is filled in later, the header no longer changes height when task detail arrives.

Fit is checked by measurement at 390, 375 and 320 CSS pixels in all three languages with the longest state label, a long title and several chips: no overlap, an unbroken fraction, chips collapsing into their existing "more" control before anything else is clipped.

## Rail footer

The bar is the last element of the rail root, sticky to the bottom of the rail's scroll container, and it takes its own height in the flow. Content scrolls under it but nothing is permanently covered. The map's frame-height rule is kept, with one owner-approved exception: the owner chose to shrink the map so the bar never covers it. With a footer bar, the rail's map frame is further capped so that at scroll 0 it ends at or above the bar's top (the raised bar's top with the keyboard up), never below 96 CSS pixels. Without a bar, on the board, and wherever the frame already clears the bar, the earlier rule holds unchanged (`dependency-map-view-controls`, Opening view fits the plan only when readable). A rail unit shows the map frame before and after.

Presence rules are today's rules, moved:

- The Needs you entry follows the inbox's existing rail rule. It is absent only after a complete successful read with nothing in scope, nothing in other plans, nothing hidden, no stale or failed read and no device error. A zero that keeps the entry shows no number.
- The sub-agent entry is present whenever today's section would be: any activity, record or notice. Its text is the existing lead line made self-describing with the noun ("1 sub-agent running"), with plural forms per language and plus marks kept. When records remain but nothing is running, it says "Nothing running now", or "None seen running" when the running count could be low, never "0+".
- Failed and stale read lines with their retries, which must never be hidden or dismissible, render at the bar, above the entries, not inside a closed sheet.

The bar shows in all four plan views (Map, List, Document, History) and not on the surface panels (Setup, Troubleshooting, Sessions); it is mounted outside the plan views' early-return paths so no view skips it.

The bar is surface chrome, outside the plan's reading content. The incomplete-count indicator stays last in the reading content, directly above the bar, so the indicator requirement (last in its content) holds unchanged and the bar never sits between the content and its indicator.

The oldest known wait leaves the collapsed line. It stays at the top of the sheet and in the entry's accessible name.

The saved rail expansion is no longer read: a sheet that reopened over the task list on every load would be worse than the inline disclosure it replaces. The stored value is left as found; a write that shares its record preserves it. The board's saved expansion is unchanged.

On the board, sub-agents become one line under the plan that expands in place. It is an inline disclosure, not a sheet, and shows the same cards, group and notices as the rail's sheet.

## Sub-agent cards

The rail sheet and the board line list the same sub-agents as before, laid out so that one sub-agent is one visual unit and its state is the first thing read. The count line above the list and the footer entry are not changed.

**Why a card.** The earlier list separated sub-agents by a hairline and ran title, agent, state words and time together on one line, with everything except running rows inside one fold. A reader could not see where one sub-agent's facts ended and the next began. A border around each record is that separation, so this is the one place the change adds a card. The visual-hierarchy requirement names it as the single exception, and nothing else gains a border.

**Collapsed card.** A native `details`/`summary` with a decorative chevron on the left: the literal title in bold on at most two lines, one state chip, and one quiet line beneath. The chip is a mark shape plus a word; tint only reinforces it, and the marks are the count line's own shapes. The line beneath holds, in order, "from {parent}" for a nested run, the agent type and one relative time, and is omitted when it would be empty.

**Chips.** Every row maps to exactly one chip:

| Row | Chip |
|---|---|
| The host shows the child waiting on a question or permission | Waiting for you |
| Recorded or host-listed as running, including running again after a recorded end and retrying | Running |
| Recorded failed run | Failed |
| Recorded interrupted run | Interrupted |
| Recorded finished run | Finished |
| Open run the host saw go idle with no outcome; a host-listed child whose turn ended or failed | Idle |
| Launch requested, not confirmed by the host, or a launch request that failed before a run was confirmed | Not confirmed |
| Outcome unknown, session history without an outcome, state unknown, or current activity unavailable | Unknown |

The exact existing words ("Waiting for permission", "Running again now", "Turn failed", "Launch requested; not confirmed yet", an interruption reason, a safe error type) stay, unshortened, in the opened card's Run fact. The roster model cannot derive every chip from its present state kind, because a pending launch, a failed launch and an unknown outcome share one kind. It therefore gains one presentation field naming the chip. Counts, the featured set, the model's ordering and every recorded word are untouched.

**Order and the quiet group.** Cards are grouped by chip in the order waiting for you, failed, running, idle, interrupted; a host-listed child with an Unknown chip comes last. The count line keeps its own order (waiting, running, failed, interrupted). The list puts failed second because a failure wants the reader before a run that is proceeding. Within a state the existing order holds.

Recorded runs counted as finished or unknown go into one collapsed disclosure whose summary is those two counts with their marks and plus marks. Membership follows the count, not the chip: the group holds only rows its summary counts, so the summary never disagrees with what is inside. The one exception is a recorded run the host shows running or waiting again now: it is a card in that state's place, as today's roster keeps it out of the fold, and the count line keeps counting it as before. Three consequences are accepted:

- A finished run whose task is reported blocked stays in the group. The run finished; the blocked task is a Task fact and, where it is a decision or review wait, a Needs you item.
- A launch that is not confirmed, or a launch request that failed, is recorded with an unknown outcome and counted as unknown. It sits in the group with a "Not confirmed" chip and no coloured edge, and its Run fact keeps the exact launch words. A Failed chip is kept for runs the count line counts as failed, so a chip never disagrees with the count.
- A child the host lists without a run record is counted in no recorded part and is therefore always a card.

Inside the group, rows are cards without their own border, divided by hairlines inside one bordered container. The existing "Show N more" pager is the group's last control. The group exists whenever it has rows or a pager, so every record stays reachable; when it has no finished or unknown count to state, its summary uses the existing "Show more" wording. Finished and unknown counts return to the count line only when there is no group to hold them.

**Which rows are cards.** Exactly the rows the surface shows today: the service's featured rows and the earlier rows the pager has revealed so far. The service's featured set (running, waiting and task-linked children, bounded per surface) and its paging are not changed, and the interface makes no extra read to find failed or interrupted runs. A failed or interrupted run that is not among the shown rows is still counted on the count line; when the pager brings it in, it appears as a card in its state's place and focus stays on the pager. The count line can therefore name more failed runs than there are failed cards. That was chosen over a service change.

**Time.** One time per collapsed card: the same real host time as today, with a word that says what it is. "Started" marks a proven start, the existing request-sent wording a launch request whose start is not proven, the bare age a recorded end, and "updated" a last update when nothing better is known. A card for a host-listed child without a run record, and a card whose chip is the host's current word after a recorded end (running or waiting again), has no time, because no host time is known for that state. The qualifier for a running run absent from a complete host census follows the time. The opened card shows the clock time. As before, nothing expires and no receipt time is shown.

**Opened card.** Under a hairline, a facts list labelled Run, Says and Task, then one bordered Open button. Run keeps the run words, the clock time, any duration and the tooltip that names the fact's source. Says is the outcome word, the quoted handoff and its clock time. Task is the reported status and the task's title (the status alone when the task has no title), or the existing summary for several tasks. A no-link line, when shown, is a plain line after the facts list, not a fourth fact. A clamped title shows in full when its card is open. "Says" and "Task" replace "Sub-agent" and "Task state", and the values stop repeating their label. The agent type and the parent are on the collapsed card and are not repeated.

**Plan link.** "Requested during this plan" was true of nearly every row and was printed on each. It becomes one sentence in the section's ⓘ: unless marked otherwise, each sub-agent here was requested during this plan or reports a task of it. The exceptions are marked where they occur: a session-history row says so in its Run fact, and any other row with no recorded association to the plan says "No link to this plan recorded" in its details. A row that holds reported tasks of the plan shows its Task fact and not that line: the task is a recorded link, and the two together would contradict each other.

**Lineage.** A nested run shows "from {parent}" as visible text and is not indented. With cards ordered by state, a child is often not under its parent, so indentation would point at the wrong card. The nesting level stays exposed to assistive technology, and the visible text replaces the screen-reader-only "started by" note.

**Accessible name.** The summary contains hidden comma separators so that it reads as the title, the chip word and then the line beneath. Marks and the chevron are hidden from assistive technology.

**Narrow and forced colours.** The chip sits beside the title and drops under it only when the card is too narrow for both. Items on the line beneath wrap whole, and a separator never starts a line. The rail uses tighter card padding than the board so an open sheet shows more than a few cards. Waiting and failed cards have a 3 CSS pixel edge in the state colour, drawn as a 4 CSS pixel border in forced colours, where cards, chips and marks keep system-colour borders.

## Activity inside History

Activity stays its own bounded, paged, on-demand reading with its existing read contract. It is mounted collapsed under Revisions on both surfaces. It is not merged into the revision rows: the two reads have different bounds and failure states, and merging would make one read's gap look like the other's. A closed section makes no request, opening History makes none, and opening Activity never saves a review point or reads a digest.

Task IDs leave the default row. They cannot move to the support summary, which by contract carries no identifiers, so one control inside the open section shows them for the rows on the page. The reporter, direct or relay wording, the missing-details qualification and "Cancelled by user" stay on the default row; the reporter is worded as described under Reporter phrases.

## Board library

**Plans menu.** One menu in the list header holds Select plans, the Tidy entry and Insights. Select plans and Insights keep their existing eligibility; the Tidy entry is gated on the cleanup capability only and is never hidden for lack of eligible plans, so its panel can state the qualified nothing-to-tidy result. The menu is absent when it would be empty. While the reader is selecting, the selection bar's Done control stays visible and leaves Select mode. Below 820 CSS pixels it shares the header row with the plan chooser.

**Tidy entry name.** In the Current view the entry reads "Archive closed plans…", because Tidy acts on finished, cancelled and failed plans. In the Archived view the panel offers only permanent deletion, so the entry says that instead; a label promising an archive there would mislead. The panel, its exact counts and its confirmation are unchanged.

**Tidy focus.** Cleanup requirements name "the Tidy button" as a focus target in several deferral scenarios. Rather than restate each, the Tidy requirement now defines that target as the Plans menu trigger with the menu closed, and "absent" and "reappears" as the entry's availability. The deferral and drop logic is unchanged.

**Chooser total.** The narrow board's chooser showed a position among all visible plans while the list header counted active plans. With the title in the chooser the position is no longer visible; if a count is shown beside it, it is the list header's own active count from the same function, and the board chooser's accessible name states the title and that count with no position (the chooser also lists closed plans, so a position could exceed the active count), so screen-reader and sighted readers get the same total.

**Search.** A result shows the identifier only when the query matched the identifier and not the title, using the shared matcher that already decides both. The plan count in a result is the whole-plan done/total in the same form as a browse row, which makes a separate whole-plan qualifier unnecessary. The three idle help paragraphs in Filters go; the matching rule stays as the field's accessible description, and a submitted search keeps its one scope line because that line qualifies the results.

## Text that is cut and what stays

A sentence is removed only when it restates the control it sits beside. A sentence that qualifies what the reader sees is kept, shortened or moved onto the control as tooltip plus accessible description.

- **Opened task.** A direct report reads "Reported by X". A relay keeps reporter and credited session. An unknown report mode keeps a short qualifier so it cannot be read as direct. When blocker details record their own reporter, the Details and Task lines use the short phrases described under Reporter phrases. The assignee line is omitted only when there is neither a recorded assignee nor a linked session; every other field keeps its wording, in particular Needs first keeps "No prerequisites recorded" and its explanatory ⓘ for every task, as the recorded-information rule requires, and unknown values on blocked or waiting tasks keep theirs.
- **History rows.** A row shows counts in full when it is the oldest shown or follows a missing revision, otherwise only the change. The chart is hidden from assistive technology and the rows are its text equivalent, so every row keeps both totals as accessible text.
- **Captured document.** "Not rechecked" stays visible beside the saved age; the full statement is its accessible text. Failed-check and earlier-capture warnings are unchanged.
- **Mark reviewed.** The scope statement becomes the control's tooltip and accessible description. The warning about earlier changes that cannot be recovered and the reviewed-through line stay visible. Tooltips do not open on touch, which is why a warning never moves into one.
- **Insights.** Both lines go: the one explaining how overlapping waits are counted and the one listing figures that do not exist. The coverage column and the figures themselves stay.
- **Troubleshooting.** One sentence: the summary contains no plan text or file paths. The summary itself and Advanced details are unchanged.
- **Compare versions.** One control. The opened comparison keeps its qualifications, including that the live file is not read.

## Reporter phrases

Two places spend most of a line on the words for who reported: the blocker-detail lines under Reported in an opened task, and each Activity row. Both use one short phrase instead: "from {reporter}" for a direct report and "via {reporter} for {credited session}" for a relay, with matching phrases in Russian and Simplified Chinese. Session labels follow the existing label rule.

- **Blocker details.** The Details, Task and joined "Details and task" prefixes stay, because they say which report each line names; only the phrase after them is shorter. The English prefix takes no colon ("Details via …", "Task from …"); Russian and Chinese keep theirs. The join rule is unchanged: one line only when mode, reporter and credited session are all the same. The unknown-mode line keeps its qualifier.
- **Activity.** A row reads the reporter's role, then the phrase ("Sub-agent · via … for …", "Coordinator · from …"). The "Reported by:" label goes, because the role and the phrase already say it.
- **Left alone.** The opened task's plain "Reported by" line was shortened earlier in this change and stays as it is. The task-report history keeps its longer wording, which the UI guide records as deliberate. The short phrases therefore get their own strings; the shared history phrase is not edited.
- **Map.** The map's attribution copy holds the same two sentences for report lines. They are aligned with the short phrases so the wording does not drift, although no surface renders them today.

## Setup status details

Only the configured status details change. The review and confirmation steps keep their consent line and reviewed facts. The four long paragraphs become: the store status line, the observation line, the full-access sentence, a restart line only in fallback or unknown delivery mode, a reload caveat only without a matching observation, and one link to the setup guide. The guide already carries the lifecycle table, coverage limits and the observation caveats; the unit that makes this cut checks each removed sentence against it and adds whatever is missing. The link is the fixed address https://github.com/Phototonic/openchamber-progress/blob/main/docs/setup.md, opened through the host's supported opener on explicit activation, the same path linked chips use. It is the interface's first fixed outbound address, so its pull request gets a security review. Nothing is requested before activation.

## Dependency map

**Scope.** Card size, card content and wording and the toolbar row are not changed, and the opening zoom rules stay as they are. Help keeps its controls and everything it explains; only its wording gets shorter.

**Opening frame.** When the current-work group does not fit, the current code centres the first current card on both axes. A first-row card is then centred vertically in a frame that could have shown every row, leaving empty grid above the plan. On a coarse pointer a further step moves the view toward the nearest prerequisite and holds the card against the opposite side. That reading of the cause comes from measurements of the built guests and must be confirmed in code before it is changed.

The new rule is one clamp applied to any current-work frame: on an axis where content at the opening zoom is larger than the frame, the view stays within the content's bounds plus the framing margin; where content fits, it is all shown. Within that, the card or group is centred horizontally, and when rows do not all fit its first row starts at the top. Content smaller than the frame keeps today's behaviour, so the reserved pan room around a single touch row is untouched. Opening and Focus current work share one code path and must keep producing the same frame.

Centring on a phone replaces the earlier framing that left room on the incoming side for the nearest prerequisite; the owner chose centring over that offset. The card's own line naming its prerequisite stays, and the prerequisite also remains identifiable by the arrow leaving the edge and by the card's details. The rendered check that required part of the prerequisite card to be visible is replaced by the centring check, and the UI guide's description of the old framing and its illustrations are replaced in the same pull request.

**Fit name.** The caption under the map is removed with its test ID and strings. The Fit control's accessible name and tooltip state the number of tasks Fit shows, which is the visible count under the current filters, with correct plural forms in three languages. Its announcement is unchanged.

**Help wording.** The key hints and the arrow legend are shortened in three languages inside the limits the map requirements already set: keys on one line, arrow meanings on at most two, one touch line on a coarse pointer, and no internal scrollbar at 390 CSS pixels. The legend still says that beads mean work in progress as reported, not progress made, and still explains the blocked bar, the skipped dash and the quiet done arrow. Show all / Unfinished, the group filter and the shown-task count stay where they are. No requirement text changes for this; the completion preview's own help lines are not part of the cut.

**Edge fade.** The fade is a mask on the content layer inside the viewport, never on the viewport element, so the frame's border and corner radius stay crisp. It is applied per side, only while content extends beyond that side; a whole-plan view therefore shows no fade and gives no false "more this way" cue. A focused or selected card in the fading strip must show its ring and outline at full strength; the implementer may drop the fade on that side while such a card is in the strip or keep focus targets clear of it. Forced colours disable the fade. On the board the selection panel is never faded, and an edge the panel covers does not fade; only an edge where content continues and that stays visible does.

The fade is specified as a requirement, not left as a visual note in the guide, because it carries three accessibility guarantees (no fade in forced colours, undimmed focus and selection, crisp frame) that a rendered check has to keep true.

## Test hooks and documents

Stable test IDs stay where the control survives (`plan-selector`, `more-trigger`, `more-sessions`, `more-finish-cancelled`, `quiet-plan-filter`, `needs-you-toggle`, `selection-mode`, `tidy-open`, `board-insights`, `summary-copy`, `summary-close`, `setup-details`, `advanced-details`, `activity-toggle`). IDs for removed controls are deleted from the guide's test-hook contract in the same pull request that removes them (`settings-trigger` on the rail only, `summary-open-progress`, `summary-open-handoff`, `progress-legend`, `list-help-filters`, `map-opening-hint`). New hooks are documented with their owner.

The sub-agent list keeps its hooks through the move to cards: `subagent-activity`, `subagent-count`, `subagent-row-<key>` with its data attributes, `subagent-toggle-<key>`, the `data-fact` values, `open-observed-<session>`, `subagent-not-seen`, `subagent-more` and `subagent-records`. `observed-more` now names the finished and unknown group and `subagent-count-more` its summary counts. The chip and the no-link line get new hooks.

The UI guide remains the contract of record and is edited by each pull request for the behaviour it changes. README and setup-guide navigation text that names the Settings gear, the header buttons, Hide quiet beside search, Tidy or List Activity is corrected with the unit that moves the control. Guide and README illustrations are regenerated from synthetic fixtures once the last unit lands.

## Compatibility and rollback

Presentation only. Services of any supported version keep their capability gates and unavailable states; no request, route, payload or stored record changes. Device storage keeps every existing key and value: the rail expansion value is ignored, not migrated, so an older guest and a rollback both find it as they left it. Guests on different versions can be open together without coordination. Reverting any pull request restores its previous presentation with no data step.

The sub-agent cards read the same run read and host census as the list they replace. With a service that provides no run records they show only what the host lists, as before. The roster's chip field is derived in the guest and is neither stored nor sent.
