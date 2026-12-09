## MODIFIED Requirements

### Requirement: One More menu for secondary content

Plan More SHALL be the one menu for a plan's secondary actions: Copy update, Handoff note, Preview completions, Sessions and Finish as cancelled, each only when available. The rail's More SHALL add OpenSpec changes when available, Hide quiet plans and Settings (Language, Setup, Troubleshooting) and stay present without a plan. The board's Settings gear SHALL offer those three entries. Single-plan cleanup SHALL stay in its contextual controls, and hidden items SHALL stay reachable in Needs you.

#### Scenario: Entries by surface
- **WHEN** the reader opens More for a selected plan on the rail and on the board
- **THEN** both list Copy update and Handoff note when summaries are available, Preview completions when List offers the completion preview, Sessions and, when eligible, Finish as cancelled
- **AND** the rail's More also lists OpenSpec changes when the service advertises OpenSpec reading, Hide quiet plans and Settings, and the rail has no separate Settings gear, while the board's More holds plan actions only, never OpenSpec changes, and its Settings gear in the top bar offers only Language, Setup and Troubleshooting, independently of plan availability

#### Scenario: Order of the rail's More
- **WHEN** the reader opens the rail's More for a selected plan
- **THEN** its rows read, in this order, Copy update, Handoff note, Preview completions, Sessions and OpenSpec changes; a separator; Hide quiet plans and Settings; a separator; Finish as cancelled, each row present under its own rule
- **AND** OpenSpec changes comes directly after Sessions and before the separator that precedes Hide quiet plans

#### Scenario: OpenSpec changes without a plan
- **WHEN** the service advertises OpenSpec reading and the reader opens the rail's More for a session without a plan
- **THEN** OpenSpec changes is the first row, followed by a separator, Hide quiet plans and Settings
- **AND** choosing it opens the stage board of the selected session's worktree

#### Scenario: More with a change open
- **WHEN** an OpenSpec change is open on the rail and the reader opens More
- **THEN** Copy update, Handoff note, Preview completions, Sessions and Finish as cancelled are absent, and OpenSpec changes is the first row, followed by a separator, Hide quiet plans and Settings
- **AND** choosing OpenSpec changes returns to the stage board, and the board's More, which holds plan actions only, is not offered for a change

#### Scenario: OpenSpec reading unavailable
- **WHEN** the service does not advertise OpenSpec reading
- **THEN** More has no OpenSpec row on either surface and no separator added for one, and its other rows and their order are unchanged

#### Scenario: Panels replace the view
- **WHEN** the reader opens Sessions, Setup or Troubleshooting, or the stage board from the rail's OpenSpec changes
- **THEN** Back or an unhandled Escape returns to the preceding view and its actual opener: More for Sessions on both surfaces and for the rail's stage board; for Setup or Troubleshooting, More on the rail and Settings on the board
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

### Requirement: Library controls belong to the board

The board's top bar SHALL hold the title, a wide plan/task search field when supported and a compact Filters trigger, with the all-plans Needs you entry and Settings at the right on a wide screen. Filters SHALL hold the Hide quiet plans switch. The browse list below SHALL be plain rows grouped by project, with progress bars, a scoped active count and one Plans menu: Select plans, the Tidy entry, Insights and OpenSpec changes. No second search or bank of controls SHALL appear above the rows.

#### Scenario: Browse and narrow a multi-project library
- **WHEN** the reader opens Filters and changes Hide quiet plans, or expands a project's Finished group
- **THEN** quiet filtering retains its seven-day meaning; Current/Archived, locations and applicable search criteria remain reachable; each scoped plan row retains its lifecycle, accessible name, qualified attention and progress
- **AND** the active count excludes failed and other closed plans and identifies limited coverage rather than claiming a full library total

#### Scenario: Narrow or searching
- **WHEN** the board uses the narrow picker or displays search results
- **THEN** the top controls reflow without obscuring input, scope, results or Settings; where the browse list's header row is shown, the Plans menu stays reachable with Select plans under its existing eligibility and the Tidy entry under the cleanup capability
- **AND** Enter submits search but committing text with an input method does not; changing Hide quiet plans does not run a new search for the user

#### Scenario: Plans menu
- **WHEN** the reader opens the Plans menu
- **THEN** Select plans enters the existing Select mode, the Tidy entry opens the existing Tidy panel and Insights opens the existing closed-plan Insights page, each with the scope and effect its former button had
- **AND** Select plans and Insights are listed under their existing eligibility, the Tidy entry is gated on the cleanup capability only and is never hidden for lack of eligible plans, and Escape returns focus to the menu's trigger
- **AND** the menu is absent when it would be empty, and it is never empty while the service advertises OpenSpec reading
- **AND** while the reader is selecting, the selection bar's Done control stays visible and leaves Select mode

#### Scenario: OpenSpec changes in the Plans menu
- **WHEN** the service advertises OpenSpec reading and the reader opens the Plans menu
- **THEN** OpenSpec changes is the last row, after Insights, and like Insights it is a checked entry whose state says whether its view, the stage board, is shown
- **AND** the keyboard reaches the rows in the order Select plans, the Tidy entry, Insights, OpenSpec changes, each present under its own rule
- **AND** choosing it shows the stage board in the browse list's place, the list's header row included, or in the detail column below the 820 CSS pixel browse breakpoint, and hides the browse list, a shown search and its results included
- **AND** Back to plans restores the list, its header row and the Plans menu, and the search and filter the reader had, scope included

#### Scenario: Plans menu with only the OpenSpec entry
- **WHEN** the service advertises OpenSpec reading while Select plans, the Tidy entry and Insights are all unavailable, and the browse list's header row is shown
- **THEN** the Plans menu is present and holds OpenSpec changes alone
- **AND** while the library is loading or has failed the board still mounts no Plans menu, as before
- **AND** without OpenSpec reading the menu has no OpenSpec row, its other rows are unchanged, and it is absent when it would be empty

#### Scenario: Narrow board header
- **WHEN** the board is below the 820 CSS pixel browse breakpoint
- **THEN** the plan chooser, showing the selected plan's title, and the Plans menu share one header row, which is not shown while the OpenSpec stage board or a change takes the detail column
- **AND** any count stated beside the chooser is the browse list's scoped active count with the same plus mark, and the chooser's accessible name states the plan's title and that same count with no position, so every reader gets the same total and a closed plan never reads as a position beyond it

#### Scenario: Search results read like browse rows
- **WHEN** a submitted search lists plans and tasks
- **THEN** each result names its plan or task by title with the whole-plan done/total in the same form as a browse row, without a separate whole-plan qualifier
- **AND** a raw plan or task identifier is shown only for a result that matched on its identifier and not on its title
- **AND** the idle Filters panel carries no explanatory paragraphs; the search field is named for searching plans and tasks and keeps the matching rule as its accessible description, and a submitted search keeps its one scope line
