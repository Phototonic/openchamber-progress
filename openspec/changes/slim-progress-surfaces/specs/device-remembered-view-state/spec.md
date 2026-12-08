## MODIFIED Requirements

### Requirement: Bounded view states include the quiet-plan filter

The extension SHALL remember hidden Needs you items, board inbox expansion, incomplete-count dismissal and one shared quiet filter on the device. The rail's footer sheets SHALL NOT be restored from storage. Apart from language, History review, per-session rail choice and bounded return-summary points, other disclosures, filters, positions, selections and panels SHALL remain unstored. Moving controls MUST NOT rewrite records.

#### Scenario: Reload
- **WHEN** the person reloads after successfully saving board inbox expansion, hiding an item, dismissing the indicator and choosing a quiet filter
- **THEN** the saved states are respected in their existing scopes, including board expansion at its location

#### Scenario: Defaults
- **WHEN** no state is saved
- **THEN** Needs you starts collapsed at the board's top-bar count and closed in the rail footer, nothing is hidden, the indicator shows when needed and quiet plans are hidden until the reader changes the filter

#### Scenario: Other reading state
- **WHEN** the reader changes a map filter or viewport, scrolls a list or document, opens an item or opens a rail sheet, then reloads
- **THEN** none of those reading positions, filters, opened items or sheets is restored from storage

#### Scenario: Quiet filter only lasts in this view
- **WHEN** the host does not support device storage
- **THEN** the quiet choice remains reversible in the current frame, in rail More and in the board's Filters, and its tooltip and accessible description explain the choice is temporary without an extra line of copy

#### Scenario: Earlier saved rail expansion
- **WHEN** a device holds a rail expansion value saved by an earlier version
- **THEN** the rail footer starts closed, the stored value is not rewritten or deleted, and an earlier version reading the same storage still finds it
