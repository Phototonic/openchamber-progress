## ADDED Requirements

### Requirement: Readable rail quantities and session references

The interface SHALL format each quantity in a compound sub-agent entry according to the effective language, retain lower-bound marks and avoid treating a lower bound as an exact singular. Russian session references SHALL use one grammatically appropriate fallback for an untitled session in both short and older phrases. Literal titles and identifying suffixes MUST NOT be translated or rewritten.

#### Scenario: Several Russian counts
- **WHEN** the first quantity is a lower bound of one and a later quantity is in the thousands
- **THEN** the first conveys uncertainty naturally and the later quantity uses Russian digit grouping, with no change to the underlying counts

#### Scenario: Reporter without a title
- **WHEN** a Russian reporter or attribution phrase names an untitled session
- **THEN** the session noun occurs once for that reference, in the case the phrase requires, followed by the identifying suffix

### Requirement: Narrow reading labels stay intelligible

The shared view control SHALL keep each label intact at supported narrow widths, selected or not. Reporter lines SHALL wrap before a short session name that fits as a unit, allowing longer names to reflow without clipping or widening the page.

#### Scenario: Russian document control
- **WHEN** the Document view is selected at 320 CSS pixels in Russian on a plan or change
- **THEN** the label occupies one line without overlap or truncation, and all four choices remain operable

#### Scenario: Two-word title
- **WHEN** a reporter line at 390 CSS pixels has room for only the first word of the title "Helper session" at the end of its line
- **THEN** the title moves intact to the next line and its accessible text is preserved
