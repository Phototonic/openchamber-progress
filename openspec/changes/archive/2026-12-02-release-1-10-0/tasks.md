## Archive status

This archive records the development scope, not approval to promote. Cross-plan prerequisites landed in #259, labelled delegations in #260, and child-plan progress in #261. Those PRs record feature-level verification; the original feature checklists below are retained. Release preparation does not certify a promotion build or publish a release.

## 1. External prerequisites and the relation contract

- [ ] 1.1 Establish the shared relation request, strict parser/receipt, negotiated read shape and representative endpoint fixtures. Leave the released local graph and session-link contracts intact.
- [ ] 1.2 Implement transactional relation storage, identity/continuity and cleanup through old and new writers; implement bounded forward/reverse reads and freshness. Exercise authorization, replay, old-writer replacements, delete and rollback using real SQLite, the registered reporting boundary and authenticated service reads.
- [ ] 1.3 Extend shared readiness, summary suggestions and Map/List reads with current remote facts and stubs; test a missing target and reverse unlock without importing another plan's graph.
- [ ] 1.4 Integrate both ends; render ready/waiting/unknown states, update `docs/{contracts,backend,ui,compatibility}.md` and inline/packaged reporting guidance, including the 1.9.0 Ready/Unlocks limitation. Validate source only.

## 2. Child-plan display

- [ ] 2.1 Enable the child relation kind on the shared format. Specify its compact child facts, coverage and attention inputs; add fixtures for differing parent/child counts and qualifying/nonqualifying blockers.
- [ ] 2.2 Verify parent and target ownership, enforce one level in either insertion order, project child progress without parent writes, and test local finish and cleanup with real reports/reads.
- [ ] 2.3 Add labelled child facts inside existing rows on Map, List, board and Work Status. Apply the existing Needs-you and device-hide rules; cover narrow rendering without new cards.
- [ ] 2.4 Verify the integrated views, document mixed-version display and update `docs/{contracts,backend,ui,compatibility}.md` and coordinator guidance (inline and packaged skill).

## 3. Labelled delegations (independent of plan relations)

- [ ] 3.1 Define the optional label, native description convention, scoped cancellation/replay and opt-in plural reading. Provide shared fixtures for multiple intents in one plan; retain legacy shapes and tool-description bounds.
- [ ] 3.2 Extend durable declaration/reservation/settlement, cleanup, retention and the read/refusal projection. Cover concurrency, reversed order, legacy writer isolation, replay, restart and rejection through the existing capture and binding owners.
- [ ] 3.3 Consume the plural reading on existing waiting rows, and teach the coordinator both the labelled dispatch and verified explicit-link fallback. Test distinct notes and refusal recovery.
- [ ] 3.4 Exercise a real credential-free scripted native dispatch on the pinned runtime and render the plural notes. Update `docs/{contracts,backend,ui,compatibility}.md` and `plugin/SKILL.md` with the same behavior.

## 4. Release handoff

- [x] 4.1 At release preparation, include the accepted 1.9.0 readiness caveat in `release-notes/1.10.0.md`; describe child progress as a separate display and labels as intent selection, not authority. Build locally for checks; retain all nine generated outputs only through the normal main promotion, not feature PRs. Do not publish or archive this change as part of feature implementation.
