# device-remembered-view-state Specification

## Purpose
Remember a small, fixed set of view choices, and what was last read of a project's plan files, on the device, with honest failure when storage is unavailable, and never let a saved choice change reported data or another store or account.

## Requirements

### Requirement: Bounded view states include the quiet-plan filter

The extension SHALL remember hidden Needs you items, board inbox expansion, incomplete-count dismissal and one shared quiet filter on the device. The rail's footer sheets SHALL NOT be restored from storage. Apart from language, planning-tool choices, History review, per-session rail choice, bounded return-summary points and the last readings of plans kept in files, other disclosures, filters, positions, selections and panels SHALL remain unstored. Moving controls MUST NOT rewrite records.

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

### Requirement: Device storage only, with honest failure

These states SHALL be saved only in host device storage, only when the host advertises it, as versioned bounded records. They MUST NOT be saved in instance, server or browser storage. A failed or malformed read SHALL fall back to the defaults without repairing the record, and a failed write MUST NOT be presented as saved.

#### Scenario: Host without device storage
- **WHEN** the host does not advertise device storage
- **THEN** no device request is sent, collapse and dismissal last only for the frame, and Hide is not offered

#### Scenario: Write fails
- **WHEN** saving a hidden item fails
- **THEN** the item is shown again with one plain line and a retry, and it is not reported as hidden

#### Scenario: Malformed record
- **WHEN** a saved record has an unknown version or shape
- **THEN** the defaults apply and the record is not overwritten until the user makes a new choice

#### Scenario: Bounded hidden list
- **WHEN** hidden entries reach their limit, or a complete read shows an entry's task no longer matches
- **THEN** the oldest or stale entries are removed, which can only make an item visible again

### Requirement: Saved view state never changes reported data or other contexts

Saving or reading these states MUST NOT change progress, start a progress read or affect another device. Hidden-item records SHALL be bound to their store, source, plan and task. Other open frames SHALL converge on their next existing refresh, with no cross-frame channel.

#### Scenario: Another store
- **WHEN** the device connects to a different store that has a task with the same plan and task identifiers
- **THEN** that task is not hidden

#### Scenario: Second frame
- **WHEN** an item is hidden on the rail while the board is open
- **THEN** the board reflects it after its next existing refresh, without an extra poll or message

#### Scenario: People sharing a profile
- **WHEN** two people use the same browser profile and installation
- **THEN** they share these states, and the documentation says so rather than promising per-person isolation

### Requirement: Quiet preference failures are honest and isolated

The quiet filter SHALL reuse host device-storage gating and existing refresh ownership, with no browser/server fallback or new polling. Failed reads SHALL use the enabled default with an explanation and without repairing storage; failed writes SHALL retain the confirmed choice or loaded default and report failure. Unsupported hosts SHALL permit frame-local filtering with an explicit persistence limitation. Older frames MUST NOT lose established view preferences because of the new record.

#### Scenario: Save and converge
- **WHEN** the person disables the filter on the rail and the save succeeds
- **THEN** a reload restores it and the board observes it through the next existing preference refresh
- **AND** no progress write occurs

#### Scenario: Unavailable storage
- **WHEN** device storage is unsupported, malformed or fails
- **THEN** the view states the limitation, never claims an unsaved choice was remembered, and follows the specified safe fallback

#### Scenario: Mixed guest versions
- **WHEN** an older frame reads its original view-state record after the filter was saved
- **THEN** its Needs you and incomplete-count preferences remain valid and unchanged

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

### Requirement: Last readings of plans kept in files

For plans that planning tools keep in files the extension SHALL compare an accepted reading with an earlier one on the same device, and SHALL say how many tasks more are done since the time of that earlier reading, never as the time of the work. Only reading an open plan SHALL move what is compared. Nothing SHALL be said when either reading is incomplete or has a task whose progress is not tracked. This MUST NOT change recorded progress or add a read of the project's files.

#### Scenario: Return on another day
- **WHEN** two tasks of a plan were done since the person last had it open on this device, and Project plans is opened after a reload
- **THEN** the plan's card, its header and its Map and List say that two more are done, since the time of that earlier reading, and mark those two tasks
- **AND** the marks are gone at the visit after this one if nothing more was done

#### Scenario: First visit
- **WHEN** nothing of a plan was read on this device before
- **THEN** no number, dot or sentence about earlier readings is shown

#### Scenario: Looking at the list
- **WHEN** the list is read again or a card's small map is read, and the plan is not opened
- **THEN** what the plan is compared with stays as it was

### Requirement: Record of the last readings

The extension SHALL keep the last readings in at most one device record of at most 120 plans and 32 KiB, which holds only scrambled identifiers, counts and times. The record MUST NOT hold a title, path, name or other readable text, and MUST NOT need a new permission.

#### Scenario: Another account or folder
- **WHEN** another account, or a plan with the same path in another folder, is read
- **THEN** nothing that was kept for the first is compared or shown

#### Scenario: Storage missing, refused or malformed
- **WHEN** device storage is not advertised, a read or write fails, or the record has an unknown version or shape
- **THEN** the comparison works from the frame's memory alone, a record that could not be read is not written over, and nothing claims that anything was saved

#### Scenario: Limits
- **WHEN** the record would exceed its limits, or a plan was not opened for 90 days
- **THEN** the oldest plans lose their tasks first and then their place, and the unused plan is no longer compared and is left out of the next write
