# Design

## Read the report for this plan, not the activity around it

Use one pure guest-side decision for both `ui/status/main.ts` and the rail/board `ProgressShell`. Evaluate the rules in the spec from top to bottom. A closed lifecycle is decisive. On an active plan, surface a request for the reader first. Otherwise call the **plan** blocked only if every remaining actionable task is explicitly blocked: a blocked branch need not stop parallel work. These reports outrank age. “Idle” describes a gap in reports, even if the last report listed a working task. “In progress” is the remaining active lifecycle, not a claim that any task or agent is running. An active plan can therefore read **In progress · 3/3** until a finished outcome is recorded.

Use the existing inbox membership and device-hide rules. Inspect only count-authoritative, non-hidden Needs you rows for the displayed source-qualified plan, matching its progress and cleanup revisions in this store/binding. The session count in Work Status can be positive because of a *different* plan; the board count can cover the entire source. Neither is an input. One matching row suffices even in an incomplete window; a row retained only to keep the inbox readable during recheck does not. Reuse the existing partition/scoping owners; do not classify from task titles, blocker prose, the presence of a question in chat, or the live roster.

For **Blocked**, use existing complete, matching task detail and whole-plan counts (`summarize`); the zero used for a missing blocked breakdown is not evidence. For **Idle**, call `quietDays` on the plan’s stored report time, not the one-hour age-line check. Keep the factual age available with the label. The rail/board already recheck quiet age on refresh; Work Status’s successful-refresh hook currently checks only age-line visibility. Reevaluate the displayed classification there too, including when the report is unchanged. Do not enable quiet filtering in Work Status, invalidate every poll or create a timer.

Use only facts admitted for the frame’s current reading. If task detail or inbox evidence is missing, skip the rule that needs it; keep independent lifecycle/age evidence and all existing read qualifications. A retained snapshot on a failed refresh or with recording off describes the last recorded state, not a newly observed wait or resolution. No readable plan means no word. Selecting another plan or receiving a new revision must not borrow the previous reading’s state.

## One headline, not another chip

Make the word and count the first information in the **plan content**, in visual and reading order, ahead of the title. Do not move the rail’s chooser or board’s library controls. Reuse the existing progress count: keep the unbroken localized fraction, zero-total prose, skipped-task treatment, bar and accessible summary. Keep the title and picker operable. Move the closed outcome out of Work Status’s activity line and replace the redundant closed badge in the affected header; do not show “Done” and “Finished” for the same plan there. Keep live/session activity and its existing count actions separate. Do not change the lifecycle vocabulary in History, list rows or other surfaces.

Use ordinary text in the existing hierarchy, host theme tokens and the effective guest language. Let text wrap naturally on narrow frames without splitting a numeric fraction. No coloured dot as a substitute for words, new focus stop, alert or repeated announcement on refresh. Including the current board detail avoids two versions of its shared header; repeating the word in every library row would add noise. Archive is a historical reading, not a current-work surface.

## Compatibility and rollback

All inputs already reach the guest; no service call, protocol negotiation, migration or persistence is added. An older service without usable inbox evidence still supplies lifecycle and counts; its existing unavailable state remains honest. Reverting the guest presentation restores the old headers without touching reported tasks, inbox items or preferences.
