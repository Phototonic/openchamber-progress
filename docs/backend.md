# Backend guide

How the companion plugin, the progress Store and the local service work, and the rules a change to
them must keep.

- [The contract guide](contracts.md) is the authority for wire shapes, limits, error codes and
  authority rules. This guide says which module owns what, and the rules inside that owner. Where a
  subject is covered there, this guide links to it instead of repeating it.
- "v2" means protocol 2 and schema 2. It is not the package version, which comes from
  `package.json` and `shared/release.ts`.
- `shared/progress.ts` holds the shared types. Announce a contract change before consumers use it.

| Working on | Read |
| --- | --- |
| Who may do what, module owners | [Components](#components-and-trust-boundaries) |
| Setup, migration, journals, writer slots | [Managed setup](#managed-setup) |
| Any code that opens a file | [Opening Store files](#opening-store-files) |
| Transactions, cleanup, captures, uploads, index | [Storage](#storage) |
| Reports, assignments, blockers, handoffs | [Reports](#reports-identity-and-attribution) |
| Read routes and their limits | [Read projections](#read-projections) |
| Sidebar marks, turn events | [Host services](#host-services) |
| OpenSpec reading and its command | [OpenSpec change reading](#openspec-change-reading) |
| Beads reading, its copies and its command | [Beads issue reading](#beads-issue-reading) |
| Hints, checklist, resume capsule | [Companion guidance](#companion-guidance) |
| Declared dispatches | [Declared delegation](#declared-delegation) |
| Sub-agent runs | [Sub-agent runs](#sub-agent-run-read-seam) |
| Large-plan fixture, package checks | [Fixtures and checks](#fixtures-and-checks) |

## Components and trust boundaries

| Part | Owns |
| --- | --- |
| `plugin/index.ts` | The one report tool (`codemode:false`) and the two inline skills. Takes caller IDs and agent from the invocation, and refreshes session, location, project and parent from the host on each call. Ancestry is at most 32 hops; a cycle or an error stays unknown. It never reads activity or messages |
| `plugin/guidance.ts` | Every word an agent is given about reporting: the section, the tool description and the two skills. `scripts/guidance.ts` writes `plugin/SKILL.md` from it |
| `plugin/activation.ts` | Advisory guidance, hints and the resume capsule |
| `plugin/delegation.ts`, `plugin/subagent-runs.ts` | Dispatch hooks, declared delegation and run observations |
| `plugin/document.ts` | Reading the bound plan document |
| `shared/store.ts` (`Store`) | The one entry to every change, count, assignment and lifecycle check, revision, receipt, capture and the recording switch |
| `service/server.ts` | Fixed loopback routes behind the host's bearer |
| `service/setup-controller.ts` | Setup. It passes only validated product operations to `setup/lifecycle.ts` |

- The service never exposes project files, a shell, SQL or a general fetch. The one exception is the
  four fixed OpenSpec read routes. (The two Beads routes return issue facts and never a file.) The command route's own bounded reads outside the `openspec`
  folder (a package manifest, the head of a script or program, a worktree's `.git` file) are never
  returned.
- The service has read-only OpenCode access. That gives it no plugin inventory and no RPC authority.
- The panel ID stays `agent-progress-probe`, because hosts open that surface by name. The companion
  ID is `agent-progress`, and its skill IDs are `agent-progress` and `agent-progress-coordination`.
- The runtime starts no process except while answering an OpenSpec read or a Beads read. See [Processes](#processes).
- Capture and service need the same host, account and local files. Cross-host, container and network
  file system use is not supported.

### Document capture

- `plugin/document.ts` asks for the caller's read permission on both the requested and the canonical
  path before it opens anything. The SDK gives permission, not an atomic read, so our own checks on
  the opened file are the boundary.
- It opens without following links and without blocking, proves which file was opened before it reads
  a byte, and compares inode, times and size again afterwards. A changed link target needs a new
  bind. Text must be UTF-8 and at most 262,144 bytes.
- Capture works on Linux and native Windows. Other systems answer `unavailable` before reading.
- The read happens outside the write transaction. The Store checks the revision and source binding
  again inside it, so a capture cannot attach to a plan that changed meanwhile.
- A failed document read still commits an otherwise valid report, with a diagnostic. The last good
  bytes, hash and capture ID stay.
- An unchanged hash reuses the stored bytes and only updates `checkedAt`. Stored captures never
  change; only deleting the plan removes them.
- Source paths are absolute and are never rewritten when a session moves. A moved document needs an
  explicit new bind.
- Between reports the live file is always "not rechecked". Never call it stale or stuck because of
  age. Show the last successful capture time and the last check time as two facts. The Markdown is
  not parsed; a changed, unconfirmed document sets `checklistSynchronized=false`.

## Managed setup

The host delivers `build/companion` after it approves the plugin. That approval does not choose
data. [The contract](contracts.md#managed-delivery-revision-1) has the wire shapes, error codes and
states; [managed steps](../setup/managed-steps.md) has step order, digests and recovery;
[Setup](setup.md) is the guide for users.

### Selection and admission

- Service and companion find the selection through `shared/managed-binding.ts` only, in the private,
  marked `agent-progress-managed` folder under the canonical OpenCode data root. An invalid explicit
  XDG value or unsafe private state is refused. Environment overrides, files beside the package and
  old selectors are never a fallback.
- Reading and dormant loading create nothing. Only confirmed configuration saves a selection.
- A dormant companion tries again only at a natural context or report boundary. There is no timer,
  watcher or probe. Simultaneous attempts are joined.
- A running companion pins its verified identity. A changed selection retires it; it never moves to
  another Store. Disposal removes authority at once, before teardown is awaited, and held work checks
  authority again after every wait and before any write.
- Every real Setup or Store operation makes the full checks afresh: descriptor pin, canonical path,
  links, hard links, schema, and owner and mode on Linux and macOS. Windows starts no process for
  this and relies on the profile's default permissions. No verdict is kept between operations, not
  even for a short time.

### Health and expectations

- `/health` returns the last admission result (`starting`, `unconfigured`, `ready` or `refused`) with
  fixed diagnostics. It searches nothing, opens no Store and inspects no old installation. Unknown is
  never ready. A failed configured service still answers 200, with readiness false.
- No admission runs in the background. The interface asks for Setup and then reads health again. A
  successful Setup read updates the health snapshot, not a reusable Store handle.
- The sidebar mark reader changes neither health nor the package expectation.
- The service writes the expected package bytes, version and binding fingerprints once per admitted
  package generation, as private metadata beside the Store, never on each GET. A failed write leaves
  it unknown: not permission, and not a retry loop. Only the first ordinary data admission or a
  confirmed setup step may write it, holding the shared writer slot.
- The companion records the release it really loaded, and only after its hooks are registered. Unknown,
  not observed, matching and different are four separate answers. A mismatch only warns. These
  fingerprints are observations: they are not a publisher signature and do not prove what code is
  running. How the host installs, unpacks and updates the package stays the host's responsibility.
- Configured setup keeps its roots and descriptor when the Store cannot be read. It answers
  `captureEnabled: null` with a fixed diagnostic, never "not configured". It invents no progress and
  gives no reporting identity.
- Status may show the real recording setting of a checked target that is not selected yet, read-only.
  That does not make Setup configured, verified or ready, and gives no reporting identity. A failed
  read leaves the setting unknown.
- Fixed platform and binding refusals keep their own codes. They are never reduced to `storage`.

### Setup workers

Managed steps, ordinary Setup reads and capture requests run in short-lived workers
(`service/request-worker.ts`), so health stays quick. The worker entry cannot start the normal
service.

- A worker has 17 seconds of work; the supervisor answers after 18. A deadline answer does not end
  the worker or free the busy state. The writer slot is held until the worker exits. A crashed worker
  is an uncertain effect that must be observed again, never a rollback.
- Only identical, payload-free status requests in the same context share a run. Sharing neither shares
  nor renews consent.
- One action at a time may wait up to 2 seconds (`STATUS_WAIT_MS`) for a running status read to finish.
  The wait counts against the action's own budget. The package, the pinned selection and the busy state
  are read after the wait, and the worker checks everything as usual. All other overlap is refused at
  once: a second action while one waits, anything while an action runs, and an action whose wait ran
  out. A refused action never starts later.
- A step needs 2.5 seconds left (`STEP_HEADROOM_MS`) before it publishes an intent, and again right
  before it creates a folder, a database or the managed folder. Otherwise it refuses, and the target
  stays absent and can be tried again.
- A non-null `error` overrides the disposition, even on a replay. It is never a 200 success.
- A Setup request without an HTTP status failed in transport. That is not a refusal by Setup.
- An unexpected failure before an intent is published is a storage failure. After publication the
  result is uncertain, and must not be described as rolled back.
- When publishing an intent fails, the journal is read back if time allows, because the rename may
  already have succeeded.
- Work under a request budget or held writer slots is synchronous. A callback that returns a promise is
  refused, because the budget and slots would end before its work does.
- Registering a source or publishing a binding never restarts the service or replaces its listener.
- `lastAction` keeps one stage and one fixed code in memory. Any later successful managed action
  clears it. It holds no raw message, is not saved and gives no recovery authority. A first failure is
  not hidden by a later clean-up failure. A failure to settle the journal is reported, not hidden by the
  failed effect before it.
- The field `securitySpawns` stays on the wire and is always 0. No Setup step starts a process.

### Reviews, journals and steps

- Inspection is read-only and split into bounded requests. It creates no managed metadata, changes no
  recording setting and opens no new Store. Only a complete review can be confirmed. Unknown capture
  stays unknown; it is never guessed.
- Inspection claims pass between workers through the supervisor only, never through caller fields.
  They expire with a new inspection, a restart, or a changed environment or package. They are not
  consent and are never proof: each change checks everything again. Claims, routing keys, the review
  nonce and the descriptor digest never appear in a public reply.
- Each step publishes a running intent, performs one effect, verifies it and settles one sequence
  number. A failure keeps the intent. No failure path puts recording back or restores the old
  installation.
- `begin` performs `prepare` only. After a restart, a retry is matched against the saved receipt. A
  changed request cannot replace the operation. A marker without a journal needs an explicit retry;
  an unmarked folder is refused.
- Pause and abandon keep the intent. A reviewed resume adds the old intent to a history that is never
  rewritten, and allows one later capture intent. An uncertain effect after that needs a new review.
- Expectation is saved before source registration and before recording is turned off. Publishing a
  binding never overwrites a different selection. Enabling needs proven removal, expectation and
  selection. `reconcile` checks completion and does not require recording to still be on.
- Two journal families exist in `migration.json`: format 2 for migration and format 3 for fresh setup.
  Neither parser accepts the other. Unsupported state, foreign scope, hard links, left-over
  publication files and old locks are refused, never treated as "no journal".
- Status is a bounded projection. It never continues work, uses up a review or repairs anything. A
  request for another operation answers `not-found`.
- The one repair is the first journal checkpoint left with its staging link: only an explicit
  matching step may settle it, holding both writer slots.
- Fresh setup creates the database exclusively, with schema 2, the receipt index, the reviewed Store
  ID and recording off, in one transaction. Folder creation and source registration are separate
  steps. Folders without a checkpoint and partial files are kept and refused, never adopted.
- Removing an old installation removes one listed file per step, manifest last. It checks the whole
  remaining set, the retained releases, the Store and that recording is off each time. A missing file
  is accepted only where that operation already removed it. Payloads and history stay.
- `record-removal` checks again between removing the empty folder and adding its history line. It
  accepts only its own exact line in the same file. That line carries the time saved in the intent, never
  a new retry time. A replaced file, a duplicate or a partial line is
  refused without repair.
- The old migrate route always answers 409 `managed-action-required`. On Windows the old inspect and
  configure routes do the same before reading the body. Clients have no fallback to them.

### Writer slots

Setup writers take loopback ports as locks (`service/writer-fence.ts`): one for the data root and one
for each Store root.

- The key is `scope:` or `store:` plus the canonical path (lower case on Windows). The port is 25000
  plus the first four bytes of its SHA-256, modulo 4000, moving past a fixed list of ports in
  `shared/platform.ts` that common programs use. The range stays below the usual client port ranges.
- Ports are sorted, taken without waiting and released together. A port in use is
  `managed-step-port-busy`: the service starts no worker, does not say who holds the port and never
  connects to it. Any other failure is `managed-step-unsettled`. Neither is a success or a rollback.
- The key path is for coordination only. It never makes an unsafe alias acceptable.
- A slot does not prove that an effect was saved, and it is not a lease. Every effect compares the
  real Store root with the held slots and refuses if they differ. Saved hints only choose slots.
- Every HTTP writer uses the slots, ordinary enable and disable included. Enabling refuses an
  unfinished migration. Turning recording off checks the selected Store only, and works even when the
  old installation cannot be inspected.

### Changed device numbers

New reviews can save private volume evidence in the journal digest, on Linux btrfs only: file system
ID, subvolume ID and the backing disk or partition.

- Only a saved-to-live comparison may accept a new device number, and only with a fresh match for
  that exact path and every other check passing. Live-to-live and saved-to-saved stay exact.
- A nested subvolume gets no proof from its parent. Loop devices, several devices and unclear mounts
  get no evidence. A snapshot or a copy on another disk is refused. An image restored in place on the
  same disk area is not detected.
- Missing or different saved evidence is refused even if the device number matches. It leaves the
  intent and sequence as they were, so the retry still works when the storage is back.
- The reader starts no process, opens no raw device and publishes no hardware identifiers.
- Completed fresh setup may be shown as complete without the device number. That is for status only
  and never permits an effect.
- A code rollback keeps all state. Never rewrite or convert a journal. See
  [Setup recovery](setup.md#continuing-unfinished-setup-after-a-device-number-changes).

### Old companion installations

`setup/lifecycle.ts` keeps the standalone install, update and removal used by old installations and by
tests. The managed service never uses it to configure. The rules are in
[the contract](contracts.md#legacy-setupcontrol-compatibility). In short: a version label alone never
means "current"; a changed package waits for a matching load; suggested folders come only from HOME
and XDG values, are never treated as verified, and reading them opens no file.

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
- A process killed in the middle of a commit leaves its rollback journal. A writable connection applies
  it on its first read; a read-only one fails with `storage`. The service's data requests and the
  companion open the Store writable. A Setup read of a configured Store that has a journal beside it
  makes one such open first, because a panel asks for data only after Setup has answered.
- Never delete, move or copy the database without its `-journal` file.
- Code that reads a file chosen by a request (document capture, OpenSpec reading)
  refuses the name of a Store file (`isStoreFile`) before opening it. The Beads finder opens fixed names
  only, none of them a Store file's, and the Beads copy only creates new files, with an exclusive create.

`tests/backend/store-lock-safety.test.ts` checks the locks from a second process
and lists the source files that may open files at all.

## Storage

Schema 2, prepared statements, foreign keys and checks, SQLite's rollback journal and a one-second
busy timeout. Callers import `shared/store.ts` only. The work behind it is split by job:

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

- A change runs in `BEGIN IMMEDIATE`. It checks recording and revision again, validates the whole
  batch, and writes state, history, attribution, capture and receipt before `COMMIT`. The receipt is
  returned only after the commit.
- No wait, file or network work happens inside a transaction.
- The same caller, operation ID and input returns the first receipt. Changed input under the same ID
  is refused. A stale revision returns the current one. Nothing is retried, overwritten or pruned
  automatically.
- A projection that queries the connection itself uses `Store.read`: one plain read transaction with
  no version check and no error mapping, so each projection keeps its own. It never nests; inside
  another transaction it fails and leaves that transaction open.
- Store and source UUIDs are permanent. A foreign Store or a future schema is refused, never reset or
  migrated. Corrupt or unsupported files are reported and kept.
- Store folders are private (0700), and files are 0600, on Linux and macOS.
- Hashes that identify an operation use one canonical JSON form, so the order of keys never makes a
  retry look different.
- A stored plan may be larger than the 1 MiB reply limit. That limit is about replies, not storage.
- Reads add no schema, receipt, checkpoint, cache or file access unless their own section says so.

### Brief Store contention

- The guest may retry an ordinary list or detail read once after `503 {"error":"busy"}`, inside the
  same time budget and only while that reading is still current. Pages and revision restarts share the
  one retry. If a newer poll is already queued, that poll is the retry. A second busy is a failure
  with **Try again**, not an empty result.
- The companion may retry only the Store detail call of `op:read`, outside the failed transaction,
  within the first budget and after it checks the binding again.
- A companion that starts while the Store is locked undoes that start and stays dormant; it is not
  retired. The next report tries again once, and so does a context boundary at least five seconds after
  the last refusal. Reports until then answer `busy`. No timer runs.
- If a late start cannot open the Store for another reason, for example too many open files or an
  unmounted folder, it also stays dormant and the next report tries again. A failure other than a lock
  after the Store is open is final.
- Health, Setup, writer slots, transport failures, clean-up and every change are never retried.
- A remaining `busy` is not a receipt and not a sign of lost data. Read current progress first. Send
  unchanged input again with the same operation ID, or changed input with a new ID and revision.

### Staged uploads

A commit needs every chunk staged at the plan's current revision, so older chunks are dead. Each
accepted report deletes its own plan's dead chunks (a commit's own included) and looks at no more
than 32 others, from a random place in the table. Chunks at the current revision stay.

Chunks carry no time. An upload whose plan was never created goes once the first report accepted
after its last stage receipt is 30 days old. Stage and delegation receipts name a revision they did
not create and do not count. The lookup is bounded; without an answer the upload stays. There is no
timer, no work on reads and no schema change. See `shared/staged-uploads.ts`.

### Receipt lookup index

`receipts_source_oid ON receipts(source, oid)` is an ordinary index that narrows the replay lookup of
a combined handoff. It changes no receipt, hash, authority, protocol or schema.

- Store creation installs it in the creation transaction. Companion activation installs it in the
  same `BEGIN IMMEDIATE` transaction as the run storage; a failure rolls back both.
- Ordinary opens check an existing index and accept a missing one. Read-only opens, service reads and
  Setup inspection never install or repair it.
- The name must belong to an ordinary, non-partial index on exactly `source`, then `oid`, ascending,
  with BINARY collation. Anything else under that name is refused as `schema`, without repair.
- Releases from 1.3.0 on work with or without it. A downgrade keeps it.

### Plan cleanup

[The contract](contracts.md#closed-plan-cleanup-additive-contract) has routes, replies and rollback
limits. `shared/cleanup.ts` extends the same Store.

- The first explicit clean-up checks read-only, then takes a verified private `VACUUM INTO` copy
  outside the write transaction. Under `BEGIN IMMEDIATE` it checks eligibility, Store, key, progress
  revision and cleanup generation again before it changes anything. No GET, start or report installs
  the extension.
- A failed copy or start never restores or resets data by itself. A race can leave a private recovery
  file. The copy uses the platform's privacy checks before and after its content is written. On
  Windows it inherits the folder's permissions; ACLs are never read or repaired, and a hard-linked
  source is refused.
- Archive and restore write only separate cleanup metadata. Archiving active work also retires its
  waiting delegation in the same transaction, without rewriting receipts. Restore does not bring that
  authority back. Runs belong to sessions and stay.
- Delete removes the plan's rows in foreign-key order and keeps a small record that blocks replay and
  reuse of the ID. Guards on every insert and update also stop older writers that already have the
  Store open. Cleanup is checked before receipt replay.
- An unknown or inconsistent extension is refused, not repaired. Rollback keeps guards and records.
  A 1.5.0 service cannot restore an archived in-progress plan, so restore it before rolling back.
- Source files and other records are never deleted. This is not secure erasure: free pages, journals,
  copies and snapshots may keep content.
- Archived directory filters treat Windows separators and drive letters as equal, but never fold the
  case of folder names or probe a path.

### Storage care

[The contract](contracts.md#storage-care-storagecare1) has the routes. `service/compact-store.ts`
compacts, `service/storage-care.ts` supervises it and lists backups. The size comes from `lstat` and
three page counters in the file header; no table is read.

**Method: SQLite's `VACUUM` in place.** SQLite builds the compact copy in its temporary folder and
writes it back as one transaction under the ordinary rollback journal. The alternative, `VACUUM INTO`
a new file and renaming it over the Store, was rejected: a companion keeps its connection open and
would go on writing to the unlinked old file, so its reports would be lost; Windows refuses the
rename while anyone has the file open; and Setup's journal and the cached connections identify the
Store by its file object.

| The process or machine stops | What is left | Next open |
| --- | --- | --- |
| while checking or building the copy | the Store, untouched | nothing to do |
| while pages are written back | the Store and its complete journal | SQLite rolls back to the state before |
| after the journal is deleted | the compacted Store, perhaps still at its old length | nothing to do; the next compaction trims it |

- `synchronous=EXTRA` also syncs the folder after the journal is deleted, so a power cut cannot bring
  the journal back. The journal is synced before the first page is overwritten.
- The order is: writer slots, the Store fence, Store identity, journal mode, `integrity_check` and
  `foreign_key_check`, free space, and `VACUUM` last. Everything before it only reads. A journal mode
  other than `delete` is refused, because this analysis does not cover it.
- `VACUUM` can report an error after its commit, for example when the folder cannot be synced. After any
  error except a lock, a new connection compares the schema version, which a committed `VACUUM` raises,
  and the free pages. The result is `done`, a refusal with nothing changed, or `unknown`. A worker that
  dies during the rewrite is `unknown` too.
- Once something was done, the reply no longer fails: if the Store cannot be read again, it is the last
  reading with the new sizes, or the last list without the removed backups.
- Free space must cover the used pages in the Store's folder and in SQLite's temporary folder, twice
  when both are one volume, plus 64 MiB. SQLite itself also undoes a rewrite that fills the disk.
- It waits up to five seconds for the lock. A companion's report waits one second. SQLite has no queue.
- It runs in a worker thread, so health stays quick. The service holds the writer slots until the
  worker exits and answers `busy` without opening the Store while pages are rewritten. Setup status
  waits up to five seconds for the end and then answers `busy`, without touching health.
- A polite stop lets a rewrite in flight finish, because the process cannot exit before SQLite returns.
  That can take longer than the service's own four seconds, and OpenChamber kills a service five seconds
  after asking it to stop. A long rewrite can therefore end at any point: that is the table above. The
  next service starts at `idle`, and an open Setup says that the result is not known.
- `VACUUM` may renumber the rows of a table that has neither an integer key nor an index, and several
  reads order by row number. Every table has one of the two; a test keeps it so. Row numbers, reading
  order and open paging cursors are part of the before-and-after test.
- Sub-agent run events refused during the lock count as a run gap, as for any other lock.

## Reports, identity and attribution

- A source is one confirmed config and data scope, not a process, port, title or project path. The
  descriptor pins the Store ID, protocol and schema. An unsupported database or config override fails
  the binding; nothing is guessed.
- `sourceBinding.verified` is separate from host coverage. Opening a session needs the matching
  verified source and a session listed by the *current* host. Other sources stay readable. Cached
  replies are dropped when the host changes.
- Only tasks count. Skipped tasks are counted apart; groups and contributions never add to a total.
- A child needs an explicit link from the coordinator and verified ancestry, and may change only its
  assigned tasks. A parent relay names both the reporter and the attributed child. An unknown child
  may start its own plan; it is never merged silently.
- Structure, delegation and finish belong to the coordinator. Late writes to a closed plan are
  refused. A plan can finish successfully only with at least one task that is not skipped and none
  left. Cancel and fail keep unfinished work. Reopening is explicit.
- Moving a session keeps the plan, its history and the document path.

### Finish, cancel and blockers

- `finish` with `changes` goes through the ordinary change path in one transaction and one revision.
  A refusal applies neither part. See
  [atomic coordinator finish](contracts.md#atomic-coordinator-finish).
- User cancel uses `Store.cancelPlan`, not the report path. It opens no document and writes no session
  contribution. The server writes the actor. It clears current blockers but not task statuses. It
  shares receipt keys with agent reports but uses its own hash. A replay never cancels a reopened plan
  again. See [the contract](contracts.md#quiet-plans-and-user-cancellation-additive-revision-1).
- Blocker details are extra JSON in schema 2 snapshots. `Store.apply` checks inherited details against
  the previous revision before it keeps them, and marks kept or new details with the new revision.
  Details from an older writer are never certified again; they must be reported again. Raw `Store.get`
  is not a safe public view; `Store.detail` and the interface adapter both check the marker. See
  [the contract](contracts.md#reported-blockers-revision-1-frozen-additive-v2-contract).

### Handoffs from assigned children

- A child gets its short assigned-task brief only after its dispatch is bound and it really has the
  report tool. Binding happens in the after hook, so a first run can end before the brief arrives.
  Nothing prepares, resumes or reports in its place.
- A handoff with `taskUpdate` commits the claim, the task change and the receipt together, or none of
  them. A bare handoff is a claim only. Its replay can never turn into a task change.
- An explicitly linked child can report from another folder, worktree or project when ancestry and
  assignment are verified. The other checks stay as strict. See
  [the contract](contracts.md#optional-authored-child-handoff).

## Read projections

Rules shared by the reads below:

- Each reply comes from one read transaction and is pinned to Store, binding, plan, revision and
  cleanup generation. A mismatch is a conflict. Never merge replies from two revisions.
- SQL measures the size of stored text before the text reaches JavaScript. An oversized or invalid
  record is an explicit gap or a fixed failure, never a shorter result presented as whole.
- Limits stop work before filters apply, so excluded rows cannot cause an unbounded scan.
- An unknown or partial answer is said to be so. It is never zero, empty or "unchanged".
- No projection keeps a Store handle, server cursor or cache, or runs in the background.

### Plan lists by directory

A plan matches by its own directory, or by the recorded directory of its coordinator, a linked session
or a session with a contribution, always inside the plan's source. The filter starts from each plan's
own sessions and looks each one up by primary key. It must not start from the sessions in the
directory: that costs plans × sessions × contributions on a query that every open view repeats.
`tests/backend/plan-directory-filter.test.ts` checks the query plan, not the time.

### Search

`shared/plan-task-search.ts` walks the `(source,id)` primary key one plan at a time. There is no
`OFFSET`, full count, text index or scan of source folders. Limits, counts and coverage are in
[the contract](contracts.md#plantask-search-revision-1-frozen-additive-v2-read-contract).

- Session membership uses the creator and current links first, then bounded contribution windows. An
  unfinished check goes on in the cursor; it never becomes "no match".
- Corrupt keys or cleanup data fail closed; a corrupt snapshot is a gap.
- The freshness read is point lookups for at most 50 keys, with no detail or history.

### Mentions and summaries

`service/mentions.ts` ranks and assembles; `shared/summary.ts` writes the text for previews, mentions
and session actions. The server never imports interface code. Resolving reads complete current detail
only: a missing, archived, deleted or incomplete plan is refused. A revision without a contribution is
accepted only for the fixed user-cancel marker; any other gap refuses. Links to other plans are read
last, under the same pins, never taken from an earlier page. Project locality comes only
from clear directory records in the verified source. Limits are in
[the contract](contracts.md#plan-composer-handoff-revision-1).

### Document comparison

`shared/document-captures.ts` finds captures and `shared/document-comparison.ts` compares two of them.
The captures table has no source or plan index, so discovery scans bounded windows of descending IDs
and returns a continuation instead of claiming a full scan. The pinned plan revision keeps out newer
captures even when SQLite reuses an ID. Neither route opens the source file. See
[the contract](contracts.md#recorded-document-comparison-additive-revision-1).

### Change digests

`Store.changeDigest` checks the pinned target before any history. It then walks back one revision at a
time and compares only valid neighbours. It never bridges a gap to the baseline. At most 128 snapshots
plus one baseline share 8 MiB; the reply keeps the 50 most recently highlighted tasks with four
references each, and 256 KiB. Dropped tasks are marked, not counted. The list poll does no digest work.
See [the contract](contracts.md#plan-change-digests-frozen-additive-read-contract).

### Timing and durations

- `service/task-timing.ts` (working) and `service/blocked-timing.ts` (blocked) each scan at most 128
  snapshots and 8 MiB per detail read, for all tasks together, never per task. The current snapshot
  must agree with the detail reply. A capped but valid history gives a lower bound; a gap, a future or
  reversed time gives unknown, never zero.
- `reportedDurations=1` is accepted on the first detail page only. It reuses the blocked walk; there
  is no third scan. Plan time runs from the first to the last report and stops at the last active
  report before a user cancel. A later reopen extends it from the original first report; an automatic
  binding does not move its end. Task time runs from the first working report of the finished attempt to
  done, waits included. An earlier done or skipped, a removal, a change of kind or a closed plan ends the
  attempt before it. A problem found later does not cancel a duration already proved. If the
  addition would push the reply over 1 MiB, it is left out.
- These figures are reported time, never model activity. A cache was rejected: it would need its own
  identity and retention rules for a scan that is already bounded.
- See the contract for [working](contracts.md#optional-reported-working-timing),
  [blocked](contracts.md#separate-reported-blocked-timing) and
  [finished](contracts.md#reported-durations-revision-1-additive-v2-detail-read) time.

### Needs you

`service/needs-you.ts` reads the blocked tasks of visible active plans across the source. It rides on
the first list or freshness page when asked, and list filters never narrow it.

- The wire groups split by category only. Who needs you is decided by the shared `isNeedsYou` rule: a
  current decision or review, reported by a main session that has a recorded, explicitly empty parent.
  A sub-agent's report, a sub-agent's own plan and an unknown parent stay in the blocked list, not in
  Needs you.
- `Store.mainSessionKind` supplies that fact from one recorded lookup per plan. It asks no live host.
- Count-only reads scan no history. Timing for shown rows shares one budget.
- One window reads at most 256 open plans and 8 MiB of them. Closed plans use no place; at most 4,096
  of them, or 256 MiB, are passed over per window. The limit is a count because a time limit would move
  the cursor between two equal reads and restart the list.
- See [the contract](contracts.md#needs-you-inbox-revision-1-additive-v2-read).

### Today

`service/today.ts` answers what one day finished and what is in progress now, across the bound source.

- Neither plans nor revisions have an index by time. The contribution at a plan's head gives the time of
  its last report without parsing a snapshot, so only plans that reported since the day began, or that
  have a task in progress or blocked, are read.
- The computer's clock can be set back, so the last time does not bound the earlier ones. The report times
  of each plan are looked at once per service run, then only the new ones, to know the latest of them and
  whether they only go forward.
- The first and last revision of the day are found by halving, or by looking at every time of a plan whose
  times went back. The state before the day and the last
  state inside it are compared first, so the finished tasks are right even when the walk between them,
  which gives their times, is cut.
- Worked-out plans of the last four days asked for are kept in memory and used only for the same plan
  revision, cleanup generation and archive state. A refresh after one report therefore reads one plan.
- See [the contract](contracts.md#today-additive-v2-read).

### Plan timeline

`service/plan-timeline.ts` walks a plan's stored revisions newest to oldest and joins equal task states
into spans. SQLite measures each snapshot before it is loaded, so one reply never holds more than
8 MiB of snapshot text. The runs beside it come from `timelineRuns` in `shared/run-read.ts`. See
[the contract](contracts.md#plan-timeline).

### Plan graph, relations and child plans

- `Store.planGraph` returns the whole recorded graph or fails. It never returns a part of it. See
  [the contract](contracts.md#plan-graph-revision-1-additive-v2-read).
- `shared/plan-relation-store.ts` owns the `plan_relation_*` tables. The first `relate` write installs
  them with its own revision and receipt; opening, health and reads never do.
- Triggers keep both ends honest even under an older writer. Losing a local task removes its outgoing
  links. Losing a target retires the link but keeps the dependent's wait. A later task with the same
  ID never reconnects. An archived target is unavailable until restored. The relation
  tables keep no title or snapshot of a deleted plan.
- Nothing passes between plans: no status, cleanup, write or authority.
- One read handles at most 128 edges per direction and shares 32 snapshots, 8 MiB and 4,096 visits. A
  limit or an invalid graph makes coverage partial and stops claims that a task is ready.
- A child plan must have no children of its own, whichever link came first. Archiving keeps the link;
  deleting the child or converting the parent task clears it. List summaries read at most 32 distinct
  children per parent, and one page shares the snapshot budget.
- During a search, relation facts for the selected plan travel on the freshness reply. There is no
  extra request. See
  [the contract](contracts.md#cross-plan-prerequisites-planrelations1).

### History, activity, task reports and insights

- Activity reads at most 20 consecutive revisions, joined to their contributions. The time comes from
  the contribution, or from the snapshot for a user cancel or a missing contribution. A missing
  contribution is not a cancellation. A gap or mismatch refuses the window. Ordinary history keeps its
  own path. See [the contract](contracts.md#plan-activity-additive-revision-1).
- Task report history walks back from the current revision, at most 20 revisions and 8 MiB a page. It
  uses the neighbouring snapshot to prove the oldest change. When two neighbours do not fit together,
  the guest follows one signed continuation before it shows the page. A task's absence or change of
  kind ends its history. Only a validated contribution that names the task gives a reporter; only a
  blocker detail of that revision gives a reason. Continuations are signed for Store, binding, cleanup,
  source, plan, task and head revision. After a service restart, start again from the latest page.
- Closed-plan Insights reads at most 128 snapshots and 8 MiB. Between two neighbours, each task that
  was blocked at the start of an active interval adds that interval once. A user cancel adds no time.
  A missing snapshot or a clock that does not move forward ends coverage. The plan span needs coverage
  back to revision one; one snapshot cannot prove blocked time.
- The first discovery report creates its own table and triggers in the report transaction. Removing
  either task, or turning it into a group, retires the link, also under an older writer. Reads never
  create the table.

### Waiting delegation

`service/delegation-view.ts` reads declaration receipts and live intents and writes nothing. Missing
older storage is "unavailable" and is never installed by a read. It reads at most 128 receipts of
16 KiB each.

- Partial, damaged or over-budget proof cannot show that something waits, or that nothing does.
- A later link or binding that covers every declared task clears the note without rewriting the
  receipt. Partial cover keeps it. Unlinking brings it back. A newer declaration replaces an older
  refusal. Labelled declarations follow the same rules per label.
- Its token changes with recovery, so guests drop old notes even when the plan revision is the same.
- See [the contract](contracts.md#waiting-delegation-projection-additive-v2-read).

### Request limits

[The contract](contracts.md#adopted-bounds--compatibility) lists the shared limits. In addition:

- Titles are at most 256 characters for a plan and 512 for an item; IDs 80. A task has at most 16
  prerequisites, a plan at most 64 child links. A document page is 16,384 Unicode code points.
- HTTP headers and requests time out after 5 seconds.
- The service answers `Connection: close` when it refuses before reading the whole body. It does not
  wait for a large upload to end, so a client that is still sending can see a reset instead of the
  413, mostly on Windows. A validation error after the body was read does not close the connection.
- Unknown GET routes are refused before the Store is admitted, so an old call such as
  `/v1/extension-update` gets an ordinary 404 and has no effect.
- Report size targets (250 and 100 tokens) are estimates for tuning, not limits. No extra model call
  is made.

## Host services

### Session plan marks Store projection

[The contract](contracts.md#host-sidebar-marks) says which plan wins and what a mark may say.
`projectSessionPlanMarks` works out the wanted marks in one short read transaction; one publisher in
the service sends them.

- The result is the full wanted state, not a patch. Its scope pins Store, source and binding
  generation. An unverified binding has no scope. A read error is an error: it never looks like a
  deleted plan, never allows a write and never counts as an empty library.
- A plan can win only for its recorded, verified owner in the same source, when it is visible, active
  and reported less than seven days ago. Winners rank by urgency, then newest report, then session and
  plan ID. Counts leave out groups and skipped tasks and never add plans together.
- It admits at most 512 candidates and 8 MiB, and gives at most 200 targets. If the candidate limit
  overflows, no owner can be proved complete. An oversized snapshot suppresses only its own owner. Both
  write a fixed reason to the log, with no stored text or identity.
- The publisher uses its own read-only connection. One check a second, which never keeps the process
  alive, compares the selection and SQLite's `data_version`. It projects again on wake, on a change,
  when a known winner becomes quiet, or after 30 seconds. It holds no transaction between checks.
- Before each reuse and each callback it repeats the full file admission: folder, database and present
  sidecars keep type, privacy and single link. The header is read through a separate short SQLite
  connection, because a cached page can hide a changed header (see
  [Opening Store files](#opening-store-files)). A refusal holds back writes; it does not mean plans are
  gone. A sidecar that disappears between checks is fine only after its exact path is checked again.
  Required files get no such exception.
- A replaced folder, database or selection starts a new binding generation, and the new Store passes full
  admission first. A refusal closes the connection.
- A changed fence stops a batch before its next write. Obsolete marks are cleared before new ones are
  written; replacing a winner in the same scope needs no clear. An unchanged mark costs no call. Writes
  are serial, at most 60 a minute, and unclear transport failures count. After such a failure the target
  may still hold a mark, so it is written or cleared again.
- A refusal for rate or space waits and is not treated as written. An ended token stops the publisher.
  There is no saved queue, schedule, keep-alive or write at shutdown.
- The service cannot read the device language, so the text is English. It reads and uploads no
  preference.

### Turn observations

The host sends approved, metadata-only turn events, also when no view is open. It decides what counts
as a finished turn. A finished turn is not the end of a session, and a stopped turn sends no finish.
The host queues at most 200 deliveries and does not repeat lost ones, so silence is not a fact about
progress. [The contract](contracts.md#turn-observation-additive-v2-read) has the fields and rules.

- A match needs a verified source, recording on and a valid recording-generation proof. The recorded
  session must match the event's session, directory and parent; the same values under a second source
  make it ambiguous. The commit and the last report must both be older than the host's event time.
- For the main session, only unassigned working tasks last marked by the coordinator count. For a
  child, only tasks in its verified link and assignment count.
- One event reads at most 64 open plans, 1 MiB each and 8 MiB together, and counts a whole plan or
  leaves it out. Closed plans use no place; passing over them may take at most 100 ms.
- One private cache file of at most 512 KiB holds at most 256 plans, 256 sessions and 256 event IDs,
  for this Store, binding and recording generation. It is replaced as a whole. It stores no raw path,
  resource, reply or error text. Eviction moves a cutoff, so an old event cannot restore retired
  evidence.
- An event ID counts once. A stale or conflicting event cannot bring back a cleared note, and two events of
  one session at the same time clear it.
- A damaged or missing cache never blocks a plan read. Neither the event nor its clearing changes the
  Store, history, receipts or report times.

## OpenSpec change reading

The service can read the OpenSpec changes of one directory that a request names. Apart from the
[Beads routes](#beads-issue-reading), no other route opens a directory named by a guest, so it has its
own boundary. Wire shapes, bounds, codes,
confinement and command rules are in
[the contract](contracts.md#openspec-change-reading-additive-v2-read-revision-1). This section says who
owns what.

| Component | Owns | Does not |
| --- | --- | --- |
| `service/openspec-root.ts`, the **confined reader** | Checking the named directory, requiring a real `openspec` folder directly inside it, every read, listing and walk below it, the bounded no-link reads outside a root, root tokens, and when a folder was last changed. The only code that opens a file for reading | Accept an absolute path or `..`; follow a link; return a canonical path outside `ConfinedRoot.facts` |
| `service/openspec-files.ts`, the **file route** | The default schema's rules, the order and pages of a list, archived changes, documents, the task and heading parser | Import a file-system or process module (a source scan checks this); write |
| `service/openspec-precheck.ts`, the **check before a command** | Deciding whether the files a command reads by itself are ones the service would read | Open a file; import a file-system, path or process module; choose the route |
| `service/command-resolve.ts`, **command resolution**; `service/openspec-resolve.ts` describes OpenSpec to it | Which program file would start and in which form, or a fixed refusal | Start anything; open a file except through the confined reader |
| `service/openspec-runfolder.ts`, **run folders** | Creating, checking and removing the runtime folder, `runs`, each run folder and its link; clearing leftovers | Start anything; remove recursively (its interface has no tree removal; a source scan checks this) |
| `service/command-process.ts`, the **command runner** | Starting and stopping a command, its environment, deadlines, output limits and slots. The only module that refers to a process-starting interface | Know a command's arguments or replies; open a file; use a shell |
| `service/openspec-cli.ts`, the **OpenSpec commands** | The fixed arguments and environment values, version verdicts, mapping replies after checking every reported path | Start anything itself; open a file itself; receive an archived name |
| `service/openspec-evidence.ts`, the **evidence lookup** | Linking reported plans and tasks to a change by Store reads | Open, `stat` or resolve a recorded path; write |
| `service/openspec-read.ts`, the **reading facade** | Strict request parsing, choosing and naming the route, sending every archived detail to the file route, sharing or refusing concurrent reads, the timer, the conflict check, assembling the reply in budget | Import a file-system, path or process module; reveal a path; refuse a reply as too large |

Every request runs in the same order: check the shape, open the directory afresh, compare the root
token, find the change in the service's own listing, read under the request's 15-second timer, identify
the root again, and only then assemble the reply. Reads never block the event loop.

### Routes and coverage

- **Choice.** The facade asks the runner to resolve and test the command. A command that cannot be used
  gives a file reading that names the reason. An untested manifest version is refused without starting
  the command. A command that was used and then failed stays `command`, marked incomplete with its
  reason; it is never replaced by file facts shown as complete.
- **Failed version check.** The worktree is read from files, with `version-check-failed`, no version and
  the cause. A continuation keeps that cause. Stores are unavailable, not empty, and a request for a
  store never gets the worktree's files.
- **Check before a command.** A list checks the root and every change. One change checks the root and
  itself, so another change cannot hold it back. When a change does not pass, the page uses the
  service's own listing and one command set per change; the refused change is read from files and says
  why. When the root does not pass, the whole list comes from files. The check runs once per request.
- **Order and paging.** `recentPage` in the file route orders the active changes for both routes: the one
  last worked on first, by times the confined reader looks up (`modifiedAt`), then by name. A continuation
  holds the place and the time of the first page, because an edit moves a change to the front: changes
  edited since then are shown again, after all others, so none is lost. Archived changes go by date, newest
  first. See [the rules](contracts.md#readings).
- **One name.** A list request with `named` reads that active change through the same code as a single
  change, then its archived folders from files. It never runs a command that reads every change.
- **Version memory.** Requests share a running check of the same installation. A failure is remembered
  for 30 seconds, or until the installed files change. The first failure is logged once, with only the
  event and a fixed reason. A waiter that left, a changed root and a refused run folder are not
  installation failures.
- **Concurrency.** One command read per root at a time: an identical request joins it, a different one
  is `busy`. A stale token never waits. Document reads are file reads and take no place. At most two
  commands run at once. A list page reads two changes at a time, and both end before a conflict is
  answered.
- **Counts and lists.** Counts come from the reply's `progress`, never from the number of listed tasks,
  and are never exact beside a task file that could not be read. `textTruncated` and `lossy` are two
  different marks. An apply reply that names a task outside its change is refused whole. A custom schema
  can never look complete with fewer documents than the command named. A document ID is resolved
  against a fresh list, never decoded. Task headings are read through a view of the confined reader that
  reaches only the change's own folder.
- **Budget and time.** A change that does not fit keeps its full stage and counts and names the lists it
  cut. A request that runs out of time returns what it has, marked. A page that dealt with no change
  has no continuation. No command starts after the timer ends. A command that belongs to an ended
  request is stopped; a shared version check goes on for the others.
- **Evidence** is its own route, so a Store that cannot be read never hides the change itself. It uses
  one Store snapshot, checks plan revisions and cleanup generations again at the end, and matches text
  only when the whole task list is known and unaltered. Candidate paths are saved captures of the
  current binding, not session folders or old paths.

### Processes

Only the declared programs may start: `openspec`, and `node` when `openspec` is a Node script, for an
OpenSpec read; `bd` for a [Beads read](#beads-issue-reading); and on Windows `taskkill` to stop one of
them. See [the exact rules](contracts.md#command-route-permission-and-enforcement).

- Health, Setup, permission checks, capture control, reporting, the companion, every Store read and
  every OpenSpec read answered from files start no process on any system. A static check allows only
  `service/command-process.ts` to name a process interface and holds its list of program names to the
  exact text. Running tests watch every process entry point, worker threads included.
- **One retry.** The runner starts a command once more when it failed within two seconds with no JSON on
  stdout. It was added for early exits of OpenSpec 2.2.0 on Windows: six of some 240 runs of the Windows CI
  job met one (`exit 1`, no output), and each run still passed. Keep it while 2.2.0 is a tested release. It
  waits a tenth of a second. Deadline, output-limit and request stops, start failures, refused forms and
  parsed replies are never retried.
- **Working directory.** A command always starts in a run folder of the service's own, never in a
  worktree or store, so start-up files in a repository are not loaded. The run folder is removed only
  after the exit is reported: the link first, as a link, then the empty folder. An error leaves it as it
  is. Nothing is removed recursively.
- **Ending the service.** SIGTERM and SIGINT stop every command, start no new one, remove run folders
  and close the server within a few seconds. The service always exits 0. A folder that cannot be cleared
  waits for the next run.
- **Logs** hold counts, fixed reasons and an allowed list of file-system causes, and repeat only when
  something changed. They never hold a path, entry name, command output, argument or exception text. The
  recording wrapper of the `openspec-cli-real` test keeps the same rule.
- **Known limits.** Windows checks only for links and junctions, not every reparse point, and a link
  swapped in between check and open is a remaining race. Without a usable `taskkill`, something a
  stopped command started may outlive it. A native launcher that starts another program cannot be told
  from the command.

## Beads issue reading

The service can read the issues of the Beads store that belongs to a directory. Shapes, bounds, codes and
the rules for the store, the copy and the commands are in
[the contract](contracts.md#beads-issue-reading-additive-v2-read-revision-1).

**Nothing is read until a view asks.** `service/main.ts` always builds the parts below, but they start no
`bd`, open nothing in `.beads` and make no folder before the first Beads request. Whether a folder has a `.beads` at
all is asked separately, by `service/planning-tools.ts`, for the menus
([Planning tools in use](contracts.md#planning-tools-in-use-additive-v2-read-revision-1)). A project without `.beads`
costs that request one look and no process. The manifest must declare `bd` as long as the service can run
it; `scripts/verify-package.ts` checks both.

| Component | Owns | Does not |
| --- | --- | --- |
| `service/beads-store.ts`, the **finder** | Finding the store, checking its metadata, listing and opening its data files for reading, store tokens, the freshness mark. One object per service run, because its key makes the tokens | Write; follow a link; look into a folder that is neither the project's, its main checkout's nor listed |
| `service/beads-copy.ts`, the **private copies** | The folders below `beads-runs`: making, sharing and removing them, the limit of two copies, clearing leftovers. The only code here that writes | Start anything; remove recursively (a source scan checks this) |
| `service/beads-cli.ts`, the **Beads commands** | The version verdict per program file and the four reads of one copy | Start anything itself (it uses the command runner); name a project's store to `bd`; pass on `bd`'s words |
| `service/beads-model.ts`, the **model** | The two replies from parsed reads, for the time of the reply | Read a file or the clock; work out readiness |
| `service/beads-read.ts`, the **reads** | The order of a request, its time limit, sharing and keeping readings, conflicts, the end of the service | Open a file; start a process; see a request before its body was parsed |
| `service/beads-diagnostics.ts` | Which events reach the log: fixed codes and counts | Write a folder name, a path or `bd`'s words |

- **Sharing.** Requests join a running read only when they see the same store, program file and freshness
  mark, so a request that comes after a write never gets the state before it. The read belongs to all of
  them: it stops when the last one has left. A request that joined late and still has time when the read
  runs out begins it again.
- **Keeping.** Whole readings of the last four stores stay in memory, under the mark of what was copied.
  Every request still finds the store, checks the program and compares the mark. States that depend on a
  date are worked out for each reply.
- **`listed` folders** come with the request, as the directory does. The service has no way to ask the
  host, so the bearer is the boundary, as for the OpenSpec routes.
- **Leftovers** of a killed service are cleared by the first version check or copy, never at startup.
- **Ending the service.** Every request is answered `unavailable`, the commands are stopped, and the
  copies are removed as their commands exit. This runs beside the end of the OpenSpec commands and within
  the same bound.

## Project plan reading

The plan files of Spec Kit, Superpowers, Oh My OpenAgent, OmO-Slim and GSD Core are read by four modules; what
they accept and answer is in [the contract](contracts.md#project-plan-reading-additive-v2-read-revision-1).

| Component | Owns | Does not |
| --- | --- | --- |
| `service/project-plans.ts`, the **reader** | Which files belong to a plan, the limits of one request, fitting a reply | Decide what text means; keep anything between requests; start a process |
| `service/superpowers-places.ts`, the **places** | Which files outside Superpowers' own folder begin as its plans, for the list and for the look of `service/planning-tools.ts` | Read more than a beginning; look anywhere but in the fixed list of `shared/project-plans.ts`; report a file that may be anyone's |
| `service/project-plans-text.ts`, the **text** | Bytes of a plan file to text, with a few stray bytes of an older encoding read as their characters | Serve OpenSpec or Beads, which read strictly |
| `service/project-plans-formats.ts`, the **formats** | One pure function for each tool's text | Touch the file system; repair a file or guess at one |

Every file goes through the confined reader of `service/openspec-root.ts`. The formats take text written by
anyone, so each pattern must stay linear in its input: `project-plans-formats.test.ts` runs all of them over
text made to be slow. A tool whose format changes needs a change in its own function only.

## Companion guidance

`plugin/activation.ts` adds advice. It never reports, scans plans, reads a document, changes a task,
gives permission or claims that a hint was followed.
[The contract](contracts.md#advisory-activation-does-not-change-the-protocol) has the exact conditions,
wording rules and limits.

- **Fixed section.** The guidance text is the same bytes on every request, so it does not break a
  provider's prompt cache. Everything that varies goes on a message instead, on a copy: the stored
  conversation never changes.
- **Where notes go.** After the content of a user message, or at the end of the last tool result of a
  tool message, in the shapes proved to work. Any other role or shape gets nothing, and the note waits.
  A Code Mode wrapper result and structured output are never changed. Notes due together are one note:
  hint, capsule, then refusal or cleared line.
- **Notes stay in place.** Delivered notes are kept in memory (at most 512 sessions and 16 MiB, and per
  session 256 carriers and 128 KiB of text) and added again at the same place, so each request starts
  with the previous one. The memory belongs to the OpenCode process, because the host can load the
  companion again in the middle of a conversation. It is cleared only when recording is read
  as off, and another Store or source never sees it. A request without the report tool gets nothing new but keeps what was delivered.
- **Refusals of this session only.** The refusal read uses the delegation receipts of the plans the
  session coordinates. A new session is not told about evidence of others, and an incomplete read that
  found no refusal says nothing.
- **When a note is sent again.** A capsule or refusal goes again only when its text changed or its
  message is gone. A refusal that no longer applies gets one fixed cleared line, and only after a
  complete read that finds none. When a complete read shows that a child has no assignments left, its
  old capsules are removed and one neutral line takes their place.
- **Hints.** Three reasons share one hint: a possible plan file write, a dispatch and a tracker update.
  Only a plan write also goes to the direct parent, which must be verified in the same project. At most
  128 waiting recipients and 256 recent calls are kept. Hints name no path, name or assignment. A lookup
  failure drops only the hint that needed it. A restart, a full list or turning recording off can lose a
  hint; it is not sent later.
  Host IDs over 512 characters and paths over 4,096 characters, or with control characters, are ignored.
- **What counts as a plan write.** A completed single-file `write` or `edit` on a conventional plan path
  or one active change's `tasks.md` or `proposal.md`. A path outside the writer's folder needs a
  worktree from the host's own list, which is asked for once, for at most a second.
- **What counts as a dispatch or tracker update.** An exact tool name and a complete typed result. Text,
  wrappers, submitted IDs and unknown shapes never count. Titles and bodies are never read as progress.
- **Text budgets.** They are in the [contract](contracts.md), and `tests/backend/guidance.test.ts` holds them.
  The section, the description and the reporting skill share one checklist.
- Setup failures undo partial registrations and close the Store. Disposal clears memory before it
  unregisters.

### Resume capsule

After a compaction, a session may get a short pointer to its open plans.

- It needs one observed compaction: a start, our compaction hook and a matching successful end, with
  hook times strictly between start and end. Ties, clocks that run backwards, overlapping starts and old
  events are declined. Nothing is rebuilt from transcripts.
- The first main request afterwards uses it up. If that request has no place for a note, the pointer
  waits and nothing is looked up.
- It keeps session IDs and event IDs only (at most 128 and 256), never plan text. The identity check may
  take one second, with only one check waiting at a time.
- `Store.resumePlans` reads it through a narrow callback, never through the report path. Coordinators
  get active plans they own; children get plans with their current assigned tasks. At most 64 open plans
  are read, 1 MiB each and 8 MiB together, in about 100 ms. Closed plans use no place; they are passed
  over one row at a time so the time limit can stop the scan.
- The text holds at most 3 plans and 4,096 bytes. A plan that does not fit is left out whole. An
  incomplete list says so.

## Declared delegation

`plugin/delegation.ts` owns one hook pair and one event subscription. Its rules are in
[the contract](contracts.md#declared-delegation-and-assignment-attribution-optional-v2-metadata).

- Declarations are saved in the Store with ordinary receipts and have no expiry. The table for labels
  has a guard that stops labelled and unlabelled declarations from mixing, also under an older writer.
- A waiting declaration keeps only the caller's source and session IDs, not a copy of the actor or its
  folder.
- The before hook reserves in the same transaction that records the call. The after hook settles only
  that reservation, so the order of results cannot steal it. A failed or unconfirmed call uses it up. A
  failed parent retires it, without saying that the child failed.
- Binding needs a structured child ID and complete verified ancestry in the same source, project and
  location. Result text never identifies a child. An execution event is a run fact, not permission.
- `shared/delegation-validation.ts` may accept a newer plan revision only when complete history proves
  that every change between was unrelated. Anything unclear is refused. This is not a general rebase.
- Binding adds to the child's current tasks. Status, reporter, counts and report time do not change.
- All host lookups run outside transactions, for at most a second including the wait, with at most 32
  waiting for two reads. A host that ignores cancellation keeps its place. A call that is declined still
  records an unconfirmed result, so a restart cannot leave a reservation behind.
- Turning recording off, closing and deleting retire live declarations, also under older writers. A
  restore never brings one back. A labelled declaration also saves the plan's cleanup generation, so it
  stays blocked when an older writer installed cleanup first.
- Refusal notes for the coordinator are at most 4 KiB, with fixed reasons, and say when something is
  left out. They grant nothing: the coordinator must declare or link again on purpose.
- Capture may add a verified session's identity, but never replaces a reported one or fills one that a
  plan already refers to. Otherwise a passive fact could change which plans a directory shows.

## Sub-agent run read seam

`shared/subagent-runs.ts` is the one entry. Behind it: `run-contract.ts` (shapes, limits, parsing),
`run-schema.ts` (schema and upgrade), `run-rows.ts` (stored rows), `run-intents.ts` (declarations),
`run-claims.ts` (handoff claims), `run-observation.ts` (hooks and execution events), `run-recovery.ts`
(history recovery) and `run-read.ts` (reads and the gap notice). `plugin/subagent-runs.ts` observes.
[The contract](contracts.md#sub-agent-runs-revision-1--read-seam) has shapes, limits, retention and the
recording-gap rules.

### Run storage and gaps

- Only companion activation creates or upgrades run storage, in one checked transaction. Reads, opens,
  health and dismissal never do. A partial, foreign or newer format is refused. Older run-aware
  releases refuse format 2: go forward, never delete the extra data to make an old one start. An upgrade
  raises the run revision once and gives old rows no proof of unbroken observation.
- Every counted gap goes through one helper. It sets the permanent loss mark, the detection time and the
  next sequence number together. The time is the service clock, not the event time. No date is invented,
  also not after a failed write or an upgrade. If the sequence can no longer be raised safely, the write is
  refused and rolled back.
- Attention ends after exactly 24 hours or when the sequence is dismissed. The loss mark and incomplete
  coverage stay. Dismissal changes no run, task or recording setting.
- Passive capture failures mark a gap. They never stop or change what the agent runs.

### Matching events to runs

- A run is proved by host evidence only, never guessed from the clock, the newest dispatch or the order
  of arrival. The after hook never adds a dispatch that was not seen.
- A start must follow its dispatch, in the same capture generation and observation epoch, with one clear
  child interval. Two calls that could both own a start get neither. An earlier unmatched start is never
  skipped.
- An end belongs to the newest start with a lower host sequence number and no start between. Times must
  agree with that order; equal times are allowed. A contradiction leaves the end unmatched, with a gap; it
  never falls back to an older run. A later waiting call cannot stop a proved start from getting its end.
- An end also needs unbroken observation: the same epoch and generation, or a sequence number directly
  after its start. Otherwise the run becomes unknown. It keeps its start and gets no invented end,
  error or result. An end proved before the break stays valid, and its duplicates change nothing.
- Starting, restarting or losing a subscription and toggling recording begin a new epoch. Several
  companions may see one event: it is one event, with at most 32 epochs. Too much evidence breaks
  continuity instead of allowing a guess.
- A late event can correct an interval. An end that was matched too early moves to its own run, and a
  claim that no longer fits goes back to waiting. One event belongs to at most one run.
- A dispatch without a proved start before a recording gap stays unknown. A later resume cannot fill it.
- Unmatched starts and ends wait in at most 256 places of 4 KiB. When full, places are freed in this
  order: verified roots, ended candidates more than five minutes older than a new event from the same
  source, then the oldest. Only the last kind records a gap. A start without an end never expires by
  itself, because a child can run for hours. Candidates needed by a verified dispatch are protected;
  if every place is protected, the new event is refused with a gap.
- An oversized record first loses optional hints, then optional proof (but never the proof an attached
  claim rests on), and is then dropped with a gap.
  It is never left as work that cannot be written.

### Claims and recovery

- A handoff claim attaches only to one proved run whose interval holds its report time. Without proof it
  stays with the session. The reporting companion takes its epoch and the report time before it looks up
  the caller; another companion's newer epoch is not proof. An old claim without an epoch stays with the
  session. A changed interval checks its claim again. Host facts win: when there is no room, the claim
  is dropped with a gap, and a small fence stops its retry from coming back.
- A refused handoff is committed as a result first and mapped to an error afterwards, so a rollback
  cannot restore a wrong match. Damage and storage faults still roll back.
- Recovery reads host session metadata only, never transcripts. A recovered session is its own history
  row without an invented start. It never certifies an unknown run. Later metadata updates that row only
  when it is newer and its times agree.
- A request makes at most one job per root. The companion checks the queue every 3 seconds and asks the
  host nothing when it is empty. One rejected end may ask for one more look at its child; a fence stops
  a loop. If no job can be made, the run stays unknown and a later try is allowed. The refresh mark is
  saved as 0 or 1, the same width, so claiming a job cannot push its row over the size limit. Turning recording off cancels publication, even if it is turned on again.
- Active rows are never evicted for new ones. A row that is the last link to kept descendants stays.

### Reads

- `latestForChild` is worked out over the whole kept scope before filters and pages, so a newer run on
  an unloaded page still counts. Dispatches outrank recovered history.
- A row must fit 4 KiB with everything added. Hints go first, then accepted tasks with a count. Storage
  is not changed.
- A plan's runs include sessions with a recorded contribution, even after they are unlinked. That is
  reading scope only: it gives no permission.
- Current task facts are added at read time. An old stored acceptance never comes back. Any plan change
  makes run-page cursors invalid.
- Stored facts stay readable when recording is off or the companion is gone.

## Fixtures and checks

[CONTRIBUTING](../CONTRIBUTING.md) lists the commands. Tests use disposable Stores and loopback
services, never a live profile, a paid model or real credentials.

- Backend tests, portable CI and rendered pages do not prove host installation, native delivery or what
  a model does. [Compatibility](compatibility.md) says what was run on a real host.
- Tests with older writers load unmodified source from pinned Git commits, so they need the Git history.
- Limits are tested by counters (`work`), never by time.
- A fixture's printed bearer belongs to that fixture. Never save it as evidence.

### Deterministic large-plan QA fixture

`tests/fixtures/large-plan.ts` gives `large-plan-v1`: 980 tasks in 20 groups with 2,000 dependencies, and
eight later checkpoints. The seed changes only where statuses go. It holds no clock, host identity or
real data. It is input for tests, not a layout rule or a speed promise.

- `largePlanSteps()` returns checkpoints S0 to S8 with expected counts, revisions and changed IDs.
  `createLargePlanReplay()` publishes S0 with real staged reports and moves one checkpoint at a time.
  There is no retry, reset or sleep.
- Each step checks the saved state before and after. Wait until the reader shows a revision before the
  next step.
- S4 changes only the title but still raises the structural revision, which is why that number is not a
  fingerprint of the graph. S6 removes a task and S7 adds the same ID again as pending. A reader must see
  S6; a reused ID does not prove that the task was always there.
