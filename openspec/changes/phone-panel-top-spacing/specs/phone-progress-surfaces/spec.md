## ADDED Requirements

### Requirement: Workspace panel top spacing

The phone workspace panel SHALL clear its own viewport’s top safe area and retain its ordinary 14 CSS pixels of top padding without adding the mobile shell’s inset below the host tab strip.

#### Scenario: Open a plan below the phone tabs

- **WHEN** the host places the panel below its tab strip and reports either a zero or a nonzero outer top inset
- **THEN** the first action row, plan title and map occupy the same positions relative to the panel viewport for the same plan and viewport safe area

#### Scenario: Open the full-page board

- **WHEN** the phone opens the separate board page with a nonzero reported top inset
- **THEN** the board continues to clear the reported inset and respects its keyboard and bottom clearance
