# openspec-change-views Specification

## Purpose

Show OpenSpec changes read-only on the rail and board: their cards in Project plans and, for one change, its Map, List, Document and History.

## Requirements

### Requirement: The Project plans list picks a change

The rail and the board SHALL show a worktree's changes as cards in the one grid of Project plans, shared by every planning tool, with the same card every tool's plans have. Cards SHALL stand by what is open, the same for every tool: what needs a person, what is under way, what has open problems, what has not begun, what has no tasks yet, and last what is complete. No tool SHALL have a section or heading; the tool's name SHALL stand on a card only while plans of several tools are shown. A card SHALL show the change's name, its done and total tasks with any coverage qualifier, a bar with one part for each task, and a small map once the change was read; its accessible name SHALL also have the stage. Archived changes SHALL be behind the list's one fold.

Small maps SHALL be read for at most the first six cards, one after another, after the list is shown, SHALL be kept and dropped with the list's reading, and MUST NOT be read again by a repaint. A read the reader asks for SHALL NOT be refused because of them. A card MUST NOT move or change its size when its small map arrives.

#### Scenario: Two changes at once
- **WHEN** a worktree holds one change with only a proposal and another with some tasks checked
- **THEN** the second is listed first and shows how many tasks are done, and the first says that it is still being written

#### Scenario: Archived changes
- **WHEN** the list opens
- **THEN** the fold of finished plans is closed, shows no count, and archived changes are not read until the reader opens it

#### Scenario: Stage unknown
- **WHEN** a change's stage is unknown
- **THEN** it is listed after the open changes whose stage is known, its accessible name says so, and it stays selectable

#### Scenario: Unusual names
- **WHEN** a change folder's name does not match the shared name pattern, or holds control or direction-changing characters
- **THEN** its card shows a cleaned, shortened label without those characters, and the change stays readable through files

#### Scenario: Nothing to list
- **WHEN** the worktree has no OpenSpec folder, or has one without changes
- **THEN** one line says which of the two it is, and a failed read says so with a retry instead of either line

#### Scenario: One unfinished plan
- **WHEN** the reader opens Project plans, every list was read whole and exactly one plan is unfinished
- **THEN** that plan opens by itself, with the way back to all plans, and a Refresh or a return to the list does not open it again
- **AND** after a failure, or while something may be missing from a list, the list is shown instead

#### Scenario: OpenSpec reading unavailable
- **WHEN** the service does not advertise OpenSpec reading, or the reader hides OpenSpec in Planning tools
- **THEN** Project plans shows no change, and its entry is absent only when no other planning tool is offered either

### Requirement: The list takes an existing place on each surface

On the rail Project plans SHALL be a temporary panel under the plan header with Back, as Sessions is. On the board it SHALL take the place of the plan list and the plan reading, with one action back to plans: the whole width while no plan is open, and at or above the 820 CSS pixel browse breakpoint the plan list's column beside an open one. Above its cards it SHALL show that return, its heading, the folder choice when there is more than one folder to choose from, and one corner with an information control and one Refresh for every tool. The information SHALL name the folder and say when and how each tool was read and what was not; its control SHALL be marked, also in its accessible name, while something was not read. A failed read SHALL be said in the open. Explore and Propose SHALL sit side by side on one last card for starting something new, also while there is no change.

#### Scenario: Rail
- **WHEN** the reader chooses Project plans in the rail's More
- **THEN** the list replaces the view below the plan header as a temporary panel with Back, as Sessions does
- **AND** for a session without a plan the panel is shown in the same way without a plan header above it

#### Scenario: Wide board
- **WHEN** the reader chooses Project plans in the Plans menu on a board at or above the 820 CSS pixel browse breakpoint
- **THEN** the cards take the whole width in as many columns as fit, with Back to plans above their heading, and neither the plan list nor the previous plan reading is shown
- **AND** a chosen change opens in the detail column, with the cards in the list column beside it and focus on the chosen card

#### Scenario: Narrow board
- **WHEN** the reader chooses Project plans on a board below the 820 CSS pixel browse breakpoint
- **THEN** the list takes the detail column, with Back to plans above its heading, and the plan chooser's row is not shown with it

#### Scenario: Back to plans from the board's list
- **WHEN** the reader activates Back to plans
- **THEN** the plan list and the plan reading are shown as they were left

### Requirement: The list is scoped to one worktree

On the rail the list SHALL read the selected session's worktree, or the worktree of the change the plan follows. On the board the reader SHALL choose among the host's current project roots and ready worktrees. Directories SHALL come only from the host's current workspace list, never from recorded text or typed input. The information control SHALL name the folder, and a registered store SHALL be a separate choice labelled with its id. Changes of different worktrees or stores MUST NOT share a list.

#### Scenario: The same name in two worktrees
- **WHEN** two worktrees each hold a change named `add-export` and the reader switches the board from one to the other
- **THEN** each list has only its own worktree's change, with that worktree named in the folder choice

#### Scenario: Session outside the host's list
- **WHEN** the selected session's directory is neither a project root nor a ready worktree in the host's current list
- **THEN** the rail says that the worktree is not known to the host and sends no OpenSpec request

#### Scenario: A store with a same-named change
- **WHEN** the reader chooses the registered store `shared-specs`, which holds a change named like a local one
- **THEN** the list shows only that store's changes and no other tool's plans, and names it by its id as a registered OpenSpec repository, not as a worktree

### Requirement: A change opens in the existing shell and views

A chosen change SHALL open in the same shell as a plan with the existing Map, List, Document and History views and no other view. Its header SHALL show the change's name, its main draft, the task count with a bar, and the stage where the bar cannot say it. The artifact count and the read route SHALL be behind the change's information control. Where the list is not shown beside it, one action SHALL return to all plans. One action SHALL return to the plan reading, which SHALL be as it was left.

#### Scenario: A change with only a proposal
- **WHEN** the reader opens a change that holds only a proposal
- **THEN** the header shows Planning, its information says 1 of 4 artifacts, Map shows the four artifacts, List says that no task file is written yet, and Document shows the proposal

#### Scenario: Switching changes
- **WHEN** a change is open and the reader chooses All project plans
- **THEN** the list is shown with focus on that change's card, and another card opens its plan

#### Scenario: Beside the list
- **WHEN** a change is open on a board at or above the 820 CSS pixel browse breakpoint
- **THEN** the list stays in the list column, and choosing another card opens that change
- **AND** All project plans in the header gives the cards the whole width again, with focus on that change's card, and reads nothing

#### Scenario: Back to plans
- **WHEN** the reader returns to plans from a change
- **THEN** the plan that was selected before, its view and its reading position are shown again

#### Scenario: Parts of the plan reading stay with the plan
- **WHEN** Project plans or a change is shown
- **THEN** the "Counts may be incomplete." indicator is not shown, on either surface, except beside an incomplete zero count in the rail footer or the board's top bar, and it is shown again under its existing rules when the reader returns to plans
- **AND** a possibly low count of a change carries the plus mark, with its reason in the card's accessible name or behind the information control

### Requirement: Map draws artifact prerequisites and says what unlocks next

For a change, Map SHALL draw one card per artifact with an arrow from each prerequisite, and one card for each group of tasks with its ticks. Arrows to a group SHALL come only from the artifacts the schema requires before the tasks; no order between groups SHALL be drawn or stated. An artifact that is not written SHALL look unwritten. Each card SHALL state its status in words. While no card is selected, the space under the map SHALL show the change's documents as pages that open Document, and what comes next: the first group with unchecked tasks once tasks can be worked on, otherwise the artifact that can be written now and what writing it unlocks. Card text SHALL fit its card at rail and phone widths, with the full text in the accessible name.

#### Scenario: An archived change
- **WHEN** Map shows an archived change that has no file for one of its artifacts
- **THEN** that artifact's card says Not written, and neither the card nor the space under the map says that it can be written or waits

#### Scenario: Proposal only
- **WHEN** a default-schema change holds only a proposal
- **THEN** Map shows proposal as written, specs and design as able to be written now, and tasks as waiting
- **AND** arrows run from specs and from design to tasks, and the accessible name of the tasks card names specs and design
- **AND** the card under the map says that specs and design can be written now and that writing both unlocks tasks

#### Scenario: Task groups
- **WHEN** the required artifacts are written and the task file has two headings, one with every task checked
- **THEN** Map shows a card for each heading with its ticks, the first as done, with arrows from tasks to both and none between them
- **AND** the space under the map shows the second heading as next with its tasks as boxes that cannot be changed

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
- **WHEN** a group of tasks waits only for `tasks`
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

For a change, List SHALL show the tracked tasks under their file and section headings, each with a drawn box that mirrors the file and its upstream number, and SHALL offer the existing unfinished-only toggle. A group SHALL be one line with a mark, its title and a bar, and SHALL open in place. The boxes MUST NOT be controls: they take no focus, and assistive technology SHALL hear for each task whether it is done and that the boxes cannot be changed. The reader MUST NOT be able to tick, edit or reorder a task. Reported evidence SHALL appear only as a separate, labelled line.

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

For a change, Document SHALL offer the proposal, the design, each capability's spec delta and each task file as separately selectable read-only documents, rendered by the existing reader with Find. Each SHALL be a page to choose beside the document, or above it when narrow. A task file whose tasks are all known SHALL first be shown as sections with their boxes, a stamp on each finished section, finished sections folded while others are open and all open once everything is done; one control SHALL show the file's plain text with Find instead. With a custom schema it SHALL offer each artifact's files by artifact name. An artifact that is not written SHALL be listed as not written yet, and a file that could not be read as not read.

#### Scenario: Spec deltas by capability
- **WHEN** a change holds spec deltas for two capabilities
- **THEN** the pages name both capabilities, and choosing one shows that capability's delta

#### Scenario: Inert content
- **WHEN** a document contains HTML, an image, a script-looking block or a link
- **THEN** HTML is inert, an image shows only its alternative text, and only explicit activation of an `http` or `https` link asks the host to open it
- **AND** a link of any other kind is shown as text and cannot be activated

#### Scenario: Missing and unreadable documents
- **WHEN** the design is not written and one spec delta is larger than the document limit
- **THEN** the pages mark the design as not written yet and that delta as not read, with the reason, and the other documents open normally

### Requirement: The read route is stated behind the information control

An open change and the list SHALL state the read route and the time of the reading behind their information control, beside a Refresh action. On the file route it SHALL say that files were read directly, standard layout only, and give the reason when there is one: the command was not found, its version or its installed form is not supported, it cannot be used for this folder, or it failed. It MUST NOT be a banner, and it MUST NOT offer an action that installs, approves or configures anything.

#### Scenario: Command route
- **WHEN** a reading came from the command
- **THEN** the text names the `openspec` command and its version, and when it was read

#### Scenario: File route
- **WHEN** the command was not found
- **THEN** the text says that files were read directly, standard layout only, that the `openspec` command was not found, and offers Refresh
- **AND** the words "default schema" appear in no visible text or accessible name

#### Scenario: Installed form not supported
- **WHEN** the installed command is a launcher or wrapper the service does not start
- **THEN** the text says that files were read directly because this way of installing the command is not supported, in one plain sentence

#### Scenario: Version not tested yet
- **WHEN** the installed command is newer than the releases this version of the extension was tested with
- **THEN** the text names the version found and says that files were read directly because that version is not supported yet, without offering an update or an install action

#### Scenario: Permission not approved
- **WHEN** the installation has not approved the declared executables
- **THEN** the host refuses the service and the interface shows its existing service-unavailable state, so there is no reading and no route text
- **AND** no route text ever says that approval is missing, because the host does not tell the extension so

#### Scenario: No reason to give
- **WHEN** the service read files without trying the command and none of the reasons above applies
- **THEN** the text says only that files were read directly, standard layout only, and adds no reason

#### Scenario: Refresh
- **WHEN** the reader activates Refresh
- **THEN** the current reading is read once more for the same worktree and change, focus stays on Refresh, and the result is announced once

### Requirement: Selections are not stored and stale readings are retired

A chosen worktree, store or change MUST NOT be stored: after a reload the surface SHALL show the plan reading. A change of session, worktree, store, account or of the host's workspace list SHALL retire the reading together with replies still in flight. A refused or conflicting read SHALL return the reader to the list with the reason.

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

The list, the change header and the change's views SHALL be built from cards, bars, the map and quiet text, in English, Russian and Simplified Chinese with their plural forms. Text SHALL fit at 390, 375 and 320 CSS pixels without overlap, shortened counts or sideways scrolling; coarse-pointer targets SHALL be at least 44 CSS pixels, and forced colours SHALL keep system colours.

#### Scenario: Fit by measurement
- **WHEN** the list and a change's header are shown at 390, 375 and 320 CSS pixels in the three languages with a long change name and the longest stage label
- **THEN** no text overlaps a neighbour, neither count is shortened or broken across lines, and anything shortened keeps its full wording in its accessible name

#### Scenario: Plain words
- **WHEN** the list, the change header, the four views and their notices are rendered in each language
- **THEN** no visible string or accessible name contains an internal term that the plain-language rule lists, such as the words for store, coverage, source or reported, or the phrase "at least"
- **AND** a limited reading is worded as the standard layout only, and what agents sent is worded as updates from agents
- **AND** a registered store is named as a registered OpenSpec repository with its id shown literally

#### Scenario: Keyboard and assistive technology
- **WHEN** the reader uses only the keyboard or a screen reader
- **THEN** every card, row, page and action is reachable in reading order with a meaningful name and its selected or expanded state

#### Scenario: Rail footer and other surfaces
- **WHEN** a change is open on the rail
- **THEN** the footer bar keeps its entries and rules, and Work Status, sidebar marks, mentions and session actions show and read nothing from OpenSpec

### Requirement: The read route explains version problems

The list and change SHALL distinguish a failed version check, an untested release and a version mismatch in the localized text behind their information control. Only a validated plain version may be displayed. No command output, file path or unproven cause SHALL appear.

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
