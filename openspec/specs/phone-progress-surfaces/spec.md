# phone-progress-surfaces Specification

## Purpose
Make the rail, board and dependency map usable on phone-sized touch surfaces while preserving context, accessibility and security, and distinguishing emulation from physical-device acceptance.

## Requirements

### Requirement: Phone entry surfaces and explicit acceptance limits

Panel and page mobile contributions SHALL expose the rail and board on supported authenticated host routes for 1.4.0 by owner decision. Physical-phone acceptance SHALL run on the live release, with a hotfix if needed. This replaces the pre-release physical-phone gate. Browser emulation MUST NOT be described as physical-device acceptance. Existing Work Status, tool rows, mentions, sidebar marks and background actions SHALL be checked and documented separately from opted-in surfaces.

#### Scenario: Phone user opens progress
- **WHEN** the opted-in panel is opened through the phone workspace, plus menu, Work Status or supported session action
- **THEN** a discoverable readable progress view opens without a surface-unavailable error
- **AND** the opted-in page is available through More with the host's full-screen back navigation

#### Scenario: Physical acceptance follows release
- **WHEN** the owner ships the mobile-enabled rail and board for 1.4.0 with only desktop narrow-width or touch-emulation evidence
- **THEN** that evidence remains supporting evidence, not physical-phone acceptance
- **AND** documentation identifies physical-phone acceptance as pending on the live release, with a hotfix if needed for a failed configuration
- **AND** a later physical-device failure is recorded honestly and the affected mobile contribution can be withdrawn through a matched manifest/distribution update

### Requirement: Usable phone layout and interaction

Phone panel/page layouts SHALL provide readable task, board, map and plan controls around 390 CSS pixels, with coarse-pointer targets, safe-area/keyboard accommodation and non-hover navigation. Essential actions MUST NOT depend solely on long-press. Optional device metadata SHALL affect presentation only.

#### Scenario: Touch navigation and device changes
- **WHEN** the user selects plans/tasks, inspects dependencies, opens/closes sheets and rotates or opens the keyboard
- **THEN** content and essential controls remain reachable with meaningful focus/selection
- **AND** list access and labelled tap actions remain available without hover or long-press

#### Scenario: Device metadata absent
- **WHEN** the host omits optional device metadata
- **THEN** responsive layout and existing desktop/keyboard behavior remain usable without a fabricated phone identity

### Requirement: Preserved phone context and security

Phone reads SHALL retain the existing source/account/runtime/session retirement and action-pin rules. Reconnect or host/session switches MUST NOT paint retired context as current. No mobile feature SHALL weaken authentication, permission or reporting authority boundaries.

#### Scenario: Switch during delayed read
- **WHEN** the host or verified source changes while a phone read is outstanding
- **THEN** the old reply is discarded and the new context is verified or shown unavailable

#### Scenario: Retained session action after reset
- **WHEN** the host replays the same session item after Show current session
- **THEN** the existing frame-local reset contract remains in force
- **AND** the actual phone limitation and tested versions are documented without a visibility-based workaround

### Requirement: Simple-by-default surfaces at phone width

At about 390 CSS pixels, board and rail SHALL remain one column. Board controls reflow above its plan chooser; the rail retains the chooser and keeps Needs you and sub-agents in its footer bar. Both SHALL keep one view group, plan actions, sub-agents and incomplete-count indicator reachable. The view group and map tools MAY occupy separate rows.

#### Scenario: Map on a phone
- **WHEN** a plan with prerequisites opens on a phone-width rail
- **THEN** Map is the first reading under the header, progress and view controls, with its frame no taller than 56% of the visible height or 480 CSS pixels and zoom, Fit and help reachable by tap
- **AND** the page scrolls normally outside the map

#### Scenario: More, Tidy and the indicator
- **WHEN** the reader uses More, the board's Settings, the Plans menu's Tidy entry, Undo or the incomplete-count indicator
- **THEN** essential controls remain reachable around the keyboard and insets; panels retain Back and appropriate focus return

#### Scenario: Narrow board
- **WHEN** the board falls below the existing 820 CSS pixel browse breakpoint
- **THEN** browse rows give way to the plan chooser, while search, Filters with Hide quiet plans, the Needs you entry, Settings and the Plans menu with Select plans and the Tidy entry remain reachable when applicable

#### Scenario: Wrapped header lines
- **WHEN** a header's metadata or chips wrap onto another line at phone width
- **THEN** no line starts or ends with a separator mark, and the footer bar's entries stay on one line or wrap as whole entries

#### Scenario: Emulation is not device acceptance
- **WHEN** these layouts are verified in an emulated narrow touch browser
- **THEN** the evidence is recorded as emulation, not physical-device acceptance

### Requirement: Touch targets at phone width

New coarse-pointer targets SHALL be at least 44 CSS pixels and require no hover or long press, except the lanes of the strip under the map, which MAY be 28 CSS pixels high because each task can also be chosen on its card; no warning SHALL exist only in a tooltip.

#### Scenario: Needs you and its actions
- **WHEN** the reader opens the board count or the rail's Needs you footer entry in English, Russian or Simplified Chinese
- **THEN** items, scope choice and the answer field, its button and Hide are operable by tap and keyboard with visible focus and no whole-page horizontal overflow
- **AND** while the answer field has focus, the whole field and its button stay visible above the on-screen keyboard; where they do not fit, the last line of the text and the top of the button do

### Requirement: Workspace panel top spacing

The phone workspace panel SHALL clear its own viewport’s top safe area and retain its ordinary 14 CSS pixels of top padding without adding the mobile shell’s inset below the host tab strip.

#### Scenario: Open a plan below the phone tabs

- **WHEN** the host places the panel below its tab strip and reports either a zero or a nonzero outer top inset
- **THEN** the first action row, plan title and map occupy the same positions relative to the panel viewport for the same plan and viewport safe area

#### Scenario: Open the full-page board

- **WHEN** the phone opens the separate board page with a nonzero reported top inset
- **THEN** the board continues to clear the reported inset and respects its keyboard and bottom clearance
