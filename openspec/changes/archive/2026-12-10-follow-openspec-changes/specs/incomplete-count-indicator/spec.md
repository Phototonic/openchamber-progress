## MODIFIED Requirements

### Requirement: One calm indicator for possibly incomplete counts

When any count on the rail or board may be low, the surface SHALL show exactly one neutral indicator, last in its content, with one sentence. It SHALL replace the Partial cue and every coverage, truncation, traversal, history-partial, not-checked and not-loaded notice. It MUST NOT use warning colour and MUST NOT state limit numbers. While an OpenSpec stage board or change is shown, it SHALL be absent, except beside an incomplete zero count in the rail footer or the board's top bar.

#### Scenario: Several reasons at once
- **WHEN** older history is partly loaded, the host lists more sub-agents than are checked and some plans are unchecked
- **THEN** one indicator appears with one sentence, not one notice per reason

#### Scenario: Nothing incomplete
- **WHEN** every count on the surface is complete
- **THEN** no indicator is shown

#### Scenario: Expanded
- **WHEN** the user expands the indicator
- **THEN** one further sentence appears, with Load more when more can be loaded
- **AND** Load more requests one further bounded read and reports a failure in one line with a retry

#### Scenario: Screen reader
- **WHEN** the indicator appears or its expanded state changes
- **THEN** it is exposed as a named, expandable control, and its appearance is announced politely at most once per refresh

#### Scenario: OpenSpec stage board or change shown
- **WHEN** the reader opens the OpenSpec stage board or a change, on the rail or the board, while a count read for plans may be low
- **THEN** no indicator is shown with it, and every count still shown that may be low keeps its plus mark
- **AND** a possibly low count of the change itself carries the plus mark, with its reason stated on the change's row or route line
- **AND** the indicator is shown again under its existing rules, dismissal included, when the reader returns to plans

#### Scenario: Incomplete zero while OpenSpec is shown
- **WHEN** the OpenSpec stage board or a change is shown and the rail footer or the board's top bar holds an incomplete zero count
- **THEN** that count shows no number and the indicator is still shown there, so the zero is never read as nothing waiting
