# Finish the progress surface and OpenSpec corrections for 1.12.1

## Why

The compact rail can leave a reader wondering whether Retry worked or where a failed Hide went. A small plan can leave most of a wide board empty, while a long task description scrolls beside unused rail space. Some readers get no changes at all when the installed OpenSpec command cannot report its version. Others can lose an entire oversized reading or see reports attached to a previous document.

Several checks stop at old controls before testing the behaviour they name. The patch must distinguish those stale checks from actual regressions.

## What Changes

- Give explicit rail actions feedback and predictable focus. Correct localized counts, untitled-session phrases and narrow text fit.
- Size the full-page plan Map, the rail's selected task and the landscape phone Map for the space each has.
- Explain command problems, show limited worktree files after a failed version check, retain safe run-folder diagnostics and cover the supported command forms on Linux and Windows.
- Display bounded change replies without guessing missing facts. Distinguish cleaned from shortened text. Use consistent, current evidence for linking reported plans and tasks.
- Retire the temporary update reply after checking supported guests. Reconcile the guides with what is actually checked, repair rendered and native verification and prepare a source-only patch.

## Capabilities

**New:** None.

**Modified:** `progress-surface-hierarchy`, `interface-localization`, `dependency-map-view-controls`, `openspec-change-reading`, `openspec-cli-permission`, `openspec-change-views`, `openspec-report-evidence`, `native-extension-updates`.

## Scope

**IN:** The existing rail and board, the service's read-only OpenSpec integration, associated Store reads, the expired compatibility bridge, focused regression tests, disposable host and browser checks, CI diagnostics, user and contributor guides and release preparation. Correct a reproducible regression exposed by these checks against its existing contract, not against a stale test.

**OUT for 1.12.1:** The owner dropped real-device acceptance on 14 December 2026. Physical-device, native keyboard, screen-reader speech and system forced-colours checks were not performed for that acceptance; automated browser evidence does not replace them.

### Must NOT have

No new planning format, command, grant, service endpoint, polling, remote update check or dependency for the shipped extension. No redesign of Work Status, new map gestures, change to reported facts, rewrite of saved captures, database migration, or protocol or schema bump. No new filesystem hardening for the five documented local limits. No relaxation of read confinement, cleanup rules, deadlines, approval, privacy or release gates. No live profiles, paid models, hand-edited bundles or generated runtime outputs on development revisions.

## Impact

The guide changes travel with the behaviours they describe. The existing source-to-distribution process produces the installable extension and companion together. Portable checks alone do not establish native installation, physical-device accessibility or release readiness.
