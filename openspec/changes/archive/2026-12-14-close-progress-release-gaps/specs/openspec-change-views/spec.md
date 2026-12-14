## ADDED Requirements

### Requirement: The route line explains version problems

The stage board and change SHALL distinguish a failed version check, an untested release and a version mismatch in the existing localized route line. Only a validated plain version may be displayed. No command output, file path or unproven cause SHALL appear.

#### Scenario: Version check failed
- **WHEN** files are shown after a failed version check
- **THEN** the reader sees that standard files were read directly, why the check failed and that the reading is incomplete
- **AND** Refresh stays available and a successful command reading replaces the stale explanation

#### Scenario: Version known before or after launch
- **WHEN** the manifest or the version report identifies an untested plain version
- **THEN** the explanation includes that version, without starting an already refused installation

#### Scenario: Mismatch or missing number
- **WHEN** a tested version disagrees with the manifest or an older service cannot supply a version with its refusal
- **THEN** the reader sees the applicable reason without a fabricated version or an assertion that a tested release is untested
