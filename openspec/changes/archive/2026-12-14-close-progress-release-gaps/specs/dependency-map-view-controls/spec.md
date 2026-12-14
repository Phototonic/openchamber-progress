## MODIFIED Requirements

### Requirement: Opening view fits the plan only when readable

Once per reading, the map SHALL open on the whole plan if it fits at 70% or more, else at 80% on current work. Coarse pointers SHALL keep full-size opening zoom. Fit SHALL show the whole plan. Opening MUST NOT select, move focus or repeat on polls. For fine pointers the rail SHALL grow with content at readable zoom from 320 CSS pixels to 60% of rail height, subject to footer clearance; a wide full-page plan Map SHALL reserve at least four full-size rows with spacing.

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
- **WHEN** a plan whose content at the readable zoom is between 320 CSS pixels and 60% of the rail's visible height is shown with a fine pointer and clears the footer
- **THEN** the map frame is as tall as that content

#### Scenario: Large plan on the rail
- **WHEN** a plan whose content at the readable zoom is taller than 60% of the rail is shown on a rail 900 CSS pixels tall with a fine pointer, and the frame's top is 184 CSS pixels down the rail with a 49 CSS pixel footer bar or there is no bar
- **THEN** the map frame is 540 CSS pixels tall, because it already ends above the bar

#### Scenario: Short rail
- **WHEN** 60% of the rail's visible height is less than 320 CSS pixels and the rail has no footer bar
- **THEN** the map frame is 320 CSS pixels tall

#### Scenario: Frame height
- **WHEN** a one- or two-row plan opens on a wide full page with a fine pointer
- **THEN** its canvas has room for at least four rows, including gaps, without magnifying the cards to fill it
- **AND** taller content grows as before above that minimum up to the normal 64% viewport cap

#### Scenario: Narrow and touch frames
- **WHEN** the board is narrow or the pointer is coarse on either surface
- **THEN** no four-row floor applies; the narrow fine-pointer board stays content-sized up to 64% of the viewport, and touch canvases stay within 300 CSS pixels and the rail's applicable room limit

### Requirement: Rail map frame clears the footer bar

When the rail shows its footer bar, the map frame SHALL end at or above the bar's top at scroll zero, including when the keyboard raises the bar, unless even the minimum cannot fit. The frame SHALL keep a minimum of 96 CSS pixels with scrolling to reveal it in that case. Landscape phone layouts SHALL reclaim space above the canvas without hiding controls or moving the bar off screen. The board and a rail without a bar SHALL use their own sizing rules.

#### Scenario: Short rail with the footer bar
- **WHEN** a large plan is shown with a fine pointer on a rail 390 by 560 CSS pixels whose map frame starts 184 CSS pixels down, above a 49 CSS pixel footer bar
- **THEN** the map frame is 327 CSS pixels tall and ends at the bar's top at scroll zero, below the 336 CSS pixels the 60% rule alone would give

#### Scenario: Small phone with the footer bar
- **WHEN** a large plan is shown with a coarse pointer on a rail 320 by 520 CSS pixels whose map frame starts 227 CSS pixels down, above a 61 CSS pixel footer bar
- **THEN** the map frame is 232 CSS pixels tall rather than 300, and ends at the bar's top at scroll zero

#### Scenario: Landscape phone with the footer bar
- **WHEN** a large plan opens in a touch rail 844 by 390 CSS pixels above a 61 CSS pixel footer bar with the keyboard closed
- **THEN** the frame shows a full-size current card with clear canvas space to start a pan, taller than the previous 102 CSS pixel strip, without scrolling to clear the bar
- **AND** the bar remains reachable above a 200 CSS pixel keyboard and the minimum canvas can be scrolled into view

#### Scenario: Keyboard up with the footer bar
- **WHEN** a large plan is shown with a fine pointer on a rail 390 by 844 CSS pixels whose map frame starts 184 CSS pixels down, with a 49 CSS pixel footer bar and a 300 CSS pixel on-screen keyboard
- **THEN** the map frame is 311 CSS pixels tall and ends at the top of the bar raised above the keyboard

#### Scenario: Board map and the footer bar
- **WHEN** the plan's map is shown on the board
- **THEN** its frame follows the board rule, never the rail's footer bar cap

## ADDED Requirements

### Requirement: Selected task uses available desktop rail space

The stacked Selected task panel on the desktop rail SHALL use the remaining height it needs before scrolling internally. It MUST NOT displace the footer or cover the incomplete-count indicator.

#### Scenario: Details fit below the map
- **WHEN** the selected task's details exceed the old fixed panel height but fit below the canvas
- **THEN** the reader can see the full details including Unlocks next without an internal scroll

#### Scenario: Details exceed the remaining space
- **WHEN** a longer task is selected or the rail is shortened
- **THEN** all details remain reachable by scrolling, the incomplete-count note remains reachable above the bar and the footer buttons remain usable
- **AND** resizing the rail taller releases space to the details again
