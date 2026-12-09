## 1. Shared menu and overlay primitives

- [x] 1.1 Extend the surface menu with nested drill-in lists that return to their parent, a trailing value on a row and a caller-supplied identity for a further instance; keep existing row IDs, keyboard behaviour, one-popup rule and 44 CSS pixel coarse rows.
- [x] 1.2 Add painted non-modal dialog and sheet helpers whose open state belongs to a frame-level owner keyed by the reading, with explicit-open focus, Escape and Close returning to the trigger, and scroll and focus kept across a same-reading repaint.
- [x] 1.3 Cover both with unit tests and one rendered check: keyboard paths, focus return, repaint while open, change of reading while open, forced colours.

## 2. Defects that need no redesign

- [x] 2.1 Reproduce the setup-not-done state against a disposable, unconfigured build of the real service (never a live profile) and record whether the rail and board show no Set up action and the board shows unrelated help. Drop 2.2 if it does not reproduce.
- [x] 2.2 With a regression check that fails first, give the rail and board one Set up action that opens Setup and reads status only, and replace the board's unrelated help text, in three languages.
- [x] 2.3 With a regression test that fails first, show no number or badge on the board's Needs you entry after a complete read that finds nothing; keep the opened list's statement that nothing needs the user and every incomplete, stale and failed state.

## 3. Plan header line

- [x] 3.1 Show the selected plan's title in the chooser and keep the position in its accessible name and options; with a single plan show the title as text on the same line; remove the separate title line on the rail.
- [x] 3.2 Keep the rail's `plan-title` heading as the recovered-read focus target (visually hidden beside a chooser, visible with a single plan); keep the age, span, source-warning and turn-observation facts visible on the metadata line, wrapping as whole items. Put the state pill, linked chips and whole-plan count on one line (label then count in reading order) on the rail, and title, pill, count and More on one line on the board; remove the visible linked-chips label, keeping it as the group's accessible name.
- [x] 3.3 Remove the counts line under the bar; keep every per-state count in the bar's accessible summary; keep the header height stable while detail loads.
- [x] 3.4 Fix the separator that starts a wrapped metadata line, with a rendered check that fails first at phone width.
- [x] 3.5 Assert fit by measurement at 390, 375 and 320 CSS pixels in English, Russian and Simplified Chinese with the longest state label, a long title, several chips, a source warning and a stale update age; capture dark, light and phone before and after, including Map view with the map frame's height unchanged where the rail has no footer bar or the frame already clears it (with a bar, the frame ends at or above the bar's top; see design, Rail footer).

## 4. One menu and the summary dialog

- [x] 4.1 Move Copy update, Handoff note, Preview completions, Hide quiet plans and Settings (Language, Setup, Troubleshooting) into rail More; keep More present without a plan with the quiet choice and Settings; remove the rail's gear, switch and text buttons.
- [x] 4.2 Give board plan More the plan actions (Copy update, Handoff note, Preview completions, Sessions, Finish as cancelled); keep the board's Settings gear. Preview completions switches to List and opens the preview through the shell's view change, List shows its existing toggle only while the preview is open, as its close control, and incomplete coverage keeps the preview-unavailable note.
- [x] 4.3 Open summaries as the labelled dialog, keeping loading, retry and summary-only states and exact-copy behaviour; return focus to More.
- [x] 4.4 Return Setup and Troubleshooting to their actual opener on each surface; keep the language note for hosts without device storage as the one accessible explanation.
- [x] 4.5 Update the affected unit tests and rendered drivers (shell, preview summaries, interface language, quiet plans, plan relations, joint completion preview) and run the preview-summaries, language-reading and quiet-plans drivers locally.

## 5. Board library controls

- [x] 5.1 Add the Plans menu with Select plans, the Tidy entry and Insights, the first and last under their existing eligibility and the Tidy entry under the cleanup capability only; name the Tidy entry for the current view ("Archive closed plans…" in Current); keep the selection bar's Done control visible while selecting; make the Plans trigger the cleanup focus target with the existing deferral rules.
- [x] 5.2 Move Hide quiet plans into Filters with its tooltip and description; remove the idle help paragraphs, keeping the matching rule as the search field's accessible description and the submitted-search scope line.
- [x] 5.3 Show search results by title, with an identifier only when it is what matched, and the whole-plan count in browse-row form.
- [x] 5.4 Put the narrow board's chooser and Plans menu on one header row; make any count beside the chooser the list's own active count, and make the chooser's accessible name state the title and that count with no position.
- [x] 5.5 Remove the sentence under the board heading that restates what opening a plan does, and the two Insights lines that explain overlapping waits and list figures that do not exist; keep the coverage column.
- [x] 5.6 Update cleanup, selection, search, quiet-plan and phone-layout tests and drivers, including the cleanup focus scenarios; run the cleanup driver locally.

## 6. Reading views

- [x] 6.1 Replace List's help-and-filters disclosure with one unfinished-only toggle at the end of the view row; leave the map's own control untouched.
- [x] 6.2 Remove row chevrons, keeping whole-row expansion, keyboard behaviour and the expanded state.
- [x] 6.3 Shorten the opened task's reporter line and omit the assignee line only when there is neither a recorded assignee nor a linked session; keep "No prerequisites recorded" and its ⓘ.
- [x] 6.4 Mount Activity collapsed under Revisions on both surfaces, with task IDs behind one control; keep its paged read contract, make no request while closed and save no review point.
- [x] 6.5 Show History row counts only where they change, with full totals as each row's accessible text and in full on the oldest row and after a gap.
- [x] 6.6 Shorten the captured document's age line to "not rechecked" with the full statement as accessible text.
- [x] 6.7 Update plan-activity, task-report-history, needs-you, change-digest and document tests and drivers; run the plan-activity and change-digests drivers locally.

## 7. Rail footer and board sub-agent line

- [x] 7.1 Build the rail footer bar with the sub-agent and Needs you entries under their existing presence rules, in all four plan views and not on the surface panels; keep the incomplete-count indicator last in the reading content, directly above the bar; open each list in its sheet; keep failed and stale lines with retries visible at the bar; word an empty-but-recorded sub-agent entry "Nothing running now" or "None seen running".
- [x] 7.2 Stop restoring rail expansion from storage without rewriting the stored value; keep board expansion as it is.
- [x] 7.3 Turn the board's sub-agent section into one line under the plan that expands in place.
- [x] 7.4 Verify phone insets and on-screen keyboard, repaint and change of reading while a sheet is open, and plural forms in three languages; capture the rail in Map view before and after, with the map frame unchanged where the rail has no bar or the frame already clears it, and otherwise ending at or above the bar's top (raised with the keyboard), never below 96 CSS pixels.
- [x] 7.5 Update inbox, sub-agent activity, incomplete-count and release-journey tests and drivers.

## 8. Panel text

- [x] 8.1 Reduce the configured Setup status details to the status lines, the full-access sentence, the two conditional lines and the guide link; leave review and confirmation steps unchanged; confirm the setup guide states everything removed. Change Setup's own presentation only: shared copy that Troubleshooting's Advanced details and Reporting health reuse stays byte-for-byte unchanged.
- [x] 8.2 Reduce Troubleshooting's introduction to the one sentence; leave the support summary and Advanced details unchanged.
- [x] 8.3 Move the Mark reviewed scope statement onto the control as tooltip and accessible description; keep the warnings visible.
- [x] 8.4 Replace the comparison heading, sentence and button with one Compare versions control.
- [x] 8.5 Update managed-setup, managed-companion, capture-comparison, change-digest and reporting-health tests and drivers.

## 9. Dependency map

- [x] 9.1 Confirm in code why the opening view and Focus current work leave empty grid on the rail and hold the card to one side on a phone, with a failing check for each, before changing anything.
- [x] 9.2 Clamp the current-work frame to the plan's content, show all rows when they fit, start the current row at the top otherwise and centre the card horizontally; keep opening and Focus current work identical and every existing opening guarantee.
- [x] 9.3 Remove the Fit caption with its strings and hook; state the task count in the Fit control's name and tooltip in three languages.
- [x] 9.4 Fade cut-off content over 36 CSS pixels at the left and right edges of the content layer, per side, with no fade in forced colours, undimmed focus and selection, and no fade on an edge the board's open selection panel covers.
- [x] 9.5 Shorten the help's key hints and arrow legend in three languages within the existing one-line, two-line and touch-line limits, keeping the reported-work wording and the bar, dash and quiet-arrow meanings; update the checks that pin the old strings.
- [x] 9.6 Leave card size, card content, the card's prerequisite line and the toolbar unchanged; extend the opening unit tests and rendered driver; replace the phone driver's prerequisite-visibility assertion with the centring check; update the guide text and illustrations that describe the old phone framing; verify rail 390 fine pointer, phone 375 coarse pointer, dark, light and Russian with long task titles.

## 10. Documents and proof

- [x] 10.1 In each pull request, update `docs/ui.md` (surfaces, shared shell, state word, menus, list, activity, board search, summaries, Needs you, sub-agents, cleanup, setup UI, honest states, dependency map and the test-hook contract) for the behaviour it changes.
- [x] 10.2 Correct navigation text in `README.md` and `docs/setup.md` that names the Settings gear, header buttons, Hide quiet beside search, Tidy or List Activity, with the unit that moves the control.
- [x] 10.3 After the last unit, regenerate the guide and README illustrations from synthetic fixtures and remove superseded styles, strings and hooks.
- [x] 10.4 Run type checks for both projects, the browser unit tests, the fast suite and every rendered driver the weekly workflow runs; build locally and commit no generated runtime output on the development branch.
- [ ] 10.5 Validate this change strictly and obtain the owner's review of the captures for Setup, Troubleshooting, History, Document and the phone layouts, which were approved from a written description.

## 11. Sub-agent cards and shorter reporter lines

This section follows section 7 and comes before the illustrations and full proof of 10.3 to 10.5.

- [x] 11.1 Give the roster model one presentation field naming each row's chip (waiting for you, running, failed, interrupted, finished, idle, not confirmed, unknown), covering running again, launches that are requested, unconfirmed or failed, and children the host lists without a run record; change no count, featured set, ordering or recorded word, and cover the mapping with unit tests.
- [x] 11.2 Rebuild the sub-agent list in the rail sheet and under the board line as one card per sub-agent: the title on at most two lines, one chip, and one line with "from {parent}", the agent type and one host time worded by its source. Order cards waiting for you, failed, running, idle, interrupted; leave the count line and the footer entry unchanged.
- [x] 11.3 Fold recorded finished and unknown runs into one quiet group whose summary states those counts with their plus marks, with divided rows in one container and the existing pager as its last control. Keep the group whenever it has rows or a pager, make no extra read, and show a paged-in failed or interrupted run as a card while focus stays on the pager.
- [x] 11.4 Show Run, Says and Task in the opened card with clock times and one bordered Open button, without repeating the agent type or parent. Move "requested during this plan" into one ⓘ sentence, keep "from session history", and add the no-link line only where there is neither a recorded association nor a reported task.
- [x] 11.5 Give card summaries comma-separated accessible names; keep the nesting level, native disclosure behaviour and open state through a refresh; add the waiting and failed edge, tighter rail padding, the narrow chip fallback, 44 CSS pixel coarse targets and forced-colours borders.
- [x] 11.6 Word the blocker-detail lines and Activity rows with the short "from …" and "via … for …" phrases in three languages through their own strings; drop Activity's "Reported by:" label; leave the plain "Reported by" line, the task-report history wording and the map's report copy unchanged.
- [x] 11.7 Update the UI guide (Sub-agents, the Blocked row, the Progress list row, Activity and the test-hook contract) and remove the strings, styles and hooks this section supersedes.
- [x] 11.8 Update the sub-agent activity, rail footer, incomplete-count, Needs you and plan-activity tests and drivers, including the check that would otherwise pass without finding the old blocker wording; confirm the task-report history driver passes unchanged.
- [x] 11.9 Capture the cards, collapsed and opened, on the board at 1100 CSS pixels and at 375 CSS pixels with a touch pointer, and on the rail at 390 and 320 CSS pixels in English, Russian and Simplified Chinese, light and dark, and in forced colours; assert fit by measurement; validate this change strictly and commit no generated runtime output on the development branch.
