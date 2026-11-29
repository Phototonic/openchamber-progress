## 1. Shared report interpretation

- [x] 1.1 Provide one pure state decision and localized label for the displayed plan. Reuse the existing lifecycle, per-plan inbox membership/count authority, complete detail and quiet-age rules. No I/O, stored state or live activity inputs.
- [x] 1.2 Table-test the ordered rules: closed outcomes with leftover tasks, active all-done, pending only, all remaining blocked vs mixed working/blocked, a qualifying request on a quiet plan, and just below/at seven days plus invalid/future time. Test the evidence join with two plans, a device-hidden row, a positive incomplete window and a retained or mismatched row; missing detail must not prove Blocked.

## 2. Present the word beside the count

- [ ] 2.1 **Designer — Work Status.** Use the shared decision from 1.1 in the featured-plan progress row. Keep the title/picker, bar, count semantics, scoped activity, failure lines and height sync; update the word at the quiet boundary on existing refresh. Adapt `status-card.test.ts` to check the new location of closed outcomes and separation of selected-plan state from session counts.
- [ ] 2.2 **Designer — rail and board.** Using the same decision, update the shared selected-plan header for non-archived plans. Keep one word/count pair, not a second fraction, chip or closed badge. Keep the title, controls, quiet-age explanation, bar and legend; leave board rows and archived headers unchanged. This header and the status entry can be worked on independently after 1.1.

## 3. Verify the rendered reading and update the guide

- [ ] 3.1 Update `docs/ui.md` for the vocabulary, precedence, scopes and reading order. Build with `bun run build:all` before checks consuming bundles or the service; keep the existing nine generated outputs out of the development change.
- [ ] 3.2 **Designer — rendered checks.** Extend the disposable Chromium Work Status and inbox guest fixtures (`design-status-qa.ts` and `needs-you-inbox-qa.ts`). Select two recent plans in one session, each with one done task: A’s other task is an eligible review request; B’s is pending. In the three guests, A leads with Waiting for you and B with In progress, each beside the same 1/2 (`[data-testid="counts"]`); the session or board inbox still counts A while B is selected. Hide the request on the device and refresh: A now says Blocked, still 1/2. Confirm that the picker, count action and tab order still work.
- [ ] 3.3 Exercise en, ru and zh-CN, including the longest label at 190 CSS pixels in Work Status, a phone-width rail and desktop board in the existing light/dark fixtures. Inspect text order and accessible progress facts, no clipped label/fraction or extra horizontal scroll, and no duplicate closed outcome. Keep representative screenshots of the waiting card, narrow rail and board header in the driver’s external artifact directory. Use only synthetic reports and disposable profiles.
