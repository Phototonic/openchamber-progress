# task-assignment-state Specification

## Purpose

Show the agent and session state supported by a verified task assignment.

## Requirements

### Requirement: Verified assignment state
Map and List SHALL show agent and coarse host state only for a current verified assignment.

#### Scenario: A linked observer exists without delegation provenance
- **GIVEN** A linked observer exists without delegation provenance
- **WHEN** the reader opens the task
- **THEN** the assignment line is absent.
