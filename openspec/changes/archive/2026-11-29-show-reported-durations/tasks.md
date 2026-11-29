## 1. Freeze the read contract

- [x] 1.1 Announce the additive detail read in `docs/contracts.md` and define its capability, first-page option, optional duration values and bounds in the shared types. Keep protocol/schema 2, the existing timing contracts and all report inputs unchanged. This contract lets service and guest development proceed against the same fixture shape.

## 2. Data: derive the reported spans

- [x] 2.1 Extend the service's first-page detail projection. Use the revision-one report and pinned last-report time for the plan; use the bounded shared history walk for current done tasks. Respect attempt boundaries, cancellation vs report time, identity, byte limits and read-only admission. Document the derivation and limits in `docs/backend.md`.
- [x] 2.2 Extend the real SQLite/HTTP timing checks with controlled report times: concurrent tasks, wait/resume, repeated done and replay, atomic finish, reopen with/without working, skip and ID reuse, automatic binding and user cancellation. Assert both the requested values and the absence of duration data on ordinary or continuation reads. Exercise a paged large plan and a capped or damaged proof; verify unknown without losing an independently known span or disturbing existing working/blocked timing.

## 3. UI: read the result in the rail and board

- [x] 3.1 Against the frozen contract, validate the optional projection in the guest adapter, carry it only with complete matching detail, and extend the shared header and Done rows. Use existing formatting and host tokens in en, ru and zh-CN. Update `docs/ui.md`; leave active timers, filters, counts, exports and Work Status alone.
- [x] 3.2 Add focused guest checks for absent support, invalid values, a revision restart, a short measured span and unknown. Verify that language changes and elapsed wall-clock time reformat or preserve fixed values without advancing them. Switch the consumer to the capability-gated first-page option once the producer's wire proof passes.

## 4. Verify the joined reading

- [x] 4.1 Build locally with `bun run build:all`. In disposable Chromium with synthetic reports and a disposable service, select the plan, open Done on rail and board, switch language, then reopen and finish a task. Check the header and row times, unknown and skipped states, accessible wording, a narrow translated layout and no duration requests on fold/clock changes. Save representative known/unknown screenshots in an external artifact directory. Keep generated bundles and evidence out of the development change.
