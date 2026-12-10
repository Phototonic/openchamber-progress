# dependency-map-view-controls Specification

## Purpose
Open the dependency map at a readable view of the plan's current work and keep its controls, navigation and cards simple, without changing how the map is panned, zoomed or read by keyboard and touch.

## Requirements

### Requirement: Opening view fits the plan only when readable

Once per reading, the map SHALL open on the whole plan when its fit-all scale is at least the 70% readability threshold, else at a readable 80% zoom on current work. A coarse pointer SHALL keep its full-size opening zoom. Fit SHALL always show the whole plan. Opening MUST NOT select a task, move focus or repeat on polls. On a fine pointer the rail's map frame SHALL be at least 320 CSS pixels tall and grow with the plan's content at the readable zoom up to 60% of the rail's visible height.

#### Scenario: Plan fits readably
- **WHEN** the whole plan fits the frame at 70% or more
- **THEN** every card is visible on opening

#### Scenario: Plan too large to fit readably
- **WHEN** the whole plan would need less than 70%
- **THEN** the map opens at the readable zoom on in-progress and Needs you cards with their direct neighbours, or on the first such card in stored order when that group does not fit
- **AND** cards cut by the frame edge remain partly visible; no caption is shown, and the Fit control's accessible name and tooltip state the number of tasks Fit shows, in English, Russian and Simplified Chinese

#### Scenario: No current work
- **WHEN** the plan is closed or has no in-progress, Needs you or ready card
- **THEN** the map opens on the whole plan

#### Scenario: Standard rail
- **WHEN** a plan with at least two dependency columns opens in a rail between 360 and 400 CSS pixels wide
- **THEN** it opens on current work at the readable zoom rather than a whole-plan view below the threshold

#### Scenario: Large plans
- **WHEN** the 100-task and 980-task reference plans open on the rail and board
- **THEN** they open on current work within the existing large-plan load and interaction budgets, and Fit still shows the whole plan

#### Scenario: Small plan on the rail
- **WHEN** a plan with one or two rows of tasks is shown on a rail 900 CSS pixels tall with a fine pointer, with no footer bar or with a footer bar the frame already clears
- **THEN** the map frame is 320 CSS pixels tall

#### Scenario: Larger plan on the rail
- **WHEN** a plan whose content at the readable zoom is between 320 CSS pixels and 60% of the rail's visible height is shown with a fine pointer
- **THEN** the map frame is as tall as that content

#### Scenario: Large plan on the rail
- **WHEN** a plan whose content at the readable zoom is taller than 60% of the rail is shown on a rail 900 CSS pixels tall with a fine pointer, and the frame's top is 184 CSS pixels down the rail with a 49 CSS pixel footer bar or there is no bar
- **THEN** the map frame is 540 CSS pixels tall, because it already ends above the bar

#### Scenario: Short rail
- **WHEN** 60% of the rail's visible height is less than 320 CSS pixels and the rail has no footer bar
- **THEN** the map frame is 320 CSS pixels tall

#### Scenario: Frame height
- **WHEN** the plan's content is shorter than the frame's maximum on the board, or the pointer is coarse on either surface
- **THEN** the frame shrinks to the content, up to 64% of the viewport height on the board with a fine pointer and up to 300 CSS pixels with a coarse pointer, and on the rail no further than its footer bar cap allows

### Requirement: One help-and-filters control

In Map, zoom out/in, Fit, Focus current work and one help-and-filters control SHALL sit to the right of the shared view switch on the wide board. The tools MAY follow on a separate row at narrow widths. Help SHALL contain keys, arrow meanings, Show all / Unfinished, group filter and shown-task count. There SHALL be no duplicate switch or permanent help/count row.

#### Scenario: Filter active
- **WHEN** a task or group filter hides tasks
- **THEN** the control shows its active mark, and one line states how many tasks are shown with a Clear action

#### Scenario: Help by keyboard
- **WHEN** the reader opens help with the keyboard
- **THEN** keys, relationships and filters are reachable in Tab order, and Escape closes help and returns focus to its control

#### Scenario: Help is scannable
- **WHEN** the map is shown at 390 CSS pixels in English, Russian or Simplified Chinese
- **THEN** its tools remain usable together without squeezing the view labels, and opened help fits without an internal scrollbar
- **AND** the explanation distinguishes reported work in progress from progress made, and explains beads, bars, dashes and quiet arrows
- **AND** keys take one line, arrows at most two, and a coarse pointer gets one touch line

#### Scenario: Zoom feedback
- **WHEN** the reader changes the map zoom
- **THEN** its percentage appears briefly and is announced once, not as a permanent readout

### Requirement: Navigation is preserved

Dragging, wheel and trackpad panning, pinch zoom, touch taps and every existing map key SHALL keep working. The bar SHALL offer Focus current work, which frames the same current work as the opening view and MUST NOT select a task, move focus or change filters. The pan buttons MAY stay removed because drag and keys cover them. No essential action SHALL depend on a gesture alone.

#### Scenario: Keyboard only
- **WHEN** a keyboard user focuses the map
- **THEN** it is one Tab stop, arrow keys move between cards, bracket keys follow prerequisites and dependents, plus and minus zoom, and the fit key fits the plan

#### Scenario: Touch
- **WHEN** a touch user pans with one finger or pinches with two on a coarse pointer
- **THEN** the map pans or zooms as before, and zoom, Fit and Focus current work remain available as labelled 44 CSS pixel buttons

#### Scenario: Back to current work
- **WHEN** the user has panned away or chosen Fit and then activates Focus current work
- **THEN** the map frames in-progress and Needs you cards with their direct neighbours at the readable zoom, or the whole plan when there is no current work
- **AND** the selection, focus and filters are unchanged and the move is announced once

#### Scenario: Focus current work in three languages
- **WHEN** the map bar is shown in English, Russian or Simplified Chinese at 390 CSS pixels
- **THEN** the button has its translated accessible name and the bar's tools stay on one row

### Requirement: Compact card and selected-task summary

A card SHALL show its state in plain words, the literal title on up to two lines, and the running sub-agent's name when proven. A blocked task that is a Needs you item SHALL read as needing the user; any other blocked task SHALL read as blocked. Selecting a card SHALL open a compact summary with state, what it waits on, what it unlocks, its reported blocker text and a verified Open session for its running sub-agent.

#### Scenario: Needs you card
- **WHEN** a task is blocked with a decision the top-level main session reported
- **THEN** its card and accessible name say it needs the user

#### Scenario: Sub-agent blocker card
- **WHEN** a task is blocked with a decision that a sub-agent reported
- **THEN** its card says blocked, and its summary still shows the reported reason and next action

#### Scenario: Region and card names
- **WHEN** a screen reader reaches the map
- **THEN** the region name states the plan title, task count and counts by state, and each card name states title, state, what it waits on and how many tasks it unlocks

### Requirement: Rail map frame clears the footer bar

When the rail shows its footer bar, the rail's map frame SHALL end at or above the bar's top at scroll 0, on either pointer, and with the on-screen keyboard up at or above the top of the bar raised above it. The frame SHALL NOT be shorter than 96 CSS pixels. Without a footer bar, on the board, and wherever the frame already ends above the bar, the frame SHALL follow Opening view fits the plan only when readable unchanged.

#### Scenario: Short rail with the footer bar
- **WHEN** a large plan is shown with a fine pointer on a rail 390 by 560 CSS pixels whose map frame starts 184 CSS pixels down, above a 49 CSS pixel footer bar
- **THEN** the map frame is 327 CSS pixels tall and ends at the bar's top at scroll 0, below the 336 CSS pixels the 60% rule alone would give

#### Scenario: Small phone with the footer bar
- **WHEN** a large plan is shown with a coarse pointer on a rail 320 by 520 CSS pixels whose map frame starts 227 CSS pixels down, above a 61 CSS pixel footer bar
- **THEN** the map frame is 232 CSS pixels tall rather than 300, and ends at the bar's top at scroll 0

#### Scenario: Landscape phone with the footer bar
- **WHEN** a large plan is shown with a coarse pointer on a rail 844 by 390 CSS pixels whose map frame starts 227 CSS pixels down, above a 61 CSS pixel footer bar
- **THEN** the map frame is 102 CSS pixels tall and ends at the bar's top at scroll 0
- **AND** with a 200 CSS pixel keyboard up it keeps the 96 CSS pixel minimum, and the reading scrolls to reveal the rest

#### Scenario: Keyboard up with the footer bar
- **WHEN** a large plan is shown with a fine pointer on a rail 390 by 844 CSS pixels whose map frame starts 184 CSS pixels down, with a 49 CSS pixel footer bar and a 300 CSS pixel on-screen keyboard
- **THEN** the map frame is 311 CSS pixels tall and ends at the top of the bar raised above the keyboard

#### Scenario: Board map and the footer bar
- **WHEN** the plan's map is shown on the board
- **THEN** its frame follows the board rule below, never the rail's footer bar cap

### Requirement: Current-work frame stays on the plan

When the opening view or Focus current work frames current work rather than the whole plan, the view SHALL stay on the plan. On an axis where the plan's content at that zoom is larger than the frame, no empty canvas SHALL show beyond the content's edge and framing margin; where the content fits, all of it SHALL show. Within those limits the framed card or group SHALL be centred horizontally and, when the rows do not all fit, its first row SHALL start at the top of the frame.

#### Scenario: Current card in the first row on a standard rail
- **WHEN** a plan too wide to fit readably opens on a rail 390 CSS pixels wide with a fine pointer, its rows all fit the frame height, and its current card is in the first row while the current-work group does not fit
- **THEN** every row is visible, with no empty band above the first row or below the last
- **AND** the current card is centred horizontally, unless that would show empty canvas beyond the plan's first or last column, in which case the plan's edge meets the frame's margin instead

#### Scenario: Current card on a phone
- **WHEN** the same plan opens at 375 CSS pixels with a coarse pointer and its rows do not all fit the 300 CSS pixel frame
- **THEN** the current card is shown whole at full size with its row at the top of the frame, and is centred horizontally under the same limit, not held against one side
- **AND** a card that names its one visible local prerequisite still names it

#### Scenario: Current card in a later row
- **WHEN** the rows do not all fit and the current card is in a middle or last row
- **THEN** its row starts at the top of the frame, or the plan's last row meets the frame's bottom margin when fewer rows remain below than the frame can hold

#### Scenario: Content smaller than the frame
- **WHEN** the plan's content at the opening zoom is shorter than the frame, including a single row with its reserved room for starting a pan on a coarse pointer
- **THEN** all rows show and the existing reserved room is unchanged

#### Scenario: Focus current work repeats the opening frame
- **WHEN** the user has panned away or chosen Fit and then activates Focus current work
- **THEN** the frame equals the opening frame for the same plan, frame size and filters, with selection, focus and filters unchanged and the move announced once

#### Scenario: Existing guarantees
- **WHEN** the clamped frame is applied on opening
- **THEN** no task is selected, focus does not move, filters are unchanged, the frame is set once per reading and not again on polls, and the 100-task and 980-task reference plans stay within their load and interaction budgets

### Requirement: Cut-off map content fades at the side edges

Where map content continues beyond the left or right edge of the map frame, the content layer SHALL fade out over 36 CSS pixels at that edge, so a cut-off column reads as continuing rather than as fragments of text. The fade SHALL apply to the cards, arrows and labels of the content layer only: the frame's border, the toolbar, the selection panel and focus indication SHALL NOT be faded. A side with no content beyond it SHALL NOT fade. Under forced colours there SHALL be no fade.

#### Scenario: Cut-off neighbour column
- **WHEN** the opening view cuts a neighbouring column at the frame's right edge in the dark or the light host theme
- **THEN** that column fades toward the edge over 36 CSS pixels into the frame's own background, arrows still run to the edge, and the frame's border stays at full strength

#### Scenario: Whole plan visible
- **WHEN** Fit shows every card inside the frame
- **THEN** neither side fades

#### Scenario: Selection panel open on the board
- **WHEN** the board's map has its selection panel open and content continues past the frame's edges
- **THEN** only an edge where content continues and that the panel does not cover fades, and the panel is not faded

#### Scenario: Focused or selected card at a fading edge
- **WHEN** keyboard focus or the selection is on a card that lies within the fading strip
- **THEN** its focus ring and selection outline are fully visible, not dimmed

#### Scenario: Forced colours
- **WHEN** forced colours are active
- **THEN** no fade is applied and cut-off cards are drawn at full contrast
