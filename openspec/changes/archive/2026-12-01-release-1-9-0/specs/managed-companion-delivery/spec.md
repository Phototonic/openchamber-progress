## MODIFIED Requirements

### Requirement: Approved managed plugin delivery

The extension SHALL declare the existing companion directory through `contributes.opencodePlugin`. It SHALL require OpenChamber `>=2.8.2`, pin `@openchamber/sdk` to 2.8.2 and retain plugin-delivered skill/guidance. Capture MUST NOT require a new permanent global plugin, global configuration edit, consumer build or dependency download.

#### Scenario: Supported fresh install
- **WHEN** a user installs the distribution on a fresh supported managed host and approves the requested grants
- **THEN** OpenChamber delivers the shipped companion folder to its managed OpenCode
- **AND** after explicit valid store configuration, a new eligible session can report through the unchanged tool and the rail, Work Status and board display that reported progress

#### Scenario: Approval denied or host too old
- **WHEN** approval is withheld, host policy disallows delivery, or the host is below 2.8.2
- **THEN** no global-plugin fallback or authority bypass occurs
- **AND** a below-floor host refuses installation with its normal host-version feedback

### Requirement: Distribution and behavioral evidence

Folder, ZIP and Git distributions SHALL include the declared resolvable plugin directory and matching regenerated entries in package/parity checks. Updated README and setup/contracts/backend/UI/compatibility guides SHALL ship with implementation. Managed configuration/migration and reporting-health controls SHALL retain the existing localized accessibility behavior. Acceptance SHALL include real disposable-host/browser journeys and a resolved independent trust-boundary review.

#### Scenario: Built distribution acceptance
- **WHEN** the accepted built candidate is installed on an isolated minimum supported host with credential-free local scripted reporting
- **THEN** approval, reporting in all three views, lifecycle, legacy migration, retained history and below-floor installer refusal have behavioral evidence
- **AND** screenshots and diagnostics use synthetic content, with unavailable platform coverage explicitly identified rather than certified
