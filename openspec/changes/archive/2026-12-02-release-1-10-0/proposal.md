# Agent Progress 1.10.0: coordinate related work

## Why

A plan may depend on a deliverable in another plan, or delegate a whole part of its work to a child plan. Today neither relationship can be reported, and a coordinator can declare only one assignment before dispatch. These limits make independent work look ready, hide child progress, and force coordinators to serialize unrelated handoffs.

## What changes

- Let a coordinator report exact-key relations on existing tasks. A remote task can hold back Ready and Unlocks next. The map represents it with a stub.
- Show one level of child-plan progress and attention inside existing Map, List, board and Work Status surfaces. The parent's own counts and explicit finish do not change.
- Let coordinators declare several labelled delegations and reserve the one named in their own native dispatch. Preserve the existing unlabelled workflow and verified child binding.

## Capabilities

- New: `plan-relations` (reporting, compatibility and cross-plan prerequisites); `child-plan-progress` (ownership and display).
- Extended: `subagent-task-reporting` (labelled reservations); `delegation-intent-visibility` (several scoped dispositions).

## Impact and non-goals

Companion, Store, read projections, guest rendering, guidance and the contract, backend, UI and compatibility guides change. The release notes must disclose the older guest's local-only readiness. Keep protocol/schema 2, run format 2 and the current host floor. No mandatory plan conversion, title matching, remote writes, recursive graph viewer, automatic task completion, new cards, new host permissions, prompt collection or dispatch scheduler. Publication, version stamping and committing generated outputs are not part of the feature changes.
