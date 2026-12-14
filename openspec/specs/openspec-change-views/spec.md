# openspec-change-views Specification

## Purpose

Show an OpenSpec change read-only on the rail and board: a stage board and, for one change, its Map, List, Document and History.

## Requirements

### Requirement: A slim stage board picks a change

The rail and the board SHALL each offer one entry, OpenSpec changes, inside an existing menu, that opens the stage board of one worktree: its changes as plain rows grouped under Planning, Ready, In progress, Complete and Archived, in that order, each group with its count. A row SHALL show the change's name, both progress counts with their units and any coverage qualifier. The stage board MUST NOT add a card, banner, group border or second bank of controls.

#### Scenario: Two changes at once
- **WHEN** a worktree holds one change with only a proposal and another with some tasks checked
- **THEN** the first is listed under Planning and the second under In progress, each with its own two counts

#### Scenario: Archived stage
- **WHEN** the stage board opens
- **THEN** Archived is closed and shows no rows until the reader opens it, and an archived change with unchecked tasks states them on its row

#### Scenario: Stage unknown
- **WHEN** a change's stage is unknown
- **THEN** it is listed after the five stages under a heading that says the stage is not known, with the reason on its row, and it stays selectable

#### Scenario: Unusual names
- **WHEN** a change folder's name does not match the shared name pattern, or holds control or direction-changing characters
- **THEN** its row shows a cleaned, shortened label without those characters, and the change stays readable through files

#### Scenario: Nothing to list
- **WHEN** the worktree has no OpenSpec folder, or has one without changes
- **THEN** one line says which of the two it is, and a failed read says so with a retry instead of either line

#### Scenario: OpenSpec reading unavailable
- **WHEN** the service does not advertise OpenSpec reading
- **THEN** the entry is absent, and nothing on either surface mentions OpenSpec

### Requirement: The stage board takes an existing place on each surface

On the rail the stage board SHALL be a temporary panel under the plan header with Back, as Sessions is. On the board it SHALL take the plan list's column, and the detail column below the 820 CSS pixel browse breakpoint, with one action back to plans. Above its rows it SHALL show that return, its heading, what it is scoped to, one row of two buttons, Explore and Propose, and the route line. That two-button row is allowed and is not a second bank of controls.

#### Scenario: Rail
- **WHEN** the reader chooses OpenSpec changes in the rail's More
- **THEN** the stage board replaces the view below the plan header as a temporary panel with Back, as Sessions does, and names its worktree
- **AND** for a session without a plan the panel is shown in the same way without a plan header above it

#### Scenario: Wide board
- **WHEN** the reader chooses OpenSpec changes in the Plans menu on a board at or above the 820 CSS pixel browse breakpoint
- **THEN** the stage board replaces the plan list in its column, with Back to plans above its heading, and a chosen change opens in the detail column beside it
- **AND** while no change is chosen yet the detail column shows a neutral empty state, in the existing empty-detail pattern or a plain Choose a change line, and not the previous plan reading

#### Scenario: Narrow board
- **WHEN** the reader chooses OpenSpec changes on a board below the 820 CSS pixel browse breakpoint
- **THEN** the stage board takes the detail column, with Back to plans above its heading, and the plan chooser's row is not shown with it

#### Scenario: Explore and Propose
- **WHEN** the stage board is shown on either surface
- **THEN** Explore and Propose sit side by side in one row above the route line, and no further bank of controls is added

#### Scenario: Back to plans from the board's stage board
- **WHEN** the reader activates Back to plans
- **THEN** the plan list and the plan reading are shown as they were left

### Requirement: The stage board is scoped to one worktree

On the rail the stage board SHALL read the selected session's worktree. On the board the reader SHALL choose among the host's current project roots and ready worktrees. Directories SHALL come only from the host's current workspace list, never from recorded text or typed input. The board SHALL name its worktree, and a registered store SHALL be a separate choice labelled with its id. Changes of different worktrees or stores MUST NOT share a list.

#### Scenario: The same name in two worktrees
- **WHEN** two worktrees each hold a change named `add-export` and the reader switches the board from one to the other
- **THEN** each stage board lists only its own worktree's change, with that worktree named in the header

#### Scenario: Session outside the host's list
- **WHEN** the selected session's directory is neither a project root nor a ready worktree in the host's current list
- **THEN** the rail says that the worktree is not known to the host and sends no OpenSpec request

#### Scenario: A store with a same-named change
- **WHEN** the reader chooses the registered store `shared-specs`, which holds a change named like a local one
- **THEN** the stage board shows only that store's changes, and its header names it by its id as a registered OpenSpec repository, not as a worktree

### Requirement: A change opens in the existing shell and views

A chosen change SHALL open in the same shell as a plan with the existing Map, List, Document and History views and no other view. Its header SHALL show the change's name, a stage chip, both progress counts with their units and the read route. Where the stage board is not shown beside it, the name SHALL be a chooser of that worktree's changes in stage order, each with its stage as the option's hint. One action SHALL return to the plan reading, which SHALL be as it was left.

#### Scenario: A change with only a proposal
- **WHEN** the reader opens a change that holds only a proposal
- **THEN** the header shows Planning and 1 of 4 artifacts, Map shows the four artifacts, List says that no task file is written yet, and Document shows the proposal

#### Scenario: Switching changes
- **WHEN** the reader opens the header's chooser
- **THEN** it lists that worktree's changes in stage order, the five stages and then those whose stage is not known, each option showing its stage as its hint, with no group headings
- **AND** choosing one opens it without returning to the stage board

#### Scenario: Beside the stage board
- **WHEN** a change is open on a board at or above the 820 CSS pixel browse breakpoint
- **THEN** the stage board stays in the list column, the header shows the change's name without a chooser, and choosing another row opens that change

#### Scenario: Back to plans
- **WHEN** the reader returns to plans from a change
- **THEN** the plan that was selected before, its view and its reading position are shown again

#### Scenario: Parts of the plan reading stay with the plan
- **WHEN** the stage board or a change is shown
- **THEN** the "Counts may be incomplete." indicator is not shown, on either surface, except beside an incomplete zero count in the rail footer or the board's top bar, and it is shown again under its existing rules when the reader returns to plans
- **AND** a possibly low count of a change carries the plus mark, with its reason on the change's row or route line

### Requirement: Map draws artifact prerequisites and says what unlocks next

For a change, Map SHALL draw one card per artifact with an arrow from each prerequisite, and one card for the apply step with the task count. Each card SHALL state its status in words. The view SHALL say which artifacts can be written now and what writing them unlocks. Card text SHALL fit its card at rail and phone widths, with the full text in the accessible name.

#### Scenario: Proposal only
- **WHEN** a default-schema change holds only a proposal
- **THEN** Map shows proposal as written, specs and design as able to be written now, and tasks and the apply step as waiting
- **AND** arrows run from specs and from design to tasks and from tasks to the apply step, and the accessible name of the tasks card names specs and design
- **AND** one line says that specs and design can be written now and that writing both unlocks tasks

#### Scenario: Long artifact names
- **WHEN** a custom schema's artifact names are long and the rail is 390 or 320 CSS pixels wide, or the phone layout is 375 CSS pixels wide
- **THEN** no card's text overflows or overlaps its card or a neighbour, by measurement, in English, Russian and Simplified Chinese
- **AND** a shortened name keeps its full wording in the card's accessible name

#### Scenario: Skipped artifact
- **WHEN** specs is skipped on purpose
- **THEN** its card says skipped, and tasks is not shown as waiting for it

#### Scenario: Artifacts unknown
- **WHEN** the schema could not be resolved
- **THEN** Map says that the artifacts are not known and why, and draws no invented graph

#### Scenario: Plan-only map tools
- **WHEN** Map shows a change
- **THEN** Follow work is not offered, and the Fit control's accessible name and tooltip say artifacts where a plan's say tasks
- **AND** attribution, session activity, history jumps and the completion preview are absent

### Requirement: A waiting card states its prerequisites within its card

For a change, a waiting card SHALL carry one line for the prerequisites it still waits for. The line SHALL name the prerequisite only when there is exactly one and its name fits the line; otherwise it SHALL give their number. An arrow SHALL come from every prerequisite, and the card's accessible name SHALL name each one it waits for. A card's title MAY take three lines when the card has no such line, and two otherwise. A plan's cards SHALL keep their own rules.

#### Scenario: One prerequisite that fits
- **WHEN** the apply step waits only for `tasks`
- **THEN** its prerequisite line names tasks, in English "After: tasks"

#### Scenario: Several prerequisites
- **WHEN** an artifact waits for two artifacts
- **THEN** its prerequisite line gives their number, in English "After 2 artifacts", an arrow comes from each of them, and the card's accessible name lists both names

#### Scenario: One prerequisite that does not fit
- **WHEN** a card waits for one artifact whose name is wider than the line
- **THEN** the line gives the number one instead of a cut-off name, and the accessible name still gives the full name

#### Scenario: A prerequisite already met
- **WHEN** a card has two prerequisites and one of them is written or skipped
- **THEN** arrows still come from both, and the line and the accessible name state only the one it still waits for

#### Scenario: Three-line title
- **WHEN** a card without a prerequisite line has a long artifact name
- **THEN** its title may wrap onto three lines, while a card with a prerequisite line keeps its title to two

#### Scenario: A plan's map is unchanged
- **WHEN** Map shows a plan
- **THEN** its cards keep the two-line title, their existing lines and Follow work, and Fit states the number of tasks

### Requirement: List keeps sections and source checkboxes

For a change, List SHALL show the tracked tasks under their file and section headings, each with a read-only checkbox mark that mirrors the file and its upstream number, and SHALL offer the existing unfinished-only toggle. The reader MUST NOT be able to tick, edit or reorder a task. Reported evidence SHALL appear only as a separate, labelled line.

#### Scenario: Sections
- **WHEN** a task file has two headings with tasks under each
- **THEN** List shows the two headings as groups with their tasks in file order, checked tasks marked as checked

#### Scenario: Several task files
- **WHEN** two task files are tracked
- **THEN** each file is a group named by its path inside the change, with its sections beneath

#### Scenario: A file was not read
- **WHEN** one tracked task file could not be read
- **THEN** List says so in that file's place, with the reason, and the other file's tasks stay listed

#### Scenario: No tasks to show
- **WHEN** the schema has no task tracking, or the task file is not written yet
- **THEN** List says which of the two it is, in one line

### Requirement: Document shows the proposal, the design, spec deltas and task files

For a change, Document SHALL offer the proposal, the design, each capability's spec delta and each task file as separately selectable read-only documents, rendered by the existing reader with Find. With a custom schema it SHALL offer each artifact's files by artifact name. An artifact that is not written SHALL be listed as not written yet, and a file that could not be read as not read.

#### Scenario: Spec deltas by capability
- **WHEN** a change holds spec deltas for two capabilities
- **THEN** the document chooser lists both by capability name, and choosing one shows that capability's delta

#### Scenario: Inert content
- **WHEN** a document contains HTML, an image, a script-looking block or a link
- **THEN** HTML is inert, an image shows only its alternative text, and only explicit activation of an `http` or `https` link asks the host to open it
- **AND** a link of any other kind is shown as text and cannot be activated

#### Scenario: Missing and unreadable documents
- **WHEN** the design is not written and one spec delta is larger than the document limit
- **THEN** the chooser marks the design as not written yet and that delta as not read, with the reason, and the other documents open normally

### Requirement: The read route is stated in one quiet line

The stage board and an open change SHALL state the read route in one quiet line with the time of the reading and a Refresh action. On the file route the line SHALL say that files were read directly, standard layout only, and give the reason when there is one: the command was not found, its version or its installed form is not supported, it cannot be used for this folder, or it failed. It MUST NOT be a banner, and it MUST NOT offer an action that installs, approves or configures anything.

#### Scenario: Command route
- **WHEN** a reading came from the command
- **THEN** the line names the `openspec` command and its version, and when it was read

#### Scenario: File route
- **WHEN** the command was not found
- **THEN** the line says that files were read directly, standard layout only, that the `openspec` command was not found, and offers Refresh
- **AND** the words "default schema" appear in no visible text or accessible name

#### Scenario: Installed form not supported
- **WHEN** the installed command is a launcher or wrapper the service does not start
- **THEN** the line says that files were read directly because this way of installing the command is not supported, in one plain sentence

#### Scenario: Version not tested yet
- **WHEN** the installed command is newer than the releases this version of the extension was tested with
- **THEN** the line names the version found and says that files were read directly because that version is not supported yet, without offering an update or an install action

#### Scenario: Permission not approved
- **WHEN** the installation has not approved the declared executables
- **THEN** the host refuses the service and the interface shows its existing service-unavailable state, so there is no reading and no route line
- **AND** no route line ever says that approval is missing, because the host does not tell the extension so

#### Scenario: No reason to give
- **WHEN** the service read files without trying the command and none of the reasons above applies
- **THEN** the line says only that files were read directly, standard layout only, and adds no reason

#### Scenario: Refresh
- **WHEN** the reader activates Refresh
- **THEN** the current reading is read once more for the same worktree and change, focus stays on Refresh, and the result is announced once

### Requirement: Selections are not stored and stale readings are retired

A chosen worktree, store or change MUST NOT be stored: after a reload the surface SHALL show the plan reading. A change of session, worktree, store, account or of the host's workspace list SHALL retire the reading together with replies still in flight. A refused or conflicting read SHALL return the reader to the stage board with the reason.

#### Scenario: Reload
- **WHEN** the reader reloads the frame while a change is open
- **THEN** the plan reading is shown, and no stored value names the change, the worktree or the store

#### Scenario: Late reply
- **WHEN** a reply for one worktree arrives after the reader switched to another
- **THEN** it is dropped and nothing of it is painted

#### Scenario: Worktree removed
- **WHEN** the open change's worktree leaves the host's workspace list
- **THEN** the reading closes with one line saying that the worktree is no longer known to the host

### Requirement: The new surfaces follow the slim style

The stage board, the change header and the change's views SHALL be built from the existing chips, chooser, menus, footer bar and quiet text, in English, Russian and Simplified Chinese with their plural forms. Text SHALL fit at 390, 375 and 320 CSS pixels without overlap, shortened counts or sideways scrolling; coarse-pointer targets SHALL be at least 44 CSS pixels, and forced colours SHALL keep system colours.

#### Scenario: Fit by measurement
- **WHEN** the stage board and a change's header are shown at 390, 375 and 320 CSS pixels in the three languages with a long change name and the longest stage label
- **THEN** no text overlaps a neighbour, neither count is shortened or broken across lines, and anything shortened keeps its full wording in its accessible name

#### Scenario: Plain words
- **WHEN** the stage board, the change header, the four views and their notices are rendered in each language
- **THEN** no visible string or accessible name contains an internal term that the plain-language rule lists, such as the words for store, coverage, source or reported, or the phrase "at least"
- **AND** a limited reading is worded as the standard layout only, and what agents sent is worded as updates from agents
- **AND** a registered store is named as a registered OpenSpec repository with its id shown literally

#### Scenario: Keyboard and assistive technology
- **WHEN** the reader uses only the keyboard or a screen reader
- **THEN** every stage group, row, chooser, document choice and action is reachable in reading order with a meaningful name and its selected or expanded state

#### Scenario: Rail footer and other surfaces
- **WHEN** a change is open on the rail
- **THEN** the footer bar keeps its entries and rules, and Work Status, sidebar marks, mentions and session actions show and read nothing from OpenSpec

### Requirement: The route line explains version problems

The stage board and change SHALL distinguish a failed version check, an untested release and a version mismatch in the existing localized route line. Only a validated plain version may be displayed. No command output, file path or unproven cause SHALL appear.

#### Scenario: Version check failed
- **WHEN** files are shown after a failed version check
- **THEN** the reader sees that standard files were read directly, why the check failed and that the reading is incomplete
- **AND** Refresh stays available and a successful command reading replaces the stale explanation

#### Scenario: Version known before or after launch
- **WHEN** the manifest or the version report identifies an untested plain version
- **THEN** the explanation includes that version, without starting an already refused installation

#### Scenario: Mismatch or missing number
- **WHEN** a tested version disagrees with the manifest or an older service cannot supply a version with its refusal
- **THEN** the reader sees the applicable reason without a fabricated version or an assertion that a tested release is untested
