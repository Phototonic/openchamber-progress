## MODIFIED Requirements

### Requirement: Accessible switch outside plan content

The board SHALL offer the language choice in its Settings menu and the rail in the Settings entry of its More menu, in both places apart from plan actions, opening the existing single-choice list of automatic, English, Русский and 简体中文. The language entry SHALL remain available without a plan, before setup completes and during loading or failure. Work Status SHALL apply the shared choice without its own switch. Language names SHALL remain in their own languages, without flags.

#### Scenario: Extension not yet set up
- **WHEN** the reader opens Settings before setup, through More on the rail or the gear on the board
- **THEN** Language is accessible outside the setup form without requiring a successful progress read

#### Scenario: Empty or unavailable content
- **WHEN** no session is selected, no plans exist or the progress read failed
- **THEN** Language is still offered on the panel through More and on the page through Settings

#### Scenario: Compact view
- **WHEN** Work Status is displayed
- **THEN** it uses the shared interface language without a selector

#### Scenario: Choosing in the menu
- **WHEN** the reader chooses a language by keyboard
- **THEN** the chosen entry shows as selected and keeps focus; an external language update does not dismiss the open list
