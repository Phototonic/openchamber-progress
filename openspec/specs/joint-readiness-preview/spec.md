# joint-readiness-preview Specification

## Purpose

Preview which tasks could start after several local prerequisites finish together.

## Requirements

### Requirement: Joint completion preview
The reader SHALL be able to preview newly ready dependants assuming completion of several selected local unfinished tasks.

#### Scenario: Two tasks jointly gate deployment
- **GIVEN** Two tasks jointly gate deployment
- **WHEN** the reader selects both
- **THEN** deployment appears only when all other prerequisites and its own status permit it.
