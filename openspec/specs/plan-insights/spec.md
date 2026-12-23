# plan-insights Specification

## Purpose

Compare closed plans using reported durations and show the coverage of each measurement.

## Requirements

### Requirement: Insights for closed plans
The board SHALL show bounded retrospective figures from recorded facts with explicit coverage.

#### Scenario: Duration evidence is incomplete
- **GIVEN** Duration evidence is incomplete
- **WHEN** the reader inspects closed plans
- **THEN** unknown intervals are distinguished from zero.

#### Scenario: Leave Insights
- **WHEN** the reader chooses Back to plans on the Insights page
- **THEN** the plans are shown as they were left, with the focus on the Plans menu
