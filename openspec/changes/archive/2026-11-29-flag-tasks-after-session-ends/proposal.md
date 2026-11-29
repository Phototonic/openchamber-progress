# Flag tasks still marked working after a turn ends

## Why

A report can be only a minute old and already need another look: the session ended its turn without updating its working tasks. Report age alone cannot tell a reader that. OpenChamber can tell the progress service about the turn, but only a progress report can say what happened to the work.

## What Changes

- Subscribe the existing service to turn finishes and failures; use turn starts only to clear an earlier observation. This works while OpenChamber is running with no window open.
- In the selected plan on the rail and board, show one quiet line when the observation matches tasks still reported working. For example: **Turn ended; 3 tasks still marked working**. A verified sub-agent's turn qualifies only its own linked tasks.
- Request a wider **service approval scope**, not transcript access. Existing installations need approval again. Keep the SDK pin and host floor at 2.7.1.

### Non-goals

No automatic task, assignment or lifecycle changes, inferred completion, “stuck” diagnosis, reminders, badges, new card, Work Status row or setting. No conversation content, session control, linked-resource lookup, companion hook or polling for idle sessions. This is not a durable turn history or a guarantee that every turn is observed.

## Capabilities

### Modified Capabilities

- `progress-surface-hierarchy`: show a source-verified turn observation alongside reported progress without changing the meaning of freshness, counts or task state.

## Impact

Manifest and host approval, service event intake, an additive read annotation, shared rail/board presentation and translations. Update `docs/contracts.md`, `docs/backend.md`, `docs/ui.md` and `docs/compatibility.md` with implementation. No new runtime entry or progress-store migration.
