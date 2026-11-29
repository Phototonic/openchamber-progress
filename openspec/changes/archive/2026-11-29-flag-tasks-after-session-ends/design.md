# Design

## Use the host's service subscription, not a window's activity snapshot

Declare `contributes.sessionEvents.events` as `["turn-finished", "turn-failed", "turn-started"]` beside the existing service. Omit `content`; `false` is not the manifest spelling. Only the first two events can create the line. A start is needed to retire it without waiting for a report or an open frame.

The [2.7.1 SDK contract](https://github.com/openchamber/openchamber/blob/v2.7.1/packages/sdk/src/session-events.ts) and [host dispatcher](https://github.com/openchamber/openchamber/blob/v2.7.1/packages/web/server/lib/guests/session-events.js) agree: the running host starts the service if necessary and sends a bearer-authenticated `POST /session-events` for subscribed sessions across projects. `turn-finished` is the host's qualified idle event, not a process exit or end of the session's lifetime. A user-stopped turn does not produce that finish. `turn-failed` describes a turn error, not a failed plan. Isolated-space sessions are not covered. Delivery is ordered per service, at most once, not a replay stream. The host allows one in flight, 200 pending and ten seconds per delivery; after failure it drops events for 30 seconds. Silence, host shutdown, pause and gaps say nothing about progress.

Use the existing service authentication and body-size limit before decoding wire version 1 with `readSessionEventRequest`. Validate the identifiers, bounds and occurrence time actually used. `requestId` identifies a delivery; `event.id` identifies the event. `event.session.{id,parentId}` and `event.project.directory` are matching evidence, **not** a source ID. `event.linked` describes external resources, not links to progress plans. Discard it and never log, echo or persist the input body, paths, linked URLs, reply or error detail. A valid irrelevant event is HTTP 200 `{"ok":true}` with no observation, not a delivery failure; malformed/version-unknown input is 400, oversized input 413, unauthenticated input 401. A genuine handling failure returns a fixed non-sensitive error, never success for a write that failed. Guests only read the result; the service bearer is the host-proxy trust boundary, not a signature on a turn.

## What the user approves

The [grant comparison](https://github.com/openchamber/openchamber/blob/v2.7.1/packages/web/server/lib/guests/grant-scope.js) binds the event list and content flag to the existing `service` grant. The [approval dialog](https://github.com/openchamber/openchamber/blob/v2.7.1/packages/ui/src/components/sections/extensions/GuestApprovalDialog.tsx) shows the following under **Run a local service** in English:

> Is told about these session events, in every project:
>
> - a turn finishes
> - a turn fails
> - Turn started

This is not a new `capabilities` string or a request to **Read what the agent says in the background**. Updating from a manifest without the subscription requires **Review permissions → Allow and enable**. Deferral does not roll back the update; do not promise that service-backed views remain available before re-approval. If continuing a plan in a new session also widens permissions in 1.8.0, shipping both in the same package update can put both in one host approval; this feature does not request the other feature's grant.

Session-event delivery was introduced in host 2.6.0; the three-event set including `turn-started` exists in 2.7.0. Both the shipped 2.7.1 SDK and the minimum supported 2.7.1 host have it; [2.8.1](https://github.com/openchamber/openchamber/blob/v2.8.1/packages/sdk/src/session-events.ts) is not a prerequisite. Retain the existing package floor, not the earliest historical event implementation.

## Match the plan and count tasks, not sessions

Use fresh Store admission, enabled recording and the verified bound source. Match the event's session ID and directory to the source-qualified recorded actor; check parent identity for agreement, using the existing platform directory comparison, not prefix matching. A missing directory, conflicting parent or uncertain identity cannot create a line. In an active, visible plan:

- **Main session:** match the plan's recorded `sessionId`. Count working tasks with no child assignment whose current working status was reported by that coordinator. This describes its reports, not a new assignment.
- **Sub-agent:** require a current plan link established by verified explicit linking or dispatch binding, matching item IDs **and** current assignee, and the recorded child's verified ancestry to the coordinator. Count only those linked working tasks, even if the coordinator reported the status on the child's behalf. Parent ID, a previous contribution, last reporter, run or handoff alone is insufficient.

Use the current complete snapshot for each matched plan, not a page of items, the library-wide working total or a rendered filter. Count each task once, never a group. Evaluate distinct plans independently. Keep one qualifying observation per plan: a later qualifying end replaces the prior one; identify a sub-agent turn as such, rather than adding sibling counts together. A zero count never creates a line.

## Retain the observation, not a journal

Pin a match to Store/source, recording generation, plan, revision, cleanup generation and session, with terminal kind, count and event time. Check temporal order against the report and assignment evidence: a queued end cannot qualify a report or binding made at or after that end. If the ordering cannot be established, omit it. A newer committed revision (including a same-status report), closed/archived plan, changed assignment/status, or changed recording/reading authority invalidates the pin. Staging, reading and replaying an old receipt are not new reports. A later observed start of the **same** session clears its observation across its plans even with no report. Starting another session does not. Do not restore superseded observations when one clears.

A service can idle-stop after ten minutes. Use a small replaceable cache in the host-provided `OPENCHAMBER_SERVICE_DATA_DIR`, not a frame cache, event journal, new table in the progress Store or a request to keep the service running. It must survive an ordinary idle restart so a person opening the plan later can see the observation. Namespace by installation and verified binding; validate bounded data before use, serialize replacements atomically and never accept paths from events. Missing, corrupt, retired or evicted evidence is unavailable, not a fact to reconstruct. Preserve Store/path protections; an unavailable cache must not damage or prevent reading the plan.

Bound work at both ends: point-check the actor before plan discovery; use the existing bounded snapshot/keyset admission pattern (up to 64 candidate slots, 1 MiB per snapshot, 8 MiB total per delivery). Do not follow unbounded continuations; a limit may omit a plan, never publish a partial task count. Bound retained plan pins and recent per-session event/order records globally (for example 256 each, oldest evicted), identifiers and total cache bytes. Store only what is needed to render, invalidate and deduplicate. Deduplicate by scoped event ID, not delivery ID; enforce per-session occurrence ordering, including across restarts and after a clear. On a tie, conflicting evidence or eviction of ordering state, discard doubtful positives; keep a bounded cutoff rather than allowing an old terminal retry to recreate a retired line. No retry queue, host lookup or timer.

## Refresh without manufacturing a report

Add one optional response-only annotation carrying terminal kind, main/sub-agent role and positive working-task count for the enclosing plan and its pins. Return it on the existing list/selected-plan and search freshness paths; no additional periodic request. Compare the annotation as well as the progress revision on ordinary refresh, including removal and a plan opened from search. An event does not touch `reportedAt`, revision, working timing, history or receipts. Older services omit the annotation; old guests ignore it. Invalid or mismatched annotations disappear independently of ordinary plan data.

Use shared selected-plan freshness text on the rail and board. “Turn ended” or “Turn failed” is an observed past event; “still marked working” is the report. Do not say the session is dead, the tasks failed, or the agent is currently idle. Allow one muted sentence to wrap, not a banner or one line per task. Keep applicable last-report age, seven-day quiet filtering, recording-off and failed-read/Retry wording independent. A failed refresh must not present a held observation as current. Leave Work Status, Needs you, plan lists, exports and task rows unchanged.

Rollback removes the subscription, annotation and rendering. Earlier builds ignore the disposable cache; no down-migration, report replay, task repair or deletion of progress data is necessary.
