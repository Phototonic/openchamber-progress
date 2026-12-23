# Testing the interface

`tests/browser/driver-manifest.ts` lists every rendered driver, its arguments, build needs, usual time and timeout, or says why it is not run automatically. [CONTRIBUTING](../../CONTRIBUTING.md) has the commands. This page holds only what those two do not say.

## Rules for drivers

- Use only synthetic data, disposable stores and services, and a fresh Chromium profile. Never download a browser, attach to a running one, use a live host profile or call a paid model. Stop only what the driver started. Keep artifacts, logs and stores out of the repository.
- A missed limit fails. Do not retry it away, drop it, lengthen a window or lower a threshold; report it.
- `shot --size` only emulates a size for one picture. Use `viewport` for interaction at that size, and never claim phone interaction from a `shot`.
- A driver that presses a copy button answers with `host-clipboard.ts`: the fake host copies, and the browser's clipboard refuses in the frame, as in OpenChamber. Never give the frame a clipboard.
- Count requests by when they were sent. A label-ticker update is not a repaint.

## What the checks prove

Browser drivers use a synthetic host with isolated Chromium. They do not prove native host behaviour, a relay, a physical phone, its keyboard, or screen-reader speech. Touch emulation cannot show that a tap after a map pan works on a phone. Say so when you report results. Checks on real hosts are in [compatibility](../compatibility.md).

Known gaps:

- Project plans, change digests, search and phone layout have not been checked on a native host or relay beyond what compatibility records.
- Running and waiting labels on a real host need sessions driven by a model.

## Large-plan and large-library limits

`tests/fixtures/large-plan.ts` is described in the [backend guide](../backend.md#deterministic-large-plan-qa-fixture). In its measured mode, median load is at most 2,000 ms, a loaded action 500 ms, and each replay observation 8,000 ms. These are local guardrails, not a product promise.

`tests/browser/large-library-gate.ts <before> <after-1> <after-2> <after-3>` compares one baseline with the median of three runs of `large-library-qa.ts`:

| Measure | Limit |
| --- | --- |
| Board idle and drag, total long tasks | 1,000 ms |
| Board idle and keyboard, longest task | 250 ms |
| Board drag and wheel, p99 frame gap | 150 ms |
| Board cold selection | 1,500 ms |
| Scrollbar distance | at least 90% of the paused control, with the same connected element |
| Rail, every window | no long tasks, p99 50 ms |
| Requests per complete refresh | no increase; polling follows the 3-second cadence within one tick |

- The driver itself fails when a surface is blocked for more than 400 ms at once in any window, without a baseline.
- The baseline must show the old stall (board idle long tasks of at least 4,000 ms with a smooth rail) and at least two list starts in its idle window.
- Run reads per window are printed for information. They are never compared and never change the exit status, because the log cannot say which refresh caused them.
- A figure that cannot be compared is **unverified**, neither passed nor failed, with exit status 2. A failure or an abort gives 1.
- To record a baseline, run the current driver against an older interface. Check out `v1.5.0` in a disposable detached worktree and pass it as `--guest-root` without `--source`. If a step cannot run there, build guests from the parent of `095a3e9`. As a last resort, overlay the driver and its fixtures on that source. Run the candidates with `--source`, one at a time.
