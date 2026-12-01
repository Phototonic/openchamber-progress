# Agent Progress 1.9.0: plan state at a glance

## Why

The chat sidebar knows when a session is waiting on the user, but not when its **plan** calls for a decision. Progress can explain recorded changes in one plan's History; returning readers cannot yet see what changed across the plans in their current view. Both features should work from recorded progress without making someone reread every plan.

## What changes

- **Compatibility:** require OpenChamber 2.8.2 or later; build with exactly `@openchamber/sdk` 2.8.2. A single update permission review adds **Show marks in the sidebar**. It does not request a continuously running service.
- Show at most one host-drawn plan icon per eligible session while the service is running. Add a one-line, selectable summary of recorded changes in the rail and Work Status. Opening its details acknowledges those changes on this device, independently of board History.
- Tolerate brief database contention on side-effect-free guest and companion reads. Keep report failures explicit and never resubmit a mutation automatically.
- Release maintenance: resolve dependency advisories without changing supported runtime behavior; distinguish map regressions from stale rendered checks. Assess, but do not implement, an optional assigned-agent/activity line within Map and List.

## Capabilities

- **New:** `session-plan-marks`, `progress-read-contention`.
- **Modified:** `progress-surface-hierarchy` (return summary and compact card), `device-remembered-view-state` (separate summary checkpoint), `managed-companion-delivery`, `native-extension-updates`, `plan-composer-handoff` and `report-tool-presentation` (current install and acceptance floor). Native session actions themselves require no additional grant.

## Impact and non-goals

Affected: distribution manifest and lock, host installer and real-web fixtures, service and Store read projections, guest reading state, compact surfaces, companion read boundary, affected guides and curated release inputs. The canonical guides change with the behavior. Protocol, SQLite schema, reporting format, setup consent, historical release evidence and the nine-output distribution model remain unchanged.

No rail dot, token totals, chat cards, nested or cross-plan dependencies, analytics page, repository knowledge/files grant, workflow integration, new-session handoff, pinned-action workaround removal, new activity view or automatic task updates. No keep-alive, transcript access, notifications, external links from marks, browser-profile scraping, paid calls or new per-row polling.
