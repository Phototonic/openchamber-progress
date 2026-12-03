# progress-surface-hierarchy Specification

## Purpose
Give the rail and board a shared reading order, with the map first when applicable, separate menus for plan actions and settings, and advanced facts out of the default view. Keep Work Status compact.

## Requirements

### Requirement: Map-first plan reading order

The rail and board SHALL show one selected-plan header, whole-plan done/total, a bar and text legend, then one segmented control (Map, List, Document, History) and its selected view. For non-archived plans the header SHALL lead with state and count together. The rail SHALL retain session-scoped Needs you after Map/List; the board SHALL use its library-level inbox instead. Sub-agents and applicable incomplete-count indicators SHALL remain available.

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
- **WHEN** a plan with available summaries is selected
- **THEN** the header shows its title, one compact metadata line, Copy update and Handoff note as compact secondary actions, and plan More
- **AND** both summary actions open the existing respective previews; only explicit Copy copies their displayed text
- **AND** at 820 CSS pixels or wider the board's list is a left column with per-plan attention counts and this header belongs to the detail column

#### Scenario: Plan actions on the rail
- **WHEN** the rail shows a selectable plan with available summaries
- **THEN** its plan switcher shares the first line with Settings and plan More; the next line starts with the quiet-plan switch and ends with Copy update and Handoff note as labelled secondary actions. The buttons wrap below the switch when the row is too narrow and provide at least 44 × 44 CSS px touch targets on coarse pointers. The four view segments form one full-width group.
- **AND** the quiet-plan switch is accessible with plan choice, including with a single choice, without adding an entry to either menu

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
- **AND** on the rail History shows recorded revisions only, without reading a digest or review point or offering review actions; List Activity stays separate

### Requirement: One More menu for secondary content

For a selected plan, More SHALL contain only Sessions and, when eligible, Finish as cancelled. A separately named Settings gear SHALL offer only Language, Setup and Troubleshooting, identically on board and rail, independently of plan availability. Eligible single-plan cleanup SHALL remain reachable in its contextual controls, not in either menu. Hidden items SHALL remain reachable in Needs you.

#### Scenario: Panels replace the view
- **WHEN** the reader opens Sessions, Setup or Troubleshooting
- **THEN** Back or an unhandled Escape returns to the preceding view and its actual opener: More for Sessions, Settings for Setup or Troubleshooting
- **AND** opening Setup reads status only and leaving it retires its presentation without authorizing another step

#### Scenario: Menu keyboard use
- **WHEN** the reader uses either named menu
- **THEN** only its popup is open; arrow keys and type-ahead work, Escape returns focus to its trigger, and rows have at least 44 CSS pixels of height on coarse pointers

#### Scenario: New history
- **WHEN** a saved board review point for this plan is older than the listed revision
- **THEN** the accessible new-history indicator appears on History, not More, without a new history read
- **AND** no indicator appears without a saved point or supported device storage

#### Scenario: Before setup or after a failed read
- **WHEN** setup is incomplete, the session or plan is absent, or the progress read is loading or has failed
- **THEN** Settings still provides all three entries and directs the person to the existing recovery actions; without a plan there are no plan actions or view segments
- **AND** the rail's quiet filter remains reversible without a selected plan

#### Scenario: Explicit cancellation confirmation
- **WHEN** Finish as cancelled is chosen for an eligible plan
- **THEN** the existing inline confirmation identifies the plan, explains retained history and unfinished tasks, intentional reopening and that running agents are not stopped
- **AND** keeping it active or pressing Escape performs no write and returns focus to More

### Requirement: Advanced controls leave the default UI without losing facts

The default UI MUST NOT show the Details disclosure, the reporting-health panel, footer disclosures, task view options, the participant filter, the order toggle, expand/collapse all, per-task copy, the map's own heading and count line, or scope and coverage sentences. Every diagnostic fact they showed SHALL remain reachable under Troubleshooting → Advanced details. No service data or route SHALL be removed.

#### Scenario: Advanced details
- **WHEN** the user opens Troubleshooting and expands Advanced details
- **THEN** the plan and store identifiers, recording state, document state, live-session count, report authorship and health observations that Details and Reporting health showed are present

#### Scenario: Support summary
- **WHEN** the user copies the support summary
- **THEN** every line it contained before this change is present with the same text, order and values
- **AND** appended lines state the active incomplete-count reasons and this build's limits using fixed vocabulary, with no plan text, identifiers or paths

#### Scenario: Troubleshooting panel
- **WHEN** Troubleshooting opens
- **THEN** it shows one sentence, Copy support summary, Check again and collapsed Advanced details

#### Scenario: Unfinished filter
- **WHEN** the user wants only unfinished tasks
- **THEN** Show all / Unfinished is available in the help-and-filters control for both Map and List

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
- **THEN** the rail opens with no task payload and no host-session change, and the rail's Needs you shows in its saved state

### Requirement: The rail and Work Status share an automatic plan choice

For the selected session, both surfaces SHALL prefer the most recently reported active plan with explicitly working tasks, with stable plan-key ties, when choosing automatically. If none qualifies, they SHALL use scoped order (owned first, then active/recent). The rail SHALL apply this rule to its visible choices only. A visible manual rail choice SHALL remain saved for that session; it MUST NOT change Work Status's choice, and Work Status's manual choice MUST NOT change the rail's.

#### Scenario: Open or return without a rail pick
- **WHEN** the rail opens for a session with no valid saved rail choice and shows both an older explicitly working plan and a newer pending plan
- **THEN** it shows the working plan, as Work Status does in Automatic
- **AND** reopening or switching back to the session uses the same rule, including when new reports change which eligible plan has the latest work

#### Scenario: Pick another plan in the rail
- **WHEN** the reader picks a plan in the rail
- **THEN** the rail remembers the pick when reopened or when returning to that session, while the plan is visible
- **AND** Work Status keeps its own choice

### Requirement: Quiet is a factual stored-report age

Rail and board SHALL label active plans whose valid stored report timestamp is at least seven elapsed days old as “No reports for N days,” using whole elapsed days and localized copy. The label MUST NOT infer completion, failure, abandonment or live inactivity. Invalid or future timestamps SHALL produce no quiet classification. No extra service read SHALL be required.

#### Scenario: Threshold and clock
- **WHEN** an active plan's report is just below seven days old, exactly seven days old, or nine whole days old by browser wall time
- **THEN** it has respectively no quiet label, a seven-day label, or a nine-day label
- **AND** no live-session observation changes that result

#### Scenario: Report resumes
- **WHEN** a newer stored report is observed below the threshold
- **THEN** its quiet label and age-based exclusion disappear on the refreshed view

#### Scenario: Unknown time or closed work
- **WHEN** report time is invalid/future or the plan is closed
- **THEN** no quiet label is shown and the quiet predicate does not exclude it

### Requirement: Quiet filtering changes presentation only

A remembered filter SHALL exclude quiet plans from rail and board pickers, browse rows and board search results while retaining original ordering and whole-plan counts. It SHALL start enabled, remain reversible without a selected plan, and never mutate reports, narrow Needs you or change Work Status selection/visibility. Partial reads SHALL remain qualified; a filtered empty view MUST NOT claim that no plans were reported.

#### Scenario: Hidden selected plan
- **WHEN** the selected plan is excluded
- **THEN** the rail uses the automatic rule among eligible plans and the board uses its existing first eligible fallback, or a filter-specific empty state offers Show all plans if none are eligible
- **AND** filtering alone does not overwrite the saved rail selection or change lifecycle

#### Scenario: Bounded board search
- **WHEN** a search runs with the filter on
- **THEN** the same local age predicate applies before emitted hits and match counts, using one cutoff per traversal
- **AND** existing bounds, continuation and as-searched qualifications remain; refresh observes newer reports

#### Scenario: Changed search preference
- **WHEN** the remembered preference changes during a search reading
- **THEN** that reading is retired and Refresh search is offered
- **AND** saving or reading device preferences does not itself start another search

#### Scenario: Bulk action scope
- **WHEN** Select all or a cleanup count scans the filtered scope
- **THEN** excluded quiet plans are not silently counted or targeted
- **AND** a changed filter retires a confirmation bound to the previous scope

#### Scenario: No new observation loop
- **WHEN** the threshold is crossed during an unchanged visible refresh
- **THEN** classification is reevaluated on the existing refresh path without another timer, report write or additional list/detail query

#### Scenario: Accessible translated views
- **WHEN** the rail or board is used in English, Russian or Simplified Chinese
- **THEN** labels, filter state, confirmation, errors and historical user attribution use that language and remain keyboard and narrow-screen usable

### Requirement: Read the selected plan's activity inside List

The rail and board SHALL offer a collapsed, keyboard-operable Activity section inside the selected plan's List. On demand it SHALL show one row per recorded revision with its number, time, who reported it and the task IDs recorded for that revision. All interface text SHALL be available in English, Russian and Simplified Chinese. The section MUST NOT change progress, read transcripts or document content, change the plan-view switch, or mark History reviewed.

#### Scenario: Two sub-agents and a coordinator
- **WHEN** a coordinator reports directly, one assigned child reports its own tasks, and the coordinator relays an update attributed to a second child
- **THEN** each row matches that revision's stored time and item IDs, including multiple IDs in one report, and distinguishes the coordinator from the reporting sub-agent
- **AND** direct and relay rows use the same localized wording and session labels as the task rail, with both reporter and credited child on the relay
- **AND** later reports for the same tasks neither merge earlier rows nor change task counts

#### Scenario: Reports without item details
- **WHEN** a report names no task IDs, names an ID since removed, or a revision has no available report details
- **THEN** the first row indicates that no task IDs were reported, the second retains its recorded ID, and the last qualifies the missing information without inventing a reporter or changes

#### Scenario: A user cancellation followed by reopening
- **WHEN** the user cancels a plan and the coordinator later reopens it
- **THEN** the cancellation revision remains in place with its stored time and History's localized “Cancelled by user”, with no named human, coordinator contribution or changed tasks
- **AND** an agent-reported cancelled outcome is not labelled as a user cancellation

### Requirement: Page activity without loading the history first

Activity SHALL read and render only a bounded page at a time, starting with the newest revisions through the selected reading. It SHALL permit navigation back to the first revision, keep List usable during a read, and never require complete task detail. Routine refreshes and other surfaces MUST NOT fetch activity pages.

#### Scenario: Large retained history
- **WHEN** a plan has more than 250 revisions
- **THEN** the closed section makes no activity request; opening it reads one page, and each requested older page replaces the visible page without scanning the full history
- **AND** the reader can return to a newer page or reach revision one without gaps, duplicates, or pulling in a report appended during the visit

#### Scenario: A reply arrives after leaving a plan
- **WHEN** a page read is pending and the user closes the section or switches readings, including to a same-ID plan from another source
- **THEN** the controls outside the section still work and the late reply cannot populate or reopen the retired section

#### Scenario: Read unavailable
- **WHEN** a page is unsupported, unreadable or inconsistent with its requested window
- **THEN** the section reports unavailability rather than empty or complete history, with no inferred report or fallback content access
- **AND** the existing task list and board History remain independently usable

### Requirement: Read-only Markdown in the Plan document panel

The sidebar and Pages → Agent Progress SHALL present the same formatted preview when readable captured text is identified by a saved document reference with a `.md` suffix, matched case-insensitively. Documents with other suffixes or no path SHALL remain literal text. Checklist marks SHALL convey checked and unchecked states without being operable. Viewing the document MUST NOT write to the source file, stored capture, or task progress.

#### Scenario: The same Markdown plan on both surfaces

- **GIVEN** a capture named `sample-plan.md` with this content:

  ```markdown
  # Sample plan

  ## Next steps

  - [x] Write the draft
  - [ ] Review the draft

  **Note:** Review the sample only.
  ```

- **WHEN** the user opens Plan document in the sidebar and in Pages → Agent Progress
- **THEN** both views show equivalent headings, a task list with distinguishable checked and unchecked marks, and a bold `Note:`
- **AND** neither pointer nor keyboard input can toggle a mark, and viewing leaves the file, capture, and reported progress unchanged

#### Scenario: The same text in a non-Markdown capture

- **WHEN** the user opens the same content captured as `sample-plan.txt` or with an unknown suffix in each surface
- **THEN** each surface shows literal text, including `#`, `- [x]`, `- [ ]`, and `**`

### Requirement: Preview preserves captured-version semantics

Both previews SHALL consume only the saved text returned by the existing on-demand document read. They MUST NOT read the live file, initiate capture, or change the API, storage, permissions, or capture lifecycle. Existing loading, retry, no-text, capture warnings, and synchronization qualifications SHALL remain visible when applicable. The board's comparison of recorded captures SHALL remain literal and separate from the preview.

#### Scenario: Source file differs from the recorded copy

- **WHEN** the bound file changes after capture without a new report and the user opens Plan document in each surface
- **THEN** the views show only the recorded copy and retain the qualification that the current file has not been rechecked

#### Scenario: No ready capture text

- **WHEN** the capture read is still loading, fails, or has no available body
- **THEN** each surface shows its existing applicable loading, error/retry, or unavailable message instead of fabricating a preview

#### Scenario: Earlier text remains readable

- **WHEN** the latest file check fails with a last good capture retained, or a newer capture is recorded while the earlier one is loading
- **THEN** each surface shows the available saved text, with the existing applicable last-good or earlier-capture warning, not as the live file

#### Scenario: Compare two Markdown captures

- **WHEN** the user opens Compare recorded captures on the board and selects two versions containing Markdown
- **THEN** the diff still shows literal markup and existing comparison qualifications

### Requirement: Captured Markdown is untrusted content

The preview MUST NOT activate embedded HTML or load document-supplied assets. Image syntax SHALL show only alternative text. Only valid absolute HTTP(S) links SHALL be actionable, and only on explicit activation; all other link labels SHALL remain inert text. Rendering MUST NOT trigger any document-originated network request or navigation.

#### Scenario: Captured markup and images on either surface

- **WHEN** either surface previews a capture containing embedded HTML and Markdown image references
- **THEN** no embedded HTML becomes active, images appear only as alternative text, and no resource is read or requested because of the document

### Requirement: Preview links are bounded and their outcome is visible

Destinations longer than 2,048 characters or containing a username or password MUST NOT be actionable. The title of an actionable link SHALL show its full destination. If the host cannot open an activated link, the preview SHALL show a localized error.

#### Scenario: URL activation on either surface

- **WHEN** either surface previews valid absolute HTTP(S) links alongside invalid, relative, protocol-relative, fragment-only, non-web, overlong or credential-bearing links
- **THEN** opening the preview does not request any destination
- **AND** only an explicit activation of a valid absolute HTTP(S) link opens its destination outside the progress surface, without an opener or referrer
- **AND** all other link labels remain non-interactive

#### Scenario: The host cannot open a link

- **WHEN** the user activates a valid link and the host cannot open it
- **THEN** the preview shows a localized error instead of failing silently

### Requirement: Library controls belong to the board

The board SHALL put the title, a wide plan/task search field when supported, the Hide quiet switch beside it and a compact Filters trigger in its top bar, with the all-plans Needs you count and Settings at the right on a wide screen. Below it, the browse list SHALL be plain rows grouped by project, with progress bars, a scoped active count and Select in the header when selection is available. Tidy SHALL be in the Finished area. No second search or bank of controls SHALL appear above the rows.

#### Scenario: Browse and narrow a multi-project library
- **WHEN** the reader changes Hide quiet, opens Filters, or expands a project's Finished group
- **THEN** quiet filtering retains its seven-day meaning; Current/Archived, locations and applicable search criteria remain reachable; each scoped plan row retains its lifecycle, accessible name, qualified attention and progress
- **AND** the active count excludes failed and other closed plans and identifies limited coverage rather than claiming a full library total

#### Scenario: Narrow or searching
- **WHEN** the board uses the narrow picker or displays search results
- **THEN** the top controls reflow without obscuring input, scope, results or Settings; Select and Tidy remain accessible with their existing eligibility
- **AND** Enter submits search but committing text with an input method does not; changing Hide quiet does not run a new search for the user

### Requirement: A document reader sized to its frame

The captured document SHALL use the remaining board or rail height. Back and filename SHALL share one line; retain the full accessible name or a localized fallback if absent. Show the capture age as a short localized note such as “Saved 22 h ago”. Current-file, synchronization and retained/earlier-capture qualifications SHALL remain explicit. Wide tables SHALL scroll sideways in their own box.

#### Scenario: Tall and short reading windows
- **WHEN** a long saved document is opened and the available frame height changes
- **THEN** the scrollable reading area grows beyond the old fixed limit when space permits and adapts when space shrinks; Back, capture status, the end of the document and applicable board comparison remain reachable

#### Scenario: Wide table in narrow Markdown
- **WHEN** a saved Markdown table has more columns than fit the frame
- **THEN** a keyboard or touch reader can reach its last column without horizontally scrolling surrounding paragraphs, the header or the page

#### Scenario: A saved copy is not the current file
- **WHEN** a file check failed after a successful capture, or an earlier version is returned during a newer capture
- **THEN** the displayed name, time and text describe the version being read; the failure or earlier-version qualification is visible, not replaced by a reassuring saved age

### Requirement: Reading positions last for one selected plan

Ordinary view changes between Map, List and Document SHALL retain each view's reading position in memory in its frame. These positions SHALL reset on a plan change (including leaving and returning), replacement reading identity, newer capture or frame disposal. A progress refresh of the same reading and capture MUST NOT by itself reset them. No persistence, progress read or focus move SHALL be introduced just to remember a position.

#### Scenario: Return by the view switch
- **WHEN** a reader pans and zooms the map, reads a task lower in List and scrolls partway through a long capture, then returns to each view on that plan
- **THEN** the same map area, task neighbourhood and document passage are available where left, subject to surviving content; no view borrows another view's offset
- **AND** an explicit request to reveal a task takes precedence over an old position

#### Scenario: Retire a position
- **WHEN** a reader selects another plan and returns, or a newer capture replaces the one being read
- **THEN** the previous positions are discarded and a late paint of old content cannot restore them

### Requirement: Quiet and stable visual hierarchy

The rail and board SHALL share a type scale, header pattern, spacing and control heights. Use host colour tokens and preserve system forced colours. Sections SHALL be distinguished by spacing rather than new cards, banners or borders around each group. Notices SHALL be one short line of copy, not stacked explanations; allow accessible reflow. The legend SHALL reserve its layout space during detail loading without announcing placeholder counts.

#### Scenario: Refresh does not move under the pointer
- **WHEN** board History is open and task detail resolves, filling the previously empty legend
- **THEN** the Refresh control stays in place and remains operable at the same pointer position; the legend shows only known facts

#### Scenario: Accessible hierarchy
- **WHEN** using keyboard, assistive technology, forced colours, 200% or 400% reflow, or English, Russian or Simplified Chinese
- **THEN** visual and focus order agree, controls have meaningful names and selected/expanded states, and actions and essential text remain reachable without clipping or whole-page sideways scrolling

### Requirement: Find text within the open saved document

On the rail and fullscreen board, the Document header SHALL offer a compact Find icon and field usable with keyboard or touch. Find SHALL count and highlight matches in the displayed body, distinguish the active occurrence and provide Previous and Next in reading order. Ctrl+F and Cmd+F SHALL focus the field only when the reader has focus.

#### Scenario: A passage repeated in Markdown
- **WHEN** the saved Markdown contains `Review the **draft**` and later `Review the draft`, and the reader finds `review the draft`
- **THEN** two visible-text matches are counted and highlighted, including the one spanning inline formatting
- **AND** Next and Previous disclose the appropriate occurrence and wrap at either end without opening a link or moving keyboard focus out of Find

#### Scenario: Literal text and the Markdown fallback
- **WHEN** a reader searches for literal punctuation in a non-Markdown capture or in a complex Markdown capture displayed as plain text
- **THEN** occurrences in the whole displayed capture are counted and reachable, including near its end
- **AND** there is no regex interpretation, partial total presented as complete, or change to the saved text

#### Scenario: Search boundary
- **WHEN** text occurs only in a Markdown link destination, capture warning, board comparison or a different plan
- **THEN** it does not contribute a match in the open formatted body; a query matching nothing shows zero
- **AND** clearing the field shows zero with no active match or available step and leaves the document readable

#### Scenario: No ready body
- **WHEN** the read is pending, failed or lacks captured text
- **THEN** the existing read state remains visible and is not represented as a completed search with zero results

#### Scenario: Keyboard and touch
- **WHEN** a reader opens Find by its icon on a phone or by the platform shortcut in a focused Document reader on desktop
- **THEN** the field, count and both navigation controls are accessible without horizontal page scrolling, and the document keeps its capture qualifications
- **AND** Escape from Find closes it before leaving Document; using the same shortcut in the board’s plan list does not focus Document Find

#### Scenario: Repaint or a new reading
- **WHEN** the same ready capture repaints while the user types or is reading a later match
- **THEN** the query and current occurrence remain usable without losing input focus or moving the document on an unrelated repaint
- **AND** leaving the view, switching plans or replacing the capture does not carry that search into another reading

#### Scenario: Read-only capture
- **WHEN** Find runs on a retained earlier capture containing markup, images or links
- **THEN** the user searches that capture, its qualification remains visible, and no markup becomes active, resource is loaded, link is opened, file is read or progress is changed by Find

### Requirement: One reported state for the displayed plan

Work Status, the rail and the board’s current-plan detail header SHALL lead the displayed plan with one short state label immediately followed by its whole-plan count in visual and accessible reading order. The word SHALL describe the recorded plan, not live activity, approval or independently verified completion.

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
- **THEN** each leads with the same word and whole-plan count, readable as text without colour; the count is not repeated as a second fraction in the plan header
- **AND** library rows, picker options, archived readings, search results, session activity and inbox counts keep their existing meanings and scopes

### Requirement: Finished tasks show the span reported for their completed attempt

The selected plan's List on the rail and board SHALL show a Done task's reported wall time from its first working report in the completed attempt to its transition into done. It SHALL distinguish unknown time from a measured duration. It SHALL NOT treat task time as active labor or infer completion from plan closure.

#### Scenario: Waiting and repeated reports within an attempt
- **WHEN** a task is reported working at 09:00, blocked at 09:02, working again at 09:05 and done at 09:08, and another report keeps it done at 09:11
- **THEN** its Done row shows eight minutes of reported time, including the wait, not three, eleven or a ticking counter

#### Scenario: A second completion
- **WHEN** a done task returns to pending, is reported working at 10:10 and reaches done in a combined finish report at 10:14
- **THEN** the old duration disappears while the task is open, and the new Done row shows four reported minutes
- **AND** if the new attempt went directly from pending to done, its time is unknown

#### Scenario: Identity and lifecycle boundaries
- **WHEN** a prior working task is skipped, removed, or replaced by a group, and a task with that ID subsequently appears as done without a new working report
- **THEN** it cannot borrow the earlier working time; a skipped row itself shows no completion duration
- **AND** reopening a plan cannot carry unfinished working time across its closure, but a task that stayed done keeps its original completion endpoints when provable

### Requirement: A closed plan shows first-to-last reported wall time

The selected-plan header on the rail and board SHALL show a finished, cancelled or failed plan's wall time from its first to its last accepted report at the displayed revision. While the plan is active it SHALL show no plan figure, neither a duration nor unknown. It SHALL NOT sum task durations, use time since the last report, or predict remaining time.

#### Scenario: Parallel work
- **WHEN** the first report at 11:00 shows two tasks working, and a report at 11:10 marks both done and finishes the plan
- **THEN** the header shows ten reported minutes, not twenty, even when a task filter hides one or both rows
- **AND** a task whose start cannot be proved does not change the plan figure

#### Scenario: Active plan
- **WHEN** the selected plan is still active, whether or not its reports establish a span
- **THEN** the header shows no plan figure and no unknown, so it never reads lower than the live timer of a task in progress, and the figure appears only once the plan is closed
- **AND** its Done rows still show their reported times or unknown

#### Scenario: Reports versus other events
- **WHEN** an automatic assignment binding and later a user cancellation follow the last agent report
- **THEN** the cancelled plan's span ends at that last report: neither event extends it or completes an unfinished task
- **AND** if a later explicit report reopens the plan, the header shows no figure while it is active, and once the plan closes again the span runs from the original first report, not from the cancellation or reopening time

#### Scenario: No measurable span
- **WHEN** a closed plan's endpoints coincide or a Done row's required timestamps are missing, invalid or out of order
- **THEN** the affected figure says unknown, not zero; a proven positive sub-minute span instead reads as less than one minute

### Requirement: Reported durations are bounded optional reading facts

Durations SHALL be read-only facts from one matching selected-plan detail revision. Derivation SHALL be bounded across tasks and pages; no partial scan SHALL be represented as an exact completed duration. The labels and units SHALL be readable in the effective English, Russian and Simplified Chinese UI with host theme tokens, without extending Work Status or changing the meaning of current working and blocked timing.

#### Scenario: Large plan and incomplete history
- **WHEN** a 1,000-item detail spans multiple pages and a task's first working report cannot be established within the history budget
- **THEN** the task reads unknown without a per-row query, repeated completion scan on continuation, or request for older History
- **AND** the plan may still show a known first-to-last span once it is closed; neither figure changes counts or writes to the store

#### Scenario: Legacy or superseded detail
- **WHEN** the service lacks duration support or a ready reply lacks usable duration data
- **THEN** ordinary detail stays readable, with unknown for each affected eligible figure and no unsupported request or clock-based fallback
- **AND** a revision restart or change to plan, store, binding or cleanup generation cannot attach an earlier reply's durations to the new reading

#### Scenario: Narrow localized reading
- **WHEN** a reader opens the Done fold in a narrow rail or board and changes the interface language
- **THEN** each done row and a closed plan's header retain their reported qualification, localized units or explicit unknown, without horizontal page scrolling or refetching to translate
- **AND** skipped rows, group summaries, Work Status and exports gain no completion-time claim

### Requirement: Qualify reported working tasks after a verified turn end

The rail and board SHALL show at most one quiet freshness note for the selected visible active plan when an approved host turn-finished or turn-failed observation matches that plan's verified main session or a currently linked, verified sub-agent and at least one applicable task is still marked working. The note SHALL distinguish an observed turn outcome from reported task state. It MUST NOT change task status, counts, assignment, report time, plan lifecycle, history or receipts.

#### Scenario: No window open when the main session finishes
- **WHEN** the running host delivers a turn finish with no window open, and the verified coordinator has three unassigned tasks it reported working plus a working group and a working task assigned to a child
- **THEN** opening the plan later, including after the service's ordinary idle restart, shows one line such as “Turn ended; 3 tasks still marked working”
- **AND** the working group and child's task do not inflate the number, and the recorded plan is unchanged

#### Scenario: A verified sub-agent fails its turn
- **WHEN** a linked sub-agent's turn fails while one of its assigned tasks is marked working and its other assigned task is done
- **THEN** the note identifies a sub-agent turn failure and one task still marked working, without including another session's tasks or showing error text
- **AND** another qualifying end on the same plan can replace, but never stack with, this note

#### Scenario: Superficial matches
- **WHEN** only a title, directory, same-spelled ID in another source, parent relationship, historical contribution or attached issue matches, or the current binding, actor or assignment cannot be verified
- **THEN** the event produces no note for that plan; a partial task page or a working count alone is not sufficient evidence

#### Scenario: Nothing to qualify
- **WHEN** all applicable tasks have moved out of working, the plan is closed or archived, or the host supplies no terminal event
- **THEN** no new note is produced; silence and an aborted turn are not evidence of either success or failure

### Requirement: Clear the observation without a synthetic update

The service and guests SHALL invalidate a turn observation on a newer committed report for the plan, a later observed start for the same session, or loss of the task, link, lifecycle, recording or identity facts that justified it. The selected plan SHALL update on its ordinary refresh even when its report revision did not change. Existing report-age, read-failure and quiet-filter semantics SHALL remain independent.

#### Scenario: Report arrives or the task moves on
- **WHEN** a newer report reconfirms working, changes the task to blocked or done, removes it or reassigns it, even between the turn's occurrence and its delivery
- **THEN** the old end does not qualify the newer revision; later re-entry into working needs a fresh qualifying end
- **AND** merely reading the plan or replaying an identical receipt does not clear a current note

#### Scenario: Starts and retries
- **WHEN** the same session begins another observed turn without reporting, then a delayed duplicate of the earlier end arrives with another delivery ID
- **THEN** the note clears without a revision change and the retry cannot revive it; a different session starting alone does not clear it

#### Scenario: Freshness and selection
- **WHEN** the observation is present on a fresh or hour-old report, or the reader switches plans, changes source, opens a search result or encounters a failed refresh
- **THEN** only a matching current reading shows the localized line, regardless of task filters; it does not reset report age, override Hide quiet, or mask recording-off or failed-read feedback
- **AND** there is no new card, badge, action or Work Status row

### Requirement: Approval and bounded background delivery

The existing service SHALL receive only the three subscribed turn event types without transcript content and SHALL use turn starts solely for invalidation and ordering. Broadening the service grant SHALL require host re-approval. Event admission, work per delivery, deduplication and retained observations SHALL all have finite bounds independent of session history size; the extension MUST NOT journal the host stream.

#### Scenario: Update from an already approved installation
- **WHEN** a person installs the update on the minimum supported host with the previous service scope approved
- **THEN** the host requires approval for the widened all-project event scope before delivery, with no transcript permission; a supporting, approved service can receive events without a guest window

#### Scenario: Delivery gaps and bounded state
- **WHEN** the host drops a delivery, a verified match cannot be established within the budget, or a retained observation is evicted
- **THEN** missing evidence is not reconstructed from session activity, a partial count or report age, and there is no unbounded catch-up or event log
- **AND** duplicate deliveries do not multiply the count, create progress revisions or retain external resource links or conversation text

### Requirement: One cross-plan return summary in the rail and Work Status

Rail and Work Status SHALL show one selectable line of witnessed digest transitions across their scoped plans since the summary's seen points. With no changes they SHALL show no summary. Counts SHALL qualify partial coverage and describe transitions, not distinct tasks. The line and details SHALL use the effective language, host theme and accessible keyboard/touch controls.

#### Scenario: Two changed plans
- **WHEN** one scoped plan records two completions and another one new blocker since their displayed baselines
- **THEN** the line communicates two completions and one new blocker, neither counts a transition in another scope, and activating it opens details identifying the contributing plans
- **AND** after the reader sees those details the line clears for those displayed targets in both views on that device; later changes still appear

#### Scenario: Nothing yet, nothing new, or unknown coverage
- **WHEN** a plan has neither a usable prior point nor an observed interval, or all comparable intervals contain no highlights
- **THEN** there is no invented change from revision zero and no summary for an empty comparison
- **AND** missing, partial, unsupported or failed data never produce an exact zero or false all-clear; existing error and recovery controls remain usable

#### Scenario: Frequent refresh or a change of reading
- **WHEN** unchanged revisions repaint, the rail is parked, or a delayed digest returns after a switch of scope, binding, cleanup generation or account
- **THEN** no repaint acknowledges a summary, no late result paints the new reading, and no unchanged poll repeats a full digest traversal
- **AND** a large or partially loaded library has finite read/work limits and excluded plans are not marked seen
