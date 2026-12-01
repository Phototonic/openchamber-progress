## ADDED Requirements

### Requirement: Select one of several declared assignments by dispatch label

A coordinator SHALL be able to declare disjoint assignments concurrently under distinct labels, in the same plan or different plans. Only a supported dispatch by that coordinator in the verified source can reserve its matching intent. Reservation SHALL use the native call identity and the label in the coordinator's dispatch input, not call order or the child prompt. Only ordinary verified child binding SHALL grant the resulting task authority.

#### Scenario: Reverse dispatch and return order
- **WHEN** the same coordinator declares labels `lint` and `docs` on distinct tasks, dispatches `docs` before `lint`, and the two verified children return in the opposite order
- **THEN** each child binds once to its declared tasks and cannot report the sibling's work
- **AND** identical declaration or hook replay neither rearms an intent nor steals an existing reservation

#### Scenario: Nonmatching and competing calls
- **WHEN** the label is absent in labelled mode, malformed, unknown, already reserved, or belongs to another coordinator
- **THEN** no outstanding assignment is chosen by proximity, title or fallback order, and the native dispatch itself is not blocked
- **AND** an exact match to a different valid label of the same coordinator selects that declaration, subject to the ordinary binding checks

#### Scenario: Cancel, conflict or fail one intent
- **WHEN** a label is already live, tasks overlap another live declaration, or the caller attempts an ambiguous mixture of labelled and unlabelled declarations
- **THEN** refuse the conflicting declaration without replacing the first
- **AND** cancelling one label or losing its reserved child retires only that declaration; siblings remain eligible

#### Scenario: Restart, cleanup and rollback
- **WHEN** the companion restarts, capture is disabled, the plan closes or is cleaned up, or the code is rolled back with labelled work pending
- **THEN** restart alone preserves valid reservations; lost authority cannot be revived by restore, replay, re-enable or an older writer
- **AND** older tools retain their original unlabelled single-pending behavior outside labelled mode, cannot claim labelled assignments, and never reinterpret an unsupported labelled report as unlabelled success
