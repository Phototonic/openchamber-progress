## MODIFIED Requirements

### Requirement: Bounded view states include the quiet-plan filter

The extension SHALL remember hidden Needs you items, rail/board inbox expansion, incomplete-count dismissal and one shared quiet filter on the device. Board expansion applies to the relocated inbox. Apart from language, History review, per-session rail choice and bounded return-summary points, other disclosures, filters, positions, selections and panels SHALL remain unstored. Moving controls MUST NOT rewrite records.

#### Scenario: Reload
- **WHEN** the person reloads after successfully saving inbox expansion, hiding an item, dismissing the indicator and choosing a quiet filter
- **THEN** the saved states are respected in their existing scopes, including board expansion at its new location

#### Scenario: Defaults
- **WHEN** no state is saved
- **THEN** Needs you starts collapsed on the rail and at the board's top-bar count, nothing is hidden, the indicator shows when needed and quiet plans are hidden until the reader changes the filter

#### Scenario: Other reading state
- **WHEN** the reader changes a map filter or viewport, scrolls a list or document, or opens an item, then reloads
- **THEN** none of those reading positions, filters or opened items is restored from storage

#### Scenario: Quiet filter only lasts in this view
- **WHEN** the host does not support device storage
- **THEN** the quiet switch remains reversible in the current frame, and its tooltip and accessible description explain the choice is temporary without an extra line of copy

## ADDED Requirements

### Requirement: Seen summary does not mean reviewed plan

Return-summary revisions SHALL use separate host device points partitioned by account, installation, Store, binding and plan. After initialization, only trusted activation opening current details SHALL advance the displayed targets. Mount, repaint, visibility and dwell MUST NOT acknowledge changes. Summary points MUST NOT acknowledge newer revisions, mark History reviewed or modify progress.

#### Scenario: Another frame or newer report
- **WHEN** rail details for revision four open while Work Status is mounted and a fifth revision is reported before the point is saved
- **THEN** only revision four is acknowledged; the second surface converges on its existing refresh and a later fifth revision remains comparable
- **AND** a newer saved point is never rewound and the board's Mark reviewed action retains its separate meaning

#### Scenario: A failed write or unsupported storage
- **WHEN** a point cannot be read or saved, or device storage is not advertised
- **THEN** the guest does not claim a durable acknowledgement, overwrite a malformed point or fall back to instance, server or browser storage
- **AND** another binding or a same-ID plan from another source cannot inherit the point
