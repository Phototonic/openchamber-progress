## ADDED Requirements

### Requirement: Where work was discovered
The coordinator SHALL be able to record a same-plan discovery relationship between present task lifetimes.

#### Scenario: An origin is removed
- **GIVEN** An origin is removed
- **WHEN** an older writer reintroduces its ID
- **THEN** the replacement does not inherit the retired link.
