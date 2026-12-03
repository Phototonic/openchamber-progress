# task-report-history Specification

## Purpose

Trace reports, status changes and blocker evidence for one task within its recorded lifetime.

## Requirements

### Requirement: History of one task
The reader SHALL be able to inspect paged reports and transitions for the selected task lifetime.

#### Scenario: A task ID is reused
- **GIVEN** A task ID is reused
- **WHEN** the reader inspects the replacement
- **THEN** events for the earlier lifetime are excluded.
