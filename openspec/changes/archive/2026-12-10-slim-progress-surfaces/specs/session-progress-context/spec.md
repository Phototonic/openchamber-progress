## MODIFIED Requirements

### Requirement: Explicit empty and multiple-plan handling

The action SHALL reuse existing panel plan selection within the validated source/session result, including a valid saved choice and the normal automatic selection rule. Multiple plans SHALL remain individually selectable and visibly scoped. The picker SHALL show the shown plan's title and state its position among them in its accessible name and options. Failed or incomplete reads SHALL NOT be presented as an authoritative empty or complete result.

#### Scenario: Multiple reported plans
- **WHEN** the target has several eligible plans
- **THEN** the existing picker shows the selected plan's title, lists every eligible plan and states the shown plan's position to assistive technology, without a separate chosen-or-automatic note or a second title line
- **AND** no combined synthetic plan or cross-source fallback is created

#### Scenario: No plans or incomplete read
- **WHEN** a complete validated result is empty
- **THEN** the panel explains that the session has no plan yet
- **AND** a failed read instead explains itself, and a capped read marks its counts as possibly incomplete, rather than claiming no plans

### Requirement: Main-session links beside the selected plan

The board and rail SHALL show the selected plan’s verified main-session links as compact, read-only header chips whose group and chips name the host as their source to assistive technology; no visible label is required. They MUST NOT infer numbers or resource state. Only explicit activation of a validated address may invoke the supported host opener. Discovering and presenting links SHALL use existing session snapshots, without a new permission or network call.

#### Scenario: A linked issue and change
- **WHEN** the selected plan’s verified main session supplies an issue and a change with web addresses
- **THEN** its board and rail header show their literal titles without changing the report or implying the change shipped
- **AND** the chip group's accessible name says the links come from the host, and each chip keeps its host-given kind and full title in its accessible name and tooltip
- **AND** when the snapshot contains no usable links, neither surface shows a chip group, placeholder or notice

#### Scenario: The visible chat is not the owner
- **WHEN** a board selection or a rail plan reached through a contributing session belongs to a different main session than the current chat
- **THEN** only the selected plan’s verified main-session links can appear in the header, never a union of participant or visible-chat links
- **AND** without an unambiguous current match in the verified source there are no header chips, even for a same-spelled session identifier

#### Scenario: The host changes the links or the reading changes
- **WHEN** a current session snapshot replaces or removes a link without a new report, or the reader switches to a plan, source or account without matching links
- **THEN** the header reflects the new context and no previous chip remains actionable for it

#### Scenario: The reader opens a linked resource
- **WHEN** the reader explicitly activates an admitted chip by pointer or keyboard
- **THEN** the guest asks only OpenChamber’s supported opener to open that validated HTTP(S) address, once for that activation
- **AND** a refusal leaves the plan intact, gives localized feedback and never falls back to direct navigation or a network request

#### Scenario: Links in a narrow rail
- **WHEN** there are several links or a long title on a narrow rail
- **THEN** the chips, the state label, the whole-plan count and plan actions remain legible and keyboard-accessible in the existing host theme, without whole-frame horizontal scrolling or a new card, banner or multi-line notice
- **AND** if more links are known than represented, the compact qualification does not claim an exact total
