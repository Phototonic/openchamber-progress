## 1. Publish the read contract

- [ ] 1.1 Define the optional, pinned turn observation and its absence/retirement semantics in the shared v2 types and `docs/contracts.md`. Include ordinary and search-selected freshness at unchanged revision. Freeze this interface before its service and guest consumers; keep it out of reports, receipts and snapshots.

## 2. Service subscription and verified observations

- [ ] 2.1 Declare the three metadata-only events on the existing service. Add the authenticated bounded wire-v1 handler, validate through the pinned SDK, and exercise the actual minimum-host parser, grant-scope comparison and dispatcher against a disposable HTTP service with no frame. Check that the old scope cannot deliver, the widened approved scope can, and no transcript grant was added.
- [ ] 2.2 Match verified source/actor and current plan/task links, pin a complete count, and implement bounded cache replacement, replay/ordering fences and retirement. Expose matching annotations via the existing reads. Document delivery, bounds and idle restart in `docs/backend.md`, and approval wording, deferral and the unchanged floor in `docs/compatibility.md`.
- [ ] 2.3 Exercise real authenticated HTTP and disposable storage: main finish, linked child failure, sibling and same-ID foreign-source exclusions, zero, same-status report, task moving on, start without revision, stale/duplicate end, restart, capacity and malformed/missing evidence. Check the ordinary and search-selected read after each meaningful transition and verify unchanged report state/history. Include wrong bearer, version and oversized body refusals without logging event data.

## 3. Selected-plan line

- [ ] 3.1 Against the published interface, validate the optional annotation and update the shared rail/board presentation on the existing refresh path. Keep focus, report-age and retry wording, filters and Work Status intact. Use localized singular/plural counts for English, Russian and Simplified Chinese. Update `docs/ui.md`.
- [ ] 3.2 In disposable Chromium, open the plan on the rail and from board search; observe a terminal event and a clearing start without a new report, then switch to an unrelated plan. Check an old report, a failed read, a narrow width and a language change. Capture representative shown and cleared states. The UI can use contract fixtures while the service work proceeds.

## 4. Join and verify

- [ ] 4.1 Join the service and guest against the same synthetic plan. Deliver an event while both readers are closed, idle-stop/restart the disposable service, open the reader and verify the count; report again and verify removal. Check old-service/new-guest and new-service/old-guest behavior. Use no live profile, production credentials or model.
- [ ] 4.2 Run root and UI typechecks, build the existing outputs before bundle-dependent checks, and verify the packaged manifest retains the subscription and the nine-entry inventory. Keep generated outputs out of the development change. Report the scope of each check separately from a native host installation.
