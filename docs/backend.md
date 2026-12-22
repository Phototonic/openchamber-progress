# Production backend v2

## Needs you inbox

`service/needs-you.ts` owns the read-only source-wide projection of visible active
plans' explicitly blocked tasks. `service/server.ts` advertises `needsYouInbox:1`,
serves authenticated body-free `/v1/needs-you`, and attaches the first window to
opted-in first list pages and search freshness reads. Displayed rows opt into
`needsYouTiming=1`; Work Status counts do not. Existing list filters never narrow
the inbox. See [the wire contract](contracts.md#needs-you-inbox-revision-1-additive-v2-read).
Unverified bindings omit the optional first window, preserving the ordinary
list/freshness response; the directly pinned inbox route still returns 409.

The reader uses the current verified store/source binding and existing snapshots,
not source-root discovery or new durable storage. A transaction walks bounded
plan-ID keyset candidates, validating snapshots before emitting tasks in stored
order. Wire decision/review annotations keep the `needs-you` group; other, absent
and unreadable categories keep `also-blocked`. Wire groups and cumulative counts
are category-only compatibility facts, not the person-facing classification.
Each row and list/detail summary supplies `mainSessionKind` from one bounded
recorded-session lookup per plan in `Store.mainSessionKind`: `top-level` requires
an explicit null parent, `subagent` a valid parent, otherwise `unknown`.
The guest's shared predicate counts only current decision/review details reported
by that top-level main session, including its relays. Sub-agent direct/handoff
reports and sub-agent-owned plans stay blocked but outside Needs you.
No live host lookup, snapshot rewrite, migration or capability revision change
is involved. Missing identity fails closed; old guests ignore the additive fact.
Unknown categories never become decisions.
All prose is validated, bounded reported text, not permission or inference.

Bounds are 64 plan slots, 8 MiB input, 50 rows and 256 KiB output per window.
Displayed-row timing reuses `blockedTiming` inside the caller's transaction with
one shared 128-visit/8 MiB history budget. Count-only reads perform no history scan.
The cursor carries cumulative counts/gaps and a pinned mid-plan position. A changed
pinned record returns 409; consumers restart rather than merging revisions.
Clean exhaustion supports exact observed counts; partial or gapped coverage only
supports known minima. No global count, polling worker, server cursor or migration.

`needs-you-inbox.test.ts`, `needs-you-service.test.ts` and
`needs-you-timing.test.ts` cover bounds, classification, identity, HTTP admission,
continuation, timing and read-only behavior. The rendered integration driver is
`tests/browser/needs-you-inbox-qa.ts --source --real-service --artifacts <dir>`:
three source-built guests, real HTTP service and disposable synthetic SQLite
store, with a synthetic SDK host and an explicitly stripped older-capability
seam. Its membership fixture also serves the pre-rule guest from public history
and the new guest against the same unchanged stored blockers: category-only
count four becomes two person-facing items, with both excluded tasks retained
in List and Map. It exercises real bounded continuation, cumulative counts and a real 409
restart as well as keyboard/pointer reading. Not native-host certification.

## Session plan marks Store projection

`projectSessionPlanMarks(store, bindingGeneration, now)` reads the
controller-admitted Store in a short SQLite read transaction. The result is
desired state, not a patch: its scope pins the current verified Store/source
and the publisher-supplied binding generation. An absent or unverified
binding has null scope; read errors propagate rather than looking like plan
deletion. The projection retains neither a handle nor a cache, so an
independent writer's next commit is visible on the next read. It accesses no
history, host sessions, preferences or schema writes.

Only a visible active plan reported less than seven elapsed days ago can win,
and only for its same-source recorded verified owner. A current valid
decision/review annotation reported by the top-level owner uses the shared
`isNeedsYou` rule. Otherwise a nonempty remaining set all explicitly blocked
is `blocked`; other eligible plans are `in-progress`. Counts exclude groups
and skipped tasks and never combine plans. Winners rank by urgency, latest
stored report time, then session and plan IDs, with at most 200 session-only
targets.

SQLite filters current plan metadata in primary-key order. This can examine
the selected source's library; closed, archived, deleted and quiet plans do
not consume candidate slots. At most 512 candidate slots and 8 MiB of full
snapshot bodies are admitted, with UTF-8 byte checks before materialization.
A metadata-only tail probe with no owner index cannot prove any owner
complete if the slot cap overflows. A byte gap suppresses its owner only, so
other complete owners can still win. Both limits emit a fixed reason on
`agent-progress.session-plan-marks.coverage`, with no stored text or identity
in the diagnostic. Focused disposable-Store tests cover these limits, source
isolation, lifecycle, seven-day expiry, priority and a separate writer process.

The normal service starts one publisher after listening when the host supplies
its service callback. The publisher uses the same managed descriptor fence as
ordinary reads but admits a separate read-only SQLite connection and never
publishes a setup expectation. One unref'd check per second observes the
selection and SQLite `data_version`; it projects on wake, change, a known
winner's quiet deadline or a 30-second expiry fallback (for candidates not
represented in the current desired set). It holds no read transaction across
checks or callbacks. A changed input fence stops an in-flight batch before its
next write; an unreadable projection cannot authorize sets or count as an empty
plan library.

The cached connection reruns the same filesystem admission as a fresh Store
before reuse and each callback: the canonical directory, the database and
each present journal/WAL/SHM must retain their expected type and privacy.
Database and sidecar hard links are refused on all platforms; POSIX also
requires the current owner and 0700/0600 modes. Windows checks native path
identity and links, not POSIX mode or UID. The database header is rechecked
on disk by a separate short SQLite connection, because the page cache of the
cached one can hide a changed header (see "Opening Store files"). A refusal
withholds writes and retires the connection
on read; it is not evidence that existing plans disappeared. An otherwise
valid replacement directory or database retires the old generation and
requires a fresh Store admission. Sidecar appearance or disappearance alone
does not identify a different Store. If SQLite removes a journal, WAL or SHM
between filesystem checks, an exact-path missing-file error is treated as
absence only after rechecking that sidecar. Required files and parent, privacy,
link and volume checks do not get that exception.

The publisher diffs at most 200 desired and 200 acknowledged or possibly held
targets. It clears obsolete entries before writing current marks, including a
binding generation change that reuses a target ID. Replacing a winner in the
same scope needs no intermediate clear. Identical payloads cost no SDK call.
Writes are serial and capped at 60 changes per rolling minute; ambiguous
transport failures count conservatively and leave only the target to
reconcile. Host rate/full refusals back off without acknowledging the write,
and denied/ended tokens stop the publisher. There is no persisted queue,
schedule, keepalive or publication on shutdown. Host token retirement removes
the marks; the next normal service request rebuilds them from current state.
The service SDK cannot read the guest's per-device language setting, so it
uses the designer's English payload without reading or uploading preferences.

`session-plan-mark-publisher.test.ts` covers selector and independent commit
fences, quiet expiry, replacement, uncertain and late replies, rates, and the
SDK against the isolated host's actual callback and registry. The focused
`tests/fixtures/session-plan-marks-host.ts` journey requires the built package,
the `v1.8.0` distribution tag, OpenChamber 2.8.2, Chromium and the independent
OpenCode fixture CLI. It uses real host package replacement and permission
review, a synthetic Store writer, and rendered session rows inside fresh
loopback-only profiles. It does not exercise a paid model or a live profile.

## Deterministic large-plan QA fixture

`tests/fixtures/large-plan.ts` provides `large-plan-v1`, a synthetic input sequence,
not a map implementation or layout policy. `generateLargePlan(seed?)` defaults to
`0x4c504631`: an unsigned LCG (1664525 / 1013904223) drives Fisher–Yates over the
remaining status multiset in pending/working/blocked/done/skipped order. Reserved
anchors are assigned first; remaining statuses are consumed in stored task order.
The seed changes status placement only. No clock, host identity or real data enters
authored content.

The initial plan `P-large-dependencies` has 980 tasks (`T-LL-CC`, 20 layers × 49
columns) and 20 groups (`G-LL`). Stored order is group then tasks for each layer.
Each five-layer block has one root group and four child groups; every task parents
to its layer group (996 containment links). Dependencies are separate task edges:
each nonroot-layer task depends on previous-layer columns C and (C+1) modulo 49
(1,862 edges); column 0 at layers 4/7/10/13/16/19 also depends on previous-layer
columns 2–15 (84); columns 20–22 at layers 2–19 also depend on `T-00-48` (54).
All 2,000 edges are distinct and point to earlier layers. Maximum depth is 19,
six tasks have 16 prerequisites, and the root hub has 56 direct dependents.
Task statuses are 588 pending / 98 working / 98 blocked / 147 done / 49 skipped;
groups are pending and do not contribute to task counts.

`largePlanSteps(seed?)` returns S0–S8 authored checkpoints, expected counts,
revision/structural revision, affected IDs and edge/parent changes.
`createLargePlanReplay(fixture, seed?)` uses the existing `searchFixture(false)`
operations and allocator: `seed()` publishes S0 using 20 stages of 50 items and
one commit; `advance(stepId)` advances exactly one checkpoint. Both verify the
starting/ending committed state; there is no conflict retry, reset or sleep.
Full replacements likewise use `seedPlan`, not SQL or an HTTP write API.

| Checkpoint | Change | Revision / structural revision |
| --- | --- | --- |
| S0 | Initial staged publication | 1 / 1 |
| S1 | Start root `T-00-00` | 2 / 1 |
| S2 | Complete root/prerequisite, unblock `T-01-03` | 3 / 1 |
| S3 | Rotate statuses of layer 08 and `T-09-00` (50 changes) | 4 / 1 |
| S4 | Plan title only; item graph unchanged | 5 / 2 |
| S5 | Rename/reparent/replace one edge of `T-10-24`, swap its order with `T-10-25` | 6 / 3 |
| S6 | Observe committed absence of leaf `T-19-48` (999 items / 1,998 edges) | 7 / 4 |
| S7 | Restore leaf with status omitted: pending, not former done | 8 / 5 |
| S8 | Start restored leaf | 9 / 5 |

Status-only steps retain ordered structure and item titles. S4 demonstrates why
structural revision is not a topology hash. Retained IDs are matching keys within
the pinned store/source/plan, not incarnation tokens: observed removal breaks
continuity. There is no position-retention promise across S6/S7 or missed revisions.
Consumers must observe S6 before advancing, rather than inferring uninterrupted
identity from S7's reused ID.

Typical test usage (supply an authenticated `ServiceHost` connected to the same
temporary store, and obtain current identity pins and capability from real reads):

```ts
import { searchFixture } from '../tests/fixtures/plan-task-search.ts';
import { createLargePlanReplay } from '../tests/fixtures/large-plan.ts';
import { readPlanGraph } from '../ui/shared/source.ts';
import { deriveDependencies } from '../ui/shared/dependency-derivation.ts';

const f = searchFixture(false);
try {
  const replay = createLargePlanReplay(f);
  replay.seed();
  const result = await readPlanGraph(host, observedHealth, currentPin);
  if (!result.ok) throw Error('Complete pinned graph required');
  const derived = deriveDependencies(result.graph.items);
  // Observe the consumer using this complete graph and derivation.
  replay.advance('S1');
  // Re-pin/read/derive; await the consumer's matching revision before S2…S8.
} finally { f.cleanup(); }
```

Run the service proof with Node 24 and pinned dependencies:

```sh
EVIDENCE=evidence/large-plan-fixture/service node --experimental-strip-types --test tests/backend/large-plan-fixture.test.ts tests/backend/plan-graph-service.test.ts
bun run typecheck
```

The focused proof uses disposable SQLite and authenticated loopback HTTP. It
checks whole report requests against 16,384 bytes, staged nonpublication,
revision barriers, full graph identity, one request per pinned graph read and
a 1,048,576-byte graph ceiling. Initial complete detail takes 50 default pages.
The entire replay repeats in a second store comparing authored semantics only,
not timestamps/store IDs/receipts. Optional sanitized `fixture.json`, `replay.json`
and `performance.json` report counts, bytes and diagnostic timings. This proves
fixture/report and real-service behavior, not native plugin invocation, browser
paint performance or completed map QA; no latency SLA is established here.

## Recorded capture comparison

`shared/document-captures.ts` owns bounded metadata discovery and same-plan
pair reads; `shared/document-comparison.ts` owns the DTOs and pure bounded line
diff. Store wraps each request in its existing read transaction. The routes in
`service/server.ts` check expected store, source binding and cleanup generation.
They do not invoke document capture, initialize schema, enumerate source roots,
write a cache or open the canonical source path. The byte/row/work limits and
failure semantics are frozen in [the comparison contract](contracts.md#recorded-document-comparison-additive-revision-1).

There is no source/plan index on the existing captures table. Discovery scans
bounded descending integer-primary-key windows, filters metadata in memory,
and returns continuation rather than claiming a complete scan. A pinned plan
revision excludes newer captures even if unrelated deletion allows SQLite to
reuse an ID below the cursor ceiling. Comparison itself looks up exactly two
same-plan IDs. Metadata and snapshot admission precede driver materialization;
body lengths are checked before loading the two texts. Historical captures are
immutable until the existing plan deletion removes them.

Current package version: **0.3.0**. Here v2 means protocol/schema2,
not a release major. Corrected historical package labels below are0.2.0
and0.2.1; raw earlier local evidence retains the original mistaken labels.
Evidence references in this guide describe local QA records, not consumer deliverables.

`docs/contracts.md` and `shared/progress.ts` are the frozen contract.
Probe DTO/store/scripts are historical fixtures, not a production fallback.
The archived probe HTTP service exists only in tests/fixtures. Panel ID remains
agent-progress-probe (stable openSurface target); companion/skill ID is agent-progress.

## Bounded plan/task search (additive read revision 1)

`Store.search` and `Store.searchState` use the existing read-only transaction owner;
`shared/plan-task-search.ts` is the bounded matcher/traversal helper, not a second
store or index. Exact DTO/query/count/coverage meanings live in
`shared/progress.ts` and `docs/contracts.md` under Plan/task search revision1.
Ready health advertises `planTaskSearch:1`; the two new authenticated body-free
GET routes are `/v1/search` and `/v1/search-state`. Existing routes are unchanged.

Each search window seeks the existing binary primary key `(source,id)` one raw
candidate at a time, using a row-value comparison (or source equality/id seek).
There is no OFFSET, excluded-prefix SQL predicate, full count, JSON membership
EXISTS, FTS or scan of source roots. Cleanup, snapshot and contribution reads share
one transaction. SQLite measures BLOB byte length before text crosses into JS;
only accepted bounded input is parsed. At most64 plan-slot attempts,128 membership
rows and8 MiB input can contribute to one response. Snapshot validation checks
identity, bounded fields/items/links and finite parent/dependency traversal before
matching or context extraction. Invalid/oversized snapshots and membership payloads
produce explicit fixed coverage gaps. Corrupt address keys/cleanup schema fail closed.

Creator/current links resolve session membership without history reads. Otherwise
contributions use the existing `(source,plan,revision)` index in bounded windows,
pinned to current progress revision and cleanup generation. An unresolved membership
check survives in a stateless cursor; it never becomes a false negative at row128.
Task sequences similarly resume inside a plan. Full matching-task classification
is counted once at first accepted emission, with per-plan deltas supplied for the
board's frozen live project/worktree projection. A response-byte pause leaves the
first un-emitted hit pending. At most50 hits/8 ancestors per task and256 KiB output
are emitted; bounded envelope/cursor space is reserved before accepting each hit.

Freshness reads the scalar capture-enabled flag from `meta` alongside current
plan revision and cleanup point lookups for up to50 explicit distinct keys, all
in one read transaction. It does not read detail/history or add a polling job.
Neither operation calls the full source-metadata envelope, reads captured documents, creates schema,
retains cursor state or adds a server cache/connection. A legacy read-only schema2
store remains readable without cleanup activation. Cross-request results are honest
observations, not a global snapshot; consumers must retire stale generations and
bound automatic work at their explicit action/lifetime boundary.

Focused proof commands (Node24, pinned dependencies):

```sh
node --experimental-strip-types --test tests/backend/plan-task-search.test.ts tests/backend/production-storage.test.ts tests/backend/plan-cleanup.test.ts
node --experimental-strip-types --test tests/backend/plan-task-search-service.test.ts tests/backend/production-service.test.ts tests/backend/service-recovery.test.ts
bun run typecheck
bun run test:backend
```

The service test can write sanitized `api.json` under an explicitly supplied local
`EVIDENCE` directory. Fixtures normally use production writes/staged commits;
direct-SQL corrupt/padded/maximal-title inputs are labelled fault injection. Scale
proof scans1,200 plans and1,000-item mixed/deep plans, records three post-warmup
HTTP timing samples and measured work/bytes, and checks bounds rather than arbitrary
millisecond thresholds. Local evidence: `evidence/plan-task-search/backend.md` and
`api.json`. This backend proof does not establish native Windows, browser rendering,
host account isolation, long-session memory behavior or a release/install result.

## Plan mentions and composer summaries

`Store.mentionCandidates` owns bounded discovery in the existing read transaction;
`Store.mentionDetail` owns snapshot-admitted detail without service timing.
`service/mentions.ts` owns matching, locality/lifecycle/recency ranking, SDK row
limits and complete resolution assembly. The pure `shared/summary.ts` and shared
readiness owner serve previews, mentions and background actions alike; the backend
imports no UI runtime. See [the composer contract](contracts.md#plan-composer-handoff-revision-1).

Search seeks binary plan/session keys with at most **512 plan slots and 512 session
slots**, **1 MiB per snapshot / 16 MiB cumulative** admission in SQL before text
materialization, and validation of at most 1,000 items per snapshot. A **500 ms
cooperative** monotonic budget and disconnect checkpoints stop further steps;
SQLite's existing busy ceiling is separate, not a hard latency guarantee. Only
unambiguous verified bound-source directory records establish project locality.

Resolve permits **120 pages per attempt, three revision restarts, 16 MiB cumulative
detail and an 8-second cooperative deadline**, checked between awaited pages.
Store, binding, source/key, revision, cleanup and complete items/contributions
must agree. Mention detail pages seek revision keys and left-join contributions;
only the fixed server-authored user-cancel marker accounts for a revision
without a contribution. Unexplained gaps still refuse, including after reopening.
Missing/archived/deleted or incomplete targets refuse. Resolve does not read
historical snapshots, documents or timing data. Background actions reuse existing
guest scoped-list/detail readers.

Focused proof (synthetic SQLite and real authenticated HTTP):

```sh
EVIDENCE=.slim/evidence/plan-mention-handoff/service timeout 240 node --experimental-strip-types --test tests/backend/plan-mentions-service.test.ts tests/backend/production-service.test.ts tests/backend/plan-task-search-service.test.ts
timeout 180 node --experimental-strip-types --test tests/backend/composer-summary.test.ts tests/browser/session-handoff.test.ts
```

The fixture measures cold and warmed searches across 450 plans / 1,700 tasks,
20 sequential representative queries and two bursts of four concurrent queries.
Its sanitized `performance.json` records measured work and latency. Local acceptance
requires warm p95 below one second and representative requests below two seconds
to reserve host/UI headroom, not as a product SLA or certification of every machine.
On Linux / Node 24.22.2, the integration run measured warm p95 **11.23 ms**, maximum
**33.03 ms** including concurrent bursts, and cold first request **10.74 ms**;
450 plan slots, 150 session slots and 347,757 admitted bytes were observed.
Host/distribution coverage is separate in [compatibility](compatibility.md).

## Turn observations

OpenChamber 2.7.1 delivers approved, metadata-only turn events to the existing
service even with all guest views closed. The host owns turn qualification:
`turn-finished` is a qualifying idle turn, not a session exit; `turn-failed`
describes a turn error; `turn-started` only invalidates evidence. A stopped turn
does not produce a finish. The host queues up to 200 deliveries per service,
one in flight, with a ten-second delivery deadline and a 30-second backoff
after failure. It does not replay dropped events or deliver isolated-space
activity. A gap or silence is not a progress fact.

The authenticated handler admits the current Store before considering a
match. Only a verified bound source with recording enabled and an existing,
validated capture-generation proof can qualify; legacy Stores without a proof
are read normally without an observation. A source-qualified recorded actor
must match the event's session, directory and parent. Another source with the
same tuple makes it ambiguous. Main-session counts include only unassigned
working tasks last marked by the plan coordinator. Child counts require
recorded verified ancestry to the coordinator and the intersection of a
current verified link and its task assignments. The service counts the
complete snapshot or omits the plan: at most 64 open-plan slots, 1 MiB per
snapshot and 8 MiB in aggregate. Finished, cancelled, failed, archived and
deleted plans use no slot. SQLite passes over them one row per statement, for
at most 100 ms in total; past that, later plans get no observation for that
event. It also checks the commit time of the pinned
revision, including a dispatch binding that did not change `reportedAt`.
Both that commit and the last report must precede the timestamp provided by
the host; the service does not infer an earlier native occurrence time.

The service atomically replaces one cache file in its private
`OPENCHAMBER_SERVICE_DATA_DIR`; this survives an ordinary host idle-stop
and restart. The cache is scoped to the installed service and current Store,
verified binding and recording generation. It retains at most 256 plan
records, 256 session order records and 256 recent event IDs, all within
512 KiB. A qualifying newer end replaces one plan's observation. An observed
start of the same session clears its pins across plans; a start in another
session alone leaves them intact. Duplicate event IDs do not count twice,
and stale, tied or conflicting deliveries cannot recreate a cleared note.
Eviction advances a cutoff rather than allowing an old delivery to restore
retired evidence. This is not an event journal; delivery IDs, raw paths,
linked resources, reply and error text are not cached.

List rows, first-page plan details and search freshness rows get the
[optional v2 annotation](contracts.md#turn-observation-additive-v2-read)
only while the Store, binding, actor, revision and cleanup pins still match.
Malformed or missing cache data never prevents a plan read. Neither delivery
nor retirement edits the progress Store, history, receipts or report timing;
there is no schema upgrade.

## Components and trust boundaries

### Managed delivery authority

The host delivers `build/companion` after plugin approval; it does not authorize
data selection. Service and companion share `shared/managed-binding.ts` discovery
under the canonical XDG data/HOME OpenCode root, in the private marked
`agent-progress-managed` directory. Invalid explicit config/data XDG or private binding state fails closed;
state-root/env binding overrides, package siblings and legacy selectors are not
fallbacks. Reads/dormant load create no binding, marker or store. Confirmed
configuration alone persists a verified private Store/source selection. Existing
ownership, canonical-path, marker, schema and (on Linux and macOS) mode boundaries remain enforced; Windows starts no process for these checks and relies on the profile's default permissions. The runtime's one process exception is the OpenSpec command, `node` when it is a Node script, and on Windows `taskkill` to stop it, started only while answering an OpenSpec read (see [OpenSpec change reading](#openspec-change-reading)).

Dormant/coalesced activation retries only at eligible native context/report
boundaries, not a timer/watcher/probe. An active generation pins verified identity;
changed binding retires it, not a silent store switch. Disposal retires authority
synchronously before awaited teardown and rechecks held initialization/report work
after awaits, before mutation. Held permission work cannot append late reports or
captures; this does not guarantee graceful session completion.

The service writes expected shipped bytes/version/binding fingerprints to owned
private Store-directory metadata once per admitted package generation, not on each
GET and not in a new SQLite schema. Admission is lazy: the first successful
Setup/data validation may establish that baseline, outside its read-only security
scope, rather than delaying service construction/listening. A failed baseline is
unknown, not authorization and not an automatic retry loop. The companion's successful loaded observation
uses actual runtime release identity. Unknown, not observed, matching and different
are separate; mismatch warns only. Fingerprints are observational, explicitly
weaker than legacy private hash-attested payloads, not publisher signatures or
proof of cached execution. Host folders/ZIP umask and update gaps remain host trust
boundaries. The service has no plugin inventory/RPC authority from its read-only
OpenCode provider permission.

Legacy migration reuses complete ownership/Store validation and the lifecycle removal owner:
expectation feasibility/persistence, pending record, disable, verified removal, durable same-target
binding, then enable.
Retained history/IDs and cleanup fences are not reset. Format-2 intent evidence
supports explicit partial-removal reconciliation. Foreign/ambiguous state still
needs separately authorized recovery; crash-retained legacy configuration locks
stay busy until manual recovery.
See [Setup](setup.md) for mode-qualified lifecycle/reach, migration and rollback.

`/health` authenticates as before but bypasses `current()` and `status()`. It
returns an honest last-admission snapshot (`starting`, `unconfigured`, `ready`,
`refused`), fixed diagnostics and capabilities captured during admission; no
discovery, SQLite open or legacy inspection runs there. Unknown is never ready.
All real Setup/store operations retain fresh fail-closed checks, descriptor
pinning, canonical-path, link, hard-link and schema validation (plus mode checks on Linux and macOS). Read-only managed
validation reads plain filesystem state and keeps no admission verdict across operations,
never a TTL or process-lifetime cache. No Setup or data-route admission is scheduled
in the background. The separate sidebar mark reader neither updates health's admission
snapshot nor establishes the package expectation.
The UI explicitly requests Setup admission then re-reads health on the new
`starting`/`refused` snapshots; old services without the state field are unchanged.
Managed step, ordinary Setup read and ordinary capture requests run in dedicated
workers, leaving health responsive during their work. Other synchronous
data/configuration operations retain their existing event-loop limitations.
Identical payload-free status requests in the same environment/descriptor context
share only the in-flight run and deadline; mutations, inspection and
other contexts retain overlap refusal, without sharing or refreshing consent.

The legacy controller's error funnel preserves only allowlisted `PlatformError` codes. Migration
retains one bounded in-memory `lastAction: {stage, code}` in both error replies and
Setup status, separate from current diagnostics; any subsequent successful managed
action (including inspection) clears it. The stage is a fixed operation
boundary, and codes are fixed product/platform or allowlisted filesystem codes,
never raw messages. Primary migration/publication failures survive secondary
cleanup errors, including managed configuration. Data/control/capture admission
preserves fixed platform and managed-binding refusals rather than flattening them
to storage. The pending record precedes capture disable, so record-publication
failure does not silently turn legacy capture off. A crash in between can leave
pending while capture is still on. Pending/conflict/lock state still requires
fresh explicit same-target recovery; this diagnostic is not persisted and grants
no recovery authority. Status observes a validated pending target's actual capture
bit through a read-only Store even without a managed selector. It does not retain
that Store, set configured/verified, expose its reporting identity or make health
ready; failed validation/read leaves the bit unknown. Candidate preflight shares its ownership/fingerprint facts
within the operation only; lock/removal/publication boundaries validate afresh.

#### Bounded setup HTTP workers

`service/request-worker.ts` provides a private, request-driven worker entry in the
existing service bundle. Its entry guard cannot run ordinary service bootstrap.
Authenticated health (including starting) and managed Setup delivery advertise
independent `managedMigrationSteps: 1` and `managedFreshSteps: 1` capabilities.
POST `/v1/setup/managed-step` validates wire 1 migration or wire 2 fresh requests
and drives one read-only inspection batch, effect or control. Family mismatch
refuses without conversion or writes. The old migrate route always returns exactly
HTTP 409 `{"error":"managed-action-required"}`. On Windows old inspect/configure
also refuse before body parsing, worker/security work or writes. Linux/macOS retain
only their no-legacy/no-journal fresh compatibility path under the existing fence;
legacy/journal presence still refuses. There is no client fallback.

Recognized step refusals retain the versioned response envelope, fixed stage/code
and available same-target progress. Invalid input is 400, unknown operation 404,
stale/unsupported/ownership conflict 409, and busy/budget/deadline/unsettled or
unavailable storage/security 503. A **non-null error overrides disposition**, even
when a failed action's durable receipt is `replayed`; it is never a success 200.
Successful mutation replies must match the operation, following sequence and
named completed step. Unexpected owner exceptions before intent publication are
storage failures; uncertainty after publication is not described as rollback.
Changed-installation and invalid-payload failures map respectively to the frozen
`managed-migration-conflict` and `managed-step-unsupported` codes. Failure to
settle a journal due to a compare conflict is surfaced, not hidden by an earlier
effect failure.

Registering a source changes the Store, and publishing a binding writes the
selection used by later requests. Neither step restarts the service or replaces
its HTTP listener. A Setup request with no HTTP status failed in transport and
is not a Setup refusal; the service exiting is one possible cause.

The worker budget is the monotonic 17-second work deadline; it starts no process
and keeps no launch counter (the wire accounting field `securitySpawns` remains and
is always 0). The supervisor has an 18-second
response deadline. A deadline reply never clears busy or terminates a worker as
if its effects rolled back; settlement waits for worker exit. A worker crash is
treated as an uncertain effect, requiring bounded observation/reconciliation.
Callers must reserve
their remaining validation/checkpoint work before admitting each effect.

Migration inspection splits roots, managed state, legacy path discovery,
retained releases, Store validation and review into six read-only requests. The
lifecycle owner discovers fixed manifest/descriptor bytes before release paths;
later stages reread that discovery before full ownership validation. No inspection
creates managed metadata, changes capture or initializes a Store. The complete
review binds package bytes, target/plan, native database identity and capture bit.
For an interrupted operation it also binds the operation's sequence, full intent
and capture decision. Fresh inspection uses roots, managed state, legacy absence,
store and review, without a release scan. It freezes proposed missing IDs once or
reuses verified retained identities, object/absence claims and create/retain modes.
Retained review capture is freshly read within the batch; unavailable observation
is unknown, never a guessed off/on bit. Mutation admission revalidates all facts.

Each short-lived worker receives discovery claims only from its supervisor, never
from caller fields. The supervisor retains one private inspection session scoped
to its environment and payload, consumes continuation cursors once, and accepts
state only after a matching single reply and successful worker exit before the
deadline. A fresh inspection replaces it; restart or a changed environment/package
expires it. Private manifest/journal claims never enter the public result. The
inspection review is not a durable action receipt or a substitute for fresh
checks.

The worker's confirmed `begin` path now consumes the supervisor review, freshly
validates it, checks the remaining time budget, and executes only prepare
through the existing directory and journal owners. It assigns the client operation
identity and full-request receipt before publication. Format-1 consent upgrades
are wired into this same path. Lost-reply retries after restart compare the durable
receipt instead of requiring an expired review; changed requests cannot replace
the operation. A slow disk can leave a valid marker with no journal, requiring
explicit retry, never automatic repair. Unmarked directories still refuse.

Worker status is a bounded private-journal projection, with unknown capture and
no legacy scan or Store admission. Ordinary GET Setup additionally reads the
validated selected/pending Store read-only to observe capture and managed load;
it does not publish an expectation or inspect the legacy release tree. It omits
`delivery.migrationProgress` entirely when no format-2 operation exists (never
null); format 3 appears only as optional `delivery.freshProgress`. Before a journal
exists, fresh delivery migration is `none` and progress is omitted. A settled
prepare has non-null lastCompleted; no speculative progress is projected.
Its discovery indicator is not a confirmable ownership review.
A requested different operation returns
`not-found`, never the current operation's progress. Status does not consume an
unfinished inspection review. Prepare, format-1 prepare and cold begin
replay/status start no process.

The private worker now also dispatches sequenced advance, pause, abandon and
resume. Each advance publishes a running intent before one effect, verifies that
effect inside the completion checkpoint's fresh validation batch, and settles
one sequence increment. Failures retain the intent and attempt a bounded private
failure checkpoint; if settlement cannot be proven, the result remains uncertain.
For fresh Setup and both migration paths, a missing or mismatched recorded volume
proof instead leaves the running intent and sequence unchanged, without a failure
checkpoint. Restoring proof permits the existing retry checks to run.
Publication errors are read back when budget permits, since rename may have
succeeded before an error. No failure path rolls back capture or restores discovery.

Expectation and binding publication use the existing private JSON publisher;
binding publication never clobbers a different selection. Capture effects use
fresh Store/source/schema checks, reviewed package bytes, and (for enable) proven
removal, expectation and selection. Lifecycle removal stays with the existing
owner, including exact record-removal completion proof and revalidation between
directory removal and history append. Later steps also require the retained
same-operation history event. Reconcile reads capture and verifies transition
completion; it does not require capture to remain on after a later user disable.

Controls retain unresolved intent and cannot perform effects. Reviewed resume
binds the current operation and capture bit, appends its prior intent to immutable
renewal history, and grants one subsequent capture intent. An uncertain renewed
effect needs another review, not reuse of consumed consent. Exact receipt replay
does not reapply capture and does not need an expired inspection token.
After resume, a retained intent's evidence may be evaluated through a read-only
running projection; this preserves its removal evidence without publishing a
new state or authorizing an effect. Actual effects still require the exact
published running intent to be read back under fresh validation.

The supervisor privately carries the last journal as a discovery claim between
workers. Admission reads the current private journal and revalidates
all known paths and lifecycle facts; no validation result crosses a request or write.
An outdated hint is discarded as authority, not a conflict with an otherwise
valid current request; operation identity is still checked.
Status can restore those claims after restart. A mutation with less than
2.5 seconds of the work deadline left (`STEP_HEADROOM_MS`) refuses before
publishing an intent and again right before an exclusive creation (directory,
database or managed folder), so a creation is never stranded without its
checkpoint and the target stays absent and retryable; explicit bounded
status/resume is the recovery path, not a hidden retry or a weakened check.
Portable HTTP tests assert that no step starts a process.

The supervisor acquires deterministic per-target loopback writer slots for
each request: a discovery data-root slot and a separate Store-root slot. This
covers different discovery scopes sharing a Store without unnecessarily fencing
unrelated profiles/users. Multiple slots are sorted/deduplicated by port, acquired
without waiting and released together; partial acquisition releases all slots.
Contention or
an unrelated listener is a refusal, not a takeover. The slot does not prove an
effect committed: ordinary fresh validation and durable-intent reconciliation
remain mandatory. No extra process, native dependency, persisted lease or
age-based cleanup is introduced. (Earlier versions also fenced a Windows
security child through an account-scoped mutex; no such child exists any more.) HTTP writers, including ordinary enable and disable, share this
boundary; an in-process busy flag alone is not sufficient. Capture-off verifies
the selected Store without requiring successful legacy removal inspection.
Enable refuses unfinished migration. The first ordinary data admission's existing expectation write
also acquires the shared slot; subsequent read-only admissions cannot publish it.
Worker status/capture preserve the controller's selected-descriptor pin without
returning that private digest over HTTP. A successful bounded Setup read updates
health's last-admission snapshot, not a reusable Store handle or validation verdict.
Ordinary Setup status and capture control do not load bundled migration payloads.
Payload-free reads retain inspection consent without refreshing it; the next
inspection/effect still compares its package-bound context. Journal hints bind
the discovery environment and are freshly validated, never treated as consent.
If selection validates but subsequent Store checks refuse, Setup retains the
configured targets and descriptor pin, with verification false, capture unknown
and a fixed diagnostic. It neither invents progress nor admits reporting identity.

The stable key is UTF-8 `scope:<canonical data root>` or
`store:<canonical Store root>`. Resolve the existing ancestor with native realpath,
append missing path components, and lowercase on Windows. This canonicalization
is for coordination only; it never permits an otherwise unsafe alias/reparse path.
The initial port is 25000 plus the first four SHA-256 digest bytes interpreted
unsigned big-endian, modulo 4000. Step forward deterministically, wrapping within
25000–28999, past the fixed denylist: 25565, 26000, 27015–27030 (including
27017–27019), 27036–27037, 28015–28017 and 28960. This stays below the default
ephemeral client-port ranges on Linux, macOS and Windows, avoiding collisions with
ordinary outgoing connections; custom OS ranges and other listeners can still
collide. Slots bind only loopback. The mutex remains account-scoped
as a conservative Windows late-child barrier, not a substitute for these slots.
A bind/hash/denylist-remapping collision returns
`managed-step-port-busy` without launching a worker or querying security. This
does not identify the listener or authorize connecting to/stopping it. A Windows
writer-mutex timeout instead returns `managed-step-unsettled`; neither failure
is a successful effect or a rollback. The synchronous request-budget wrapper
rejects thenable callbacks rather than silently ending accounting before work.
Bounded fixed-file metadata reads and prior supervisor claims route Store slots;
they grant no authority. After fresh target validation, every effect compares its
actual canonical Store root with the held slots. Changed/missing routing evidence
refuses before effects rather than operating under another target's fence. The
private routing keys and nonce never enter public responses.

Fresh execution extends those same owners with a format-3 journal at `migration.json`.
Its separate reader validates planned absence before a Store directory exists;
ordinary binding/source and companion admission never accept proposed identities.
`Store.createFresh` reserves the absent database exclusively and initializes schema
2, receipt index, the frozen Store ID and capture off in one transaction. Folder
creation and source registration are separate effects; expectation precedes source
registration. Retained plans never change capture or recreate data. Creation
checkpoints record native object observations, not cached authority; immutable
fresh facts remain in the target digest. Uncheckpointed folders and partial files
are retained/refused, never adopted or repaired. Exact initialized database results
can reconcile read-only from their matching durable creation intent.

Portable full-engine tests run the whole fresh engine on a projected Windows path
and assert that no creation, settlement, replay or control starts a process.
Native CI tests empty default/custom stores, retained matching sources with
capture on/off, and a retained new source with capture off. Native recovery
covers replay and restart/pause/resume. Native requests assert no process launch
and eight seconds, and health answers with zero launches. Deadline refusal, a
response deadline with a late worker (the writer slot is held until it exits),
injected worker faults and concurrent writers are covered by the portable
`managed-step-http.test.ts` and `managed-request-worker.test.ts` fixtures only;
no native case injects them.

The format-2 migration journal provides bounded strict parsing, canonical
target/request digests, consistency/transition validation and private no-clobber
publication with compare-before-replacement. Reads reject unsupported state,
foreign scope, hard links, retained publication stages and old configuration
locks. Setup and managed-step status have one separate read-only observation:
the first no-clobber journal checkpoint, verified against its byte-derived
staging name and both native link identities. Only an explicit matching step
request can settle it, after current consent/target checks and acquisition of
both scope and Store writer slots. A bounded routing hint can find a custom Store
after restart, but only the fenced worker can authorize unlinking. Settlement
removes the one verified sibling and rereads through the ordinary reader;
ordinary admission and all other publication refusals stay in place. See the
[recovery table and test outcomes](../setup/managed-steps.md#bootstrap-recovery-and-retained-limitations).
Post-write validation rereads the filesystem and reuses no earlier result. These helpers do **not** admit a Store or authorize a saved
claim: full fresh lifecycle/Store checks and writer fencing remain engine duties.
Cold progress projection reports capture as unknown unless supplied a fresh
observation. Both journal families are integrated through the same worker/fence;
format 2 stays migration-only and neither parser accepts the other family. Older
readers that predate format 3 refuse it, even complete records. Readers that
predate volume evidence also refuse enriched format 2 or 3 rather than treating
the journal as absent.

New reviews can bind private, versioned volume evidence into the format-2/3
target digest. On Linux, bounded unprivileged Node filesystem reads correlate
each derived path to a directly mounted btrfs subvolume and its single backing
device. The evidence combines filesystem UUID, persistent subvolume ID and
independent backing-disk identity, including the partition extent when applicable.
A mount path or filesystem UUID alone is insufficient. A nested subvolume gets
no proof from its parent's mount. Ambiguous or unprovable layouts, including bare
loop and multi-device mounts, do not enroll. The reader starts no process, opens
no raw block device and exposes no mount or hardware identifiers in public
output. Other filesystems and Windows/macOS retain their existing checks.

Only a historical-to-live comparison can accept a changed device number, and
only with a fresh positive match for that path and all other checks intact.
A snapshot differs by subvolume; a block copy on another disk or partition
differs by backing identity. This is not detection of an image restored in place
on the same backing extent. Missing or mismatched recorded evidence refuses
even if the device number is reused; unanchored objects and older journals keep
strict comparisons. A batch may share observations but cannot share authority
between targets or across writes. Live race checks and saved-to-saved comparisons
remain exact. The completed format-3 status exception is still observation only,
never proof for an effect.

This applies to fresh creation/reconnection, publication and retained objects,
as well as migration discovery, removal and receipt validation. Keep the state
and retry explicitly only after original storage is verifiable at the reviewed
paths. A code rollback retains all state; roll forward to a compatible build
without rewriting or down-converting the journal. See
[Setup recovery](setup.md#continuing-unfinished-setup-after-a-device-number-changes).

The lifecycle owner exposes a one-file removal foundation, using the frozen
original manifest and native claims. Every request validates the remaining full
owned set, retained releases and actual Store/source. Missing files are accepted
only at previously completed positions or for the exact current removal intent;
a replacement object, foreign entry, changed release, alias or on capture bit
refuses. The manifest is last, immutable payloads/history are not removed, and
the owner changes neither capture nor the journal. After an unlink it returns
unknown capture; completion publication must freshly validate the remaining set.
Portable tests cover each of the six discovery files interrupted before/after
unlink and the complete admission/intent/effect/checkpoint query accounting.
The `record-removal` owner now covers empty-directory removal and idempotent
history recording. Its intent retains the original directory object and the
same-file history prefix/event digests. The event includes the operation identity
and the intent's fixed observation time, never a new retry timestamp. After rmdir,
another fresh full validation precedes append. Interrupted work accepts only the
exact event in that same owned history file; later appends are allowed after that
proven prefix, but replacement, duplicate events and partial lines refuse without
repair. History reads are bounded by the journal byte limit before effects.

For this two-subeffect unit, unsequenced intent publication has no separate
post-publication scan: the effect admission batch reads back and compares the
durable intent before rmdir. Settled checkpoint publication still verifies its
write. This coalesces reads, not authority across writes. The complete
record-removal request, including both journal writes and the fresh check
between rmdir and append, starts no process. The private step
engine now uses these owners; the old monolithic route is not made resumable.

The format-1 upgrade writer accepts only an explicitly reviewed initial prepare
checkpoint for the same binding and legacy identity. It freshly validates either
the complete intact legacy claims or the same-file retained removal receipt; a
coarse removed phase alone is insufficient. Receipt-proven removal freezes the
five-step prepare/expectation/publish-binding/enable/reconcile plan, with unknown
capture, and repeats no disable, deletion or history append. Intact discovery
retains the full plan even if the old coarse phase says removed. The only upgrade
effect replaces the old journal atomically. Complete old records, different
selectors, retained stages/locks and unsupported records refuse. The private
worker supplies consent, fencing and lost-begin-reply handling; this writer never
runs automatically on startup. Portable tests assert that admission, upgrade and
checkpoint start no process.

`readRemovalReceipt` returns the specific same-install history event and a freshly
validated native file claim for format-1 recovery. It refuses remaining discovery,
wrong Store/source identity, replacement, aliases and lost/changed receipt text.
Later appends are accepted only in the same owned private history file with that
exact event still present. It does not turn the earlier boolean `removalRecorded`
observation into authority and performs no migration effect.

### Existing reporting and storage owners

- plugin/index.ts registers one namespaced codemode:false report tool and inline
  skill. It gets actual caller IDs/agent from invocation context and refreshes
  authoritative session/location/project/parent metadata on each call. Ancestry
  lookup is bounded32, cycles/errors stay unknown. No activity/message scraping.
- plugin/activation.ts adds advisory native primary-context/post-execute hooks.
  Verified source/session, enabled capture and effective report-tool availability
  are required for guidance. Generic guidance/file hints need only the current
  authoritative session for delivery. A qualifying plan write can also flag its
  exact verified direct parent in the same project and lexically normalized
  absolute directory, or another host-listed directory of that project,
  excluding immediately visible cycles. This relay performs
  no session listing, grandparent traversal, plan scan or tool/authority change.
  The first primary attempt after an observed successful
  compaction may additionally resolve bounded ancestry and read `Store.resumePlans`.
  A narrow read-only callback is the only recovery Store access, never the report
  executor or capture path. A bounded single-row enabled query is sampled at hook
  boundaries, including after awaited writer/parent or recovery lookups. Reporting still performs its unchanged
  assignment/ancestry/capture checks.
- `Store` in shared/store.ts is the one entry to mutations, counts,
  assignment/lifecycle validation, immutable revision snapshots, operation
  receipts, source namespaces, captures and capture-enabled control. No
  await/file/network work inside transactions. Callers import only shared/store.ts;
  the work behind it is split by job:

  | Module | Job |
  | --- | --- |
  | `store-open.ts` | Filesystem admission, identity checks, opening, first creation |
  | `store-transaction.ts` | The version-checked transaction and SQLite error mapping |
  | `store-plans.ts` | Reading one stored plan, its summary and the reply envelope |
  | `store-mutations.ts` | Plan changes, user cancel and delegation validation |
  | `store-handoffs.ts` | Writes that change a plan and its run evidence together |
  | `store-lists.ts` | Plan lists, candidate windows and directory filters |
  | `store-reads.ts` | Detail, relations, graph and captured document |
  | `store-history.ts` | History, activity, task reports, insights and change digest |

  A service projection that queries the connection itself uses `Store.read`: one
  plain read transaction with no version check and no error mapping, so each
  projection keeps its own. It never nests; inside another transaction it fails
  and leaves that transaction open.
  `shared/progress-resume.ts` supplies the internal source-bound active-plan
  projection on this same connection/read transaction, not a public discovery API.
- plugin/document.ts asserts caller read permission on both requested and
  canonical paths through the supported ctx.permission.assert tool-source API.
  It then opens O_NOFOLLOW/nonblocking, verifies the actual opened target via
  /proc/self/fd before bytes, and checks inode/mtime/ctime/size again after reading.
  UTF-8 and text limits are enforced; symlink target changes require rebind.
- service/server.ts reads the same store through fixed bearer/loopback routes.
  SetupController delegates only validated product operations to setup/lifecycle.
  The service never exposes project files, shell, SQL or generic fetch APIs, with
  one exception: the four fixed OpenSpec read routes return read-only text of
  regular files under the `openspec` folder of a directory the request names
  (see [OpenSpec change reading](#openspec-change-reading)). Still no shell, SQL,
  fetch or general file endpoint; the command route's own bounded reads outside
  that folder (a package manifest, the head of a script or program, a worktree's
  `.git` file) are never returned.

Caller permission evidence: pinned2.1.4 SDK permission/tool types and official
V2.1.2 permission.assert docs (Context7), plus file/permission regression tests.
The SDK supplies authorization, not an atomic file reader; the opened-target
checks are our enforcement boundary. Strict capture supports Linux and native Windows; other
platforms return unavailable before reading. No cross-host/container/NFS support
is claimed. Historical plugin/runtime tests used independent OpenCode2.1.4, no
models. Current managed web/native-backend evidence uses independent 2.2.7; see
the [compatibility scopes](compatibility.md#managed-companion-acceptance).

### OpenSpec change reading

The service can read the OpenSpec changes of one directory a request names. This
is the first route that opens a directory named by a guest, so it sits behind its
own trust boundary and is split into components that each own one duty. The wire
contract, bounds and codes are in
[the contract guide](contracts.md#openspec-change-reading-additive-v2-read-revision-1);
this section records who owns what.

| Component | Owns | Does not |
| --- | --- | --- |
| `service/openspec-root.ts`, the **confined reader** | Validating a named directory, requiring a real `openspec` folder directly inside it, and every read, listing and walk below it; the bounded no-link reads the command route needs outside a root; root tokens. The only code that opens a file for reading | Accept an absolute path or `..`; follow a link; return a canonical path outside `ConfinedRoot.facts` |
| `service/openspec-files.ts`, the **file route** | The default schema's rules, archived changes, documents and the pure task and heading parser (also applied by the facade to the command's tasks) | Import a file-system or process module (a source scan in its test keeps it so); write |
| `service/openspec-precheck.ts`, the **check before a command** | Deciding whether the files a command reads by itself, for a root and for one change, are ones the service would read | Open a file; import a file-system, path or process module; decide the route |
| `service/openspec-resolve.ts`, **command resolution** | Deciding which program file would be started and in which form, or a fixed refusal | Start anything; open a file except through the confined reader's bounded read |
| `service/openspec-runfolder.ts`, **run folders** | Creating, validating and removing the runtime folder, its `runs` parent and each run folder with its link; clearing leftovers | Start anything; remove recursively (its file-system interface has no tree removal and a source scan asserts it) |
| `service/openspec-cli.ts`, the **command runner** | Starting and stopping the command, the environment, version verdicts, and mapping replies after checking every reported path. The only module that refers to a process-starting interface | Open a file itself; receive an archived name; use a shell |
| `service/openspec-evidence.ts`, the **evidence lookup** | Linking reported plans and tasks to a change by existing Store reads | Open, `stat` or resolve a recorded path (it imports no file-system or path module); write |
| `service/openspec-read.ts`, the **reading facade** | Strict request parsing, choosing and stating the route, heading enrichment, sending every archived detail to the file route, sharing or refusing concurrent reads, the request timer, the conflict check, and assembling replies within the budget. It imports no file-system, path or process module | Reveal a path; refuse a reply as too large |

Every request is handled the same way: the request shape is checked (unknown keys
refused at every level), the directory is opened afresh by the confined reader,
the root token is compared, the named change must be in the service's own listing,
the read runs under the request's own 15-second timer, the root is identified
once more (`conflict` when it changed), and only then is the reply assembled.
Reads are asynchronous and never block the event loop; health stays cheap and
starts nothing.

- **Route choice.** With a command route supplied, the facade first asks the
  runner to resolve and probe the command. A command that cannot be used (not
  found, an unsupported form, an untested or mismatched version, a run folder or
  link that cannot be made) gives a file reading that names the route reason.
  An untested plain manifest version is refused without starting the command.
  A refusal for an untested release keeps the validated plain number, when
  available. A tested report that disagrees with the manifest gives a mismatch
  without a version number. No raw diagnostic text goes in the reply or the service log. A
  failed version check can use the worktree file route within the remaining
  request time. It reports `version-check-failed`, no version and the fixed
  cause in incomplete coverage. A continuation keeps that cause and stays on
  files until a fresh read. Stores are unavailable, not an empty registry; a
  requested store never gets the worktree's files. Document and evidence reads
  still revalidate the root token and change identity. A command that was used and then failed
  keeps `route.kind` as `command`, marks the reading incomplete with the reason,
  and shows file facts beside it as limited to the default schema, never as a
  complete reading. Without a command route (`command-disabled`) the file route
  answers and stores are unavailable.
- **Check before a command.** After the route is chosen and before the first
  command that reads the root, the facade checks the files that command reads by
  itself (the rules are in
  [the contract guide](contracts.md#confinement)). A list checks the root and
  then every change; a single change checks the root and that change only, so it
  is never held back by another one. When every change passes, a page is `list`,
  `status --all` and one `instructions apply` per change. When one does not, or
  holds a link the command may refuse, the page takes its names from the service's
  own listing and runs `status --change` and `instructions apply` per change; the
  refused change is read through the files with the reason among its gaps. A
  refusal of the root shows the whole list from files, under `c1.` continuations,
  so that every change stays reachable and each page makes the check again. The
  check looks at entries and does not open them, stops with the request's timer
  and is made once per request: a local process that swaps a file after it is
  outside what it protects against.
- **Version probe memory.** Requests share an in-flight check of the same
  installation. A final exit or start failure, command timeout, output
  overflow or unusable reply is remembered for 30 seconds in the existing
  bounded service cache; an installation fingerprint change is checked
  immediately. Retry after expiry can recover without a restart. While a
  fingerprint is remembered, log the first failed check once (only the event
  and fixed reason, no output, path or fingerprint). A detached waiter, changed
  root or run-folder refusal is not an installation failure.
- **Concurrency.** With a command route, one read per root runs at a time: an
  identical request joins it, a different one is refused `busy`. A stale token
  never waits for a valid one. Worktree document reads are file reads and take no
  slot. At most two commands run at once across all roots. A list page reads two
  changes at a time and takes their rows in the page's order; both have ended
  before a conflict is answered.
- **Mapping.** Counts come from the apply reply's `progress`, never from the
  number of listed tasks; headings come from the file route's parser applied to
  each tracked task file, read through a view of the confined reader that can
  reach only the change's own folder; the document list is the file route's (it
  mints and resolves the ids). When the command names a schema other than the
  default (or reports a file outside the default layout), the route is asked for
  `otherFiles`: it then also walks the change
  folder through the confined reader (same bounds, no dot-segment name, not
  `specs/`) and lists what the default layout does not name as `artifact`
  documents. The facade names each by the artifact whose reported files hold it,
  marks a tracked task file as a task file (not read when the reading could not
  read it), lists an artifact without a file as not written, and adds a gap for any reported
  artifact or task file the list lacks, so a custom-schema reading cannot be
  complete with fewer documents than the command named. A document read asks
  for the same listing (a document id is only resolved against a rebuilt
  listing of its own change, never decoded). Exact counts are never shown beside a task file
  that could not be read, whoever found that out. An archived change, or a change
  whose name does not match the name pattern, is read through files and is never
  a command argument. The runner, file parser and facade preserve length cuts
  (`textTruncated`) separately from character replacement (`lossy`). An apply
  reply that names any task outside its change is refused whole (the reading
  is then incomplete, not one that silently lacks a task). A blocked apply
  with no tracked file is counted as not written only when the status shows
  every required artifact without output; otherwise its counts are a lower
  bound. The pure rule is shared without importing the process runner into
  the facade. A reply that names no usable schema gives a `schema-unresolved`
  gap and an unknown stage. The store
  list is budgeted, and every read of a store's change, a joined one included,
  is checked against both roots before its reply is returned.
- **Reply budget.** A change that does not fit keeps the full stage and counts,
  but names the lists it had to cut. The retained apply-missing list never
  includes requirements dropped from the retained apply-requires list. Task
  rows keep their own source paths even if task-file entries are omitted.
- **Timer.** A request that runs out of time returns what it has, marked
  `request-timed-out`. A list page that dealt with at least one change continues
  after the last of them; with none there is no continuation, because the same
  one would lead to the same place. A command is not started once the timer has
  ended. The request's timer is handed to the probe and the store list as an abort signal.
  It detaches that request from a shared version probe without disturbing other
  waiters; the probe keeps its own command deadline. A command owned by an
  ended request is stopped and its slot freed.
- **Evidence** is its own route because it depends on the Store: a Store that
  cannot be read must not hide the change's own facts. It reuses the change read
  of the same identity, so a change and an evidence request share one command
  read, and it answers the Store's binding and unverified-source refusals.
  The Store selects candidates in one bounded snapshot of both archive
  states. With the production rollback journal, the reader's shared lock
  makes a concurrent writer wait to commit until the read finishes.
  Both the validated request spelling and the resolved worktree root
  share the same priority budget; a store change uses only its own validated
  root. Candidate paths are the canonical text of saved captures supported
  by the current binding, not session directories or paths retained after a
  failed rebind. After detail and timing reads, the Store rechecks the plan
  revisions and cleanup generations of both linked and ambiguous candidates
  before the evidence is returned.
  Text matching needs the whole source task set, with neither cleaned nor cut
  task text. This is checked on the source reading before reply assembly;
  incomplete task lists do not prove mismatches. Normalization ignores one
  outline marker, but preserves a bare leading number such as the `3` in
  `3 retries`.

**Processes.** The runtime starts no process except while answering an OpenSpec
read, and then only the declared `openspec` command, `node` when `openspec` is a
Node script, and on Windows `taskkill` to stop that command (see
[the contract guide](contracts.md#command-route-permission-and-enforcement) for
the exact rules). Health, Setup, permission checks, capture control, reporting,
the companion, every Store read and every OpenSpec read answered through files
start none, on any system. The portable static check allows exactly
`service/openspec-cli.ts` to refer to a process-starting interface (including
the runtime's own spawn interfaces), and the dynamic checks
spy on every process entry point, including starts from worker threads, on the real service.

**Retry of a quick failure.** Every command the runner starts is read-only, so
the runner starts a command once more, as a new process, when it exited with an
error within `quickFailMs` (two seconds) with no JSON on stdout. This was added
for an intermittent early exit of OpenSpec 2.2.0 on Windows that left an empty
error stream and cleared on the next start. The retry waits `retryDelayMs` (a
tenth of a second) or the end of the request, whichever comes first, and starts
nothing once the request's timer or the service's shutdown has begun. Deadline,
output-limit and request stops, a start failure, a refused form and any parsed
reply, error entries included, are never retried; the retry is never retried; and
a successful read starts exactly its planned commands, so the launch counts above
and in the compatibility guide are unchanged. The runner's observer gets a
`failed` event (`exit`, `error`, `start` or `error-reply`, with exit status,
elapsed time and output size, never output text) and a `retry` event; nothing
reaches a reply, and the `openspec-cli-real` recording wrapper records, for a
failed command, only a fixed command label, exit status (or a standard start
error code when available), elapsed time, the stdout and stderr byte counts, the
kind of reply (`none`, `incomplete`, `error` or `normal`; output over the limit is
`incomplete`), and a fixed stderr classification. It
never prints output text, arguments or paths.

**Ending the service.** SIGTERM and SIGINT first stop every command still running
(its process group on POSIX, `taskkill` on Windows, by the rules of any other
stop), start no new one and remove their run folders, then close the server. The
whole is bounded (a few seconds): a command that cannot be ended keeps its folder
for the next service run to clear by the leftover rules, and the service exits 0
regardless.

**Run folders and the working directory.** Every command is started in a run
folder under the service runtime folder, never in a worktree or a store, so that
start-up configuration files in a repository are not loaded and the code they name
is not run. The runtime folder is product state of its own (see
[the setup guide](setup.md#openspec-changes-command-permission-and-runtime-folder)),
created lazily by the first command and never by health, Setup, status or
inspection. The run folder holds one link to the root's confinement base, or
nothing, and is removed only after the command's exit is reported, link first and
as a link, then the empty folder. The runner calls `unchanged()` after a command
returns and discards the reply as a conflict when the root is no longer the one the
read started with. An error while removing leaves the folder as found, records a
fixed diagnostic and never retries recursively.

The service logs the shared first-command cleanup result even if the command
stops waiting before it finishes. A completed or 1,000-entry-capped scan logs
the removal count and groups retained entries by fixed reason. If validation or
listing prevents that first scan from examining the folder, the service logs
`unexamined` once until a scan completes. An acquisition refusal logs the fixed
reason and an allowlisted runtime-folder filesystem cause (`EACCES`, `EPERM` or
`ELOOP`) when known. The same reason and cause are not logged again until either
changes or an acquisition succeeds. Protected-folder discovery logs separately.
No paths, entry names, command output or exception text enter these diagnostics,
and replies are unchanged.

**Limits stated, not hidden.** The runtime folder's owner and mode are checked on
Linux and macOS only; on Windows only that it is a real directory, not a link, on
a drive-qualified path. The Windows reader inspects symbolic links and junctions
(other reparse points are not detected) and a link swapped in between inspection
and opening is a remaining race. When `taskkill` is unusable, a process started
by a stopped command may outlive it. A native launcher that starts another
program cannot be told from the command; what covers it is the working-directory
rule, the fixed arguments and the process-group or tree stop, not the form check.

## Directory-filtered plan reads

Plan lists and the OpenSpec plan lookup select a plan by its own directory or by the
recorded directory of its coordinator, a linked session or a session credited with
a contribution, always within the plan's source. The filter starts from each plan's
own sessions and looks each one up by primary key. It must not start from the
sessions recorded in the directory: that costs plans × sessions × contributions on
a query every open view repeats. `tests/backend/plan-directory-filter.test.ts`
checks results against a plain reference and the SQLite query plan, not wall time.

## Staged upload retention

A commit needs every chunk staged at the plan's current revision, so a chunk staged
at an earlier one is dead. Each accepted report deletes its own plan's dead chunks
(a commit's own included) and examines at most 32 others from a random place in the
table, deleting those whose plan has moved on. Chunks at the current revision stay.

Only an upload whose plan was never created is dated, because chunks have no time:
it goes once the first report accepted after the plan's last stage receipt is 30
days old. Stage and delegation receipts name a revision they did not create and do
not count. The lookup is bounded; without an answer the upload stays. There is no
timer, no work on reads and no schema change. See `shared/staged-uploads.ts`.

## Receipt lookup index

The ordinary, non-unique `receipts_source_oid ON receipts(source, oid)` index
narrows the cross-plan handoff replay lookup to one source and operation ID before
checking the child identity. It is a physical optimization: protocol/base schema
remain **2**, with no changes to receipt bytes, replay hashes or report authority.

Store creation installs the index in the creation transaction. Companion
activation installs it idempotently in the same `BEGIN IMMEDIATE` transaction as
the run extension; a failure rolls back both. Ordinary opens validate an existing
index without DDL and accept its absence. Read-only opens, service reads and setup
inspection do not install or repair it. Setup inspection of an existing store
therefore leaves its index state unchanged.

The owned name must identify an ordinary, non-partial index on exactly `source`
then `oid`, ascending with BINARY collation. A conflicting object, case variant
or incompatible index fails closed with `schema`, without repair. The exact
`runs_*` and `cleanup_*` namespace checks are unchanged.

Unmodified 1.3.0 readers and writers work with or without this index, including
already-open writers, combined handoff replay and cleanup. SQLite maintains it
for older writers; downgrade keeps the index rather than down-migrating or
rewriting stored facts. Reactivation validates and reuses it. This compatibility
claim concerns the index only, not unrelated run-format changes.

## Identity, attribution and finish

Store UUID and source UUID are durable. Source is an explicit confirmed canonical
config/data scope, not PID/port/title/project path. Multiple installations using
the same scope in one store reuse its namespace. Plugin verifies its resolved
stable XDG config/data roots against the descriptor; unsupported DB/config-dir
overrides fail binding rather than guessing. The descriptor pins store ID and
protocol/schema; a foreign store or future schema is never reset or migrated.

Service sourceBinding is the explicitly configured local scope and carries a
distinct verified boolean. SDK coverage is separate: navigation needs matching
binding/source plus a session verified in the CURRENT host. Other sources stay
readable. Source IDs alone are not universal host identity; UI generation changes
must retire cached responses. General custom/channel/platform roots remain
unverified until their effective paths are supplied/confirmed and producer checks
match. No source authentication discovery is in production code.

Each plan has independent owner/session/source/revision/structuralRevision. Only
actionable tasks count; skipped separate, groups/contributions never inflate.
Children need explicit coordinator links and authoritative ancestry; only assigned
task changes are allowed. Parent relays label reporter and attributed child and
validate assignment/ancestry. Unknown children can start independent work, never
silently merge. Coordinate structure/delegation/finish only; late writes to closed
plans refuse. Successful finish requires at least one non-skipped task and none
remaining. Cancel/fail preserve unfinished work. Reopen is explicit; staged chunks
on a closed plan require reopen on staging and commit but do not reopen alone.

Coordinator `finish` may include 1–50 unique existing task `changes`, validated
through the ordinary change path. The existing transaction applies those explicit
statuses before validating the requested outcome, then saves the direct
contribution, receipt and closure together in one ordinary revision (no structural
revision increment). Any refusal rolls back both components. Receipt `changed`
and contribution item IDs retain the changed tasks. Full-input idempotent replay
returns the original receipt; altered reuse refuses and conflicts expose the
current revision, never silently rebasing. Groups and unknown IDs keep the
ordinary task-ID recovery hint. Omission retains ordinary finish behavior;
children cannot finish or relay a finish. No schema, receipt format or protocol
version changes. See [atomic coordinator finish](contracts.md#atomic-coordinator-finish).

The authenticated [user cancellation route](contracts.md#quiet-plans-and-user-cancellation-additive-revision-1)
uses fresh Store admission and a separate `Store.cancelPlan` write transaction,
not the agent report path. It verifies the reviewed store and bound source,
recording, cleanup and progress pins. It appends one ordinary revision and a
receipt without opening the source file or writing a session contribution. Closing
clears current blockers, not task statuses or prior snapshots. The revision actor
is server-authored and history projects only the fixed user discriminator.
Cancellation and agent operations share the receipt key but use separate hash
domains. Replay cannot bypass authority or archive/delete fences or close a
reopened plan again. Dispatch binding cannot cross a closed revision: the active
lifecycle and complete intervening-revision proof are still required.

Moving a session preserves plan identity and contributions. Each report refreshes
authoritative location metadata without changing the bound document path. If the
document stays in the old worktree, it remains the source; a relocated document
requires an explicit new binding rather than silently following the move.

## Assigned-child reports and combined handoff

The existing activation/read owner supplies a bounded current assigned-task brief
only after dispatch binding is verified and the child actually has the report
tool. Binding is established by the dispatch after-hook, so a first execution can
finish before receiving this brief. No preparation/resume automation or inferred
report repairs that gap. Coordinators declare before dispatch; children read fresh
revisions and report actual working, done or blocked states for assigned tasks only.

The handoff router accepts optional `taskUpdate:{plan,rev,changes}`. The Store's
transaction-local task/claim/receipt path commits both components atomically with
ordinary child authority, capture permission and lifecycle fences. Success returns
`handoff` plus `taskReceipt`; the task contribution is direct, not a parent relay.
The router reuses ordinary reporting's guarded native identity for combined
handoffs, so an explicitly linked/bound child can report across directories,
worktrees and projects with verified ancestry and current assignment. It does
not require a second same-location identity lookup or relax same-source,
revision, task scope, capture/document permission or automatic-binding checks.
Bare handoffs remain claims only. Full-input receipt replay cannot upgrade a bare
claim, reapply pruned task changes or infer success from an older claim hash.
Conflicts remain visible and require an intentional fresh operation. See
[the handoff contract](contracts.md#optional-authored-child-handoff) for retention,
mixed-writer and independent claim/acceptance/task semantics.

## Opening Store files

Only SQLite may open the Store database or its `-journal`, `-wal` and `-shm`
files. Do not open them with `node:fs`, not even to read, copy, hash or sync them.
On POSIX, closing any descriptor of a file drops every lock the process holds on
it, in all threads, whatever mode it was opened in. Another process can then
write in the middle of an open transaction, which can damage the database.
SQLite keeps account of its own descriptors, so opening and closing further
SQLite connections is safe. `lstat` and `realpath` open no descriptor and are
safe too.

- `admitStoreFilesystem` checks type, links, privacy and identity with `lstat`,
  refuses a file shorter than 512 bytes (the smallest SQLite page) as `corrupt`,
  and lets SQLite compare the 16 header bytes through a read-only `immutable=1`
  connection. That connection takes no lock, ignores sidecars, writes nothing and
  reads the header from disk. It decides nothing but the header.
- `openStore` compares the identity of the folder and the file again after SQLite
  opened the path, before the first use.
- `createFresh` reserves the file with an exclusive create and closes that
  descriptor before SQLite opens the file. SQLite's commit syncs the file; the
  parent folder is synced afterwards.
- Code that reads a file chosen by a request (document capture, OpenSpec reading)
  refuses the name of a Store file (`isStoreFile`) before opening it.

`tests/backend/store-lock-safety.test.ts` checks the locks from a second process
and lists the source files that may open files at all.

## Storage and document consistency

Explicit plan cleanup is the bounded exception to default history retention;
see the frozen API and fixture in `docs/contracts.md`. `shared/cleanup.ts` extends
the existing Store owner, not a second storage engine. Cleanup format1 is additive
to schema2 without changing legacy columns/order or stored snapshots. First-use
read-only preflight precedes a private verified `VACUUM INTO` snapshot outside the
write transaction. Under `BEGIN IMMEDIATE`, eligibility, store/key, progress revision
and cleanup generation are checked again before DDL/action commit. Backup/init
failure never auto-restores or resets data; a race can leave a private recovery file.
Snapshot privacy reuses `shared/platform.ts`: POSIX owner/mode checks, or Windows
native object and hard-link checks. An exclusively created Windows backup inherits
the parent folder's default permissions and is checked before copying any
content and after snapshot completion; ACLs are never queried or repaired.
Hard-linked Windows source state refuses without activating cleanup.
Archived directory filters retain the base's Windows separator/drive spelling
equivalence without folding directory-name case or probing presentation paths.

Ready health advertises `planCleanup:1` and the independent `planCleanupActive:1`
fact. The latter permits archive/delete with literal `active:true` only for
in-progress plans; omission preserves the earlier closed-plan eligibility.
Restore refuses the field and accepts any archived lifecycle. The acknowledgement
participates in replay identity without changing hashes for earlier requests that
omitted it, receipt shape, error codes or cleanup format1.

Archive/restore write only separate cleanup metadata; archive freezes progress
regardless of lifecycle. Restore preserves that lifecycle and progress revision.
An active archive also retires pending/reserved delegation authority in the same
transaction without rewriting guarded report receipts. Deletion's existing intent
trigger removes the same authority; session-owned runs are retained. Delegation
checks cleanup before replay, and restored retries explain the consumed intent as
retired rather than reviving it. No run or cleanup storage format changes.
Delete removes the key's contributions/revisions/captures/chunks/receipts/plan in
foreign-key-safe order and retains a minimal replay tombstone. Persistent main-DB
INSERT/UPDATE guards cover plans, chunks, captures, revisions, contributions and
receipts, including both identities on UPDATE. Already-open old writers are fenced
by SQLite itself; transaction rollback removes preceding partial capture writes.
New writers check cleanup state before ordinary receipt replay. No normal GET,
startup or report initializes this extension. Future/inconsistent extension formats
are refused, not repaired. Rollback retains all guards/tombstones; old readers may
show archived work, never deleted payloads. A 1.5.0 service cannot restore an
archived in-progress plan (`closed`); restore such plans before rollback when
they must remain reportable. No secure-erasure claim is made for
free pages, journals, recovery backups or filesystem snapshots. Original source
files and unrelated records are never deleted.

Focused safety/API checks:

```sh
node --experimental-strip-types --test tests/backend/plan-cleanup.test.ts tests/backend/production-storage.test.ts tests/backend/production-contract.test.ts
node --experimental-strip-types --test tests/backend/plan-cleanup-service.test.ts tests/backend/production-service.test.ts tests/backend/service-recovery.test.ts tests/backend/task-timing.test.ts
node --experimental-strip-types --test tests/backend/plan-cleanup-active-read.test.ts
node --experimental-strip-types --test tests/backend/windows-platform.test.ts
```

The test-only legacy driver extracts **unmodified** Store/progress source from
repository object `498c7e58fc0b53b21edfe71b3ba4abbcca3faee6` into disposable roots.
It runs in separate Node processes both before and after extension activation;
it is not today's Store with checks disabled. This compatibility test needs that
Git object (a source export without Git cannot run it); it does not claim every
historical binary/runtime is certified. Fault checks combine actual process kills,
SQLite lock/page-capacity failures and explicitly labelled snapshot-boundary fault
injection. All history/config/backup fixtures are synthetic and removed on teardown.
The built-entry check is opt-in with `CP_BUILT_SERVICE=1` for stable-input
integration; it restarts the actual service against the same disposable store.

Schema2, prepared statements, foreign keys/check constraints, default rollback
journal,1-second busy timeout. BEGIN IMMEDIATE mutation rechecks enabled/revision,
validates whole batch and writes state/history/attribution/capture/receipt before
COMMIT. Receipt is returned only after commit. Same caller/oid/semantic input
returns original receipt; altered reuse refuses. Expected-revision conflict
returns current revision. No automatic mutation retry, overwrite or history pruning.

### Brief Store contention

The guest's ordinary progress list and detail (including a display refresh's
plan head) can retry an explicit HTTP `503 {"error":"busy"}` once after a brief
yield. Paging and revision restarts share that retry and the original guest
request time budget. The owning reading generation must still be current, and
the normal response identity, revision and paging checks still apply. A display
head with a newer poll already queued leaves the next attempt to that poll. A
second busy remains a busy failure with the existing Try again action, not an empty
read. Health readiness, Setup admission and its coordination-port refusals,
transport failures, cleanup action counting and all mutation calls do not enter
this retry path.

The companion retries only the `op:read` Store detail call, outside its failed
transaction, within the original detail budget and after rechecking the active
binding. It does not rerun executor initialization, session discovery, capture
permission or any report mutation. A remaining `{"error":"busy"}` has the same
shape as before. It is not a receipt or evidence of success or data loss.
After contention clears, check current progress; retry unchanged input with
the same operation ID deliberately if appropriate, or use a fresh operation
ID and current revision for changed input. The service's wire errors, rollback
journal and one-second SQLite busy timeout are unchanged.

Capture/read happens outside the write transaction. Store revalidates revision
and source binding inside it, so concurrent rebind/status updates cannot attach a
capture to a silently changed plan. Failed document reads still commit otherwise
valid reports with diagnostics, retaining last valid bytes/hash/capture ID.
Source paths are absolute stable references and never rewritten on session move.
Changed unconfirmed documents mark checklistSynchronized=false; no Markdown parse.
Unchanged hashes reuse immutable captured bytes and update checkedAt, not body
duplication. Document pagination may pin immutable capture IDs. Current-file state
always says not-rechecked between reports, never stale/stuck from age alone.
Consumers show the last successful capture time and last check time separately;
current file contents remain unverified until rechecked under the same permission
and size bounds. Age alone cannot prove that the document and checklist differ.

## Adopted bounded defaults

### Read-only plan change digests

`Store.changeDigest` owns a single read transaction; `shared/change-digest.ts`
owns pure validation, task classification, endpoint causes and bounded aggregation.
`GET /v1/change-digest` is capability-gated by `planChangeDigests:1` on ready
health responses. Its frozen wire types, fixture excerpt and error discipline
are in `docs/contracts.md`; types are re-exported through `shared/progress.ts`.

The transaction checks store identity, live existence/metadata and cleanup
generation, then validates the pinned target before any history scan. No baseline
means initial target-only counts. Otherwise a separate baseline lookup can supply
exact endpoint causes even if the intervening scan is partial. Starting at target,
point lookups walk backward one revision at a time; only validated adjacent pairs
produce events. Missing/invalid predecessors stop the contiguous suffix, never
bridge to the direct baseline. A suffix includes its predecessor before claiming
the first transition. Snapshot identity, safe revisions/structural metadata, ISO
timestamps, item IDs/kinds/statuses/titles/parents/dependencies, uniqueness and
structural cycles are validated; regressing chronology/structural metadata stops
comparison. Unknown history is explicitly qualified, not treated as no changes.

There are at most 128 interval snapshot slots plus one baseline lookup, sharing
8 MiB of actual snapshot input. SQL projects byte length and returns text only
when it fits the remaining budget, before JSON parsing. Baseline reuse does not
consume bytes twice. Live existence/cleanup metadata is a separate fixed lookup.
The scan keeps only endpoint and adjacent working snapshots, not a history array.
Up to 1,000 items per snapshot bound validation/comparison. Aggregation retains
the 50 most recently highlighted task identities, at most four references each,
while counting all proven events. Untracked omitted identities are an indicator,
not an invented distinct-task count. A final UTF-8 serialization cap removes
least-recent rows until the body fits 256 KiB; summary and qualification survive.
`work` counters make the input limits directly testable, not timing-dependent.

All operations use the existing connection/read transaction. Read-only Store
mode works without creating schema, cleanup state, receipts or checkpoints.
No source-document filesystem reads/capture, retained Store, service cache,
report operation, viewer table or migration exists. List polling does no digest
work. Archive/restore retain snapshots and baseline identity; delete invalidates
new reads. A reply captured before a concurrent write remains pinned; consumers
still retire it on authoritative identity/cleanup/lifecycle changes.

Focused verification (disposable synthetic SQLite/loopback HTTP fixtures):

```sh
node --experimental-strip-types --test tests/backend/change-digests.test.ts
node --experimental-strip-types --test tests/backend/change-digests-service.test.ts
node --experimental-strip-types --test tests/backend/change-digests-service.test.ts tests/backend/plan-cleanup.test.ts tests/backend/plan-cleanup-service.test.ts tests/backend/production-storage.test.ts tests/backend/task-timing.test.ts
```

Tests cover transient/reversed changes, independent endpoint scope causes,
same-status/replay suppression, staging, gaps/corruption/missing endpoints,
safe-integer parsing, input/output caps, SQL/source-byte immutability, cleanup
continuity, source isolation and a real independent WAL writer at a labelled read
transaction seam. The 1,000-item maximum-title history is a labelled direct SQL
fixture for budget verification, not a claim that any one report bypasses the
existing request/chunk limits. No wall-clock performance gate is used.

### Deliberately reported blockers

The additive blocker revision in `docs/contracts.md` extends schema2 JSON
snapshots only. `parseRequest` and the registered report schema accept optional
`blocker` on task items/changes; the real plugin executes the same parser and
transactional Store path. `BlockerRequest` names the additive request contract.
Only `category`, `reason`, `nextAction` are input content. Category is one of
decision/dependency/review/external/other; prose is nonblank, NUL-free and at most
512 JavaScript code units per field. Unknown keys and incompatible destinations
fail atomically. Change status remains required. Existing receipt, assignment,
source, count and lifecycle semantics remain authoritative.

`Store.apply` first checks inherited annotation shape and validity against the
previous revision, before advancing it. It retains only verified-current details
on a continuously blocked task, applies explicit complete replacements/null
clearing, then advances retained/new validity markers at commit. Server-only
provenance preserves the actual annotation author, attributed session, mode,
report revision and ISO timestamp. Status-only relay does not re-author retained
text. Structural annotations are authored at commit, never staging. Leaving
blocked, task-kind/removal/re-entry boundaries and closing/reopening clear
inherited details. Explicit newly reported details can populate a reopened task.
Failed validation, conflict, incomplete commit and replay expose no partial state.

An unmodified older writer may carry unknown fields without advancing their
validity marker, or discard them during structural replacement. The new writer
never recertifies stale inherited data; deliberate re-reporting is required.
`Store.detail` independently projects only valid blocked-task annotations, both
for service pages and explicit-page tool reads, without rewriting snapshots.
Malformed optional data (including unknown future categories) cannot certify a
known annotation and is omitted; consumers label its parts unknown/unavailable,
not success. Raw internal `Store.get` is not a safe public projection. The UI
adapter must also validate markers because an older service may expose raw fields.
There is no new table, migration, forced upgrade or history repair.

`service/blocked-timing.ts` separately derives response-only `blockedTiming` on
authenticated `GET /v1/plan`. One finite transaction on the existing Store
connection checks store identity, the pinned detail revision, cleanup generation,
full current snapshot and page agreement. Shared snapshot validation checks
bounded unique items, references/cycles, identity, lifecycle and timestamps. A
reverse point-lookup scan accepts at most128 snapshots/8MiB of text and emits at
most1000 task entries across the whole plan. SQL tests byte length and returns
NULL for over-budget text **before** materialization in JavaScript. No per-task
history scan, retained handle/cache, list/history-route scan or backfill exists.

Exact blocked starts require creation or a proven nonblocked/absent/non-task/
closed boundary. Repeated/relay/neutral reports and reason-only edits do not reset;
unblock/reblock and close/reopen do. Valid capped suffixes are lower bounds;
gaps, corrupt/future/regressing history and mismatched identity produce unknown,
not zero. Timing is status-history evidence, not certification of annotation
text, real-world waiting or model activity. `readAt` is a fresh server anchor;
the consumer advances it from monotonic receipt time on its existing ticker.
Store/tool reads do not add timing. Working `timing` remains independent and its
interval semantics are unchanged; its text admission is also SQL-bounded. The
combined timing ceiling is256 snapshot visits/16MiB admitted text per detail.
The existing1MiB complete response ceiling still applies. Consumers must restart
detail traversal on progress **or cleanup-generation** changes between pages.

Focused backend proof uses disposable SQLite stores, synthetic authoritative tool
callers, controlled clocks and authenticated loopback HTTP:

```sh
node --experimental-strip-types --test tests/backend/needs-you.test.ts tests/backend/progress-invocation.test.ts tests/backend/production-contract.test.ts
node --experimental-strip-types --test tests/backend/needs-you-service.test.ts tests/backend/production-storage.test.ts tests/backend/plan-cleanup.test.ts tests/backend/plan-cleanup-service.test.ts
node --experimental-strip-types --test tests/backend/needs-you-timing.test.ts tests/backend/task-timing.test.ts
```

The compatibility test extracts the complete shared source projection from pinned
pre-feature commit `4f582b7f3404088d01531598102833000c23cd87`, verifies extracted
bytes and loads that **unmodified** Store separately. It exercises older unrelated,
status and structural mutations plus unblock/reblock after annotations exist,
then proves newer neutral writes cannot revive them. Old schema2 reports remain
readable without rewriting snapshots/schema. Independent cleanup tests cover
archive/restore/delete and concurrent writers; timing tests directly measure
SQL admission, capped scans, current mismatches and the1000-task ceiling.

`tests/fixtures/needs-you.ts` launches a source service, or the built service with
`--built`, on disposable roots only. Its readiness line includes a fixture-only
transport credential; never save that credential in evidence. P-attention has
all five categories, missing parts, literal HTML-looking prose, group/skipped/
prerequisite rows, explicit child C participation and enough items/contributions
to paginate. Same-ID work in another source/plan stays isolated. P-lower and
P-unknown provide capped and gapped timing examples; their controlled timestamps
and history are fixture-only seeding, not production read behavior. P-finished
is eligible for explicit cleanup checks. SIGTERM/SIGINT disposes the service and
temporary data. No real installation/profile or source documents are involved.
Sanitized local proof: `evidence/needs-you/` (backend, API, compatibility, timing).
This does not replace browser/native-host or final built-artifact acceptance.

### Existing production limits

-16KiB report/setup bodies;262144-byte full document cap, strict UTF-8, no binary.
-20 default read rows,50 max plan-list/history rows; document pages16384 Unicode
  code points, immutable capture ID continuation;1MiB response ceiling (413 rather
  than truncation). Selected-detail continuation must restart on revision change.
-50 items/chunk,32 chunks/upload,1000 items/plan; effective aggregate also bounded
  by per-request size. Reject oversized structure; no partial commit labeled full.
- titles256 plan/512 item characters; IDs80;16 dependencies/item;64 child links.
-1s SQLite busy timeout;5s HTTP headers/request timeout; no endless retry.
- mode0700 dedicated store/payload/package directories,0600 DB/descriptors/files
  and SQLite journal. Corrupt/unsupported files are diagnosed and preserved.

The HTTP service sends `Connection: close` if it answers a request before
consuming its body, including on a body-limit, authorization, or origin
refusal. It closes without waiting to drain an oversized upload. A client
still sending a large body may see a connection reset instead of the 413
response, especially on Windows. A validation error after consuming the
body (for example, malformed JSON) does not by itself close the connection.

These defaults are implementation bounds, not new estimates/stuck thresholds.
Routine status targets250-token requests/100-token receipts are character-based
tuning estimates only; see evidence/backend/token-budget.md. No extra LLM calls.

Activation keeps at most128 pending source/session flags and256 recent qualifying
source/session/message/call IDs per loaded instance; host IDs are bounded512
characters and lexical path metadata4096. Only successful single-file
`write`/`edit` operations, in the structured form of OpenCode 2.2 or as the one fixed
success line of 2.3.0 and later, on conventional plan paths or one spec change's
`tasks.md`/`proposal.md` qualify (not archives, spec deltas or design notes).
Paths outside the writer's directory require a host-listed root/worktree of
the writer's project. The host list is requested only for a plan-shaped candidate,
at most once per observation, with a one-second deadline; failures stay silent.
Cross-directory parent relay uses the same list and same-project check.
No document paths,
bodies/diffs, plan/receipt state or inferred progress are retained. A hint is
conditional and consumed on its next eligible delivery, independent of receipts.
Each event flags the writer and at most its verified direct parent (two keys),
published together after disable/disposal/duplicate checks. Parent lookup errors
preserve the writer hint and unrelated pending flags. Each recipient's own
eligibility gates delivery/consumption: a restricted child's context cannot
consume its parent's flag, and a restricted parent gets no fallback relay.
Hints mention a possible delegated child, never paths, names or assignments.
The same bounded recipient map coalesces plan-write, dispatch and tracker reason
bits into one conditional hint. Proxy reasons target only the actor, never a child
or parent; only qualifying plan writes retain the direct-parent relay. The existing
128-recipient/256-call caps, one-shot consumption by the next context whose latest
message has a valid carrier (a request without one leaves the hint pending) and
synchronous duplicate/disable/disposal checks apply to all reasons, with no extra queues,
per-tool history or progress lookup. Where a host shares one call identity between a Code
Mode script and its inner calls (before OpenCode 2.3.1), that may conservatively lose a
second reason rather than create more history.

Dispatch wording conditionally tells coordinators of planned or multi-step work
to start an unmirrored plan now (`op=start`, complete real task structure) before
further dispatches, and to declare `op=delegate` with assigned task IDs before
the next planned dispatch so a permitted, verified assigned child can report.
Already-current state needs no mutation. This advice adds no missing-plan
detector, plan query, hook, automatic report or interaction requirement.

Dispatch accepts only exact `subagent` completed events with typed native input,
bounded returned child session ID, running/completed status and string output.
Tracker accepts only exact `linear_save_issue` / `linear_save_comment` completed
events with the full observed typed issue/comment success metadata in parsed
`result.output`, excluding error/partial indicators. Returned identifiers alone,
strings, wrappers and input-supplied identifiers are insufficient. Metadata types
are checked without interpreting prompt, body, title, worker text or state names
as progress. Hook execution never invokes a report, scans a plan or reads a document.

The tracker envelope is pinned to observed official remote-server behavior on
2026-10-30 and native 2.2.2 normalization, not a universal connector contract.
Issue metadata requires returned identifier/UUID, typed timestamps/status/priority,
labels and team/author/link metadata; comments require UUID, timestamps, attachments,
typed body and author. Required fields are non-null; supplied nullable lifecycle/
context fields must retain their observed types. Unknown aliases, missing/mistyped
metadata and unfamiliar/version-drift shapes remain silent. Native structuredContent
and schema-less JSON text can normalize identically; recognition is origin-agnostic
on the typed parsed object. JSON text with a declared output schema may stay a
string and silently lose coverage; there is no plugin-side text-parsing fallback.
Native Code Mode inner calls qualify by exact hook name, never by wrapper text.
These observations are advisory, not receipts, assignments, canonical milestones
or accepted completion; delivery and model compliance remain separate claims.
Restart/cap eviction may lose a hint or permit an old replay; base guidance recurs.
Observed disable drops pending hints and invalidates in-flight lookups, with no
backfill on re-enable. Disposal clears local state before unregistering hooks and
closing Store; setup failures roll back partial registrations and close Store.
No persistent reminder, new RPC or automatic progress/capture write exists.

The same reason bitset keeps independent context/result consumption bits.
A latest-context inventory (128 sessions) gates result notes; 256 model-message
identities bound step deduplication. Disable, source rebinding and disposal clear
that evidence. Completed directly exposed calls with native-proven string or
content-array results append fixed advisory text after original content; structured
output/metadata are never changed. Structured-only/unknown results stay untouched.
Code Mode inner calls are not directly exposed and get no note: native proof
shows their modified content does not reach the model. Parent plan reasons wait
for the parent's next observed qualifying call, not an inserted message or turn.
No hook performs a missing-plan query, document read or progress mutation.
Both system-forwarding and system-dropping providers get the checklist via the
short report description; result notes do not depend on plugin system text.
The owned system section is the fixed guidance only and stays byte-identical across
requests, so it does not defeat a provider's prompt cache. The context hook adds
the hint, the resume capsule and the refusal note after the content of a message
instead, on a copy of it so the stored conversation is unchanged: a text part on a
user message, the output of the last tool result on a tool message (native-proven
string or content-array shapes, as for result notes; the Code Mode wrapper result
stays the script's exact value, so a hint raised by an inner call waits for the next
valid carrier), and nothing on any other role or shape, where the hint stays
pending, an armed capsule stays armed and the refusal is read again on the next
request. Notes due together are one note: hint, capsule, then refusal or cleared
line, joined by a blank line.
A process-local memory (128 sessions least recently used first; per session 256
carriers and 128 KiB of note text, carriers absent from the latest request first,
then the oldest) keeps each delivered note with its carrier (tool: call identifier,
position and a digest of the original output; user: message identifier, else
position and a digest of the original content) and adds the same bytes in the same
place on every later request that still holds the carrier, so each request begins
with the previous one when no note is retired. The comparison with the last
delivery and the memory update run in one synchronous step after the request's
last wait. A capsule or refusal is delivered again only when its text changed or
its last carrier is absent (compaction,
revert, eviction, restart, fork); a timeout adds nothing. A refusal that stops
applying gets one fixed cleared line, only after a successful complete read that
finds none while the last real refusal delivered is still in the request with its
note (an incomplete empty read delivers the existing omission text, which is not a
refusal), and again if its carrier is later gone while the refusal's is not.
A complete read that confirms no eligible assignments remain for the verified
child, without omissions, is the exception to unchanged replay: it retires all
remembered child capsules, whether or not their carriers are present. If any
would be replayed, the latest delivery still present is replaced in place by one
neutral line. Other notes and stored messages are unchanged. The outgoing prefix
changes where the old text is removed, so cache reuse is not guaranteed there. The
memory entry for a session is created only when a note is recorded, and recorded
only after the notes were added to the request. Every path that removes the section
removes every added note; the memory is cleared only by capture off or unavailable,
a source binding change or disposal.
Providers that drop plugin system sections therefore receive these notes too.
The context section and inline/packaged skill share that checklist. The listing
line names the plan/dispatch load boundary; detailed operation help stays in the
skill. Description budgets are 4,096 overall and 2,048 through the first example.

Progress resume separately retains at most128 session compaction records and256
event identities, never plan titles/revisions/assignments between requests. It
pairs a validated start, observe-only compaction hook and increasing matching-reason
end independently of hook/start callback delivery order. One constant-size hook
window and open start share each record with sequence/retirement metadata; orphan
hooks and primary tombstones share the same cap. No common attempt ID is exposed
by the inspected hook/event surfaces. The conservative temporal fallback requires
`start.created < firstHookTime <= lastHookTime < end.created`; timestamps reject
ambiguous evidence, not establish authority or a unique attempt identity. Boundary
ties, backward/inconsistent clocks, stale hooks and overlapping starts decline.
Both start→hook→end and hook→delivered-start→end can qualify; arbitrary inversions
of the durable stream and background/precomputed compactions are not certified.
Terminals retire the window; failures clear pending state. The first following
primary consumes pending and incomplete evidence before awaits, preserving a
creation-time retirement fence against delayed stream backfill; a request whose
latest message has no valid carrier does no lookup and leaves pending completion
armed for the next one. Eviction, floor
rejection and lifecycle clearing promote removed records' fences into the global
event floor, even after clock rollback, conservatively declining older queued
episodes. There is no
per-turn recovery scan, new timer/persistence or automatic retry/backfill. Observation
does not read summaries or alter the host's compaction system/messages/options,
tools or result. Generic guidance/file hints remain independent.

Capsule authority reuses the authoritative32-hop ancestry path with cancellation
checkpoints before/after each await and a one-second capsule-only deadline. A
request-scoped timer is cleared after use; there is no poller. Only one recovery
identity lookup can be outstanding, including a host call ignoring cancellation;
retired work cannot take another hop or inject late text. After identity, the
synchronous bounded Store read and append introduce no further application await.
Current control, binding and effective tool gates are rechecked at use. Observed
disable/source/store-generation changes and disposal retire pending/held state;
off/on transitions entirely between observations are not losslessly detected.

The internal projection checks expected store/source binding, enabled control,
active lifecycle, coordinator or current explicit assigned-child authority, and
cleanup in the same read transaction. It admits64 open-plan slots,1MiB per
snapshot and8MiB total JSON before materialization; validates1000 items/64 links;
and checks a cooperative100ms scan budget between bounded steps. Closed plans use
no slot: `shared/open-plan-scan.ts` passes over them one row per statement, because
a single filtered statement would parse the whole history without a deadline check.
That parse is the cost of having no lifecycle index or schema change. SQLite busy
waits remain bounded to1s; this is not a hard100ms total-latency guarantee. No
history/contribution/document/source-root inventory, broad list/detail envelope,
schema/index change, persistent cache or new connection is involved.

Rendering is at most3 candidates/4096 UTF-8 bytes, with whole-candidate omissions
and explicitly unconfirmed partial coverage. A child receives at most20 complete
assigned IDs per candidate, never task prose or sibling scope. The exact internal
DTO, active-only eligibility, read-before-mutation instructions and generic
fallback are frozen in [the contract](contracts.md#advisory-activation-does-not-change-the-protocol).

Native guidance, inline/packaged skills and an early report-description clause
distinguish tracker updates from reports and conditionally identify PLAN_READY,
review approval, owner approval and actual work start as meaningful unreported
canonical boundaries. The plugin detects none of those states. Ready is not
review/approval/completion; dispatch is not work start; existing canonical gate/work
items are mirrored without inventing review tasks. Already-current state needs no
mutation, and no file or automatic per-turn report is required. Description-only
client exposure and model compliance remain outside native delivery guarantees.

## Verification and known limits

### Compaction-only progress resume

Portable Store/installed-adapter checks (Node 24.x >= 24.19.0, existing dependencies;
tested on 24.19.0, later 24.x accepted but not separately certified):

```sh
node --experimental-strip-types --test tests/backend/progress-resume-store.test.ts tests/backend/progress-resume-activation.test.ts tests/backend/production-contract.test.ts tests/backend/progress-activation-contract.test.ts
bun run typecheck
```

The separately selected native `progress resume` case on OpenCode **2.2.2** loads the real production
plugin with direct synthetic Store seeding, not an installer. It captures actual
outgoing recovery from the latest message with a credential-free scripted AISDK provider,
fresh HOME/XDG and a rootless loopback-only network namespace. Source and built
commands are in [compatibility](compatibility.md#progress-resume-capsule-verification).
Proof includes a changed current revision, unconfirmed candidates, assigned child,
unlinked/restricted child, finished-only work, failed/empty compaction, disable,
archive/delete before delivery, and real native plugin reload. No observer emits
recovery in regression mode; the provider does not choose or execute report tools.

That adapter was plugin/client **2.1.4**; the build now pins `@opencode/plugin`
**2.4.5**, separate from the host pin.
Source-built and verbatim emitted-companion native runs pass all21 existing
resume scenarios, including `unique-current-r2` and one-shot consumption. Focused
A2 activation also passes on2.2.2. Local evidence is under
`evidence/resume-capsule-host-ordering/`. Earlier2.1.4 success remains historical,
not a fresh rerun. Tagged [host compaction](https://github.com/anomalyco/opencode/blob/v2.2.2/packages/core/src/session/compaction.ts)
and [hook types](https://github.com/anomalyco/opencode/blob/v2.2.2/packages/plugin/src/effect/session.ts)
explain the inspected surfaces; no cross-surface delivery-order guarantee is assumed.

The pinned adapter subscribes in-process, not through an HTTP event
connection. Its event stream is explicitly volatile/live-only without replay
controls. Host replay therefore remains unexercised, not passed; duplicate and
sequence guards are covered by unit tests. Actual plugin reload proves that old
completion does not re-arm and a fresh successful compaction still delivers.
Manual compactions were triggered; automatic reasons are unit-covered only.
This integration proof does not establish model compliance, desktop-native
OpenChamber/AppImage behavior, or cross-version support. Historical checks below
are not recertified by these runs.

### Full check status

`bun run check` builds all entries, typechecks the backend, runs the full backend
test glob, then assembles and verifies packages if the tests pass. Portable CI
excludes the external-runtime tests; passing it does not substitute for the
aggregate. See [package and integration checks](../CONTRIBUTING.md#package-and-integration-checks).

On source revision `42b5dfa` (Node 24.22.2, Bun 1.4.5), the frozen install
passed. The first `bun run check` stopped before packaging because the native
resume-compaction test requires an explicit phase. With
`PROGRESS_RESUME_PHASE=regression`, resume compaction passed, but the aggregate
exited 1: 1,756 passed, 1 failed, 38 skipped and 2 todo. The built-in profile of
the native sub-agent regression failed at the atomic finish stage (reported as
a bounded runtime operation); the native UI journey, Slim profile and cleanup
completed. The cause remains unconfirmed. Package assembly, package verification
and the host installer gate were not reached.

### Retired extension update route

The compatibility window that began in 1.2.0 has ended. Authenticated
`GET /v1/extension-update` gets the normal `404` with `Cache-Control: no-store`;
without valid authentication it gets `401`. The former URL is not a special
case in the router. Unknown GET routes are rejected before store admission, so
this request neither publishes a managed package expectation nor makes any
outbound request. See [the contract](contracts.md#retired-extension-update-route).

Current guests never request the route or touch its former dismissal preference.
The host owns source-aware discovery and explicit updates; Setup/Reporting health
retain independent local load observations and legacy recovery safety boundaries.
Focused source checks:

```sh
bun run typecheck
node --experimental-strip-types --test tests/backend/extension-updates.test.ts
```

The route test uses loopback HTTP, blocked outbound transports and a store
admission spy. Package verification checks the same absence against the built
service, including when the configured store is unreadable. Neither check
certifies the native host's update or installation flow.

### Reported-working interval reader

`service/task-timing.ts` derives optional detail timing from immutable v2 revision
snapshots after `Store.detail()` completes its own transaction. One prepared reverse
scan is pinned to that detail's source, plan and revision, in a separate compact
read transaction on the existing Store DB. The current snapshot must agree with
the detail lifecycle, report timestamp, working IDs and paged item kind/status.
Later committed revisions cannot alter this derivation. No parallel connection,
capture mutation, stored timing, schema migration, backfill or tool-output expansion
is added. Authentication, source binding and the response-size ceiling are retained.

Bounds: at most128 snapshots and8MiB of snapshot text accepted for parsing per
detail read, serving all working tasks/pages in one scan. A valid truncated suffix
is explicitly a lower bound; missing current/gapped/invalid/future/reversed history
is unknown. A snapshot that crosses the byte budget is not parsed. Cost is linear
in accepted snapshot bytes/items, not a separate history query per task. There is
no history work on the plan-list polling route. No derived cache is justified:
detail loads are revision-driven and this finite scan is adequate, while a cache
would add replacement/identity invalidation and retention complexity. Every reply
gets a fresh server readAt. No Store, DB handle, prepared statement or cached reply
is retained across reads, preserving SetupController close/reopen/recovery.

The frozen optional DTO and browser monotonic-clock/lower-bound rules are in
docs/contracts.md. It describes continuous **reported** working, never live model
execution. Legacy v2 snapshots need no timing field. Malformed optional history
does not break an otherwise valid detail response or rewrite stored bytes.

Timing checks (Node24 available through the local version-manager bin directory):

```sh
bun run typecheck
node --experimental-strip-types --test tests/backend/task-timing.test.ts tests/backend/production-service.test.ts tests/backend/production-storage.test.ts
```

These checks use actual Store writes, a controlled clock, authenticated HTTP,
replay, neutral link/relay/structure changes, reset boundaries, cap/byte-budget and
isolated corrupt snapshots, paging/concurrent commits, store/source isolation and
closed-handle recovery. Evidence: evidence/release-checks-live-status/timing.txt.
The ignored isolated service fixture includes copied companion/setup siblings.
This is not final package/distribution or browser validation; those require a
stable-input build and companion byte-identity check.

### Completed attempt and plan durations

Ready health advertises `reportedDurations:1`. Only the authenticated
first-page `GET /v1/plan` opt-in adds the optional projection; ordinary,
continuation, tool, inbox and polling reads do not derive durations. See the
[wire contract](contracts.md#reported-durations-revision-1-additive-v2-detail-read).

The plan span starts at the validated revision-one contribution already on
page zero. It ends at the pinned snapshot's report time: automatic assignment
binding preserves that time even when its contribution is newer. For a fixed
user-cancellation revision, the same walk uses the immediate active
predecessor's report time instead. A later explicit reopen extends the span
from the original first report. Neither plan nor task spans use the viewer
clock or sum concurrent task intervals.

The blocked reader's revision-pinned transaction also feeds the completion
reader on opt-in, checking store, source binding, plan, page/revision and
cleanup generation. It indexes each admitted snapshot by item ID and walks
all current done IDs together, even those on later pages. For each task it
finds the first done snapshot and proves the earliest working report in that
attempt; pending and blocked time between the endpoints still counts. A prior
done/skipped state, removal, kind change or earlier closure ends the attempt.
A task held done through closure and reopening retains a proved interval.
Atomic finish with explicit changes is a report; closure alone is not task
completion.

The shared walk admits at most 128 revisions and 8 MiB of snapshot text
(checked in SQL before materialization), with at most 1,000 items per snapshot.
There is no third history scan; working timing remains independent. An
incomplete, invalid or non-positive span stays unknown. A defect found only
after blocked timing has settled cannot invalidate the proved blocked timing,
and an older gap does not erase separately proved durations. The service omits
the projection if it alone would push an otherwise valid reply over 1 MiB.
No cache, persisted data, backfill or schema change is needed.

`tests/backend/reported-durations.test.ts` exercises authenticated loopback
HTTP and disposable SQLite with a controlled report clock, including an
eight-minute span through a wait, parallel work, reopen, user cancellation,
bounded partial proof and legacy response preservation.

### Legacy companion comparison / historical setup UI seam

This subsection and the next describe retained legacy/test-injected controllers,
not production managed selection, per-companion updates or immutable managed code.

`SetupRead.update?: CompanionUpdateRead` is additive on existing setup status
reads and mutating action replies (see docs/contracts.md). SetupController uses
its trusted `readonlyPayload` injection only with an available store and verified
source. Lifecycle inspection first validates owned root/release bytes, then uses
the same release derivation as install/update: existing binding with candidate
version plus plugin/guidance hashes. No version-only “current” claim is made.
Semver comparison distinguishes equal-version rebuilds, upgrades and explicitly
newer-installed selections, including numeric components and prerelease ordering.

Selected version remains manifest-authoritative. Verified root package version is
diagnostic metadata and can lag because update retains the initial root files.
Unknown/unconfigured/removed/unverified/modified/store-error states omit comparison.
Activation remains independent, with no loaded-version fabrication or live census.
No new cache, progress-poll audit, database migration, route or request body is
introduced. Full fail-closed mutation revalidation is unchanged.

Real HTTP regressions in tests/backend/service-lifecycle.test.ts cover current,
upgrade, same-version changed bytes, newer-installed/downgrade, retained root bytes,
post-update pending/matching observed activation, uncertainty/absence and modified
update refusal with retained history. Local evidence: evidence/upgrade-ux/backend.txt.
The real-service fixture includes companion and setup siblings, not just the
read-only service. These checks are not package/release validation. Reported real
use of0.2.4 had no issues, without establishing the earlier slowdown's cause.
No real-user operation is part of these fixture checks.

### Legacy host-side setup suggestions / historical setup UI seam

`shared/progress.ts` adds Suggestion/SetupSuggestions and optional
SetupRead.suggestions, populated only by existing GET /v1/setup while unconfigured
on Linux or supported Windows. `service/suggestions.ts` reads only allowlisted host HOME/XDG config/data
hints, validates their absolute canonical spelling and directly observes the two
candidate roots. It uses no cwd/binary/project inference, home-account lookup,
recursive search, file-content/config/auth reads or CLI subprocess. The trusted
HostPathContext test seam is internal constructor input, never a request option.

Resolved = observed owned directory with no alias; candidate = honest default;
null = unknown. No state claims effective OpenCode source identity. A filtered-out
override cannot be ruled out from environment absence. Store suggestion is exactly
dataRoot/openchamber-progress with inherited data provenance, without probing the
child. GET hints never set verified/targets/binding and never persist a selection.
Configured bindings (including unavailable stores) omit suggestions; POST replies
and bodies remain unchanged. Read-only setup-target semantics exclude only the
already-existing service-private selector bootstrap. No service reuse or payload
cache was introduced. See docs/contracts.md for the frozen field names and UI
edit-preservation precedence.

Suggestion checks run real authenticated HTTP with fixture HOME/custom XDG, missing/partial/
invalid hints, unsupported host, symlink/foreign-UID/non-directory candidates,
permissive store and configured binding. It checks fixture bytes/mtime unchanged
on GET/inspect and verifies discovery reads no contents or child-store metadata.
Foreign UID is scoped stat injection, not privileged chown. A separately compiled
service smoke test uses a fresh allowlisted HOME with a different cwd and no model.
The existing21 setup regressions are retained, including all7 normalization tests.
No actual installed invocation is claimed as diagnosed by those fixtures.

Source-only command/evidence:

```sh
node --test tests/backend/setup-suggestions.test.ts tests/backend/setup-paths.test.ts tests/backend/production-setup.test.ts tests/backend/production-service.test.ts tests/backend/service-recovery.test.ts tests/backend/service-lifecycle.test.ts
```

Local evidence is under evidence/backend/setup-suggestions* (ignored, not shipped).
UI integration uses a separately built service fixture; packaging is validated
separately. The suggestions API did not change the release version or protocol/schema.

Contract tests cover fixture P1/P2/P3, relay counts, atomic invalid batches,
conflicts/replays, assignment/closed/reopen/finish variants, move history, chunks,
pagination, Unicode document/version capture and denied/moved/oversized reads.
Storage checks use actual production writer processes, trigger pause inside write transaction,
SIGKILL before commit and after commit-before-reply, bounded busy, SQLite page
capacity/read-only write failure, corrupt/future files preserved. Capacity fault
is a real SQLite storage failure, not a full filesystem exhaustion experiment.
Setup checks use real HTTP and disposable setup roots, update interruption, modified files,
symlink/collision refusal, transactional control and history-retaining removal.
The self-contained production companion activates/updates in an EMPTY isolated
OpenCode2.1.4; standalone removal utility controls that loaded instance after
extension absence. No credentials, inference or real-user installation.

The initial backend unit/integration tests did not establish real OpenChamber
production-frame/service integration. Earlier desktop host SQLite evidence is
retained. Slim/model relay/title/generate/wire fallback limitations of the initial
probe remain explicit. Initial backend validation excluded ZIP/folder assembly;
subsequent package validation is recorded below.

## Initial recovery follow-up and 0.2.0 artifacts

Following the initial backend validation, service recovery and local package
assembly were added:

- SetupController retains a validated descriptor independently from store open
  failures. Descriptor collisions still fail closed; store failures no longer
  masquerade as missing configuration. Setup/data reads reopen and validate
  with the existing SQLite busy bound; no retry loop or recovery mutation. Current
  health is the cheap snapshot described above, not the original recovery probe.
- Current health stays HTTP 200 for a failed configured controller, with false
  readiness and the last fixed diagnostic. Setup retains configured=true,
  resolved roots and the fixed store diagnostic, with captureEnabled=null.
- Reload-required is conservatively recomputed from a verified installed payload
  after restart; no descriptor or frozen DTO shape changed. A service restart or
  successful capture control is not proof that a host reloaded the selected code.
- scripts/package.ts assembles the extension/companion folders and ZIPs from built
  backend outputs and unchanged guest artifacts. Package metadata0.2.0
  agrees with production payload/status version; protocol/schema are2.
- scripts/verify-package.ts exercises the extracted companion setup utility,
  actual packaged tool with synthetic SDK callers, loaded disable/enable, retained
  history, separate removal and packaged service HTTP. An optional explicit host
  module additionally runs the actual host folder/ZIP installer in isolated
  registries. No host app, browser, model or real-user installation is involved.

Artifacts/inventory: build/artifacts/. Documentation: docs/setup.md. Regression
tests: tests/backend/service-recovery.test.ts. Check logs, acceptance limits and
hashes: evidence/backend/qa.md and its follow-up addendum. The optional actual-host
gate is required for this handoff and was run; it is not silently claimed by a
normal check that prints actualHostInstaller=not-run. At this historical stage,
final runtime/relay validation had not yet run.

## Backend corrections /0.2.1 (supersedes prior default/reload behavior)

- Default service selection is now product-owned state OUTSIDE the replaceable
  extension directory: XDG_STATE_HOME/agent-progress-service, or the product's
  HOME/.local/state fallback. This is not source/host-config discovery. The host
  exposes no stable OpenChamber data-directory variable to services, so we do not
  guess its custom root. The private state scope has one selected binding;
  isolated hosts inherit distinct HOME/XDG scopes. Ownership, descriptor hash
  checks and symlink refusals remain fail-closed. Explicit direct-service binding
  overrides still work. A legacy package copy is only an initial migration input.
- Producer setup records the most recently loaded source/install fingerprint only
  AFTER tool/skill/RPC registration succeeds. It includes binding/version and
  actual plugin/guidance hashes. The optional loaded_activation table is additive
  internal metadata in an existing v2 store, not a migration or wire DTO change.
  Old v2 readers remain usable; an old producer has no observation until updated.
- Setup compares the verified selected payload with that latest observation.
  Pending reload is durable across service restart, clears after the selected
  tool loaded, and returns on same-version byte changes, superseding updates or
  rollback after a different load. No live process census or automatic restart is
  claimed. Existing activation strings are reused; there is no new UI mapping.
- Shared-store payload diagnostics compare source roots, so a new second source
  does not mislabel the first source's immutable releases as unused. Existing
  unreferenced-payloads-retained remains for actual same-source unreferenced data.
- Package release0.2.1 distinguishes the changed companion/service pair from the
  accepted0.2.0 live proof. Protocol/schema2 and tool/report/read shapes remain
  frozen. shared/release.ts drives packaged versions; root metadata is verified.

Regression tests: tests/backend/service-lifecycle.test.ts, plus the actual EMPTY
OpenCode runtime test's pending/loaded/update/reloaded observations. Artifact QA
also replaces the entire packaged extension directory, then proves configured
views/store identity and unreadable-store recovery through real HTTP. Entry
inventory equality is required across assembly; ZIP container byte equality is
not (timestamps/headers are not canonical). UI bundles are copied unchanged.
The original live2 proof applies to the corrected0.2.0 build label; no new model run was performed or claimed.
Evidence and migration limits: evidence/backend/qa.md and docs/setup.md.

## Historical 0.2.3 package validation

Extension/companion metadata moves together to0.2.3; protocol/schema remain2.
Backend outputs include the preserved separator normalization, read-only
suggestions and deterministic Store cleanup on failed plugin setup. The plugin
retains its normal success disposer and original setup errors. The smaller-import
candidate was not promoted; persistent-service Store reuse and payload caches
remain deliberately absent. Accepted guest bundles are copied
byte-for-byte, never rebuilt by backend packaging.

`scripts/verify-package.ts` checks canonical entry inventories, exact folder/ZIP
allowlists, manifest/version agreement, the actual packaged unconfigured service's
suggestions and read-only inspect, installed tool/guidance, lifecycle/history,
stable selector replacement and unavailable-store recovery. The actual host
installer gate uses the explicitly supplied isolated host module and installs the
folder and ZIP into fresh registries, not a real app/configuration.

The separate `scripts/verify-source-package.ts` copies git-visible source into a
new temporary tree without generated backend output, local-only ignored directories
or node_modules; only an explicit symlink to existing dependencies is provided.
It runs typecheck and the
backend build, not a second full test/aggregate suite. This proves no local
evidence/generated-backend dependency for that path, not a fresh dependency install
or the later git-archive/clone gate. No network fetch is required.

Local QA: evidence/package/m2-checks.txt, source-export.txt and canonical entry/hash
inventories; backend acceptance limits remain in evidence/backend/qa.md. Cached
revisit/spinner and bounded latest-switch refresh fixes have browser regression
evidence; failed-setup connection cleanup has focused runtime regressions. None
establishes the reported hours-long real-host sluggishness cause. This historical
0.2.3 candidate validation did not establish a complete performance cure.

## Companion upgrade UX / historical 0.2.4 package validation

Extension/companion metadata moves together to0.2.4; protocol/schema remain2.
The accepted update-detection service and guest bytes are joined without rebuilding
guests. The package gate additionally exercises older-fixture detection, explicit
confirmed update, current selection with reload pending, and matching loaded
observation through the exact packaged service over HTTP. Production lifecycle
fixtures create owned state; no test Store rows are handwritten. Root utility
metadata and history are retained; modified payloads and corrupt ownership refuse
updates and make no comparison claim. Both ZIPs are extracted and every declared
file is compared to its assembled folder. Local evidence:
`evidence/upgrade-ux/package.txt`. The historical real0.2.3 update remains separate;
these checks did not include a real0.2.4 install/reload or establish a new performance claim.
## Waiting delegation read projection

`service/delegation-view.ts` projects retained declaration receipts and active
intent proof without writing. `service/server.ts` advertises `delegationIntent: 1`
and `labelledDelegations: 1`
from ready snapshot health without querying the Store, and attaches opted-in list
tokens and first-detail overlays; existing inbox and
timing options compose with it. See [the wire contract](contracts.md#waiting-delegation-projection-additive-v2-read).

Projection verifies the reply's store, binding, owner, revision, structural
revision and cleanup generation within a read transaction; a changed snapshot
refuses rather than mixing identities. It reads at most 128 receipts of at most
16 KiB each and reuses the bounded revision/eligibility proof. Missing legacy
storage is unavailable, never installed by reads. Partial, malformed or over-budget
proof cannot establish waiting or absence. Source-unverified rows get tokens
without reading foreign receipts; archived detail omits the overlay. Capture-off
proof is unavailable. Tokens cover projection inputs independently of progress
revision and are stable across unchanged reads.

Before emitting a refusal, the projection reuses coordinator guidance's bounded
current-assignment recovery check. A later explicit link or binding covering all
declared tasks clears the note without rewriting the historical receipt; partial
coverage keeps it, and unlinking restores it. Recovery changes the token so guests
retire the old note. A newer declaration supersedes the historical refusal.
The plural projection applies this per label, with a shared byte budget for
the retained proof work and a bounded response. A stale or unreadable reservation
is not eligible; known siblings may still be displayed when coverage is partial.

`delegation-view-service.test.ts` covers HTTP admission, all dispositions,
identity, refusal mapping, bounds and no-write behavior. The rendered
`tests/browser/delegation-intent-qa.ts --real-service --artifacts <dir>` check
relays the real guests' reads to `createProgressServer` with an isolated synthetic
Store, exercising pending, reserved, refused, cancelled and bound handoffs,
the board and narrow rail. This is not native-host certification.

## Declared delegation correlation

`plugin/delegation.ts` owns one hook pair and event subscription, forwarding
allowlisted run observations to its focused helper. Declarations now persist in
the same Store and existing plan receipts. The unlabelled singleton keeps its
first-admitted dispatch semantics. The optional `delegation_labels` table
(outside the exact `runs_*` format) holds distinct labels scoped to verified
source and coordinator. A bounded prefix match on native `execute.before`
`input.description` selects one declaration in the same transaction that records
the call; `execute.after` settles only that reserved identity. Result arrival
order cannot steal it. Both modes share the live-intent budget, have no TTL, and
do not re-arm on restart. The older singleton table has an additive guard that
refuses mixing modes, including an insert by a 1.9.0 writer.

Structured returned identity and complete native same-source/project/location
immediate-child ancestry are required. Unsupported aliases and text results do
not bind. The old message-wide one-call census/step fence is superseded. Native
execution evidence remains a separate run fact, never assignment authority.
Failed/unconfirmed reserved calls retire intent. A native failed/interrupted
parent also retires pending call authority without asserting child failure;
later proven child metadata may still enrich the retained row, not its assignment.

All asynchronous identity work occurs outside transactions, with one-second
guards and physical occupancy retained when a host ignores cancellation.
Binding rechecks generation, plan visibility/lifecycle, original revision and
task availability. `shared/delegation-validation.ts` may admit a newer revision
only while the Store transaction holds complete bounded snapshot/contribution
proof of disjoint reports or positively identified disjoint single-child
links/binds. Relevant, structural, ambiguous, missing or over-budget transitions
refuse; it neither rewrites declaration identity nor generally rebases writes.
`Store.applyMutation` is the existing private mutation owner;
an internal savepoint commits link/provenance and durable disposition in the same
transaction, or records a fixed refusal without losing the dispatch observation.
Assignment is unioned with the child's current IDs. Status/reporters/counts/report
time remain unchanged; explicit `link` and restricted-child task relay are intact.
Capture toggles and plan closure/deletion fence intent even under old writers.
Optional cleanup guards retire labelled authority on archive. If an older
writer installs cleanup first, the recorded cleanup generation still fences
the old intent on capture, replay and settlement, including after restore.
New declarations remove those inactive rows; no archived receipt is rewritten.
Partial registrations dispose safely, and late disposed lookups cannot publish.

Receipts retain additive declaration/source/dispatch identity and fixed refusal
recovery metadata without changing schema or replay hashes. Activation admits at
most 128 newest source receipts (16 KiB each) plus one overflow sentinel, emits
at most three current-per-plan refusals and marks incomplete evidence. Newer
declaration evidence suppresses old
refusals, as do bounded current assignments covering all refused tasks through
linked children at a later revision; archived/deleted plans and
disabled/unverified contexts expose none. A pending or reserved receipt whose
state disagrees with its dispatch, or that names no task, marks evidence
incomplete instead of yielding a refusal.
The refreshed coordinator note, delivered on a message and kept in place on later
requests rather than in the system section, is capped at 4 KiB, uses fixed reasons
and explicitly marks omissions, including an empty incomplete result. It is
advisory and read-only: recovery requires
an intentional fresh declaration or verified explicit link, never an automatic
report, assignment, permission grant or document capture. See
[the delegation contract](contracts.md#declared-delegation-and-assignment-attribution-optional-v2-metadata).

Run identity hashes use the same canonical JSON serialization as plan mutations;
object property order does not distinguish declaration retries or read cursors.
Dispatch/history IDs, handoff claims and retirement fences hash fixed arrays of
primitive fields, so their existing digests are unchanged. Intent fingerprints
and cursor keys containing objects change from the earlier development format.
This extension is unreleased and ships companion/service together; no released
stored hashes require migration, and development-only intent receipts/cursors
are not migrated.

Durable intent persists caller source/session IDs only. Binding resolves those
IDs through the existing `sessions` identity owner populated by native capture;
it does not retain another Actor/directory snapshot. One message can dispatch many
sub-agents and all of them can return at once, so identity checks wait in order for
one of the two host reads: at most 32 wait, and waiting and reading together take at
most one second. Declining an after-hook at
that cap or deadline still transactionally records an unconfirmed disposition and
retires its reservation, so restart cannot strand next-dispatch authority.

Run capture may add verified native session identity to that existing identity
owner; such metadata is not a progress report. It cannot replace an existing
reported identity or populate a missing identity already referenced as a plan
coordinator, linked participant or attributed contributor. This matters because
directory-filtered plan lists join `sessions`: passive metadata must not change
plan visibility, summaries, detail, items, history, receipts or contributions.
Only explicit reporting may update those progress identities. The native proxy
fixture compares every non-run table exactly except for precisely verified new
dispatch identities, and checks nonempty list/detail/history views before/after,
including directory and unassigned-child membership filters.

## Sub-agent run read seam

`shared/subagent-runs.ts` is the one entry to the revision-1 DTO, bounds, validated
additive schema and SQL projections. Behind it, `run-contract.ts` holds the DTO,
bounds and request parsing, `run-schema.ts` the schema and its upgrade,
`run-rows.ts` stored rows and their evidence, `run-intents.ts` delegation intents,
`run-claims.ts` handoff claims, `run-observation.ts` dispatch hooks and execution
events, `run-recovery.ts` history recovery, and `run-read.ts` the read projection
and loss notice. `Store` wraps every run mutation in its existing
`BEGIN IMMEDIATE` owner, with the same SQLite busy handling and no awaits inside
transactions. Extension initialization is explicit companion activation only;
read-only opens, GETs and `/health` do not initialize it. Exact schema validation
rejects incomplete, foreign and future extensions. The base user version stays 2.
Run storage format 2 adds last-detection wall time, a loss sequence and a dismissal
checkpoint to the permanent loss bit. Companion activation validates either exact
version-1 shape, including its singleton values, before any DDL. The epochless
predecessor first receives the observation-epoch allocator/trigger update, without
assigning continuity evidence to old rows. In the same transaction, activation
drops the three owned triggers referencing `runs_format`, replaces that singleton
table under its original name (no rename/trigger retargeting), preserves generation
and loss, and increments run revision once to retire cursors. All other evidence
is preserved; final schema/row validation precedes commit. Any failure rolls back
the original schema and values. Repeated format-2 activation is a no-op.

Exact epoch-bearing version 1 remains readable without notice metadata until
activation; epochless version 1 still requires explicit activation. New run
mutations, including reconciliation admission, require format 2. Independent base
progress operations remain available. Reads, ordinary opens, health and dismissal
never migrate. Older run-aware binaries reject format 2; recover forward rather
than deleting metadata to make an old binary accept the store.

Every committed call to the central loss helper atomically sets permanent loss,
records backend `Date.now()` milliseconds, increments a safe-integer sequence and
bumps run revision. This clock is not native event/dispatch time. Unsafe sequence
increments refuse and roll back. Existing detection classifications below are
unchanged: silent safe reclamation remains silent; passive failure, continuity,
contradictory evidence, payload pressure, recovery admission and dropped claims
still qualify coverage. Persistence remains best effort if the store cannot commit;
no successful detection date is invented after a write failure.

Fresh or migrated no-loss state has null time and zero sequences. Migrated loss
retains its bit but also starts with null time/zero sequences, never a migration
date. A positive sequence requires loss and a nonnegative Date-representable integer
timestamp; dismissal cannot exceed the sequence. A detection does not reset the
checkpoint. Service attention is `loss && lastLossAt !== null &&
max(0, readAt - lastLossAt) < 86_400_000 && sequence > dismissedThrough`.
Exactly 24 hours is old; backwards wall-clock corrections can extend undismissed
attention but cannot undo a sequence acknowledgement. Reads/ageing never write or
change revision. Permanent `capture-loss` coverage remains after ageing/dismissal.

Authenticated `POST /v1/subagent-runs/dismiss-loss` reuses verified store/source/
known-root identity and `BEGIN IMMEDIATE`; the acknowledgement is store-wide and
is allowed with capture disabled. A current positive fence advances the checkpoint
and bumps revision once. A fence already at/below the checkpoint is a successful
no-op, even after a newer gap; otherwise stale/future fences conflict. Replies carry
current server-derived capture metadata, not a promise that all warnings are quiet.
No run facts, tasks, recovery jobs or capture settings change. See the wire contract
for bounded parsing, errors and mixed-version rules.

`plugin/subagent-runs.ts` is a focused observer called by the existing delegation
before/after hooks and event subscription. Before capture stores only dispatch
IDs, dispatch time, allowlisted child-agent/description and unambiguous current
plan context. Inherited context uses the same cleanup-state eligibility as direct context:
archived/deleted plans are excluded, but a restored `visible` record does not
exclude an explicitly reopened active plan.
Parent/child identity is native, same-source/project/location and
complete-ancestry checked. Identity work is outside transactions; ignored aborts
retain physical lookup occupancy. Passive failures qualify capture loss and do
not abort or modify native execution. After hooks never insert a missing dispatch.
Native execution observations retain one bounded unassociated interval candidate
per child; this permits a terminal event before verified after-hook attachment.
Verified root identities (explicit null parent and empty verified ancestry) are
not staged as child execution candidates. Root failure/interruption still retires
pending dispatch authority. At the 256-candidate cap, admission prefers these
unprotected victims in order: verified roots, candidates whose terminal event is
older than the five-minute adoption window, then the oldest remaining candidate.
The first two classes are reclaimed silently; the last records possible capture
loss. Candidates referenced by an unresolved verified dispatch remain protected;
if every slot is protected, the new observation is declined with loss.

The five-minute window is measured from the stored terminal event to an incoming
event from the same source, using native host timestamps, not wall-clock receipt
age. Out-of-order/older incoming events cannot age candidates forward; another
source's clock cannot expire them. A terminal exactly five minutes old remains
eligible. Start-only candidates never silently expire: a foreground child can
run for hours. Unknown identity alone is not proof of a root.

Foreground subagent calls return when the child ends; background calls return at
dispatch. The registered after hook starts child-identity resolution immediately,
with a one-second identity guard, then attaches/adopts in the Store. Existing
native and controlled regressions establish terminal-before-after ordering. Five
minutes is a generous bounded allowance for that terminal/after-hook race, not
a claim that the host guarantees a delivery deadline. Under capacity pressure,
unassociated completed intervals outside this window may be discarded rather
than treated as lost runs; a callback delayed beyond the allowance may therefore
remain unknown. This bounds staging for ordinary completed, unreported sessions
without falsely latching capture loss, while preserving fresh terminal races,
long-running starts and unresolved verified dispatches across restart.
A proven start must follow dispatch and a unique child interval must exist.
Initial association requires the dispatch's capture generation and observation
epoch to match the observed start. A dispatch with no proven start before a
capture gap stays unknown; a later independent resume cannot fill that gap.
Such stale dispatches do not compete with new-generation calls. Terminal
ownership requires observation continuity, not merely unchanged capture settings:
the start and terminal must have been observed in the same unbroken epoch and
capture generation, or the terminal's durable sequence must immediately follow
that start's sequence. The latter positively rules out an unobserved finish and
resume. Sequence counts all session events, not just execution events, so this
strict adjacency proof is uncommon. Otherwise the terminal stays unassociated with
capture loss disclosed; an unresolved old run becomes unknown, retaining its
start evidence but no invented end time, error or outcome. Later interval
refinement alone cannot clear this uncertainty; a terminal with proven ownership
can. Already-proven outcomes and their duplicate terminals remain valid.
Within one unbroken epoch, delayed/non-contiguous terminals still use the ordinary
sequence interval checks, with no receipt-time expiry. A real execution spanning
a capture toggle, reload or subscription loss may remain unknown without contiguous evidence; this is a
disclosed evidence gap, not an inferred failure or success.
Each companion start, subscription start/restart and disposal allocates a durable
epoch token. Subscription/observation loss and capture toggles also persist a
barrier invalidating prior tokens, including tokens held by another process.
Active observers retain separate tokens; merely starting another observer does
not invalidate an uninterrupted stream. Lost candidate admission/unsafe eviction
breaks continuity too. Captured dispatches, proven starts and staged start/end
events retain their observation token privately; reads strip it from frozen DTOs.
Candidate staging cannot relabel pre-gap evidence as observed after a restart.
Event identity is independent of observer identity: a start/end event delivered
by several companions is one event, deduplicated by its native event ID, with a
bounded set of epochs that actually observed it. Staged and retained proof keeps
up to 32 observation epochs per event. Duplicate starts can add the dispatch
owner's epoch even after another observer staged that event first; they neither
create another execution nor make the interval ambiguous. Initial association
matches the dispatch's own epoch, while terminal continuity requires a shared
observed epoch between that exact start and terminal. Evidence overflow breaks
observation continuity with loss disclosed rather than permitting a later guess.
One shared continuity predicate governs dispatch/start association, terminal
ownership and handoff eligibility: facts need a common observed epoch with their
execution start, or explicit adjacent native sequences. Handoffs have no native
sequence and cannot infer contiguity from report time. The reporting companion
captures its own epoch and report time before asynchronous identity resolution;
another companion's newer allocator token is not observation evidence.
Private claim provenance survives staging, attachment, retries and restaging;
legacy claims without it remain session-only rather than acquiring current proof.
An epoch-break terminal that makes an open interval unknown revalidates its claim
through the same restage/retirement-fence handling as interval refinement. An
unknown interval cannot own a claim. Unassociated claims remain session-only,
with loss disclosed when a retained execution cannot safely own the report.
Expected handoff refusals are returned internally as dispositions, committed,
then mapped to the existing caller errors outside the transaction. A rejected
legacy retry therefore cannot restore an unsupported association by rolling back
its detachment/retirement fence, nor erase continuity-loss disclosure or bounded
capacity handling. Authentication, corrupt state and storage faults still fail
within the transaction and roll back; the public handoff reply/error shapes do
not change.
Read projection budgets the whole 4 KiB row after all enrichment, including the
fixed accepted-task envelope and `latestForChild: boolean`. Optional agent and
description hints are nulled first, then task entries are removed with their
count added to `omittedItems`; if necessary the entire accepted envelope becomes
null. A valid stored row must not fail a read because its optional enrichment
does not fit. Projection preserves claimed text, plan context and native facts,
and never writes this degradation back to storage.
`latestForChild` is required on every returned row, read-only and not stored. SQL
ranks the full proven retained root/source scope before useful/history selection
and paging. Childless rows are false; exactly one row per retained child wins.
Dispatch rows outrank session history, then compare proven start (else dispatch
time), dispatch time and native sequence descending (missing sequence is -1).
History compares end (else update time). Exact ties follow page order: running
first, creation time descending, then stable ID ascending. A latest row outside
the loaded page or selected view still prevents an older row from receiving the
flag. Existing incomplete-history/traversal disclosures qualify the scope.
Unresolved starts remain keyed by event ID inside the same 4 KiB per-child
candidate, including earlier starts when one observer runs ahead through a resume.
Initial association cannot skip an earlier still-unassociated start that could
belong to the dispatch. A delayed owner duplicate can therefore prove the original
start; it cannot make the old dispatch adopt the later independent resume.
Every private payload update is checked against the same 4 KiB UTF-8 limit,
including correlation and displaced-terminal staging after interval refinement.
An oversized candidate is discarded with observation loss/epoch invalidation,
not left as permanently unwritable pending work. Row growth first drops optional
agent/description hints and a cached accepted-task projection (reads can re-project
current assignments). If needed it also empties optional observer-epoch proof
sets, disclosing the continuity loss; empty sets prove no observer continuity.
An attached claim retains at least its common start/claim epoch proof even under
byte pressure; pruning optional proof cannot leave an unsupported association.
Native start identity, the immutable dispatch epoch, authored claims and retirement
fences are preserved. An observation that still cannot fit is dropped/disclosed,
without retrying the same failed payload or certifying an unstored outcome.
Pending childless calls compete only when admitted in the same generation and epoch at or before an unassociated
candidate's start. Once that start is proven for a dispatch, a later pending call
cannot prevent its matching terminal event from completing the execution; no
callback from the later call is required, even when the resumed call has already
verified the same child. Terminal routing precedes initial-association competition:
ownership is determined first by the host's per-session durable sequence: the
greatest start sequence below the terminal, with no intervening observed start.
It is never selected by timestamp, latest dispatch or latest event arrival.
Timestamps must then be consistent with that sequence interval, including the
next start boundary. A contradiction leaves the terminal unassociated with
capture loss disclosed; it never falls back to an older execution. Equal host
timestamps are permitted when native sequence establishes the order.
One event can belong to at most one run. Two unassociated calls that could own
the same start still refuse association; an earlier proven interval does not
compete for a distinct later start. Clock/sequence contradictions cannot certify
an interval.

Each proven run privately retains its start event ID/sequence within the same
bounded payload, stripped from read DTOs. This preserves the start evidence after
a terminal replaces the public latest-event fields. A delayed earlier terminal
can close its older interval even after a resumed execution has started/finished.
If a terminal arrived before that resumed start and was provisionally associated
with the older interval, the newly observed start refines the boundary: the older
start is restored and the displaced terminal is routed/staged for its own interval.
This is correction from native evidence, not time-based Running expiry. Deferred
events are reconsidered after start/after-hook association without a history scan
or another event source. Every interval-bound update uses the same interval and
claim revalidation owner, including restoring an older interval to Running. An
attached report must precede the next start boundary even if its own terminal is
still missing. Corrected claims are also reconsidered against already
proven resumed intervals, including ones that have already completed; full staging
still drops only the claim with its existing retirement fence and loss disclosure.
Historical session summaries are not competing dispatches. They remain separate
history (and in historical/state counts and normal eviction protection); a later
proven execution does not certify or replace an unknown earlier session summary.
No prompt/result text or raw error/event is serialized. The ordinary report,
link and task-status paths remain independent.

After a discontinuity, the existing bounded producer-takeover reconciliation
attempt can recover the latest reliable session outcome/end time via native
session get/list metadata only. A newer, time-consistent idle/outcome may refresh
an older historical summary; stale or contradictory metadata cannot. Such facts
stay separate `historical-session` rows with `native-session` provenance, no
execution ID and no invented start. They do not certify the unknown dispatch:
session metadata cannot distinguish an original execution from an unseen resume.
Recovery remains lease/budget fenced, with no transcript access or retry loop.
A terminal rejected for an epoch break also requests one bounded metadata refresh
for its child through the existing parent recovery job, even if restart recovery
already completed while the child was still running. Pending requests coalesce;
an in-flight scan retains one follow-up demand so a child already visited is
scanned again after completion. A private terminal-sequence fence prevents replay
or another observer's duplicate notification from creating a refresh loop. The
existing job, storage and traversal bounds still apply; unavailable admission
leaves the dispatch unknown with capture loss disclosed and permits a later retry.
Refresh results remain separate `native-session` history, never dispatch outcomes.
The private refresh marker uses numeric `0`/`1` states of equal serialized width,
so claiming work cannot exceed the size checked at admission. Earlier boolean
markers remain readable and shrink when claimed or re-saved; no growing boolean
transition can strand an admitted recovery job at the row-byte limit.

`GET /v1/subagent-runs` is side-effect free. Authenticated reconciliation POSTs
create/coalesce finite source/root demand in the same database. A single unref'd
3-second companion timer checks this queue (no empty-queue host scan). The
companion verifies root/location before a transactional claim, then calls only
native session get/list outside transactions. List-by-parent traversal uses
exact links, cycle/depth/page/call/record/cooperative-time limits. Commit rechecks
request claim and persistent capture generation. A disabled capture interval
invalidates outstanding publication even if subsequently re-enabled. Ordinary
reads and duplicate settled requests neither re-backfill nor re-stamp records.
No service or guest native host credentials, session proxy or transcript API is
introduced. Stored facts stay readable with capture disabled or companion absent.
Plan-scoped run reads admit the root session's recorded attributed contribution,
as session-scoped plan lists do, even after its explicit link is removed. This is
read scope only: past contributions grant neither assignment/report authority nor
inherited dispatch plan context.
Plan-scoped accepted-task projection reads only task identity/status/assignee and
link facts, not blocker details or the full stored plan. Valid snapshots may grow
beyond 1 MiB through bounded writes; that response limit is not a stored-plan
size invariant. The existing 1,000-item/64-link structural bounds and run DTO,
accepted-item and response bounds still apply.

The read-seam tests use a real SQLite store and authenticated HTTP server with
the actual delegation registration and controlled native metadata replies.
They are portable evidence, not native-runtime certification. The separate
source/built native fixture records which host boundaries were actually exercised.
An explicit backend-only fixture mode omits UI/browser work, never certifying it.

The report router accepts a plan-free optional `handoff` only from its actual
native child caller. It validates a safe authored one-line summary, server-stamps
the time, stages unknown execution association separately and attaches on unique
interval evidence. Retries and conflicts do not advance task progress.
Changing an interval revalidates an already attached report: one outside its
start/end or next-start bounds returns atomically to session-only staging, preserving its authored
fields and operation identity for retry or later resumed-execution association.
Valid attached claims are not overwritten by other staged reports. Host terminal
facts take priority: if claim staging or total storage has no spare capacity, or
the unknown-execution slot conflicts, the invalid claim is detached and dropped
with `capture.loss` disclosed. The terminal still applies; capture stays enabled
and available. Restaging never prunes host runs to retain the lower-priority claim.
A dropped claim leaves one private operation-ID/hash fence in the affected run's
stored payload, replacing the removed claim without allocating a bookkeeping row.
It retains no authored text and is stripped from every run read DTO. An identical
retry is refused with the existing retired-operation response; altered payloads
still fail operation reuse, while a fresh operation ID remains usable. Saves
preserve the fence across restart and later updates. Ordinary eviction transfers
it to `runs_retired`, under the same total budget and no-fence-loss retention rule;
if a row also carries another claim, admission must have room to retain both
fences. This retention check affects eviction, never terminal persistence.
Current explicit task facts are projected into `accepted` at read time, bounded by row
bytes with an omitted-item count. Plan changes invalidate run-page cursors through
the monotonic run revision; stale stored acceptance is not resurrected.

Terminal-first retention uses the same transaction owner. Protected active state
is never evicted to admit new metadata. Unknown historical metadata is protected,
and the last retained ancestry edge to retained descendants is not a pruning
candidate. No parallel lineage archive is introduced. Pruned authored claims leave bounded
receipt fences counted in the total budget; replay cannot recreate history.
Historical continuation queues persist across companion reload and consume the
same bounded bookkeeping budget. A producer lease qualifies restart recovery,
not activity liveness. The timer performs no native scan for an empty queue;
ignored cancellation still occupies a physical host slot until settlement.

## Plan activity read

`Store.planActivity` seeks an inclusive range of at most 20 keys on the
`revisions` primary key, descending, and left-joins `contributions` on
`(source, plan, revision)` in the same read transaction. It projects metadata,
not full snapshots or the raw actor. The report clock comes from the
contribution: an automatic binding can preserve the older plan clock. For
the fixed user-cancel actor (same predicate as History) or an absent
contribution, the time comes from the revision snapshot. An absent
contribution is not a cancellation; a malformed or mismatched contribution
or a gapped range refuses the window. Contribution input is size-admitted
before materialization; the normal service response ceiling still applies.

Ordinary History takes its existing offset path without the join. Activity
reads retained data from archived and capture-disabled plans without writes,
schema installation, detail traversal, capture bytes or host session reads.

## Plan graph read

The additive revision-1 `/v1/plan-graph` contract is owned by `Store.planGraph` in one read transaction. It checks store/service binding, current progress revision and cleanup generation and projects only complete recorded graph facts. SQL CASE admission bounds the current snapshot to 8 MiB before driver materialization; invalid or oversized input fails closed. The existing 1 MiB encoded response ceiling remains authoritative, with 413 rather than a graph prefix. No history, contribution or timing scan is used, and reads do not install schema objects or mutate receipts/revisions. Capture-off and read-only legacy stores remain readable. `tests/backend/plan-graph-service.test.ts` covers authenticated real HTTP/SQLite, held replies across actual mutations, cleanup/binding conflicts, staged 1,000-item budgets and separately labelled fault-only input/output failures. See `docs/contracts.md` for the frozen DTO and error semantics.

## Plan relation storage and reads

`shared/plan-relations.ts` owns the shared reference format and opted-in read
validation. `shared/plan-relation-store.ts` owns the independent
`plan_relation_*` namespace, outside the exact-format cleanup and run
namespaces. A capable `relate` write installs it in the same transaction as
the revision and receipt; it is not installed by opening a store, health, or
reading a plan. The primary key indexes outgoing references by source, local
plan, kind and task; the incoming index selects live targets by source and
target plan. A `child-plan` relation uses the empty target-item slot. No
existing snapshot or history backfill
is necessary.

SQL triggers on committed structural snapshot replacement and plan deletion
maintain endpoint continuity even for an already-open older binary. They
remove outgoing declarations for lost local tasks and retire incoming
target tasks without removing the dependent's wait. The delete trigger stores
no snapshot or title of the deleted plan. Ordinary status writes and staging
do not recertify or retire links. An archive stays unavailable until restored;
there is no relay of status, cleanup, writes or authority between plans.

The Store projects both ends in one read transaction using keyed lookups,
an at-most 128-edge window per direction and a shared traversal budget (32
snapshots, 8 MiB, 4,096 visits). Snapshot bytes are admitted in SQL before
materialization; traversal verifies the combined graph and carries no graph
across transactions. A cap or invalid graph qualifies coverage as partial
and suppresses readiness claims. The backend and guest share the
single-distinct-unmet rule. Composer mentions recheck the local pin and
remote facts after assembling detail. Guests revalidate the overlay on the
existing selected-reading refresh cadence without querying per task. When
search replaces the list poll, its first batch can return a relation overlay
for the selected key in the same read transaction as the freshness row;
other result keys do not traverse relations.

Child-plan admission reuses the explicit session ancestry check in the
companion and rechecks the recorded target owner and revision in the Store
transaction. It checks incoming and outgoing live child edges to reject a
second nesting level regardless of insertion order. Archiving does not
discard the link; deletion retires it without retaining child contents.
Removing or converting the parent task clears its edge, including on older
structural writers. These use the same relation triggers and schema.

Detail child facts and opt-in list summaries read only directly referenced
current snapshots. Each uses a separate bounded read budget (32 snapshots,
8 MiB; at most 128 detail edges or 32 distinct compact references per parent);
list pages share the snapshot budget across their rows. In board search,
the selected task's child facts travel on the same `planRelations` overlay
in `/v1/search-state`, with no separate freshness request. No additional
history scan, host request, parent mutation or inbox scan is needed.
The guest joins any positive child attention hint to the existing
device-filtered inbox at the same source, plan and revision pins.
No second inbox entry or count is authored.

## Task discovery storage

The first discovery write creates an independent table and cleanup triggers inside the report transaction. Removing either task or changing it to a group retires the link, including when an older writer revises the plan. Detail reads never create tables.

## Task lifetime and report attribution

Task history walks backwards from the current revision. A page returns at most 20 revisions. It uses an adjacent snapshot to prove the oldest transition, and shortens the page when the 8 MiB snapshot budget fills. If two adjacent snapshots only fit in separate requests, the guest follows one signed continuation for the already validated task position. Each request stays within its byte budget. A task’s absence or change in kind ends its lifetime. A missing, invalid or oversized earlier snapshot ends known coverage. Only a validated contribution naming the task supplies reporter attribution. A revision-qualified blocker annotation can supply the reason.

The service signs each continuation for the store, binding, cleanup generation, source, plan, task and head revision. The next page starts at the adjacent revision. After a service restart, reopen from the latest page.

## Closed-plan measurements

Closed-plan Insights scans at most 128 consecutive snapshots and 8 MiB per plan. Each adjacent pair contributes its reported elapsed time for each continuously present task that was blocked at the start while the plan was active. Simultaneous waits count once per task. User cancellation is a lifecycle action and adds no reported elapsed time. Intervals must advance the clock. A missing snapshot, future timestamp or reversed clock ends coverage. The plan span requires coverage back to revision one. A single snapshot cannot establish blocked time.
