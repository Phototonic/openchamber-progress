## ADDED Requirements

### Requirement: Find text within the open saved document

On the rail and fullscreen board, the Document header SHALL offer a compact Find icon and field usable with keyboard or touch. Find SHALL count and highlight matches in the displayed body, distinguish the active occurrence and provide Previous and Next in reading order. Ctrl+F and Cmd+F SHALL focus the field only when the reader has focus.

#### Scenario: A passage repeated in Markdown
- **WHEN** the saved Markdown contains `Review the **draft**` and later `Review the draft`, and the reader finds `review the draft`
- **THEN** two visible-text matches are counted and highlighted, including the one spanning inline formatting
- **AND** Next and Previous disclose the appropriate occurrence and wrap at either end without opening a link or moving keyboard focus out of Find

#### Scenario: Literal text and the Markdown fallback
- **WHEN** a reader searches for literal punctuation in a non-Markdown capture or in a complex Markdown capture displayed as plain text
- **THEN** occurrences in the whole displayed capture are counted and reachable, including near its end
- **AND** there is no regex interpretation, partial total presented as complete, or change to the saved text

#### Scenario: Search boundary
- **WHEN** text occurs only in a Markdown link destination, capture warning, board comparison or a different plan
- **THEN** it does not contribute a match in the open formatted body; a query matching nothing shows zero
- **AND** clearing the field shows zero with no active match or available step and leaves the document readable

#### Scenario: No ready body
- **WHEN** the read is pending, failed or lacks captured text
- **THEN** the existing read state remains visible and is not represented as a completed search with zero results

#### Scenario: Keyboard and touch
- **WHEN** a reader opens Find by its icon on a phone or by the platform shortcut in a focused Document reader on desktop
- **THEN** the field, count and both navigation controls are accessible without horizontal page scrolling, and the document keeps its capture qualifications
- **AND** Escape from Find closes it before leaving Document; using the same shortcut in the board’s plan list does not focus Document Find

#### Scenario: Repaint or a new reading
- **WHEN** the same ready capture repaints while the user types or is reading a later match
- **THEN** the query and current occurrence remain usable without losing input focus or moving the document on an unrelated repaint
- **AND** leaving the view, switching plans or replacing the capture does not carry that search into another reading

#### Scenario: Read-only capture
- **WHEN** Find runs on a retained earlier capture containing markup, images or links
- **THEN** the user searches that capture, its qualification remains visible, and no markup becomes active, resource is loaded, link is opened, file is read or progress is changed by Find
