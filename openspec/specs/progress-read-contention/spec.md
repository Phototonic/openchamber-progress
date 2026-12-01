# progress-read-contention Specification

## Purpose

Let a side-effect-free progress read recover from brief Store contention without extending its deadline or replaying a mutation.

## Requirements

### Requirement: One bounded retry for a side-effect-free progress read

The guest's side-effect-free Store reads and the companion's report-tool detail read SHALL allow at most one additional attempt for explicit SQLite `busy` while the original reading, authority and time budget are still valid. A second failure SHALL retain the existing busy result and applicable user retry. The service's fixed errors and health readiness semantics SHALL remain intact. An unrelated refusal, transport failure or a write MUST NOT enter the automatic retry path.

#### Scenario: A commit briefly holds the lock
- **WHEN** a list or detail read receives the Store busy refusal and the lock clears before its single retry
- **THEN** the caller receives the normal validated result with the same scope, revision checks and paging semantics as the original read
- **AND** neither attempt changes a report, revision, receipt or journal mode

#### Scenario: Persistent or superseded read
- **WHEN** the lock is still held on the second attempt, the deadline expires, or the user changes session or binding during the wait
- **THEN** there is no automatic third attempt, no stale result in another reading and no empty-success claim; persistent contention remains a retryable busy failure

#### Scenario: A report encounters busy
- **WHEN** a mutation, staged report, handoff, capture or Setup operation encounters contention
- **THEN** the caller does not automatically replay it or repeat a permission prompt
- **AND** a report returning `{"error":"busy"}` is presented as temporary contention, not a receipt, success or proof of data loss; guidance distinguishes checking current progress and a deliberate same-operation retry from sending a new update
