## MODIFIED Requirements

### Requirement: Tidy is always available on the full page

The board SHALL offer one Tidy entry in its Plans menu, outside any project's fold or listbox, for the existing board-wide scope, named for what its panel offers in the current view. Search, filtering, narrow screens or no eligible plans MUST NOT hide it. Existing freshness, capability, confirmation and result rules SHALL remain unchanged; rail, plan More and Settings offer no bulk cleanup. Where this capability names the Tidy button as a focus target, the target SHALL be the Plans menu trigger.

#### Scenario: Library with more than one project
- **WHEN** several projects have finished rows and the reader opens the Tidy entry
- **THEN** one action identifies and counts eligible closed plans in the current board scope, not just those under the nearest Finished fold; opening or cancelling sends no mutation

#### Scenario: While searching or filtering
- **WHEN** eligible cleanup is available in a search, a filtered scope or Archived plans without a visible Finished fold
- **THEN** the Tidy entry remains reachable in the Plans menu and keeps that scope; a retired search cannot authorize cleanup

#### Scenario: Nothing to tidy
- **WHEN** Tidy opens with no eligible plan
- **THEN** one line states the existing qualified result, no cleanup action is offered and nothing is mutated

#### Scenario: Service without cleanup
- **WHEN** the service does not advertise cleanup
- **THEN** the Tidy entry is absent

#### Scenario: Rail and More
- **WHEN** the rail, plan More or Settings is opened on either surface
- **THEN** there is no bulk cleanup entry; eligible single-plan actions remain available on the plan itself

#### Scenario: Phone width and keyboard
- **WHEN** the board is 390 CSS pixels wide or operated by keyboard
- **THEN** the Plans menu and its Tidy entry are named, reachable outside collapsed rows and at least 44 CSS pixels on a coarse pointer, without horizontal overflow

#### Scenario: Entry name matches the view
- **WHEN** the reader opens the Plans menu in the Current view and then in the Archived view
- **THEN** the entry reads as archiving closed plans in the first, because Tidy acts on finished, cancelled and failed plans, and as permanent deletion in the second, where the panel offers nothing else, in English, Russian and Simplified Chinese
- **AND** in both views the entry's presence depends on the cleanup capability only, never on whether any plan is eligible
- **AND** the panel it opens still states the exact count of closed plans in scope and asks for explicit confirmation before any request

#### Scenario: Focus returns to the menu trigger
- **WHEN** the Tidy panel is cancelled, or a run ends and its deferred focus move to the Tidy control becomes due
- **THEN** focus moves to the Plans menu trigger with the menu closed, under the same deferral and drop rules as before
- **AND** where another requirement of this capability speaks of the Tidy button being absent or reappearing, that means the Tidy entry being unavailable or available again

#### Scenario: OpenSpec stage board or change shown
- **WHEN** the OpenSpec stage board or a change is shown on the board
- **THEN** the Plans menu, and the Tidy entry in it, returns with Back to plans
- **AND** the stage board's heading row keeps no Plans menu trigger
