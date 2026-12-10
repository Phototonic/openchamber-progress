## ADDED Requirements

### Requirement: Short status details with conditional caveats

Once configured, Setup's status details SHALL state the store status, the load observation as an observation and that plugin code and the progress service run with the user's full account access, and SHALL link to the setup guide. A lifecycle or reload caveat SHALL appear only in the mode or observation state that needs it. They MUST NOT claim unmanaged runtimes, treat an observation as a heartbeat or present closing the view as stopping capture. Review and confirmation steps SHALL be unchanged.

#### Scenario: Watched managed delivery with a matching observation
- **WHEN** Setup is configured in watched managed-file mode and a matching load observation is recorded
- **THEN** the status details show the store status line, the observation line, the full-access sentence and the guide link, and no further paragraph

#### Scenario: Fallback or unknown delivery mode
- **WHEN** the caller owns `OPENCODE_CONFIG`, or the delivery mode cannot be established
- **THEN** one added line says that stopping or changing capture may need an OpenCode restart, without promising an immediate live stop

#### Scenario: No matching observation
- **WHEN** the expected metadata or a matching load observation is absent, unreadable or differs
- **THEN** the observation line says unknown, not observed or different, and one added line gives the applicable reload or restart caveat without claiming that every session needs or completed a restart
- **AND** the existing differing-bytes warning stays visible and warning-only

#### Scenario: Longer explanations live in the guide
- **WHEN** the status details no longer carry the paragraphs on lifecycle, coverage of external, remote, terminal, isolated and VS Code runtimes, and what an observation does not prove
- **THEN** the setup guide states each of them, and the details say nothing that contradicts it

#### Scenario: Guide link
- **WHEN** the reader activates the link to the setup guide
- **THEN** the guest asks only the host's supported opener to open the fixed published guide address, once for that activation, and makes no request before activation
- **AND** a refusal leaves Setup intact, gives localized feedback and never falls back to direct navigation

#### Scenario: Review and confirmation are unchanged
- **WHEN** Setup is reviewing or asking for confirmation
- **THEN** the consent line, reviewed paths, proposed identities and delivery facts are shown exactly as before

#### Scenario: Narrow and translated
- **WHEN** the status details are read at 390 CSS pixels in English, Russian or Simplified Chinese
- **THEN** every line and the link are readable and operable by keyboard without horizontal overflow
