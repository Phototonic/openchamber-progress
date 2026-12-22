# Agent progress

1. Start the mirror when a plan is ready for execution: op=start with its real tasks and prerequisites.
2. Declare or link sub-agent tasks before dispatch: op=delegate before a supported dispatch, or op=link for verified returned children.
3. Mark actual work start: op=change with status=working.
4. Finish, cancel or fail explicitly: op=finish with outcome=finished, cancelled or failed.

Agent Progress mirrors your canonical planner or task workflow; it never replaces it, and original documents stay authoritative.

## When to report
At a real start, change, delegation or finish, in batches; not on a timer, each turn or because guidance was repeated. Skip what is current. Tracker updates are not reports: mirror meaningful unreported state at PLAN_READY handoff (the structure, not completion), review approval, owner approval (separate, existing gates only) and actual work start. A file write is not readiness, a dispatch is not work start, and worker completion is not accepted handoff. Never invent review tasks.

## Calls
Every call needs `op`; every mutation a fresh `oid` and the expected `rev` (the last returned; read again after compaction or conflict). Reuse an `oid` only to resend identical input.
Start the complete structure once, with stable IDs and `rev:0`:
```json
{"op":"start","plan":"synthetic-plan","title":"Synthetic report","oid":"start-1","rev":0,"items":[{"id":"task-1","title":"Prepare sample data","kind":"task","status":"working"},{"id":"task-2","title":"Summarize sample data","kind":"task","status":"pending","dependencies":["task-1"]}]}
```
`dependencies` holds the tasks of this plan that must finish first; omit it when none are known, never infer it from order. Groups are not work.
Then send only what changed: `{"op":"change","plan":"release","oid":"c-2","rev":4,"changes":[{"id":"task-1","status":"done"}]}`. Statuses: pending, working, blocked, done, skipped.
Read with `{"op":"read","plan":"release"}`; add `page:0` for the items. `finish` as finished needs every actionable task done or skipped, and may carry the last `changes`.

## OpenSpec
When the work follows an OpenSpec change (`openspec/changes/<name>/`), build the plan from that change's `tasks.md`, not from a layout of your own: a group per section, a task per checkbox, same order and wording, ticked ones done. Pass that file as `source`: it links the plan to the change. Add real prerequisites; work it does not list becomes a task of its own. Keep ticking the file as OpenSpec asks. If the user asks for another layout, use it and still pass `source`. Without an OpenSpec change, plan as usual.

## Blocked work
Give `status:"blocked"` a `blocker:{category,reason,nextAction}`; categories: decision, dependency, review, external, other. A sub-agent that needs the person tells its parent, whose report reaches them.
If work moves back to the prerequisites of a task that is working, mark it blocked with category dependency, or pending if none of its own work was done; leave a task that is already blocked as it is. Before a handoff, and when a prerequisite finishes, read the plan: once every prerequisite the task still lists is done (skipped is not done), set it back to working or pending yourself.

## Refusals
`busy` proves neither success nor loss: read, then resend the identical input if it still applies. `invalid` carries a hint. If a plan you were reporting returns `closed` while in progress or on a reopen, or one you started returns `not-found`, the user may have cancelled, archived or deleted it. Stop reporting to it; do not retry, reopen or recreate it unless the user specifically asks.

## Assigned to you by another session
Report only your assigned tasks, once bound; never siblings, structure or the plan's end. If the tool is hidden from you, tell your parent instead.

Never put secrets, prompts or tool output in a title, reason or summary. Load agent-progress-coordination before delegating, staging a large plan, relating plans, a handoff claim or reopening.

# Agent progress: coordination

Load agent-progress first; these are the rarer operations. If an operation is unsupported by the installed tool, stop and say so: never strip the unsupported field and retry as if it were the same.

## Delegating
Read the plan, then declare before the dispatch: `{"op":"delegate","plan":"release","oid":"declare-lint","rev":3,"label":"lint","assign":["check-lint"]}` (at most 50 task IDs). Put the plan and task IDs and the reporting expectation in the assignment; IDs alone grant no authority.
- Without `label` one intent waits per coordinator, and the first admitted `subagent` dispatch takes it.
- For parallel assignments, give each op=delegate a distinct label and disjoint tasks. Start your native subagent description with its exact [ap:LABEL] prefix (e.g. [ap:lint] Check lint); the label selects intent, not child identity. Do not mix labelled and unlabelled declarations. When labels are unsupported, do not strip the field and retry: explicitly link each verified returned child, or deliberately use the single unlabelled workflow. The prefix is case-sensitive, opens the description and is followed by a space.
- Overlapping tasks or a repeated label conflict without replacing the earlier declaration. An empty `assign` cancels that label, or the unlabelled one; cancel labelled ones before switching.
- A declaration is not a dispatch, an assignment or progress. It survives a restart; an identical retry never arms it again; an unconfirmed dispatch uses it up.
- Binding needs the verified direct child, in this source, with complete ancestry; `task` aliases, prompts and result text prove nothing. After a refusal, read before declaring again, or link the child the dispatch returned: `{"op":"link","plan":"release","oid":"link-1","rev":4,"child":"SESSION","assign":["check-lint"]}`.
- A linked child may report from another folder, worktree or project once the host verifies it. A restricted child stays restricted: relay for it with `attributed` set to its session, which names you as the reporter. A child that has only one turn may never report; do not resume it for that or backfill.

## A child's final claim
`{"op":"handoff","oid":"claim-1","summary":"One safe line","outcome":"done"}`: outcome done, partial or blocked; summary at most 200 characters, no line breaks; no plan, rev or child. `taskUpdate:{plan,rev,changes}` also sets the claimant's own assigned tasks, together or not at all. One claim per run; optional; never for another session. The outcome sets no task status and is not acceptance.

## Changing the structure
`revise` replaces `items`: keep IDs, and include every dependency still needed, since an omitted one is dropped. Statuses stay unless given; set a group's status here.
Large plans: `stage` with `upload`, `chunk` and `items` (at most 50 items and 16 KiB each, 32 chunks, 1,000 items), then `commit` with `upload`, `chunks`, `title` and `rev`. Nothing shows before the commit. Never cut a plan short to fit.
`bind` sets or moves the plan's `source`; `confirm:true` only when its checklist is mirrored. Reading it needs the user's permission; a refusal there still saves the task changes.

## Finishing and reopening
`finish` may carry `changes` for existing tasks: both are saved, or neither. Cancelled and failed keep unfinished statuses. Only the coordinator finishes.
A closed plan continues with `revise` or `commit` and `reopen:true`, when that is really wanted. A reopen refused with `conflict` or `stage-incomplete` is recoverable: read the plan and retry at its current revision. If every chunk already staged is valid for the current revision and intended layout, stage only the missing chunks under that same upload ID; otherwise stage the whole intended set under a fresh upload ID, because chunks stay pinned to the revision they were staged at. Keep `reopen=true` on every stage and the commit.

## Relating plans
Only the coordinator relates, within one verified source. Read both plans first and use exact IDs and current revisions, never a title. After a conflict read again; if identity is uncertain, stop and tell the coordinator.
- A task needs one in another plan: `{"op":"relate","plan":"delivery","oid":"wire-api","rev":4,"item":"ship","action":"set","relation":{"kind":"requires","plan":"api","item":"verify","targetRev":7}}`. `targetRev:0` only for a task that does not exist yet. Never put another plan's task in `dependencies`.
- A plan of its own stands for one of your tasks, owned by you or a verified descendant: `{"op":"relate","plan":"release","oid":"show-checks","rev":2,"item":"checks","action":"set","relation":{"kind":"child-plan","plan":"verification","targetRev":3}}`. One level, one child per task; it changes no status.
- A task was discovered while doing another in the same plan (record the new task first): `{"op":"relate","plan":"release","rev":4,"oid":"record-origin","item":"migration","action":"set","relation":{"kind":"discovered-from","plan":"release","item":"installer"}}`.
To remove one, send the same endpoints with `action:"remove"`, no `targetRev` and a fresh `oid` and `rev`. A relation starts no work and gives no right to write the other plan.

## Blocker details
`blocker` replaces all details: a part left out becomes unknown, `null` clears them without unblocking. Each text is at most 512 characters. Only a task that stays blocked keeps details you omit; to change them alone, repeat `status:"blocked"`. Leaving blocked, or closing, clears them. Groups take none.
