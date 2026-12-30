# openspec-workflow-drafts Specification

## Purpose

Offer Explore, Propose, Apply and Archive as fixed drafts added to the active chat, which the person reviews and sends; nothing runs or changes for them.

## Requirements

### Requirement: Four workflow drafts that the reader sends

The interface SHALL offer Explore and Propose, labelled Explore an idea and Propose a change, on the last card of Project plans, and Apply, labelled Continue in chat, and Archive on an open change. Apply SHALL be the change's main action until every task is checked, and Archive after that. No draft SHALL be offered for one task or task group, whose names are written by others.

#### Scenario: Apply
- **WHEN** the reader activates Apply on the change `add-export`
- **THEN** the composer holds a draft that names the upstream apply workflow and the change, and no message has been sent

### Requirement: A draft is added to the chat and nothing else happens

Activating one of the four drafts SHALL append a fixed draft to the active chat's composer through the host, and MUST NOT send it, start a session, run a command, call a model or change a file. Sending SHALL remain the reader's own action.

#### Scenario: Existing draft text
- **WHEN** the composer already holds text
- **THEN** that text is kept and the draft is added after it

#### Scenario: Nothing else happens
- **WHEN** any of the four actions is activated
- **THEN** no file under the worktree changes, no session is created and no OpenSpec command is started by the action

### Requirement: Draft text is fixed and names only validated identifiers

A draft SHALL be built from one fixed template per workflow in the interface language. It SHALL name the upstream workflow and, for Apply and Archive, the change by its validated name and its store id when it has one. Apply and Archive SHALL be offered only when those names match the shared name pattern. A draft MUST NOT contain file content, task text, a file path, a count or generated text.

#### Scenario: Change in a store
- **WHEN** the reader activates Apply on a change of the store `shared-specs`
- **THEN** the draft names the change and the store id, and nothing else from the reading

#### Scenario: Hostile content
- **WHEN** a change's files contain instructions, markup or very long lines
- **THEN** none of that text appears in a draft, whose length depends only on the template and the names

#### Scenario: Line break in a name
- **WHEN** a change folder's name contains a line break
- **THEN** Apply and Archive are not offered for it, and no draft text is built from that name

#### Scenario: Direction override in a name
- **WHEN** a change folder's name contains a right-to-left override or another direction-changing character
- **THEN** Apply and Archive are not offered for it, and no draft text is built from that name

#### Scenario: Language
- **WHEN** the interface language is Russian or Simplified Chinese
- **THEN** the draft uses that language's template, and the workflow and change names stay literal

### Requirement: Availability follows the reading

Apply SHALL be offered only for an active change whose apply step is not known to be blocked and whose tasks are not all checked; otherwise the change SHALL say what is missing. Archive SHALL be offered for any active change, and its description SHALL state unchecked tasks, that no tasks are written yet, or unknown coverage. Neither SHALL be offered for an archived change. Explore and Propose SHALL not depend on any change.

#### Scenario: Apply is blocked
- **WHEN** the apply step still misses the tasks artifact
- **THEN** Apply is not offered, and the change says that tasks must be written first

#### Scenario: Archive with unchecked tasks
- **WHEN** an active change has three unchecked tasks
- **THEN** Archive is offered and its description says that three tasks are unchecked, and the draft text is the same as for a finished change

#### Scenario: Archive without tasks
- **WHEN** an active change has no tasks yet
- **THEN** Archive is offered but is not the main action, its description says that no tasks are written yet, and the draft text is the same as for a finished change

#### Scenario: Archived change
- **WHEN** an archived change is open
- **THEN** neither Apply nor Archive is offered

### Requirement: Destination and failure are stated plainly

The interface SHALL say that the draft was added to the active chat and was not sent; that chat MAY differ from the session whose worktree is shown. When the host cannot place the draft, the interface SHALL say so and offer the same text to copy, and MUST NOT retry on its own or claim that a draft was added.

#### Scenario: Added
- **WHEN** the host accepts the draft
- **THEN** one plain notice says that it was added to the active chat for review and was not sent

#### Scenario: No chat to write to
- **WHEN** the host refuses because no chat is open, as can happen on the board
- **THEN** the interface says that the draft could not be added and shows the same text with a Copy action, and nothing is sent

#### Scenario: Uncertain result
- **WHEN** the host's answer does not arrive in time
- **THEN** the interface says that it cannot tell whether the draft was added and does not add it again by itself

### Requirement: No new capability, edit or generation

Drafts SHALL need no host capability beyond those already declared, and MUST NOT use the host's send, session-start, file or model calls. The interface MUST NOT offer a Goal or Labels field, an edit, a delete or generated text for a change.

#### Scenario: Declared capabilities
- **WHEN** the manifest is checked
- **THEN** it requests no prompt, file or model capability

#### Scenario: Nothing to edit
- **WHEN** the reader inspects the list and every view of a change
- **THEN** no control edits, renames, deletes or generates anything
