## MODIFIED Requirements

### Requirement: Map-first plan reading order

The rail and board SHALL show one selected-plan header, with state and whole-plan count together for non-archived plans, a bar with an accessible count summary, no counts line, then one segmented control (Map, List, Document, History) and its selected view. The rail SHALL keep session-scoped Needs you and sub-agents in one footer bar below the view; the board SHALL use its library-level inbox and one expandable sub-agent line under the plan. Incomplete-count indicators SHALL remain available.

#### Scenario: Plan with prerequisites
- **WHEN** complete supported detail includes a task-to-task prerequisite in a new reading at least 320 CSS pixels wide
- **THEN** Map opens under progress without an extra action

#### Scenario: Plan without prerequisites
- **WHEN** complete detail has no task-to-task prerequisite or the graph is unsupported
- **THEN** List opens and the view controls remain available

#### Scenario: Very narrow frame
- **WHEN** a new reading opens below 320 CSS pixels
- **THEN** it starts on List; all four views remain reachable without whole-page horizontal scrolling

#### Scenario: Wide board
- **WHEN** a plan is selected
- **THEN** the header shows its title, the state label, the whole-plan count and plan More on one line, with one compact metadata line beneath for location, session link, linked chips and the plan's source, age and span facts, which wrap as whole items
- **AND** when summaries are available, Copy update and Handoff note are entries of plan More; each opens its preview and only explicit Copy copies the displayed text
- **AND** at 820 CSS pixels or wider the board's list is a left column with per-plan attention counts and this header belongs to the detail column

#### Scenario: Plan actions on the rail
- **WHEN** the rail shows a selectable plan
- **THEN** its first line holds the plan chooser, which shows the selected plan's title, and one More trigger; no Settings gear, quiet switch or labelled summary button shares the header. The next line holds the state label, linked chips when present and the whole-plan count. The four view segments form one full-width group.
- **AND** the metadata facts a plan carries stay visible on the rail beside or beneath that line, wrapping as whole items: the quiet or stale update age, a closed plan's reported span, "From another OpenCode setup", "OpenCode install not connected" and the turn-observation note
- **AND** the plan's literal title stays the surface's title heading and the focus target for a recovered read and the return-summary fallback; it is visually hidden when a chooser shows the title and is the visible title when there is a single plan
- **AND** with a single plan the same line shows its title as text without a chooser; a long title shortens visibly while its full text stays in the accessible name, tooltip and options, and More provides at least a 44 × 44 CSS px touch target on coarse pointers
- **AND** the quiet-plan choice is a checked entry of More, reachable with any number of plans and without a plan

#### Scenario: Counts without a counts line
- **WHEN** task detail is loaded for the selected plan
- **THEN** no counts line follows the bar; List group headings carry the per-state counts and the bar's accessible summary states all of them
- **AND** on a non-archived plan the state label and the whole-plan count share one header line

#### Scenario: Board sub-agent line
- **WHEN** the board's selected plan has sub-agent activity, records or notices
- **THEN** one line under the plan summarizes them and expands in place to the sub-agent cards, the finished and unknown group and the same notices as before, with failed-read lines and retries visible without expanding

#### Scenario: Explicit choice
- **WHEN** the reader explicitly selects a view while task detail is loading
- **THEN** the choice holds for the reading and is not persisted; completion does not switch back to the default or turn failure into empty success

#### Scenario: Open and close the document
- **WHEN** the reader selects Document
- **THEN** Document is the selected segment, the reader can choose another segment directly, and the document header receives focus on explicit entry
- **AND** Back or an unhandled Escape returns to the preceding plan view and restores focus to Document; a background repaint does not repeat the focus move

#### Scenario: Selected-plan History
- **WHEN** the reader selects History on either surface
- **THEN** History shows the bounded revisions of that selected source-qualified plan, newest first with existing truncation and failure qualifications, not events from all plans
- **AND** on the board its eligible pinned digest stays above Revisions, with explicit Refresh, Mark reviewed and View current task; opening History alone never acknowledges review
- **AND** on the rail History shows recorded revisions without reading a digest or review point or offering review actions
- **AND** on both surfaces the collapsed Activity section follows Revisions and stays a separate on-demand reading

### Requirement: One More menu for secondary content

Plan More SHALL be the one menu for a plan's secondary actions: Copy update, Handoff note, Preview completions, Sessions and Finish as cancelled, each only when available. On the rail More SHALL also hold Hide quiet plans and Settings (Language, Setup, Troubleshooting) and remain present without a plan. On the board a Settings gear in the top bar SHALL offer those three entries. Single-plan cleanup SHALL stay in its contextual controls, and hidden items SHALL stay reachable in Needs you.

#### Scenario: Entries by surface
- **WHEN** the reader opens More for a selected plan on the rail and on the board
- **THEN** both list Copy update and Handoff note when summaries are available, Preview completions when List offers the completion preview, Sessions and, when eligible, Finish as cancelled
- **AND** the rail's More also lists Hide quiet plans and Settings and the rail has no separate Settings gear, while the board's More holds plan actions only and its Settings gear offers only Language, Setup and Troubleshooting, independently of plan availability

#### Scenario: Panels replace the view
- **WHEN** the reader opens Sessions, Setup or Troubleshooting
- **THEN** Back or an unhandled Escape returns to the preceding view and its actual opener: More for Sessions on both surfaces; for Setup or Troubleshooting, More on the rail and Settings on the board
- **AND** opening Setup reads status only and leaving it retires its presentation without authorizing another step

#### Scenario: Menu keyboard use
- **WHEN** the reader uses a menu, including its nested Settings or Language list
- **THEN** only one popup is open; arrow keys and type-ahead work, a nested list offers a way back to its parent, Escape closes the menu and returns focus to its trigger, checked entries expose their state, and rows have at least 44 CSS pixels of height on coarse pointers

#### Scenario: New history
- **WHEN** a saved board review point for this plan is older than the listed revision
- **THEN** the accessible new-history indicator appears on History, not More, without a new history read
- **AND** no indicator appears without a saved point or supported device storage

#### Scenario: Before setup or after a failed read
- **WHEN** setup is incomplete, the session or plan is absent, or the progress read is loading or has failed
- **THEN** Language, Setup and Troubleshooting remain reachable, through More on the rail and Settings on the board, and the surface directs the person to the existing recovery actions; without a plan there are no plan actions or view segments
- **AND** the rail's quiet choice remains reversible without a selected plan

#### Scenario: Setup not done
- **WHEN** the service reports that setup is not done
- **THEN** the rail and the board each say so and offer one Set up action that opens Setup, as Work Status does, with no unrelated help text in its place
- **AND** activating it reads status only and authorizes no setup step

#### Scenario: Explicit cancellation confirmation
- **WHEN** Finish as cancelled is chosen for an eligible plan
- **THEN** the existing inline confirmation identifies the plan, explains retained history and unfinished tasks, intentional reopening and that running agents are not stopped
- **AND** keeping it active or pressing Escape performs no write and returns focus to More

#### Scenario: Summary previews
- **WHEN** the reader chooses Copy update or Handoff note
- **THEN** the preview opens as a labelled dialog titled Progress update or Handoff note, holding the text, Copy and Close; its existing loading, retry and summary-only states remain and nothing is copied on opening
- **AND** Close or an unhandled Escape returns focus to More, and a background repaint keeps the dialog, its scroll position and its focused control

#### Scenario: Preview completions from More
- **WHEN** the reader chooses Preview completions
- **THEN** List is shown, on the board through the same view change as choosing its segment, and its existing completion preview opens with its existing meaning; List shows its existing preview toggle only while the preview is open, as the control that closes it, and shows no preview opener of its own
- **AND** with incomplete coverage the entry still shows List, with the existing preview-unavailable note in place of the preview; the map's own preview action is unchanged

### Requirement: Advanced controls leave the default UI without losing facts

The default UI MUST NOT show the Details disclosure, the reporting-health panel, diagnostic footer disclosures, task view options, the participant filter, the order toggle, expand/collapse all, per-task copy, the map's own heading and count line, or scope and coverage sentences. Every diagnostic fact they showed SHALL remain reachable under Troubleshooting → Advanced details. No service data or route SHALL be removed.

#### Scenario: Advanced details
- **WHEN** the user opens Troubleshooting and expands Advanced details
- **THEN** the plan and store identifiers, recording state, document state, live-session count, report authorship and health observations that Details and Reporting health showed are present

#### Scenario: Support summary
- **WHEN** the user copies the support summary
- **THEN** every line it contained before this change is present with the same text, order and values
- **AND** appended lines state the active incomplete-count reasons and this build's limits using fixed vocabulary, with no plan text, identifiers or paths

#### Scenario: Troubleshooting panel
- **WHEN** Troubleshooting opens
- **THEN** it shows one sentence stating that the summary contains no plan text or file paths, Copy support summary, Check again and collapsed Advanced details

#### Scenario: Unfinished filter
- **WHEN** the user wants only unfinished tasks
- **THEN** List offers one filter toggle at the end of the view row, named for showing unfinished tasks only and exposing its pressed state, and Map keeps Show all / Unfinished in its help-and-filters control

### Requirement: Compact Work Status

Work Status SHALL lead with the featured plan's state and count, bar and accessible summary. Keep title/picker, optional activity, qualification and Open progress within five normal rows; only a return summary may add one line. The card SHALL fit the host height cap and retain read-error recovery. Do not add a state-word row, chips, focus/current-task lines, sub-agent rows or a more-plans line.

#### Scenario: Active plan
- **WHEN** the featured plan is active with two running sub-agents and one Needs you item in the selected session's plans
- **THEN** the activity line states two running and one needing the user, each part only when nonzero

#### Scenario: Sub-agent waiting for the user
- **WHEN** the host shows a sub-agent session waiting on a question or permission
- **THEN** the activity line states it as a sub-agent waiting for the user, apart from the Needs you count

#### Scenario: Stale only when stale
- **WHEN** an active plan's last report is more than one hour old
- **THEN** the qualification line states the age of the last update
- **AND** a fresher plan shows no time, and a failed read shows its own undismissable line with a retry

#### Scenario: Recording off or plan closed
- **WHEN** recording is off, or the featured plan is finished, cancelled or failed
- **THEN** the recording-off qualification remains when applicable; the closed plan’s outcome is the leading word, not repeated on the activity line

#### Scenario: Possibly incomplete counts
- **WHEN** a sub-agent or Needs you count may be low
- **THEN** a positive number carries a plus mark and no indicator line is added; an incomplete zero shows no number

#### Scenario: Narrow and translated
- **WHEN** the card is 190 CSS pixels wide in English, Russian or Simplified Chinese
- **THEN** the state, optional summary and count remain readable without horizontal overflow, numeric fractions stay unbroken, zero-total prose can wrap and content height does not exceed the host's 480 pixel section maximum

#### Scenario: Open from the count
- **WHEN** the user selects the Needs you count or Open progress
- **THEN** the rail opens with no task payload and no host-session change, and the rail's footer shows its Needs you entry with its list closed until the reader opens it

### Requirement: Read the selected plan's activity inside History

The rail and board SHALL offer a collapsed, keyboard-operable Activity section inside the selected plan's History, below Revisions. On demand it SHALL show one row per recorded revision with its number, time and reporter; one control SHALL show each row's task IDs. All interface text SHALL be available in English, Russian and Simplified Chinese. The section MUST NOT change progress, read transcripts or document content, change the plan-view switch, or read or mark a History review.

#### Scenario: Two sub-agents and a coordinator
- **WHEN** a coordinator reports directly, one assigned child reports its own tasks, and the coordinator relays an update attributed to a second child
- **THEN** each row matches that revision's stored time and distinguishes the coordinator from the reporting sub-agent; with task IDs shown, each row lists that revision's item IDs, including multiple IDs in one report
- **AND** direct and relay rows use the same session labels as the task rail, with both reporter and credited child on the relay
- **AND** later reports for the same tasks neither merge earlier rows nor change task counts

#### Scenario: Short reporter phrase
- **WHEN** Activity lists a report the coordinator made directly and a report the coordinator relayed for a child
- **THEN** each row states the reporter's role and then one short phrase, with no separate "Reported by" label: "Coordinator · from Release coordinator" for the direct report and "Coordinator · via Release coordinator for Check edge cases" for the relay, with the same meaning in Russian and Simplified Chinese
- **AND** the opened task's own "Reported by" line and the task-report history keep their existing wording

#### Scenario: Reports without item details
- **WHEN** a report names no task IDs, names an ID since removed, or a revision has no available report details
- **THEN** with task IDs shown, the first row indicates that no task IDs were reported and the second retains its recorded ID
- **AND** with or without task IDs shown, the last row qualifies the missing information without inventing a reporter or changes

#### Scenario: A user cancellation followed by reopening
- **WHEN** the user cancels a plan and the coordinator later reopens it
- **THEN** the cancellation revision remains in place with its stored time and History's localized “Cancelled by user”, with no named human, coordinator contribution or changed tasks
- **AND** an agent-reported cancelled outcome is not labelled as a user cancellation

#### Scenario: Task IDs on request
- **WHEN** the reader opens Activity and has not asked for task IDs
- **THEN** no row shows task identifiers; activating the section's one task-ID control shows them for every row on the page, and the choice is not stored

#### Scenario: Opening Activity is not a review
- **WHEN** the reader opens Activity in board History while its digest is unreviewed
- **THEN** no review point is saved, the new-history indicator is unchanged and no digest read is started by the section

### Requirement: Page activity without loading the history first

Activity SHALL read and render only a bounded page at a time, starting with the newest revisions through the selected reading. It SHALL permit navigation back to the first revision, keep History's Revisions usable during a read, and never require complete task detail or the Revisions read. Routine refreshes, opening History and other surfaces MUST NOT fetch activity pages.

#### Scenario: Large retained history
- **WHEN** a plan has more than 250 revisions
- **THEN** the closed section makes no activity request, also while History is open; opening it reads one page, and each requested older page replaces the visible page without scanning the full history
- **AND** the reader can return to a newer page or reach revision one without gaps, duplicates, or pulling in a report appended during the visit

#### Scenario: A reply arrives after leaving a plan
- **WHEN** a page read is pending and the user closes the section, leaves History or switches readings, including to a same-ID plan from another source
- **THEN** the controls outside the section still work and the late reply cannot populate or reopen the retired section

#### Scenario: Read unavailable
- **WHEN** a page is unsupported, unreadable or inconsistent with its requested window
- **THEN** the section reports unavailability rather than empty or complete history, with no inferred report or fallback content access
- **AND** the task list, History's Revisions and the board digest remain independently usable

### Requirement: Preview preserves captured-version semantics

Both previews SHALL consume only the saved text returned by the existing on-demand document read. They MUST NOT read the live file, initiate capture, or change the API, storage, permissions, or capture lifecycle. Existing loading, retry, no-text, capture warnings, and synchronization qualifications SHALL remain visible when applicable. The board's comparison of recorded captures SHALL remain literal and separate from the preview.

#### Scenario: Source file differs from the recorded copy

- **WHEN** the bound file changes after capture without a new report and the user opens Plan document in each surface
- **THEN** the views show only the recorded copy and retain the visible qualification that the current file has not been rechecked; beside the saved age it MAY read “not rechecked”, with the full statement as its accessible text

#### Scenario: No ready capture text

- **WHEN** the capture read is still loading, fails, or has no available body
- **THEN** each surface shows its existing applicable loading, error/retry, or unavailable message instead of fabricating a preview

#### Scenario: Earlier text remains readable

- **WHEN** the latest file check fails with a last good capture retained, or a newer capture is recorded while the earlier one is loading
- **THEN** each surface shows the available saved text, with the existing applicable last-good or earlier-capture warning, not as the live file

#### Scenario: Compare two Markdown captures

- **WHEN** the user activates the board's single Compare versions control and selects two versions containing Markdown
- **THEN** the diff still shows literal markup and existing comparison qualifications, including that the live file is not read

### Requirement: Library controls belong to the board

The board SHALL put the title, a wide plan/task search field when supported and a compact Filters trigger in its top bar, with the all-plans Needs you entry and Settings at the right on a wide screen. Filters SHALL hold the Hide quiet plans switch. Below the bar, the browse list SHALL be plain rows grouped by project, with progress bars, a scoped active count and one Plans menu holding Select plans, the Tidy entry and Insights. No second search or bank of controls SHALL appear above the rows.

#### Scenario: Browse and narrow a multi-project library
- **WHEN** the reader opens Filters and changes Hide quiet plans, or expands a project's Finished group
- **THEN** quiet filtering retains its seven-day meaning; Current/Archived, locations and applicable search criteria remain reachable; each scoped plan row retains its lifecycle, accessible name, qualified attention and progress
- **AND** the active count excludes failed and other closed plans and identifies limited coverage rather than claiming a full library total

#### Scenario: Narrow or searching
- **WHEN** the board uses the narrow picker or displays search results
- **THEN** the top controls reflow without obscuring input, scope, results or Settings; the Plans menu stays reachable with Select plans under its existing eligibility and the Tidy entry under the cleanup capability
- **AND** Enter submits search but committing text with an input method does not; changing Hide quiet plans does not run a new search for the user

#### Scenario: Plans menu
- **WHEN** the reader opens the Plans menu
- **THEN** Select plans enters the existing Select mode, the Tidy entry opens the existing Tidy panel and Insights opens the existing closed-plan Insights page, each with the scope and effect its former button had
- **AND** Select plans and Insights are listed under their existing eligibility, the Tidy entry is gated on the cleanup capability only and is never hidden for lack of eligible plans, the menu is absent when it would be empty, and Escape returns focus to its trigger
- **AND** while the reader is selecting, the selection bar's Done control stays visible and leaves Select mode

#### Scenario: Narrow board header
- **WHEN** the board is below the 820 CSS pixel browse breakpoint
- **THEN** the plan chooser, showing the selected plan's title, and the Plans menu share one header row
- **AND** any count stated beside the chooser is the browse list's scoped active count with the same plus mark, and the chooser's accessible name states the plan's title and that same count with no position, so every reader gets the same total and a closed plan never reads as a position beyond it

#### Scenario: Search results read like browse rows
- **WHEN** a submitted search lists plans and tasks
- **THEN** each result names its plan or task by title with the whole-plan done/total in the same form as a browse row, without a separate whole-plan qualifier
- **AND** a raw plan or task identifier is shown only for a result that matched on its identifier and not on its title
- **AND** the idle Filters panel carries no explanatory paragraphs; the search field is named for searching plans and tasks and keeps the matching rule as its accessible description, and a submitted search keeps its one scope line

### Requirement: Quiet and stable visual hierarchy

The rail and board SHALL share a type scale, header pattern, spacing and control heights. Use host colour tokens and preserve system forced colours. Except in the sub-agent list, sections SHALL be distinguished by spacing, not new cards, banners or group borders. Notices SHALL be one short line of copy, not stacked explanations; allow accessible reflow. The plan header SHALL keep its height while task detail loads. A sentence that only restates its control SHALL NOT take a line of its own.

#### Scenario: Sub-agent cards are the one exception
- **WHEN** the rail's sub-agent sheet or the board's sub-agent line lists sub-agents
- **THEN** each record is its own bordered card and the finished and unknown records share one bordered container
- **AND** no other section, group or list on the rail or board gains a card, banner or border around a group

#### Scenario: Refresh does not move under the pointer
- **WHEN** board History is open and task detail resolves
- **THEN** the Refresh control stays in place and remains operable at the same pointer position; the header shows only known facts and announces no placeholder counts

#### Scenario: Accessible hierarchy
- **WHEN** using keyboard, assistive technology, forced colours, 200% or 400% reflow, or English, Russian or Simplified Chinese
- **THEN** visual and focus order agree, controls have meaningful names and selected/expanded states, and actions and essential text remain reachable without clipping or whole-page sideways scrolling

#### Scenario: Text fits its control
- **WHEN** the rail is 390, 375 or 320 CSS pixels wide, or the board is at phone width, in English, Russian or Simplified Chinese with the longest state label, a long plan title and several linked chips
- **THEN** no text overlaps a neighbouring control, the done/total fraction is never shortened or broken across lines, and any text shortened to fit keeps its full wording in the control's accessible name

#### Scenario: Mark reviewed states its scope
- **WHEN** the board digest offers Mark reviewed
- **THEN** the statement that the mark applies to this browser profile and account only and changes nothing in the plan is the control's tooltip and accessible description rather than a separate line
- **AND** the warning that earlier changes which could not be compared will not be recovered, and the reviewed-through revision, remain visible text

### Requirement: One reported state for the displayed plan

Work Status, the rail and the board’s current-plan detail header SHALL show the displayed plan’s one short state label and its whole-plan count together on one line, the label first and the count immediately after it in accessible reading order. On the rail and board the label SHALL be a text pill that reads without colour, and the count MAY sit at the end of that line after linked chips. The word SHALL describe the recorded plan, not live activity, approval or independently verified completion.

#### Scenario: Choose the first supported state
- **WHEN** a reader views a reported plan in English, Russian or Simplified Chinese
- **THEN** the first applicable rule supplies the label in the reader’s language:

| Reported fact for this plan | Label |
| --- | --- |
| Lifecycle is `finished`, `failed` or `cancelled` | **Done**, **Failed** or **Cancelled**, respectively |
| Active; at least one open Needs you item for this plan is visible on this device and eligible to count | **Waiting for you** |
| Active; complete matching detail shows at least one remaining actionable task and every remaining actionable task is explicitly blocked | **Blocked** |
| Active; the existing quiet rule finds at least seven whole elapsed 24-hour days since its valid stored report time, by the viewer clock | **Idle** |
| Otherwise the recorded lifecycle is active | **In progress** |

#### Scenario: Requests take precedence and stay with their plan
- **WHEN** an active quiet plan in the verified source has one countable decision or review request from its top-level main session that is still open at the displayed revision, even if that is its only remaining task or the inbox traversal is incomplete
- **THEN** its word is Waiting for you; no exact inbox total is needed
- **AND** selecting a different, recently reported active plan with only pending tasks shows In progress, even when the session or board inbox count stays positive or a live sub-agent is waiting

#### Scenario: A blocked plan is not the same as a blocked task
- **WHEN** the only unfinished tasks are explicitly blocked on external work, with no qualifying request for the reader
- **THEN** the label is Blocked, even on a quiet plan; a hidden decision item also remains a blocked task without triggering Waiting for you
- **AND** if one task is reported working and one remains blocked in a fresh report with no qualifying request, the plan says In progress; neither status alters the counts

#### Scenario: Quiet follows report age
- **WHEN** an active plan without a higher-priority label crosses seven elapsed days during the ordinary visible refresh
- **THEN** In progress becomes Idle without a further report; a new recent report removes Idle on refresh
- **AND** one hour without a report, invalid or future time, or an idle host session cannot by itself produce Idle; the age qualification and Hide quiet behaviour do not change

#### Scenario: Finishing is explicit
- **WHEN** the last actionable task is reported done on a recently updated, still-active plan and later a finished outcome is recorded
- **THEN** the count can stay the same while In progress becomes Done
- **AND** a failed or cancelled outcome says Failed or Cancelled regardless of remaining tasks or earlier attention; a failed viewer read is not a failed plan

#### Scenario: Missing evidence or a new reading
- **WHEN** inbox or task detail is unavailable, belongs to a previous revision or cleanup generation, or is held from a different selected plan with the same local ID
- **THEN** it cannot establish Waiting for you or Blocked; only independently supported rules apply, and applicable unavailable, stale or recording-off notices remain
- **AND** a display-only row retained during inbox recheck cannot establish Waiting for you; missing or partial evidence is not a claim of no blockers, no requests or success
- **AND** a loading, failed or empty view without a plan never displays a stand-in state or count

#### Scenario: Keep the surrounding views quiet
- **WHEN** the reader views the same non-archived plan with the same reported facts on the rail, board detail and Work Status
- **THEN** each shows the same word and whole-plan count, readable as text without colour; the count is not repeated as a second fraction in the plan header
- **AND** library rows, picker options, archived readings, search results, session activity and inbox counts keep their existing meanings and scopes

## ADDED Requirements

### Requirement: One rail footer for Needs you and sub-agents

The rail SHALL end with one footer bar that stays at the bottom edge while the plan scrolls and covers no content permanently. It SHALL hold at most two entries, the session's sub-agent summary and session-scoped Needs you, each opening its list in a non-modal sheet. An entry SHALL be present whenever it has something to show or reach, and the bar absent only when neither is. Failed or stale reads and their retries SHALL stay visible at the bar.

#### Scenario: When each entry is present
- **WHEN** the rail is painted for a session
- **THEN** the sub-agent entry is present whenever there is sub-agent activity, a record or a sub-agent notice to show, and the Needs you entry follows the inbox's rail rule
- **AND** the bar takes its own height at the end of the rail, so the last reading content, including the incomplete-count indicator above it, can always be scrolled clear of it

#### Scenario: Indicator and bar
- **WHEN** the rail shows the incomplete-count indicator and the footer bar
- **THEN** the bar is surface chrome outside the plan's reading content, and the indicator stays last in that content, directly above the bar

#### Scenario: Where the bar shows
- **WHEN** the rail shows Map, List, Document or History for a plan
- **THEN** the bar is present under the same presence rules in each view
- **AND** it is not shown on Setup, Troubleshooting or Sessions, and is not skipped by an early return of a plan view

#### Scenario: Both entries
- **WHEN** one sub-agent is running and one item needs the reader
- **THEN** the bar states the running sub-agent count with its noun and Needs you with its count, each with a plus mark when its count may be low, and each entry exposes its expanded state and offers at least a 44 CSS pixel touch target on a coarse pointer

#### Scenario: Sub-agent summary wording
- **WHEN** sub-agents are waiting for the user, running, failed or interrupted
- **THEN** the entry states each nonzero part in that order in English, Russian or Simplified Chinese with correct plural forms; when none of those parts applies but records remain, it says that nothing is running now, or that none are seen running when the running count may be low and never "0+", and still opens the records

#### Scenario: Nothing to show
- **WHEN** a complete successful read finds nothing in the rail scope or other plans, nothing is hidden, and there is no sub-agent activity, record or notice
- **THEN** no footer bar is shown

#### Scenario: Zero with something still reachable
- **WHEN** no item needs the reader but hidden items remain, other plans have waiting items, coverage is incomplete, or the read failed or is stale
- **THEN** the Needs you entry stays without a number or badge, so its sheet can show and unhide hidden items, widen to other plans or offer the retry

#### Scenario: Open and close a sheet
- **WHEN** the reader opens an entry
- **THEN** its sheet shows that entry's list, any other sheet closes, and focus moves to the sheet's heading: Needs you keeps the same list, scope choice, row actions and notes as before, and sub-agents show their count line, their cards, the finished and unknown group and the same notes as before
- **AND** Close, an unhandled Escape or activating the entry again closes it and returns focus to the entry; the plan above stays readable, scrollable and operable

#### Scenario: Refresh while a sheet is open
- **WHEN** a routine refresh repaints the rail while a sheet is open
- **THEN** the sheet stays open with its scroll position, scope choice and focused control
- **AND** a change of reading, source, session or account closes it, and no late reply reopens it

#### Scenario: Reload
- **WHEN** the rail is reloaded
- **THEN** no sheet is open, whatever was open or saved before

#### Scenario: Phone width and insets
- **WHEN** the rail is at phone width with a bottom safe-area inset or the on-screen keyboard shown
- **THEN** the bar and an open sheet stay inside the visible area above the inset, the sheet scrolls inside itself, and the page behind still scrolls

#### Scenario: Failed sub-agent or inbox read
- **WHEN** a run-record or inbox read fails
- **THEN** its undismissable line with retry is visible at the bar without opening a sheet

### Requirement: One card per sub-agent

The rail's sub-agent sheet and the board's sub-agent line SHALL show each listed sub-agent as one expandable card with its literal title, one state chip that reads without colour, and at most one line of context, ordered by state, with recorded runs counted as finished or unknown folded into one quiet group. The count line, footer entry, counts and the runs the service features and pages SHALL NOT change.

#### Scenario: Collapsed card
- **WHEN** the sheet or the board line shows a child waiting for the user that another sub-agent started, a failed run, a running run and an interrupted run
- **THEN** each is one bordered card with its title, exactly one chip ("Waiting for you", "Failed", "Running" or "Interrupted" in English, with the same meaning in Russian and Simplified Chinese) and one line beneath; a chip is a mark shape and a word, and colour only reinforces it
- **AND** that line reads "from" with the parent's title first for the nested run, then the agent type, then one relative host time; the card is not indented and shows nothing else until opened

#### Scenario: Order and attention
- **WHEN** cards in several states are shown
- **THEN** waiting-for-the-user cards come first, then failed, running, idle and interrupted, each state keeping its existing order, whatever order the count line lists its parts in
- **AND** waiting and failed cards carry a state-coloured edge, which becomes a thicker border in forced colours; no other card has one

#### Scenario: Finished and unknown group
- **WHEN** recorded runs counted as finished or unknown are shown
- **THEN** they sit behind one collapsed disclosure whose summary states those counts with their marks and plus marks, for example "4+ finished · 1 unknown", as divided rows inside one container, each row a card without an edge that opens like any other
- **AND** a finished run whose task is reported blocked stays in this group, and its Task fact says blocked when opened

#### Scenario: Finished run running again
- **WHEN** the host shows a recorded run that is counted as finished running, or waiting for the user, again now
- **THEN** it is a Running or Waiting for you card in that state's place, outside the finished and unknown group, and its line shows no time
- **AND** the count line counts it exactly as before

#### Scenario: One time, worded by its source
- **WHEN** a card's line shows a time
- **THEN** it is the same real host time as before, said once: "started" with the age for a proven start, the existing request-sent wording when only the launch request time is known, the bare age for a recorded end, and "updated" with the age when only a last update is known
- **AND** a card for a child the host lists without a run record, and a card whose chip is the host's current word after a recorded end (running or waiting again), shows no time, and the clock time of a recorded run stays in the opened card

#### Scenario: Less common states
- **WHEN** a run is idle with no outcome reported, running again after a recorded end, a launch that is requested or not confirmed by the host, a launch request that failed before a run was confirmed, or a child the host lists without a run record
- **THEN** the chip is Idle, Running, "Not confirmed", "Not confirmed", or the chip for the host's current word (Running, Waiting for you, Idle or Unknown) respectively, and the exact existing words stay in the opened card's Run fact
- **AND** a recorded running run absent from a complete current host census adds "not seen in OpenChamber now" to its line, with its accessible note, and keeps its Running chip

#### Scenario: Place follows the count
- **WHEN** a launch is not confirmed, or a launch request failed before a run was confirmed
- **THEN** its row sits in the finished and unknown group, because it is counted as unknown, and wears its "Not confirmed" chip there without an edge, keeping the existing words (for example "Launch request failed before a run was confirmed") in its Run fact
- **AND** a Failed chip appears only on a run counted as failed
- **AND** a child the host lists without a run record is never in that group: it is a card in the place of its chip, an Unknown one after the interrupted cards

#### Scenario: Failed runs not shown yet
- **WHEN** the service counts three failed runs and only one is among the rows the surface has shown so far
- **THEN** the count line still says three failed, one failed card is shown, and no extra read is made to find the others
- **AND** paging from the group brings them in, each appearing as a card in its state's place while focus stays on the pager

#### Scenario: Pager and reachability
- **WHEN** more records can be shown or read
- **THEN** the existing "Show N more" pager is the last control in the finished and unknown group, with its existing counts, loading state and steps
- **AND** the group is present whenever it has rows or a pager, using the existing "Show more" wording as its summary when there is no finished or unknown count to state; those counts stay on the count line only when there is no group to hold them

#### Scenario: Accessible name and keyboard
- **WHEN** a screen-reader or keyboard user reaches a collapsed card
- **THEN** its summary is one native disclosure control whose accessible name states the title, the chip word and the line beneath as comma-separated parts, exposes its expanded state, and keeps the nesting level it exposed before
- **AND** marks and the chevron are decorative, and an opened card stays open through a routine refresh

#### Scenario: Narrow, translated and forced colours
- **WHEN** cards are shown on the board at 1100 CSS pixels or at 375 CSS pixels with a touch pointer, or on the rail at 390 or 320 CSS pixels, in English, Russian or Simplified Chinese, in light, dark or forced colours
- **THEN** a long title wraps to at most two lines on a closed card and shows in full on an opened one, and never pushes the chip off the card, the chip stays on one line and moves under the title only when the card is too narrow for both, the line beneath wraps as whole items with no separator starting a line, and nothing scrolls sideways
- **AND** card summaries, the group summary and Open offer at least 44 CSS pixel targets on a coarse pointer, the rail uses tighter card padding than the board, and in forced colours every card, chip and mark keeps a visible border with the state still readable as a word

### Requirement: An opened sub-agent card keeps run, claim and task facts apart

An opened card SHALL list up to three labelled facts that are never inferred from one another (Run, Says and Task), then any no-link line, then Open when navigation is allowed. It SHALL NOT repeat the agent type or the parent, and no card SHALL state individually that it was requested during the plan.

#### Scenario: Fact contents
- **WHEN** a card is opened
- **THEN** Run holds the host's run words with their clock time and any justified duration, Says the sub-agent's own one-line handoff with its report time, and Task the task state explicitly reported in the plan shown as "{status}: {title}", or the status alone when the task has no title
- **AND** a no-link line, when shown, is a plain line after the facts, not a fourth fact

#### Scenario: Three facts
- **WHEN** a finished sub-agent that says it is done, on a task reported blocked, is opened
- **THEN** Run reads like "Finished · 2:23 PM · took 3 min", Says reads like "done “Reviewed the note; two wording fixes remain” · 2:23 PM" and Task reads "Blocked: Review the release note", each as recorded and none changing another
- **AND** a sub-agent without a handoff or without reported tasks shows no Says or Task line and no filler

#### Scenario: Labels
- **WHEN** the facts are shown in English, Russian or Simplified Chinese
- **THEN** they are labelled Run, Says and Task, and the Says and Task values do not repeat their label as a leading word

#### Scenario: Clock times and safe words
- **WHEN** a card is opened
- **THEN** Run and Says show the clock time of the same host times as the collapsed card, with the date when it is not today, formatted for the reader's language
- **AND** a failed run still shows only its safe error-type word, an interrupted run its recorded reason, and a handoff not matched to one run its existing qualifier

#### Scenario: Plan link said once
- **WHEN** the reader opens the section's ⓘ
- **THEN** it includes one sentence saying that, unless marked otherwise, each sub-agent here was requested during this plan or reports a task of it
- **AND** a run taken from session history says "from session history" in its Run fact, and any other sub-agent with neither a recorded association to this plan nor a reported task of it says "No link to this plan recorded" in its details

#### Scenario: Reported task without a recorded launch link
- **WHEN** a sub-agent holds explicitly reported tasks of this plan and its launch has no recorded association to the plan
- **THEN** its Task fact is shown and the no-link line is not, because the reported task is the recorded link

#### Scenario: Open
- **WHEN** navigation to the sub-agent's session is allowed under the existing source and host rules
- **THEN** one bordered Open button follows the facts, named "Open session" with the sub-agent's title
- **AND** it is absent otherwise, including for the session already open in the rail

#### Scenario: Literal text
- **WHEN** a title or handoff contains HTML-looking text
- **THEN** it is shown as literal text in the collapsed card, the opened facts and the accessible name

### Requirement: Task rows and history rows show facts, not placeholders

A List row SHALL expand from anywhere on the row with its existing keyboard behaviour and expanded state, without a separate chevron. An opened task SHALL say who reported it in one short line per report and omit the assignee line when there is neither a recorded assignee nor a linked session. A History revision row SHALL show its counted and completed totals in full where no comparable earlier row precedes it, otherwise only what changed, and SHALL keep both totals as accessible text.

#### Scenario: Row without a chevron
- **WHEN** a keyboard or pointer reader activates a task row
- **THEN** it expands in place and exposes its expanded state exactly as before, with no separate chevron control or icon

#### Scenario: Reported by
- **WHEN** an opened task was reported directly by a session
- **THEN** one line says it was reported by that session
- **AND** a relayed report still names both the reporter and the credited session, and a report whose mode is unknown keeps a short qualifier so it does not read as a direct report

#### Scenario: Blocker details name their reporter
- **WHEN** an opened blocked task shows blocker details that one session relayed for another, while the task's own report came directly from a third session
- **THEN** under Reported one line reads "Details via Research helper for Check edge cases" and another "Task from Release coordinator" in English, with the same meaning in Russian and Simplified Chinese
- **AND** when the details and the task's one report share the same mode, reporter and credited session they read as one line, "Details and task from Release coordinator"
- **AND** a report whose mode is unknown keeps its existing qualifier, and no line claims that one report wrote the other's content

#### Scenario: Nothing recorded
- **WHEN** an opened task has no recorded assignee and no linked session
- **THEN** no assignee line is shown
- **AND** Needs first still says "No prerequisites recorded" with its ⓘ for every task that records none, and every other field keeps its existing wording
- **AND** a linked session without a recorded assignment still says so, and unknown values on a blocked task or a waiting task's prerequisites keep their existing wording

#### Scenario: Revision rows
- **WHEN** History lists retained revisions where one adds a completed task and the next changes neither count
- **THEN** the first row shows that one more task is done, the second shows no count, and each row's accessible text still states its counted and completed task totals
- **AND** the oldest shown row and the first row after a missing revision show both totals in full

## RENAMED Requirements

- FROM: `### Requirement: Read the selected plan's activity inside List`
- TO: `### Requirement: Read the selected plan's activity inside History`
