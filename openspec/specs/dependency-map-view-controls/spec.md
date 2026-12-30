# dependency-map-view-controls Specification

## Purpose
Open the dependency map at a readable view of the plan's current work and keep its controls, navigation and cards simple, without changing how the map is panned, zoomed or read by keyboard and touch.

## Requirements

### Requirement: Opening view fits the plan only when readable

Once per reading, the map SHALL open on the whole plan if it fits at 80% or more (85% for compact and 100% for full cards on a coarse pointer), else on current work at a readable zoom: 85% for full cards and 100% for compact cards and coarse pointers, or up to 15% smaller where that keeps cards from touching the frame's edges, but never under the zoom at which a whole plan opens. Opening MUST NOT select, move focus or repeat on polls.

#### Scenario: Plan fits readably
- **WHEN** the whole plan fits the frame at a readable zoom
- **THEN** every card is visible on opening

#### Scenario: Plan too large to fit readably
- **WHEN** the whole plan would need a smaller zoom
- **THEN** the map opens at the readable zoom on in-progress and Needs you cards with their direct neighbours, or on the first such card in stored order when that group does not fit
- **AND** where a small move of the view allows it, no card ends at or within a few pixels of an edge
- **AND** cards cut by the frame edge remain partly visible; no caption is shown, and the Fit control's accessible name and tooltip state the number of tasks Fit shows, in English, Russian and Simplified Chinese

#### Scenario: Map with supplied states
- **WHEN** the map of a project's plan (an OpenSpec change, a Beads epic, a plan kept in files) opens with a fine pointer
- **THEN** it opens whole at 70% or more with full cards and 75% or more with compact ones, with cards that state their state in one short line and a layout that reads across unless downwards is clearly larger
- **AND** when it does not fit at that zoom, it opens between 85% and 100% with the first card that can be worked on whole, at the place where the least of any card stands across an edge, never on half a row where a place without one exists

#### Scenario: No current work
- **WHEN** the plan is closed or has no in-progress, Needs you or ready card
- **THEN** the map opens on the whole plan

#### Scenario: Large plans
- **WHEN** the 100-task and 980-task reference plans open on the rail and board
- **THEN** they open on current work within the existing large-plan load and interaction budgets, and Fit still shows the whole plan

### Requirement: Fit shows the whole plan

Fit SHALL show the whole plan and MAY enlarge a small one to 140% at most.

#### Scenario: Small plan
- **WHEN** a plan of three or more cards is much smaller than its canvas and the pointer is fine
- **THEN** opening and Fit enlarge it to use the canvas, up to 140% for full and 125% for compact cards
- **AND** a plan of one or two cards is enlarged to 115% at most

### Requirement: The arrangement suits the frame

The map SHALL place steps across or down, with full or compact cards, whichever shows the whole plan largest at a readable size. The choice SHALL be made on the first measurement and reconsidered only after a clear change of the frame's shape, and a drawn map SHALL change only for a clear gain. Status, titles, filters, selection and time MUST NOT affect it. Arrows, ports, arrow keys, bracket keys, framing, fades and touch SHALL work alike in both directions.

#### Scenario: Tall narrow frame
- **WHEN** a plan with several steps opens in a rail about 390 CSS pixels wide and much taller than wide
- **THEN** its steps run down and its cards are compact, with text at a readable size rather than shrunken full cards

#### Scenario: Wide frame
- **WHEN** the same plan opens on a wide board
- **THEN** the arrangement is the one that shows the plan larger there

#### Scenario: Small resize
- **WHEN** the frame changes by less than a fifth in width and height
- **THEN** no card moves within the plan

#### Scenario: Status-only update
- **WHEN** only statuses, titles or filters change
- **THEN** no card moves or changes size

#### Scenario: Revision with new tasks
- **WHEN** a revision adds or removes tasks
- **THEN** a card that stays on its step keeps its place unless the arrangement itself changes

#### Scenario: Arrow past several steps
- **WHEN** a prerequisite is several steps before its dependent
- **THEN** the arrow runs through gaps between cards and never behind one

#### Scenario: No prerequisites
- **WHEN** a plan has no task prerequisites
- **THEN** its cards form a grid in list order without arrows

### Requirement: The canvas uses the height that is left

With a fine pointer the canvas SHALL take the height left in the frame after the header, toolbar, the row under the canvas and the footer, whatever the plan's size, with a minimum of 180 CSS pixels below which the page scrolls instead. Selecting a task MUST NOT resize it while the row under it holds a strip. With a coarse pointer it SHALL stay within 56% of the frame and 480 CSS pixels and be no taller than the plan needs, so the page keeps scroll handles.

#### Scenario: Tall rail
- **WHEN** a plan opens on a rail about 1040 by 1290 CSS pixels with a fine pointer
- **THEN** the canvas and the row under it fill the frame to its footer without a page scroll and without an empty page below

#### Scenario: The board's Needs you list opens above the map
- **WHEN** the reader opens the Needs you list over the board while a map is shown
- **THEN** the map moves down the page and keeps its height and its cards

#### Scenario: A press on a card at the edge
- **WHEN** the reader presses a card that is partly outside the canvas
- **THEN** nothing moves until the click, which chooses that card and brings it in whole

#### Scenario: A task chosen in a narrow frame
- **WHEN** a task is selected with a fine pointer in a map frame under 760 CSS pixels wide that has a timeline strip under it
- **THEN** its details take the strip's place directly under the canvas, in view and without a page scroll, and the strip returns when they close

#### Scenario: Short frame
- **WHEN** less than 180 CSS pixels would be left
- **THEN** the canvas keeps 180 CSS pixels and the page scrolls, except where the rail's footer bar limits it

#### Scenario: Touch
- **WHEN** a plan opens with a coarse pointer
- **THEN** part of the page stays visible outside the canvas to scroll by

### Requirement: A row under the canvas holds the overview and the details

The owner MAY give the map a strip to show under the canvas. At 760 CSS pixels or more of map width, the strip and the selected task's details SHALL stand side by side in a row of fixed height and scroll inside it. In a narrower map the details SHALL take the strip's place while a task is selected. Nothing SHALL cover the canvas.

#### Scenario: Selecting in a wide frame
- **WHEN** a card is selected in a wide frame
- **THEN** its details appear beside the strip and neither the canvas nor any card moves, except to bring the card into view

#### Scenario: Selecting in a narrow frame
- **WHEN** a card is selected in a narrow frame
- **THEN** its details stand in the strip's place, and closing them brings the strip back

#### Scenario: Details of a supplied card
- **WHEN** a card of a map with supplied states is selected
- **THEN** its details take all the room beside the part of the strip that stays, and in a narrow frame without touch they end inside the frame
- **AND** text that goes on below their edge fades there, and can be scrolled to its end clear of the fade

### Requirement: A plan without a timeline has a low row or none

Where a plan has no timeline to draw, the strip SHALL be a low row that names a blocked task, a task in progress and a task that can start, as far as there are any; with none of them there SHALL be no row and no empty box. The details SHALL then take their height from the canvas and give it back, without zooming or moving the cards, except to keep the selected one in view.

#### Scenario: The first timeline
- **WHEN** a plan has had one report, its map is open and untouched, and the next report brings a timeline in place of the low row
- **THEN** the cards keep their arrangement, size and place while the canvas gives up the height
- **AND** where the same report also adds a line above the map, the plan moves up or gets smaller only as far as it must to stay whole

#### Scenario: Nothing to draw or to say
- **WHEN** a plan without a timeline has no task that is blocked, in progress or ready
- **THEN** the canvas takes the whole height, and selecting a card shows its details under a lower canvas while the cards stay in place

### Requirement: A request keeps its answer box in view in the details

Where the details hold a request with its answer box, the box SHALL be in view however long the request is, the whole request SHALL be readable by scrolling the details, and in a narrow frame the canvas SHALL lend the height that the strip did not have.

#### Scenario: A long request
- **WHEN** the reader selects a task that waits for them and whose request is longer than the details are high
- **THEN** the answer box is whole and in view at once, with the beginning of the request over or beside it, and scrolling the details shows the request to its end

### Requirement: One help-and-filters control

In Map, zoom out/in, Fit, Focus current work, Follow work and one help-and-filters control SHALL sit to the right of the shared view switch in a wide frame, with a decorative key of the states shown where there is room. The tools MAY follow on a separate row at narrow widths. Help SHALL contain keys, arrow meanings, Show all / Unfinished, group filter and shown-task count. There SHALL be no duplicate switch or permanent help/count row.

#### Scenario: Filter active
- **WHEN** a task or group filter hides tasks
- **THEN** the control shows its active mark, and one line states how many tasks are shown with a Clear action

#### Scenario: Help by keyboard
- **WHEN** the reader opens help with the keyboard
- **THEN** keys, relationships and filters are reachable in Tab order, and Escape closes help and returns focus to its control

#### Scenario: Help is scannable
- **WHEN** the map is shown at 390 CSS pixels in English, Russian or Simplified Chinese
- **THEN** its tools remain usable together without squeezing the view labels, and opened help fits without an internal scrollbar
- **AND** the explanation distinguishes reported work in progress from progress made, and explains working dashes, bars, skipped dashes and quiet arrows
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

### Requirement: A compact card states what its task is doing

A card SHALL show its state by a mark with its own shape and a tint, the literal title on up to two lines, and one line with who works on it when proven and the reported time, or else the state in words. Its accessible name SHALL always have the state in words and the whole title. A blocked task that is a Needs you item SHALL read as needing the user; any other blocked task SHALL read as blocked.

#### Scenario: Needs you card
- **WHEN** a task is blocked with a decision the top-level main session reported
- **THEN** its card and accessible name say it needs the user

#### Scenario: Region and card names
- **WHEN** a screen reader reaches the map
- **THEN** the region name states the plan title, task count and counts by state, and each card name states title, state, what it waits on and how many tasks it unlocks

### Requirement: Selecting a card shows its details and its chain

Selecting a card SHALL show compact details with state, what it waits on, what it unlocks, its reported blocker text and a verified Open session for its running sub-agent. The selected card's chain SHALL take the accent colour while other cards recede.

#### Scenario: Sub-agent blocker card
- **WHEN** a task is blocked with a decision that a sub-agent reported
- **THEN** its card says blocked, and its details still show the reported reason and next action

### Requirement: Rail map frame clears the footer bar

When the rail shows its footer bar, the map frame SHALL end at or above the bar's top at scroll zero, including when the keyboard raises the bar, unless even the minimum cannot fit. The frame SHALL keep a minimum of 96 CSS pixels with scrolling to reveal it in that case. Landscape phone layouts SHALL reclaim space above the canvas without hiding controls or moving the bar off screen.

#### Scenario: Short rail with the footer bar
- **WHEN** a large plan is shown with a fine pointer on a rail 390 by 560 CSS pixels whose map frame starts 184 CSS pixels down, with a strip of 230 CSS pixels under the canvas, above a 49 CSS pixel footer bar
- **THEN** the map frame is 180 CSS pixels tall and ends above the bar at scroll zero

#### Scenario: Small phone with the footer bar
- **WHEN** a large plan is shown with a coarse pointer on a rail 320 by 520 CSS pixels whose map frame starts 227 CSS pixels down, above a 61 CSS pixel footer bar
- **THEN** the map frame is 232 CSS pixels tall, below its usual touch limit, and ends at the bar's top at scroll zero

#### Scenario: Landscape phone with the footer bar
- **WHEN** a large plan opens in a touch rail 844 by 390 CSS pixels above a 61 CSS pixel footer bar with the keyboard closed
- **THEN** the frame shows a full-size current card with clear canvas space to start a pan, taller than the previous 102 CSS pixel strip, without scrolling to clear the bar
- **AND** the bar remains reachable above a 200 CSS pixel keyboard and the minimum canvas can be scrolled into view

#### Scenario: Keyboard up with the footer bar
- **WHEN** a large plan is shown with a fine pointer on a rail 390 by 844 CSS pixels whose map frame starts 184 CSS pixels down, with a strip of 230 CSS pixels under the canvas, a 49 CSS pixel footer bar and a 300 CSS pixel on-screen keyboard
- **THEN** the map frame is 180 CSS pixels tall and ends above the bar raised above the keyboard

#### Scenario: Board map and the footer bar
- **WHEN** the plan's map is shown on the board
- **THEN** its frame ignores the rail's footer bar

### Requirement: Current-work frame stays on the plan

When the opening view or Focus current work frames current work rather than the whole plan, the view SHALL stay on the plan. On an axis where the plan's content at that zoom is larger than the frame, no empty canvas SHALL show beyond the content's edge and framing margin; where the content fits, all of it SHALL show. Within those limits the framed card or group SHALL be centred on both axes.

#### Scenario: Current card in the first row on a standard rail
- **WHEN** a plan too wide to fit readably opens on a rail 390 CSS pixels wide with a fine pointer, its rows all fit the frame height, and its current card is in the first row while the current-work group does not fit
- **THEN** every row is visible, with no empty band above the first row or below the last
- **AND** the current card is centred horizontally, unless that would show empty canvas beyond the plan's first or last column, in which case the plan's edge meets the frame's margin instead

#### Scenario: Current card on a phone
- **WHEN** the same plan opens at 375 CSS pixels with a coarse pointer and does not fit
- **THEN** the current card is shown whole at a readable size and is centred on both axes under the same limit, not held against one side

#### Scenario: Current card on the first or last step
- **WHEN** the plan does not fit and the current card is near its beginning or end
- **THEN** the plan's edge meets the frame's margin instead of centring the card over empty canvas

#### Scenario: Content smaller than the frame
- **WHEN** the plan's content at the opening zoom is shorter than the frame, including a single row with its reserved room for starting a pan on a coarse pointer
- **THEN** all rows show and the existing reserved room is unchanged

#### Scenario: Focus current work repeats the opening frame
- **WHEN** the user has panned away or chosen Fit and then activates Focus current work
- **THEN** the frame equals the opening frame for the same plan, frame size and filters, with selection, focus and filters unchanged and the move announced once

#### Scenario: Existing guarantees
- **WHEN** the clamped frame is applied on opening
- **THEN** no task is selected, focus does not move, filters are unchanged, the frame is set once per reading and not again on polls, and the 100-task and 980-task reference plans stay within their load and interaction budgets

### Requirement: Cut-off map content fades at the edges

Where map content continues beyond an edge of the map frame, on any of its four sides, the content layer SHALL fade out over 36 CSS pixels at that edge, so a cut-off card reads as continuing rather than as fragments of text. The fade SHALL apply to the cards, arrows and labels of the content layer only: the frame's border, the toolbar, the selected task's details and focus indication SHALL NOT be faded. A side with no content beyond it SHALL NOT fade. Under forced colours there SHALL be no fade.

#### Scenario: Cut-off neighbour
- **WHEN** the opening view cuts neighbouring cards at the frame's right or bottom edge in the dark or the light host theme
- **THEN** they fade toward that edge over 36 CSS pixels into the frame's own background, arrows still run to the edge, and the frame's border stays at full strength

#### Scenario: Whole plan visible
- **WHEN** Fit shows every card inside the frame
- **THEN** no side fades

#### Scenario: Focused or selected card at a fading edge
- **WHEN** keyboard focus or the selection is on a card that lies within the fading strip
- **THEN** its focus ring and selection outline are fully visible, not dimmed

#### Scenario: Forced colours
- **WHEN** forced colours are active
- **THEN** no fade is applied and cut-off cards are drawn at full contrast

### Requirement: Selected-task details stay reachable

In a map narrower than 760 CSS pixels the details SHALL use the height they need, up to 60% of the frame, before scrolling internally; in a wider one they SHALL scroll inside the fixed row under the canvas. They MUST NOT displace the footer or cover the incomplete-count indicator.

#### Scenario: Details in a narrow frame
- **WHEN** the selected task's details are longer than the space below the canvas
- **THEN** the page scrolls to them and the reader can see them whole, up to 60% of the frame, without an internal scroll

#### Scenario: Details exceed the space
- **WHEN** a longer task is selected or the frame is shortened
- **THEN** all details remain reachable by scrolling, the incomplete-count note remains reachable above the bar and the footer buttons remain usable
