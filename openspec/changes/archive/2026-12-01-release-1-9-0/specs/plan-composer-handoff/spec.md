## MODIFIED Requirements

### Requirement: Additive compatibility and installable output

The service SHALL retain protocol/schema 2 and advertise `planComposerHandoff:1`. Consumers SHALL not treat missing capability as empty progress. Installation SHALL succeed at the distribution's declared OpenChamber minimum and fail below it with the host's normal version message. Distribution SHALL include built background and affected regenerated outputs in parity/package checks, without migrations or new runtime dependencies for composer handoff.

#### Scenario: Host below the release floor
- **WHEN** installation of the candidate is attempted on a host below its declared minimum
- **THEN** the host refuses installation with its normal version message rather than installing with omitted contributions

#### Scenario: Unsupported service on a supported host
- **WHEN** a background action on a supported host encounters a service without the capability
- **THEN** it gives a plain unavailable result rather than calling unsupported summary behavior

#### Scenario: Packaged background action
- **WHEN** a clean folder or ZIP distribution is installed in an isolated minimum supported host
- **THEN** installation succeeds and both session actions load the shipped classic background script without a build or dependency download
- **AND** the action frame ends after execution while the user's draft remains editable and unsent
