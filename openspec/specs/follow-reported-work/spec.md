# follow-reported-work Specification

## Purpose

Keep a reported in-progress task in view while preserving the reader’s control of the map.

## Requirements

### Requirement: Follow reported work
The map SHALL follow a stable visible working target while the reader opts in.

#### Scenario: Two tasks report working
- **GIVEN** Two tasks report working
- **WHEN** the reader pans while reports arrive
- **THEN** follow pauses and keyboard focus stays with the reader.
