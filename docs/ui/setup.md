# Setup screens

What the Setup panel must show, send and refuse. The routes and their replies are in the [contract](../contracts.md#managed-delivery-revision-1), the installation lifecycle is in the [setup guide](../setup.md), and step recovery is in [managed steps](../../setup/managed-steps.md).

## Screens

Every Setup screen starts the same way: one badge, one heading and at most one line under it. The badge never carries meaning that the words do not. The board shows Setup as a centred card; the rail and narrow boards use the full width. While Setup is open, neither the board nor the rail also paints "not set up yet" or, on the rail, "No session selected".

| State | Shows, in order |
| --- | --- |
| First visit | what Agent Progress is for; the three things that Setup adds (folder, connection, recording) with the recording state; **Continue** (`setup-inspect`); **Use a different folder** (`setup-folder-choice`, closed); Details |
| Review | the numbered steps with the reviewed folder (`setup-review-folder`); the recording state; the full facts, closed; consent; **Start setup** and Cancel |
| Running or stopped | the current step; what the state means; a failure; the recording warning; every step with its mark; the actions; Details |
| Just finished | recording is on; the finished steps; what to try next (`setup-next`); **Show plans** (`setup-show-plans`), which only closes Setup |
| Set up earlier | recording and its control in one box; the progress folder; Storage; Details |
| Needs attention | what is wrong and what to do; the recovery action; Details |

The finished card belongs to the visit that finished setup. A later visit, or a change of recording, shows the ordinary status, except while recording is unconfirmed. Its text does not claim that a companion is loaded: it says what to do when no plan appears.

The words of these screens are in `ui/shared/setup-copy.ts`; copy that reviews, Troubleshooting and Reporting health share stays in `managed-copy.ts`.

## Managed setup

- **Gate.** Only `delivery.kind: managed` at revision 1 enables managed controls. Missing, old or unknown delivery metadata is unsupported: no managed mutation, and no fallback to a global installation.
- **Input.** The form accepts only an optional private store. The service resolves source roots and returns the exact reviewed targets. Typed input, and input the person cleared on purpose, survives hints, cancellation, failed or late inspection and refresh. Setup typing does not repaint. An account change retires reviews.
- **Status reads.** Status is read again with a successful visible list or search-freshness refresh. There is no other polling loop. A new store or binding retires old setup replies and asks for new status.
- **One request at a time.** An explicit Setup action waits for a passive status read already pending in the same frame, and the frame starts no passive read over an action. A queued step still needs the view that started it. The guest never retries. Other frames and callers are independent: the service lets one action wait briefly for a status read they started ([setup workers](../backend.md#setup-workers)), and can still refuse for other contention.
- **Consent.** A review explains full-user plugin and service privileges and the conditional lifecycle. After acknowledgement, a fresh start sends wire 2, a client operation ID, the opaque expected review identity and `confirmed: true`. It sends no paths and no replacement identities.
- **Capture controls.** The review says the consequence in one line and keeps the folders and the full wording in a closed disclosure (`setup-changes`). Negotiated controls use the same review, acknowledgement and Confirm/Cancel, then send the enable or disable route without a body and read status again. The server validates the current binding afresh. Older services keep the flow that echoes the reviewed store and nonce.
- **Never supplied.** The guest sends no executable bytes, no arbitrary roots and no global configuration edit.
- **Pending controls** keep focus and use `aria-disabled` and busy semantics with guarded activation, so a second press sends nothing.

### Status and recovery

- The view leads with the current state and the next action. A configured store in unverified folders is not shown as verified setup.
- **Switch to extension-managed capture** appears when a legacy migration is available or pending, on the rail too. Invalid or conflicting state offers no switch. Completion does not prove that a companion is loaded.
- An uncertain failure drops consent and reads status again before a new explicit inspection. There is no automatic retry, enable, global restoration or staging cleanup.
- Partial recovery says that capture is off and which files are kept. An interrupted removal can become an ownership conflict that needs separately authorised manual cleanup. A configuration lock kept after a crash stays busy and is never taken over.
- **Turn off capture stays available** for a verified managed store, even with an ownership or identity conflict or a failed inspection. It never becomes migration consent and never edits legacy files. Enable and migration stay unavailable.
- A failed inspection shows **inspection unavailable**, the fixed diagnostic and **Retry inspection** (`setup-retry`, state `setup-migration-unavailable`). It gives no ownership advice and claims no matching load. Retry only reads status.
- The last failed migration attempt is labelled separately with a fixed stage and code (`setup-last-action`) and what to do. A failed reply supplies this at once. A later successful managed action clears it. Current diagnostics do not repeat it.
- A refused health state, including a security or binding failure, never looks like ordinary "setup needed".
- A loaded companion that differs is only a warning. A match is not a heartbeat, an inventory or proof of progress. Copy distinguishes unknown, not observed, matching and different loads. Nothing promises an automatic restart or that every session is active.

### Details

For a configured Setup, one closed native **Details** disclosure (`setup-details`, `setup-details-summary`) follows the controls. It holds the status lines, one account-access sentence, up to two conditional lines and the guide link:

- the restart line, unless delivery is known to be a watched managed file (the service reports delivery as unknown today, so the line shows);
- the reload line, unless the loaded observation matches.

**How setup works** (`setup-guide-link`) asks the host opener once, on activation, to open the fixed public address of `docs/setup.md`. It makes no request on render, never uses `window.open`, is absent when the host has no opener, and shows a localized notice when refused.

An unconfigured or invalid Setup keeps the full account-access, delivery, restart, coverage and observation text in Details. Recording, recovery, mismatch warnings and the failure facts needed for Retry inspection always stay outside Details.

Setup copy must also keep these limits clear:

- With an unknown delivery mode, a watched file is disposed, but a caller-owned `OPENCODE_CONFIG` needs an explicit restart to add, remove or toggle the contribution.
- Binding and history survive disable and removal. Closing a view does not disable capture.
- Terminal, external or remote, isolated-space and VS Code runtimes are outside managed reach. Legacy copies and **Add to global config** copies can outlive the extension.
- A report held for permission cannot append after retirement, but its session may need an interruption. Graceful cancellation is not guaranteed.

### Focus

Cancel first owns confirmation focus, if the opener still had focus. Space toggles the acknowledgement, Enter confirms, Escape or Cancel returns to the opener. After a confirmed result focus returns to the opener, or to the Setup heading (`setup-status-heading`) if the opener is gone. Focus the person moved is never taken back.

### Storage

A verified managed Setup of a service with [`storageCare:1`](../contracts.md#storage-care-storagecare1) shows **Storage** (`setup-storage`, `ui/shared/storage-care.ts`) above Details: the size of the database, how much can be freed, **Compact**, and the clean-up backups with date and size.

- **Reads.** One read per visit to Setup, and one with every action. Nothing is read while Setup is closed or hidden. Only a running compaction is read again, twice a second.
- **Compact** (`storage-compact`) appears when there is something to free. Its confirmation says that history is kept, that reporting pauses briefly and that it is best done while no agents work. During it, this frame's passive status reads wait.
- **Results** come through one polite live region (`storage-status`). Each refusal says why and that nothing was changed. Only the reply to the request itself can refuse it; a failed later read is no answer. When the result cannot be known (no answer, `unknown`, or a service that started again), the text says that the database is either as before or compacted. The request is never repeated, only read again. A result from before this visit is not shown.
- **Backups.** The note says that they can still contain deleted plans. **Remove** and **Remove all** always ask first and say that it cannot be undone. Only names from the shown list are sent. The list read afterwards decides what the result says.
- **Focus.** A confirmation focuses Cancel. Escape or Cancel returns to the opener. After an action focus goes to the Storage heading (`storage-heading`).

## Step-by-step setup and migration

`managedMigrationSteps: 1` (wire 1) and `managedFreshSteps: 1` (wire 2) are negotiated separately. Both use one driver, one card and at most one request in flight.

- Opening or reopening only reads status. A capability never starts work.
- Without fresh support, the fresh action gives update-together guidance. It sends no mutation and does not fall back to an old route, on any system.
- **Progress folder** is behind **Use a different folder**, which a refused folder replaces with the open field. It starts empty and recommends leaving it empty. The path from read-only status is shown but not prefilled or sent back. A custom choice needs an absolute path to a private folder in the person's account. A relative path gets an inline hint and is not sent. A bare drive or filesystem root gets advice, and the service decides. A refusal keeps its fixed code beside the field.
- **Fresh review** shows a purpose sentence, up to four plain groups, the reviewed progress folder, an unchecked account-access consent and Start setup. The disclosure "What Setup changes on this computer" (`setup-changes`, `setup-changes-summary`) holds folders, proposed identities, version, store and source choices, the frozen plan, the capture consequence and delivery facts. Opening it is optional, grants nothing and does not change the review token. Stale reviewed facts still refuse.
- A retained store omits creation and capture effects, and a matching source omits registration. Setup leaves a retained store's recording setting as it was. The retained review shows the observed capture setting, or unknown. Proposed identities are not authority for a configured store.
- Fresh progress comes only from `delivery.freshProgress`; migration progress only from `migrationProgress`. Without a durable journal there is no progress. An absent fresh store reads unknown capture with partial-setup guidance, not corruption.

### Running

- Migration shows the current stage of nine, with a part number for removal batches. It never invents a file total or a percentage.
- Fresh setup groups its frozen plan as folder, connection, recording and check (`setup-fresh-groups`, `setup-fresh-group-{folder,connect,record,check}` with `data-state` and `aria-current="step"`). Empty groups are omitted. Requests, pause and resume stay per internal step. A group is complete only when all its steps are durably complete. The internal plan (`setup-fresh-plan`, `setup-fresh-plan-<stage>`) is in the disclosure.
- Pending, running, paused, stopped, failed, interrupted, capture review and complete are distinct states.
- **Recording is always stated** outside the disclosure (`setup-recording-state`): a plain line while running, or one conspicuous warning for off or unknown on pause, failure, reopening and completion. Migration keeps its conspicuous warning. Recovery actions come before Details. Completion does not prove a managed load.
- **Pause** waits for the step in flight. **Stop** keeps finished work and recovery state. Neither undoes work nor turns capture on. Continue, Resume and a new capture decision are explicit.
- A data reset in the same reading retires the step display but keeps Setup open. A change of account, authority or selection closes it.
- Closing, hiding or changing the view retires the attempt at once, without claiming cancellation or rollback. Hiding and showing cannot revive a held reply. Reopening reads status and needs Continue or Resume.
- A lost or invalid reply offers a status read, never an automatic retry or polling. Newer durable status replaces a stale local result; an equal sequence refreshes capture and recovery facts; an older sequence replaces nothing.
- A non-null reply error wins even over a replayed disposition: its stage, code and recovery text stay visible and no next step is queued.
- Port contention asks the person to close the program that uses the coordination port. An installation-change conflict asks for another folder check. Neither authorises takeover or cleanup.
- Focus goes to Cancel in review, Pause while running, the relevant recovery control after a stop, and Keep going/Cancel in the Pause or Stop confirmation. New warnings and failures are announced once, not on each repaint.

## Older setup helpers

`ui/shared/setup.ts` still holds rendering helpers for the older global installation. No view offers them: `setupBlock` always shows managed setup. If they are ever used again, these rules apply:

- Hints fill only untouched fields. Order: configured targets, then the person's edits (a deliberate clear counts), then suggestions. An unknown hint never wipes an earlier one. The guest never guesses paths.
- Nothing is written before review. Install and update need the acknowledgement and send exactly the inspected roots. Disable, enable, remove and update from the configured state send only `{confirmed: true}`, so they cannot change folders silently.
- Bodies contain only `configRoot`, `dataRoot`, `storeRoot` (all or none) and `confirmed`.
- Installed files are never presented as active, and nothing is restarted. The reload notice clears only on a matching observed load. Missing comparison data means unknown, never "up to date".
- A downgrade is named as a switch to an older companion, never as an upgrade.
- Remove capture before uninstalling the extension: the host has no uninstall hook, so nothing is cleaned up automatically. History is always kept.

## Troubleshooting and reporting health

**Settings → Troubleshooting** works even when the normal read fails or Setup is incomplete. The observations are defined in the [contract](../contracts.md#reporting-health-observations).

- Opening it, or **Check again**, makes one bounded read-only check. Delivery, matching load, capture, recorded revision and viewer freshness stay separate. A different load is a warning and does not block authorised reporting. A match is not proof that every instance or child session has the tool.
- **Copy support summary** is explicit and confirms only after the host has [copied it](summaries-sessions.md#preview-and-copy); otherwise the preview text is to be selected. It holds fixed observation values and a version, with no plan text or file paths. Existing lines keep their order and values; new facts are added after them. Nothing is uploaded, cached, repaired or restarted.
- **Advanced details** (`advanced-details`) is the one place for source and store IDs, binding, plan and structural revisions, paths, capture state and hash, coverage, diagnostics, report authorship and count reasons. Work Status has none of it.
- A change of account, store, source, selection, filters, search or capture retires the check.

![Troubleshooting with Advanced details expanded at phone width in dark theme (synthetic example)](../images/reporting-health.png)

## Extension updates

OpenChamber owns updates, in **Settings → Extensions**. No guest shows an update notice, reads a remote version, stores a dismissal or requests `/v1/extension-update` ([retired](../contracts.md#retired-extension-update-route)). Old dismissal data stays unused. See [updates](../setup.md#updates-observations-and-integrity).
