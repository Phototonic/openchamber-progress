# task-discovery-origin Specification

## Purpose

Record which task led to newly discovered work and preserve that relationship only for the original task lifetimes.

## Requirements

### Requirement: Where work was discovered
The coordinator SHALL be able to record a same-plan discovery relationship between present task lifetimes.

#### Scenario: An origin is removed
- **GIVEN** An origin is removed
- **WHEN** an older writer reintroduces its ID
- **THEN** the replacement does not inherit the retired link.
