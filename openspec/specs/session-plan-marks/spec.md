# session-plan-marks Specification

## Purpose

Show the most urgent reported plan state on its verified session's sidebar row using bounded, permission-gated marks that last only while the service runs.

## Requirements

### Requirement: Mark the session's most urgent reported plan

The service SHALL publish at most one host mark for the verified owning session of eligible active plans. Among eligible plans the first supported state SHALL win: a current main-session decision or review request that qualifies for Needs you, then a plan whose remaining actionable tasks are all explicitly blocked, then in progress. Quiet, archived, finished, failed and cancelled plans MUST NOT supply a mark. The service SHALL NOT interpret a host wait or turn outcome as plan state.

#### Scenario: Multiple plans and a native badge
- **WHEN** one session owns a recent in-progress plan, a blocked plan and a plan needing a decision
- **THEN** one icon identifies the decision, then the blocked plan once the decision plan closes, then progress when the blocked plan closes
- **AND** a native permission, question, page wait or failed turn without an eligible reported plan never creates a Progress mark

#### Scenario: Eligibility changes
- **WHEN** the only plan becomes quiet at seven elapsed days, closes, is archived or is deleted
- **THEN** the service removes the mark on reconciliation, even when a device chooses to show quiet plans
- **AND** a recent report on an eligible plan can restore it; uncertain or foreign source identity cannot

#### Scenario: Host rendering
- **WHEN** the host displays the mark on a session row
- **THEN** it is a single host-rendered 12 px icon using one of the five host tones, with short plain plan-state text or done/total in its tooltip, not printed on the row
- **AND** host-supported activation opens the Progress panel for that session, without a custom destination or another grant

### Requirement: Bounded on-demand service marks and approval

The existing service SHALL use `contributes.marks`, not `keepRunning` or a schedule. Marks SHALL follow committed Store changes across processes, without a visible guest or per-row polling. Work and state SHALL be bounded even on wake and respect `SERVICE_MARKS_MAX` and `SERVICE_MARK_RATE_MAX`. Denial or throttling MUST NOT change progress or cause unbounded replay.

#### Scenario: Upgrade with previous grants
- **WHEN** an approved prior release is updated on the minimum host
- **THEN** the user sees one release-wide permission review including the sidebar marks line; old approval alone does not authorize marks
- **AND** deferral leaves the widened extension unapproved rather than restoring the old files; after approval the existing companion and selected store remain the reporting path

#### Scenario: Service idle stop, restart and changed source
- **WHEN** no view is open and the running service observes another process's committed report
- **THEN** it updates the eligible session without a sidebar read or per-session poll
- **AND** on ordinary idle stop its marks disappear; on the next normal wake only freshly verified current targets are published, never an old source's targets

#### Scenario: More targets than the host can display
- **WHEN** the verified plans span more target sessions than the cap, or state changes faster than the host accepts writes
- **THEN** a bounded, deterministic selection prioritizes urgent plan states within admitted coverage; repeated identical state does not consume the change budget
- **AND** obsolete entries are cleared, stale changes coalesce and failures leave ordinary reports and views usable
