## MODIFIED Requirements

### Requirement: Declarative report identification

On a supporting host, the enabled and approved extension SHALL contribute a recognizable checklist icon and the neutral title **Agent progress report** for the exact native tool name `agent_progress_report`. The contribution SHALL add no permission, executable presentation surface or reporting authority.

#### Scenario: Report operations in a real chat
- **WHEN** actual `start`, `change`, `revise` and `finish` calls appear in an isolated chat on the supported minimum host
- **THEN** their rows use the report title and checklist icon
- **AND** the operation's output remains available as literal text
- **AND** a finish request is not labelled verified completion

#### Scenario: Different or unavailable tool
- **WHEN** the host renders a different tool, or the extension is inactive
- **THEN** this contribution does not supply its presentation or enable reporting

### Requirement: Additive compatibility

Report presentation SHALL work at the declared distribution floor without requiring any permission or unrelated contribution of its own. A host without an applied presentation rule SHALL retain its existing tool rendering rather than require a new extension runtime. Older-parser tolerance SHALL NOT be described as installation support below the declared floor.

#### Scenario: Packaged candidate
- **WHEN** the current extension is assembled for folder or ZIP delivery
- **THEN** its manifest preserves the tools entry and existing contributions without a consumer build

#### Scenario: Older host
- **WHEN** a host below the declared floor attempts to install the candidate
- **THEN** the existing version gate remains in force
- **AND** report presentation neither lowers that floor nor promises rich rendering on the older host
