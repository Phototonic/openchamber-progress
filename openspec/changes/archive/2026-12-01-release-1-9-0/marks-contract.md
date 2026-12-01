# Session plan marks: projection and publisher contract

This freezes the service-internal handoff for [task 2.1](tasks.md); it does not
enable marks. The types and comparator live in
[`service/session-plan-marks-contract.ts`](../../../../service/session-plan-marks-contract.ts);
the synthetic snapshots live in
[`tests/fixtures/session-plan-marks.ts`](../../../../tests/fixtures/session-plan-marks.ts).

## Store projection

- Read only committed current plan snapshots from the verified bound Store and
  source. The target is exactly `{sessionId}` using the recorded owner of the
  plan, never its contributor, assignee, link, title, directory or a matching ID
  from another source. An unverified binding yields no targets. No host session
  activity, permission, question, page or failed-turn status is input: a native
  badge by itself produces nothing, but can coexist with an independently
  supported plan mark.
- Only visible active plans qualify. At seven elapsed 24-hour days from the
  stored valid `reportedAt`, a plan becomes quiet and cannot win, even if a
  reader chooses to show it. A new report can make it eligible again.
  Never read or upload **Hide quiet** or any other device preference. A malformed
  snapshot does not prove a mark.
- In order: `needs-you` means at least one currently blocked task with a valid
  annotation satisfying the existing `isNeedsYou` top-level owner decision or
  review rule. `blocked` means a **nonempty** set of remaining tasks, all
  explicitly blocked. `in-progress` means any other eligible active plan,
  even when no task is working or all tasks are done but the plan is not closed.
  Groups, done and skipped tasks do not count as remaining; whole-plan `done`
  and `total` exclude skipped tasks and groups. Counts from different plans are
  never combined.
- Choose one winner per owner, then rank those winners for the desired set:
  urgency above, most recent stored report first, then session ID and plan ID
  in ascending code-unit order. Revisions across plans do not rank. One pass
  admits at most **512 candidate slots** after SQLite excludes non-active,
  archived, deleted and quiet plans using current metadata. The metadata query
  can scan the selected source to apply these filters; it does not transfer
  full snapshots. A metadata-only existence probe detects a tail. Count each
  admitted candidate slot even if its body is skipped. Materialize at most
  **8 MiB of raw snapshot bodies**, checking UTF-8 size first, never taking a
  split snapshot. Only publish winners for owners whose eligible plan cohort
  was covered in the admitted read. If the slot bound leaves an unindexed
  tail, no owner is provably complete. A byte gap omits its known owner, not
  a separately proved complete owner. The Store projection emits a fixed
  diagnostic reason for either bound. This does not claim a global ranking
  beyond admitted coverage. Output has at most **200** unique ordered session
  targets.
- `SessionPlanMarksSnapshot` is the complete desired set **for publication**,
  not a patch or a history of commits. Its scope pins Store, verified source
  and a process-local binding generation supplied by the service. No scope
  means no verified publication and no marks. Read failures are not evidence
  that the plans were deleted; do not fill any gap by replaying stale results.

## Service publisher and rendering

- One publisher in the ordinary service process. As part of normal wake,
  reread current Store state; while running, detect another process's commits
  and quiet expiry via one bounded service-local change check. No row polling,
  per-session host queries, keepalive, `keepRunning`, manifest schedule, history
  scan or long-lived Store read transaction.
- Revalidate scope before writes; discard superseded in-flight results and
  queued sets on rebind, revocation or stop. Compare the latest desired set
  with acknowledged host payloads. Remove absent/obsolete targets via
  `setMark(target, null)` before sets, including on a source or binding
  generation change that reuses a session ID. An ordinary winner change for
  the same owner in the same scope replaces the mark, not remove-then-add.
  If its payload is unchanged, no call is needed. Quiet, close, archive and
  deletion withdraw the target if no other eligible plan wins.
- Bound state to the most recent desired set and acknowledged targets, each
  at most 200; derive outstanding changes from those sets rather than queueing
  revisions. Use at most **60 changed writes in a rolling minute**, including
  removals and replacements, and send sets in priority order. The host
  doesn't charge identical sets, absent-target removals or full refusals.
  Honor host refusal/backoff; a newly woken process can still encounter the
  host's rate window. `TOO_MANY_EVENTS` (429) and `TOO_MANY_MARKS` (409) are not
  acknowledgements. Denial/revocation suspends publication; retry only against
  fresh, eligible state, without affecting reports or views. On stop the host
  removes the process's marks; restart has no held set and no persisted queue.
- Use the pinned SDK `createServiceHost({env}).setMark(target, mark)`; the only
  manifest contribution added is `contributes.marks: true`. The derived grant
  set changes from `sessions`, `service`, `opencodePlugin` to those three plus
  `marks`, with no change to scoped service permissions. Prior approval alone
  does not authorize the updated release; deferring isn't a rollback.
- The designer receives only `state` and whole-plan `counts`. Send a host icon,
  one of the SDK tones (`neutral`, `info`, `success`, `warning`, `error`), and a
  short, plain tooltip qualified as a **reported plan state** (SDK maximum
  200 code units). No private plan/task text or custom URL. The host owns the
  12 px icon, accessible label, overflow, visibility and activation of the
  existing Progress panel for that row. The SDK accepts one tooltip, not a
  per-device translation. In 2.8.2 source the actionable desktop mark is
  `button[type=button][data-guest-mark]`; mobile uses
  `span[role=img][data-guest-mark]`. Filter by the extension's guest ID within
  the intended session row; source inspection is not rendered proof.
