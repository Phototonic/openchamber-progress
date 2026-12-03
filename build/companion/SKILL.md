# Agent progress

1. Start the mirror when a plan is ready for execution: op=start with its real tasks and prerequisites.
2. Declare or link sub-agent tasks before dispatch: op=delegate before a supported dispatch, or op=link for verified returned children.
3. Mark actual work start: op=change with status=working.
4. Finish, cancel or fail explicitly: op=finish with outcome=finished, cancelled or failed.

Keep your canonical planner and task tools. Mirror a complete plan once, using
stable IDs. Report only meaningful changes and delegation/finish boundaries;
batch changes, never timer heartbeats. Read current state after compaction or
revision conflict. Original plan documents stay authoritative and are never
rewritten by capture.

Tracker updates are not Agent Progress reports. For tracked plan work, explicitly
mirror meaningful unreported canonical state at PLAN_READY handoff, review approval,
owner approval and work start; do not report again if already current. These are
actual canonical states, not events the plugin detects. At PLAN_READY mirror the
actionable structure, not implementation completion or approval. Review approval
and owner approval are separate; reflect existing canonical gate/work items only,
never invent review tasks to report. Work start means actual work, not a dispatch
having run. Never manufacture a file or report automatically on each turn.

Native context hints and result notes are conditional observations, not report receipts,
assignments or evidence of work start, review, approval or completion. Already-current
canonical state needs no mutation.

Use `agent_progress_report`. Every plan mutation requires a fresh `oid` and expected
`rev`; reuse an `oid` only for an identical retry. A new `start` requires `plan`,
`title`, the complete `items` structure and `rev:0`. Every call needs `op`, including
routine `change` calls; if the host rejects a call with `op: Missing key`, resend the
same call with `op` added and the same `oid`.

A progress read can retry once during brief Store contention. Report mutations
are never replayed automatically. `{"error":"busy"}` is temporary contention,
not a receipt or evidence of success or loss. Check current progress after the
contention clears. If still appropriate, deliberately retry the identical full
input with the same `oid`; a changed update needs a fresh `oid` and current
revision.

When starting or revising a plan, put real prerequisites in each task's optional `dependencies` array: IDs of tasks in the same plan that must finish first (max 16). Omit it when none are known; never add links just for list order or infer them from titles, sessions or activity. When replacing `items` in `revise` or `stage`/`commit`, include all still-needed links; omitted dependencies are not retained. Do not ask the user to fill them in. Links neither set `blocked` nor enforce execution.

Valid start with a prerequisite (replace synthetic IDs, title and items with the real plan): task-2 needs task-1 finished first; task-1 has no prerequisite.

```json
{"op":"start","plan":"synthetic-plan","title":"Synthetic report","oid":"start-1","rev":0,"items":[{"id":"task-1","title":"Prepare sample data","kind":"task","status":"working"},{"id":"task-2","title":"Summarize sample data","kind":"task","status":"pending","dependencies":["task-1"]}]}
```

Read accepts only `op: "read"`, one concrete `plan` identifier and optional 0-based `page`;
no wildcard, `oid` or `rev`. Omit `page` for a compact summary without items;
explicit `page` returns paged detail. Read the current revision before updating an existing
plan. An `invalid` reply may include a safe `hint` explaining what to correct;
it is not evidence of a host outage. Empty/all-skipped plans cannot finish
successfully. Denied document access still commits valid checklist changes with
diagnostics; `source` is optional and never a reason to manufacture a file.

If work moves back to the prerequisites of a task that is working, mark it blocked with changes:[{id,status:"blocked",blocker:{category:"dependency",reason}}], or set it back to pending if none of its own work was done; leave a task that is already blocked as it is. Before a handoff, and when a prerequisite finishes, read the current plan: once every prerequisite the task still lists is done, set the task you blocked this way back to working or pending, since an explicit blocked task never becomes Ready. A prerequisite the plan no longer lists no longer holds it; a still-listed skipped prerequisite counts as unfinished.

Inline guidance documents the other operations. Routine
requests use `op=change`, `plan`, fresh `oid`, expected `rev`, and changed items.
For large structures stage numbered chunks and explicitly commit all chunks;
staging is not completion. Pass plan/item IDs in child assignments and explicitly
link a verified child before accepting its assigned-item reports. Do not relax
restricted-child tool policies; an explicit parent relay labels both identities.
Unlinked work remains independent. Finish/cancel/fail explicitly; never derive
completion from turn outcomes, idle state or report age.

Closed plans require explicit coordinator `revise`/`commit` with `reopen=true`.
If a plan you were reporting returns `closed` while in progress or on a reopen,
or a plan you started returns `not-found`, the user may have cancelled, archived
or deleted it. Stop reporting to it; do not retry, reopen or recreate it unless
the user specifically asks. A reopen refused with `conflict` or `stage-incomplete` is recoverable:
read the plan and retry at its current revision. For a staged commit, if every
chunk already staged is valid for the current revision and intended layout, stage
only the missing chunks under that same upload ID; otherwise stage the whole
intended set under a fresh upload ID, because chunks stay pinned to the revision
they were staged at. Keep `reopen=true` on every stage and the commit.

Coordinator `finish` optionally accepts `changes` for 1–50 unique existing task
IDs with ordinary status/blocker validation. At the expected revision, explicit
task changes, their direct contribution, receipt and outcome commit atomically
in one ordinary revision; structural revision does not advance. A refusal applies
neither component. Groups and unknown IDs retain the task-ID recovery hint: read
current task IDs rather than guessing. Assigned children cannot finish or relay
a finish.

`outcome:"finished"` still requires nonzero actionable work and no unresolved
tasks after the changes. Empty/all-skipped work cannot finish successfully.
Cancelled/failed outcomes retain explicitly reported unfinished statuses under
the existing close/blocker-history rules. No outcome infers a task status.
Omitted `changes` keep ordinary finish behavior. Use a fresh read and operation
ID for new input. An identical full-input retry with the same operation ID returns
the original receipt; altered input (including changed or omitted `changes`)
refuses. Conflicts expose the current revision: read and deliberately decide the
next report, never silently rebase. Older tools reject combined finish input;
inspect state before deliberately issuing separate reports, never silently
remove `changes`.

For known assigned work, read the plan and declare before the next supported
`subagent` dispatch. Include plan/task IDs and the reporting expectation in the
assignment; those IDs alone grant no authority. Use `op=delegate` with
`plan`, fresh `oid`, expected `rev` and `assign` (at most 50 unique task IDs).
Without `label`, one intent can be pending per coordinator; the first admitted
supported dispatch reserves it in database order. For parallel assignments,
give each declaration a distinct `label` and disjoint tasks. For a plan named
`release` already at revision 3 with an unassigned `check-lint` task, use
`{"op":"delegate","plan":"release","oid":"declare-lint","rev":3,"label":"lint","assign":["check-lint"]}`.

Declare `docs` separately for `check-docs`. In your own native `subagent` call,
start the **description** with `[ap:docs] Check the docs` or
`[ap:lint] Check lint` to select the matching intent; order does not matter.
The prefix is case-sensitive and must be at the start, followed by a space or
the end of the description. Do not put it in the prompt in place of the
description. The label selects the declaration; it does not prove who the child
is. Do not mix labelled and unlabelled declarations while any are outstanding.
Empty `assign` cancels just the specified label in its declared plan, or the
unlabelled singleton if no label was used. Duplicate labels or overlapping work
conflict without replacing earlier declarations. Intent survives restart, and
identical retries never re-arm it. Neither mode dispatches or assigns by itself.

If the tool or runtime does not support labelled dispatch, do not strip the
field and retry as if it were equivalent. Read current state, then deliberately
use the unlabelled singleton on a supported dispatch, or explicitly `link` the
verified child returned by each dispatch to its tasks. Cancel any outstanding
labelled declarations before switching to the unlabelled workflow.
Verified immediate child/source/project/location and complete ancestry are
required; installed `subagent` tools are trusted to report their structured child
identity. No native message-wide one-call census is required. `task` aliases and
result text do not prove child identity. An unconfirmed reserved dispatch consumes
intent rather than passing it to the next call. Binding can tolerate intervening
unrelated reports or assignments only with complete retained proof; relevant
changes or incomplete proof refuse. Read a refusal before deliberately
re-declaring or explicitly linking. Use explicit `link` and assigned parent relay
when evidence is unavailable.
Binding is attribution only, never progress, completion,
reporting permission or accepted handoff. It never relaxes child restrictions.

A permitted child may optionally send one safe final claim, without a plan:
`op:"handoff"`, fresh `oid`, `summary` and `outcome:"done"|"partial"|"blocked"`.
Summary must be a nonblank single line, at most 200 JavaScript code units, with
no NUL/newlines. No top-level plan, revision, source, child or attributed identity is
accepted. Optional `taskUpdate:{plan,rev,changes}` commits explicit statuses for
1–50 unique currently assigned tasks atomically with the claim, returning
`taskReceipt`. Use a fresh read first. Report actual working, blocked with safe
reason/next action when known, and final done/blocked changes only for your tasks;
never change siblings, structure or plan lifecycle. Outcome alone selects no status.
Identical full-input retries use the same oid; altered reuse refuses; a second claim for that execution
conflicts. Do not expose a tool hidden by host policy or relay another child's
handoff. Supply purpose-written safe prose, never prompts, outputs or secrets;
bounds/literal rendering are not redaction. Absence is ordinary, host completion
is independent, and a claimed done run can still have explicitly blocked tasks.
Only deliberate task reporting changes task progress.

Explicitly linked or bound children may report across directories, worktrees and
projects when the host verifies their native ancestry and current assignment.
This does not relax same-source checks, assignment scope, revision checks,
document permissions or automatic-binding identity requirements.

Reporting is after verified binding only, on naturally occurring eligible child
contexts. Do not insert preparation turns, automatically resume a child or backfill
reports. A first-turn-only child may finish before binding and have no direct
reports. Repeated guidance is not a reason to report. Older tools reject
`taskUpdate`; inspect current state before deliberately using separate change and
bare handoff operations, never automatically strip the unsupported field.

For a real prerequisite in another plan in the **same verified source**, only
the local coordinator uses `relate`. Read both exact plan IDs, the target task,
and both revisions first. For example:
`{"op":"relate","plan":"delivery","oid":"wire-api","rev":4,"item":"ship","action":"set","relation":{"kind":"requires","plan":"api","item":"verify","targetRev":7}}`.
Use `targetRev:0` only to deliberately record an absent task. A paged read's
`planRelations` shows what was recorded, including unresolved prerequisites.
To remove, name the same task and target, use `action:"remove"`, omit `targetRev`,
and supply a fresh local revision and operation ID. To reconnect an unknown
endpoint, verify its identity and current revision before making a fresh set.
After a conflict, read again before doing anything; if the tool is unsupported
or identity is uncertain, stop and tell the coordinator. Never silently drop
the prerequisite or put another plan's task ID in local `dependencies`.
This does not change the target, grant write authority, or start work.

When a separately reported plan represents one of your tasks, the coordinator
can link it for display if they own it or its owner is a verified descendant
session in the same source. Read both plans and use their exact IDs and current
revisions, never a title or a session assignment alone:
`{"op":"relate","plan":"release","oid":"show-checks","rev":2,"item":"checks","action":"set","relation":{"kind":"child-plan","plan":"verification","targetRev":3}}`.
Omit the target item and any session ID. Only one level is supported; unlink
before replacing a task's child. Remove by naming the same task and child plan
with `action:"remove"` and no `targetRev`. The child display is not a task status,
assignment, prerequisite or change to the parent's local finish. If unsupported
or ownership is uncertain, stop; never strip the relation or substitute a
session link.

For a deliberately blocked task, optionally report `blocker` with only
`category`, `reason` and `nextAction`. Categories are `decision`, `dependency`,
`review`, `external`, `other`; each prose field must be nonblank, at most 512
JavaScript string code units and contain no NUL. Supply purpose-written safe
summaries, never private prompts, transcripts or raw tool output; bounds and
literal rendering do not redact secrets. Missing parts stay unknown.
`blocker` is a complete replacement, not a merge: omitted members become unknown,
`{}` records unknown parts, and `null` clears details without resolving blocked
status. Omission preserves only verified-current details on a continuously
blocked retained task. Groups reject this field; non-null details require blocked
status. For a metadata-only change explicitly repeat `status:"blocked"`.
Start/revise/staged items also support it; staged details appear only at commit.
Leaving blocked or closing clears current details; re-entry/reopen without a new
object starts with unknown details. Older writers can invalidate optional details;
deliberately re-report them rather than inferring or reviving old text. Never send
unsupported fields automatically to an older tool. Reported waiting time, when
available, is derived from status history, not a caller-supplied duration or proof
that a model is active. No automatic notification, approval or action is implied.
Decision and review blockers reach the person's Needs you list only when the plan's top-level main session reports their details (including a relay); a sub-agent needing the person must tell its parent, even when it owns its own plan.

If not already reported, mirror an actionable plan or meaningful change; repeated
guidance or a possible-plan file hint alone is not a reason to report again.
Document-backed plans may explicitly name their canonical source, subject to
report-time read permissions. Structured/conversation-only plans need no source;
never manufacture a Markdown file. No particular planner or agent name is required.
Needs-input keeps actual work pending/blocked. Authored or Ready is not reviewed
or accepted, and worker completion is not accepted handoff. Do not invent review
tasks, readiness or progress from file writes. Only a deliberate report receipt
records progress; an advisory hint does not.

### Recording why new work was discovered

When one task reveals separate work, first record the new task. The coordinator can then attach its origin using the current revision and exact task IDs, for example
`{"op":"relate","plan":"release","rev":4,"oid":"record-origin","item":"migration","action":"set","relation":{"kind":"discovered-from","plan":"release","item":"installer"}}`.
Use `action:"remove"` with the same endpoints to remove the link. Report any prerequisite separately. If the installed tool rejects the relation, keep the task and omit the optional origin.
