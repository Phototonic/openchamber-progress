## MODIFIED Requirements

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
- **WHEN** a plan with one or two rows of tasks is shown on a rail 900 CSS pixels tall with a fine pointer
- **THEN** the map frame is 320 CSS pixels tall

#### Scenario: Larger plan on the rail
- **WHEN** a plan whose content at the readable zoom is between 320 CSS pixels and 60% of the rail's visible height is shown with a fine pointer
- **THEN** the map frame is as tall as that content

#### Scenario: Large plan on the rail
- **WHEN** a plan whose content at the readable zoom is taller than 60% of the rail is shown on a rail 900 CSS pixels tall with a fine pointer
- **THEN** the map frame is 540 CSS pixels tall

#### Scenario: Short rail
- **WHEN** 60% of the rail's visible height is less than 320 CSS pixels
- **THEN** the map frame is 320 CSS pixels tall

#### Scenario: Frame height
- **WHEN** the plan's content is shorter than the frame's maximum on the board, or the pointer is coarse on either surface
- **THEN** the frame shrinks to the content, up to 64% of the viewport height on the board with a fine pointer and up to 300 CSS pixels with a coarse pointer

## ADDED Requirements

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
