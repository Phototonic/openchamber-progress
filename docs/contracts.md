# Production contract v2

## Host permissions

OpenChamber asks for everything the manifest needs in one approval, and gives
nothing until all of it is approved. After an update that needs more, the
extension stays off until it is approved again; see
[Approve new permissions after an update](setup.md#approve-new-permissions-after-an-update).

| Grant | What it is used for |
| --- | --- |
| `sessions` | Names, places and activity of projects, worktrees and sessions, with the name and file of a running session's latest tool call; starting a session for [Continue in new session](ui/summaries-sessions.md#continue-in-new-session) and [Use steps in new session](ui/summaries-sessions.md#steps-again); opening the session that asked, to add [an answer](ui/needs-you.md#answering) to its message box |
| `knowledge` | Plans and to-dos in OpenChamber's Project knowledge, and opening a plan there |
| `workflows` | Workflow run summaries of a session, and opening a run in OpenChamber |
| `service`, `opencodePlugin`, `marks` | The progress service, the companion and the sidebar marks |

`knowledge` and `workflows` are read-only host grants. OpenChamber's grants are
wide: every added project, and every session of this server. The interface uses
less:

- It reads knowledge only for the project on screen and runs only for the
  session on screen, and drops them when either changes.
- It changes nothing: no plan, to-do or run is created, edited, started,
  approved, answered or stopped. Opening a plan or run only shows it in
  OpenChamber's own panel, after a press.
- None of it is progress. A plan's ticked steps are that plan's own count, a
  to-do is not a reported task, and the session stored on a plan is only the last
  one it was sent to, unchecked. They change no task, count, plan state or handoff.
- The host never gives an extension notes, agent memory, run scripts, prompts,
  answers, logs or results.
- Only the interface reads them. They are not sent to the service, the companion
  or the store. A project ID encodes the project's folder path, so it never
  enters a handoff, an export, a log or stored state.

[`host-reads.ts`](ui.md#project-knowledge-and-workflow-runs) is the only module
that makes these calls.

## Host sidebar marks

OpenChamber derives the `marks` grant from `contributes.marks: true`; it is
part of the one approval described in [Host permissions](#host-permissions).

For a verified selected Store/source, the service may publish one mark per
recorded owning session. It selects visible active plans reported less than
seven days ago: a current top-level owner decision or review first, then a
plan with all remaining tasks explicitly blocked, then any other eligible
active plan. This is reported plan state, not proof of activity, a host
permission/question, or a task assignment. Tooltip text contains only fixed
state copy and optional counts from the winning plan, never plan/task prose
or a custom destination. The host owns rendering and opens the existing
Progress panel where row activation is supported. The service sends one
English tooltip and does not read or upload device preferences.

Publication is bounded to 200 targets and 60 changed writes per rolling
minute. The service uses the host's current callback token only. Ordinary
idle stop removes those marks; ordinary wake rebuilds from current Store
state. No `keepRunning`, schedule, schema, wire route or durable data is added.
See [the publisher and projection](backend.md#session-plan-marks-store-projection)
for the ordering, read limits and failure behavior.

## Quiet plans and user cancellation (additive revision 1)

Quiet labels and hiding use only the active plan's valid stored `reportedAt`:
seven elapsed 24-hour days by the viewer clock, rounded down for display.
Invalid and future times never hide a plan. Silence is not a lifecycle outcome
or an observation about running work. Filtering is rail/board presentation only.

Ready `health.planUserCancel:1` advertises authenticated, query-free
`POST /v1/plan/cancel`. Use strict UTF-8 JSON (16,384 bytes maximum), exactly
`{storeId,binding:{sourceId,verified},source,plan,rev,cleanupRev,oid,confirmed:true}`,
with standard identifiers and safe integers (`rev >= 1`, `cleanupRev >= 0`).
Unknown fields, including actors, task changes and outcomes, are refused.
Protocol and schema remain 2; agent inputs and session identity are unchanged.

The authenticated host proxy may cancel one visible active plan in its current
verified bound source, only with recording enabled and matching review pins.
Success is `{storeId,sourceBinding,source,plan,oid,rev,structuralRev,lifecycle:"cancelled",actor:"user",reportedAt}`.
It advances one ordinary revision at service time, preserving tasks, coordinator,
structure and captured history. The server authors `{kind:"user",action:"cancel"}`
in the revision, with no session contribution. History may project `actor:"user"`;
this denotes the authorized action, not a named person. Reopening still requires
the coordinator's explicit `revise` or staged `commit` with `reopen:true`.

Errors have fixed codes only: `invalid` 400, `unauthorized` 401, `not-found` 404,
`method-not-allowed` 405, `request-too-large` 413, `binding`, `conflict`, `closed`,
`disabled`, `source-unverified` or `operation-reused` 409, and `busy`, `corrupt`,
`schema` or `storage` 503.
Replies are JSON, no-store and nosniff. Identical admitted replays return the
original receipt, even after reopening; they never cancel again. Changed inputs
and agent/user operation-ID reuse refuse. Authority and archive/delete fences
apply before replay. Older services must not receive cancellation requests.

## Reporting health observations

Managed delivery, last loaded-byte observation, stored capture control, selected
recorded revision and viewer freshness are independent. A configured binding is
not host approval or current tool inventory; matching load is not a heartbeat,
report receipt or completion. Different loaded bytes warn only while binding,
schema, control and host permission gates remain enforced. Mode is currently
unknown: watched-file disposal and restart-dependent caller-owned config must be
explained conditionally. Legacy/global entries can outlive extension disable.

Setup replies optionally include `reportingIdentity: {storeId, sourceId, verified}` only after the configured store opens and its binding is verified. Unconfigured, unavailable-store and target-inspection replies omit it. This additive metadata does not change protocol/schema versions or grant authority to mutate. Guests must match it to the viewer store and source binding before joining installation/activation observations with a selected report; absent or mismatched identity means the association is unknown.

The board's explicit reporting check performs one setup GET and at most one first-page selected-plan GET, without following cursors. A stored revision is evidence of recorded progress, not independent receipt verification, recent agent activity, tool availability or completion. No selection means no selected report checked; filtered or incomplete history never proves no reports exist. No new polling, endpoint, report write or model call is involved.

Support text reconstructs fixed status fields and a bounded numeric version only. Paths, source/store/plan/session identifiers, timestamps, fingerprints, user text, arbitrary diagnostics and raw errors are excluded. Platform and per-session tool availability remain unknown. Preview and explicit copy are local; clipboard failure offers manual selection. Context changes, close, hide and disposal retire pending observations and copy feedback.

## Storage care (`storageCare:1`)

Ready health of a service with Setup advertises `storageCare:1` (`shared/storage-care.ts`).
Protocol/schema remain 2. Routes are authenticated and strict: unknown fields,
query strings and other methods are refused. Nothing here deletes a plan, a
revision or a captured document, and nothing runs without a request.

- **GET `/v1/setup/storage`** returns `storeId`, `bytes` (the database file),
  `reclaimableBytes`, `backups` and `compaction`. `backups` holds at most 200
  clean-up backups, oldest first, each with `name`, `bytes` and `createdAt`.
  Guests ask only while Setup is open.
- **POST `/v1/setup/compact`** `{storeId, confirmed:true}` rewrites the database
  without its free space. It answers with the same shape once the work ends or
  after about eight seconds. `compaction.state` is `idle`, `running` (with `phase`
  `checking` or `compacting`), `done` (with `before` and `after` bytes),
  `refused` (with a `code`) or `unknown`. A second request joins a running one. The state lives
  in the service's memory and starts again at `idle`.
- A refusal changed nothing. Codes: `busy`, `corrupt` (the full integrity or
  foreign-key check failed, and no repair is attempted), `space` (with
  `neededBytes`), `permission`, `journal-mode`, `conflict`, `binding`, `schema`
  and `storage`. `unknown`, or `idle` after `running` because the service started
  again, means that the Store is as before or already compacted, never between.
- During the rewrite, data requests answer `503 {"error":"busy"}`, and so does
  `GET /v1/setup` once it has waited five seconds. Reports wait
  up to one second and then answer `busy`: not recorded, nothing lost, and the
  same input with the same operation ID may be sent again.
- **POST `/v1/setup/remove-backups`** `{storeId, names, confirmed:true}` deletes
  listed backups for good. Each name must have the exact form
  `cleanup-backup-<uuid>.sqlite`, must have been in this service's last list, and
  must still be the same ordinary file (one name, no symlink, this account's) in
  the Store folder. Otherwise the whole request is `409 conflict` and removes
  nothing. An error reply means that nothing was removed. If the system stops
  half-way, the reply is 200 and `backups` lists what is left. A guest asks for a confirmation that says it cannot be undone.

## Recorded document comparison (additive revision 1)

`health.documentCaptureComparison:1` advertises the read-only DTOs in
`shared/document-comparison.ts`. Protocol/schema remain 2. These authenticated
GET routes reject bodies, duplicate/unknown fields and malformed identities;
responses use `Cache-Control: no-store`. No source-file access, report write,
schema migration, persistent cache or approval/completion action occurs.

Both requests require `storeId`, `source`, `plan`, `cleanupRev` and `binding`
(JSON `{sourceId:string|null,verified:boolean}` of the expected service binding).
Replies echo these identities plus `sourceBinding`, protocol/schema and
`documentCaptureComparison:1`. Same-store rebinding and cleanup changes conflict
(409); missing plan/capture is 404. Archived plans remain readable. Capture off
does not erase history. A filtered list absence is not proof of deletion.

- **`/v1/document-captures`**, optional opaque `cursor`: descending immutable
  capture metadata (`id`, creation `revision`, `hash`, `capturedAt`, recorded
  `path`), at most 50 entries from 128 primary-key candidates per window. It
  returns `scanned`, `revision` (the pinned plan-revision ceiling), `exhausted`,
  `nextCursor` and `limit` (`rows`, `entries`, `bytes` or null). A cursor pins the
  store/binding/source/plan/cleanup, maximum ID and plan revision, so capture-ID
  reuse after unrelated deletion cannot introduce a newer capture. An empty
  window with a cursor does not mean no history. Metadata corruption fails the
  whole window; there is no silent skip or partial successful page.
- **`/v1/document-comparison`**, required positive safe-integer `before` and
  `after` IDs (`before <= after`): validates both same-plan captures and reads
  their bytes in one transaction. Returns both metadata records, `current`
  document/checklist state as observed at that read, and `result` with state
  `equal`, `diff` or `limited`. Equal text may have different capture IDs/paths.
  `limited.reason` is `bytes`, `lines`, `work` or `output`; no partial diff is
  presented as complete. A diff contains unified hunks, old/new line numbers,
  added/removed/context rows, explicit LF/CRLF/no-ending values, three context
  lines and omitted-context counts. Content remains literal text.

Discovery selects no document bodies or source-root envelope. Stored metadata
is bounded in SQL before materialization; current-plan JSON is admitted at
1 MiB, the document projection at 32 KiB and paths at 4096 characters. Cursors
are at most 4096 bytes, queries 16 KiB and replies 256 KiB. Comparison admits at
most two 262144-byte documents, 20000 lines each, one million diff steps and
one million retained integer trace cells. Output is at most 2000 lines and
128 KiB of line text within the reply limit. Newline-preserving lines are
interned before the numeric diff; no unbounded quadratic matrix is allocated.

Current checklist synchronization describes only `current.captureId` at the
observed revision. Historical synchronization is unknown. A later failed file
check can retain an older capture; capture time and last-check time are
different facts. `currentFile: not-rechecked` is always explicit. Neither an
equal diff nor a displayed capture proves that the live file is unchanged,
reviewed, approved, completed or synchronized with a checklist.

Package semver comes from the selected checkout or distribution’s
[package.json](../package.json) and is independent of protocol/schema **2**.
Setup and the loaded tool report their respective package versions; `/health`
`protocolVersion` and `schemaVersion` remain contract versions.

Canonical DTO: `shared/progress.ts` (protocolVersion=2, schemaVersion=2).
Changes to shared contract files (`shared/progress.ts`, `docs/contracts.md`) require
an announced contract revision before consumers update; consumers must switch
sequentially.

## Plan activity (additive revision 1)

Authenticated `GET /v1/history?source=S&plan=P&through=N` returns one
newest-first window of up to 20 consecutive revisions, including `N`. `N` is
a positive safe integer; this form does not accept `cursor` or `limit`.
`PlanActivityWindow` identifies protocol/schema 2, activity revision 1, store,
source binding, source, plan and cleanup generation. `nextThrough` is the
revision just before the oldest row, or null at revision one. Rows carry the
recorded time and exactly one of: report attribution and recorded task IDs,
fixed user cancellation, or unavailable report details. A report with no
task IDs is distinct from unavailable details.

The service refuses invalid or future boundaries (400), missing plans or
unsupported query forms (404), gaps and invalid stored records (503), and
replies over the service's response limit (413). The guest treats those
failures, mismatched identity and older services' unknown-query rejection
as unavailable in Activity only, without inferring deletion or switching to
another read. Without `through`, History and its paging, review digest and
checkpoints keep their existing contract. Older guests make no activity read.

## Plan composer handoff revision 1

The package requires **OpenChamber >=2.10.2** and is built against SDK **2.11.1**.
Older hosts refuse installation rather than installing with omitted contributions
([what they say](setup.md#approve-new-permissions-after-an-update)). This floor does not certify
every newer host or mobile/Electron configuration.

Ready health advertises `planComposerHandoff:1`; absence means unavailable, not
no reported plans. Protocol/schema remain **2**. The following authenticated,
query-free **POST reads** deliberately except the generic GET-read convention:

| Route | Exact JSON request | Success |
| --- | --- | --- |
| `/mentions/search` | `{query:string,directory:string|null}` | `{items:[{id,title,subtitle,url}]}` |
| `/mentions/resolve` | `{id:string}` | `{text:string}` |

Bodies are at most 16,384 bytes, strict UTF-8/JSON, with unknown keys refused.
Search query is at most 200 JavaScript code units without NUL; directory is null
or at most 4096 code units without NUL. Directory is ranking input, not a path to
open. Resolve IDs are the opaque codes returned by search (`p` and five lowercase alphanumerics).
Replies remain no-store, JSON and nosniff. Fixed code-only failures: 400 invalid
body/query, 401 unauthorized, 404 unknown code or missing/deleted/archived target, 405 wrong
method, 413 oversized body, 409 identity/revision conflict, 503 unavailable,
incomplete or failed storage read. Raw input and exceptions are never echoed.

Search matches every normalized token in the plan's own title or ID, not task
text, documents or pooled fields. Normalization is the existing NFC/lowercase/NFC
matcher. Empty query admits candidates. At most 20 distinct source-qualified
plan rows are emitted; menu titles/subtitles fit 120 code units,
with visible, surrogate-safe title ellipses. Discovery admits
at most 512 raw plan and 512 session slots, 1 MiB per snapshot and 16 MiB cumulative
snapshot/session input, with a cooperative 500 ms scan budget. These bounds precede
filtering; results are found candidates, not a library census. Bound/gap stops
preserve **Limited search** in subtitles; no bounded empty result proves no plans.
SQLite busy waits and an admitted synchronous step are not a hard latency promise.

Rank by normalized current directory, then an unambiguous recorded project
association from matching directory records in the verified bound source, then
other locations. Within each class: active before closed, latest report first,
binary source-qualified key ties. Never infer projects from path prefixes or
another source's session IDs. Subtitles retain lifecycle, done/total and **From
another OpenCode setup** / **Unverified OpenCode setup** qualifications.

Resolution accepts only complete current matching items and contributions from
one store/binding/key/revision/cleanup identity. It checks at most 120 detail pages
per attempt, three revision restarts and an 8-second cooperative deadline; partial,
capped or mixed detail refuses rather than substituting a list summary. Archived
detail remains inspectable in existing views but cannot resolve into a new chip.
Search returns a short opaque code as `id`, so the host can deduplicate and label chips without showing plan or source IDs.
The service assigns each code to one store, source and plan in memory, probing for a free code on collision.
Search also supplies a public HTTPS composer-guide URL with a distinct opaque fragment token per plan.
The codes and tokens use one random process key; nothing is saved across service restarts.
The link contains no local path or credential and grants no access to the plan.
Selection resolves the code to `{ text }`; the host retains the URL and selection-time snapshot.
It sends the link in the message and the unchanged snapshot as separate context only while the link is cited.

Clicking a chip reads the exact current plan through authenticated `GET /v1/plan`, with `mention` and `citation` in place of `source` and `plan`.
Every page must match the code and token and the original store and plan; unknown, expired or removed citations show one short unavailable line with a retry control.
While visible, the panel re-reads the first page with the same code and token, and every page only when that page shows a change.
The panel does not show the model snapshot, fetch the public URL, open a session or fall back to the active chat's plans.

Composer output uses the shared pure summary/readiness owner. It includes the
source-qualified key (a deliberate **composer-only** addition to preview identifier
disclosure), matched revision, absolute UTC **Reported as of**, **Reported progress,
not verified completion**, source warnings and **Review before sending**. It is
trimmed at its outer edges and at most **16,000 JavaScript code units**, including
selection context and whole-task omission counts. Eligible rows withheld by the
pending-row or character limit count once; no partial title/prerequisite/safety
sentence is emitted. Counts remain whole-plan; invalid/closed readiness invents no
next step or authority. Mention utility text is English only: requests contain no
device language and there is no server last-language cache. Session actions use
the effective device language; existing preview formats remain unchanged.

These are read-only operations: no reports, receipts, statuses, assignments,
capture/control, cleanup, schema or stored documents change. No document body,
history, timing or transcript is read by mention discovery/resolution. Summaries
omit blocker prose/provenance/waits, tool output, source roots, paths and hashes.
Escaped titles remain recorded data, not a redaction or prompt-injection guarantee.

## Plan/task search revision 1 (frozen additive v2 read contract)

Ready `/health` adds **`planTaskSearch:1`**. Absence means unavailable, never
zero matches. Protocol/schema stay **2**; no migration, stored index, report-tool
change or new permission is involved. Canonical DTOs and ceilings are
`SearchOptions`, `SearchWindow`, `SearchHit`, `SearchState` and `SEARCH_LIMITS`
in `shared/progress.ts`. The real SQLite/HTTP fixture is
`tests/fixtures/plan-task-search.ts`; route proof is
`tests/backend/plan-task-search-service.test.ts`.

### Requests and identity

Authenticated body-free **GET `/v1/search`** accepts only:

| Query | Meaning / bound |
| --- | --- |
| `q` | Optional text, default empty; at most 256 Unicode code points, 16 nonempty whitespace-separated tokens; NUL refused |
| `source`, `session` | Optional existing-format ASCII identifiers (1–80 characters); omitted source means all recorded sources |
| `lifecycle` | Optional `active\|finished\|cancelled\|failed` |
| `status` | Optional task status `pending\|working\|blocked\|done\|skipped` |
| `archived` | `exclude` (default) or `only`; never implicitly includes both |
| `limit` | Integer 1–50, default 20; bounds emitted hits, not scanned plans |
| `cursor` | Optional opaque continuation, at most 4 KiB; return verbatim with identical other criteria |

The encoded query including `?` is at most 16 KiB. Reject rather than truncate.
Unknown or duplicate query fields return404; malformed values400; auth401;
method405; request bodies400; cursor/store/binding conflict409; unavailable,
corrupt, busy or unknown-schema stores503. Errors contain only fixed codes,
never query text, rejected keys, paths or exceptions. The HTTP parser separately
bounds total request headers at32 KiB; requests exceeding that transport limit
can be refused by Node before application routing.

First read returns actual `storeId` and `sourceBinding:{sourceId,verified}`.
Each response includes `protocolVersion:2`, `schemaVersion:2`,
`planTaskSearch:1` and a SHA-256 `fingerprint` of the complete backend criteria
(including raw query and output limit). Continuations bind that identity and
fingerprint. They contain only version, identity/fingerprint hashes, keyset
position, optional pinned plan revision/cleanup generation, membership revision,
task offset and classification/gap flags: no titles, bodies or credentials.
They are not durable jobs, signed authorization grants, a frozen library snapshot
or instructions to retain a server connection. Scope/account/host/live-membership
generation remains a separate consumer identity boundary.

Example: `/v1/search?q=export+csv&status=blocked&archived=exclude&limit=20`.
Every token must occur in the **same entity's own title or ID**; tokens cannot be
pooled across tasks or borrowed from the containing plan. Normalization is
`NFC → JavaScript toLowerCase() → NFC`, with Unicode whitespace splitting.
Case-insensitive ID punctuation remains literal; `%` and `*` are not operators.
Canonical accented spellings match; accents are not removed. This is simple
lowercase, not linguistic/full case folding (`Straße` does not match `STRASSE`).

### Search windows, grouping and counts

`SearchWindow` is **not** `Page<PlanSummary>`, a complete plan detail, a facet
census or an ordinary list prefix. It has:

- `hits`: zero to `limit` rows in binary `(source,id)` plan order, then stored
  task order. A row contains `plan`, `planMatched`, `task` (or null), `ancestors`,
  `omittedAncestors`, `continued`, and `classified`.
- `plan`: current full-plan summary identity/title/location/session, revision,
  structuralRevision, lifecycle, reportedAt, authoritative `counts`, explicit
  `cleanup:{state,revision}` (legacy visible generation0) and `sourceVerified`.
  No working-ID array, documents, source config/data roots or complete items.
- `task`: only `{id,title,status}`. Groups never match/count as tasks. Breadcrumbs
  contain `{id,title}` only; at most8, retaining root and nearest7 when deep,
  with the number of omitted intermediate ancestors. They are context, not hits.
- `planMatched`: whether the plan's own title/ID satisfies text. With no status,
  a plan qualifies for its own match or matching tasks. Matching tasks appear as
  rows; a plan-only hit appears only when there are no task hits. With status,
  only tasks satisfying text **and** status qualify; plan text cannot bypass it.
  Empty text plus status selects all tasks of that status. Lifecycle intersects
  at plan level; source/archive/session filters also precede emission.
- `classified:{matchedPlans:1,matchingTasks:N}` on the first emitted hit of a
  fully classified plan, null thereafter. `N` includes matches awaiting task
  continuation. `continued` is false on that first hit, true on subsequent hits
  of the same plan (including within the same window). This per-plan delta lets
  the board apply its frozen project/worktree predicate **before** counting.
- `counts:{matchedPlans,matchingTasks}`: sum of this window's non-null
  `classified` deltas, **not cumulative totals**. Accumulate once per traversal;
  task-continuation windows do not recount the plan. Full-plan done/total/
  remaining/skipped remain authoritative and never become filtered totals.
- `nextCursor`, `exhausted`: only `exhausted:true` with null cursor ends traversal.
  A full result page, empty window or work pause is not completion. Continuing
  after an output-byte boundary resumes the first un-emitted hit.
- `coverage:{kind:'recorded-current',asSearched:true,gapped,skippedRecords,reasons}`:
  gap flag is cumulative through continuation; skipped count/reasons describe
  this window. Fixed reasons are `invalid-snapshot`, `oversized-snapshot`,
  `invalid-membership`, `oversized-membership`. A skipped record advances once;
  unreadable/corrupt address keys or unknown cleanup formats instead fail closed.
- `work:{planSlots,inspectedItems,membershipRows,inputBytes,outputHits,outputBytes}`:
  measured plan-slot attempts (including an exhaustion lookup), items in accepted
  validated snapshots, returned membership rows inspected, accepted pre-parse
  UTF-8 input bytes, emitted hits and complete encoded response bytes. These are
  per request; resumed plans are inspected again, not served from a hidden cache.

Per transaction: at most64 raw plan-slot attempts,128 contribution rows,8 MiB
accepted snapshot/contribution input,1,000 items per plan,50 hits,8 ancestors per
task,256 KiB UTF-8 response. Raw keyset candidate work is limited **before**
archive/session/lifecycle/status/text predicates; an excluded prefix cannot cause
an unbounded scan to fill a page. An indexed source restriction is allowed.
Owner/current links resolve session membership first; otherwise revision-keyed
contribution windows resume membership instead of declaring a premature nonmatch.
A record too large to parse in one read (or a contribution that cannot coexist
with its snapshot in the input budget) is explicitly gapped, not looped forever.

In-plan task/membership continuation pins progress revision and cleanup generation;
change/disappearance requires refresh409. Completed earlier plans are not pinned
forever. Concurrent changes/insertions behind the cursor can change the observed
library. Accumulated counts mean **found so far**, or **as searched; reports may
change** after clean exhaustion, never a live/transactionally frozen census.
Gapped exhaustion cannot support an exact full-coverage claim. There is no
full-table count, history/body search, broad source enumeration, durable index,
persistent server cursor/job, server-wide cache or automatic continuation.

### Narrow freshness read

Authenticated body-free **GET `/v1/search-state?storeId=ID&keys=JSON`** accepts
those two fields and the optional inbox extension below. `keys` is a JSON array of1–50 distinct `{source,plan}` identifier
pairs (object field order does not affect distinctness). The same16 KiB encoded
query and fixed error discipline applies. Wrong store returns409; empty, duplicate,
extra-field or oversized key lists return400. It returns `SearchState`: the same
minimal identity, a required boolean `captureEnabled` from store metadata, and
`data` in requested order, each row containing the requested `source`, `plan`,
`exists`, `revision` (null when missing), `cleanup:{state:'visible'|'archived'|'deleted',revision}`
and the optional turn observation described below. An unknown key has
`exists:false`, null revision and visible generation0; a deleted key retains its
deleted cleanup generation. Capture state and plan rows share one read transaction.
Without the inbox extension, no unsent keys, items, timing or history are read.

Freshness is authoritative metadata point-lookup evidence, not list-filter absence.
Archive/restore generation changes invalidate results even with unchanged progress
revision. Consumers revalidate displayed keys before reuse, retire continuation and
count authority on changed/missing identity, and offer Refresh search. Failure is
stale/unavailable, never an empty successful read. A missing/non-boolean capture
flag is invalid. Consumers combining freshness batches accept rows and capture
metadata only when all batches agree on capture state; a disagreement is stale
and retried on the normal cadence. Capture changes need not advance plan revisions.
Legacy schema2 and read-only stores work without creating cleanup tables or metadata. Search never mutates
reports, starts/assigns/completes tasks, opens sessions or accesses captured bodies.

## Reported blockers revision 1 (frozen additive v2 contract)

Protocol and schema remain **2**. This revision extends existing schema2 JSON
snapshots and the existing report/detail owners: **no new table, migration,
endpoint or health capability**. Optional fields are not an upgrade requirement.
Existing operations, required statuses, counts, authorization, source/assignment
checks, lifecycle, `oid`/`rev` and receipt semantics are unchanged. Types freeze
before the sequential producer and consumer switch; type declarations alone do
not establish runtime support.

### Deliberate annotation input

Task entries in `start`, `revise` and `stage` accept optional
`blocker: BlockerInput | null`; `commit` consumes staged entries atomically, not
a new top-level blocker parameter. Entries in `change.changes` accept the same
field. A change still requires `id` and `status`; a metadata-only edit repeats
`status:"blocked"`. No other new request fields are accepted.

```ts
type BlockerCategory = 'decision' | 'dependency' | 'review' | 'external' | 'other';
interface BlockerInput {
  category?: BlockerCategory;
  reason?: string;
  nextAction?: string;
}
```

Each supplied prose value must be a nonblank string of at most **512 JavaScript
string code units**, without NUL. Reject blank, NUL or oversized values rather
than truncating them. Missing category, reason and next action are independently
unknown; never synthesize them from titles, documents, inactivity, report age,
prompts, transcripts, tool output or passive host states. Producers supply
purpose-written safe summaries. Literal rendering and bounds are not a
secret-redaction guarantee.

Only the five listed categories are valid input. Unknown keys at every request
object level, including inside `blocker`, remain invalid. Callers cannot supply
annotation provenance, revisions or timestamps. Metadata describes a blocked
**task**, not a group, approval, assignment or separate success flag. Group
entries reject `blocker`, including null. A non-null object requires a blocked
destination. Structural requests resolve inherited status within the ordinary
transaction before accepting it. Incompatible entries reject the entire batch
without partial mutations. Existing **16,384-byte report** and **1,048,576-byte
complete response** ceilings remain; annotation limits do not override them.

### Replacement, retention and clearing

`blocker` is a complete replacement, never a merge:

| Input / boundary | Result |
| --- | --- |
| Explicit object | Replace all content fields; omitted members are unknown. `{}` deliberately records all parts unknown. |
| `null` on a task | Clear the annotation, without changing the requested status. |
| Omitted on a continuously blocked retained task | Retain only verified-current annotation content and its original provenance. |
| Creation, re-entry into blocked, remove/re-add, task-kind change or closed→reopen, with no explicit object | Annotation unknown; never recover earlier text. |
| Nonblocked destination | Clear annotation; a non-null object is invalid. |
| Finish, cancel or fail | Clear current annotations; immutable earlier revisions remain historical. |

Neutral title, link, bind, assignment and unrelated changes preserve valid
annotations. Reason edits alone do not change task status or restart its blocked
interval. Removing reason text does not resolve blocked status. A reporter can
explicitly change blocked→pending/working without completing the task. Staging
publishes neither annotation nor provenance before commit. Failed commit leaves
no partial current metadata. Identical receipt replay changes neither revision,
content nor attribution; changing an annotation under the same `oid` is
`operation-reused`, not an identical retry.

### Stored/read annotation and old-writer validity

`Item.blocker?: BlockerAnnotation` contains the optional content fields plus
required server-authored provenance:

```ts
interface BlockerAnnotation extends BlockerInput {
  reportedRevision: number;
  reportedAt: string;
  reporterSessionId: string;
  attributedSessionId: string;
  mode: 'direct' | 'parent-relay';
  validAtRevision: number;
}
```

Both revisions are positive safe integers and
`reportedRevision <= validAtRevision === enclosing plan.revision`. `reportedAt`
uses the existing ISO timestamp convention; session IDs use the existing 1–80
character identifier rule. A direct annotation attributes the actual caller; a
relay attributes only its already-authorized child and keeps the actual reporter
separate. Explicit structural annotations are authored at the committed revision
and timestamp, never the staging time. Retention preserves original provenance,
even if a newer status-only report has a different reporter. Existing contribution
records and their possibly empty structural `itemIds` do not change meaning.

Before **every committed new-writer mutation**, inherited annotations qualify for
retention only if their complete shape is valid and `validAtRevision` equals the
**previous** plan revision. Clear at the relevant boundaries above, then stamp
retained or explicitly new annotations with the new revision. Never recertify a
stale inherited annotation. An older writer may copy unknown item fields without
advancing their marker, or drop them during structural replacement. Either way,
after any such committed mutation the old annotation is unknown until explicitly
reported again; a later new-writer neutral write cannot revive it. Receipt replay
and uncommitted staging are not new committed plan revisions.

`Store.detail`, including explicit-page tool reads, suppresses stale/malformed
annotations without rewriting snapshots. The UI adapter independently checks
shape, bounds, provenance and revision equality to defend against older services
returning raw inherited fields. Missing optional content remains unknown. Invalid
optional content produces a fixed unavailable/invalid state, never rejected text
or errors interpolated into the view. Unknown future category strings are
unclassified (Category unknown), never mapped to one of the known categories.
Absent metadata from older producers/services is not evidence of no blockers or
success. Older consumers may ignore these additive fields; older producers are
not automatically sent unsupported parameters or forced to update/reload.

Only `assigneeSessionId` supplies recorded responsibility. Annotation reporter,
attributed child, plan owner and historical contributors are distinct facts, not
implicit assignees. If only an item reporter is known, label that fallback without
inventing a report mode or claiming it authored the current reason.

Example requests, starting with an existing revision-1 task named `format`:

```json
{"op":"change","plan":"P-format","oid":"report-wait","rev":1,"changes":[{"id":"format","status":"blocked","blocker":{"category":"decision","reason":"Choose an output format","nextAction":"Select CSV or JSON"}}]}
{"op":"change","plan":"P-format","oid":"clear-details","rev":2,"changes":[{"id":"format","status":"blocked","blocker":null}]}
{"op":"change","plan":"P-format","oid":"resume-task","rev":3,"changes":[{"id":"format","status":"pending"}]}
```

Use actual current revisions and fresh operation IDs. A subsequent
explicit-page tool read or service detail read at revision 2 may contain the
following item excerpt; the second request clears its annotation but leaves the
task blocked; the third removes reported-blocked membership without adding a
done task:

```json
{"id":"format","title":"Select format","kind":"task","status":"blocked","blocker":{"category":"decision","reason":"Choose an output format","nextAction":"Select CSV or JSON","reportedRevision":2,"reportedAt":"2026-01-01T00:01:00.000Z","reporterSessionId":"M","attributedSessionId":"M","mode":"direct","validAtRevision":2}}
```

### Separate reported-blocked timing

Only service `GET /v1/plan` adds optional `blockedTiming?: BlockedTiming`.
It is **response-only**, distinct from `timing`/`PlanTiming`, which continue to
describe reported-working intervals unchanged. No stored duration, caller start
timestamp, tool receipt expansion or timing in compact/explicit-page tool reads
is introduced.

```ts
interface BlockedTiming {
  readAt: string;
  items: Record<string, { since: string; kind: 'exact' | 'lower-bound' }>;
}
```

It belongs to the enclosing store/source/plan/revision and covers eligible
currently blocked tasks across the **whole validated current snapshot**, not the
returned page prefix. Groups, nonblocked tasks and closed plans have no entries.
Absent timing means unavailable; missing/unusable entries mean unknown, never
elapsed zero. An empty map is not an empty-success assertion about blockers.

- **Exact:** `since` is the first blocked snapshot after creation or a proven
  nonblocked, absent, non-task or closed boundary.
- **Lower-bound:** a valid contiguous capped suffix proves only its earliest
  accepted blocked observation; say “at least” and that the start is unknown.
- **Unknown:** gaps, corrupt/missing snapshots, future/regressing timestamps or
  identity/current-snapshot mismatch cannot supply a start claim. Do not bridge
  invalid history or substitute latest report/contribution age.

Repeated blocked, relay, reason-only and neutral reports do not reset the
interval. Unblock/reblock, remove/re-add, task-kind boundaries and close/reopen
do; redundant active reopen is neutral. Timing is independent evidence of
reported blocked status, **not** evidence that inherited annotation text is
current: stale annotation provenance never becomes valid merely because a
status interval can be proved.

Derivation uses the existing Store connection in a finite read transaction pinned
to the detail revision. Validate full current identity, lifecycle/time, unique
bounded items and agreement with the returned page before selecting blocked IDs.
Bound the reverse history scan to **128 snapshot visits, 8 MiB admitted snapshot
text and 1,000 task entries** per detail request, never per task. Admit byte length
in SQL before materializing text. With the independent working reader, combined
timing work is at most **256 snapshot visits / 16 MiB admitted text**. List and
history routes do not scan timing; no retained Store handle/cache, history rewrite,
background backfill or additional list scan is introduced.

Example service response excerpt at revision 2:

```json
{"blockedTiming":{"readAt":"2026-01-01T00:06:00.000Z","items":{"format":{"since":"2026-01-01T00:01:00.000Z","kind":"exact"}}}}
```

Anchor displayed elapsed to server `readAt - since`, advancing from a local
monotonic receipt-time anchor on the existing frame ticker. Preserve that anchor
on cached revisits/repaints; do not subtract server timestamps from browser wall
time or create per-task timers/requests. New replies supply new server anchors;
network transit makes the display approximate. Invalid/future times mean unknown,
not zero. This measures continuous **reported blocked status**, not actual
real-world waiting, model activity, working time or a viewer's personal obligation.

### Detail identity and current attention

Annotations/timing require complete matching detail. Restart/refuse mixed
progress revisions **or cleanup states/generations** across pages; never combine
pre-cleanup annotations with restored/current detail. Retire data and callbacks
on source/store/binding, scope, selected-plan, cleanup, hide and dispose boundaries.
Held retired replies cannot restore attention or issue further continuations.
No new polling owner or subscription budget is introduced.

Current attention requires a visible active plan and an explicitly blocked task.
Finish/cancel/fail stop it without converting leftover task statuses to acceptance.
Archive/delete cannot supply current attention; restore preserves the plan's closed
lifecycle. Explicit reopening uses existing semantics and current reports only.
One row represents each store/source/plan/task identity, without cross-plan
text/title deduplication. Complete active empty detail may say “No reported
blockers”; partial, loading, unavailable, stale and capture-off data cannot make
that unqualified claim. Blocker text/provenance/timing are not added to summary
exports, search indexes or automatic notifications/actions.

## System boundaries

The system has four components: an OpenCode companion plugin that captures explicit
reports; an independent local SQLite progress store; a host-owned loopback service;
and three visible guest frames (the session-scoped rail, compact Work Status, and
fullscreen cross-project board), plus an ephemeral session-action background frame.
Capture writes directly to the store and has an independent
lifecycle: it continues while OpenChamber is closed or the extension is uninstalled,
until explicitly disabled or removed. Stored history is retained on capture removal.
The board lists recorded plans and enriches them with host workspace snapshots;
discovery is not guaranteed complete, and missing or partial live coverage is shown
explicitly. Capture and service require the same host/account and shared local
files; there is no cross-host transport. The service also reads, read-only, the
`openspec` folder of a directory a request names, through four fixed routes
(see [OpenSpec change reading](#openspec-change-reading-additive-v2-read-revision-1)).
It reads the issues of a Beads store there through two more
(see [Beads issue reading](#beads-issue-reading-additive-v2-read-revision-1)).
Those are the only places the service starts a process, and the only processes are
the declared `openspec` command, `node` when `openspec` is a Node script, the
declared `bd` command on a private copy, and on Windows `taskkill` to stop one of
them; every other route starts none.
Host-linked issues and changes stay in the current guest reading, not in reports,
storage or exports. They do not establish plan identity, assignment, progress or
resource state. Only explicit activation of an admitted web address asks the
host to open it; the guest does not look up or fetch linked resources.

Only SQLite opens the Store database and its sidecar files. A direct file open
of them, even a read, can drop SQLite's locks when it closes and let another
process damage the Store. See "Opening Store files" in `docs/backend.md`.

## Reporting participation

Tool registration and guidance do not guarantee that an agent reports progress.
The UI shows report age, coverage and reporter attribution rather than inferring
progress from session activity. Missing reports remain unknown, not completion
or failure.

Resume pointer delivery or consumption is not a reporting action, receipt,
compliance, acceptance or completion. Titles and labelled last-known revisions
are recorded hints; explicitly read current state before any mutation (including
after conflict), and read and confirm a target before reporting from a candidate list.
Neither delivery nor a subsequent read establishes current source-file freshness
or human approval. The capsule selects no action and grants no new permission.

## Tool invocation validation help (additive v2)

The flat tool input schema remains provider-compatible; operation-specific
requirements are enforced by `parseRequest` and described directly in the tool.
Every mutation requires `oid` and expected `rev`. New `start` also requires title
and complete items, using `rev:0`; read accepts only op, one concrete plan ID and
optional 0-based page, never a wildcard or mutation fields. Omit page for a compact
summary without items; explicit page returns paged detail. No defaults are inferred.

Tool replies retain `error` and optional conflict `rev`. Only `error: "invalid"`
may additionally carry optional `hint`, bounded constant recovery text (at most
256 characters), with no submitted values, unknown field names, paths or exception
messages echoed. Consumers must continue to branch on `error`, not hint wording;
older/generic errors may omit it. A `change` naming a group or an unknown item ID
gets a hint that `change` updates existing tasks only and that group status or
structure changes use `revise`. Service HTTP errors remain code-only. This adds
no protocol/schema version, persisted field, read behavior or permission change.

## Advisory activation does not change the protocol

The companion can add one owned section to an eligible outgoing primary context
and one conditional possible-plan-file hint. The section is the fixed activation
guidance only: its text never changes within a session and is byte-identical on
every request where it is present, so it does not defeat a provider's prompt
cache. Everything that varies per request (the one-request hint, the sub-agent
resume capsule and the delegation refusal note) is carried on messages instead and
stays in place on later requests, as described below. Neither is a report receipt, plan,
assignment, review/acceptance, capture, or completion event. Existing explicit
`agent_progress_report` operations, source-optional inputs, transactional control,
authorization and outputs remain unchanged. Hidden/restricted tools are never
enabled by guidance; a child still needs explicit assignment and permitted relay.
Unknown tools, shell/opaque patches and arbitrary/non-Markdown paths are not
inferred as plan documents. Structured plans need no file. There is no new
service/RPC field, durable hint state, prompt configuration or global gate.

A file write qualifies only as a completed `write` or `edit` whose result is a known
success: the structured result of OpenCode 2.2, or from 2.3.0 the tool's one fixed success
line, matched whole and naming the requested file (for `edit` also the one file listed in
its metadata). Failed, refused, partial, multi-file and unknown results never qualify.
Document content and diffs are not read, and no result text is stored or logged.

A qualifying write leaves independent writer and verified direct-parent flags,
at most two recipients. Only that exact parent is looked up: returned ID must
match, project IDs must match, and absolute directories must be lexically
normalized-equal or the parent's directory must be in the host's worktree list
for the writer's project. Immediately visible self/two-node cycles exclude relay. No ancestor
search or sibling/grandparent fallback exists. Each recipient still requires a
verified session/source, enabled capture and an effective report tool. An
ineligible child drops only its own flag; an ineligible parent receives nothing.
The hint says the possible document may have been written by a delegated child,
without paths, child names or inferred assignments. It asks only for meaningful
unreported canonical work the recipient owns or is authorized to coordinate.
Lookup failure preserves valid independent hints. Disable/disposal and duplicate
checks are repeated after awaited lookups; recipient flags publish synchronously.

The same process-local bounded state may coalesce three advisory reasons: possible
plan write, native dispatch and tracker mutation. At most one conditional hint is
added after the content of the latest message of the recipient's next eligible
request that has a valid carrier, consumed on delivery, not a receipt. Proxy reasons are actor-only: no child/parent/ancestor fan-out.
Only plan writes retain the verified-direct-parent relay. Existing 128 pending
recipient and 256 recent call caps remain; no new queues, per-tool history, plan
lookup, source read, report or automatic progress mutation is introduced.

Plan-shaped Markdown paths are named `plan`, inside `plans`/`.plans`, or exactly
`openspec/changes/<change>/tasks.md` or `proposal.md`. Archived changes, spec
deltas and design notes do not qualify. Paths are accepted inside the writer's
directory or a root/worktree directory listed by the host for that same project.
Only lexical path and host metadata are used: no file, folder or repository
metadata is read. A missing, failing, malformed or timed-out worktree list
declines cross-directory observation and relay.

Context notes (the one-request hint, the resume capsule and the delegation
refusal note, with their text and eligibility unchanged) are added after the content
of a message, in a carrier valid for that message's role. On a user message a note
is a text part after the content. On a tool message, the continuation after a tool
call such as a plan-file write, a separate part is not valid, so it is appended to
the output of the message's last tool result: the carrier the completed-result
note below uses, with the same shape limits (a native-proven string or
content-array result). The Code Mode wrapper (`execute`) result is the exact value
its script returned and never carries a note. Any other role or shape has no valid
carrier, and a due note waits for the next request that has one: the hint stays
pending, an armed capsule stays armed, and the capsule and refusal are read again
then, never dropped. Notes due together form one note, in the order hint, capsule,
refusal or cleared line, joined by a blank line. The message and part are copied:
the stored conversation never carries a note. The text is therefore delivered even
to providers that drop plugin system sections.

A delivered note stays where it was put. A provider writes its cache at the end of
the latest message, which is where the note sits, and reads it only when a later
request repeats that prefix byte for byte; with extended thinking the reply's
thinking is bound to that prefix as well. So the companion remembers, per session,
each note it delivered with its carrier (a tool carrier by its call identifier,
position and a digest of its original output, because providers do not keep call
identifiers unique across turns; a user carrier by the message identifier when it
has one, else by its position and a digest of its original content) and adds the
same text in the same place on every later request whose messages still hold that
carrier. Each request's messages therefore begin with the previous request's
messages byte for byte, and a later note on a carrier follows the earlier ones
without rewriting them. The host can dispose of the companion and load it again
while conversations go on, for example after a configuration change or an idle
project, so the memory belongs to the OpenCode process and not to one instance: the
next instance, also one from a newly imported copy of the code, finds the notes
under the same Store, source and session. It is never written to disk and is
bounded: 512 sessions and 16 MiB of note text in the process, least recently used
session first, and per session 256 carriers and 128 KiB of note text, dropping
carriers absent from the latest request first, then the oldest. An evicted carrier,
a restart of OpenCode or a fork loses its note once, which changes the prefix once
from that message on.

A resume capsule or refusal note is delivered again only when its text differs from
the last one delivered in the session, or when the carrier of that delivery is not
in this request with its note (after compaction, a reverted message, an evicted
carrier, a restart or a fork). A capsule lookup that times out adds nothing, and a
note left out as unchanged counts as delivered. A delivered refusal stays in
history after it stops applying, so one fixed line is delivered in the same way:
`Agent Progress note (delegation): the earlier delegation refusal no longer
applies; read the current plan before you declare or link.` It is delivered only
after a successful, complete refusal read that finds no refusal while the last
refusal delivered is still in the request with its note. A read that fails, or is
incomplete and finds no refusal, adds nothing: it neither clears a refusal nor
announces that evidence may be missing, because there is nothing to act on. A
refusal from an incomplete read ends with the line `Additional refusal evidence may
be unavailable or omitted.` The cleared line counts as the last refusal delivered, so the same refusal
returning is delivered again, and it is delivered again when that refusal is still
in the request with its note and the cleared line's carrier is not. The exception
to unchanged replay is a successful, complete read for the same verified child,
store and source that finds no eligible assignments and omits none. The companion
retires all remembered child capsules, including those on absent carriers. If any
would have been replayed, it replaces the most recently delivered one still present
with `Agent Progress note: the earlier assignment note is no longer current.`
Other notes, the original messages, the stored conversation and past requests are
unchanged. A skipped, failed, incomplete or abridged lookup does not retire a
capsule. The outgoing message prefix changes from the first removed capsule,
so cache reuse and thinking bound to the old prefix are not guaranteed there.

The refusal read looks only at the delegation receipts of the plans the session
coordinates. Only a plan's own session can declare for it, and a plan never changes
its session, so receipts of other plans, and ordinary reports, take no part of the
window of 128. It searches the newest 2,048 plans of the source, up to 8 MiB of plan
text, and the newest 4,096 receipts of the session's plans; reaching a bound makes
the read incomplete. Where a source has more plans, the plans the session declared
for in the newest 4,096 receipts of the Store are read as well, so a plan that is
old but in use is found. A refusal of a plan that has since finished is left out,
unless closing the plan was itself the reason. No bound is a time, so an unchanged Store gives an unchanged
note.

A request without the report tool, as from another agent of the same conversation,
or with a failed caller lookup, has no section and gets nothing new, but keeps the
notes already delivered: taking them out would change messages the provider already
has. Every other path that removes the section (capture off or unavailable, source
unverified, an epoch change, disposal, a failure in the hook) also removes every
added note from that request. The memory of a Store and source is cleared only when
capture is read as off. A control that cannot be read, a transient failure, disposal
and a companion bound to another Store or source keep it: the notes return with the
section, and only under the Store and source that delivered them.

Hints also travel in completed tool results, independently of forwarded system
text. The latest verified eligible context must expose both the report tool and
the observed tool directly. Unknown eligibility, hidden report tools, disabled
recording, failed/partial calls, and unknown content shapes leave results intact.
Native-proven string or content-array results get one fixed note after the
original content, with `output`, metadata and returned child identity unchanged.
At most one note is delivered per source/session/model message; recent calls
dedupe within the existing bound. Context and result carriers consume their
own reason bits once; a child's plan observation can reach its verified direct
parent on the parent's next qualifying call, including the returning dispatch.
No plan-presence lookup suppresses notes on already-mirrored work.
Code Mode inner calls still raise context hints, but receive no result note:
they are absent from the direct tool inventory, and native proof shows their
content note is lost on the way back to the script/model. Their hint cannot ride
the wrapper's own result either, so it is delivered on the next request whose
latest message is a valid carrier, usually the next user message, not on the
continuation of that call. Structured-only
results likewise stay unchanged. Neither carrier reports or grants authority.

The dispatch hint conditionally asks coordinators of planned or multi-step work
to start an Agent Progress mirror with `op=start` and the complete real task
structure before further dispatches, if none mirrors that work yet. For planned
work it asks for `op=delegate` with assigned task IDs before the next dispatch so
a permitted, verified assigned child can report its own tasks. It asks not to
repeat reports or declarations that are already current. This is advice, not
detection of a missing plan or a new requirement for ad-hoc dispatches; no
plan-presence query is performed.

Proxy qualification is finite and fail-closed. Exact `subagent` requires a completed
outer event, typed native input (agent/description/prompt strings and correctly
typed optional sessionID/model/background), structured returned bounded child ID,
running/completed status and string output. Cancellation/error or explicit partial
evidence cannot qualify. Exact `linear_save_issue` / `linear_save_comment` require
a completed event and full typed returned success metadata, not an input ID,
nonempty object, reassuring text, tool wrapper or read/list/search result.
Issue output requires non-null typed identifier/UUID, title/status/statusType,
creation/update timestamps, priority integer 0–4 with name, labels array, team IDs,
URL/branch and creator metadata. Comment output requires non-null UUID/body,
creation/update timestamps, attachments array and author ID/name. Required fields
cannot be null; optional nullable lifecycle/context fields must have their observed
null-or-value types when present. Body/title/worker/prompt text is never interpreted
or echoed. Known error/partial indicators reject even otherwise entity-shaped data.

The tracker metadata pin is the observed official remote-server shape dated
2026-10-30, behaviorally replayed through native 2.2.2, not a protocol/version
guarantee for all servers. Unknown aliases and unrecognized/version-drift shapes
stay silent. Transport origin is not a discriminator: structuredContent and JSON
text without outputSchema may yield identical parsed native objects. String output,
including JSON text retained under an output schema, remains unrecognized; the
plugin never parses content text. Code Mode inner hook names can qualify, but
`execute` itself cannot. Where a host shares one call identity between a script and
its inner calls, that can coalesce/lose a reason rather than broaden history. Hints conditionally ask about unreported canonical state,
never assert work start, review/owner approval, assignment or completion, and never
map issue state to plan status. No receipt correlation or compliance promise exists.

Recovery is an optional note on the latest message, never part of the owned
section, only after a
host compaction observed during the loaded plugin lifetime: a live start, an
observe-only compaction hook and an increasing, matching-reason successful end
must pair for the same session/source. Hook/start callback delivery order is not
identity: start→hook→end and hook→delivered-start→end are supported when event
creation times strictly contain the local observation window:
`start.created < firstHookTime <= lastHookTime < end.created`.
No shared attempt token exists on the inspected surfaces. Equal boundaries,
inconsistent/backward clocks, stale observations and overlapping starts decline;
the temporal fallback is not a unique identity or a guarantee for background
precomputation or arbitrarily inverted durable streams. A start or hook alone is not success.
Accepted terminals retire open evidence; failure clears pending recovery.
The first following primary context attempt consumes pending and incomplete
evidence before awaits, retaining a creation-time fence against delayed backfill even if
delivery safely declines. The one exception is a request whose latest message has no
valid carrier: it performs no lookup and leaves the pending completion armed for the
next request that has one. Ordinary turns and uncompacted resumes do no recovery
lookup and retain today's eligible generic guidance. Failed compactions retire
pending recovery; title/generate and summarization requests receive no capsule.
Observation never reads summary text or changes compaction inputs or `result`.

A complete single eligible result is labelled **recorded pointer**; multiple
results or incomplete/omitted coverage are **unconfirmed candidates**, including
an incomplete singleton. Each entry renders the source/plan identifiers, a
JSON-quoted literal title, **last-known revision**, and an explicit concrete-plan
read example. Candidates require reading and confirming a target before reporting;
known omissions disclose that additional eligible candidates may exist, not an
invented exact total. Assigned children receive only the plan pointer and their
complete assigned item IDs with an assigned-only restriction. Eligibility is
defined below; missing/restricted report tools stay missing/restricted.

Observed disable, source/store binding changes and disposal retire pending and
held recovery; re-enable does not backfill. Control is sampled at observer/context
boundaries and after awaits, not polled: an off/on transition entirely between
observations is not guaranteed to be observed. The final authoritative Store read
excludes closed, archived, deleted or no-longer-assigned work. Already dispatched
text cannot be retracted and remains last-known, subject to the unchanged explicit
read/expected-revision mutation protocol. No plan payload is cached across turns;
the companion keeps delivered note text in the memory of the OpenCode process, never
on disk, bounded to 512 sessions, 256 carriers and 128 KiB of note text per session,
and 16 MiB in all.
Unavailable recovery observation or lookup suppresses the capsule without
suppressing otherwise eligible generic guidance or possible-plan-file hints.

### Internal resume read contract (revision 1)

`Store.resumePlans` is a synchronous read-only projection on the existing connection
and read transaction. `ResumeRequest`, `ResumeSelection` and the narrow `ResumeRead`
callback live in `shared/progress-resume.ts`; activation receives the callback, never
the Store, mutation executor or capture access. Requests carry expected `storeId`,
`sourceId`, `sessionId`, `parentId` and complete authoritative `ancestry` (nearest
parent first; null means unknown). Binding, verified source and current enabled
state are checked in that transaction. Missing/uncertain authority returns null;
corrupt required metadata rejects the entire lookup, including previously found
candidates. Callers suppress recovery on read errors, not ordinary generic guidance.

Only visible `lifecycle === 'active'` plans qualify. Root sessions qualify only
for plans they coordinate. Helpers qualify only for a current nonempty explicit
link whose coordinator is an authoritative ancestor, with consistent task assignees;
their independently coordinated work does not qualify. Finished, cancelled, failed,
archived and deleted plans cannot supply recovery. Closed-only sessions retain
otherwise eligible generic guidance without a capsule. History, contributions,
directory similarity and session-tree membership alone never establish authority.

Candidates contain only `sourceId`, `plan`, literal `title`, last-known `revision`
and `scope:'coordinator'` or `scope:'assigned'` with complete `itemIds`. No task
prose, statuses, counts, blockers, document content or source roots escape in a
candidate. `omitted` denotes known candidate/scope omissions; `incomplete` denotes
unfinished discovery. Either flag prevents a uniqueness claim, even for a singleton.
The bounded list is unconfirmed, with no invented exact total. The source ID is
namespace metadata, not the tool's document-path `source` argument: explicit reads
use `agent_progress_report` with `op:'read'` and one concrete `plan` only (optional
explicit page), never manufactured source/oid/rev parameters.

### Adopted bounds / compatibility — progress resume

Selection returns at most **3** candidates in binary plan-key order and stops at
a fourth with omissions/incomplete coverage. Helpers receive at most **20** assigned
IDs per candidate; larger scopes are omitted completely, never partially represented.
Each lookup admits at most **64** open-plan slot attempts (including exhaustion),
**1 MiB** per snapshot and **8 MiB** total JSON, with byte admission in SQL before
text is returned. Validation bounds remain **1000** items and **64** links per plan.
SQLite passes over closed plans (finished, cancelled, failed, archived or deleted)
before a slot is spent or text is returned, so retained history cannot use up the
slots. Closed plans are not validated: damage in one does not reject the lookup.
A plan counts as closed without a full parse only when its first 2,048 characters
are the Store's own fields for exactly that row (ID, source, revision and a closed
lifecycle) and its last 2,048 bytes hold the document reference, the Store's last
field, through to a complete end. A row that was cut short therefore never passes
this way. Every other row up to 8 MiB is parsed as a whole. A plan that neither check
proves closed (unknown lifecycle, unreadable JSON, over 8 MiB) stays open, takes a
slot and is still rejected as corrupt.
The result includes `work:{planSlots,snapshots,inputBytes}` and fixed `limit`
metadata (`slots`, `bytes`, `time`, `candidates` or null). The counters cover open
plans and the exhaustion lookup, not closed plans passed over. They are diagnostic,
not child task scope.

A **100 ms cooperative scan budget** is checked between bounded steps using a
monotonic clock (injectable for tests). Closed plans are passed one row per
statement, each within this budget. A history too large to pass in that time stops
with `limit:'time'`, not a complete answer. Already proven candidates may survive a
budget stop only as incomplete/unconfirmed results; zero candidates means no capsule.
SQLite's existing busy ceiling is at most **1 s**. Neither budget is a hard total
latency guarantee: a synchronous admitted parse or busy wait can exceed the scan
budget. No automatic continuation, history/document scan, cache, schema/index,
write, new connection or public endpoint is introduced.

Rendering adds at most **4096 UTF-8 bytes**, within the one existing advisory
section. Whole candidates are removed to fit, with unconfirmed/omission wording;
identifiers and safety instructions are never truncated. A candidate that cannot
fit is omitted. Quoting titles treats them as literal data, not as a promise of
prompt-injection prevention or secret redaction.

Activation retains at most **128** session compaction records and **256** event
replay identities, independently of existing file-hint bounds. Orphan hooks and
primary retirement tombstones use that same session cap; each
record holds at most one constant-size first/last observation window and open start.
No new timer or persistent correlation is added. Eviction,
reload or retirement can lose an advisory opportunity; they never reconstruct
one from transcripts. Capsule-only authoritative identity work has a **1 s**
deadline with cancellation checkpoints before and after each ancestry await
(at most **32** hops). At most one recovery identity lookup is outstanding; a
host lookup ignoring cancellation cannot start another hop or later inject its
retired result. Its outstanding call can temporarily suppress further recovery.
The request-scoped deadline timer is cleared after use; no background poller exists.

OpenCode **2.2.2** scripted-provider integration with the then-current **2.1.4**
plugin/client adapter verifies source-built and emitted-companion production recovery at
the actual outgoing boundary, not model compliance or desktop-native behavior.
Earlier2.1.4 integration evidence remains historical, not freshly recertified.
Native plugin reload does not re-arm an old completion; a fresh compaction still
delivers. **Host replay remains unexercised:** the pinned event stream is live-only
and volatile, with no replay controls. Duplicate/sequence guards are unit-tested,
not certified against a host-replayed event. After reload or a missed event,
generic guidance remains until a newly observed successful compaction. Broader
runtime/version compatibility is not established. Commands and evidence scope
are in [the compatibility guide](compatibility.md#progress-resume-capsule-verification).

## Fixed authenticated read API

Every route requires the host bearer, including `/health`; bind127.0.0.1 only.
Guests use SDK serviceRequest and never receive bearer/port. Read routes use GET,
except the bounded mention POST reads specified above and the four OpenSpec POST
reads specified in [OpenSpec change reading](#openspec-change-reading-additive-v2-read-revision-1):

- `/health`: `{ok:true,ready:boolean,sqlite:boolean,protocolVersion:2,schemaVersion:2,runtime:{node,bun},diagnostics?}`.
  Unconfigured service is200/ready=false, never an empty progress success;
  configured stores that cannot open (unavailable, corrupt, busy or unknown-schema)
  also stay200/ok:true,ready:false,sqlite:false with their fixed diagnostics — the
  host marks readiness on /health 200 — while store routes keep503 fixed codes.
  This includes unsupported run storage formats as well as newer base schema
  versions: admission validates run storage without migration, health reports
  `schema`, setup status stays reachable, and all store-backed routes refuse
  with503/`{"error":"schema"}` without changing the store.
- `/v1/plans?cursor=0&limit=20&source=ID&session=ID&directory=TEXT`: filters optional;
  `{...Envelope,...Page<PlanSummaryRead>}`. Cursor is an offset; continuation reads
  may see newer revisions, not a falsely frozen cross-request snapshot.
  Session matches creator, current assignment or recorded attributed contribution.
  Directory matches the plan or last-known contributing/assigned session directory;
  labels remain recorded metadata, not live SDK coverage.
- `/v1/plan?source=ID&plan=ID&cursor=0`: `{...Envelope,...PlanRead}`. Cursor advances
  items and contributions in stable stored order; links are current. Return each
  nested nextCursor verbatim as cursor; stop when both are null. If plan.revision
  changes across pages, restart the selected detail read instead of mixing revisions.
  A composer citation passes `mention` and `citation` in place of `source` and `plan`.
- `/v1/document?source=ID&plan=ID&cursor=0&capture=NUMBER`: `{...Envelope,...DocumentRead}`;
  capture is optional on first read; pin returned captureId on continuation pages
  to avoid mixed document versions. Historical capture returns historical-capture
  diagnostic, not a current-checklist claim. Unicode-character cursor; no files.
- `/v1/history?source=ID&plan=ID&cursor=0&limit=20`: envelope/page of
  `{revision,structuralRevision,lifecycle,reportedAt,actor?}`. `actor:"user"`
  is present only for confirmed user cancellation; no raw actor or full snapshot
  is exposed.
  Rows are oldest-first; cursor is a row offset, not a revision. Committed plan
  revisions start at 1 and append one retained row per revision atomically;
  staging/replay create no revision, archive/restore preserve history, and
  permanent deletion removes the whole plan rather than pruning older rows.
  The UI reads the suffix ending at the listed plan revision, starting at
  `max(0, revision - 250)`, within five 50-row pages, then displays newest-first.
  It verifies the contiguous suffix through that boundary and shows a read
  failure if rows/cursors disagree, never an older prefix labelled complete.
  Later appends wait for the next listed revision; no new polling is added.

Unknown routes/queries404; wrong method405; auth401; invalid parameters400;
not-found404; unavailable/corrupt/schema/busy stores503 with fixed codes.
Each service request still makes one bounded admission attempt. For an explicit
Store `busy`, the guest may retry an ordinary progress list or detail read once
within its original reading and deadline; the companion may retry only the detail
call for `op:read` while its binding is current. Setup and mutations are never
replayed automatically. Persistent busy keeps the existing failure shape and manual
recovery path; it is neither a receipt nor evidence of data loss.
No-body/query POST `/v1/capture/disable` and `/v1/capture/enable` change the
transactional control, not history. Disable remains available for a loaded
instance even with modified files; enabling requires verified installed ownership.
The setup routes below share the standalone utility's validator, never a general
filesystem endpoint. Service reports record-only coverage, not live
SDK coverage. Navigation must be verified against the CURRENT host.

## OpenSpec change reading (additive v2 read, revision 1)

Ready `/health` advertises `openspecChanges:1` only when the service has the
OpenSpec reading routes; protocol and schema stay 2. A consumer must not treat a
missing flag as a worktree without changes: without it there are no routes, no
request and no statement about changes. The service reads the OpenSpec changes
of one directory the request names. It writes nothing there, in a store, or in
OpenSpec's own registry, and it never returns a path of the machine.

### Routes and refusals

Four authenticated POST reads. The directory is a body field, never a query.

| Route | Body (strict JSON; unknown keys refused at every level) | Reply |
| --- | --- | --- |
| `/v1/openspec/changes` | `directory`; optional `store` (a name matching the pattern below), and either `archived` (boolean) and `cursor`, or `named` (a change name) | `route`, `root {state, token}`, `stores`, `changes[]` (summaries), `next`, `completeness` |
| `/v1/openspec/change` | `directory`, `token`, `identity` | `route`, `reading` (artifacts, tasks, task files, documents), `completeness` |
| `/v1/openspec/document` | `directory`, `token`, `identity`, `document` (opaque id), optional `cursor` | one page of that document's text; `next`, `shortened`; for a listed document that could not be read (linked, oversized, not text, unreadable) empty text and a `completeness` naming the reason, never a page |
| `/v1/openspec/evidence` | `directory`, `token`, `identity`, `storeId`, `binding {sourceId, verified}` (as the other bound reads carry it) | linked plans, matched task evidence (each match names its task by file, line and the task's source text), unmatched reported tasks, unattached plans, `completeness` |

Bodies stay within the 16,384-byte request limit and must be UTF-8 JSON;
`directory` is 1 to 4,096 characters; a `cursor` is 1 to 1,123 characters (the
file route's longest continuation inside the longest `f1.` wrapping; the
command route's own is at most 1,046). A body over the limit, a query string, a
fragment or any other malformed body is `invalid` (not 413); no body or
exception text is echoed. Replies are `no-store` JSON within the reply budget
below, and never carry a key named like a resolved path (the shared contract
lists them and a structural test walks every reply type). Failures are
`{error: code}` with one of nine fixed codes. A reason is a fixed code too, never
the command's or the system's message, because those carry absolute paths.

| Code | HTTP | Meaning |
| --- | --- | --- |
| `invalid` | 400 | Malformed body, directory, name, cursor or identity. A directory that is relative, a network or device form, holds a NUL or exceeds the limit is decided before the file system is touched |
| `unauthorized` | 401 | Missing or wrong host bearer |
| `not-found` | 404 | Not the loopback origin, no such change in the service's own listing, or an unknown document id |
| `wrong-method` | 405 | Not POST |
| `conflict` | 409 | A stale root token, a replaced root, a root that changed during the read, or a store that is no longer registered |
| `binding` | 409 | Evidence only: the Store identifier or source binding is not the verified one |
| `source-unverified` | 409 | Evidence only: the source is not verified |
| `busy` | 503 | A different read of the same root is running (an identical request joins it) |
| `unavailable` | 503 | A document read that ran out of time, or an internal failure |

`changes` for a directory without a usable `openspec` folder is a 200 reply whose
`root.state` is `no-openspec-folder` or `openspec-folder-unusable` (distinct from
an empty list and from a failed read) and whose `root.token` is null. When the
`openspec` entry is a link or junction, or resolves anywhere but directly below
the resolved directory, nothing behind it is read.

### Bounds, reply budget and text caps

Fixed in `shared/openspec.ts`:

| Bound | Value |
| --- | --- |
| Reply budget | 512 KiB, below the 1 MiB `responseBytes` limit |
| Changes per page | 8 active, 50 archived, 8 for one name |
| Entries of a change folder listed for its time | 50 |
| Files (documents) per change | 200 |
| Tasks per change | 1,000 |
| Folder walk | 2,000 entries, depth 8 |
| One document file | 262,144 bytes (the existing document limit); one reply page of it is 32,768 UTF-16 units |
| Text caps (UTF-16 units; shortened text ends with `…` inside the cap and is marked shortened) | label 80, artifact id 128, heading 256, task text 1,024, file path 1,024 |
| Stores listed in one reply | at most half the reply budget; a longer list is cut and the reply marked `budget-reached` |
| Name limits | directory 4,096 characters, relative path 1,024, folder entry name 255 |
| Gaps listed on one summary | 4 (the last stands for the rest) |
| Command | 10 s deadline, 4 MiB output, 2 at once across all roots |
| Files a command reads by itself | each settings file 262,144 bytes; the files of one change 32 MiB together |
| Request | 15 s |

A task row uses `textTruncated` for a length cut and the optional boolean `lossy`
when cleaning replaced characters such as controls or zero-width characters
with spaces. Both can be true. Either kind of loss prevents text matching for
the source task set. Older services omit `lossy` and may set `textTruncated`
for cleaning as well; guests still treat those rows as unsafe to match.

A reply is assembled up to the budget in a fixed order; what does not fit is
left out, shortened text is marked, and the reply is marked incomplete with
`budget-reached` and, where one exists, a continuation. A large change is never
refused as too large. The request ends on its own timer, not on the command's
exit, and returns what it has with `request-timed-out`. A page of changes the
timer cut continues after the last change it dealt with, so a continuation
always moves forward; a page that got to no change has no continuation and is
only incomplete. Reads happen only when
the reader opens a list or a change or refreshes; no timer, watcher or polling
exists for OpenSpec and the plan views' idle traffic is unchanged.

In a budget-limited `/change` reply, optional `reading.omittedLists` names the
lists that lost entries: `artifacts`, `applyRequires`, `applyMissing`,
`taskFiles`, `tasks` and/or `documents`. When present it is nonempty, has no
duplicates and requires incomplete coverage with `budget-reached`. Counts and
stage still describe the full reading, not the retained rows. A retained missing
apply prerequisite still appears in the retained requirements. A task may name
its actual file even when that file's entry was omitted. The mark does not
excuse invalid entries or contradictions among known facts.

Completeness is `{complete, reasons[]}`. A reading is complete only when its
schema was resolved and every file it depends on was read within bounds. Reason
codes are fixed. **Route** reasons (why the file route answered):
`command-not-found`, `command-disabled`, `form-not-supported`,
`version-not-tested`, `version-not-plain`, `version-mismatch`, `version-check-failed`, `link-not-created`,
`runtime-folder-unusable`, `runtime-folder-in-root`. **Incomplete** reasons:
`command-failed`, `command-timed-out`, `output-too-large`, `reply-unusable`,
`request-timed-out`, `file-unreadable`, `file-oversized`, `file-not-text`,
`file-linked`, `path-refused`, `schema-unresolved`, `schema-not-default`,
`bound-reached`, `budget-reached`. **State** reasons (facts beside a reading):
`no-openspec-folder`, `openspec-folder-unusable`, `store-not-registered`,
`stores-need-command`, `archived-from-files`, `recorded-path-ambiguous`,
`moved-with-archive`, `source-unverified`, `store-unavailable`; and `conflict`.
`archived-from-files`, `moved-with-archive`, `stores-need-command`,
`recorded-path-ambiguous` and `source-unverified` state a fact and do not make a
reading incomplete. `command-disabled` means no command route was tried.

When the version check fails and the worktree is still valid, `/changes` and
`/change` can return a 200 reading limited to the standard file layout. This
does not claim a version or a complete reading. The matching list and detail
route and coverage fields look like this (other fields omitted):

```json
{
  "route": {"kind":"file","reason":"version-check-failed","version":null,"limitedToDefaultSchema":true},
  "completeness": {"complete":false,"reasons":["command-timed-out"]}
}
```

The specific cause is one of `command-failed`, `command-timed-out`,
`output-too-large` or `reply-unusable`; other gaps can also be present. A
version-check failure is not a request deadline or a failure of a command
after route selection. Stores are unavailable; a request for a registered
store never receives the worktree's changes. A file continuation keeps the
original qualification, not a command cursor. Conflicts and request
deadlines still apply.

An older service returns `503 {"error":"unavailable"}` for a failed probe; a
new guest still handles that as a failed read. An older guest that doesn't
recognize `version-check-failed` rejects the new reading rather than presenting
it as complete. Existing routes keep their shape in both consumers.

A plain but untested version is a refusal, not a failed check. For example,
when the installation manifest or the command reports an untested `2.3.1`:

```json
{"kind":"file","reason":"version-not-tested","version":"2.3.1","limitedToDefaultSchema":true}
```

If a tested report disagrees with the manifest (for example, a report of
`2.2.0` with a manifest of `2.3.0`), the reason is `version-mismatch` and
`version` is null. This avoids an older guest describing a tested release as
unsupported. `version-not-tested` is the only file reason that can carry a
version: three dot-separated safe nonnegative integers in at most 50
characters, with no prefix or suffix. Older replies for an untested release
may have `version:null`; the reason still applies. A continuation after a command refusal during
listing preserves that route reason and any validated version. It doesn't
turn the refusal into a version-check failure or a coverage gap.

### Identity, names and the root token

- A change is its **origin** (the worktree, or a registered store by id), its
  root, its **name** and its **archive entry** (the folder name under
  `changes/archive/`, or none). On the wire the root is the directory the
  request itself named, or the store id, bound by the root token. A name alone
  never identifies a change; selections, held readings and evidence links use
  the full identity. The same name active and archived, in two worktrees, or in
  a worktree and a store are separate changes.
- An archive entry's change name is the entry without its leading
  `YYYY-MM-DD-`; an entry with nothing after the date names no change.
- **Name pattern:** `^[a-z0-9][a-z0-9._-]{0,63}$`, for change names and store
  ids. Only a matching name can become a command argument or part of a draft.
  The pattern is also the Windows quoting guarantee for command arguments and
  must not be loosened. Any other folder entry name (1 to 255 units, no NUL,
  `/` or `\`, not `.` or `..`) is still listed and read through files only,
  addressed by exact membership in the service's own listing, and the interface
  shows a cleaned, shortened label. A name with a control or direction-changing
  character is left out of listings.
- A **plain version** is exactly `^\d+\.\d+\.\d+$`; prerelease and build
  suffixes are not plain. A version reaches a reply only when it is plain.
- The **root token** is opaque (`^[A-Za-z0-9_-]{16,128}$`): an HMAC keyed with a
  secret that lives for one service run, over the resolved path (lower-cased on
  Windows) and the device, file id and creation time (change time where none
  exists) of the root and of its `openspec` folder. It reveals no path and
  cannot be forged or carried across runs. The service opens the root afresh on
  every request; a token that no longer matches is `conflict`, and so is a read
  whose root changed while it ran.
- Document ids are opaque (`d` plus 22 base64url characters of a hash of the
  change folder and the path). They are never decoded: each request rebuilds the
  change's own document list and resolves the id against it. A document is
  always a file below that change's folder, read through the confined reader
  within its bounds (200 per change, one file at most 262,144 bytes).
- **Documents of a custom schema.** The file route lists only the default
  names. A reading through the command, where the command's schema is not the
  default or an artifact reports a file outside the default layout (an override
  of the default's own name, say), also lists every other file of the change
  folder (not under `specs/`, no name with a dot segment) as an `artifact`
  document, named by the artifact whose files the command reported
  (`artifact`), or as a `tasks` document when the command tracks it (`not-read`
  with its reason when the reading could not read that task file). An artifact
  with no file yet and a plain output path is listed as `not-written`. A file the
  command reports that the list does not hold, a linked or unreadable one, and
  a cut walk each leave the reading incomplete with a reason
  (`file-unreadable`, `file-linked`, `bound-reached`): a reading never claims to
  be complete with fewer documents than the command named.

### Readings

- **Stage**, one fixed rule in order: Archived when the change lies under the
  archive; Unknown when a needed fact is unknown (schema unresolved, a tracked
  file unread, an unusable reply, contradictory counts); a command reply that
  names no schema, or names one in a form that is no name, gives a
  `schema-unresolved` gap and an unknown stage; Planning while an
  artifact the apply step requires is missing and not skipped; Complete when at
  least one task is tracked and every tracked task is checked; In progress when
  at least one task is checked; otherwise Ready (including no task tracking and
  a task file without tasks, never Complete). An archived change keeps its counts
  and stays Archived with unchecked tasks.
- **Counts** are two, each with its unit, never combined: artifacts (done of
  total, skipped counted apart) and tasks. Task counts have these shapes:
  *tracked and read* (checked, total, exact); *not written* (the default
  schema's task file is absent: exact, no total; on the command route a blocked
  apply with no tracked file counts as not written only when the status shows
  every artifact the apply step requires without an output file, and otherwise
  is a lower bound with no completion claim, because a file that lists nothing
  looks the same in that reply); *none* (the command reports no
  task tracking; command route only); *tracked but not read* (a lower bound:
  checked, no total, not exact, no completion claim); *unknown* (the schema is not
  the default on the file route, or a name differs only by case from the task
  file). Totals count every checkbox, including one with empty text, and are
  never derived from the number of listed tasks.
- **Tasks** carry their file, line, nearest preceding heading, text and the
  upstream number, which is for display only and never an identity.
- **Route.** `route.kind` is `command` (with the plain version it reported) or
  `file` with one route reason. `limitedToDefaultSchema` is true whenever file
  facts are shown, because the file route cannot see a user-level schema
  override. A command that was used and failed stays `command`, with its reason
  in `completeness`; it is never replaced by a file reading presented as
  complete. A command that was not started because the check below refused the
  root's files, or the files of the one change asked for, is told the same way:
  `command`, `limitedToDefaultSchema` true and the reason. A failed command adds
  its own reason (`command-failed`, `command-timed-out`, `output-too-large`,
  `reply-unusable` or `request-timed-out`), which a refusal never does, so a
  reader can tell the two apart; `bound-reached` alone says neither. On a page of the
  command route a single change read from files (a name outside the pattern, or
  a change the check refused) does not limit the page: a refused change names
  its file and reason in its own gaps. A file route reply for an untested or
  mismatched release may carry the plain version that was found.
- **File route.** Default schema only (`spec-driven`: `proposal.md`,
  `specs/**/*.md` after proposal, `design.md` after proposal, `tasks.md` after
  specs and design; apply requires tasks and tracks `tasks.md`). It reads two
  facts by exact line form, without a YAML parser: the schema name (in
  `openspec/config.yaml`, or `.yml`, and in a change's `.openspec.yaml`) and the
  `skip_specs` marker (exactly `true` or `false`). A schema name other than the
  default, a project schema folder that overrides the default's name, a name that
  differs only by case from a file the rules look for, or either key in a form it
  does not recognise makes artifacts and stage unknown (so the reading is never
  complete); documents under the default names are still listed, and files
  outside the default layout are not, because only the command says which files
  a schema owns. Under the default schema a file or folder beside the default
  layout (links and names with a dot excepted) is a `schema-unresolved` gap
  naming it: the route cannot see an override that may own it, so it does not
  claim to be complete. A task is a list item with a checkbox under a
  hyphen, asterisk, plus or numbered marker, whose text may wrap onto following
  lines; the rule is settled by parity with the pinned replies of every tested
  release.
- **Archived changes.** The command lists archived changes with counts but
  refuses their names for status and apply instructions, so an archived
  change's artifacts and tasks always come from files (`archived-from-files`).
- **Stores.** A registered store is read only through the command route: its
  store list and `--store` selector are the only supported way. Without the
  command route stores are `unavailable` with `stores-need-command` or the
  failure cause after a failed version check, never none.
  A store's root is the path the command reports for it; it passes the same shape
  and real-directory checks and gets its own confinement base and token. A 65th
  valid store makes the store list fail with `bound-reached`. A chosen store that
  is not in the command's list is `store-not-registered` (`conflict` for a read
  that carries its token). The store list shares the reply budget (at most half
  of it, then `budget-reached`). Every read of a store's change, a joined one
  included, ends with the conflict check on both the requested directory's root
  and the store's own root.
- **Order.** Active changes are listed with the one last worked on first, in the
  same order on both routes; the command's own order is not used. The time is
  the newest modification time of the change's folder, of its `specs/`, of the
  first 20 folders directly in that by name, and of the regular files directly
  in each of these (in a `specs/` with over 50 entries, of the ones listed). Files elsewhere below it, links and files with a second name
  do not count, no file is opened for it, and at most 50 entries of a folder are
  listed (`tasks.md`, `proposal.md`, `design.md` and a spec folder's `spec.md`
  are looked at even in a fuller one). Times are compared by the minute, so the changes of a
  fresh clone or worktree mostly keep their name order; the name in code-unit
  order breaks ties. A time in the future counts as now. A change whose time
  cannot be read is last and never fails the list. Archived changes are listed
  by the date in their entry name, newest first, then by name; entries without a
  date are last.
- **A list that changes while it is paged.** Editing a change moves it to the
  front, where a later page would not show it. A continuation therefore also
  holds when the first page was read. A change edited since then (or within
  about two seconds before) is left out of its place on later pages and shown
  after all others, by name. So a change can appear on two pages, and a reader
  keeps one row per identity with the later reading; no change that was there at
  the start and stays active is passed over. This relies on file times and the
  service's clock moving forward: a change that gets an older time than its edit
  (restored with its old times, say), or whose time could not be read before and
  now can, may be missed. So may a change created or archived between two pages.
  A refresh starts again and shows the current order.
- **One name.** With `named` the reply lists only the changes of that name in the
  requested root: the active one if there is one, then archived entries whose
  change name equals it, newest first, at most 8 in all. `next` is always null;
  more than 8 is `bound-reached`. `named` is a folder entry name without control
  or direction-changing characters. An unusable one, or one beside `archived`
  (even false) or `cursor`, is `invalid`; a name nothing has is an empty list, not
  `not-found`. The active change is checked and read as `/change` reads it, with
  its own two commands and never one that reads every change, and
  `limitedToDefaultSchema` and the reasons follow the same rules. Archived ones
  come from files, so a command reply that holds one is limited and carries
  `archived-from-files`. A linked folder of that name is `file-linked` and is not
  followed. An older service answers `invalid` to the field.
- **Pages.** Continuations are opaque. For the active list the file route's are
  `c:`, the time of the first page, the minute of the last row (empty once the
  edited changes are being shown) and the base64url of its name, separated by
  `~`; for the archived list `a:` plus base64url of the last entry name. The
  command route's are `c1.` plus the same as after `c:`; a file listing that stood in for a command listing
  carries `f1.<reason>.` in front so that following it keeps the route line. A
  file listing shown because the root's files were refused, or because the command
  failed, continues in the command's form, and the next page makes the check and
  tries the command again. So every change stays reachable while the command keeps
  failing, each page says so by its reason, and the command takes over once it
  works. A page whose command fails or becomes unusable starts where that page was
  to start, never at the first change. A
  command listing whose own folder listing was cut at the reader's bound is
  marked `bound-reached`. A
  continuation that is not the route's own is `invalid` or `conflict`, never a
  page from the start. A document continuation is `p` plus an offset, `~` and a
  mark of the text it is a page of. When the file has changed since, the page is
  not read (`file-unreadable`), so no text is put together from two versions; the
  interface then reads the document once more from its start.

### Confinement

One module, the confined reader, is the only code that opens a file for reading.
On every request it checks the directory's shape (absolute, local, within the
limit, no NUL, no `.` or `..` segment; on Windows drive-qualified only, network
and device forms refused), resolves it, and requires `openspec` directly inside
it (no walking up) to be a real directory, not a link or junction, whose resolved
path is exactly the resolved root plus `openspec`. That path is the one
confinement base. A file is named only by a path below it (no `..`, no absolute
or drive form, no backslash or colon; on Windows no reserved device names). A
file is opened without following a link and without blocking, then must be a
regular file with a single hard link (more than one is refused, because its
other name may lie anywhere), the very file that was looked up and, where the
system can tell (Linux), at the path that was looked up; at most one byte past
the limit is read. A file is text when it is valid UTF-8 without a NUL. A link
along the way is never followed (`file-linked`), and a folder walk never follows a
directory link and stops at the bounds above. On Windows the reader inspects every
component and refuses a symbolic link or junction before opening, then compares
the open file with what it inspected. Other kinds of reparse point are not
detected (the same limit the setup guide states for paths), and a link swapped in
between inspection and opening is a stated, untested remaining race.

The service cannot ask the host which worktrees exist; that check is the
interface's, which offers only a project root or a ready worktree of the host's
current workspace list. The service's guarantee is that whatever directory it is
given, the reply holds only regular text files under that directory's real
`openspec` folder, and nothing is written there.

The command route makes a few bounded reads of its own, outside any root, each
through the same no-link read under a base the caller names: a package manifest
(at most 64 KiB), the first 256 bytes of an entry script, the first 64 bytes of
an executable, and the worktree's `.git` file (at most 4 KiB), used only to
exclude a linked worktree's common checkout from the search path. None of them is
returned to a reader.

**Files the command reads by itself.** The command opens some files without going
through the confined reader. Before a command that reads a root is started
(`list`, `status` and `instructions apply`, for a worktree or a store), the
service looks at those files through the confined reader, without opening them,
and holds them to its own rules:

- *For the root:* `config.yaml` and `config.yml`, every
  `schemas/<name>/schema.yaml` and, for a store, `.openspec-store/store.yaml`
  beside its `openspec` folder. Each is absent or a regular file with a single
  hard link, no link on the way to it, within 262,144 bytes. Which schema a root
  uses is written in YAML the service does not parse, so every project schema
  has to pass. Otherwise no command that reads the root is started, and its
  changes are shown from files.
- *For a change:* its `.openspec.yaml` (also in a folder below it) by the same
  rule; `tasks.md` and the Markdown files in `specs` other than `spec.md` as
  regular files with a single hard link; the `specs` folder not a link; and all
  its files within 32 MiB together. The walk is the
  reader's own (2,000 entries, depth 8); a change it could not walk whole, or
  that holds a name the service cannot address, is refused. A refused change is
  read from files, and no command is started for it.

`list` and `status --all` read every change, so they are used only when every
change passes and none holds another link, such as one in the place of `design.md`
(the command may refuse such a link and fail as a whole). Otherwise the names come from the service's own listing and each
change of the page is read with `status --change` and `instructions apply`, so one
change never costs the others the command. The reasons are the existing ones
(`file-linked`, `file-oversized`, `file-unreadable`, `path-refused`,
`bound-reached`). `version` and `store list` read no root and are not checked.

This protects against the content of a repository. It does not protect against a
local process that changes a file between the check and the command's own read.
Files outside the root are not checked: the user's own OpenSpec configuration and
schemas, and another registered store the root's configuration names.

### Command route: permission and enforcement

**What is declared and what runs.** The manifest declares
`service.permissions.exec: ["openspec", "bd", "node", "taskkill"]`. Releases from
OpenSpec reading up to 1.13 declare the list without `bd`, and earlier ones
`permissions: {}`. The host shows the list in its approval
dialog and compares it, as part of the service scope, for equality, so an
installation approved for an earlier release reviews permissions once after
updating; until then the host keeps the extension off. The extension adds no
consent of its own. Its other grants are in [Host permissions](#host-permissions). The host does not confine a started process, so the service
confines itself, as below. What is actually started, and the only thing:

- the `openspec` command, directly when it is a native program;
- `node`, only to run OpenSpec's own entry script when `openspec` is installed
  as that Node script. On POSIX, this approved `node` entry may start a native
  file named `nodejs` when `node` links to it, without a new declaration;
- the `bd` command, only as a native program and only for a
  [Beads read](#beads-issue-reading-additive-v2-read-revision-1), on a private copy;
- on Windows `taskkill`, only to stop a command the service itself started.
  The name is listed on every system, because the host's list is by program name;
  it runs on Windows only.

OpenSpec and Beads reads are the stated exceptions to the earlier rule that the
runtime starts no process, on every system including Windows.
Health, Setup, permission checks, capture control, reporting, the companion and
every other route, every OpenSpec read answered through files, and a Beads read of
a project without `.beads`, start no process. Exactly one
service module (`service/command-process.ts`) may refer to a process-starting interface: a static check names it, and the dynamic checks
observe every process entry point of the real service.

**Working directory.** A command never runs in a worktree or a store. A runtime
or a version manager may read start-up configuration files from its working
directory, and such files can name code to run; upstream has no option that names
the root, so every command starts in a folder of the service's own.

- The **service runtime folder** is `agent-progress-runtime` under the state
  folder: `XDG_STATE_HOME` when set (an empty value counts as unset; it must be
  absolute, and an unusable explicit value is an error, never a reason to fall
  back), otherwise `.local/state` under the home folder (`HOME`, or the home
  folder the runtime reports); on Windows `LOCALAPPDATA`, which must already
  exist. It holds one dedicated parent, `runs`. It lies outside the managed
  binding folder and the progress store: the command route is not used when it
  resolves inside the root being read (`runtime-folder-in-root`) or inside one of
  those (`runtime-folder-unusable`). The list of those folders (the managed
  binding folder, the default store root and the configured store's folder) is
  read lazily, when a command is about to start and never at startup, and it
  fails closed: when it cannot be determined the service prints a fixed code,
  the read answers `runtime-folder-unusable` and uses files, and nothing is
  started.
- Both are created by the first read that starts the command and by nothing
  else (on Linux and macOS that read may also create `.local` and
  `.local/state` when they are absent), with mode 0700. On Linux and macOS each
  must be a real directory, not a link, owned by the service's user, with no
  group or other write bit; otherwise the route is `runtime-folder-unusable`. On
  Windows each must be a real directory, not a symbolic link or junction, on a
  drive-qualified local path (UNC refused); no ownership or ACL query is made, and
  that limit is stated. Health, Setup, status, inspection and file reads neither
  create nor touch them.
- These checks have accepted local limits: on POSIX, validation checks ownership
  and rejects group or other write access, rather than requiring exactly 0700.
  On Windows, symbolic links and junctions are detected, but other reparse points
  rely on the realpath and junction checks.
- Every command gets a run folder of its own: 16 random bytes in lower-case
  hexadecimal, created under `runs`, never shared or reused. The version report,
  the store list and every read with the store selector get an empty one. A
  worktree read's folder holds only a link named `openspec` (a symbolic link, or
  a junction on Windows) to the confinement base. If the link cannot be created
  the route is `link-not-created`; no directory or copy named `openspec` is made
  in its place.
- The command starts with the resolved run folder as its working directory.
  After it returns, the root is identified again; a root that is no longer the
  one the read started with is a `conflict` and the reply is discarded.

**Removing a run folder.** Removal is the one place this design could alter a
worktree, so it is narrow. It starts only once the command is known to have
exited. The entry itself is inspected and must be the link that run created
(same identity, pointing where the run pointed it); anything else (a real
directory, another link, a file) is never deleted, and the folder is left as
found with a fixed diagnostic (`not-exited`, `entry-not-run-link`,
`extra-entries`, `name-not-pattern`, `entry-busy`, `link-not-removed`). The link
is removed as a link, never through to its target, and then the empty folder is
removed without recursion; no recursive removal exists in that module. A busy
entry is retried a bounded number of times and then left. Before the first
command of a service run, leftovers in `runs` are cleared by the same rules, and
only a folder older than the longest request budget plus 60 seconds (75
seconds), whose name is 32 lower-case hexadecimal characters, and whose only
entry (if any) is `openspec` and says it is a link or junction; a newer folder
may belong to another running service. A command waits at most two seconds for
that pass. An explicit clear never creates folders and distinguishes missing
folders, unexamined folders (failed validation or listing), completed scans
and scans capped at 1,000 entries. The shared first-command pass reports a
completed or capped scan once, even if it finishes after the wait. An unexamined
scan is reported once until a scan completes; a failed listing can be retried
on a later command, but no extra pass runs for diagnostics. An acquisition
refusal is reported when its reason or cause changes, or when it first occurs
after a successful acquisition. Service logs carry only counts, fixed reasons
and allowlisted filesystem causes, never paths, entry names, raw exceptions or
command output. Guest replies are unchanged.

The run-folder listing uses the path after `lstat`, not a no-follow directory
handle. This and the validation limits above concern local changes requiring
write access to the user's own private folders.

**Ending the service.** On SIGTERM or SIGINT the service stops every command it
started (the process group on POSIX, `taskkill` on Windows) and removes their run
folders before it closes, and starts no new one, all within a few seconds. A
command that cannot be ended keeps its folder, which a later service run clears
under the leftover rules above.

**Which file is started.** The service resolves the command itself and passes a
full path; it never relies on the system's own search, which on Windows looks in
the working directory first.

- The search path is the service's `PATH`, reduced to absolute local entries
  (at most the first 256) that lie outside the root being read and, for a linked
  worktree, outside its common checkout, as written and once resolved. Relative,
  empty, network and device entries and duplicates are skipped. On Windows the
  extension list (`PATHEXT`, default `.com .exe .bat .cmd`) orders the candidates.
- The first match decides; a later match is never tried. On Linux and macOS a
  file the service may not execute, or a link that leads nowhere, is skipped as a
  shell skips it. A match in an unsupported form is a refusal, never a skip.
- A native program is decided by leading bytes, never by name: ELF or Mach-O
  (thin or universal) on Linux and macOS, a `MZ` header on Windows. It must still
  be named `openspec` (`openspec.exe`) once links are resolved, lie outside the
  root and have no folder named `shims` in its path.
- **OpenSpec's own Node script.** On Linux and macOS the first match resolves,
  through links, to a script whose first line is exactly `#!/usr/bin/env node`
  (trailing blanks ignored); the manifest is the nearest `package.json` within
  three folders from the script's own, and the nearest one decides. On Windows the
  first match is the `openspec.cmd` of a global npm installation (a regular file,
  not in a `.bin` folder): it is neither read nor run, and the manifest is at
  exactly `node_modules\@fission-ai\openspec\package.json` beside it. The manifest
  is a regular file of at most 64 KiB read through the bounded no-link read; its
  `name` must be `@fission-ai/openspec`; its version must be plain and in the
  tested list; its `bin` entry for `openspec` must be a relative path without
  `..` ending in `.js`, `.mjs` or `.cjs`, naming a regular file inside the package
  folder with no link along the way and outside the root, and on Linux and macOS
  the very script the first match resolved to. The script is started as
  `node <script> <arguments>`.
- `node` is resolved by the same rules: the first match on the filtered search
  path (on Windows only `node.exe`; `node.cmd`, a `.bat` and every other extension
  are refused), a native program by content, still named `node` (`node.exe`) once
  links are resolved, outside the root and not under a `shims` folder. On POSIX,
  the `node` match may instead resolve to a native executable named `nodejs`,
  with the same checks. When only `nodejs` is on the search path the route is
  `command-not-found`; any other resolved name is `form-not-supported`. Either
  way the file route answers. This concerns the verified Node-script form only:
  a native `openspec` needs no `node`.
- Everything else is refused with a fixed reason and the file route is used: a
  `.bat` or other `.cmd` file, a `.cmd` with no OpenSpec package at the fixed
  place, wrapper scripts, scripts for another interpreter, shim folders, other
  package managers' layouts, local `.bin` launchers on Windows, and a manifest
  that is a link, oversized, unparseable or of a package with another name.
  Nothing is ever resolved through a package runner, the worktree's dependency
  folders or the working directory, and the command interpreter is never started.

Shim classification detects the folder name `shims` only, not every possible
shim. On POSIX the resolver checks execute access on the candidate or its
resolved link target, but that check is not an independent guarantee at launch.
These limits concern local changes requiring write access to the user's own
private folders.

**Arguments and environment.** The command is started directly with an argument
list built from fixed templates, never through a shell, with input closed, error
output discarded and a hidden window. The only variable parts are a change name
and a store id, each matching the name pattern and present in the service's own
listing. The commands, each with `--json` and, for a store, `--store <id>` last:
`version`; `store list`; `list` (with `--archived` for the archived list);
`status --all`; `status --change <name>`; `instructions apply --change <name>`.
Nothing else, and the version report never asks for a registry check. The
environment is built from nothing: the filtered search path; on Linux and macOS
`HOME`, `TMPDIR`, the locale variables (`LANG`, `LANGUAGE`, `LC_ALL`, `LC_CTYPE`,
`LC_MESSAGES`, `LC_COLLATE`, `LC_NUMERIC`, `LC_TIME`), `XDG_CONFIG_HOME` and
`XDG_DATA_HOME`, each when set; on Windows `USERPROFILE`, `HOMEDRIVE`,
`HOMEPATH`, `APPDATA`, `LOCALAPPDATA`, `TEMP`, `TMP`, `SystemRoot`, `SystemDrive`,
`windir`, `LANG`, `XDG_CONFIG_HOME` and `XDG_DATA_HOME`, each when set; and always
the switches `OPENSPEC_TELEMETRY=0`, `DO_NOT_TRACK=1`,
`OPENSPEC_NO_UPDATE_CHECK=1`, `OPENSPEC_NO_COMPLETIONS=1` and `NO_COLOR=1`.

**Stopping and limits.** A deadline (10 s) or the output limit (4 MiB) stops the
command together with what it started. A stopped command is an incomplete reading
(`command-timed-out`, `output-too-large`), never a partial parse; a command that
exits with an error, or whose JSON reports an error entry, is `command-failed`;
text that is not usable JSON is `reply-unusable`. At most two commands run at
once across all roots; others wait within their request budget.

**One retry.** Every command the runner starts only reads (`version`, `store list`,
`list`, `status`, `instructions apply`), so a command that exits with an error
within two seconds of starting, with nothing on stdout that parses as JSON, is
started once more as a new process after a pause of a tenth of a second. A
deadline, output or request stop, a start failure, a refused form, and any reply
that parsed (an error entry or error object included) are final and never
retried, and the second start is never retried. The retry runs inside the same
per-command deadline, output limit and request timer (an ended request starts
nothing), and the first attempt's output is already gone, so the reply budget is
unchanged. A page of changes reads two changes at a time, in a fixed order. A read
therefore starts exactly the commands of its plan when nothing
fails; a failure that persists is `command-failed` after two starts of that one
command. The public reply is the same either way. The reason behind a
`command-failed` (exit status, time taken, size of the output, never its text) is
reported only to the runner's observer.

- On Linux and macOS the command runs in its own process group, which is asked to
  end (`SIGTERM`) and killed after one second.
- On Windows the service ends the process tree with `taskkill`, by full path:
  `System32\taskkill.exe` under the folder the `SystemRoot` variable names, which
  must be a drive-qualified local path with a regular file (not a link) there;
  never looked up on the search path. Its arguments are `/T /F /PID` and the
  integer id of a command the service itself started that has not reported its
  exit. It runs in that folder with `SystemRoot` as its whole environment, input
  closed and output discarded, with a three-second deadline, and counts as a tree
  stop only when it exits with success. It is never started after the exit is
  reported, because the id may then belong to another program.
- If `taskkill` is unusable or fails, the service ends the command process
  itself. Anything that process had started may then outlive it; this is stated
  as a limit, and nothing claims it ends with the service.
- A run folder is released only after the exit is reported. A process that cannot
  be ended frees its slot after ten seconds, never its folder.

**Tested releases.** The command route is used only for a release named in the
tested list, an exact allowlist and never a range: `TESTED_RELEASES` in
`shared/openspec.ts`, at this release `2.2.0` and `2.3.0`. The reported version
and the manifest's version must both be plain, in the list, and equal: a version
that is not plain is `version-not-plain`, a release outside the list (an untested
patch such as 2.3.1 included) is `version-not-tested`, and a reported version
that differs from the installed package's is `version-mismatch`. The verdict is
remembered per executable file until that file changes. A release enters the list
only after the reply comparison and the canary have passed against it on Linux and
on the native Windows job, and the list equals exactly the releases whose lock
folders that job installs and tests (`tests/fixtures/openspec-real`). A release
that does not pass is taken out of the list and out of these guides. For a listed
release the service reads only the fields it needs and ignores the rest; an
artifact status other than `done`, `ready`, `blocked` and `skipped`, an apply
state other than `ready`, `blocked` and `all_done`, or a missing or mistyped
needed field makes the reply unusable. The **canary** reads a root whose
configuration and project schema carry hook-like keys and templates that would
write a marker file if anything ran them; no marker may appear and every file
must keep its bytes and times.

**Reported paths.** The command reports its root and files as absolute paths, in
spellings that depend on the system (a file under the run folder's link or under
the real folder, a system alias such as `/var` and `/private/var`, a short and a
long name on Windows). The reported root must pass the directory shape check,
resolve, and equal the run folder (compared without regard to case on Windows),
or, for a read with the store selector, the root the service validated for that
store; otherwise the reply is unusable. A reported file is never opened, resolved
or inspected as reported: its text is matched by prefix, with a separator after
it, against the spellings the service itself knows (the link as created and as
resolved, on Windows both resolved forms, and the confinement base). The rest
must be a relative path without `..`, and only that path is given to the confined
reader. A path that matches neither is dropped. A task or file outside its
change's folder, or a change folder other than `changes/<name>`, makes the reply
unusable. For an apply reply this is the whole reply: if any one task names a
file outside its change, none of that reply's tasks or fields is used and the
reading is marked incomplete (`reply-unusable`), never a reading that silently
lacks a task; a name the service's own listing does not hold is dropped and the
reading marked incomplete. Text from the command is literal data within the caps
above.

### Reported evidence

Nothing new is stored; the lookup reads existing plan summaries and details of
the verified source. It checks the source binding as the other bound reads do and
answers their `binding` and `source-unverified` refusals; a Store that cannot be
read gives `available:false` with `store-unavailable` beside the change's own
facts, which need no Store. Reports are separate evidence: they never change a
checkbox, a count, a stage or a file.

- **Plan to change.** A plan can link when the canonical path of a saved
  capture is still supported by its current binding and, compared as text with
  the root the service resolved, names a file inside
  `openspec/changes/<name>/` or `openspec/changes/archive/<entry>/` of that root
  (Windows-shaped text is compared with `/` separators and an upper-case drive
  letter; no other case is folded; dot, empty and parent segments name nothing).
  The path is never opened or resolved. A failed rebind can leave the older
  capture readable, but it cannot attach the plan to either change unless the
  current binding is proven to refer to that same capture path. An active name
  that no longer exists follows to the sole archive entry carrying it
  (`moved-with-archive`); an active change that exists while an archive entry also
  has its name is attached to neither and listed as `recorded-path-ambiguous`
  under both. A finished plan that is reopened, or a change moved back, keeps its
  link. A plan reported from a removed worktree links to nothing, which is never
  stated as "nothing was reported".
- **Task to task.** Evidence attaches to a source task only when the reported
  title and the source text are equal after normalisation (Unicode compatibility
  form, lower case, collapsed white space, and one leading outline marker
  such as `1.` or a dotted number like `3.5` removed). Bare leading numbers
  remain content: `3 retries` matches neither `5 retries` nor `retries`.
  Each normalized text must be unique in its plan and in the change. Position,
  the upstream number and reporter identifiers never attach anything. When the
  change's task list is not whole (any gap, an unread tracked file, or a task
  whose text was shortened or altered), no task is called matched or unmatched.
  When the active or archived listing is not whole, the links that depend on
  it are dropped.
- **What is shown.** Per matched task: the reported status, since when (exact or
  a lower bound, as the existing timing reads give it), the assignee, the
  reporting session and a current blocker with its reason and time. History lists
  linked plans, unmatched reported tasks and unattached plans.
- **Bounds.** Both passes and both archive states use one Store snapshot, in
  pages of 50: first the plans recorded for the resolved root or its validated
  worktree spelling (a shared 4 pages per archive state), then the source
  without a directory filter (10 pages per archive state), deduplicated. For
  registered stores, the priority pass uses only the store's resolved root.
  Directories determine read priority, never links. A later plan revision or
  cleanup generation change suppresses the affected association and its task
  evidence with `conflict`.
  Twenty linked plans have their tasks read and twenty unattached plans are
  listed. A bound or a failed read marks the evidence incomplete; the reply is
  assembled within the same 512 KiB budget.

## Planning tools in use (additive v2 read, revision 1)

Ready `/health` advertises `planningTools:1` only when the service has this route;
protocol and schema stay 2. The interface uses it to leave out planning tools that
no project uses. Without the flag it leaves out
nothing and asks nothing. Vocabulary, limits and parsers are in
`shared/planning-tools.ts`.

| Route | Body | Reply |
| --- | --- | --- |
| `POST /v1/planning-tools` | `directories` (1–64 absolute directories), `tools` (one or more of `openspec`, `beads`, `speckit`, `superpowers`, `omo`, `slim`, `gsd`, each once), optional `elsewhere: true` | `{used:{<tool>:[place, …]}}` for exactly the tools asked for |

A place is the position in `directories` of a folder that uses the tool, in
rising order. A reply names no folder and says nothing else about one.

- **What counts as use.** For OpenSpec, an entry `openspec` in the folder that is
  not a plain file. For Beads, an entry `.beads` in the folder or, for a linked
  worktree, in its main checkout ([Finding the store](#finding-the-store)). For the
  others, a folder in this one: `.specify` (Spec Kit), `docs/superpowers/plans`
  (Superpowers), `.omo/plans` or `.sisyphus/plans` (Oh My OpenAgent), `.slim/plans`
  or `.slim/deepwork` (OmO-Slim), `.planning` (GSD).
- **Superpowers without that folder** is in use when a file in `docs/plans` begins as
  one of its plans. With `elsewhere: true` a plan in the other places of
  [Project plan reading](#superpowers-plans-in-other-places) counts too. An interface sends the key
  only where ready `/health` advertises `superpowersElsewhere:1`: an older service
  refuses it, and an older interface could not show those plans.
- A service that does not advertise `projectPlans:1` knows only `openspec` and
  `beads` and refuses the rest, so the interface asks it only about those two.
- **What the look does.** It asks the file system whether those names are there,
  and reads the small `.git` file of a worktree to find its main checkout. Of the tools'
  files it opens only the beginnings of possible Superpowers plans: the first 4,096 bytes
  of the Markdown files in the shared folders above, never through a link. It starts no
  process, writes nothing, keeps nothing and logs nothing. It says that a folder or a
  plan is there, not that all of it can be read.
- **That look comes last**, after the names of all tools, and may take a second of the
  request's three. It stops at a project's first plan and reads at most 40 beginnings in
  each folder, the last names first. What was not reached in time counts as not
  used, and the answers for the other tools still go out. The same holds for a project that
  is still waiting for a file that does not open.
- A folder that is missing or cannot be looked at counts as not using the tool.
- OpenSpec used only through a registered store, with no `openspec` folder in the
  project, is not seen. **Always show** offers the entry there.
- Refusals: `400 invalid` for any other body or a query, `405 wrong-method`, and
  `503 unavailable` when the file system has not answered within 3 seconds. The
  interface then keeps its last answer, and without one shows the entries.

The interface sends only folders the host lists, and only the tools whose
setting is Automatic ([Planning tools](ui/shared.md#planning-tools)).

## Project plan reading (additive v2 read, revision 1)

Ready `/health` advertises `projectPlans:1` when the service has these routes;
protocol and schema stay 2. They read the plan files of Spec Kit, Superpowers,
Oh My OpenAgent, OmO-Slim and GSD Core as one shape. OpenSpec and Beads have reads
of their own, because each has a program that knows more than its files do.
Vocabulary, limits and parsers are in `shared/project-plans.ts`, the meaning of each
format in `service/project-plans-formats.ts`.

| Route | Body | Reply |
| --- | --- | --- |
| `POST /v1/project-plans/list` | `directory`, optional `tools`, optional `elsewhere: true` | `{tools, plans, hidden, gaps}` |
| `POST /v1/project-plans/plan` | `directory`, `id` | `{plan}`; null when it is gone |
| `POST /v1/project-plans/document` | `directory`, `id`, `document`, optional `cursor` | `{page, reason}`; both null when the plan has no such document |

The `tools` of a list request are at least one of the five, each once: only their
folders are looked at. Without it all five are. The interface asks for those that its
settings offer and the folder may use, so a hidden tool's files are never opened.

An `id` is `{tool, path}`. The path is below the project folder and must have the
form of that tool's plans, so a request can name no other file. For Superpowers these
forms include the names in the places [below](#superpowers-plans-in-other-places), and a file there is
answered for only when it begins as one of its plans. A document is
asked for by an id from the plan's own listing, which is made again for each page.
Its `cursor` carries a mark of the text. When the file has changed since the page
before, the reply has no page and the reason `file-unreadable`, and the interface
reads the document once more from its start.

| Tool | Plans | Items | Beside them |
| --- | --- | --- | --- |
| Spec Kit | folders in `specs`, only next to `.specify` | tasks of `tasks.md` | `.specify/feature.json` names the current one |
| Superpowers | `docs/superpowers/plans/*.md`; in the older `docs/plans` only files that name a `superpowers:` skill; [other places](#superpowers-plans-in-other-places) | `Task N` headings with their checkbox steps | the design named by `**Spec:**`, below `docs`; the records of its runs, `.superpowers/sdd/<name>/progress.md` |
| Oh My OpenAgent | `.omo/plans/*.md`, older `.sisyphus/plans/*.md` | the checkboxes its own checklist counts | `boulder.json`: state and OpenCode sessions of a work |
| OmO-Slim | `.slim/plans/*.md`, folders in `.slim/deepwork` | rows of the first table that has a prerequisites column, else numbered checkboxes, else the rows of a table of tasks with a status; for Deepwork the lanes of `progress.md`, or its passes when it names no lane | the head files of `.slim/deepwork` |
| GSD | phase folders in `.planning/phases` | `*-PLAN.md` files with their tasks as steps | `ROADMAP.md`, `STATE.md`, the verification report |

- **Prerequisites are only what the text names by id.** Spec Kit: "depends on".
  Oh My OpenAgent: "Blocked by" of a task, else its row in the dependency table.
  OmO-Slim: the prerequisites column, or the line for it below a numbered checkbox. GSD: `depends_on`. Superpowers names none. The
  order of tasks, phases, waves, `[P]` and shared files never make one. An id that is
  missing or given twice is `unresolved`. Wording that is more than ids comes along
  as `waitText`, beside the ids it names. The ids of the plan come first, whatever they
  read like. Else the numbers after "wave" or "phase" and a count (`8 tasks`) are none,
  except in a table whose rows are the phases; the ids in brackets after a wave are.
  What follows on "blocks", "required by" or "in parallel with" is about other tasks, and
  so is an id after "not". "Does not depend on" names nothing. A row of the dependency table counts for every task in its first cell
  (`4, 5`, `F1-F4`), but a row for one task alone says more than such a row, wherever the two stand.
- **State is what the file records.** A checkbox, all checkboxes of a task's steps, a
  status column, or for GSD a summary: `done` (`halted` and `blocked` are `stopped`). `[~]` is
  `stopped`. Without any of these it is `unknown`. `open` says only "not recorded
  as done", never that work began. A status column of OmO-Slim that adds more to `done` than when, by what change
  or that all of it was accepted (`completed except the export`) is `unknown`, and its words are in the details. Any other GSD summary says that a plan was carried out;
  whether the result holds is `verification`.
- **OmO-Slim plans** follow no template, so their tasks are read in three forms, and only the first that a file has.
  - **A table with a prerequisites column**, which is called after "depends on", "prerequisites", "blocked by", "needs"
    or "requires", also with more around it (`Concrete requires`, `Needs first`, `Requires (reason)`). Of a column that
    also holds what the task gives (`Requires → output`), only what stands before the arrow in each part of a cell is a
    prerequisite. Questions such as `Requires review` are no such column. In a sentence, an id that no row has is
    `unresolved` only when it is written like the ids of the table; `30 days` and `a` are words. A number that belongs
    to another word, as in `Python 3`, `zod@3` or `version 3`, is no task, also when a task has that number; after a
    word that relates, as in `blocked by 3` or `finish 3 first`, or the name of a column, as in `Step 3` in a table with
    a column `Step`, it is one. Where a table has both, `Requires` gives way to a plainer name such as `Depends on`. A table
    that only has `Requires` may be about what the parts run on: it is taken after every other form, unless one of its
    cells names a row. A cell that begins
    with "none" and goes on names nothing. The whole wording stays in `waitText` or in the details. A first cell
    such as `K · types` begins with its id when no other row has the same one.
  - **Checkboxes with a number in bold**, `- [ ] **1. Title**`, under any headings. The tick is the state, boxes below
    one are its steps, and a line `Dependencies: 1, 3` below it names prerequisites. When an open or stopped box
    stands beside them without belonging to one, `complete` is false.
  - **A table of tasks with exactly one status column**, without arrows. The first column must be a unit, task,
    component or id, and either a column says what comes of a row, or the first is a unit or task and every status is
    a known word. Tables and sections about risks, questions, decisions, options, files, findings or history are never
    tasks, nor are tables whose second column is a check, test, requirement or the like, and sections of evidence, checks,
    acceptance, requirements, references or blockers that do not also name work. A column of evidence beside an outcome
    is allowed. A table that cannot be told from these is left out. When an open or stopped box, or an unfinished
    task of another table or list, stands beside what was read, `complete` is false and the plan has `unread: true`:
    that all its tasks are done does not say that the plan is. Beside a table that names prerequisites this holds only
    once all tasks of that table are done. The field is left out otherwise.
- **Superpowers.** It never asks its agents to tick the boxes of a plan. It keeps a record of
  a run in `.superpowers/sdd/<name>/progress.md`, whose first line names the plan, and
  deletes it after a clean final review.
  - With a record of this plan, a task is `done` when all its boxes are ticked or the record
    has a line `Task N: complete`, also with parked findings. Every other task is `open`. The
    evidence is `status` where the record decides, and the interface then names the record as
    its source. Two records of one plan count as one. An id that two tasks share is left to
    their boxes: without a ticked one the task is `unknown`.
  - Without a record, the boxes decide as soon as one step of any task is ticked. Until then
    every task is `unknown`, because empty boxes say nothing.
  - Steps come with `done: null` while no step of the plan is ticked, and for a task that is
    `unknown` or `done` without all its boxes.
  - Only a record in the folder that is read counts. A run in another worktree keeps its
    record there. The last 100 folders by name are looked at. A missing record is no gap; a
    linked, oversized or unreadable one is. Of one plan's records at most 1,000 task ids are
    kept, as many as a plan may have tasks. Past that there is a gap, and a task that the kept
    part does not name is `unknown`.
  - A plan of loose checkboxes without `Task N` headings is as far as its boxes. Only headings
    such as "Chunk 1", "Phase 2" or "Part: …" are groups of `Task N` items.
- **GSD phases.** A folder is a phase when it starts with a number (`3`, `02.1`, `12A`),
  which may have the project's code in capitals before it: `CK-03-post-feed`. The same
  code may stand before the names of its files. The number finds the phase's title in
  `ROADMAP.md` and the current phase in `STATE.md`. Where one of these names a phase
  with its milestone (`2-01`), it is not taken for phase 2. With the code and two numbers
  (`GSD-03-04-zeta`) the first is a milestone: the plan has the folder's name, is never
  matched with either file, and a plan's id is all the numbers its file starts with. The
  letter of a phase may be in either case, there too (`GSD-03-04a-zeta`). Any
  other folder there that holds a `*PLAN.md` file is a `file-unreadable` gap; one without
  is passed over. One that cannot be looked at, or not to its end, leaves the gap that says
  so. `depends_on` may have the plan's name after the id.
- **A GSD phase is verified by its own report only.** The `*-VERIFICATION.md` file must have
  exactly the numbers of the phase, with or without the project's code: in `GSD-03-04-zeta`
  that is `03-04-VERIFICATION.md`, in `01-base` it is `01-VERIFICATION.md`. A nought in front
  and the case of a letter make no difference. The report of one plan
  (`03-04-01-VERIFICATION.md`) or of another phase stays a document and says nothing about
  this one. Without its own report `verification` is `none`. Where the name of a folder goes
  on with a number (`CK-03-24-hour-clock`), a plan `03-01` in it tells that the phase is 03.
- **A GSD summary finishes one plan.** It is the plan's with the same name, or the only one
  whose name begins with it, or else the only one with its id. When several plans share that
  id, which of them it is about is not known, and each is `unknown`. This also holds when one
  of them is past the 60 plan files that are read.
- **A superseded GSD plan** (`status: superseded` at its start) is in neither count of its
  phase, as in GSD itself. It stays a document, and a plan that depends on it has it as
  `unresolved`. Past the 60 plan files that are read, plans are counted by name only, so a
  superseded one there still counts.
- **Deepwork (OmO-Slim).** `progress.md` is prose without a template that the agent writes over at its
  own times, not after every lane. The plan reply has `pass: {name, goal, next}` for it, each at most 1,024
  characters in the file's own words, or null. Every other plan has `pass: null`, and a reply without the
  field, as an older service sends it, is read the same way; no health flag announces it.
  - **Fields** are lines `Label: value`, or a heading or label with its value on the next line: status, current
    pass, pass goal, goal, next step, lanes. A dash may stand for the colon, and a heading, or a line that is bold as
    a whole, needs neither. The first value counts; of next steps in a list, the first that is not ticked. The
    current pass is the one the file states, else the one its status names, else the only one there is. With several
    and no such statement `name` is null, as it is when the status names two, or only one of several that it says is
    over. The value of the current pass is never one of the passes itself. A number beside the label, as in `Current pass
    (2 of 3): Structure`, counts unless the value names another pass.
  - **What stands below belongs to what is above it.** That is a deeper line or point, and all lines up to the next
    heading of the same level. A blank line, a bold mark, a tab or another line ending changes nothing in it.
    Below a lane, a point that is not understood, or notes, nothing is said of the plan. Notes are constraints,
    decisions, references, known issues and blockers, alone or together, and labels such as risks, open questions, notes,
    history or the next pass. The points below a next step name no lane or pass. What stands below a pass, or below the
    label of the current one, is said of that pass. A list right below a line that names a pass or a lane is its own too.
  - **A line that is broken.** A next step, goal or pass goes on in a line that is not deeper only when nothing else is
    likely: no blank line stands between them, the first ends no sentence, and the second begins with a small letter or a
    bracket and is no heading, point, table, label, lane or pass. There must be a sign of the break too: a word such as
    "and" or "the", a comma or an open bracket where it is, or a first line of 50 characters or more. Otherwise each
    line is a statement of its own.
  - **A field that is repeated** after several passes, lanes or headings, without standing below them, is their
    own. One that stands there once is the plan's.
  - **Lanes** are read in the first form the file has, or, where the current pass is not known and all of them stand
    below passes, in the first form each pass has: a list or lines directly below a label such as `Running
    lanes`, lines or headings `Lane A: …`, or one line `Lanes: a; b`. Tables and commas are not taken apart. A list
    whose items have blank lines between them is one list. A sentence that leads to the list, a count (`3 of 5 done`) or
    a word about the state names no lane. Words about the state alone, such as `Running` and `Done`, may divide the lanes from
    the start. A line of text names a lane by a letter, by a name in bold or by its agent (`Import (@fixer)`); other text beside
    such lines is none. One line that names several lanes goes before lines `Lane A: …` elsewhere, unless those name more. A
    semicolon in brackets separates nothing. A lane with a letter or number that is told of again is not another one. A lane
    below a pass that is not the current one, or below a label such as `Pass 1 lanes`, is left out. That there are none is said
    of the pass it stands below, or of the plan. A second list
    after a paragraph or another label below the heading of the lanes, and what stands below a subheading that is not
    understood, may be something else: it is not read, and the reading is not complete.
  - **Limits.** Of one file at most 4,000 lanes are kept, those of every pass together, and at most 4,000 fields, the
    first of each kind and place; past that the reading is not complete. A pass has a number below 1,000.
  - **A lane or a pass has no state.** It is always `unknown` with the evidence `none`, whatever box or word
    stands beside it, and has no prerequisites. No progress is made from lanes. Its title is only its name, so that
    its key stays when the words about its state change (`done and accepted`); the whole line is a detail.
  - **Readings are never kept or compared.** A lane that is no longer in the file is not taken for done.
  - `work` comes from the head file. Only when no head names the folder does a `progress.md` that begins with
    `status: completed` make it `completed`; an open status says nothing then, because it may be old. Neither does a
    line that goes on with more than a date or that all was accepted, such as `completed 3 of 5 lanes`, and a head
    file with such a line is not finished either. A head file that
    could not be read may name the folder, so then `work` stays null.
- `work` and `sessions` are the tool's own record and never claim that a session
  runs. A work that belongs to another worktree is left out.
- **Only a text.** `note: true` on a plan, in the list and in its reply, says that it is one file in which no task was
  found, and nothing else that would make it more:
  - it was read to its end, and has no checkbox in any list and no two headings of stages or
    tasks (`Phase 1`, `Milestone B`, `Task 2`);
  - it states no status, in English, Russian or Chinese: no section of that name, no line `Status: …` (below the first
    section only one whose value begins with a letter, marks and signs before it aside, or a table row of two cells whose second is a state, such as
    `| Status | Draft |`), and no table of components, units, tasks, stages or ids with a status;
  - its tool has no record of work on it (a boulder work, a Superpowers record, a Deepwork run of that name). When such
    a record could not be read, or is a `boulder.json` that is not a JSON object, `note` is false.

  The rule is the same for Superpowers, Oh My OpenAgent and OmO-Slim. Plans that are folders never have it. A reply
  without the field, as an older service sends it, is read as false; no health flag announces it.
- **Stray bytes.** A plan file is text when it has no NUL and is UTF-8 but for a few bytes. Each of those is read as the
  character it is in Windows-1252, so one dash or quote of an older editor does not refuse a whole plan. A file where
  more than one byte in eight is stray or a control character is `file-not-text`; a single stray byte is read
  unless it stands among control characters. Sizes
  are those of the file; the mark in a `cursor` is of the text as shown. OpenSpec and Beads files stay strict.
- **What a read does.** It opens regular text files of at most 256 KiB through the
  same confined reader as OpenSpec changes: no link or hard link is followed, no
  process is started, nothing is written or kept, and no absolute path is in a
  reply. A path a tool wrote down counts only when it lies in this folder.
- **Limits.** 40 plans of a tool, the last changed first, by a plan's files. `hidden` counts
  the rest; entries not known to be plans, as in `docs/plans`, make a gap instead,
  and so does a file there that cannot be read;
  1,000 items of a plan and 60 plan files of a GSD phase, whose counts still include the rest; 1,500 files and 48 MiB for one
  request; four requests at once; 512 KiB for a reply, which loses details first,
  then steps, then items. Whatever was left out makes `complete` false or stands in
  `gaps`.
- **Hostile text.** The files are parsed on the service's own thread, which no
  deadline can interrupt. The work on a file therefore grows with its length alone,
  whatever it holds, here and in the OpenSpec and Beads readers. A path a tool wrote
  down that is longer than 4,096 characters names nothing and is not resolved, and in
  an OmO-Slim table a first cell of more than 256 is no id that another row can name.
- **One plan never takes another with it.** A plan that cannot be made out, for
  whatever reason, is a `file-unreadable` gap; the list still has all the others.
- Refusals: `400 invalid`, `404 not-found` for a folder that is not there,
  `405 wrong-method`, `503 busy`, and `503 unavailable` after 10 seconds.

### Superpowers plans in other places

Its users may name a folder of their own. The service looks in a fixed list,
`SUPERPOWERS_ELSEWHERE`: the Markdown files directly in `plans`, `.agents/plans` and
`specs/plans`, and those with "plan" in their name directly in `docs` and in the project
folder. Folders in them and dotfiles are left out. The tool's own `plan-path` pointer is
not followed, because it can name any file.

- **The header.** Every Superpowers plan must begin with a line that names the skill to
  carry it out. A file in these places is a plan only when its first 4,096 bytes
  contain `superpowers:executing-plans` or `superpowers:subagent-driven-development`. For
  any other file all three routes answer as if it were not there.
- **The key and the flag.** A list has these plans only for a request with
  `elsewhere: true`, because an older interface refuses a whole reply with an id it does
  not know. Ready `/health` advertises `superpowersElsewhere:1`, and an interface sends
  the key only then, because an older service refuses it. An `id` needs no key.
- **Limits.** At most 200 beginnings are read for one list, in each folder the last names
  first, and for at most a quarter of its time, also when a file does not open. The list
  then has what was found before, and the project is not searched again until that file has
  opened; with three such projects waiting none is. A folder that was not looked through to
  its end is a `bound-reached` gap, without a name when it is the project folder. A folder
  that is missing, linked or cannot be read, a link, and a file whose beginning cannot be
  read are passed over: they may be anyone's.

## Beads issue reading (additive v2 read, revision 1)

Ready `/health` advertises `beadsIssues:1` only when the service has both Beads
routes; protocol and schema stay 2. A missing flag, as in every release before
1.14, says nothing about the project: without it there are no routes and no
request.

The service reads the issues of the Beads store that belongs to one directory.
It reads only: it never claims, closes, edits, migrates, repairs, syncs or
installs anything, and it never runs `bd` on the store itself. **Beads states
are Beads' own.** They are not task status, never count as plan progress, never
change or link to a plan, and are not kept in the progress store. An assignee is
a name in Beads and is never presented as an OpenChamber session. Vocabulary,
limits, parsers and the state rule are in `shared/beads.ts`.

### Beads routes and refusals

Two authenticated POST reads with strict JSON bodies; unknown keys are refused
at every level.

| Route | Body | Reply |
| --- | --- | --- |
| `/v1/beads/roots` | `directory`; optional `listed`, `closed` (boolean) | `store`, `roots[]` (issue, `descendants`, `closed`, `ready`), `loose`, `completeness` |
| `/v1/beads/graph` | `directory`, `store {token, projectId, database}`, `root` (issue id); optional `listed` | `store`, `result`, `completeness` |

`listed` holds up to 64 other folders the host lists now (project roots and
worktrees); the service cannot ask the host itself. Requests keep the
16,384-byte limit, so the interface may have to leave folders out; a store in one
of those is then outside the listed projects. A query string, a fragment or a
malformed body is `invalid`. Failures are `{error: code}` with `invalid` (400),
`unauthorized` (401), `not-found` (404, only for a request that does not come
from the loopback origin), `wrong-method` (405), `conflict` (409: the store is
not the one the request names, or it was replaced during the read), `busy` or
`unavailable` (503), as for the OpenSpec routes. `busy` is not used at present:
a request that has to wait for its turn waits within its own time.

**One request.** The store is found afresh and compared with the one the request
names, `bd` is checked, the freshness mark is taken, the reading kept for that
mark is used or a copy is made and read, and the store is found once more before
the answer. A store that turns out to be another one at any of these steps is a
`conflict`, and nothing that was read is returned. One limit of 20 seconds covers
all of it. When it passes before the version of `bd` is known, the answer is
`unavailable`; after that it is the store without a list and with
`request-timed-out`. A client that disconnects ends its request.

`store` is one of three: `ready` (identity, plain version, and whether it lies in
the project, in a linked worktree's main checkout or in another listed folder);
`none` (no `.beads` folder, a statement about the project, not a failure); or
`refused` with one store or command reason, which completeness repeats. Only
`version-not-tested` carries the version that was found.

**Roots.** A root is an issue without a listed parent that is an epic or has
children. `closed: true` lists the closed roots, otherwise the others are listed.
At most 500 are listed (`too-many-roots`). `loose` counts the issues that belong
to no root, so a store of single tasks is never shown as empty. Issues whose
parents form a circle have no root; they are reported as `parent-cycle`. The
three counts of a root cover its descendants, not the root.

**Graph.** Any issue may be opened as a root. The service selects from one read
of the whole store: the root and everything below it along `parent-child` links
(each issue once, circles included), and every listed issue outside that holds
something inside back: the target of a `blocks`, `conditional-blocks` or
`waits-for` link, and every issue a shown wait names. Those are marked
`outside`. Links are the ones that start at a shown issue; for an outside issue
only its blocking links to other shown issues. A link's `target` is `inside`,
`outside`, `not-listed` or `other-project`. An outside target of a link that does
not block is named by its id only. `result` is `read` with the graph,
`root-not-listed` (the whole list was read and does not hold the id) or
`not-read`, with the cause in completeness. `root-not-listed` never comes with a
reason that withdraws readiness (below): when any read failed, was shortened or
passed a limit, the reply is `not-read`, and the interface refuses anything else.

### Beads identity

- A store is the per-root token, the `project_id` and the database name together.
  Clones share a `project_id`, so without the token two clones would be one. The
  token is made as OpenSpec's is (opaque, keyed, one service run), over the
  requested directory and the store's `.beads` folder.
- An issue is its store and its exact id. Ids are 1 to 255 characters of any
  kind; `bd` accepts `--json`, spaces and control characters. An id is compared
  exactly, shown only as a cleaned label, and never becomes an argument, a path
  or an object key.
- `bd rename` replaces an id and leaves no trace. A rename is never followed or
  guessed: the reply is `root-not-listed`.

### Finding the store

The service finds the store itself with the confined reader's rules (bounded,
regular files with a single hard link, no link along the way) and never lets
`bd` search.

- `.beads` directly inside the directory. For a linked worktree, its own `.beads`
  counts first when it holds a redirect file or data; otherwise the `.beads` of its
  main checkout, which is always allowed. A folder is the main checkout only when
  Git's record of the worktree there names the worktree back.
- `.beads/redirect` (at most 4,096 bytes) is followed once. A store outside both
  the directory and its main checkout is read only when it lies directly in a
  folder of `listed`; otherwise it is `store-outside-projects` and nothing in it
  is opened. A redirect with only comments or blank lines is no redirect. One
  whose own metadata names another database than the store it leads to is
  `redirect-unusable`.
- `.beads/metadata.json` (at most 64 KiB) must say `backend: "dolt"` and
  `dolt_mode: "embedded"` exactly (`store-not-embedded`), a usable `project_id`,
  and a database name of letters, digits, `_` and `-` (`database-name-refused`).
  A server mode is never contacted, whatever address the file names.
- The data is `.beads/embeddeddolt/<database>/.dolt/noms`. A checkout that has the
  tracked files but no data is `store-not-created`, and tables without a manifest
  are `store-layout-unknown`. A link anywhere on the way is `store-linked`, and so
  is a data file with a second hard link. Hard-linked metadata is
  `metadata-unusable`.
- The JSONL export is not read, not even when nothing else works: it can be old
  and holds no answer about readiness.

### The private copy

Even with `--readonly`, `bd` takes an exclusive lock, rewrites files of the store
and writes through a link planted in it. So the store is copied and `bd` runs on
the copy only. These rules are for Beads alone. The rules for OpenSpec run
folders are separate and unchanged: those hold only a link and no copied data.

- **Source.** Opened for reading only, never locked, never followed through a
  link. Each file is opened without following links and must be a regular file.
- **A `bd` that writes meanwhile.** On Linux and macOS an open file never stops
  it. On Windows `bd` cannot replace a manifest while anyone has it open: it tries
  again for about ten seconds and then its command fails. So a manifest is read
  whole and closed at once, before any other look at the store, once for each time
  the store is copied. That normally takes under a millisecond, but it is not
  nothing: a collision stays possible on Windows, though none was seen in 600
  writes during constant copying. The other files may stay open while they are
  copied; `bd` writes and collects past them.
- **What is copied.** From `noms` and `noms/oldgen` only: `manifest`, table files
  and the journal (32 characters of `0-9a-v`) and archives (the same with
  `.darc`). `LOCK`, `journal.idx` and the `nbs_*` leftovers of a killed `bd` are
  known and skipped. So are the files `.DS_Store` and `._*` (at most 255
  characters) that macOS adds: they are not part of the mark but count as entries,
  and a link of such a name is `store-linked`, a folder `store-layout-unknown`.
  Any other name is `store-layout-unknown`.
- **What is written instead.** A `metadata.json` rebuilt from the checked values,
  an empty `config.yaml` and a neutral `repo_state.json`. The project's `.env`,
  `config.yaml`, hooks, formulas, redirect and remotes are never copied, because
  they can change the answer, name another store or hold tokens.
- **Bounds.** 256 MiB (`store-too-large`) and 4,096 files
  (`store-too-many-files`), checked before copying and again while copying.
- **One moment.** Names, sizes, file ids and change times are compared before and
  after. A store that changed is copied again, five times at most, then it is
  `store-changing`. All reads of a request use one copy.
- **How many.** At most two copies exist at once over all requests; the next one
  waits. A place is free again when the copy was removed (or its removal failed and
  is left for a later attempt), so a command that cannot be ended keeps its place
  too. Requests that see the same store, program
  and freshness mark share one copy and its reads. These go on while any of them
  waits, for 20 seconds at most.
- **Place and permissions.** A folder of its own with a random name (16 bytes,
  hexadecimal) under `beads-runs` in the service runtime folder, whose placement
  checks are the ones of the OpenSpec section. Every folder is 0700 and every
  file 0600. It holds `store`, `home`, `work` and `tmp`. The copy is private data
  of the project: it is never served, logged or kept.
- **Removal.** As soon as the last command has exited, whether the read succeeded
  or not. Only the fixed folders of the layout (with the `.dolt` and `temptf`
  folders `bd` adds) are entered, each checked to be a real directory and never a
  link. Every entry in them that is not a directory is unlinked, whatever its
  name, and the empty folders are removed. Nothing is removed recursively and no
  link is followed. An unexpected directory is left and reported by a fixed code.
- **After a crash.** Before the first copy of a service run, folders in
  `beads-runs` with a name of that form and older than 80 seconds (the request
  limit plus 60 seconds) are removed by the same rules; a newer one may belong to
  another running service. A command that cannot be ended keeps its folder until
  such a pass.
- **Freshness.** The mark is the names, sizes, file ids and change times of the
  files that would be copied and of the metadata and redirect files. While it is
  unchanged, the last parsed reads are served from memory without a copy or a
  command; states that depend on a date are worked out again. Only reads without
  any reason in completeness are kept, per program file and for the four stores
  looked at last. `bd`'s commit id is no mark, since a write can leave it
  unchanged. Nothing polls or watches.

The copy keeps the project's store safe from `bd` and from planted links. It is
not a sandbox: `bd` still parses the store's content with the user's rights.

### Commands and versions

Exactly the releases 1.4.0, 1.4.1 and 1.4.2 are used, with store schema 74.
1.4.1 and 1.4.2 must name that schema in their version reply; 1.4.0 does not
report one.
Another release is `version-not-tested`, and nothing is copied for it. A store
that `bd` would first have to migrate is `store-schema-mismatch`; it is never
migrated. `bd` is resolved, started, limited and stopped by the rules of the
command route above, as a native program only. The five fixed commands are in
`BEADS_COMMANDS`; nothing from the project or the request is ever added to them:

```text
bd version --json
bd --readonly list --all --limit 0 --include-gates --brief --json
bd --readonly ready --limit 0 --brief --json
bd --readonly blocked --json
bd --readonly statuses --json
```

The reads of one copy run one after another on every system, also when several
requests share it. Each `bd` takes an exclusive lock on the copy, so a second one
gains nothing, and on Windows it can fail: while one `bd` makes its settings file in
the copy's home, another cannot open that file and then reports that there is no
database.

The environment is built from nothing: `BEADS_DIR` is the copy, the home, working
and temporary folders are the run folder's, and `BEADS_ENVIRONMENT` turns metrics
off, asks for the enveloped reply and lifts `bd`'s own row limit. Error output is
never returned or logged.

A reply must be `{schema_version: 1, data}`. Bad JSON, a wrong shape, a repeated
id or a single unusable row makes the whole reply `reply-unusable`, because a
list that silently lacks an issue would turn a blocker into nothing. A reply
marked as shortened is `reply-shortened`.

### Issue states

`bd`'s own answer decides. The service never works out readiness: `ready` appears
only on an issue in `bd ready`, and the links are used only to doubt that answer
or to explain a wait. The rule is `classifyBeads`, pure and shared.

| Case | State |
| --- | --- |
| `bd` lists it as ready and nothing below applies | `ready` |
| `blocks`, open target, also outside the root; a reopened blocker | `waiting`: `blocker` |
| Inherited from a blocked ancestor | `waiting`, with the ancestor's cause and `through` naming the ancestor that carries it; `parent` when the list does not show the cause |
| `waits-for`, awaited children still open, whatever became of the spawner | `waiting`: `children`, `all` or `any` |
| `waits-for` that also blocks on its spawner, spawner open | `waiting`: `blocker` naming the spawner, and `children` too while they hold it |
| Gate | `waiting`: `gate` with its kind; `expired` when a timer ran out, which blocks until `bd`'s own gate check |
| Status `deferred`, own date ahead, or a direct parent's date ahead | `waiting`: `deferred`, with the date when there is one |
| `in_progress`, `closed` | `in-progress`, `closed` |
| Status `blocked`, `hooked`, `pinned` or a custom one outside the active category | `held`, with the category; the status name is shown |
| Custom status in the active category | As `open`, with its name |
| A gate, molecule or another type `bd` never offers; an issue pinned as context | `not-offered` |
| `related`, `relates-to`, `discovered-from`, `tracks`, other types; `parent-child` | No effect on the issue's own state |
| A blocker that is closed, pinned or deleted | No effect |

A state is `unknown`, with its reason, whenever the reads cannot prove `bd`'s
answer:

| Reason | When |
| --- | --- |
| `not-read` | A read failed, was shortened, timed out or passed a limit. It applies to every issue |
| `conditional-link` | A `conditional-blocks` link: `bd` documents "only if it fails" but treats success the same |
| `wake-date-passed` | Deferred until a date that has passed; `bd` wakes it at its next normal command |
| `blocker-in-other-project` | Only a blocker in another project is left, or `bd` calls it ready beside one |
| `blocker-not-listed` | `bd` calls it ready although it names a blocker the list does not hold: missing, or one `bd` hides |
| `ready-contradicted` | `bd` calls it ready beside an open blocker, open awaited children, a date ahead or a blocked ancestor |
| `blocked-contradicted` | `bd` calls it blocked by something its links do not show, or by a listed parent that nothing holds back |
| `status-unknown` | A status name without a known category |
| `unexplained` | Open, in neither list, and nothing explains it |

`bd blocked` does not always name the cause of a `waits-for` block. It never
names a closed or pinned spawner whose children are still open: the issue is then
in neither list, or its parent is named, even one that is ready. It names an open
spawner without open children although an ancestor is what blocks. For an issue
`bd` does not call ready, the links therefore complete the explanation. A spawner
`bd` names although no open child is listed is repeated as `children` only when
nothing else explains the block, since `bd` hides some children. An issue's own
causes are shown before inherited ones, as `bd` does.

A doubt about an ancestor holds for every open issue below it and names that
ancestor: `bd` reports a child of an issue that waits on another project as
ready. A closed or pinned issue in between ends it. When `bd` wrongly calls an
issue blocked and its links agree, that is repeated as `bd` reports it.

### Beads bounds and completeness

| Bound | Value | Reason |
| --- | --- | --- |
| Copy | 256 MiB, 4,096 files, 5 attempts | `store-too-large`, `store-too-many-files`, `store-changing` |
| Issues in a store | 10,000 | `too-many-issues` |
| Issues of one graph, outside ones included | 500 | `root-too-large` |
| Roots in a reply | 500 | `too-many-roots` |
| One command | 10 s, 16 MiB of output | `command-timed-out`, `output-too-large` |
| One request | 20 s | `request-timed-out` |
| One reply | 512 KiB | `reply-too-large` |
| Text (UTF-16 units) | title 256, assignee 128, others 64; 20 labels and 50 waits per issue | Marked shortened, or counted as omitted |

Above a limit the reply names it and shows no readiness. A graph is never cut,
because missing issues would draw wrong arrows: it is withheld with `not-read`.
Completeness is `{complete, reasons[]}` and is complete exactly when no reason is
given. Only `too-many-roots`, `parent-cycle` and `statuses-unread` leave the
shown states standing; with any other reason every state is `unknown`.

The reason codes are fixed and complete. **Store:** `beads-folder-unusable`,
`metadata-unusable`, `store-not-embedded`, `database-name-refused`,
`store-not-created`, `redirect-unusable`, `store-outside-projects`,
`store-linked`, `store-layout-unknown`, `store-unreadable`, `store-too-large`,
`store-too-many-files`, `store-changing`, `runtime-folder-unusable`,
`runtime-folder-in-root`, `copy-failed`. **Command:** `command-not-found`,
`form-not-supported`, `version-not-tested`, `version-not-plain`,
`version-check-failed`, `schema-not-tested`. **Read:** `command-failed`,
`command-timed-out`, `output-too-large`, `reply-unusable`, `reply-shortened`,
`request-timed-out`, `too-many-issues`, `store-schema-mismatch`. **Reply:**
`root-too-large`, `reply-too-large`. **Coverage:** `too-many-roots`,
`parent-cycle`, `statuses-unread`.

All text from `bd` is untrusted. It is cleaned and capped as OpenSpec text is and
marked `shortened` or `altered`; ids stay exact. Descriptions, notes, comments,
close reasons, owners and link metadata are never returned. A reply never carries
a folder, a store path or `bd`'s messages. The interface parses each reply field
by field, checks it against its request and refuses a malformed or contradictory
one whole.

## Turn observation (additive v2 read)

The approved OpenChamber service subscription delivers metadata-only
`turn-finished`, `turn-failed` and `turn-started` events to bearer-authenticated
`POST /session-events`, with no guest window required. The route accepts only
wire version 1 and at most `LIMITS.requestBytes` (16 KiB). It acknowledges valid
deliveries, including irrelevant ones, with `200 {"ok":true}`. Wrong bearer is
401, an oversized body is 413, malformed or unknown-version input is 400, and
a handling failure is 503 with a fixed error. Delivery IDs, content and linked
resources are not passed to the observation consumer.

No request flag, capability negotiation or extra poll is needed. The service
may include one `turnObservation` in each returned `/v1/plans` row, in `plan`
on the first `/v1/plan` page (cursor omitted or zero), and in each returned
`/v1/search-state` row. The corresponding shared types are `PlanSummaryRead`
and `SearchStateRow`. Detail continuations and `/v1/search` hits do not carry
this field. It is not part of stored plans, reports, receipts, history or exports.
Protocol and schema remain **2**. See `tests/fixtures/turn-observation.ts` for
shown, cleared and absent reads at the same revision.

`turnObservation` is a response-only object:

| Field | Meaning |
| --- | --- |
| `storeId`, `source`, `plan` | v2 identifiers; match the response store and the enclosing row's source and plan (`sourceId`/`id` on list and detail, `source`/`plan` on search-state). The response binding must be verified and bound to `source`. |
| `revision`, `cleanupRev` | Safe integers: progress revision ≥ 1 and cleanup generation ≥ 0. Match the enclosing row's `revision` and `cleanup.revision`. Legacy list/detail rows without `cleanup` are visible at generation 0. |
| `kind` | `turn-finished` or `turn-failed`; an observed host event, not a task or plan outcome. |
| `role` | `main` (the plan's recorded coordinator) or `subagent` (a verified, currently linked child). |
| `workingTaskCount` | Positive safe integer, at most `LIMITS.planItems` (1,000). Count distinct qualifying tasks across the complete plan at the pin, not groups, siblings' work, filtered rows or a detail page. |

The service projects only for a visible active plan with recording enabled and
current, verified reading authority. In search-state the row must exist and be
visible, and the reader joins it only to a current active selection at the same
pin. In addition to the wire pins, admission and reuse of an observation depend
on the current recording generation and verified observed session. Event time,
session and event IDs, and the recording-generation proof stay service-side.
The observation is not proof that the session is now idle or that a task failed.

A later qualifying end replaces the observation; a later observed start of
the same session clears it, and a start in another session alone does not.
A newer committed revision (even the same reported status), changed assignment
or task status, closure, archive/delete/restore generation change, or loss of
recording or verified reading authority retires it. Re-enabling recording does
not bring back old evidence. Reading, staging and replaying an identical report
receipt do not themselves retire it. Missing, stale or unprovable evidence is
omitted, not `null`, a zero count or a reason to fail otherwise valid plan data.
If the annotation would exceed the existing reply limit, omit it.

The first detail page can seed the selected-plan note. On ordinary refresh,
use the current matching `/v1/plans` row; for a selection opened from search,
use its current matching `/v1/search-state` row. Compare the validated
annotation (including absence) independently of progress revision. Newly
present evidence can show the note at the same revision; omission on a
successful matching freshness read replaces a held annotation and clears the
note at that same revision. Later detail pages, cached search hits and earlier
or retired replies cannot supply or revive it. An unreadable or mismatched
annotation is treated as absent without failing its otherwise valid read. On
selection/identity change or a failed refresh, do not present a held note as
current; retain existing stale/Retry behavior. Annotation-only changes do not
invalidate search results or change report age, timing, counts or quiet filtering.
Older services omit the field; older guests ignore it.

## Reported durations revision 1 (additive v2 detail read)

Ready `/health` advertises `reportedDurations:1`. Only a ready reply with that
exact numeric capability enables the selected-plan reader to request
`reportedDurations=1` on the first authenticated `GET /v1/plan` page (cursor
omitted or zero). Other values or use on a continuation are invalid. Ordinary
detail requests and replies remain valid without this option. No duration
projection is added to other routes or agent tool reads. Protocol and schema
remain **2**; there are no persisted fields, migrations or report input changes.

The first-page reply may include `reportedDurations: { planMs: number | null,
doneMs: Record<string, number> }` in `PlanRead`. The projection covers the whole
plan at the enclosing detail's store, source binding, source, plan, revision
and cleanup generation, not only the items on page zero. Join it only to
complete detail at that identity; discard it on restart or retirement. All
numbers are positive safe integers in milliseconds. `planMs` measures the
first-to-latest accepted plan report at that revision; it is not a sum of
tasks or time since publication. `doneMs` has own entries only for current done
tasks with proved spans, from first working in the completed attempt to entry
into done, including time spent waiting in that attempt. These are fixed
reported wall times, not active work, viewer clock measurements, or estimates.

`null` for `planMs`, an absent task key, or an omitted projection means the
affected span is unknown, not zero. Unproved evidence does not erase
independently known figures or permit a lower bound. The completion proof
shares the blocked timing walk's per-read caps of 128 revision visits and 8 MiB
of snapshot text admitted before materialization, with at most 1,000 items per
snapshot. No per-task or continuation scan is added. If the projection would
overflow the existing detail reply limit, omit it rather than failing an
otherwise valid reply. Existing `timing` and `blockedTiming` retain their
anchors, lower bounds and ticking behavior.

## Needs you inbox revision 1 (additive v2 read)

Ready `/health` advertises `needsYouInbox:1`. Only that exact capability enables
inbox reads; absent, malformed or unknown revisions mean unavailable, not empty.
Protocol and schema remain 2. No inbox storage, report authority or migration is added.

Authenticated body-free **GET `/v1/needs-you`** accepts only `storeId`, `binding`
(JSON `{sourceId,verified:true}`), `source`, optional opaque `cursor`, `limit`
(1–50, default 50), and `timing` (`0|1`, default off). Required identity pins must
match the current verified read binding; wrong store/source/binding returns 409.
Unknown or duplicate query fields return 404; malformed parameters or bodies return
400, wrong method 405, unauthorized 401. Query size is at most 16 KiB, cursor 4 KiB.
All replies use the existing no-store and fixed-error discipline.

The first window can ride on opted-in **first-page** `/v1/plans?needsYou=1`
(including explicit `cursor=0`) or `/v1/search-state?...&needsYou=1` as `needsYou`.
Displayed rows add `needsYouTiming=1`; it requires `needsYou=1`, and no other value
is accepted. Compact counts omit timing. Normal list/freshness scope and fields
are unchanged; the inbox is source-wide, independent of session, directory,
archive-list or search filters. List continuation cannot request the extension.
An unverified or absent source binding omits this optional window without failing
the ordinary list/freshness response; consumers report the inbox unavailable.
The directly pinned `/v1/needs-you` route still refuses an unverified binding.

`NeedsYouWindow` in `shared/needs-you.ts` contains the version/capability, observed
store and verified binding, `readAt`, `captureEnabled`, `rows`, cumulative
`counts:{needsYou,alsoBlocked}`, opaque `nextCursor`, `coverage`, and per-window
`work:{planSlots,inspectedItems,inputBytes,outputBytes}`. Visible active plans only;
one row per explicitly blocked task in plan-ID keyset then stored task order.
Rows carry source/plan/revision/structural revision/cleanup generation, plan title,
coordinator, task identity/title, up to eight ancestors and `omittedAncestors`.
Wire groups and their cumulative counts retain revision-1 category-only meaning:
validated current categories `decision` or `review` enter `needs-you`; everything
else enters `also-blocked`. They are not the person-facing Needs you counts.
Each row and list/detail plan summary additionally carries response-only
`mainSessionKind: 'top-level' | 'subagent' | 'unknown'`, read from one bounded,
source/session-keyed recorded identity lookup per plan. Missing, malformed or
unreadable parent identity is `unknown`, not top-level. Snapshots and stored
reports are never rewritten, migrated or deleted for this rule.

Person-facing membership of reported tasks uses the shared `isNeedsYou`
predicate: valid current decision/review details, reported by the plan's main session, whose recorded
identity positively establishes no parent. A top-level main-session relay counts;
a sub-agent's direct or handoff report does not, even for its own plan. Unknown
parent status does not count. Excluded tasks remain blocked with their literal
details, waiting time and other-blocked count. New guests count from held rows,
retaining the details' reporter and reported revision, not the category-only wire
counts. Missing row facts from older services make Needs you unavailable with
update-together guidance, never a guessed empty. Older guests ignore this
additive fact and retain their earlier behavior; capability revision stays 1.

Guests also list and count sub-agents and workflow runs that OpenChamber shows
waiting for the person, from the host reads they already hold for the session on
screen. These are observations, not reports: they are labelled apart, never
enter this window, `isNeedsYou`, a plan's state, counts or badges, session marks,
handoffs or storage, and cannot be hidden. One wait is counted once, joined only
by exact session ID. See [waits OpenChamber shows](ui/needs-you.md#waits-openchamber-shows).

Absent/invalid annotations contain no text;
future categories preserve only validated prose/provenance with `unclassified`.
Optional timing is reported blocked time, exact or lower-bound, never activity;
missing timing is unknown/unavailable, not zero. Annotation text remains bounded
to 512 code units per field and is never interpreted as markup.

Each read transaction admits at most 256 open-plan slot attempts (including an
exhaustion lookup), 1,000 items per plan, 8 MiB snapshot input, 50 rows and 256 KiB
encoded output. Closed plans (finished, cancelled, failed, archived or deleted) are
passed over by the check the [resume lookup](#adopted-bounds--compatibility--progress-resume)
uses. They take no slot, appear in no `work` counter, are not validated and are no gap,
because nothing in them can wait for anyone. One window passes over at most 4,096 of
them and 256 MiB of their stored text, then continues from its cursor. These limits are
counts, not time, so two reads of the same data end at the same cursor. Timing for displayed rows shares one budget of 128 snapshot
visits and 8 MiB history input across the entire window, not per task or plan.
No timing scan is performed for a count-only window. The service has no full-table
count, background job, cache or automatic continuation.

Counts are cumulative through the cursor, not page deltas. Coverage is
`{kind:'observed-current',complete,exhausted,gapped,skippedRecords,reasons}`;
skipped count/reasons accumulate (`invalid-snapshot`, `oversized-snapshot`). Exact
coverage requires exhaustion, no cursor and no gaps; otherwise counts are known
minima, including gapped exhaustion. Continuation pins identity, limit, timing mode
and any mid-plan revision/cleanup generation; changed or missing pinned records
return 409 and require restarting, never splicing windows. Earlier completed plans
are not pinned forever: multiple windows are observations, not an atomic source
census. Reads never update task status, cleanup, history, assignments or acceptance.

Guests partition the same held rows into the current session's plans (including
helped plans), the board's selected plan, or explicitly chosen All plans. They
never widen an empty scope automatically. Visible guests admit at most one
continuation request per existing successful refresh, with eight automatic
windows per traversal including the first; beyond that, Load more admits one
window per activation. No timer or per-task read is added. A completed unchanged
traversal retains exactness during its bounded recheck; differing, failed or
retired observations withdraw exactness. Session counts additionally require a
complete session plan list.

Hide is a device preference, not an acknowledgement or progress write. Its key
is store/source/plan/task/current-details-reported-revision; unrelated plan
reports do not unhide an item, replacement details do. All device counts exclude
hidden items. Device storage is used only after explicit host support, with no
instance/server/browser fallback. The versioned view record holds at most 200
hidden keys (oldest evicted, stale keys pruned after complete traversal), one
expanded value per rail/board and one incomplete-indicator dismissal identity
per rail/board. Failed/malformed reads are not repaired; failed writes are never
confirmed. Other frames converge through existing refreshes. Shared browser
profiles/installations share preferences, not isolated authenticated-user state.
An answer typed in an item goes, only on the person's press, into the message
box of the session that asked, as an unsent draft with a localized first line
that names task and plan. It is added once, only after the host names that
session as the visible one and this frame lists it. Where that box cannot be filled safely (another
folder, a sub-agent session, a tied rail, a session that is not listed) the text
is copied for the person instead. Nothing is sent, no task changes, no item is
removed, and the text is never stored or passed to the service. An empty answer
only opens a session that the verified source and the host list.

## Plan graph revision 1 (additive v2 read)

Ready `/health` advertises `planGraph:1`; absent, malformed or unsupported capability means graph data unavailable, not an empty plan. Authenticated body-free GET `/v1/plan-graph` requires exactly these query fields. Protocol/schema remain 2; existing report/list/detail routes and cursors are unchanged.

| Field | Validation / meaning |
| --- | --- |
| `storeId`, `source`, `plan` | Existing ASCII identifier rule, 1–80 characters |
| `binding` | JSON `{sourceId:string|null,verified:boolean}`, exactly two fields, at most 256 UTF-8 bytes; expected service binding, not a restriction to reading that source |
| `revision` | Expected current progress revision, positive safe integer, including above nine digits |
| `cleanupRev` | Expected cleanup generation, nonnegative safe integer |

The encoded query including `?` is at most 16,384 bytes. There is no cursor, historical revision selector, continuation or caller-selected item limit.

Canonical exports in `shared/progress.ts`:

```ts
interface PlanGraphItem {
  id: string;
  kind: 'task' | 'group';
  status: Status;
  parentId: string | null;
  dependencies: string[];
}
interface PlanGraphRead {
  protocolVersion: 2;
  schemaVersion: 2;
  planGraph: 1;
  storeId: string;
  sourceBinding: { sourceId: string | null; verified: boolean };
  source: string;
  plan: string;
  revision: number;
  structuralRevision: number;
  cleanup: { state: 'visible' | 'archived'; revision: number };
  complete: true;
  itemCount: number;
  items: PlanGraphItem[];
}
```

One read transaction returns every current task and group at the requested progress revision and cleanup generation, in stored order (at most 1,000). Parent absence is null and omitted dependencies are an empty array; repeated recorded dependencies are preserved. `complete:true` and `itemCount === items.length` describe coverage, not completion of work. The reply is not a legacy Envelope/PlanRead: no title, document, path, source root, contribution, assignment link, provenance, blocker, working-ID array, summary count or timing data is returned. Missing recorded prerequisites do not prove real-world independence. Item identity and structural revision retain the rules in “Item identity and structural revisions”; structuralRevision is not a topology fingerprint or item-instance identifier.

The complete graph is validated: unique bounded identifiers, known kinds/statuses, at most 16 dependency entries per item, group parents, task dependency targets, no self edges, hierarchy/dependency cycles or task parents. Structural writes, history snapshots and graph reads validate the hierarchy and dependencies in linear work over the items and edges. Group dependencies targeting tasks remain allowed. Unknown/malformed wire fields fail; unreadable items/edges are never omitted to manufacture completeness. Unrelated snapshot annotations are not validated by this read.

Store/binding, progress revision or cleanup conflicts return 409/conflict; missing/deleted plans return 404/not-found. Archived plans remain readable and legacy cleanup metadata is visible generation 0. Capture disabled does not prevent reading recorded facts. Input admission is one current snapshot of at most 8 MiB, checked before driver materialization/JavaScript parsing; an invalid or oversized stored snapshot fails with 503/corrupt. Complete encoded replies remain within 1,048,576 bytes; overflow returns 413/response-too-large, never a truncated success. Unknown/duplicate query fields return 404, malformed/missing values or oversized queries 400, request bodies 400, wrong methods 405 and unauthorized requests 401. Other store failures retain their fixed codes. Responses use JSON content type, no-store and nosniff. Reads create no schema objects, receipts or revisions and perform no history/contribution/timing scan, file access or model call, including on read-only legacy stores.

A reply is one observed snapshot, not a freshness promise after delivery. Consumers validate the entire identity, requested progress revision and cleanup generation, and only present a complete validated reply for their current reading identity. Capability absence, refused identity, partial/malformed replies and transport/store failures remain explicit unavailable/error states; they cannot be substituted with empty data or merged with another revision. Unsupported services receive no graph request. Refreshing metadata and issuing a new pinned request is distinct from accepting a stale reply.

The dependency map (board Map tab and rail Plan view Map) pairs this graph with complete cached detail at the identical reading identity, progress revision, structural metadata and cleanup state, also checking common item fields and coverage/order. It never uses a failed detail prefix or merges a new header with an old graph. See [Dependency map → Snapshot and geometry](ui/map.md#snapshot-and-geometry) for frame-local retirement/retry and layout ownership. This adds no wire revision or backend behavior.

## Cross-plan prerequisites (`planRelations:1`)

`relate` is a coordinator-only report in the existing verified store/source.
It changes one edge on an existing task in an active, visible plan. The
source and caller come from the reporting binding, not arguments. For example:
`{"op":"relate","plan":"delivery","oid":"wire-api","rev":4,"item":"ship","action":"set","relation":{"kind":"requires","plan":"api","item":"verify","targetRev":7}}`.
Both endpoints use exact IDs; titles, sessions and item IDs in other sources
are never substitutes. For `requires`, `set`
requires the current target plan revision when the target task exists, or
`targetRev:0` for an expressly absent task. A stale target pin conflicts;
unavailable data is not evidence of absence. `remove` names the recorded edge
without `targetRev`, even if its target no longer exists.

The expected revision and receipt are local. One transaction records the edge,
ordinary local revision and receipt; it does not advance the local structural
revision, change a task status, re-read a document, edit the target or grant
target authority. The normal operation ID and full-input/caller replay rules
apply. A replay never reattaches a removed or retired edge. A combined
dependency cycle, or inability to verify a live insertion within bounds, is
refused. The report does not affect local finish eligibility.

Ready `/health` advertises `planRelations:1`. Clients request
`planRelations=1` on the authenticated first `/v1/plan` page only. That
page (and explicit companion `read` page 0) adds the pinned `planRelations`
projection defined in `shared/plan-relations.ts`, with source, plan, progress
revision, cleanup generation, coverage, equality token and bounded
`requires`/`requiredBy` lists. Each remote reference has exact plan/item IDs
and a status observed with its current progress and cleanup revisions, or a
null observation. `requiredBy.unlocks` means this task is the only distinct
unfinished prerequisite of a current pending task in the other plan. The
enclosing envelope supplies store and source-binding identity. An unverified
read, absent negotiated value, or invalid pin is unavailable, not empty.
No remote plan contents, history, document or assignment are projected.
Unaffected clients need not request this overlay. The five-field
`planGraph:1` items and schema/protocol 2 are unchanged.

While board search is open, `GET /v1/search-state` may opt in with
`planRelations=1` on the batch whose first key is the selected plan. The
reply includes the same projection for that first key only, in the same read
transaction as its freshness row. Absent/deleted keys yield `null`. Other
keys stay metadata-only. An unchanged selection needs no relation detail
request, and a capture/revision change still uses the single detail reload.

Only a current, resolved `done` task satisfies an edge. An archived target is
unknown while unavailable; restoring it may recover continuously retained
items. Committed removal, conversion to a group, or plan deletion retires the
target even across older writes. A later task with the same ID never
reconnects the edge; a coordinator must verify it and explicitly relink.
The local task's removal retires its outgoing declarations. Uncommitted
staging, rename and moves do not break continuous identity. A remote-only
change can change the equality token at the same local revision. Incomplete
coverage or a legacy edit that invalidates the combined graph suppresses
Ready and Unlocks next guidance until current sound evidence is available.

### Child-plan display (`childPlanProgress:1`)

The parent coordinator explicitly links a visible, existing child plan to
an existing task, using the same `relate` transaction and replay contract:
`{"op":"relate","plan":"release","oid":"show-checks","rev":2,"item":"checks","action":"set","relation":{"kind":"child-plan","plan":"verification","targetRev":3}}`.
The child reference has no target task ID. The target revision must be the
current positive revision. The recorded child-plan owner must be the
coordinator or a host-verified descendant session in the same source. A
matching title or session assignment alone never establishes the plan link.
Neither side gains write authority or an assignment. A self-link, cycle,
chain in either insertion order, or second child on an occupied task is refused.
To replace a child, first `remove` the recorded reference with no `targetRev`.

The opted-in `planRelations` detail can add `children: {coverage, rows}`,
with one `{item, plan, observed}` entry per linked task. Ready `/health`
also advertises `childPlanProgress:1`. Authenticated `/v1/plans` may opt in
with `childPlanProgress=1` on each page; bound-source rows with links can
add a `childPlans: {coverage, plans}` summary. Its `{plan, observed}` entries
represent distinct targets, without changing list membership. An observation
contains current target `revision`, `cleanupRev`, `done`, `total`, and whether
any task is explicitly blocked in an active child. Counts use the normal
local counting rule (groups and skipped tasks are excluded). Missing,
archived, retired, invalid or over-budget evidence is null and coverage
is partial. Children have their own coverage; it does not affect prerequisites.
Fraction and attention are display only. A child report changes neither the
parent's own progress, report age, lifecycle, history, nor local rules for
explicit finish. No additional inbox entry is projected. Schema and protocol
remain 2.

## Plan change digests (frozen additive read contract)

See also the independent **Plan/task search revision 1** contract above. Search
does not change list/detail/document/history, reporting, or change-digest semantics.

A ready service advertises `planChangeDigests:1` on `/health`; absence means
unavailable, not an empty comparison. Protocol/schema remain 2. Authenticated,
body-free **GET** `/v1/change-digest` accepts only `storeId`, `source`, `plan`,
`to`, `cleanupRev` and optional `after`. Identity strings use the existing
identifier rule. `to` and `after` are positive safe integers (including values
above nine digits); `cleanupRev` is a nonnegative safe integer. `after > to` or
a target beyond the live revision is invalid. No cursor or viewer token exists.

```http
GET /v1/change-digest?storeId=store-fixture&source=source-fixture&plan=P-digest&after=1&to=6&cleanupRev=0
```

`ChangeDigest` is exported through `shared/progress.ts`; its definitions and pure
classification live in `shared/change-digest.ts`. The following field names are
the wire contract; `Counts`, `Status` and `Lifecycle` retain their existing meanings:

```ts
type DigestFacet = 'added' | 'removed' | 'revised' | 'completed' | 'reopened'
  | 'blocked' | 'unblocked' | 'skipped' | 'unskipped';
type DigestEvents = Record<DigestFacet, number>;
type DigestReason = 'gap' | 'missing-snapshot' | 'invalid-snapshot'
  | 'revision-bound' | 'byte-bound';
interface DigestFacts {
  title: string; status: Status; parentId: string | null; dependencies: string[];
}
interface DigestReference {
  from: number; to: number; reportedAt: string; facets: DigestFacet[];
  before: DigestFacts | null; after: DigestFacts | null;
}
interface DigestTask {
  id: string; title: string; status: Status; presentAtTarget: boolean;
  latestRevision: number; occurrences: DigestEvents;
  references: DigestReference[]; omittedReferences: number;
}
interface DigestScope {
  addedCounted: number; removedCounted: number; skipped: number; unskipped: number;
  addedDone: number; removedDone: number; completed: number; reopened: number;
}
interface ChangeDigest {
  protocolVersion: 2; schemaVersion: 2; storeId: string;
  sourceBinding: { sourceId: string | null; verified: boolean };
  source: string; plan: string;
  cleanup: { state: 'visible' | 'archived'; revision: number };
  interval: {
    after: number | null; to: number;
    targetLifecycle: Lifecycle | null; targetReportedAt: string | null;
    latestRevision: number; currentLifecycle: Lifecycle;
    coverageStart: number | null; coverageEnd: number | null;
    coverageStartReportedAt: string | null; coverageEndReportedAt: string | null;
  };
  availability: 'initial' | 'comparison' | 'baseline-unavailable' | 'target-unavailable';
  complete: boolean; reasons: DigestReason[]; validTarget: boolean;
  counts: { before: Counts | null; after: Counts | null; scope: DigestScope | null };
  summary: { unit: 'transitions'; events: DigestEvents };
  tasks: DigestTask[];
  details: { omittedTasks: boolean; omittedTaskCount: number | null; truncated: boolean };
  work: { intervalSnapshots: number; baselineLookups: number; inputBytes: number };
}
```

One transaction pins existence, cleanup, live metadata, target, baseline and event
coverage. Consumers must match **all** request identity fields and source binding,
not just a revision. `to`/`after` are never silently substituted. `latestRevision`
and `currentLifecycle` describe that read's live plan, not a promise of freshness
after delivery. Coverage endpoints describe validated snapshots; events cover
only adjacent pairs inside that range. Timestamps are recorded ISO timestamps,
not observation or completion times. With no proven pair, coverage may be `to→to`.

- No `after`: `initial`, target counts only, no invented revision-zero events.
  `complete:true` means this initial target read succeeded, not that history was scanned.
- Valid endpoints: `comparison`; `after === to` is complete and empty with equal counts.
- Missing/invalid/budget-excluded baseline: `baseline-unavailable`, never initial;
  `counts.before` and `scope` stay null. A proven recent suffix can still be shown.
- Missing/invalid/budget-excluded target: `target-unavailable`, `validTarget:false`,
  null target/coverage/counts and no events; cannot be reviewed.
- `complete:false` qualifies interval events, independently of exact endpoint counts.
  `reasons` is a deduplicated set of fixed diagnostics, not a diagnostic ordering
  contract. Never bridge missing/invalid snapshots; a baseline lookup alone cannot
  certify intermediate events. Unknown history must not be labelled zero changes.

Tasks alone count; skipped tasks are outside `total`, groups never contribute.
`counts.scope` explains endpoint deltas separately from witnessed transitions:
`totalDelta = addedCounted - removedCounted - skipped + unskipped`;
`doneDelta = addedDone - removedDone + completed - reopened`.
Here `completed`/`reopened` describe **surviving endpoint tasks**, not interval
event totals. Display percentage is `Math.round(done / total * 100)` only when
total is nonzero; do not allocate causal percentage points to individual facets.

Summary/occurrences count transitions, not distinct tasks. Reversals survive:
reported blocker then unblocked, or completed then reopened, do not cancel out.
Added-as-done is added scope, not a witnessed completion. Added-as-blocked also
has a `blocked` facet. Removing a blocked task is not resolving its blocker;
removing a done task is not reopening it. Task↔group conversion is removal/addition.
`unblocked` means no longer reported blocked, including a skipped destination,
not proof an underlying problem was solved. Title/parent/dependency-set changes
are `revised`; dependency order, metadata, group-only and pending↔working changes
alone are not highlights. Identical statuses/fresh operation IDs add no events;
receipt replay adds no revision. Staging adds no events before commit.

Rows are recent-highlight-first, ties by ascending task ID. For surviving tasks,
title/status are recorded at the target; historical-only rows use their most
recent change facts. `presentAtTarget` does not certify presence in today's live
task tree. Each reference records the actual adjacent pair, including nullable
addition/removal facts and sorted dependency sets. At most 50 task rows and four
recent references per retained task are emitted; occurrences still cover the
proven suffix. `omittedReferences` counts dropped references per retained task.
`details.truncated` covers any row/reference omission, **not** interval gaps.
When unretained identities prevent an exact distinct omitted-task count,
`omittedTaskCount:null` and `omittedTasks:true` disclose that uncertainty.
Otherwise the count is exact (zero if none). Summary facts survive detail caps.

Example comparison excerpt for a blocked→working→done task and one new pending task:

```json
{"availability":"comparison","complete":true,"validTarget":true,"reasons":[],"counts":{"before":{"done":1,"total":2,"remaining":1,"skipped":1},"after":{"done":2,"total":3,"remaining":1,"skipped":1},"scope":{"addedCounted":1,"removedCounted":0,"skipped":0,"unskipped":0,"addedDone":0,"removedDone":0,"completed":1,"reopened":0}},"summary":{"unit":"transitions","events":{"added":1,"removed":0,"revised":0,"completed":1,"reopened":0,"blocked":1,"unblocked":1,"skipped":0,"unskipped":0}}}
```

Work is bounded to 128 interval snapshots plus at most one separate baseline
lookup, sharing 8 MiB of input before parsing. `work` reports inspected interval
slots (including unavailable/oversized attempts), baseline lookup attempts and
actual snapshot bytes returned for parsing; reused baseline text is not reread.
The body is at most 256 KiB UTF-8; least-recent rows are dropped first while
preserving summary/counts/qualification. There is no continuation/backfill.

Auth errors are 401, wrong method 405, unknown/duplicate fields 404, missing or
malformed fields/ranges 400 (`invalid`), store/cleanup mismatch 409 (`conflict`),
missing/deleted plan 404 (`not-found`), unavailable/corrupt/schema/busy storage
503 with fixed codes. An unusable historical snapshot is a qualified 200 DTO,
not a fabricated success comparison. Archive/restore preserve baseline history
but change cleanup generation, so stale reads refuse. Reopen preserves identity.
Delete makes new reads fail; an already captured response must be retired by the
consumer's live identity/cleanup checks and cannot authorize review by itself.
No backend checkpoint, mutation, filesystem capture, schema change or cache is
introduced. List/detail/history routes do not invoke digest comparison.

## Closed-plan cleanup (additive contract)

This additive cleanup contract keeps protocol/base schema **2**. A ready capable
service adds `planCleanup:1` to `/health`. The independent additive
`planCleanupActive:1` fact permits the in-progress acknowledgement described below;
it does not change the meaning of `planCleanup:1`. Missing capability means
unavailable, not an empty archive. Guests send the acknowledgement only when
`planCleanupActive:1` is advertised. No report-tool operation is added.

The full page's single library-scoped **Tidy** action composes these per-plan
routes; its placement next to the Finished area does not scope it to one
project. It adds no bulk service route or capability revision and covers finished, cancelled and failed
plans matching the current search and filters, including unloaded plans, or all
closed plans in the current view with no narrowing. It never targets an active
plan or sends the active acknowledgement. Neither the rail nor More has a bulk
entry. Current plans offers Archive and Delete permanently; Archived plans offers
Delete permanently only.

Full-page **Select** composes the same bounded scan, confirmation and run engine
for plans of any lifecycle. Select all is a rule over the current search/filters
and view, including unloaded plans, with explicit row exclusions. Current plans
offers Archive/Delete; Archived plans offers Restore/Delete. Selection is
frame-local, survives refreshes and is cleared by a change of board reading.
An incomplete selected count is qualified until the panel counts its targets.
The confirmation line counts in-progress targets and states that Archive stops
updates until Restore, or that deletion cannot be undone. Only in-progress
Archive/Delete requests carry `active:true`, and only with
`planCleanupActive:1`; without it those targets are left out and counted in the
line. Restore and receipt-bound Undo never carry it.

Selection ownership includes effective normalized location filters, not only the
stored filter choices. Falling back to all locations clears the selection rule;
a stale opener cannot widen it. Unsupported in-progress Archive/Delete targets
are excluded before the 1,000-target ceiling, with a separate distinct-plan
warning count. They still use the scan's slot/window budgets and cannot prevent
Check more from continuing to eligible plans.

One confirmation covers at most 1,000 targets. A complete loaded scope needs no
read; otherwise a separate traversal of existing list/search reads checks at most
2,000 plans or 40 request windows per explicit scan, whichever is reached first.
The window bound matches 40 ordinary 50-plan list pages, and also bounds search
round trips when one task-heavy plan spans many hit windows. Check more continues
from the same cursor with fresh per-action budgets, adding matches without
restarting the traversal. Its cursor and targets belong to one
account, store/binding and board reading, and are discarded when that changes.
Offset pages shift when a plan behind the cursor is archived or deleted elsewhere,
so each later `/v1/plans` page of a count is requested one row early (cursor minus
one) and must begin with the plan that ended the previous page; otherwise the
count fails and is retired rather than skipping plans. Matching ends cannot prove
that no other plan crossed the cursor (offsets are not a snapshot and the list
envelope carries no change token), so a count that crossed such a boundary is
qualified as possibly missing plans, never presented as verified complete; an
overlap anchor that changed is counted at its new version, or dropped when its
new version no longer belongs to the view. A fully read count of that kind says
plans may have been missed, rather than that more plans were not checked. A complete loaded
scope that was read in more than one list page (more than 50 plans) is qualified the
same way, on the count line and on the delete step: the list read records that it
crossed a page boundary and the count adds no request. A list read in one page is one
answer from the service and stays exact, and so do rows explicitly chosen from it. A
Try again recount names its plans; on a list read in several pages it stays exact only
when it found every plan it names among the loaded rows, because otherwise it cannot
show whether the plan left the view or was missed. Under Select all the selection
bar's count is the number of selected plans the frame has loaded, with a plus only while
matching plans are known not to be loaded, and the confirmation is what says a list read
in several pages may have missed plans. Plans a user
explicitly chose, and the remaining plans of a retry, are not searched for: they
are validated with `/v1/search-state` point lookups (at most 50 keys and the
service's 16 KiB encoded-query limit each, pinned to the expected store and
binding). This applies to scans that use the named reader: a truncated or searched
scope on a service that advertises `planTaskSearch`. A complete non-search list
counts from the displayed metadata without a lookup, and an older service still
counts a truncated browse scope with the list scan. Only the point lookup
compares a named plan with a baseline: the revision supplied to the count, which
is the revision the chosen plan carried and, on Try again, the original target's
revision (not the revision at which the count began). A complete list takes a
named plan as its loaded row shows it, and the older service's list scan takes it
as the scan's row shows it; neither compares it with a supplied revision. In the
point lookup, where the view's scope depends on content the client cannot evaluate
(a search, a session scope) a plan whose revision differs from the supplied one is
skipped as changed; elsewhere it is re-read with one `/v1/plan` head read,
verified against the expected store and binding, and a missing plan is dropped
only after the pinned lookup confirms its absence. Every request carries the
captured revision and the service enforces it, in every path. Each lookup and each head read is one request of the
per-action budget; unfinished plans wait for Check more.
The count distinguishes a target ceiling with a confirmed further match (**more
remain**) from unchecked plans that may or may not match: a full set keeps scanning
within the budget until one more match proves overflow, and a remaining cursor
alone never claims more matches. The final delete step repeats that qualification.
No scan changes ordinary list/search caches or refresh
budgets. The confirmation captures every target's store/source/plan, progress
revision and cleanup generation. One short line names the count, not plan titles;
Cancel gets initial focus. Opening, Cancel and Escape send no cleanup request.
Deletion requires its own second step saying it cannot be undone, with the
deletion/non-erasure disclosure collapsed but reachable.

Requests run sequentially; a refused/changed or unconfirmed plan is not retried
automatically. Stop and a change of account, store/binding or board reading end
the run after the in-flight request. One progress line shows completed/total
counts; start and result are announced once, not per plan. One final
invalidation/re-read reconciles the result, including uncertain failures,
unless an account, store or binding change was observed during the run: a run
that ends after such a change shows no result and changes nothing on the board
shown then. Only validated receipts count as completed. A plan the service
refused (changed, closed, reused operation, not found, store busy) and a plan the run did not send
(left out of the view before sending, or after Stop) are reported as skipped. A
plan whose attempted request got no valid answer (a lost reply, a connection or
host failure, an unreadable receipt, or an attempt that failed before the service
could receive it) is reported separately as unconfirmed: it may have been
applied. Undo covers validated receipts only.

Undo restores exactly the successful archive receipts of that action through
the restore route, each bound to the generation returned by its receipt and a
fresh operation ID. It never widens to other archived plans. Changed or refused
restores are reported, not treated as success. Archive and Undo preserve lifecycle,
counts, report history and copied documents. Delete offers no Undo.
The result and Undo survive the action's reconciliation read and remain until
the next action or refresh after they were shown, not a timer. Other surfaces
converge through their existing refresh cadence; no polling loop or new stored state is introduced.

Authenticated, query-free **POST** `/v1/plan/archive`, `/v1/plan/restore`, and
`/v1/plan/delete` accept only this JSON body (identifiers use the existing80-character
identifier rule; revisions are safe nonnegative integers, `rev` strictly positive):

```json
{"storeId":"store-fixture","source":"source-fixture","plan":"P-done","rev":2,"cleanupRev":0,"oid":"archive-example"}
```

Delete additionally requires literal `"confirmed":true`; archive/restore refuse
that extra field. Archive and delete optionally accept literal `"active":true`,
acknowledging that the selected plan is in progress. Other values are invalid;
restore refuses the field altogether. Capture the actual store ID and progress/cleanup revisions from
the selected record, not these illustrative values. No paths, arrays, wildcard,
session changes or unknown fields are accepted. Confirmation must remain bound to
that captured key/revisions across context changes. Opening/cancelling sends nothing.

Archive is the ordinary action. Eligibility depends on the acknowledgement:

| Action | In progress (`active`) | Closed (`finished`, `cancelled`, `failed`) |
| --- | --- | --- |
| Archive or delete without `active` | `closed` refusal, as before | Accepted |
| Archive or delete with `active:true` | Accepted | `closed` refusal |
| Restore without `active` | Accepted when archived | Accepted when archived |

Archive requires a visible plan; delete accepts visible or archived plans.
Restore preserves lifecycle, so a restored in-progress plan is in progress again.
Archive/restore leave tasks, counts, report age, progress revision and immutable
history unchanged. Cleanup works while capture is disabled without enabling it.
Finishing or reopening advances the progress revision: a request confirmed before
that change refuses with `conflict`, never acting on the newly observed lifecycle.

Success200 is a bounded receipt, not a plan or progress revision:

```json
{"storeId":"store-fixture","source":"source-fixture","plan":"P-done","cleanup":{"state":"archived","revision":1},"oid":"archive-example"}
```

Restore with `cleanupRev:1`, a new oid and the same `rev` returns state `visible`,
revision2. Delete with a fresh oid, `cleanupRev:2` and `confirmed:true` returns
state `deleted`, revision3. Each transition increments the independent cleanup
generation; progress revisions stay untouched. Only the latest identical request
can replay its receipt (including delete after the plan is gone). The acknowledgement
is part of that identity; adding or removing it on the latest oid answers
`operation-reused`. Earlier receipts for requests without the field still replay
unchanged. Changed reuse
of the latest oid refuses; older requests conflict, even after a restore. Do not
blindly resubmit an ambiguous action: reconcile authoritative reads and show errors.

Errors are code-only; no submitted values or exception text is returned:

| Status | Example / meaning |
| --- | --- |
|400|`{"error":"invalid"}` malformed, extra fields, missing/false confirmation, nonliteral acknowledgement or acknowledgement on restore|
|409|`{"error":"conflict"}` wrong store, stale progress revision or cleanup generation|
|409|`{"error":"closed"}` lifecycle does not match acknowledgement, or ineligible state transition|
|409|`{"error":"operation-reused"}` latest oid with altered semantic input/action|
|404|`{"error":"not-found"}` missing/deleted key, unknown route or query|
|401/405|`{"error":"unauthorized"}` / `{"error":"method-not-allowed"}`|
|413|`{"error":"request-too-large"}` above16,384 bytes|
|503|`{"error":"busy"}`, `{"error":"storage"}`, `{"error":"schema"}`, `{"error":"corrupt"}` or existing binding diagnostic; no partial success|

`GET /v1/plans` accepts `archived=exclude|only`, default `exclude`. This filter
applies **before** cursor/limit, with unchanged source/session/directory matching.
Never merge the two modes' caches or pages. Optional response-only
`PlanSummary.cleanup = {state:'visible'|'archived',revision:number}` describes that
record; on a capable service its absence means visible/generation0. Restore keeps
the visible metadata/generation, never resets it. Archived detail, history and
pinned document captures remain readable. Deleted keys return404 on every read,
including old capture IDs. There are no deleted list entries.

On action success retire pre-action reads and clear affected list memories,
selection/detail/document/history caches before fetching authoritative state.
Cleanup need not change the progress revision; revision-only cache equality is
insufficient. Ignore late replies from retired host/store/action generations.
Other frames converge on their existing successful refresh, not a new bus/poll rate.

### Recovery and rollback limits

No GET, service open or ordinary capture initializes the cleanup extension. After
read-only eligibility checks, first explicit cleanup takes a verified private
SQLite snapshot at `cleanup-backup-<random>.sqlite` in the verified private store
folder (POSIX0700/file0600; on Windows the native path and hard-link checks, with
default inherited permissions), then revalidates and atomically installs format1 metadata and persistent
guards with the action. A racing or failed action can leave recovery material;
it cannot partially change the selected plan. Unknown format/missing or altered
guards fail closed, never silently repair/reset. No arbitrary backup destination.

Delete removes selected live-store items, revisions, contributions, captures,
staged uploads and report receipts, retaining only key/state/generation and bounded
latest-operation hash/receipt. Original source files, unrelated/source-isolated
plans, shared sessions and installation history stay intact. **Not secure erasure:**
SQLite free pages, journals, backups and filesystem snapshots may retain content.
The first-use recovery backup may contain the deleted plan. Do not imply an undo
button or silently purge those files. The only removal is the confirmed action in
Setup described under [Storage care](#storage-care-storagecare1).

Persistent guards fence both already-loaded and newly opened older schema2
writers regardless of lifecycle. While archived, every report operation (start,
change, revise including reopen, stage, commit, link, bind, finish, delegation and
handoff with a plan task update) refuses with `closed` before receipt replay,
including retries acknowledged before archive. Nothing is stored and reads still
work. Reports never restore a plan automatically; after explicit restore, reports
are accepted again at the unchanged progress revision. Session-only handoff claims
are independent of plans and do not restore or update one.

Deleted identities answer `not-found` for reports, including start with the same
identifier and commit of a removed staged upload. Deletion never frees its ID for
reuse. Archived/deleted in-progress plans leave ordinary and session lists,
featured-plan choices, Needs you, resume briefs and waiting-delegation views.
A pending or reserved declaration cannot bind afterwards. Archiving in-progress
work retires its intent in the same cleanup transaction without rewriting the
guarded plan receipts; deletion already removes intents with the plan. Retrying
the declaration while archived answers `closed`, or `not-found` after deletion,
before replay. The companion makes the same check before it asks for document
read permission, again before each further permission request and again after one
resolves, before any bytes are read. Once a check observes the archive, no further
prompt is asked, no bytes are read and the report answers `closed` or `not-found`;
a Store refusal such as `busy` from a check is returned as is, never recorded as a
document denial. The checks are not serialised with cleanup: an archive committing
after the last check can still let the companion read the user's own bound document
once. No further prompt is shown, and the write is refused if its transaction still
sees the plan archived or deleted (an archive and restore that both commit between
the last check and the write do not by themselves cause a cleanup refusal; the write's
other checks, such as a stale revision, still apply).
Precedence is the same with or without a bound document and for a task-update
handoff: an unverified source answers `source-unverified` (handoff), paused capture
`disabled`, then cleanup `closed` or `not-found`.
Waiting-delegation notes disappear and recorded session runs remain.
After restore, the guarded receipt stays untouched and the intent stays inactive:
replay, `/v1/plan?delegationIntent=1` and coordinator guidance all show it as
`retired`/`closed` (a refusal to redeclare or link), never as waiting or invalid;
a fresh declaration works. Only the explicit restore record explains a missing
intent: a plan never archived whose pending receipt lost its intent is not reported
as closed; the view is unavailable and guidance incomplete. A pending or reserved
receipt whose state disagrees with its dispatch, or that names no task, is
unreadable evidence: guidance is incomplete and reports no refusal for it. A new unlinked dispatch ignores archived plans when it
looks for its one visible active plan.

Older writers may return generic storage errors; their old readers can show
archived plans again. A 1.5.0 guest never sends the acknowledgement and its request
behaviour is unchanged; it can read an archived in-progress plan but offers no
Restore action. A newer guest on a service without the fact omits in-progress
targets and explains how many were omitted. A 1.5.0 service leaves archived
in-progress plans readable but refuses restore with `closed`; restore them before
rolling back if they must stay reportable. Restoring a closed plan permits normal
explicit reopen. Use a new plan ID for genuinely new work. Application rollback must retain guards,
tombstones and cleanup tables. Never downgrade by resetting the store or restoring
the first-use backup automatically: that would lose later acknowledged reports.

### Disposable real-service fixture

From the repository with Node24 on PATH:

```sh
node --experimental-strip-types tests/fixtures/cleanup-service.ts
# Built-entry variant after backend build:
node --experimental-strip-types tests/fixtures/cleanup-service.ts --built
```

Both launch an actual authenticated loopback HTTP service with exclusively fresh
synthetic data and print one JSON readiness line only after `/health` reports
`ready:true,planCleanup:1`. Use the returned `url` and fixture-only bearer
`fixture-only` in a browser test's SDK serviceRequest transport adapter; no host
installation, real config or history is used. Fetch `/v1/plans?source=source-fixture`
for actual store/key/revision inputs. The readiness line's `finished` object is the
initial archive body for P-done. Its document/history, long Unicode title, P-active,
P-other, cancelled/failed records, other-source P-done and55 pagination records are
seeded. Source binding is source-fixture; session M, directory `/fixture/Alpha`.
Send SIGTERM/SIGINT to stop owned service processes and remove the disposable roots.
Rerun to reset all data; never repoint it at a real binding. The built variant uses
the actual checked-in service entry and temporary descriptor, not setup/install.

## DTO meanings

### Retired extension update route

The temporary update reply introduced in 1.2.0 has been removed.
`GET /v1/extension-update` now follows ordinary unknown-route handling: a valid
service bearer gets `404 {"error":"not-found"}` with `Cache-Control: no-store`;
a missing or invalid bearer gets `401`. The request does not admit a store,
look up a version, fetch metadata or mutate persistent data. There is no
replacement extension endpoint. Protocol and schema remain at 2.

Current guests never call this route, schedule it, read/write the obsolete
`official-main-dismissed` preference or display an update notice on any surface.
Existing dismissal data stays inert; no storage migration occurs. An older frame
treats the 404 as unknown and hides its notice at its next check; remount to clear
it at once.
Current guests do not call this URL even against an older service that still
answers it.

OpenChamber owns update discovery and explicit installation through Settings →
Extensions. Setup and Reporting health describe local delivery/load observations,
not remote availability. Legacy recovery-only Setup updates remain distinct;
retirement grants no new mutation or restart authority.

### Optional reported-working timing

Only service `GET /v1/plan` adds the following response-only field. Older services
may omit it; absence is valid and means no elapsed claim. Stored items, tool input,
tool read output, schema and protocol remain unchanged at2.

```ts
interface PlanTiming {
  readAt: string; // server ISO timestamp for this reply, never a cached timestamp
  items: Record<string, { since: string; kind: 'exact' | 'lower-bound' }>;
}
// PlanRead gains: timing?: PlanTiming
```

The object belongs to the enclosing storeId/sourceId/plan.id/plan.revision. Entries
cover proven currently working tasks across the whole plan, not only this item
page. Never merge pages/timing across revisions; restart on revision change.
Missing item entries mean unknown/unavailable or ineligible, never elapsed zero.
Groups, nonworking tasks and closed plans have no entries. An empty object does
not assert that no work occurred. Timing derivation does not use contributions or
the latest report age as a substitute for an interval boundary.

`exact`: `since` is the first reported-working snapshot after creation or the most
recent inactive/absent/non-task/nonworking boundary. Repeated working, assignment,
relay, links, unrelated changes and redundant active reopen are neutral.
`lower-bound`: `since` is only the earliest verified working snapshot within the
bounded scan. Say “Observed in progress by …; start unknown” and “at least …”, not
“Reported in progress at …”. An exact entry may use that latter absolute label.
This is reported progress, not CPU/token/model time or proof of continued activity.

Anchor elapsed to `readAt - since` when receiving the response, then advance with
a local monotonic receipt-time anchor. Preserve that anchor during cached revisits
and repaints. Do not subtract server timestamps from browser wall time. New replies
provide fresh server anchors; network transit makes the display approximate.
Reject invalid/future times rather than inventing zero. Missing, contradictory or
invalid history produces no start claim; a valid capped suffix yields only a lower
bound. Closed→reopen, blocked→working and remove→re-add reset the interval.

Envelope includes persistent random storeId, source descriptors, captureEnabled,
recorded-only coverage and diagnostic codes. `sourceBinding:{sourceId,verified}`
identifies the service's explicitly configured local source, or null/false when
unbound. Each `sources[]` descriptor also has a distinct verified boolean.
Source verified=false prohibits cross-session linking; it is not inferred from a
project directory or account label. Navigation additionally requires that the
plan's source matches the verified service binding AND current host SDK coverage;
other-source plans stay readable without navigation. Cache by host generation,
storeId and sourceBinding, not a path/account label.
PlanSummary has stable id/source/session, title, revision, structuralRevision,
explicit lifecycle, reportedAt, authoritative last-reported directory/project,
counts, working item IDs and DocumentRef. Items/contributions never inflate each
other. Counts exclude groups and skipped tasks from total, count skipped
separately; remaining=total-done. No age/activity-based completion or failure.

A session move preserves plan identity and recorded contributions. Last-reported
location is metadata, separate from the bound document path. A document left in
the old worktree remains the source; following a relocated file requires an
explicit new binding, never silent path rewriting.

DocumentRef distinguishes unbound/captured/denied/missing/moved/oversized/non-text/
unavailable/changed-during-read. Last valid capture stays referenced on failure,
never relabeled current. checklistSynchronized marks a confirmed matching
checklist/capture; currentFile=not-rechecked honestly describes between-report
coverage. Body text is fetched only on demand. The sidebar and board format it
as read-only Markdown only when the returned capture path ends in `.md`
(case-insensitive) and parsing stays within the document-wide preview budget;
otherwise they show the complete literal text. Checklist marks
are non-operable. HTML is inert and images show only alt text, with no asset
loads. Only explicit activation of a valid absolute HTTP(S) link hands its URL
to the host to open outside the progress surface. Destinations longer than 2,048
characters or with user information show only their label; actionable links expose the
normalized destination in their title. Capture comparison remains
literal; neither view reads the live file or changes task progress.
capturedAt records when the bound document was captured and can be older;
checklistSynchronized is the current-match guarantee, not the capture timestamp.
Show the last successful capture time separately from the last check time. Reports
recheck the bound file under the same bounded permission rules; between checks,
the current file remains unverified. Age alone does not establish a mismatch.

## Mapping for the progress views

- Owner is `PlanSummary.sessionId` (no ownerSessionId alias). Lifecycle is
  active/finished/cancelled/failed; map finished to the UI's completed label.
- List is `data:PlanSummary[]`, NOT old `plans`. No item arrays or document text
  inline. Use server `counts/working` for list summaries and selected `/v1/plan`
  paged items/contributions for full detail. Keep sourceId with every plan key.
- Item fields: id/title/kind/status/parentId?/dependencies?/assigneeSessionId?/
  reporterSessionId?/blocker? (see Reported blockers revision 1). Group rows never count. Contributions have revision,
  reporterSessionId/reporterAgent/attributedSessionId, direct|parent-relay mode,
  `itemIds[]` and reportedAt; map plural IDs without adding work to denominators.
- Document source is `document.path` (not source.path); capture time/hash/ID and
  checkedAt are separate. Use state for denied/missing/moved/etc, and
  checklistSynchronized for matching-checklist certainty. currentFile always
  says not-rechecked between reports; never infer out-of-sync from age alone.
  A retained capture may still have body text when the latest read failed.
- directory/projectId are last reported metadata, not live SDK project labels.
- Production panel ID intentionally STAYS `agent-progress-probe`; no change to
  ui/shared/config.ts is needed. Manifest titles are Agent progress. Companion
  plugin ID and first skill ID are agent-progress, the second skill is
  agent-progress-coordination; those IDs are independent of the panel ID.

## Frozen setup/control routes

### Managed delivery revision 1

The production service uses the following discriminated `SetupRead.delivery` seam.
Absence, a different `kind`, or an unknown revision means legacy/unsupported:
guests must not infer managed activation or send managed mutations. `installed`
and an old `separateLifecycle:true` reply are not managed-delivery evidence.

```ts
interface ManagedDelivery {
  kind: 'managed'; revision: 1;
  configuration: 'unconfigured' | 'configured' | 'invalid';
  migration: 'none' | 'available' | 'conflict' | 'unavailable' | 'pending' | 'complete';
  mode: 'unknown';
  observation: 'unknown' | 'not-observed' | 'matching' | 'different';
  expectedVersion: string | null;
  managedMigrationSteps?: 1;
  managedFreshSteps?: 1;
  migrationProgress?: ManagedStepProgress; // wire 1 only
  freshProgress?: ManagedFreshStepProgress; // wire 2 only
  defaultStoreRoot?: string; // advisory, fresh unconfigured GET only
  review?: {
    expected: string;
    targets: { configRoot: string; dataRoot: string; storeRoot: string };
    storeId: string | null; sourceId: string | null;
  };
}
```

Managed replies set `separateLifecycle:false`, `historyRetained:true`, and do not
reuse `installed`, `update`, or legacy activation strings to claim managed host
approval, effective tool inventory or live delivery mode. `mode:unknown` requires
conditional watched-file versus restart-dependent fallback copy. `verified`
describes validated explicit source selection, not a service-side proof of the
active OpenCode runtime. The companion independently verifies its actual scope.
`reportingIdentity` remains absent until the Store/source association verifies.

When no selected binding, setup journal or legacy installation is present,
fresh unconfigured `GET /v1/setup` can show `delivery.defaultStoreRoot`: the same
`<dataRoot>/openchamber-progress` path that fresh inspection proposes for an empty
choice. Status does not inspect or create that folder. The hint does not imply
verified scope, usable storage or consent, and a blank form still omits `storeRoot`
from the inspection request. Guests do not guess a path when the hint is absent.

Both consumers use `managedBindingFile` / `readManagedBinding` in
`shared/managed-binding.ts`. The only descriptor is
`<canonical OpenCode dataRoot>/agent-progress-managed/progress-binding.json`.
`XDG_DATA_HOME` plus `opencode`, or HOME/homedir plus `.local/share/opencode`
**only when XDG data is absent**, determines that root. Explicit invalid XDG is
an error. Config roots use the corresponding XDG config/HOME rule. State roots,
`AGENT_PROGRESS_BINDING`, package siblings, project folders and legacy selectors
never select managed authority. `OPENCODE_DB` and `OPENCODE_CONFIG_DIR` are
unsupported effective scopes; no search, fallback, automatic adoption or repair.
The owned 0700 product directory and exact 0600 `.ownership.json` marker, private
descriptor, canonical non-symlink roots, owner (POSIX), Windows object checks,
`readBinding`, Store schema and `verifyStore` all remain required.

Absent discovery is `unconfigured`; present unsafe/invalid/unsupported state is
`invalid` and cannot authorize writes. Opening/status/inspect creates no product
directory, marker, binding or Store. The one other folder the product makes, the
OpenSpec service runtime folder, is created only by an OpenSpec read that starts
the command (see [Command route](#command-route-permission-and-enforcement)), so
that statement stays true as written. Health stays reachable with
`200/ready:false`; unavailable Store-backed reads keep fixed 503 errors. Valid
retained descriptors keep their known targets while Store availability is lost.

### Negotiated setup steps

Authenticated health (including starting) and managed Setup delivery advertise
independent literal `managedMigrationSteps:1` and `managedFreshSteps:1` capabilities;
delivery revision and base Store protocol/schema stay 1 and 2 respectively.
`/v1/setup/managed-step` accepts strict wire 1 migration or wire 2 fresh requests.
Unknown keys/versions and journal-family mismatches refuse without effects or
sequence changes. Fresh mutation input carries no paths or replacement IDs.
Inspection is read-only and paged; only its complete review is confirmable. Begin
echoes the expected digest, client UUID and confirmation, executes prepare only,
and settles sequence 1 with lastCompleted prepare. Advance performs one advertised
step. Pause/abandon/resume retain intent and never imply undo or capture changes.
Identical last-request replay reconciles durable evidence; changed/stale input
refuses. Error overrides disposition, including replayed failure. All requests
retain the 17-second-work/18-second-response deadlines and writer fence, and start no process.

Fresh review discloses `planKind:fresh`, store/source create/retain/reuse modes,
capture policy, package version, canonical folders, identities and frozen plan.
Capture is the freshly observed setting when available within budget, otherwise
unknown. Proposed missing IDs are frozen once, never ordinary Store admission.
The only fresh plans (batch 0 throughout) are:

- New database/missing folder: prepare, store-directory, create-store, expectation,
  register-source, publish-binding, enable, reconcile.
- New database/reviewed folder: omit store-directory only.
- Retained database/new source: prepare, expectation, register-source,
  publish-binding, reconcile.
- Retained database/reused verified source: omit register-source as well.

Fresh journals use format 3 at the same private `migration.json`; migration stays
wire 1/format 2, including format-1 upgrade. Format 3 hashes canonical
`{binding,planKind,fresh,expectation}` as its immutable target; created native-object
checkpoints are separate and may change only when settling their matching intent.
No fabricated legacy identity, removal evidence or schema change is allowed.
Exclusive creation initializes the frozen Store ID and capture off atomically.
Expectation precedes source registration; retained data, IDs and capture survive
unchanged. Ambiguous publication, partial databases, sidecars and uncheckpointed
folders are retained/refused, never repaired/adopted. Rollback retains format 3;
readers that predate format 3 refuse it, even complete records.

Only SQLite's optional journal, WAL and SHM may disappear during a filesystem
check. If the exact sidecar is still absent on recheck, Setup uses the normal
absence path, including any recorded volume proof. This does not admit orphaned
sidecars, bypass present-file safety checks, or tolerate loss of a required file.

Setup exposes only optional `freshProgress` for format 3 and `migrationProgress`
for format 2, never translating families. Before a fresh journal exists,
`delivery.migration` is `none` and progress is absent. Durable fresh progress has
non-null lastCompleted. Before storage exists, capture is unknown, not guessed off.
Status/restart never continue work; uncertain capture needs the existing single-use
reviewed-resume protocol and cannot override a later disable through replay.
Read-only Setup status for a validated complete format-3 journal and its matching
selected binding compares the Store folder and database against their creation
checkpoints (or reviewed objects) without the recorded device number. All other
checks remain, including object presence, kind, path, inode, birth time, live
link/private-path checks, sidecar safety, logical Store and source identity,
schema, actual capture, and expectation observation. Verified Setup status updates
health to ready without a plans read. This changes neither persisted evidence nor
write authority and cannot establish physical-volume continuity. Unfinished
journals, missing or conflicting selections, inspection/review, Resume, format-2
manifest claims and removal receipts do not get this exception.

Unfinished work has a separate same-target rule. New format-2 migration and
format-3 fresh operations can freeze versioned, private volume evidence in the
immutable reviewed facts and target digest. Evidence is scoped to each already
derived target on directly mounted, single-device Linux btrfs: it must identify
both the backing disk or partition and the exact mounted subvolume. For absence,
the verified containing directory establishes placement, not object identity or
successful creation. Older records without evidence keep their original shape,
digest and exact historical device checks; no retrofit on read, replay or resume.

At an explicit Continue or Resume and every existing effect boundary, only
historical-to-live comparison may accept a different device number. It requires
a fresh match to the recorded proof and all other object, ownership, Store/source,
consent, intent and fencing checks. An uncovered path stays strict, even if
another path verifies. A different subvolume (including a snapshot), a copied
filesystem on another disk or partition, or loss of recorded proof refuses even
if the device number matches. No fallback to a parent mount, another target or
user confirmation. Unprovable layouts at review and other Linux filesystems
retain strict checks; Windows and macOS behavior is unchanged. Live-to-live and
saved-to-saved comparisons remain exact.

Status is read-only. Resume does not perform a Store or removal effect. Continued
fresh work retains checkpoints and reconnection preserves capture. Manifest
removal still verifies the remaining owned set and exact intent, including a check
between directory removal and history append; retained-receipt work requires
absent discovery and the exact event in the same owned history file. Refusal
for missing or mismatched proof before a write leaves state unchanged; it does
not undo an earlier effect.
Wire shapes and public identifiers do not change. If proof cannot be reestablished,
preserve the journal and files for separately authorized recovery. Older readers
refuse enriched records even when complete. Retain all state on code rollback and
roll forward to a compatible service, never down-convert.

See [the detailed step contract](../setup/managed-steps.md) for digests, retries,
budgets and recovery boundaries.

### Compatibility controls

On Windows old `managed-inspect` and `managed-configure` always return exactly
409 `{"error":"managed-action-required"}` before body parsing,
worker dispatch or writes. Old `managed-migrate` refuses that way on every OS.
Linux/macOS retain old fresh inspect/configure only without legacy discovery or
any journal, under their nonce-bound review and writer fence. A new UI without
fresh capability offers update-together guidance, never an old-route fallback.

Compatibility POST `/v1/setup/managed-inspect` accepts only `{storeRoot?:string}`.
It resolves and validates the managed source roots and the explicit store (default
the selected/pending store, a fully validated canonical legacy candidate, or
`<dataRoot>/openchamber-progress`), without writes, and returns a review. `expected`
is an opaque 64-hex consent identity, not an authentication token. It binds this
service generation, canonical targets, current descriptor/object identity,
Store/source identity and control state, and validated legacy ownership/bytes.
It is not a progress revision or a host grant. A service restart invalidates it.
If legacy inspection fails but a selected managed Store/source still verifies,
inspection may return a narrower Store-only review for capture-off. Its identity
binds the managed descriptor/object, Store/source and control state, not legacy
ownership. Only confirmed `managed-disable` accepts this review; enable,
configuration and migration repeat full legacy validation and fail closed.

Compatibility mutation actions are `managed-configure`, `managed-enable` and
`managed-disable`, at the same route prefix. They accept
only `{storeRoot?:string, confirmed:true, expected:string}` and revalidate the
review immediately before side effects. The UI must review private-store/source
selection, code privileges and conditional lifecycle before confirmation; preserve
custom-store edits across failures/cancellation. No executable bytes, descriptor
filename, URL, command, SQL, arbitrary config/data roots or download is accepted.

Configuration reuses an unambiguous verified same-scope retained source and its
Store/history without resetting or enabling it. Unrelated sources do not become
authority; a conflicting/unverified source refuses. A configured different store
cannot be selected by this action. Publication is atomic and no-clobber. A private
configuration lock serializes competing confirmations; a crash-retained lock is a
fixed busy refusal, never permission to delete unknown staging or take over.
Duplicate old confirmations safely refuse as stale, without another source or
selector overwrite. Valid legacy discovery is only a migration proposal:
configuration cannot remove/adopt it or bypass the single confirmed migration.

Migration states are frozen for the lifecycle/UI consumers: `none` means no
validated legacy candidate; `available` means a validated candidate requiring the
explicit switch; `conflict` means unsafe ownership/identity; `unavailable` means
an operational inspection failure, with its fixed storage/platform diagnostic
retained separately (not ownership-conflict instructions); `pending` means a
durable same-target unfinished operation, not proof of capture off; `complete`
means verified transition/selection completion, **not** matching managed-load evidence.
Negotiated migration fully prevalidates legacy ownership, removable selectors and
the actual Store/source. Separate confirmed steps prepare its journal, publish
expectation, disable capture, remove discovery through the lifecycle owner,
publish selection, enable and reconcile. Store/source identity and history are retained; the managed
install identity is distinct from the legacy identity. Filesystem/SQLite changes
are not one transaction. A completed same-target retry does not remove again or
re-enable capture that was deliberately disabled later.

Pending recovery requires a fresh review of that same private selection and
actual Store. A still-present legacy package undergoes full ownership validation
again; an already-removed package requires the recorded removal phase or the
existing durable same-install removal receipt. Unknown disappearance, modified
remaining files, or conflicting state is not permission to finish deletion or
restore a loader. No retry or re-enable occurs automatically. A crash-retained
configuration lock retains its busy refusal, including during migration; the
normal retry does not take it over. New setup must not claim managed activation
while legacy remains.

The managed companion ignores environment binding overrides and package siblings.
Before configuration it keeps only dormant boundary-driven registration, with no
Store, capture, delegation observation or verified guidance. Concurrent eligible
context/report boundaries coalesce initialization. A runtime pins its verified
selection; changed/disappeared identity retires it rather than selecting another
Store. Every report, status read and recorded host event reads that selection again
first; events and calls the companion never records are dropped before the read.
Retirement needs a read that finished and proved the selection changed, removed
(including a path missing part-way through the read) or invalid. A read the system
refused for now (`EMFILE`, `ENFILE`, `EIO`, `EAGAIN`, `EBUSY`, and on Windows
`EPERM`/`EACCES`, which it also reports for a file being replaced or held open)
proves neither: that call is refused and writes nothing, a report returns `busy`,
advisory guidance is withheld as if capture were off, and a later call verifies
again. A recordable event refused this way is disclosed as capture loss once the
selection is verified. Any other failure retires. A failure while the companion is
still verifying and registering its selection ends that load. Disposal retires authority synchronously before awaiting hook teardown;
held initialization and reports recheck authority before publishing a load or
appending report/capture data. This preserves fixed report failures, not graceful
session cancellation. Restricted effective tools remain restricted.

Setup errors are fixed `{error:code}`: malformed/unknown fields and missing
confirmation 400 (`invalid` / `confirmation-required`); stale/duplicate consent
409 `managed-review-stale`; different configured store or a store that is the
OpenCode config/data root or binding directory itself 409
`managed-selection-conflict`; unverified/conflicting retained source 409
`managed-source-conflict`; legacy switch required 409
`managed-migration-required`; concurrent/crash-retained lock 409
`managed-configuration-busy`. Lifecycle-owned migration additionally reserves
409 `managed-migration-conflict` for same-target/ownership refusal before switch
effects, and 409 `managed-migration-pending` for interrupted capture-off recovery.
These are setup errors, not additions to the report-tool `Code` union. Invalid
private discovery returns 409
`managed-binding-invalid`; invalid canonical root 409 `managed-path-unverified`;
changed/disappeared admitted selector 409 `managed-binding-modified`;
unsupported overrides 409 `managed-scope-unsupported`. Legacy mutations against
the production controller refuse 409 `managed-action-required`; managed actions
against an explicitly injected legacy fixture refuse `managed-service-required`.
Existing schema/binding/busy/corrupt/storage errors retain their 503 semantics;
existing bounded bodies, auth, method and query checks remain unchanged.
Migration inspection preserves schema/busy/corrupt/storage failures rather than
converting them into `managed-migration-conflict`. Windows starts no process for
permission checks (the runtime's only processes are the OpenSpec and Beads
commands, and `taskkill` on Windows to stop them, started only while answering an
OpenSpec or Beads read: see [Command route](#command-route-permission-and-enforcement)), so
`windows-security-unavailable`, `private-permissions` and
`unsafe-parent` are no longer produced; they stay in the fixed diagnostic
vocabulary so earlier journals and clients remain readable. A platform failure
retains its fixed code in status diagnostics and the existing 503 `storage`
mutation response. Retry requires resolving the underlying failure; it does not
authorize cleanup or takeover.

Managed capture enable requires the valid verified managed binding and refuses a
legacy conflict, not executable ownership in a global package. The existing
no-body capture-disable route keeps its verified-Store safety fallback. Neither
route edits report/task facts. Managed enable/disable setup actions also require
the reviewed identity and confirmation above.
Capture-off for a verified selected managed Store remains available during a
legacy ownership/identity conflict or operational inspection failure; it neither
validates nor edits the legacy installation. It cannot disable an unselected
legacy Store, and does not bypass managed binding/source/Store verification.

Retained pre-managed loaders invoke the selected release's default export and
cannot use the legacy bridge in the managed-only release. Legacy `update` refuses
them with fixed 409 `legacy-update-requires-managed-migration` before any Store,
release, selector or history write. The existing selection remains usable; use
Setup's explicitly confirmed switch to extension-managed capture instead.

`managed-expectation-<identity-hash>.json` is a private 0600 sidecar in the verified Store
directory, with format 1, Store/source/managed-install identity, version and
activation fingerprint. The filename hashes the source and managed-install IDs;
independent scopes sharing a Store never replace each other's expectation.
Configuration persists it before source registration; migration persists it before
capture disable or legacy discovery removal. Configuration and one newly admitted
service package generation may establish it; GET/status never rewrite the baseline. Existing
invalid metadata is not overwritten. Missing/unreadable expectation is `unknown`;
a valid baseline with no scoped loaded observation is `not-observed`; matching
latest bytes are `matching`; unequal bytes are `different` (warning only).
Fingerprint comparison uses the runtime release version, plugin/guidance bytes
and binding, not the legacy descriptor version. Managed install identities are
distinct from legacy IDs. No protocol/schema/run-format change is introduced.
None of these observations prove publisher authenticity, exact importer execution,
host grant, current session tool inventory, recent activity or completion. Support
summaries must omit fingerprints, paths, IDs, consent tokens and raw errors.

### Legacy setup/control compatibility

The following contract describes retained standalone lifecycle utilities and
explicit test injection, not the production managed service's configuration path.

`GET /v1/setup` -> SetupRead from shared/progress.ts:
configured, verified, installed, captureEnabled(boolean|null), targets({configRoot,
dataRoot,storeRoot}|null), version(string|null), activation, separateLifecycle=true,
historyRetained=true, diagnostics[], optional recovery counts. No tokens.

### Frozen additive companion comparison (legacy compatibility only)

This subsection and the following setup-suggestions contract describe retained
standalone/test-injected legacy consumers, not managed configuration, approval,
host update selection or executable-integrity guarantees. Managed consumers use
delivery revision 1 above and never fall back to these global-install actions.

Existing setup reads and action replies produced by `status()` may add:

```ts
interface CompanionUpdateRead {
  state: 'current' | 'available' | 'newer-installed';
  candidateVersion: string;
  rootVersion: string | null;
}
// SetupRead gains: update?: CompanionUpdateRead
```

`version` remains the verified manifest's selected immutable release version, never
the root package version. `candidateVersion` is the bundled payload's release
version. Comparison is present only for configured, verified, installed ownership
with an available validated store and bundled payload. Unconfigured, removed,
unverified, modified, store-error or unknown states omit it; absence (including
older services) makes no claim, and must not be rendered as “up to date”.

- `current`: the active selection equals the candidate identity derived by the
  actual update path: existing binding with candidate version, plugin and guidance
  bytes, file hashes and canonical release digest. Equal version labels alone do
  not establish this.
- `available`: identity differs and candidate semver is greater than or equal to
  selected semver. Same-version rebuilds must not be described as “newer”.
- `newer-installed`: identity differs and selected semver is greater. Warn about
  a possible downgrade, not a normal upgrade; only explicit review/confirmation
  can select the bundled payload. Detection never switches anything.

`rootVersion` is the verified root package.json version (or null if unavailable),
diagnostic metadata for the retained initial loader/removal utility. Update keeps
root files unchanged; their version can intentionally lag the selected release.
Do not claim the root utility was updated. No routes, request bodies, fixed error
codes, protocol/schema2 or database schemas change. POST inspect retains its
existing target-review shape; mutating action replies use the new status snapshot.

Comparison and activation are independent: `current` may coexist with
`reload-required`. Only the matching latest loaded observation clears activation,
not candidate detection. Last observed does not mean every running session is
current. Detection uses existing setup-read occasions, never progress polling;
the full mutation ownership/store/descriptor checks are still performed afresh.

### Frozen additive setup suggestions (legacy compatibility only)

Only the existing `GET /v1/setup` may additionally return:

```ts
interface Suggestion { value: string; state: 'resolved' | 'candidate' }
interface SetupSuggestions {
  configRoot: Suggestion | null;
  dataRoot: Suggestion | null;
  storeRoot: Suggestion | null;
}
// SetupRead gains: suggestions?: SetupSuggestions
```

This object is present only when unconfigured on Linux or supported Windows; omit it once configured
or on unsupported platforms. `null` means unknown for that field; old services
omitting the entire object remain valid. `resolved` means the service observed an
owned directory without a symlink alias. It does **not** identify effective
OpenCode scope or verify source identity. `candidate` is a host-derived default,
including missing/inaccessible/foreign/non-directory/aliased candidates, not an
accepted target. Inspect remains authoritative for validation.

Host-side inputs are HOME/XDG_CONFIG_HOME/XDG_DATA_HOME and, on Windows when HOME
is absent, the host runtime's homedir result. Absolute canonical XDG bases take
precedence; otherwise append opencode to the home-relative .config and
.local/share directories. Missing Linux HOME with no corresponding XDG hint
yields null; an invalid relative/traversing override also yields null, never a
cwd-based guess. No browser/project/binary inference, search, config/auth content
read or CLI launch. Windows does not substitute APPDATA for OpenCode's roots.
Filtered-out OpenCode overrides cannot be ruled out even when a candidate is observed.

storeRoot is `<dataRoot.value>/openchamber-progress` and inherits dataRoot.state.
That is derivation provenance, **not** a claim that the child exists or has0700;
the child is not probed for suggestions. Unknown data yields unknown store.

Suggestions never set targets, verified, sourceBinding or persistent selection.
They are absent from POST replies. POST shapes, confirmation, fixed error codes,
active tool and protocol/schema2 are unchanged. Opening/inspecting writes no
setup-target directory, payload, descriptor or DB. Existing service-owned selector
bootstrap is outside that target-only promise.

UI precedence is configured targets > user edits > suggestions; deliberately
cleared fields count as edits. All three fields stay editable. Late hints,
refreshes and failed inspect replies must preserve edits, especially a manually
chosen store folder.

`POST /v1/setup/{inspect,install,update,disable,enable,remove-capture}` accepts JSON
with ONLY `{configRoot?,dataRoot?,storeRoot?,confirmed?:boolean}`. Supply all three
roots or none. None uses the current configured descriptor, never ambient guesses.
Inspect is non-mutating; mutating operations require confirmed=true. The UI must
show resolved targets, privileges and separate capture lifecycle BEFORE that
explicit confirmation. Confirmation of local source binding is not inferred from
shared project paths. Controls may not silently switch targets; install/update is
the explicit reconfiguration path. No user-supplied payload, binding-file path,
command, SQL, URL or download. Payload comes only from built package entries.

Reply is SetupRead plus action. Install/update activation=reload-required means
selected files lack a matching loaded-tool observation, NOT activation proof.
An unchanged already-observed payload does not create a new pending reload.
Reload is never automated against a real
instance. SetupError replies are `{error:fixed-code}` (400 for missing confirmation
or unverified targets,409 for ownership/collision/modified payload); malformed
body400, request above16,384 bytes413, store errors503. Unknown query/path404.
Missing binding is an explicit setup state. The service persists only its owned
descriptor after install; a foreign/modified descriptor is never overwritten.
Older services used a product-owned XDG-state selector outside the package. The
managed service neither reads that selector nor auto-adopts an in-package default.
Retained legacy selection is an explicit migration input only. See docs/setup.md.

Configured store availability is independent of descriptor ownership. A valid
descriptor with an unreadable store remains configured=true with retained targets,
captureEnabled=null and the existing fixed store diagnostic (for example storage,
corrupt or schema). Health returns200/ready=false with fixed diagnostics;
store-backed reads return503 instead of an unconfigured success.
Install/update preflight an existing target store's run compatibility read-only
before selecting payloads or changing the binding. Exact supported activation
inputs are accepted too, including epochless format 1; preflight never migrates.
Unsupported (future, foreign or partial) run storage found by preflight
returns503/`{"error":"schema"}` with installation, activation and store unchanged.
Preflight does not cover another process upgrading the store during the action:
store or installation changes may occur before admission subsequently refuses
the unsupported store with `schema`. No automatic rollback restores those changes.
The capture-disabling fallback for binding persistence/validation failures checks
run compatibility and disables capture in one immediate transaction. It never
disables an unsupported store; readable stores and exact supported activation
inputs retain the existing fallback behavior.
An exact epochless format-1 store is admitted for setup and progress reads:
health is200/ready=true without `subagentRuns:1`, not a store-wide `schema`
failure. Direct run reads still return503/`{"error":"schema"}` until explicit
companion activation migrates it. The missing capability means run reads are
unavailable, not that run storage is absent or safe to initialize from a guest.
Health/setup/read requests each make one bounded open/validation attempt so a
restored store recovers without restarting; no automatic mutation or retry loop.
Pending reload survives a service restart. After successful tool/skill/RPC setup,
the producer records its exact loaded binding/version and plugin/guidance hashes
in optional store metadata scoped by source/install. Setup compares the most
recent observation to the current verified selected payload; a match clears the
notice using the existing control-applies-to-loaded-instances activation value.
Changed same-version files, a new install, or an update/rollback after another
payload was last observed require a fresh matching observation. Neither service
restart, semver alone, nor a historical observation drops genuine pending work.
This is last-observed payload evidence, not a live census of every OpenCode
process/location. No HTTP acknowledgement route or DTO/code-string change exists.

## Active tool

`agent_progress_report`, namespace agent_progress, codemode:false; guidance id
agent-progress. Input Request / REPORT_SCHEMA in shared/progress.ts. Mutations
require plan, oid and rev (start rev0). Receipt `{plan,rev,structuralRev,changed?}`,
and for a committed plan mutation also the two facts its chat card shows: `title`
(the plan title on one line, at most 80 code units, cut with …) and `done`
(`"4/9"`: done of actionable tasks as saved by that report; absent without
actionable tasks). They are stored with the receipt, so the same oid always
returns the same answer, also after a later rename; receipts stored by older
versions replay without them. `stage`, `handoff`, `delegate`, reads and errors
never carry them;
errors `{error,rev?,hint?}` (safe optional hint only for invalid tool requests).
Read without page returns compact plan/revision/lifecycle/
counts/documentState/detailPageSize without items; explicit 0-based page returns
paged PlanRead+Envelope.
Caller/source/time are supplied by plugin, never trusted from model input.

The report description, context section and reporting skill open with the
same four-step checklist: `start` when a plan is ready with real tasks and
prerequisites; `delegate`/`link` sub-agent tasks; `change` actual work to working;
`finish` explicitly (finished, cancelled or failed).

All of these words live in `plugin/guidance.ts`, sized by how often a model reads them:

| Text | Read | At most |
| --- | --- | --- |
| Context section | in every request | 1,500 characters |
| Tool description, with an executable prerequisite start example | in every request | 2,048 characters |
| Skill `agent-progress` | before the first report | 3,999 characters |
| Skill `agent-progress-coordination` | before delegating, staging, relating, a handoff claim or reopening | 6,000 characters |

The section, the description and the input schema together stay within 9,000 characters.
The packaged `SKILL.md` is the two skills one after the other, written by
`scripts/guidance.ts`. `tests/backend/guidance.test.ts` holds the sizes, that copy, the
examples and the safety rules. A rule is moved between the texts, never dropped to fit:
fresh `oid` and expected `rev`, no automatic replay, no reports on another session's
tasks, and no secrets or transcripts in a report are in the reporting skill.

When work follows an OpenSpec change, the section, the description, the dispatch hint
and the reporting skill ask the agent to build the plan from that change's `tasks.md`:
a group per section, a task per checkbox with the same order and wording, ticked ones
done, and that file as `source`. The source is what links the plan to the change in the
interface; matching wording is what pairs tasks in its History. It is advice: another
layout the user asks for keeps the `source`, and without a change nothing about OpenSpec
is asked. No text makes an agent create an OpenSpec change.

The reporting skill also says that when work moves back to the prerequisites of a task that is working, that task is marked blocked with category `dependency` (an Also blocked entry, never Needs you; the map shows beads into it from working prerequisites), or set back to pending if none of its own work was done; that a task that is already blocked is left as it is, so its decision, review, external or other blocker is never replaced; and that the block is cleared against the plan's current prerequisites: before a handoff, and when a prerequisite finishes, the agent reads the current plan, and once every prerequisite the task still lists is done the task blocked this way is set back to working or pending, because an explicit blocked task never becomes Ready. A prerequisite the plan no longer lists no longer holds the task, and a skipped prerequisite that is still listed counts as unfinished. This guidance is advisory; the store is unchanged and a structural revision keeps an explicit blocked status. The following conditional rule still applies:
tracker updates are not Agent Progress reports; explicitly mirror
meaningful unreported canonical state at PLAN_READY handoff, review approval,
owner approval and actual work start, not again when already current. These are
canonical states, not detected plugin events. PLAN_READY mirrors actionable
structure, not implementation completion or approval. Review and owner approval
are separate; reflect only existing canonical gate/work items, never invent review
tasks. Dispatch is not work start. No file or automatic per-turn report is required.
No custom instructions or provider-specific branch is needed. System-dropping
providers retain tool definitions, result notes and the hint, capsule and
refusal note carried on messages; providers forwarding system text retain the
owned section too, which stays identical across requests so it does not defeat a
provider's prompt cache. Clients can still omit/truncate descriptions
below the supported budget; delivery does not
guarantee reporting or model compliance.

The reporting skill explains that `closed` while a reported plan was
in progress or on a reopen, or `not-found` for a plan the agent started, may mean
the user cancelled, archived or deleted it: stop reporting, and do not retry,
reopen or recreate it (including under another identifier) unless the user specifically asks. The
coordination skill adds that a reopen answered `conflict` (stale revision) or `stage-incomplete` is recoverable
and is not user cleanup: read the plan and retry at its current revision. A
commit reads only its own upload ID and needs exactly the intended chunk set at the current revision:
if every chunk already staged is valid for the current revision and intended layout,
stage only the missing chunks under that upload ID; otherwise stage the whole
intended set under a fresh upload ID, because chunks stay pinned to the revision
they were staged at. `reopen:true` stays on every stage and the commit while the plan
is closed. Other refusals, such as `assignment`, are not covered by this advice.
Ordinary continuation of an agent-finished plan still uses the coordinator's
explicit `revise`/`commit` with `reopen:true`. This is advisory guidance only;
tool inputs, validation, replies and size limits are unchanged.

The start/revise guidance floor asks agents to report only known real prerequisites
in each task's optional `dependencies` array, using same-plan task IDs that must
finish first. Full structural replacements (`revise` or `stage`/`commit`) must
re-include still-needed edges; omitted dependencies are not retained. Omission is
legal when none are known. Guidance must not infer links from ordering, titles,
sessions or activity, ask users to supply them, infer blocked status from an edge,
or imply execution enforcement. This is guidance, not a new data contract.

- start: title/items/source?; creates independent plan identity.
- change: changes[{id,status}], attributed? (explicit validated parent relay).
- revise: title/items/reopen?; preserves status for retained IDs unless supplied.
- stage: upload/chunk/items, max50 items per chunk, chunk0..31. Durable chunks
  alone do NOT publish a plan or alter its revision. A closed plan requires
  coordinator reopen=true on staging AND commit; staging itself keeps it closed.
  Chunks staged at an earlier revision can never be committed and are removed, as is
  an upload for a plan never created that got no new chunk for at least 30 days. A
  commit then answers `stage-incomplete`; a retried stage returns its original receipt.
- commit: upload/chunks/title?/reopen?; requires all numbered chunks and rev;
  publishes the complete new/revised structure atomically. New plan needs title.
  The same transaction removes the chunks; an identical retry returns the original
  receipt. A refused commit leaves every chunk in place.
- link: child/assign item IDs; empty assign unlinks. Parent structure/finish only;
  children may change assigned tasks only. Relays explicitly name attributed child.
- bind: source path/confirm?; source path stays bound across directory moves.
- finish: outcome finished/cancelled/failed, optional changes[{id,status,blocker?}].
  Finished requires actionable work and no unresolved tasks after explicit changes;
  all-skipped/empty cannot imply success. Late writes refuse;
  intentional continuation requires coordinator revise/commit with reopen=true.

Same oid+same caller/session+same semantic input returns the ORIGINAL receipt;
altered reuse refuses, stale rev returns current rev. Batches are all-or-none.
Ancestry is authoritative or unknown, never guessed. History retained by default.

### Atomic coordinator finish

Coordinator `finish` optionally accepts `changes`: 1–50 unique existing task IDs,
with the same status/blocker validation as `change`. It cannot alter structure,
accept group IDs, create unknown tasks or relay an attributed child's finish.
Group and unknown-ID refusals retain the safe task-ID recovery hint: read current
task IDs rather than retrying a title, group or invented ID. Assigned children
cannot finish a plan.

At the expected revision, explicit task changes, their direct contribution,
receipt and requested outcome commit together in the existing Store transaction.
Success advances the ordinary revision once, not the structural revision; the
receipt's `changed` and contribution item IDs identify the explicit changes.
A refusal applies neither the task changes nor the outcome. `finished` requires
nonzero actionable work and no unresolved tasks after applying the changes.
Empty/all-skipped work cannot finish successfully. `cancelled` and `failed`
preserve explicitly reported unfinished statuses under the existing close and
blocker-history rules. No outcome infers a task status; omitting `changes`
preserves ordinary finish behavior.

Read fresh state and use a new operation ID for new input. An identical full-input
retry with the same operation ID returns the original receipt without another
write. Altered reuse, including changed or omitted `changes`, refuses. Revision
conflicts expose the current revision: read and deliberately decide the next
report, never silently rebase. Older tools reject combined finish input; inspect
state before deliberately issuing separate reports, never silently remove the
`changes` field. This adds no schema or protocol version change.

### Item identity and structural revisions

Item IDs are supplied by the reporter and are unique across tasks and groups in a plan's complete current item set. Their namespace is the enclosing store, source and plan, not a title, array position, session or directory. The store does not regenerate IDs when an item is renamed, reordered, moved between groups, finished or reopened. Equal IDs in different plans or sources are unrelated. An ID is a snapshot matching key, not an immutable task-instance identifier or a guarantee that the same real-world work has existed continuously.

`change` updates existing tasks by ID; it cannot add, remove, rename or reparent items. A title-only `revise` leaves the item set in place. Supplying `items` to `revise`, or publishing the combined chunks with `commit`, replaces the complete item set in submitted order. An ID present in the immediately previous committed item set is retained for status fallback: an explicitly supplied status wins; otherwise the previous status is kept. An ID absent from that set starts with the supplied status or `pending`. This is not a general field merge: title and kind come from the replacement, and omitted parent or dependencies are not inherited. Assignment, reporter, blocker and binding metadata follow their existing attribution and continuity rules, not a promise that all fields survive.

Omitting an ID from a committed replacement removes it from the current item set and removes its task links; earlier revision snapshots remain historical. Reusing that ID in a later replacement is allowed, but it is then a new entry for retention purposes: omitted status defaults to `pending`, and old assignments and annotations are not restored from history. An uncommitted staged omission does not remove an item. Changing a retained ID between task and group is also allowed when the submitted structure is valid; the status fallback is ID-based even across that kind change. Task-specific continuity is separate, and change digests treat task/group conversion as removal/addition. There is no per-item generation or removal tombstone, so equal IDs in nonadjacent snapshots cannot establish uninterrupted task presence.

Every successful new committed plan mutation advances `revision` once. Only `start`, `revise` and `commit` also advance `structuralRevision` once; these are operation-based increments, including a title-only revision, an equivalent replacement, and an explicit reopen. First publication by `start` or `commit` has both counters at 1. `change`, `link`, `bind` and `finish` advance only `revision`. Staging advances neither counter and creates no committed plan revision; before first publication its receipt reports 0 for both. An identical admitted operation replay returns its original receipt without another increment, while rejected operations and reads advance neither counter. The receipt's `structuralRev` is the committed plan's `structuralRevision`, not a separate counter. Separately owned delegation, handoff and cleanup records are not committed plan revisions.

`finish` records the outcome without replacing item IDs or resetting their statuses. Closed plans reject ordinary progress writes. Continuation requires the coordinator's `revise` or `commit` with `reopen:true`; revise still requires title or items. Each stage and commit submitted while closed needs `reopen:true`, and staging alone leaves the plan closed. Reopening without replacing items preserves the IDs and statuses, while a replacement uses the same retention rules above. Blocker annotations and derived timing have their separately documented close/reopen boundaries. Consumers must not use `structuralRevision` as a task-instance token or topology fingerprint, nor assume an unchanged structural counter means status or lifecycle is unchanged.

## Adopted bounds / compatibility

16,384-byte requests;262,144-byte full document captures;20 default/50 max page
size;1000 items/plan;32 chunks,50 items/chunk;1MiB service response ceiling. The
OpenSpec reads keep their own, lower reply budget and bounds (see
[Bounds, reply budget and text caps](#bounds-reply-budget-and-text-caps)).
Large plans require explicit chunk commit; no truncation-as-complete. Routine
status request/receipt token targets250/100 are tuning estimates, not rejection
rules. No token billing or exact tokenizer measurement is implied by estimates.
Schema/protocol mismatch fails closed; independent component rollback may not
downgrade stored data. Old probe DBs are not migrated/reset into production.

Backend builds produce service/companion/setup utility entries; package assembly
joins these with the guest bundles to produce the installable extension ZIP.
## Waiting delegation projection (additive v2 read)

Ready snapshot health advertises `delegationIntent: 1` without data admission or
Store queries. After starting/refused admission, clients use the fresh health
capabilities, not the earlier snapshot. Only then may clients opt in with
`delegationIntent=1` on existing GET `/v1/plans` and first-page `/v1/plan`
reads. Separately, ready health `labelledDelegations: 1` lets clients opt in to
`delegationIntent=2`. Other values and detail continuations with either option
are refused.
The option composes with `needsYou=1` and `needsYouTiming=1` on lists.
Without opt-in, existing replies are unchanged.

Each opted-in list row carries an opaque `delegationToken`. First-page detail
may carry a `DelegationView` as `delegationIntent` (defined in
`shared/delegation-view.ts`), pinned to that reply's store, verified source
binding, source, plan, revision, structural revision and cleanup generation.
Foreign/unverified bindings and archived plans omit the overlay. Clients must
compare its token with the current list token before showing task notes.
The token is independent of progress revision: declaration, reservation,
cancellation, eligibility and capture changes can retire cached notes without
a progress report. It grants no authority and is not a dispatch identity.

Complete evidence has disposition `none`, `pending`, `reserved`, `bound`,
`cancelled`, `invalidated` or `refused`. Eligible `pending` has `dispatch:null`;
eligible `reserved` has a dispatch identity. Neither means work has started or
a child is assigned. Refusal recovery is always `redeclare-or-link`; fixed
reason codes are `relevant-change`, `conflict`, `structural-change`, `closed`,
`assignment`, `source-unverified`, `unverified`, `incomplete-proof`,
`missing-proof` and `budget`. Unknown internal refusal reasons map to
`unverified`, busy to `budget`, and not-found to `missing-proof`.
Incomplete singleton evidence has no disposition and explicitly reports `budget`,
`legacy`, `unverified`, `invalid` or `capture-unavailable`. If the coordinator
has live labelled work or the plan's newest declaration was labelled, the
singleton view is unavailable (`reason:"labelled"`), never the first sibling.

Version 2 uses a separate `labelledDelegations` detail field with the same
identity/token pins and `labelledDelegations:1`. A `ready` result carries
`{complete, entries:[{label, disposition}]}`: one entry per retained current
label in that plan, or `label:null` for the applicable unlabelled intent.
Each entry describes its own disposition and task scope. A bounded partial
result may contain independently verified entries, but an incomplete empty
set cannot prove absence. Receipt order is newest first; another label's
receipt does not retire a sibling's waiting or refusal evidence.

This is read-only. Projection never settles or consumes an intent, dispatches,
binds, installs storage, grants reporting permission, or changes task status,
counts, assignment, revisions or report time. The dispatch and binding rules
below remain authoritative.

## Declared delegation and assignment attribution (optional v2 metadata)

`delegate` extends the existing report request with `plan`, fresh `oid`, expected
`rev`, `assign` (at most 50 unique task IDs), and optional `label` (a
case-sensitive plan-style identifier, 1–80 ASCII characters). The trusted
coordinator may declare one unlabelled next dispatch, or several labelled
dispatches with distinct labels across its plans and disjoint tasks in each
plan. The modes cannot coexist for the same verified source/coordinator. Empty
`assign` cancels the named label in its declared plan, or the unlabelled singleton
if no label is supplied. Declaration is not assignment, dispatch, progress or
completion.
It does not advance a plan revision, refresh report age or capture a document.
Declaration and disposition use the existing plan receipt lifecycle. The response's
`delegation` contains `state` (`pending`, `reserved`, `retired`, `bound`),
`memoryOnly:false`, `lostOnRestart:false` and `requires:"supported-next-delegation"`;
reservation includes a dispatch ID, retirement a fixed reason, and binding an
ordinary assignment `receipt`. There is no five-minute expiry. Identical retries
never re-arm consumed intent. A conflicting declaration does not replace its
predecessor; conflicts include a fixed recipe in `hint` (ordinary revision
conflicts do not). Labelled replies instead carry `labelledDelegation`, including
`label`, `requires:"matching-labelled-dispatch"` and the capture/cleanup fences;
they never carry the singleton `delegation` field. On an unsupported tool or
runtime, do not strip `label` on retry. Use explicit link after verified dispatch
or deliberately use the supported singleton workflow once labelled work is
settled or cancelled.

Cleanup fences declarations before receipt replay. Archiving in-progress work
removes its pending/reserved intent atomically, leaving the plan payload and
earlier receipts unchanged; deletion also removes the intent. A returning child
is still recorded as a session run, but cannot bind tasks. The coordinator gets
`closed` on declaration retries while archived (`not-found` after deletion),
and no waiting-delegation note is shown. Restore does not revive that authority:
an old pending/reserved receipt is explained as `retired` with reason `closed`
without a stored rewrite; a fresh declaration can reserve the next dispatch.

The store shares a 128-live-intent limit across both modes. An unlabelled intent
reserves the first admitted supported `subagent` dispatch atomically in database
order. A labelled intent reserves only when the verified coordinator's own
native `subagent` input has literal `[ap:LABEL]` at the start of `description`,
followed by a space or end of string. No match (including a missing, malformed,
unknown, foreign or already-reserved label in labelled mode) reserves nothing
and does not block the native call. Title, prompt and result text are not
searched. Reservation uses source/session/message/call identity, never
result-arrival order or a one-call-per-message census. It survives a crash and
cannot transfer to a later call. A failed/unconfirmed reserved call consumes it.
Native failure/interruption of the parent retires an unresolved reservation; it
does not prove child failure. Matching structured child identity, verified source,
immediate parent, project/location and complete acyclic ancestry are required.
Installed tools are trusted to identify the child they delegated to; hook caller
agent, result text and unsupported `task` aliases are not child identity proof.
At binding, capture generation, active/visible plan, original expected revision
and still-available task IDs are revalidated. Revision drift refuses unless a
bounded, complete retained history proves every intervening transition unrelated
to the declared tasks: disjoint task reports or positively identified disjoint
single-child links/binds. The proof is transaction-local, retains the original
declaration/replay identity, and requires unchanged structure, lifecycle, source,
capture generation and declared-task facts. Missing, malformed, over-budget or
ambiguous history (including no-op relinks) refuses; equal endpoints alone are
not proof. This is not general rebasing or permission to ignore stale revisions
on ordinary writes. The existing link mutation unions that child's current
assignment and commits assignment/provenance with the disposition atomically.
Task statuses, reporters, counts and report time remain unchanged. Explicit
`link` and restricted-child parent relay remain separate fallbacks.

Declaration receipts retain the existing states and reasons, with additive
`delegation.sourceId` and `delegation.declaration` metadata. The latter contains
`oid`, `coordinatorSessionId`, `declaredRevision`, `taskIds` and
`dispatch:{tool:'subagent',messageId,callId}|null`. Bound receipts also identify
`childSessionId`; refusal settlements include `recovery:'redeclare-or-link'`.
Existing close/capture retirement paths retain identity metadata without adding
recovery; readers may derive recovery from the fixed retired reason. These fields
change neither schema/protocol 2, request hashes nor original replay identity.

The companion's advisory, read-only refusal projection admits at most 128 newest
source receipts, at most 16 KiB each, and returns at most three current refusals
keyed per plan and label (per plan for unlabelled) with a completeness flag.
Legacy, malformed, oversized or omitted
evidence is incomplete, never proof of success or absence. Newer pending, bound,
cancelled or malformed declaration evidence suppresses older refusals. Current
assignments also suppress a refusal when all its tasks are assigned to linked
children at a later plan revision. This check shares the bounded input budget
and never changes the durable receipt or grants authority. Disabled
capture or unverified context exposes none; archived/deleted plans are omitted.
The next eligible coordinator context can explain a refusal using only fixed
reasons, declaration identity and task IDs, with deliberate re-declare/link
recovery. This section is capped at 4 KiB and marks omitted task IDs or evidence;
an empty incomplete result still emits the evidence-unavailable notice without
claiming a refusal. Reused context arrays are refreshed while receipts remain
durable. It never reports automatically, grants assignment/permission, changes task status or
captures a document. Read current state before re-declaring for a new dispatch,
or explicitly link the verified returned child; a refusal itself grants nothing.

Current detail responses may include `items.data[].assignmentBinding`:

```ts
{
  coordinatorSessionId: string; childSessionId: string;
  planId: string; itemId: string; tool: 'subagent';
  messageId: string; callId: string;
  observedAt: string; boundAt: string;
  boundRevision: number; validAtRevision: number;
}
```

This bounded, server-authored metadata attributes the current assignment to a
verified host call. It is not caller input, report attribution, a child update,
evidence of reporting permission, or proof of completion/accepted handoff.
`validAtRevision` must equal the enclosing plan revision; the item, plan,
coordinator, child and current link must agree. Malformed/stale optional metadata
is omitted without rewriting stored history. Absence means provenance unavailable,
not absence of assignment; explicit links and older v2 writers have no such
provenance. Current neutral writers carry only validated current provenance;
explicit link replacement/unlink invalidates it, including a same-child relink.
The dependency map uses this revision-current provenance for
its verified assignment caption. Its separate live-session proof joins the bound
child to a loaded verified run child under the existing run-read scope below;
neither assignment nor a running session proves that a particular task is executing.
An older writer's revision cannot certify inherited provenance. The base protocol
and SQLite schema version remain 2. Existing detail pagination and source binding
apply; list/history routes gain no discovery or authorization semantics.

An explicit combined handoff's task component is an ordinary task mutation and
advances the plan revision once; a bare handoff never does.
Explicitly linked or bound children may submit ordinary reports and combined
handoffs from other directories, worktrees or projects when verified native
ancestry and current assignment establish authority. The combined path uses the
same guarded native identity as ordinary reporting, not a second same-location
lookup. Same-source, assignment scope, revision, capture/document permission,
claim/replay and atomic rollback checks remain unchanged. This does not relax
the stricter identity/location requirements for automatic dispatch binding.

## Native session reading reset

The panel's native session action is a reading context, not report authority.
Its explicit localized **Show current session** reset retires pinned
reads/selections and adopts the host's current session/directory without writing
reports, stored host state or preferences. It may claim the current session only
when the host's own `session` is not the pinned one, or after the host has cleared
the item. From 2.10 the host ties an open rail to the clicked session and names it
in `ready.session`, so the reset then asks the host to open this panel again
(`openSurface`) and stays pinned until the item is cleared. If the host answers
without clearing it, as for a session of another project, or refuses, the reset is
withdrawn and the view says to close and reopen the panel. In the other cases,
including a mention and a report card, the reset is frame-local; retained-item replays must not undo
it, and a different valid target or cleared host item ends replay suppression.
Visibility/chat changes alone never reset the pinned target. OpenChamber clears
the action item on close
([v2.10.2 `usePanelItem.ts`](https://github.com/openchamber/openchamber/blob/v2.10.2/packages/ui/src/components/layout/usePanelItem.ts#L28-L33)),
so ordinary reopening returns to current-session scope without the local reset.
After a frame-local reset an identical item is ambiguous until the host clears or
changes it; see
[the UI contract](ui/summaries-sessions.md#native-session-entry-and-optional-host-context).

## Sub-agent runs revision 1 — read seam

The optional additive run-format 2 extension leaves base schema/protocol 2 and
all progress snapshots unchanged. Only companion activation initializes it, in
one validated transaction. Missing extension means **unavailable**, not zero
certified runs. Partial, foreign or future definitions fail closed without repair.
`/health` advertises `subagentRuns:1` only for a valid supported extension.

The authoritative TypeScript read contract is `shared/run-contract.ts`, imported
through `shared/subagent-runs.ts`:
`RunRequest`, `ReconcileRequest`, `DismissLossRequest`, `DismissLossReply`,
`LossNotice`, `RunRow`, `RunRead`, and `RUN_LIMITS`.
`tests/fixtures/subagent-activity-runs.ts` builds a deterministic representative
read using real Store operations (mixed runs and a separate historical session).

- Authenticated, no-store `GET /v1/subagent-runs` requires `storeId`, JSON
  `binding:{sourceId,verified}`, `source`, and `root`. Optional `plan` requires
  `cleanupRev`; `view` is `useful` (default) or `history`; `cursor` is opaque.
  The root must already be known to the verified source's session owner.
- Authenticated `POST /v1/subagent-runs/reconcile` accepts only `storeId`,
  `binding`, `source`, `root`, and an offered optional `token`. Unknown/duplicate
  fields, GET bodies, unsupported methods and identity mismatch are refused.
  No guest endpoint accepts a host outcome. POST returns `{state,coalesced}`;
  repeated automatic requests coalesce, including after completed recovery.
- `RunRead` echoes store/source/root, source binding, selected plan/cleanup
  generation and view. It supplies capability/format, availability, server
  `readAt`, monotonic run-data `revision`, capture/recovery state, retained scope
  counts, coverage reasons, at most 50 `data` rows and `nextCursor`.
  Millisecond run timestamps refer to their stated native/dispatch provenance;
  `readAt` never refreshes activity or execution time. Cursor identity and
  revision must still agree; consumers restart a window on conflict.
- Counts distinguish distinct child sessions, dispatch runs and historical
  session observations. State counts include both retained observation kinds;
  they are not lifetime execution counts or plan-task counts. Useful rows are
  running or associated with the selected plan; history contains the remainder.
  Ordering is running first, then descending dispatch/session creation time,
  then stable ID. A superseded row (below) is not running here: it is in no state
  count, is not useful by itself and is not ordered first. Summaries cover the bounded proven retained subtree, not only
  the page. Incomplete history/traversal or capture loss is explicit.
- A row distinguishes dispatch identity `(source,parent,message,call)` from its
  optional verified child. Structured after-hook disposition does not imply
  execution success. `ran` records native execution state/start/end/update,
  event identity/sequence, safe error type and interruption enum independently.
  A historical session has no fabricated dispatch or execution start.
- Every returned `RunRow` additionally has `latestForChild: boolean` (required,
  read-only, never persisted). It is true for the single latest retained row for
  its non-null child in the proven root/source scope, computed before view
  filtering and pagination; childless rows are false. A newer row on an unloaded
  page or in the other view therefore prevents an older row being marked latest.
  Any dispatch outranks historical summaries. Dispatches compare descending
  proven start (else dispatch time), dispatch time, then native sequence (missing
  is -1). History compares end (else update time). Exact evidence ties use the
  normal page order (running first, creation time descending, stable ID ascending).
  This is retained-scope metadata, not a promise of complete native history;
  existing coverage/traversal disclosures still apply. One exception: when the
  winning dispatch is superseded by the child's session summary, that summary is
  the latest row.
- Every returned `RunRow` also has `superseded: boolean` (required, read-only,
  never persisted). It is true for a dispatch still recorded as running when later
  evidence for exactly the same source and child session replaces it. Either:
  1. another recorded dispatch of the child has a proven start with a greater native
     sequence. That run then stands for the child, running or ended; or
  2. the child's session summary has a known outcome and an end later than this run's
     proven start, and no newer start without an end is held for the child.

  The stored row keeps its state and gains no end or outcome, and history returns both
  rows. A newer dispatch that was not seen to start, a newer start without a recorded
  run, an idle or silent host, an elapsed time, a restart and a changed observation
  epoch are not evidence: the run stays running. A session runs one execution at a time
  within one process, but a second process on the same database can repeat it. A
  superseded mark therefore says that a newer record stands for the child, not that
  no process still works on it.
- When a terminal event arrives for work the host continued after an unrecorded end
  (a newer unassociated start precedes it), it closes no dispatch. It asks once for the
  child's session summary through the existing bounded recovery job.
- `planContext` means **dispatched during this plan**, not assignment.
  `claimed` is reserved for an optional explicitly authored child report;
  `accepted` is reserved for existing explicitly reported task facts. Both are
  nullable; their absence is ordinary. The entire enriched row, including
  `latestForChild`, `superseded` and the fixed accepted envelope, fits the row byte budget.
  Optional agent/description hints are dropped first under read-time pressure,
  then accepted items are omitted with `omittedItems` counting undisplayed facts;
  if even the minimum envelope cannot fit, `accepted` is null. Stored records,
  claim text, plan context and native facts are not changed by this projection.
  Neither run completion nor elapsed time
  changes task status/count, plan lifecycle/revision, report age or permission.
  Running and terminal facts have no age expiry. Connectivity is not promised
  by a retained last-known fact. Current host membership still gates navigation.

Bounds are 1,024 retained rows per immediate parent, 16,384 per store, 256
constant-size unmatched child intervals, 64 pending/running recovery jobs,
50 rows/page, 4 KiB/row and cursor, 16 KiB/query or run POST request and
256 KiB/response. Recovery traverses at most 2,000 discovered records, depth 32,
64 native calls and a 10-second cooperative elapsed budget per attempt. Root and page reads
are cancelled at the deadline. An unresponsive host read keeps its physical slot
until it settles. A retry for that root stays pending while other roots can use
the remaining slot. Each companion permits at most two outstanding reads. Up to 32
identity checks wait for one, for at most one second including the read; a check that
cannot run leaves its dispatch unconfirmed and discloses the gap. Native list
pages are at most 50. Metadata descriptions/titles are flattened and capped at
200 JavaScript code units, child agent metadata at 80. Error types are safe
80-character tokens or `unknown`. No prompts, transcripts, outputs, raw events,
error messages/bodies or non-allowlisted metadata are serialized by capture.
These are field allowlists, not secret redaction of deliberately supplied prose.

### Recording-gap attention and acknowledgement

`subagentRuns:1` and base schema/protocol 2 remain unchanged. `runFormat` is 2
after explicit activation. Format-2 `capture` always includes
`lossNotice:{sequence,lastLossAt,dismissedThrough,attention}` alongside unchanged
`enabled`, `state` and permanent `loss`. Sequences are nonnegative safe integers;
`dismissedThrough <= sequence`. Sequence zero requires null time and checkpoint
zero; positive sequence requires loss and nonnegative integer milliseconds within
the JavaScript Date range. Fresh/no-loss state is zero/null/zero/false. Migrated
version-1 loss retains loss with zero/null/zero/false: no date is invented.

Detection time is backend wall-clock `Date.now()`, not native event, dispatch or
browser time. Every persisted detection advances the sequence, including equal or
backwards timestamps. `attention = loss && lastLossAt !== null &&
max(0, readAt - lastLossAt) < 86_400_000 && sequence > dismissedThrough`.
Exactly 24 hours is old; future-relative times have age zero. Clock corrections
can extend/restore undismissed attention or age it out. Dismissal is sequence-based,
not elapsed-time-based. Time passage changes no stored state/revision. Loss always
retains `capture-loss` and incomplete coverage, irrespective of attention.

Query-free authenticated `POST /v1/subagent-runs/dismiss-loss` accepts exactly:

```ts
{ storeId, binding: { sourceId, verified }, source, root, observedLossSequence }
```

The observed sequence is a positive safe integer. The existing 16 KiB run-body
bound, strict UTF-8/JSON, duplicate-key rejection (including escaped spellings)
and unknown-key refusal apply. Store ID/current binding must agree, source must
be verified, and root already known. Root is authorization context, not dismissal
scope. Capture disabled does not block this preference. No new credentials,
grants, filesystem input, task changes or native facts are accepted.

Inside `BEGIN IMMEDIATE`, format 2 is required. A fence equal to the current
positive sequence advances the checkpoint, bumping revision only on change.
A fence at/below the persisted checkpoint returns a successful no-op even if
a newer gap exists. Other stale/future fences return `409 {error:'conflict'}`
without changes. This serializes both orders against loss writes; a later gap
always has a greater sequence. Successful replies contain exactly:

```ts
{
  protocolVersion: 2, schemaVersion: 2, runFormat: 2,
  storeId, sourceBinding: { sourceId, verified }, source, root,
  revision, readAt, capture, acknowledgedLossSequence, coalesced
}
```

`capture` includes the current notice, and `acknowledgedLossSequence` echoes the
requested fence. `coalesced` is true for an already-acknowledged no-op. A 200 may
still contain newer active attention; consumers validate the envelope rather than
optimistically hiding it. Reply bounds and fixed error handling match run routes:
missing bearer 401/unauthorized, malformed input 400/invalid, oversized body
413/request-too-large, unknown root 404/not-found, identity mismatch 409/conflict,
wrong method 405/method-not-allowed, queries 404/not-found, and schema/storage/busy
failures 503 with their fixed code. Failed commits cannot acknowledge a gap.

New reads support exact epoch-bearing format 1 without migrating: `runFormat:1`
and no `lossNotice`. Absent extension remains unavailable with null format and no
notice. Epochless version 1 still requires explicit activation. New run mutations
(including reconciliation and dismissal) reject version 1 with schema until
activation; independent progress operations are unaffected. Old services/guests
retain their original reconciliation and loss presentation; an old guest ignores
the additive notice but cannot dismiss. New guests treat genuine legacy gaps as
unknown-date/non-attention without a control; malformed format-2 notice metadata
is invalid, not legacy. Old run-aware binaries reject upgraded storage, including
potential `503 schema` health. Do not down-migrate to restore them.

### Count qualification and device dismissal

Rail and board combine incomplete-count reasons into one neutral, expandable
“Counts may be incomplete.” note, last in the ordinary content. The reason set
is derived from held list, inbox, run-history and host-census facts; it adds no
request, timer, protocol revision or stored progress. A positive count carries
`+` directly after the number only when an active reason can raise that specific
count, even when the note is dismissed. Zero never carries a plus or a badge;
an incomplete zero has no number and is not presented as verified empty.
Where the held facts cannot prove a count unaffected, a positive count stays
qualified. Current running/waiting counts depend on host census completeness
and loading every recorded child, not on recorded-history completeness alone.
Positive finished/failed/interrupted/unknown and record totals remain qualified
by incomplete recorded history or a recording gap. The gap is permanent and
store-wide; its age or acknowledgement cannot establish unaffected history.
A complete recorded completed-run count is not qualified merely because the
host census or a row page is incomplete; complete map/task counts remain exact.
Needs you remains qualified while its scope's traversal or session plan list
is incomplete, or a host read that adds waiting sub-agents or workflow runs may
lack one. A host read that is off, refused or unsupported adds nothing. The
selected-plan inbox conservatively uses the source-wide traversal's completeness
because independent per-plan coverage is unavailable.

A read under way is not a finding. While the painted sub-agent section's first
read, or a history request, is unanswered, the note and its reopen link are
neither drawn nor announced, unless one already stands for that store; it then
stays until the read ends. Plus marks, reasons and the support summary do not
wait, a failed read keeps its own line, and a host census that is still loading
does not hold the note back. No empty space is reserved for it. A history request
counts as unanswered until the run read after it has ended, also when the frame
was hidden meanwhile. A pass that this read still reports as pending or running
no longer holds the note back; a later poll may then remove it. A note stands
until a paint of the reading without it: Settings or Project plans shown in
between does not end it.

Dismissal uses only the existing bounded device view record, separately for rail
and board, keyed by store, the canonical reason set and recording-gap detection
sequence. Totals, page cursors, language, read time and attention ageing do not
change that identity. New reasons or a new detection bring the note back.
Without device storage it lasts only in the frame. A failed write is not saved.
Shared profiles share this state; it is not per-person isolation.
Dismissal does not withdraw continuation access: when another bounded window
can be loaded, a quiet Load more disclosure reopens the expanded indicator.
Reopening is frame-local, leaves the remembered dismissal intact and performs
no read itself; the existing action inside the expansion reads one window.

An attended format-2 gap is named in the expanded note. Dismissal first sends
the existing revision-fenced store-wide acknowledgement; only success permits
device dismissal. Failure, conflict or a retired run visit cannot hide it.
Legacy, migrated, old and acknowledged gaps still qualify counts. Reasons,
limits and held record totals remain in Troubleshooting → Advanced details.
The support summary preserves its earlier lines and appends fixed-vocabulary
`count-reasons`, `count-limits`, `count-gap` and `count-records` lines; no agent text, identity
or path is serialized. Failed/stale reads, recording off and another-install
restrictions stay separate and are never dismissed with the note.
Retry dispatches to the failed source, independently of the normal continuation
priority. The indicator-free Work Status retains page-failure feedback. Diagnostic
count facts derive from current held data even while a surface panel replaces
ordinary content; copied support output uses those same facts.

### Optional authored child handoff

The existing report tool accepts `op:"handoff"`, `oid`, `summary` and
`outcome:"done"|"partial"|"blocked"`. A bare handoff is claim-only. An optional
`taskUpdate:{plan,rev,changes}` explicitly requests an atomic task report for one
plan; no top-level plan/revision, child, attributed identity or source is accepted.
Summary is a nonblank single line, at most 200
JavaScript code units, with no NUL or line separators. Oversized/malformed input
is rejected, not truncated. The report router handles this branch separately
from the strict plan-request parser. The host's actual invocation session and
verified native parentage authenticate the author; a parent cannot relay it.
Host policy still controls whether the tool is available.

One claim per proven child execution is allowed; identical retry returns its
original authored facts, altered oid reuse fails and another claim conflicts.
Before parent after-hook identity, a bounded session-attributed claim may be
staged separately (256/store). It attaches only on a unique proven execution
interval containing its server report time, never every run of that session.
No dispatch or task is invented to hold it. A pruned claim's retry is unavailable
or conflicts and never recreates history. Missing handoff is ordinary; native
completion and explicitly reported task progress remain independent.

`taskUpdate.changes` contains 1–50 unique task IDs using ordinary status/blocker
semantics, within the existing 16 KiB input limit. Every target must currently be
assigned to the invoking child in the active, visible plan. Groups, unknown,
sibling and unassigned targets refuse the whole operation. Ordinary capture
permissions and retirement fences still apply. The actual child's claim, task
changes and combined receipt commit in one Store transaction; success adds
`taskReceipt` (the ordinary plan/revision receipt) beside `handoff`. Contributions
are direct child reports and advance the plan once. Outcome never implies a task
status, coordinator acceptance or plan finish.

Revision, authority, claim or capture failure commits neither requested component.
A separately justified correction of an invalid older claim association may still
persist, never the rejected task changes. Conflicts expose the current revision;
the child must reread and deliberately issue a fresh operation, not silently rebase.
Combined replay binds normalized full input, source and actual child, including
the expected revision and every status/blocker. An identical retry returns the
original result without another contribution/revision. Changed reuse refuses;
a bare claim cannot be upgraded by reusing its oid. Pruned/missing combined
evidence and legacy summary-only claim hashes never reconstruct task changes.
Private receipt bookkeeping reuses existing owners without changing schema 2,
run format 2 or the public claim shape. Cleanup/older writers may remove evidence;
ambiguity refuses, rather than guessing that the task component committed.

The additive ordinary `receipts_source_oid ON receipts(source, oid)` index
narrows this replay lookup without changing receipt data, hashes, authority or
protocol/base schema **2**. Store creation and companion activation install it
transactionally and idempotently. Ordinary opens only validate it if present;
read-only access and setup inspection never install or repair it. An incompatible
object using the owned name fails closed with `schema`. Unmodified 1.3.0 readers
and writers remain compatible, and downgrade retains the index. The existing
exact `runs_*` and `cleanup_*` namespace checks remain unchanged. See the
[backend index contract](backend.md#receipt-lookup-index).

Assignment guidance is delivered only on a naturally occurring eligible context
after verified binding, under current source/ancestry/assignment checks. Its
bounded assigned-only brief is read-only, at most 4 KiB, and qualifies the shown
revision as requiring a fresh read. Coordinators declare task IDs before supported
dispatch; names and IDs in prompts grant no authority. No automatic preparation,
resume or backfill occurs. A first-turn-only child can finish without task reports.
Restricted children receive no asserted assigned reporting scope; an explicit
authorized parent relay remains a separate, honestly labelled fallback.

### Retention and recovery publication

Admission prunes oldest terminal/unambiguously inactive run-only observations
first, together with their annotations. Unresolved/running rows, reserved intent
and claims awaiting identity are protected. Historical unknown outcome/idle is
not inactivity proof and remains protected. A row's verified parent/child edge
is also protected when it is the last retained copy needed to reach retained
descendants; redundant copies may still be pruned. Necessary pruned-claim replay fences,
completed recovery markers and bounded recovery work count toward 16,384/store;
if safety fences consume the budget, new capture refuses rather than evicting
authority. There is no age expiry, unlimited event archive or arbitrary old
before-hook replay guarantee. Missing late after/terminal callbacks never insert
a dispatch. Pruning exposes capture/retention loss; counts describe retained facts.

Recovery persists bounded continuation work (at most 16,384 remembered identities
and queued parents, within 4 MiB per root; bookkeeping counts in the store row
budget). Each attempt still admits at most 2,000 records/64 calls/10 seconds.
A page interrupted by the budget retains its cursor, so continuation deduplicates
the accepted prefix without dropping the unconsumed tail. Skipped or out-of-scope
metadata leaves coverage partial while recovery advances to later pages and parents.
Recovered sessions are published at most 25 to a transaction, each of which checks
the claim, capture generation and binding under its own write lock before writing;
the host's event loop runs between them. Stopping between batches writes nothing
more and saves no continuation past an unpublished session, so a retry reaches it.
Once the remaining work is exhausted, an explicit retry can revisit gaps from the
root. A pending root from another location retains its request while other roots
take their turns. Only an offered explicit token
advances partial/failed history. A local producer lease fences abandoned claims;
its 10-second takeover threshold is queue ownership, not model liveness or a
Running-state expiry. Its owner checks the lease about every three seconds and
renews it once it is four seconds old, so one whole missed check still leaves it
current; a check with nothing to renew, claim or take over takes no write lock.
Unresolved retained runs get one metadata recovery attempt
per producer generation. Recovered native idle/outcome cannot identify an unseen
resumed execution: ambiguous evidence is a separate historical session observation,
never dispatch success. Ordinary GETs and settled automatic POSTs do not repeat
recovery or update recorded times. Deleting a plan removes association/intent
without erasing independent run/claim facts or promising secure erasure.

Capture loss means a host event or hook could not be recorded. A Store lock that
refuses recovery-queue maintenance or publication missed no event: it records no
loss, keeps the current observation and is retried on a later check, which also
ends a claim whose last write was refused. A lock that refuses an event or hook
write does record loss. When the lock refuses that record too, the owner keeps it
and writes it before its next observation, so the gap is delayed, never dropped,
while that owner lives.

## Task discovery origins

The coordinator can set or remove `discovered-from` through the revision-checked `relate` report. Both endpoints must be distinct tasks of the same plan. Each discovered task has at most one origin. Detail items can return its ID in `discoveredFrom`.

## Revision counts

Ready health advertises historyCounts revision 1. Request scopeCounts=1 on the history route to include the same counts as the plan header. afterRevision and limit select a fixed inclusive-end range even when retained revisions are missing.

## Task report history

Ready health advertises taskHistory revision 1. Supply source, plan, item and the current revision in through on the history route. Continue with the opaque older cursor. A `resume` response asks the guest to complete the same window with one additional read before displaying it. Each page matches the store, source binding, cleanup generation and head. Conflicting or restarted reads reopen from the latest page.

## Closed-plan insights

Ready health advertises planInsights revision 1. The history route accepts source, plan, through and insights=1 for a closed plan. The response pins the identity and oldest proved revision, and returns reported span and blocked task time in milliseconds. Unknown values are null.

## Today (additive v2 read)

Ready health advertises `planToday` revision 1. Protocol and schema stay 2, and nothing is stored. A service without it answers 404, and a page that does not see it offers no Today.

Authenticated, body-free **GET `/v1/today`** accepts only `storeId`, `binding`, `source`, `start`, `end`, and either `cursor` or `known`. `start` and `end` are exact UTC instants in ISO form with milliseconds, `end` after `start` and at most 48 hours later. The service never guesses a time zone or a day. It reads only the verified bound source: another store, an unverified binding, another source or a cursor of another request is `409 conflict`. A malformed value is `400 invalid`.

`TodayWindow` in `shared/today.ts` holds the plans of that source which finished work in the range, closed in it, or have a task in progress or blocked now, in plan ID order:

- **Finished.** A task counts when its last step to done lies in the range, in revision order. It appears once, with the time of that report. `now` says whether it is still `done`, was reopened (`open`), was `skipped` or was `removed`; only `done` is in `finishedCount`. Tasks a plan was started with as done were recorded as done then. The recorded times decide, also where the computer's clock was set back: a finish with a time outside the range is not the range's, and one inside it is found wherever it stands in the history. `at` is null when the reports of the day could not all be read.
- **Closed.** `closed` is set when the closing that still holds lies in the range, including when the person cancelled the plan. An earlier closing that a reopening undid is not sent. An archived plan is sent only then, and a deleted plan never.
- **Working.** The report that last named the task gives `at`, `sessionId` and, for a direct report, `agent`. When a later restructuring could have set the state without naming the task, or no such report is within the last 200, `at` is null and only the plan's own `reportedAt` is known. `sessionId` is then the assigned or last reporting session.
- **Blocked** only says that the plan has such a task, so that a page can name the project of a [Needs you](#needs-you-inbox-revision-1-additive-v2-read) row. That read alone decides what waits for the person.

A window ends after 5,000 plans, 16 MiB of snapshots, 256 KiB of reply, or the first plan after 250 ms, whichever comes first, and `nextCursor` goes on. One plan reads at most 512 snapshots or 8 MiB for a day, looks at no more than its newest 5,000 reports for a later finish, and sends at most 100 finished and 50 working tasks within 96 KiB; `finishedMore` and `workingMore` count the rest. A report that names no task and keeps the structural revision, such as an assignment to a sub-agent, cannot have changed a task's state, so no snapshot is read for it. `coverage.complete` is true only at the end of a traversal without gaps. Gaps are `invalid-snapshot`, `oversized-snapshot`, `missing-revision`, `revision-bound` and, beyond 20,000 plans, `plan-bound`. `partial` marks the plan they belong to. `otherSources` says that plans of another source exist and are left out; nothing else about them is sent.

`stamp` changes when any plan of the source gets a report, or is archived, restored or deleted. A request with `known` set to the current stamp is answered with the identity and `unchanged: true` only. Windows are observations, not one atomic census: a page keeps the stamp of the first window, so a change during the traversal is read again on the next refresh.

## Plan timeline

Ready health advertises `planTimeline:1`. `GET /v1/plan-timeline` returns when each task of one plan was recorded in progress, blocked or in another state, revision by revision, and the sub-agent runs recorded beside it. It is an additive read: it writes nothing, creates no schema object and is never cached. A service without the flag answers 404, and a page without support never asks.

**Request.** `storeId`, `binding` (as on the other pinned reads), `source`, `plan`, `cleanupRev` and `revision`, the revision the reader shows; optional `from` (default `revision`) and `after` (default 1), with `after <= from <= revision`. A store, binding or cleanup mismatch, or a `revision` above the live one, is 409/conflict. A later live revision is not a conflict: stored revisions do not change. A missing or deleted plan is 404/not-found, an unknown field 404, a malformed value 400.

**Reply.** One reply walks from `from` down towards `after` and stops after 128 revisions, 8 MiB of snapshot text or about 256 KiB of output, whichever comes first, but never before its second revision. `oldest` is the last revision it looked at. `next` is the `from` of the next reply, or null once `after` was reached. Neighbouring replies share one revision, so a change between them is never lost.

- `reports`, newest first: `{revision, reportedAt, lifecycle, user?, assignedAt?}`. `user: true` is a cancellation by the reader and not an agent's report. `assignedAt` belongs to an automatic assignment and is the recorded time of the sub-agent call it was made for. The assignment itself is recorded when that call returns, which can be after the run. Such a revision is not a report of the coordinator and keeps the `reportedAt` of the report before it. A revision with `assignedAt` is therefore an automatic assignment, whatever the time is; a service from before the field was added leaves it out. A reader uses the time only where it is later than `reportedAt` and not later than the next report that is no automatic assignment, which may be on the page before. A revision between `oldest` and `from` that is not listed could not be used: it is missing, unreadable, larger than 4 MiB, or dated after the report that followed it. It never fails the read.
- `tasks`: `{id, title, spans}`, spans newest first as `[oldest, newest, status, assignee, reason?, needsYou?]`. A span joins consecutive listed revisions with the same facts and never crosses one that is not listed. A listed revision without a span means that the plan did not hold the task then. A task is left out only if every listed revision holds it in one state that is neither in progress nor blocked, or none holds it. Titles are cut at 200 characters. `reason` is the recorded blocker reason. `needsYou` is only ever `true`: these reports blocked the task on a `decision` or `review`, the plan's own session reported it, and that session is a top-level one, the rule of [Needs you](ui/needs-you.md). `reason` is then null if none was given.
- `rewired`: `[task, revision]` for a task whose prerequisites, its own or those of a group around it, changed inside this reply. The revision is the newest listed one that differs from the next one that holds the task. A task that `from` does not hold is listed at the newest revision that does, because this reply cannot tell. Later listed revisions have the prerequisites of `from`. Tasks that are left out of `tasks` are here too.
- `runs`, on the first reply only (`from` equal to `revision`): `{revision, partial, rows}` with at most 200 recorded runs, newest first, of the sessions this plan links and of those its main session started for this plan alone. `endedAt` is null when no end was recorded; `replaced` says that a later record of the session took its place. `partial` means that rows were left out or capture lost some. `runs` is null for an unverified source, without run records, or when the pinned revision cannot be read. `runs.revision` changes with any recorded run.

A reply that would be larger than the service may send has its titles, reasons and descriptions cut shorter, with spaces for control characters, never fewer entries.

The reply carries facts only. It has no duration, no total and no statement about the time between two reports; what a page may draw from it is a [reading rule](ui/document-history.md#timeline).
