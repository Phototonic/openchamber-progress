## MODIFIED Requirements

### Requirement: Source-wide reported attention

The inbox SHALL enumerate each explicitly blocked task once across active visible plans of the verified source. A task SHALL count as Needs you only when its valid current category is decision or review and it meets the main-session membership requirement. Every other eligible blocked task SHALL be counted apart as other blocked work, with honest labels. Closed, archived, deleted, group and unverified-source records MUST NOT enter either group.

#### Scenario: Mixed plans and categories
- **WHEN** several active plans report decision, review, external, dependency, other and unclassified blockers
- **THEN** only decision/review tasks that meet main-session membership contribute to the Needs you count, and all other eligible blocked tasks are counted as other blocked work
- **AND** equal task or plan identifiers in different sources do not collide or leak across the verified binding

#### Scenario: No person-facing blockers
- **WHEN** a complete verified read contains no Needs you item
- **THEN** the board's Needs you entry shows no number or badge and its opened list states that nothing needs the user; the rail shows no Needs you entry, even if other blocked work exists
- **AND** a failed, unsupported or incomplete read is not presented as a verified empty result

### Requirement: Compact Needs you presentation

The board SHALL expose one inbox disclosure at its top-bar count; the rail SHALL expose its inbox as the Needs you entry of its footer bar, opening a sheet. Both share the existing rows and actions, show other blocked work only as a quiet count and start closed, the board unless a choice was saved. The oldest known wait SHALL remain available inside both lists. Positive incomplete counts carry a plus; unknown coverage MUST NOT become verified zero, and zero shows no number or badge.

#### Scenario: Collapsed line
- **WHEN** two items in scope need the reader and the oldest known wait is 17 hours
- **THEN** the board trigger names Needs you and its global count; the rail entry names Needs you and its scoped count, with the oldest wait in its accessible name and at the top of its sheet; each trigger exposes its expanded state

#### Scenario: Nothing in scope on the rail
- **WHEN** a complete successful read finds nothing in the rail scope or other plans, with nothing hidden
- **THEN** the rail footer has no Needs you entry

#### Scenario: Other blocked work
- **WHEN** four further tasks are blocked without qualifying for Needs you
- **THEN** the expanded inbox shows their quiet count and retains its action pointing to those tasks on the plan shown

#### Scenario: Read failed
- **WHEN** a read fails or has not found an item yet in an incomplete traversal
- **THEN** the failure offers the existing recovery without a zero count; incomplete zero shows no number, plus badge or claim of no items
- **AND** on the rail the failure and its retry are visible at the footer bar without opening the sheet

#### Scenario: Empty board
- **WHEN** a complete successful read finds nothing that needs the reader anywhere in the verified source
- **THEN** the board's top-bar entry reads Needs you with no number and no badge, in every language
