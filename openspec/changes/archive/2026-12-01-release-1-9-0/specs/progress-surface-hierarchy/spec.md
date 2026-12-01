## ADDED Requirements

### Requirement: One cross-plan return summary in the rail and Work Status

Rail and Work Status SHALL show one selectable line of witnessed digest transitions across their scoped plans since the summary's seen points. With no changes they SHALL show no summary. Counts SHALL qualify partial coverage and describe transitions, not distinct tasks. The line and details SHALL use the effective language, host theme and accessible keyboard/touch controls.

#### Scenario: Two changed plans
- **WHEN** one scoped plan records two completions and another one new blocker since their displayed baselines
- **THEN** the line communicates two completions and one new blocker, neither counts a transition in another scope, and activating it opens details identifying the contributing plans
- **AND** after the reader sees those details the line clears for those displayed targets in both views on that device; later changes still appear

#### Scenario: Nothing yet, nothing new, or unknown coverage
- **WHEN** a plan has neither a usable prior point nor an observed interval, or all comparable intervals contain no highlights
- **THEN** there is no invented change from revision zero and no summary for an empty comparison
- **AND** missing, partial, unsupported or failed data never produce an exact zero or false all-clear; existing error and recovery controls remain usable

#### Scenario: Frequent refresh or a change of reading
- **WHEN** unchanged revisions repaint, the rail is parked, or a delayed digest returns after a switch of scope, binding, cleanup generation or account
- **THEN** no repaint acknowledges a summary, no late result paints the new reading, and no unchanged poll repeats a full digest traversal
- **AND** a large or partially loaded library has finite read/work limits and excluded plans are not marked seen

## MODIFIED Requirements

### Requirement: Compact Work Status

Work Status SHALL lead with the featured plan's state and count, bar and accessible summary. Keep title/picker, optional activity, qualification and Open progress within five normal rows; only a return summary may add one line. The card SHALL fit the host height cap and retain read-error recovery. Do not add a state-word row, chips, focus/current-task lines, sub-agent rows or a more-plans line.

#### Scenario: Active plan
- **WHEN** the featured plan is active with two running sub-agents and one Needs you item in the selected session's plans
- **THEN** the activity line states two running and one needing the user, each part only when nonzero

#### Scenario: Sub-agent waiting for the user
- **WHEN** the host shows a sub-agent session waiting on a question or permission
- **THEN** the activity line states it as a sub-agent waiting for the user, apart from the Needs you count

#### Scenario: Stale only when stale
- **WHEN** an active plan's last report is more than one hour old
- **THEN** the qualification line states the age of the last update
- **AND** a fresher plan shows no time, and a failed read shows its own undismissable line with a retry

#### Scenario: Recording off or plan closed
- **WHEN** recording is off, or the featured plan is finished, cancelled or failed
- **THEN** the recording-off qualification remains when applicable; the closed plan’s outcome is the leading word, not repeated on the activity line

#### Scenario: Possibly incomplete counts
- **WHEN** a sub-agent or Needs you count may be low
- **THEN** a positive number carries a plus mark and no indicator line is added; an incomplete zero shows no number

#### Scenario: Narrow and translated
- **WHEN** the card is 190 CSS pixels wide in English, Russian or Simplified Chinese
- **THEN** the state, optional summary and count remain readable without horizontal overflow, numeric fractions stay unbroken, zero-total prose can wrap and content height does not exceed the host's 480 pixel section maximum

#### Scenario: Open from the count
- **WHEN** the user selects the Needs you count or Open progress
- **THEN** the rail opens with no task payload and no host-session change, and the rail's Needs you shows in its saved state
