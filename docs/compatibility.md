# Compatibility

What Agent Progress supports, what was tested on real hosts, what those tests do not prove, and what
happens when versions are mixed. Setup steps are in the [setup guide](setup.md). Commands for
contributors are in [CONTRIBUTING.md](../CONTRIBUTING.md#local-development).

| Topic | Section |
| --- | --- |
| Versions, permissions, host limits | [Current use and development](#current-use-and-development) |
| Managed companion, updates | [Managed companion and updates](#managed-companion-and-updates) |
| Composer, reports in chat, native sub-agents | [Real-host checks](#real-host-checks) |
| OpenSpec releases and command forms | [OpenSpec change reading](#openspec-change-reading) |
| Beads releases and stores | [Beads issue reading](#beads-issue-reading) |
| Windows | [Native Windows verification](#native-windows-verification) |
| Guidance and resume notes | [Companion guidance on real hosts](#companion-guidance-on-real-hosts) |
| Older versions and rollback | [Mixed versions and rollback](#mixed-versions-and-rollback) |

## Current use and development

| Part | Version |
| --- | --- |
| OpenChamber | 2.10.2 or later. An older one refuses the package and keeps the installed version; 2.8.2 does so with an [unclear message](setup.md#approve-new-permissions-after-an-update). |
| OpenCode | 2.2.4 or later |
| Build SDK | exactly `@openchamber/sdk` 2.11.1 |
| Companion build | exactly `@opencode/plugin` 2.5.1 |

- The versions are separate values. A newer build SDK does not raise the OpenChamber floor, and a newer
  plugin package does not raise the OpenCode requirement.
- The floor is a requirement, not a claim that every later host or platform was tested. If you cannot
  update OpenChamber, use an earlier Agent Progress release that supports it.
- `dev` holds source only. Install from the default branch, `#main` or a published tag, never `#dev`.
  See the [promotion guide](../CONTRIBUTING.md#versioned-main-promotions-and-releases).
- A checkout with the same version number as a release is not a tested release.
- Results from web, desktop, Linux, Windows and macOS do not stand in for each other. No test here
  certifies desktop builds, macOS, a relay, a remote host or a physical phone. The owner accepted the
  phone surfaces for release without a physical-phone check first.

### Build SDK and host floor

The floor is 2.10.2, the first OpenChamber version that knows both the project knowledge and the workflow run
permission. The build SDK is 2.11.1. Compare a newer SDK's messages with the floor's schema, and do not call a newer
feature without a fallback.

2.11.1 adds one message this extension sends: `status-summary`, the text beside a folded section. It is sent only when the
host reports `features.statusSummary`. OpenChamber 2.10.2 does not, so it is never asked and shows the title alone, as
before. See [Folded](ui/work-status.md#folded). The manifest uses nothing that is new in 2.11.

### Companion build newer than the oldest OpenCode

The companion bundles small parts of `@opencode/plugin` 2.5.1 and still targets OpenCode 2.2.4. Every
hook, event and registration it uses exists in 2.2.4. It does not read the optional tool details that
newer versions add. The [host release rehearsal](#host-release-rehearsal) runs it on 2.2.4.
OpenChamber 2.10.2 itself is built with OpenCode 2.5.1 and also starts 2.2.4.

### Host release rehearsal

[`bun run verify:host`](../CONTRIBUTING.md#rehearse-a-release-on-real-hosts) ran on Linux x64 on
2027-01-01 against 2.0.1, updating from 2.0.0, with official release builds and without a network,
browser or model. **OpenChamber 2.10.2 with OpenCode 2.2.4** (the oldest pair) and
**OpenChamber 2.11.1 with OpenCode 2.6.6** each passed all 17 checks: folder, ZIP and Git installers,
first install, update and uninstall on a running host, the native-only backend tests, and refusal of
three damaged packages. On the same day
[`bun run verify:newest`](../CONTRIBUTING.md#check-against-the-newest-openchamber) passed the same 17 checks on
**OpenChamber 2.12.1 with OpenCode 2.6.7**, and there the Work Status section, the side panel and the board were
also opened in headless Chromium. The same checks and pictures passed once on a preview build, OpenChamber
2.12.2-canary.20261231.77 with **OpenCode 2.7.0**, with the version check of the test script widened to accept
it. Desktop builds, Windows and macOS are not covered.

### OpenCode tool changes after 2.2.4

- **`write` and `edit`, from 2.3.0.** A success is one fixed line of text instead of a structured
  result; `edit` still lists its changed file in `metadata`. A failed or refused call is an error
  without a result. Neither tool has a partial or multi-file success. Both forms must be recognised.
  Releases up to 1.12.1 do not know the text form, so there they never add the reminder after a plan
  document edit.
- **`subagent`, from 2.3.0.** Every child is detached. The dispatch returns `running` at once, the end
  of a child wakes its parent, and interrupting the parent does not stop the child. The child is
  recorded as running until it ends, and its task stays assigned. On 2.2.4 the interruption stops the
  child, and a dispatch that did not return assigns nothing.
- **Code Mode, from 2.3.1.** A tool call made by a script has its own call ID. Session, message and
  agent are the same, so a reminder still reaches the right agent once.
- Children that a script starts without the `subagent` tool are not recorded as dispatches. That option
  is off in these releases.

### Git installs

The host accepts private and loopback Git servers and SSH aliases, disables HTTPS redirects and refuses
credentials inside HTTPS Git URLs. That is host policy, not a permission of Agent Progress. Our Git gate
uses the real installer with one local repository. It does not certify network policy or access to any
Git server. The README gives a Git URL to copy, not an install button, because GitHub removes links with a
custom scheme.

### Project knowledge and workflow runs

Both need OpenChamber 2.10.2 and one new approval; see
[Approve new permissions after an update](setup.md#approve-new-permissions-after-an-update) and
[Host permissions](contracts.md#host-permissions). Seen on isolated 2.10.2 web:

- Approval is all or nothing. After the update the whole extension is off until the user approves it again:
  no icon, board, service, companion or marks. The only sign is **Needs approval** on its card. To approve,
  open **Settings → Extensions → Agent progress → Review permissions → Allow and enable**.
- Workflow runs are `unavailable` while the workflow feature is off, and for a session on a paired machine
  they are not supported.
- A run opens in the Workflows panel from the sidebar and beside the full page, which stays open. OpenChamber
  refuses a run of another project than the open chat's, and any run while the full page covers a Workflows
  panel docked at the bottom. **Open session** leads out of both.
- After a restart of OpenChamber or OpenCode, a run can stay on Running with nothing working on it.
- Changing one frame's project, session or server can end its subscriptions without a message.
- Step progress of a plan that an agent edits as a file appears on the next change in Project knowledge,
  window focus or reconnect.

### Answers in Needs you

[Answering](ui/needs-you.md#answering) needs no new permission and no newer host than 2.10.2. Measured in isolated
OpenChamber 2.10.2 and 2.11.1 (web build, headless Chromium), first with a probe and then with the finished feature:

- A draft added after the host names the opened chat as visible lands there, after a draft that is already in it.
- The full page closes 20 to 30 ms after it opens a chat. A draft it adds later is lost; one added earlier lands in the chat before.
  An item handed to the side panel arrives, several times, whether the panel was open, closed or never opened.
- On desktop the side panel reloads when a chat of another project or worktree opens, and a draft added then is lost without an error.
- A sub-agent chat has no message box. The host keeps the draft and puts it into the next chat that is opened.
- OpenChamber selects the text of a message box some 60 ms after it opens the chat, also without the extension. A draft added 250 ms after the chat is visible leaves no selection.
- A side panel in its own window gets no session list: it stays on loading. The reported plan works there, but the panel does not know which folder it stands in, so **Project plans** is not offered, no running sub-agent is counted, and **Counts may be incomplete** and a plus at **Needs you** stay. A draft added there is reported as added and reaches no chat.
- After a reload of the app, a side panel tied to a session names that session whatever chat opens, until the panel is opened without options.
- The extension's frames have no clipboard permission; the host's `writeClipboard` works. It takes 32,000 characters; one more and it neither copies nor answers. Every copy button therefore [goes through it](ui/summaries-sessions.md#preview-and-copy).
- Hosts with the page guard (`pageDirtyGuard`) ask before they leave a full page that holds an unsent answer.

### Mark on the side panel's icon

The [dot for items that newly need the person](ui/needs-you.md#mark-on-the-closed-panels-icon) uses the host's `setBadge`. It
needs no permission, manifest entry or newer host than 2.10.2. Read in the source of OpenChamber 2.10.2 and 2.11.2, where it is the same, and
seen on isolated 2.10.2 and 2.11.1 (web build, headless Chromium): the dot and **1 item** on the closed panel's icon, and none after an answer or on opening the panel.

- The host draws a 6 px dot, not the number. The tooltip and the accessible name add **1 item** or **2 items**; an extension cannot choose the words. The phone's drawer reads the same number.
- It draws the dot only while the panel is not the shown one, and clears the number on a click on the icon and when a panel frame loads. It does not clear it when a panel that was kept is opened another way, or when items are resolved, so the extension does.
- There is one number per extension, in memory only, and the last writer wins. A background frame lives only for one action and a service has no such call, so only an open frame can write it.
- A panel that was opened once stays loaded after it is closed or covered, and its document still says it is visible. Closed, it keeps its width and is cut off, which an `IntersectionObserver` in the frame sees. In 2.10.2 an open Work Status leaves some 300 px of it in the window, so the frame counts as shown only with its whole width; a panel hardly wider than that never counts as closed there. Covered by another tab, it is transparent but keeps its place. Chromium's `isVisible` cannot tell that from an open panel: the host's resize handle lies over the panel's edge, so it says not visible of both.
- After a switch to a folder where the panel was not opened, nothing can lower the number until the icon is clicked or the panel opened.

### Turn observation approval

An update from a version without the turn subscription widens **Run a local service**: OpenChamber may
tell the service that a turn starts, finishes or fails in any project. It is metadata only and does not
ask to **Read what the agent says in the background**. Choose **Review permissions → Allow and enable**.
Deferring does not roll back the update or restore the old approval, so the extension stays off until
then. Older services omit the note and older readers ignore it. Removing the feature leaves only a disposable cache; reports and the Store schema need no rollback.

### Sidebar marks

OpenChamber derives the `marks` capability from `contributes.marks`. It is part of the
one approval. Marks exist only while the service runs. The host
removes them when it stops the service, and the service rebuilds them from a fresh read. Known limits,
first seen on isolated 2.8.2 web:

- In the compact sidebar row the host's hover buttons cover the marks, so a pointer cannot hover or
  click them. Keyboard focus shows the tooltip.
- Pressing Enter on a focused mark did not open Agent Progress. The cause is not known.
- One mark carries one tooltip for every device, and the service cannot read a device's language, so
  the tooltips are English.

### Native task lists are not captured

OpenCode has no typed contract for tasks: no task identity, status, dependency edges, order or revision
events in the inspected `@opencode/plugin` types. That finding covers the types, not every runtime.
Explicit reports through the companion are therefore the only authority for tasks and dependencies.

- Do not infer them from session lineage, order, titles, file writes, tool success or activity.
  `parentID` and forks are lineage; a dispatch record is not a task; event `seq` is not a task revision.
- A successful sub-agent run proves neither accepted work nor ownership.
- Capture may be reconsidered only when a pinned runtime documents typed identity, status, dependencies
  and revisions, with provenance that can be checked, and after a separate review. A newer SDK or an
  event with "task" in its name must never turn it on.

See [reporting participation](contracts.md#reporting-participation).

## Managed companion and updates

Normal setup approves **Add a plugin to OpenCode** and then chooses a private Store.

- **Reach.** The host delivers the companion only to the OpenCode runtime it manages. External, remote,
  terminal, isolated-space and VS Code runtimes are outside it.
- **Restart.** With watched-file delivery, disabling or removing can take effect without a restart. With
  a caller-owned `OPENCODE_CONFIG`, adding, removing or toggling needs an explicit restart; replacing
  the files at the same path may not. When the mode is unknown, promise neither.
- **Copies that outlive the extension.** Legacy copies and explicit **Add to global config** entries
  stay after removal. History stays too.
- **Held permission.** A report waiting for permission cannot be saved after the companion is retired.
  The session may need to be interrupted; a graceful cancel is not promised.
- **Loaded bytes.** The integrity check compares loaded bytes and only warns. Reporting still works. It
  does not prove which cached copy ran.
- **Expected version.** After an update, the service publishes the new expected companion version on its
  first ordinary data read. Status reads made only by Setup can show the old one until then.
- **Not now** on a new permission leaves the new files installed and the whole extension off. It is not a
  rollback: the old version does not come back.
- **Between a Git update and the new approval** the host hides every entry and mark, unloads the companion
  and stops the old service, but keeps the permissions it had granted. On 2.10.2 a direct call to the host's
  service route can therefore still start the new service. Nothing the user sees makes that call.
- **Update offers.** The host decides them. A fixed tag or branch does not follow others, a new commit
  with the same version gives no offer, and a check installs nothing. A failed update keeps the old
  bytes and state. Agent Progress makes no version request of its own. The compatibility route from
  1.2.0 is retired: it answers an authenticated `404` with `no-store`, or `401`, and sends nothing out.

The real web journeys run with `tests/fixtures/managed-companion-host.ts` and
`tests/fixtures/native-extension-updates-host.ts`, each with a fresh synthetic home, a loopback-only
network and a scripted provider. They passed on Linux web, not on desktop or Windows.
The update journey starts from the released 1.12.2 package, so the repository needs its `v1.12.2` tag.

## Real-host checks

Rules for every run against a real host:

- Use a disposable installation, a synthetic HOME and all XDG folders, a loopback-only network and a
  scripted provider without credentials.
- Never use, stop or restart a real instance. Never copy a live database, configuration, profile or
  credential into a fixture.
- The `opencode` on the search path may belong to a running OpenChamber. Never use it for isolation, and
  never go around it with the bundled executable. Use an independent download.
- Remove the processes and folders the run created. Report what was skipped. A disposable profile holds
  generated secrets: never copy it into evidence.
- No test reads a credential from a running OpenCode or calls a hosted model. Early live-model requests
  on OpenCode 2.1.4 cannot be repeated from this repository and certify no current release.
- Scripted replies prove the plumbing. They never prove that a model follows the guidance.

### Report tool presentation

The host shows reports in chat with the extension's neutral label, followed for a saved report by the plan title
and its recorded count. A saved report opens to a host-drawn card
with the plan title, its recorded count and **Open**. The card says nothing about what the report achieved:
the receipt alone cannot tell an effective call from a same-status call, and a refused capture is known only
from a later read. See [report calls in chat](ui/summaries-sessions.md#report-calls-in-chat).

Seen on isolated 2.10.2 web with OpenCode 2.5.1 and scripted calls:

- The card sits inside the expanded row, below the call's input. Saved reports have it; staged uploads, reads,
  delegations, refusals and an older stored answer show the host's plain result without **Open**.
- While the extension is disabled or waits for approval, the host applies none of its rules: every report is the
  host's own row, without a card or **Open**.
- A Code Mode script cannot call the report tool, so no wrapped result reaches the card.
- A second click on the same card, after another plan was chosen in the open rail, changes nothing: the host
  sends the same item again and its public message has no click ID.
- The phone layout and a panel in its own window follow the card. A mini chat shows the card without **Open**.

### Plan composer fixture coverage

OpenChamber adds a plan mention as an inline link, and adds nothing when a row has no URL.

- Agent Progress gives each plan its own public guide URL, never a private destination. The
  `:~:ap-ref=…` part makes the URL distinct without changing the heading anchor, and is not sent in the
  HTTP request.
- The chip shows a short opaque ID and the title, never the local source or plan key.

The [driver](../tests/browser/plan-composer-qa.ts) passed 28 of 28 checks on isolated Linux web OpenChamber
2.10.2 with OpenCode 2.2.4, and 2.11.1 with OpenCode 2.6.6. It covers the `@` rows, text resolved at selection, a removed
target, both session actions, appending to a draft, switching chats during a read, a service refusal, a
withdrawn permission and the text actually sent. To run it:

```sh
timeout -k 10 600 node --experimental-strip-types tests/browser/plan-composer-qa.ts \
  --artifacts "$ARTIFACTS" --host-url "$HOST_URL" --fixture "$FIXTURE" \
  --control-url "$CONTROL_URL" --chromium "$CHROMIUM_PATH"
```

Start a throwaway web host (not an API-only host) with the built extension. Seed reports through Store
operations for real sessions without prompts, with test bindings, and point `FIXTURE` at their IDs.
`HOST_URL` and `CONTROL_URL` are loopback addresses of that host and of the scripted provider. The driver
makes one scripted send. The bindings are fixture setup, not proof of discovery or installation.

To check refusal on a host below the floor, run
`scripts/verify-host-package.ts <candidate-folder> --expect-refusal` with `AGENT_PROGRESS_HOST_MODULE`
set to the older host's unmodified `install.js`. The folder and the ZIP must both get exactly the refusal
that version gives, and nothing may be registered:

| Host | Refusal |
| --- | --- |
| 2.8.2 | `invalid-manifest` with its own list of permissions; it does not name a version |
| 2.9.0 to 2.10.1 | `host-too-old` with `2.10.2` |

The real 2.8.2 and 2.9.0 installers were run; the others were checked with their published SDK's manifest
reader. [`host-refusal.ts`](../scripts/host-refusal.ts) holds these answers and rejects any other.

### Current native sub-agent regression

The last full run passed at `4416e05` with the built-in and Slim 2.2.25 profiles on isolated Linux
OpenChamber 2.10.0, OpenCode 2.2.7 and Node 24.22.2. It showed the rail, Work Status and board, and the
reporting child's own finished row with its handoff.

It needs a separate extracted AppImage and an independent, checksum-verified OpenCode at the places the
[fixture](../tests/fixtures/subagent-activity-regression.ts) and
[launcher](../tests/browser/subagent-activity-host.ts) expect, an authorised Wayland socket, rootless
loopback isolation and Slim 2.2.25 in the Bun cache. Do not set `SUBAGENT_ACTIVITY_BACKEND_ONLY` or the
probe phase:

```sh
OPENCODE_BINARY="$INDEPENDENT_OPENCODE_BINARY" EVIDENCE="$ARTIFACTS" \
  timeout -k 10 680 node --experimental-strip-types --test tests/backend/subagent-activity-runtime.test.ts
```

- Require the native surfaces, the right child's handoff and the clean-up. A backend-only run cannot
  replace them.
- On a failure, `native.json` or `built-native.json` holds an allowlisted error class and, when known,
  the last request and its number in the stage. It holds no raw message. The fixture does not retry.
- A later setup or clean-up failure is recorded apart, as `cleanupFailure`, and never hides the first.
- An observed tool reply does not prove that the wait for the end completed.
- This is not an installer, Windows, relay or model check.

### Sub-agent signals

What the host's signals can and cannot prove:

- Bind a child by the exact source, session, message and call of its dispatch, with a structured child ID
  and verified ancestry. One message may hold several labelled dispatches. The order or text of results
  never identifies a child.
- The SDK can show an interrupted run as idle or completed. Treat an unknown end as unknown, never as
  success. Native execution events do tell succeeded, failed and interrupted apart.
- `ready` means coverage. It is not a heartbeat: it was seen for about ten seconds while the process was
  down. A reload every 45 seconds or so renews nothing by itself.
- Execution events can lack `location`. The child's lineage in the same source, project and location must
  then be proved; a wrong location is refused.
- An interrupted or failed parent can skip the after hook. That retires the reservation, not the child's
  result. A foreground error without a child ID stays unconfirmed, not a failed run.
- Slim refuses an immediate resume before the first result is acknowledged. That binds nothing.
- Observation never proves assignment, completion or acceptance. Binding trusts installed tools to name
  the child they started.

### Measured browser and Orca checks

Browser timings come from one machine and synthetic data; they are not a latency promise. The Orca driver
records the text sent to speech, not sound a person heard, and covers no other screen reader. Recipes are
in [CONTRIBUTING.md](../CONTRIBUTING.md#portable-ci--fresh-disposable-checkout-only).

## OpenSpec change reading

How reading works is in the [contract](contracts.md#openspec-change-reading-additive-v2-read-revision-1)
and the [backend guide](backend.md#openspec-change-reading). What a person must do is in the
[setup guide](setup.md#openspec-changes-command-permission-and-runtime-folder).

### Permission review

The manifest declares `exec: ["openspec", "bd", "node", "taskkill"]`; releases up to 1.13 have it without `bd`.
The host shows the list and compares the approved scope as a whole, so an installation approved for another
list reviews permissions once.
Until then the new files are installed and the extension is off. The list is shown for review; it does
**not** confine the process, so the service enforces its own limits and must not rely on the list.
`taskkill` is listed on every system but runs only on Windows. `tests/backend/openspec-grant-scope.test.ts`
passed against an extracted 2.10.2 host package. The review in a native desktop session is not verified.

### Tested releases and how a release enters

The command is used only for the releases in `TESTED_RELEASES` (`shared/openspec.ts`): `2.2.0` and
`2.3.0`. The list is exact. An older, newer, patch or prerelease version reads through files and says the
version is not tested yet. The version the command reports must also equal the version in its installed
package manifest.

A release enters the list only through these steps, in one change:

1. Add a lock folder (a `package.json` and `package-lock.json` that name exactly that release) under
   `tests/fixtures/openspec-real`. Install it only with `npm ci --ignore-scripts`, never as a dependency
   of the product.
2. Regenerate the pinned replies (`tests/fixtures/openspec/pins`) from that release in a run folder, with
   a disposable configuration and data home and with telemetry and update checks off. Only this step
   reaches the npm registry; tests of the pins make no network call.
3. Pass the reply comparison and the canary with the real command on Linux and in the native Windows job.
   The comparison needs the runner's reading to equal the pins and the file route for every
   default-schema fixture. The canary reads a root whose configuration and schema would write a marker
   file if anything ran them, and requires that no marker appears and that every file keeps its bytes and
   times. For the Windows standalone archive, review and pin its SHA-256 first.
4. Add the release to the list and to this guide. A check requires the list to equal the lock folders
   that the Windows job installs and tests, and forbids skipping the comparison or the canary there.

On Linux the real-command test is opt-in and reports a skip when no command is installed.

### Supported and unsupported forms

| Form | Used |
| --- | --- |
| Native `openspec` program (known by its first bytes, still named `openspec` after links), outside the project and not in a `shims` folder | Yes, started directly |
| OpenSpec's npm Node script (`@fission-ai/openspec`, found through its manifest), with a native `node` first on the search path | Yes, as `node <script>` |
| Script for another interpreter, wrapper script, version manager's shim folder, another package manager's layout | No: files, with a reason |
| Linux and macOS: first match not executable | Skipped, as a shell skips it |
| POSIX: first `node` resolves to a native, executable `nodejs` (as on Debian) | Yes, for OpenSpec's verified Node script only |
| Only `nodejs` on the path, or `node` resolves to an unsupported name | No: files (`command-not-found` or `form-not-supported`) |
| Windows: native `openspec.exe` | Yes. Only the official x64 archives are verified; arm64 and self-built programs pass the same checks but are not verified |
| Windows: `openspec.cmd` of a global npm installation, found through the package beside it (never read or run) | Yes |
| Windows: `.bat`, any other `.cmd`, a local `.bin` launcher, `node.cmd`, network or device paths | No: files, with a reason |
| Release not in the list, version not a plain number, reported version unequal to the package's | No: files, with a reason |

The first match on the search path decides. A later, supported match is never tried: a launcher must
never run, and the page says why files were used. Shims are known only by the folder name `shims`.

### Windows command route: verification tiers

1. **Portable checks** run the Windows decision logic with stand-ins: search order, case rules, refusals,
   arguments, `taskkill` guards, and that no shell or launcher starts. They also count the real service's
   launches on Linux: none for health, Setup, plan list and detail, and a fixed number for an OpenSpec
   read.
2. **The native Windows job** proves the rest as an unprivileged user: a real `node.exe` without a shell,
   junctions made and removed with the project unchanged, short names, a child stopped as a tree by the
   real `taskkill`, both npm releases, the official standalone x64 archives (checked against pinned
   digests before extraction) and the launch counts.
3. **Not verified:** arm64 and self-built programs, other package managers' layouts, a link swapped
   between check and open, ownership of the runtime folder, reparse points other than links and
   junctions, and the permission review on a desktop.

### Limits

- When `taskkill` cannot be used, something a stopped command started may outlive it. The service ends
  the command itself and claims no more.
- A native launcher that starts another program cannot be told from the command. The run folder, the
  fixed arguments and the tree or process-group stop cover it, not the form check.
- Run folders are created with mode 0700 on POSIX. The check requires the right owner and no write access
  for group or others, not exactly 0700. Listing a run folder uses its path after `lstat`. Abusing these
  limits needs write access to the user's own private folders.
- Each page of the OpenSpec changes in Project plans runs about ten commands. A page that runs out of time says so.
- Evidence attaches too little on purpose when an agent paraphrased a task or the worktree is gone.

## Beads issue reading

How reading works is in the [contract](contracts.md#beads-issue-reading-additive-v2-read-revision-1) and the
[backend guide](backend.md#beads-issue-reading); what a person must do is in the
[setup guide](setup.md#beads-issues-command-and-private-copy).

| Part | Supported |
| --- | --- |
| `bd` | exactly 1.4.0, 1.4.1 and 1.4.2, store schema 74, as a native program |
| Store | embedded only (`dolt_mode: "embedded"`) |
| Not read | server and proxied stores, the JSONL export, stores another release would first have to migrate, other `bd` releases |

**Seen on a real host.** On isolated Linux web, OpenChamber 2.10.2 with OpenCode 2.2.4 and 2.11.2 with 2.6.6,
with official `bd` 1.4.2 and made-up projects:

- After **Update** from 1.13.0 the permission review opens by itself. The one difference is `bd` in the list of
  programs. Until it is approved the whole extension is off, as described
  [for 1.13](#project-knowledge-and-workflow-runs). Afterwards plans and history are unchanged.
- The side panel and the board show the epics, Map, List and one issue; a change made with `bd` shows after
  **Refresh**; a linked worktree shows the store of its main checkout; a missing `bd` and a project without
  Beads each say so in one line.
- Every store kept its bytes and times, and no private copy was left.

`bun run verify:host --beads` [repeats this](../CONTRIBUTING.md#beads-issues-on-a-real-host). **Not verified:** a desktop
session, macOS, a phone, and Beads on a Windows host.

## Plans kept in files

How these files are read is in the [contract](contracts.md#project-plan-reading-additive-v2-read-revision-1). The table
says with which release of each tool the reader was last compared. **It is a record, not a gate:** the files do not say
which release wrote them, and those of any other release are read all the same.

| Tool | Release and commit | Checked | Compared | Not read |
| --- | --- | --- | --- | --- |
| Spec Kit ([github/spec-kit](https://github.com/github/spec-kit)) | v1.5.1, `76b80b5f439b7413978c2b28c752a09f92918b3e` | 2026-12-24 | the tasks template, `feature.json` | nothing known |
| Superpowers ([obra/superpowers](https://github.com/obra/superpowers)) | v7.1.0, `522986dabe61efd8bee711a6ffe30df679cf6195` | 2026-12-24 | the skills that write and carry out a plan, the record of a run in `.superpowers/sdd` | the briefs, reports and rulings beside that record, plans outside the [places that are looked in](contracts.md#superpowers-plans-in-other-places) |
| Oh My OpenAgent ([code-yeongyu/oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent)) | v5.1.188, `c51872786ef640cf78891a02993d959c366bd72d` | 2026-12-24 | the plan template, `boulder.json` | the graph of a `mass-ulw` workflow run ([why](ui/project-plans.md#plans-kept-in-files)) |
| OmO-Slim ([alvinunreal/oh-my-opencode-slim](https://github.com/alvinunreal/oh-my-opencode-slim)) | v3.0.10, `623eb319b13be2dd62f36cf89874f24b17b178f1` | 2026-12-24 | the deepwork skill: pass, next step and lanes in `progress.md` | lanes in a table, or several on one line with commas between them |
| GSD Core ([open-gsd/gsd-core](https://github.com/open-gsd/gsd-core)) | v1.25.0, `5365a9354b15c454167748b730aa17e7079d4d76` | 2026-12-24 | the plan format, names of folders and files, its own scan of a phase | see below |

- **GSD.** Not read: ids in brackets (`[GSD.02] 05`, folder `GSD.02-05-name`), custom phase names, the phases of a
  workstream (`.planning/workstreams/<name>/phases`), plans in a folder of their own (`plans/PLAN-01.md`), a bare
  `PLAN.md` and other plan names without the numbers of phase and plan in front (`03-PLAN.md`, `01-PLAN-02.md`). A phase
  with a milestone before its number is listed under its folder's name when the folder has the project's code
  (`GSD-02-05-name`). Without the code, `02-05-name` cannot be told from phase 2 with the name `05-name`, and is taken
  for phase 2. Its plans `02-05-01-PLAN.md` and `02-05-02-PLAN.md` then share the id `02-05`. A summary still finishes
  only the plan it is named after. The report `02-05-VERIFICATION.md` stays a document, as it does not name phase 2.
- **OmO-Slim.** Plans in `.slim/plans` are still read, although the checked release does not describe that folder. They
  follow no template either: tables and numbered checkboxes are read in the forms of the contract, and other files are
  shown as documents. The skill has no template for `progress.md`, so lanes are read only in the few forms of the contract. Anything else can
  be read in the document itself.

**The next check**, for one tool at a time:

1. Take its newest release. Compare its plan template, and its own parser where it has one, with
   `service/project-plans-formats.ts`.
2. Fill in the template in a temporary folder and read it with `createProjectPlans()` of `service/project-plans.ts`.
3. Fix what is read wrongly, with a synthetic test for each form. Nothing is copied from the tool.
4. Update the row, also when nothing had to change.

## Native Windows verification

The safety boundary for users is in the [setup guide](setup.md#native-windows).

- **No child process.** Construction, health, Setup and every permission check start nothing. The only
  exceptions are an [OpenSpec read](#openspec-change-reading) and a [Beads read](#beads-issue-reading). Earlier releases
  started PowerShell for each check and blocked OpenCode for up to 43 seconds
  ([#172](https://github.com/Phototonic/openchamber-progress/issues/172)); do not bring that back.
- **No ACL** is queried, applied or repaired. Existing private ACLs stay as they are.
- **Construction and health** do no file-system validation
  ([#99](https://github.com/Phototonic/openchamber-progress/issues/99)). Migration and fresh setup are
  confirmed steps with 17 seconds of work and an 18-second response, below the host's 20-second limit. A
  timeout undoes nothing and permits no clean-up or permission repair.

### Setup versions

- Fresh setup uses wire 2 and journal format 3, negotiated as `managedFreshSteps:1`. Migration keeps
  wire 1, format 2 and recovery of format 1. Fresh progress is `freshProgress`, never
  `migrationProgress`.
- A new interface with an old service says to update both. It never falls back to the old route.
- An old interface with a new Windows service gets exactly `409 managed-action-required` before any
  worker or write. Linux and macOS keep the old routes only when there is no legacy discovery and no
  journal. The old migrate route refuses everywhere.
- Older readers refuse journal format 3, also when it is complete. A rollback keeps all data and journals
  and recovers forward with a capable version. Never convert down or restore the global loader.
- A new database starts with capture off. A kept store keeps its capture setting and IDs.

### The Windows job

- It runs four native files at once, each in its own serial runner, as an unprivileged user:
  `windows-platform`, `windows-service`, `windows-openspec` and `openspec-cli-real`.
- Every `dev` push and matching pull request runs the fast set. Pull requests into `main`, `main`
  pushes, the weekly run and manual runs set `AP_WINDOWS_FULL=1` and add the migration from the released
  1.1.1. Publication needs the full job on the exact `main` push. A local full run needs the variable too.
  [CONTRIBUTING.md](../CONTRIBUTING.md#portable-ci--fresh-disposable-checkout-only) has the path rules.
- **Budgets:** first health within 1.25 seconds, start within 12 seconds, each Setup request within
  8 seconds, and no process started or legacy file read before the first health. They sit below the
  host's own deadlines: 15 seconds to start and 1.5 seconds per health poll.
- The migration must keep Store and source identity, history, run storage and old releases, remove only
  verified legacy discovery, and turn capture on at the end. Pause, reopen and resume are tested before
  and after capture is off. Hard-linked state stays refused, apart from the
  [first-journal recovery](../setup/managed-steps.md#bootstrap-recovery-and-retained-limitations).
- Deadline refusal, late workers and injected faults are covered by portable tests only.
- A test ends only processes it still holds a handle to, never a remembered process ID. Windows reuses
  IDs quickly, and ending old ones once broke the files that ran beside it.
- CI's release gate uses exactly Node 24.19.0; a second job runs the newest 24.x.

**The uploaded trace** (`windows-migration-trace`) may hold only fixed stages, error classes, allowlisted
codes, HTTP status, timings, process and legacy-read counts, state booleans, connection milestones, and
for an ended service the exit code, signal and function names with repository-relative or `node:` files.
It never holds raw logs, private paths, SIDs, credentials, commands or database content. An unknown code
is written as `unrecognized-code`. Node's diagnostic report is written without environment or network
data and deleted.

A passing job does not certify a Windows desktop installation, managed companion delivery, recovery from
a power cut, or speed on every machine. Portable fixtures and a skip on Linux do not certify NTFS.

## Companion guidance on real hosts

[The contract](contracts.md#advisory-activation-does-not-change-the-protocol) has the rules and the
[backend guide](backend.md#companion-guidance) the design.

### Activation checks

`tests/backend/progress-activation-runtime.test.ts` reads the requests that OpenCode really sends to a
scripted provider. It needs Node 24.19.0 or later in 24.x, Bun, an independent OpenCode 2.x from 2.2.2 in
`OPENCODE_BINARY`, and working rootless `unshare -Urn` and `ip`.

- A missing or wrong binary fails. Do not use the managed `opencode` from the search path, download a
  runtime inside the test, or fall back to an online provider.
- `ACTIVATION_COMPANION_ENTRY=build/companion/index.js` tests exactly those bytes with the guidance file
  beside them.
- The file hint covers only a completed single-file `write` or `edit` of a conventional Markdown plan
  path. Patch tools, shell writes, unknown tools and other names get no hint. Patch bodies are not read.
  A deliberate report without a source always works.

### Provider-independent plan guidance

Some provider proxies drop system sections added by a plugin but keep tool descriptions and results.
Therefore:

- The checklist and the first example sit in the first 2,048 characters of the tool description, which
  has at most 4,096.
- Hints, the resume capsule and refusal notes ride on messages. They never rewrite the stored history.
- The system section stays for providers that forward it and is the same on every request.
- Inner results of a Code Mode script do not reach the model, so those calls get no result note. Their
  hint waits for the next message that can carry it.
- No provider name or custom instruction is needed. Cache reuse is not measured or promised, and delivery
  does not prove that a model will mirror a plan. Checking that with a live model is the owner's
  decision, never a paid test.

### Progress resume capsule verification

```sh
export OPENCODE_BINARY="$INDEPENDENT_OPENCODE_BINARY"
export EVIDENCE="$ARTIFACTS"
PROGRESS_RESUME_PHASE=regression node --experimental-strip-types --test --test-name-pattern='progress resume' tests/backend/progress-activation-runtime.test.ts
```

Add `ACTIVATION_COMPANION_ENTRY=build/companion/index.js` after `bun run build:backend` to test the built
companion. The prerequisites are those of the [activation checks](#activation-checks).

The oldest tested binary is OpenCode 2.2.2 from its
[versioned release](https://github.com/anomalyco/opencode/releases/download/v2.2.2/opencode-linux-x64.tar.gz):

- archive SHA-256 `3a38b8c284450a5ca81a2c1ebbf29ebe05e618518f095da0066652167eb0eb33`
- executable SHA-256 `4452778e23fbda075eb2f83c2574b1d7452af8e347c52b8d9e016838b9c530d9`

Check the archive digest **before** extraction and `--version` after it. Stop when either differs. Never
follow `latest`: its bytes change. A digest proves origin, not behaviour: after a new pin, all native
regression tests and the built-companion runs must pass. Later 2.x releases are accepted but not
certified by this test.

The test covers the pointer to the current revision, two unconfirmed candidates, a linked child with
assigned tasks, an unlinked or restricted child, a plan with only finished work, a resume without
compaction, failed or empty compaction, and disabling, archiving or deleting before delivery. The
summary request gets no recovery text and stays unchanged.

Limits:

- OpenCode gives no shared token for one compaction attempt. The companion accepts a hook and its events
  only with strict order, matching reason and clean clocks; anything ambiguous sends no capsule. Do not
  add a timer or saved state to guess.
- The event stream is live only, so real host replay cannot be tested. Unit tests cover duplicates and
  order. A plugin reload was tested natively: an old completion does not arm recovery again.
- Native runs trigger manual compaction only. The automatic reason is covered by unit tests.
- No desktop or native Windows run covers the capsule.

A cooperating tool can report plans with the existing report operations in its host tool context. A
worker that finished is not an accepted handoff, and a session ID sent over RPC gives no authority. No
adapter for a specific tool is planned.

## Mixed versions and rollback

General rule: keep the database, receipts, reports and links, put back matching program files, and go
forward again to see everything. Never convert down, delete extra tables or metadata, or restore an old
backup without the owner's separate approval: a backup can lose later progress.

### Sub-agent run storage

- Only activation of the matching companion upgrades run storage to format 2. Reads and opens never do.
  A failed upgrade rolls back as one transaction.
- Format 1 can be read by a new service, without the gap notice; new run writes are refused until
  activation. The oldest form without an epoch answers `503 schema` for run reads, while health, setup
  and progress still work.
- When a build meets a newer format or schema, the service stays up with `ready=false` and a `schema`
  reason, keeps Setup status and refuses Store routes with `503 schema`, without changing a byte. The
  page says "Progress data needs an update".
- Install and update check the format first and refuse before any change. A concurrent upgrade can still
  slip in during the action; nothing is rolled back automatically. Capture is never turned off in an
  unsupported store.
- Mixed pairs: an old page ignores the gap notice and keeps its permanent loss text. A new page with an
  old service shows an undated loss without **Dismiss**; that does not prove the loss came before the
  update. Writers from before run storage can still report. Older run-aware versions refuse the store,
  and their health can answer `503 schema`.
- An older companion that is still loaded can advance the epoch and run revision, but it cannot record,
  clear or dismiss a gap or change the format. Reload it explicitly. Never restart it silently or weaken
  a schema check. After putting back an older companion, Setup can still say installed and enabled:
  that is not proof of active capture.
- Old loss stays undated and never asks for attention.
- Tests for these pairs need the `v1.0.0` tag and fail with fetch instructions when it is missing.
  `tests/backend/subagent-upgrade-runtime.test.ts` rehearses the released companion on a real runtime.

### Receipt lookup index mixed-version compatibility

The [receipt index](backend.md#receipt-lookup-index) works with unmodified 1.3.0 readers and writers. A
downgrade keeps it, and a later activation uses it again.

### Cross-plan prerequisites and downgrade

- A 1.9.0 companion refuses `relate`. An agent must not drop the prerequisite to get a report accepted.
- **1.9.0 may show a task as Ready to start or in Unlocks next although a prerequisite in another plan is
  open.** The same is true for an older page or service. Ready is advice, not permission to start.
- Ordinary plans need no migration. Links to removed tasks are retired also under an older writer.
- After a target was deleted or its task ID used again, check and link again on purpose. The new task's
  status never satisfies the old prerequisite.

### Child-plan display and downgrade

A 1.9.0 reader loses the child's fraction and attention label but reads the parent's own counts, states
and finish rules normally. An older reporter cannot record the link. When a declaration is not supported,
stop: do not strip it, use a session assignment instead, or claim that the child is linked.

### Assigned-child reporting

Older companions refuse the unknown field `handoff.taskUpdate` and change no task. Never strip it and
claim that both parts were saved together. After checking the current state, a separate `change` and
`handoff` are possible, but they are not one step. Old or pruned claims cannot prove a combined commit.
Guidance for an assigned child comes only after it is bound, so a child that ends in one turn may finish
without a report. Restricted tools and unproved ancestry or source still get no authority.

### Session action

The session action uses the open-mode panel item and needs no extra permission. It pins the clicked
session after checking its source and location. OpenChamber clears the item when the rail
closes, so opening the panel normally follows the current chat. While the rail stays open, **Show current
session** is the way back.

From 2.10 the host ties the open rail to the clicked session: `ready.session` names that session, not the
visible chat, until the rail is opened normally again. The SDK has no other source for the visible chat. The
button therefore calls `openSurface` for this panel, which OpenChamber documents as opening it the way its
rail icon does; on 2.10.2 and 2.11.1 that ends the tie and sends the visible chat. The call acts on the
pinned session's own project. If another project is on screen, it succeeds without effect, and the panel
tells the user to close and reopen it. This limit has no upstream issue.

If the host reloads the panel while it is tied, for example after its permissions were withdrawn and given
back, it keeps the tie but no longer sends the item. The panel then shows the clicked session without saying
so, and cannot tell. Closing and reopening it ends the tie. Clicking a mention or a report card also ends it.
See [session entry](ui/summaries-sessions.md#native-session-entry-and-optional-host-context). Agent and
resource titles from the host are information, not authority. The session menu has no link to Workflows, because the
SDK can open one known run but not the Workflows list. A session's runs are opened from
[Workflow runs](ui/workflow-runs.md).

### Labelled delegation rollback

- Older companions refuse the `label` field and cannot reserve labelled assignments. Older readers cannot
  show several notes, and the single-note read is explicitly unavailable while labels are in use.
- Settle or cancel open labels before going back. If some remain, go forward to see or cancel them. An
  older writer can use the single form when no label is left.
- Do not restart a real companion automatically. On a runtime without label support, link the verified
  child after the dispatch. Never build label proof from order or from the child's prompt.
