# Contributing

Thanks for helping improve Agent Progress! Use GitHub issues for bugs and proposals, and pull requests for changes. No private tracker, local planning files, or internal evidence archive is required to contribute.

## Report a problem safely

Include the extension, OpenChamber, and OpenCode versions; the affected view or setup step; expected versus observed behavior; and a small, sanitized reproduction. State the host OS and whether capture and the host service share one machine/account.

**Before posting, inspect every attachment and example.** Do not publish credentials, tokens, raw logs, private filesystem paths, customer/project content, internal tracker data, or personal configuration/prompts. Use synthetic names and paths. Crop/redact screenshots and share only the minimal sanitized diagnostic excerpt needed. For a suspected security issue, do not post exploit details or sensitive data publicly; ask the maintainer for a private reporting route first.

AI assistance is welcome. You remain responsible for the change and its verification. Keep internal AI review transcripts/summaries in the working conversation unless publication was explicitly requested; a PR needs a useful summary and test results, not private review history.

## Branches and scope

- Start a focused feature/fix branch from **`dev`** and normally target **`dev`** with your PR. Discuss large behavior, storage, permission, or compatibility changes before implementing them.
- **`main` is the versioned distribution branch.** Runtime promotions require maintainer approval, a higher matching extension/companion version, and the accepted built guest/backend projection plus distribution and lifecycle checks. Do not bump versions in a routine contribution. `dev` is source only; never include generated outputs in a PR targeting it.
- The explicitly owner-authorized **launch documentation, licensing, and CI setup on `main`** is a narrow exception, not permission for routine runtime changes or a general direct-push workflow.

### Change proposals

Larger changes to behaviour, storage or compatibility are proposed under `openspec/changes/<name>/` (proposal, design, requirement scenarios and tasks) and validated with `openspec validate <name> --strict`. OpenSpec artifacts are written in English. A proposal describes one change and how it will be delivered; the guides in `docs/` remain the contract of record and are updated in the same change as the behaviour. Small fixes and routine changes need no proposal. A requirement in `openspec/specs/` has at most 500 characters before its first scenario; a test checks this.

## Local development

Use **Node.js 24.x >= 24.19.0** and **Bun 1.4.5**; dependencies are pinned in `package.json` and `bun.lock`. This distribution requires **OpenChamber 2.10.2 or later** and builds with exactly **`@openchamber/sdk` 2.11.1**. `package.json` is the only source for both versions (`engines.openchamber` and `dependencies`); checks and fixtures read them through `scripts/supported-versions.ts`, and host acceptance runs against the oldest supported host, not the SDK's version. Node 24.19.0 is the tested baseline and CI's release gate uses exactly 24.19.0 and a second job runs the newest 24.x; later 24.x releases are accepted but not separately certified. Historical Linux integration used OpenCode 2.1.4 and OpenChamber 2.5.1; historical native Windows validation used OpenCode 2.1.4 and OpenChamber 2.5.2. Current native runtime tests use the OpenCode baseline below. These are tested configurations, not proof of every newer runtime. Linux package checks also need system `zip` and `unzip`.

For native Windows development, use local NTFS storage. No native helper or compiler is part of the runtime, and its only child processes are the ones an OpenSpec read may start, on every system: the declared `openspec` command, `node` when `openspec` is a Node script, and on Windows `taskkill` to stop a command the service started (see [OpenSpec change reading](docs/backend.md#openspec-change-reading)); health, Setup and every permission check start none. Windows permission checks are plain Node filesystem calls, and state relies on the user profile's default permissions. After the frozen dependency install, run `node --experimental-strip-types --test tests/backend/windows-platform.test.ts`, the root/UI typechecks, and the relevant browser tests. The Windows suite creates and cleans isolated fixtures under a fresh drive-root folder; it does not use a live profile or model. One fixture sets an owner-only ACL with the built-in `icacls` to prove that existing ACLs keep working and are never modified; the product never applies or queries an ACL. The existing Linux isolation/auth/performance helpers are not Windows tests. ZIP production can remain on Linux; Windows consumers install the built outputs without compiling.

From the repository root:

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:all
bun run typecheck
bun run tsc --noEmit -p ui/tsconfig.json
```

Released-writer delegation fixtures require the local `v1.3.0` tag. Run
`git fetch origin tag v1.3.0` if it is missing; only those compatibility cases
skip with a prerequisite diagnostic when the tag is unavailable. Full portable
CI requires full history and tags, so these cases run there.

Two scripts run the portable groups side by side after building every entry, and print each step's duration at the end:

```sh
# Edit-and-check loop: both typechecks, the parallel backend group, browser-model
# and automation tests. It skips the serial Setup-port backend group (below),
# which holds most of the full run's time, so it is not what CI runs.
bun run test:fast

# Everything portable CI tests, minus packaging and the rebuild comparison
bun run test:all
```

Both leave out the five native-only backend tests (see [Portable CI](#portable-ci--fresh-disposable-checkout-only)) and say so. Run `bun run test:all` or the commands below before a pull request when you touched backend, setup or service code; `test:fast` can pass where the serial group would fail. They are not replacements for `node --experimental-strip-types scripts/ci.ts` in a fresh checkout.

Run the checks relevant to your change:

```sh
# Fixture parent for standalone backend test runs
mkdir -p /tmp/opencode

# Full backend tests: requires the native prerequisites described below
node --experimental-strip-types --test tests/backend/*.test.ts

# Browser-oriented logic tests; these do not replace rendered-UI QA
node --experimental-strip-types --test tests/browser/*.test.ts

# Automation fixtures (no writable GitHub calls)
node --experimental-strip-types --test tests/automation/*.test.ts
```

UI tests (`tests/browser/*.test.ts`) run the real interface source on one shared fake page:

- Load a module with `loadUi('ui/shared/x.ts')`, a surface with `loadSurface('page')`, or a view under the real frame controller with `startGuest(spec)`.
- Imports are real by default. Stub only what the test must control: `stubs: { 'ui/shared/live.ts': real => ({ … }) }` replaces just those names.
- Reach an unexported function or state through `internals.name`, which finds it in whichever module declares it.
- Do not write your own element class or transpile source in a test. If the fake page lacks something, add it to `fake-page.ts`.
- Compare fake page nodes freely, but never your own objects that link to each other: a failed comparison prints everything they reach.
- Layout, painting and real input belong in the `*-qa.ts` drivers.

Some backend runtime tests require an independent OpenCode **2.x >= 2.2.2** binary and Linux isolation tools (`unshare -Urn` and `ip`). OpenCode 2.2.4 is the oldest supported version and the one the release checks run; these tests also accept 2.2.2, and later 2.x releases are accepted but not separately certified. See the [compatibility guide](docs/compatibility.md#progress-resume-capsule-verification) and the relevant test's prerequisites before running them. Never use a live profile, copy authentication, restart a real instance, or call a paid model just to run a test. Report unavailable prerequisites and skipped checks honestly.

### Portable CI — fresh disposable checkout only

In a **fresh disposable clone** of the revision you want to test, with full Git
history and the toolchain above (the CI workflow uses `fetch-depth: 0`):

```sh
bun install --frozen-lockfile --ignore-scripts
node --experimental-strip-types scripts/ci.ts
```

The legacy-writer fixtures read earlier committed code with `git show`; a source
export without `.git` or a shallow clone missing that history is insufficient.
The helper **refuses a nonempty `build/artifacts` before reading runtime entries or starting checks**. It never deletes existing archives. Do not clear a maintainer's artifact folder to make it run; use a fresh disposable checkout instead. The helper creates `/tmp/opencode` for its fixtures.

Before release-notes validation or any test, it checks the revision's output inventory. A push to or PR into `main` must track all nine outputs; every other event must track none. Without event variables, the tree selects the kind, and a partly tracked tree is refused. Source revisions build all outputs before root/UI typechecks (including background actions), portable backend tests, browser-model and automation tests. A second build must match byte for byte. Distribution revisions compare the committed outputs with a rebuild. Both then run the SDK's `openchamber-guest-check`, package assembly and verification. Missing outputs fail rather than skip. It explicitly excludes these external-runtime tests:

- `production-runtime.test.ts`
- `plugin-failure-runtime.test.ts`
- `progress-activation-runtime.test.ts`
- `subagent-activity-runtime.test.ts`
- `subagent-upgrade-runtime.test.ts` — isolated built-release upgrade/reload/rollback rehearsal; independent OpenCode binary required, no model or GUI

Backend fixtures that acquire target-derived Setup coordination ports run in a
separate `--test-concurrency=1` invocation; the rest remain parallel. Distinct
synthetic directories can hash to the same port, which correctly refuses a
concurrent writer. Keep new fenced HTTP/worker test files in the list in
`scripts/ci-backend.ts`; a file left out fails in the parallel group (see below).
For standalone mixed setup/managed suite runs use `--test-concurrency=1`, and do not
overlap portable CI runs on the same machine.
This isolates tests, not product requests; no port override or relaxed refusal
is used.

That serial group is the longest part of the run. It is one request after another,
each starting a worker thread, plus a few deliberate deadline waits, so it is bound by
latency rather than by cores; no other group may acquire Setup ports. `scripts/ci.ts`
and `bun run test:all` therefore run it in one lane beside a second lane that
holds both typechecks, the parallel backend group and the browser-model and
automation tests (`scripts/test-plan.ts`, `scripts/test-lanes.ts`). The second
lane is capped at the machine's cores minus two and runs under `nice`, so the
timing assertions in the serial group keep their headroom (the cap never goes below
one worker, so on one to three cores the lane runs one worker at a time). A file that takes
a Setup port belongs in the serial group; never add one to the other lane. There the preload
`scripts/test-port-guard.ts` refuses 25000–28999 in the test process and in the workers and
child processes that inherit its `NODE_OPTIONS`, so such a file fails every time and its error
output names the list. A fixture that starts a process with an environment of its own is not
covered: check such a file yourself. One file takes Setup ports in one configuration CI does not
use: `plan-cleanup-service.test.ts` runs the built service when `CP_BUILT_SERVICE=1`, and the
plan then moves it into the serial group (`fencedWhenSet` in `scripts/ci-backend.ts`).

The runner (`scripts/test-lanes.ts`) is POSIX-first: it prints each step's output whole under its
own heading (the last 2 MB if a step is noisier, saying what was dropped), names the steps still
running about every minute, and ends with a per-step duration list. The first failure, SIGINT,
SIGTERM, SIGHUP or a closed output pipe (`test:all | head`) stops both lanes and prints what the
running steps had written. Each step runs in its own process group, so the runner stops the groups
itself: a repeated signal, or a step that has not stopped ten seconds after the first, is killed
outright and abandoned even if a leftover process still holds its output pipes, and every group
the runner started is swept as soon as its leader has exited and its pipes have closed (SIGTERM, a short
bound, SIGKILL, a short bound, then a probe that finds the group empty), whether the step passed or not,
because a leader that exits 0 can leave descendants holding a port. A group leaves the record the moment a
probe finds it empty and is never signalled afterwards, since its id may then belong to an unrelated
process; every signal is preceded by a fresh probe, and the closing sweep and the exit hook touch only
groups not yet confirmed empty. Group ids are checked before use (a whole number above 1 that is neither
the runner nor its parent), and a crash of the runner kills what is still recorded. On Windows `taskkill`
goes only to a child whose `exit` has not fired. An
interrupted run exits 128 plus the signal number (130, 143, 129, 141), a failed one 1. A step
the runner stopped is reported as stopped; one that fails on its own is reported as failed with
its output, whenever it does so. On Windows steps are not detached and are stopped with
`taskkill /T /F`; that path is covered by a unit test of the stop command but has not been run on
Windows, and the typecheck step's `./node_modules/.bin/tsc` is a POSIX path, so on Windows run the
individual commands listed under Local development by hand. The process-group and signal cases of
`tests/automation/test-lanes.test.ts` are skipped on Windows (its stop-command case runs), and every case
stops the processes it started even when it fails.

Both runners also turn on Node's compile cache for every step they start
(`NODE_COMPILE_CACHE`, a folder under the ignored `node_modules/.cache/`). It keeps
V8's compiled code per source file and checks it against the source's hash, so a changed
file is recompiled rather than served stale, and each test process and each request
worker the managed-step tests start compiles a shared module once. It changes no test
input and is emptied at the start of every run (fixtures run from fresh temporary folders, so a
kept cache only grows); a standalone `node --test` run does not use it unless you export the
variable yourself.

This is **not native GUI/OpenCode or host-installer certification**. The external host-installer gate is separate, as described below. Full `bun run check` retains the native backend prerequisites; it is not the portable CI command.

The [workflow](.github/workflows/ci.yml) runs on pushes to `main` and `dev`, on every pull request whatever branch it targets, weekly on Tuesday at 04:17 UTC, and on manual dispatch. A PR stacked on another feature branch gets the same selection as one targeting `dev`. It retains the Linux portable checks on exactly Node 24.19.0, repeats them on the newest Node 24 release, and adds a targeted Windows native-filesystem suite. A newer push to a pull request cancels that pull request's earlier run. Versioned publication also waits for the full Windows job on its `main` push. Neither job substitutes for actual OpenCode/OpenChamber integration acceptance.

To avoid running each check twice, all three workflows skip their check jobs on pull requests whose head is this repository's literal `main` or `dev`, **except when the base is `main`**: push checks already validate those heads, but a distribution proposal must be checked as a distribution. A lightweight Bash gate compares branch names case-sensitively, receiving event values through environment variables rather than script interpolation. Feature branches (including `Dev` and `MAIN`) and forks (even forks named `main` or `dev`) still receive PR checks against the proposed merge. Direct pushes to both branches retain all checks; `main` push publication is unchanged. Same-repository `main`/`dev` PRs into another branch deliberately check the head, not the PR's synthetic merge commit; the resulting merge is checked on its destination push. The duplicate PR workflow still runs its gate, but its check jobs do no work. GitHub reports job-condition skips as success, unlike a cancelled check or a workflow omitted by branch/path filters (which can leave required checks pending). Existing job and check names are unchanged. Before adding required checks, account for these successful skips: a skipped PR job is not evidence that its head's push passed. The existing docs-only skip below is unchanged.

Pull requests that change only documentation or OpenSpec text also skip the Linux CI and CodeQL check jobs. For pull requests only, the gate checks out the code without credentials and lists the files changed since the merge base, counting renames as a delete plus an add. If every path is under `docs/` or `openspec/`, or is `README.md`, `CONTRIBUTING.md`, `AGENTS.md` or `.github/PULL_REQUEST_TEMPLATE.md`, those checks are skipped. Four exceptions still run them: `docs/setup.md` (packaged), `docs/tracking.md` (excluded from the Git package by name), and `openspec/changes/archive/` and `openspec/specs/` (read by tests). Any other path, an empty list or a failed listing keeps those checks. The secrets scan always runs, and pushes to `main` and `dev` still run all jobs, so a merged docs change is checked on its destination push. Release notes and the changelog are not docs-only: they feed the release scripts.

Windows selection is independent of the unchanged Linux/CodeQL docs-only gate.
Outside promotion PRs into `main`, PRs limited to `ui/`, `background/`,
`tests/browser/`, `docs/`, `openspec/` and the root documentation paths above
skip Windows (the duplicate-head skip above still applies). Backend inputs run
it: `service/`, `setup/`, `shared/`, `plugin/`, `scripts/`, `package.json`,
`bun.lock`, `tsconfig.json`, `build/{service,setup,companion}/`,
`tests/backend/windows-*`, `tests/fixtures/windows-*` and `.github/workflows/`.
These cover the native tests' imports and backend build entries/payloads;
unknown paths, an empty diff or a failed listing conservatively run Windows.

Ordinary PRs and every `dev` push run the fast Windows set: all native tests
except the released 1.1.1 migration journey. Every PR into `main`, every `main` push, the weekly run and manual
dispatch run the full set, even for UI/docs-only changes. The workflow sets
`AP_WINDOWS_FULL=1` only for those full runs and fetches `v1.1.1` only then.
Without that opt-in, that journey explicitly skips; no per-request
assertion, budget or deadline is relaxed. Local full native runs must also set
`AP_WINDOWS_FULL=1`. The Windows job starts its native files (`windows-platform`, `windows-service`, `windows-openspec`, `openspec-cli-real`)
as separate processes at once, each in its own serial test runner and as the same
unprivileged principal, each started with `Start-Process -Wait` inside a PowerShell thread job so
it is waited for together with everything it started, and reads both exit codes after both end; only the
service file starts a server and request workers, which take the Setup coordination
ports. The two OpenSpec files drive the command runner and take no ports. They
test stand-ins and both real forms of each tested release: an npm global prefix
installed from its lock folder with scripts off, and the upstream Windows x64
archive installed after verification against the reviewed pins in
`tests/fixtures/openspec-windows-x64-sha256.json`. The job sets
`AP_OPENSPEC_REAL_ROOT` and `AP_OPENSPEC_WINDOWS_STANDALONE_ROOT`; absent
installations fail rather than skip. In `ci.yml`, weekly and manual runs target only this Windows job; the Linux
jobs retain their PR/push coverage. See [native Windows verification](docs/compatibility.md#native-windows-verification).

The **Real bd** job runs the opt-in Beads tests (`tests/backend/beads-*-real.test.ts`)
against the official `bd` releases that the service accepts, on Linux, Windows and
macOS. It runs only for a pull request that changes Beads files, the shared command
runner or run folder, the scripts and fixtures of these tests, or `ci.yml`, whatever
its base and head; an empty or failed listing runs it too. Pushes, the weekly run and
manual dispatch do not. To run the same thing on your own system:

```sh
node --experimental-strip-types scripts/beads-real.ts [--cache <folder>]
```

The script downloads the archives named in `tests/fixtures/beads-releases/releases.json`
(version, release day, URL and SHA-256 for each system), verifies each one before
unpacking it and sets `AP_BEADS_REAL_ROOT`, a folder with one program per release
(`<root>/<release>/bd`, `bd.exe` on Windows). Without that variable the tests are
skipped; with it, a tested release that is missing fails. The two cases that need the
untested 1.3.4 are skipped unless you add that program yourself. Like the host pins, a
new pin waits two weeks unless the maintainer writes an `earlyReason` beside its release
day, and `tests/automation/beads-real.test.ts` fails until then. `bd` runs with a
disposable home and metrics off. Linux runs it without a network in unprivileged
namespaces and fails if they are not allowed (Ubuntu 24.04 refuses them, so the job uses
22.04). macOS uses `sandbox-exec`. On Windows only CI blocks the programs, with
firewall rules; a local run there warns that `bd` can reach the network.

The native files run at the same time as one user, so a test there must end only
processes it still holds a handle to (`tests/fixtures/windows-started-processes.ts`),
never a remembered process id: Windows reuses ids quickly. To look for an
intermittent Windows failure, dispatch the workflow several times on one branch
(`gh workflow run ci.yml --ref <branch>`); manual runs do not cancel each other.

Rendered drivers (`tests/browser/*-qa.ts`) check the real guests in Chromium over
synthetic hosts and disposable stores. After `bun run build:all`:

```sh
export CHROMIUM_PATH=/path/to/chrome   # never downloaded for you
node --experimental-strip-types scripts/browser-drivers.ts --list
node --experimental-strip-types scripts/browser-drivers.ts --only history,plan-header
node --experimental-strip-types scripts/browser-drivers.ts --shard 1/4 --artifacts <dir>
```

The runner takes one driver at a time (`--jobs` allows more), prints a line for each,
and gives each its own artifact folder with screenshots, results and `driver.log`. It
stops a driver that passes its time limit or, on Linux, 6 GB of memory.
The drivers measure text, so on Linux the runner has Chromium use Noto Sans and Noto Sans
CJK (`tests/browser/fonts.conf`). Install both as CI does (`fonts-noto-core` and
`fonts-noto-cjk` on Debian and Ubuntu); to start a driver file by itself with the same
fonts, set `FONTCONFIG_FILE` to the full path of that file.
List a new `-qa.ts` file in `tests/browser/driver-manifest.ts`, as a driver, a helper
or one that needs a real host; `driver-manifest.test.ts` fails until you do.

The [Rendered browser drivers workflow](.github/workflows/browser-drivers.yml) runs
them all in four parallel shards against `dev` every Tuesday, not on pushes or PRs.
Start it by hand from `main` under **Actions**; its `ref` input takes any branch, tag
or commit. A failed shard prints the end of each failed driver's log and keeps
its screenshots and results, not the logs, for seven days. The OpenSpec rehearsal
against real installed releases stays opt-in through `AP_OPENSPEC_REAL_ROOT`.

`large-plan`, `dependency-map-large` and `large-library` measure timing. Record the
revision and any budget miss alongside a repeat, even when the repeat passes; these
are local synthetic-browser measurements, not a latency guarantee.

For the isolated Orca speech-text check, run
`node --experimental-strip-types tests/browser/dependency-map-orca.ts --chromium "$CHROMIUM_PATH" --artifacts "$ARTIFACTS"`
after the build, with Orca, Xvfb, xdotool, AT-SPI and speech-dispatcher installed.
Use a fresh artifact directory and check all six results in `steps.json`.
The private display uses Orca's actual speech dispatch text, not audio perceived
by a listener. Missing prerequisites, a setup failure or `--probe` are not a
full speech result.

For the [native sub-agent regression](docs/compatibility.md#current-native-sub-agent-regression)
and [real-host composer driver](docs/compatibility.md#plan-composer-fixture-coverage),
use disposable installations, synthetic HOME/XDG roots and a credential-free
local scripted provider. Reuse the fixture recipe, not a running host or a
profile from another run.

Only `main` pushes can publish releases. A `dev` push runs portable checks but is never release-eligible; its publish job may appear as skipped. Accept the source on `dev` first, then prepare a promotion commit containing that source and its built outputs. Run the required host gates on the promotion checkout before its PR into `main` merges.

### Security scans and action updates

Gitleaks checks pushes and pull requests to `main` and `dev` for secrets; its weekly scan re-checks the default branch's full history. CodeQL analyzes JavaScript and TypeScript on those same events for security problems without a build step. Dependabot checks GitHub Actions and the direct dependencies in `package.json` weekly and opens update PRs into `dev`. It proposes a package version once it is two weeks old. It does not cover security updates for Bun projects, so a weekly **Dependency audit** workflow runs `bun audit` on `dev` and writes the result to its run summary. That workflow is advisory and never blocks a PR.

The same duplicate-PR job conditions above apply to security scans; neither push nor weekly coverage is removed. CodeQL includes test drivers as well as shipped source, generated bundles and tooling. Data embedded in executable JavaScript must be encoded as a complete literal (use `javascriptLiteral` for code that may also appear in an HTML script element); do not wrap interpolated data in quotes. Deliberate executable test snippets are code, not data to sanitize. Test-only findings should be reviewed in that context, not dismissed by excluding shipped paths or broadly disabling queries.

If Gitleaks flags a synthetic test fixture, confirm it cannot be a real credential, then add a narrowly scoped allowlist in `.gitleaks.toml` with a comment naming the file and explaining why the value is synthetic. Never disable the scan or broadly exempt tests. Treat a potentially real credential as a security issue: do not publish it, and arrange private reporting and rotation rather than allowlisting it.

Run `bun audit` for the current findings. Those that remain come from packages that
`@opencode/plugin` installs through `@opencode/util`, such as its npm client and
process helpers. The extension and companion do not import or bundle them, so
they exist only in a dependency tree installed from source. A finding stays when
its fix is outside the range or exact version that a parent package declares;
forcing a new major there could break that parent. Do not hide findings. Take
fixes that fit the declared ranges with `bun audit fix`, which changes only
`bun.lock`, and review the diff.

Two overrides replace releases with known advisories that `@opencode/util` brings
in: `glob` (abort handling) and `cross-spawn` (command injection when starting
batch files on Windows). Both stay on the same major version. Remove an override
once the audit result is the same without it.

When updating `@openchamber/sdk` or `@opencode/plugin`, compare the new version
with the oldest supported host, then update `THIRD_PARTY_NOTICES.md` and the
versions in [compatibility](docs/compatibility.md#current-use-and-development).

### Build locally, commit source only

TypeScript is the source of truth. The nine outputs owned by `scripts/build-all.ts` are ignored on source branches: service, setup, companion entry/manifest/skill, background script and three guest bundles. A UI-source PR into `dev` includes source, tests and docs, never bundles. When rebasing an older PR, keep deletions in generated-file modify/delete conflicts. Never merge `main` into `dev` or move `dev` forward to a release merge.

```sh
# All runtime entries, before standalone tests or rendered drivers
bun run build:all

# Optional focused rebuilds while iterating
bun run build:backend
bun run bundle:guest ui/panel/main.ts ui/panel/main.js
bun run bundle:guest ui/status/main.ts ui/status/main.js
bun run bundle:guest ui/page/main.ts ui/page/main.js
bun run bundle:guest background/main.ts background/main.js
```

Rendered drivers that offer `--source` build disposable guests; they still need
`build:all` first if they start or hash a built service. Other standalone scripts,
tests and fixtures that read entries require `build:all`; missing bytes are errors,
not permission to skip. In particular this covers the worker/Windows service tests,
source-guests tests, needs-you/cleanup fixtures, native update and managed-host
drivers, packaged-runtime/performance scripts and default-mode guest drivers.
Portable CI and the Windows workflow build before these readers. A build leaves
the source checkout clean. Do not hand-edit generated outputs.

### Package and integration checks

With accepted guest/backend outputs and system `zip`/`unzip` available:

Use a disposable checkout for packaging too if your usual working tree contains archived artifacts.

```sh
bun run package
bun run verify:package
```

The `build` alias runs `build:all`. The `test:backend`, `package`, `verify:package`,
`setup` and `check` scripts build all entries before reading them.
The underlying `scripts/package.ts` only copies built bytes: direct invocation
requires an existing build. Distribution validation compares committed bytes
before any packaging command can replace them.
The background HTML/classic script is required alongside the three visible guests
in folder, ZIP and Git distributions; it runs only when a session action is invoked.
Assembly writes the extension and companion folders/ZIPs under `build/artifacts/`; these are local outputs, not files to commit. Verification exercises those folders and ZIPs, checks entries/versions, and runs isolated service and companion lifecycle checks.

`bun run check` combines the full runtime build, root typecheck, backend tests, package assembly, and package verification. It **does not** include the UI typecheck or browser tests. Use it for relevant integration changes, not as a mandatory gate for a typo or documentation-only PR.

Set `PROGRESS_RESUME_PHASE=regression` for `bun run check`; the native resume
test rejects an unset phase before exercising compaction. Prepare the
[independent CLI](docs/compatibility.md#progress-resume-capsule-verification)
and [native host fixtures](docs/compatibility.md#current-native-sub-agent-regression)
and set `EVIDENCE` to a fresh private directory.

The actual OpenChamber folder/ZIP installer check runs only when `AGENT_PROGRESS_HOST_MODULE` points to an isolated OpenChamber 2.10.2 web package's `build/server/lib/guests/install.js`. That module is not supplied by this repository; use an unmodified extracted host package with its own manifest and dependencies. For the separate below-floor refusal check, use an isolated older host installer with `--expect-refusal`. Without a supplied module, package verification reports the host check as not run; do not claim host installation was tested. A supplied wrong or unloadable module fails the gate rather than skipping it. The Git-distribution gate also needs the 2.10.2 module and a disposable source-tree projection: see [distribution validation](docs/setup.md#git-distribution-validation-and-main-promotion). Neither gate authorizes installation into a real host.

With the same variable pointing to an isolated **2.10.2** host, the focused
`node --experimental-strip-types --test tests/backend/turn-event-ingress.test.ts`
check also runs that host's manifest parser, grant comparison and session-event
dispatcher against a disposable loopback service. Without the variable, only
the host-module case is reported as not run. A supplied wrong or broken module
fails the case. No host process or guest frame is started.

#### Rehearse a release on real hosts

`bun run verify:host` tests a commit (by default `HEAD`, never the working tree) against
released OpenChamber and OpenCode builds. Run it on `dev` before promoting: it promotes the
commit in a disposable clone the way `bun run promote` does, so a source or `main` conflict
shows up here instead of in the promotion PR. A commit that already tracks the nine outputs
is tested as it is.

```sh
git fetch --tags origin main
bun run verify:host                  # both pairs
bun run verify:host --pair minimum   # one pair: minimum or newer
bun run verify:host --only native --cache /path/for/downloads
```

The [Host release rehearsal workflow](.github/workflows/host-rehearsal.yml) runs the same
command, one job per pair. Start it by hand with **Actions → Host release rehearsal → Run
workflow** or `gh workflow run host-rehearsal.yml -f ref=dev`; for a promotion PR pass
`-f ref=refs/pull/<number>/head`. GitHub offers a manual workflow only once its file is on
`main`. It has read-only permissions, uses no secrets and keeps one JSON summary.

It needs Linux x64, unprivileged user namespaces, `git`, `zip`, `unzip`, `ip` and the pinned
Bun. For each pair it checks the package, the host's own folder, ZIP and Git installers, and a
running web host with its OpenCode: install the previous release, approve, configure, report
through a scripted provider, update to the commit under test, report again, uninstall, and find
the history intact, once for each install source. It then runs the native-only backend tests
listed below and requires three damaged packages to be refused at the expected place. A skipped
test counts as a failure.

Versions, addresses and SHA-256 digests are in `tests/fixtures/host-releases/releases.json`, with
an npm lock file per OpenChamber version beside it: `minimum` is the oldest supported pair and
`newer` a pair that has been out for at least two weeks. After downloading, everything runs without
a network, with a synthetic home, and with a file system of its own (`scripts/offline.ts`): the
system's programs read-only, the run's inputs read-only, and one throwaway folder. No other file of the
machine exists there, so neither your home folder nor your checkout can be read or changed. To move a pin, change `releases.json`, create the lock file from the
verified archive with `npm install --package-lock-only --ignore-scripts`, and rehearse.

**The two-week wait.** An automated check refuses a pin younger than 14 days, so that a bad release is
noticed before Agent Progress vouches for it. The wait gates merging and releasing, not development:
build and test against a newer host as early as you like, for example with the check below. Only the
maintainer may decide to skip the wait. That decision is written into the one pin it is for, beside
`released`, and applies to nothing else:

```json
"earlyReason": "Fixes a security problem in the release it replaces"
```

An empty reason fails the check. Contributors and coding agents propose an early pin; they do not add
the field themselves. Remove it when the pin next moves.

##### Beads issues on a real host

`--beads` adds one step per pair that uses the real web interface: update from the previous release, the approval
that asks for, then the Beads epics in Project plans in the side panel and on the board, with a change made by `bd`, a linked
worktree, a missing `bd` and a project without Beads. It checks that every store keeps its bytes and that no
private copy is left. Pass an official Linux x64 `bd` 1.4.2 that you downloaded and checked yourself, and an installed
Chromium; neither is fetched. Both run offline on made-up projects only.

```sh
bun run verify:host --beads /path/to/bd --chromium "$CHROMIUM" --only Beads
bun run verify:host --beads /path/to/bd --chromium "$CHROMIUM" --only Beads --pictures /path/for/pictures
bun run verify:newest --beads /path/to/bd --chromium "$CHROMIUM" --only Beads
```

The update is real only when the commit has a higher version than the newest release tag; before the version is raised,
the step starts from the release before it.

The rest does not cover the browser interface, desktop builds, Windows or macOS, the desktop and
third-party plugin profiles of the sub-agent test, or access to a real Git server.

#### Check against the newest OpenChamber

`bun run verify:newest` answers one question before a release: does this build work, and look right, on
the OpenChamber people install today? It is **advisory**. It is not part of CI or of `verify:host`, never
changes the pins, and a failure is something to look into, not a gate.

```sh
git fetch --tags origin main
bun run verify:newest --chromium "$CHROMIUM"                  # tests HEAD, like verify:host
bun run verify:newest --chromium "$CHROMIUM" --only pictures  # only the pictures
```

1. **With the network**, it asks GitHub for the newest stable OpenChamber release, reads from that
   archive which OpenCode it is built with, and downloads both from their official releases. Each file
   must match the SHA-256 that GitHub publishes for it.
2. **Offline**, it runs the rehearsal above against that pair. It then installs Agent Progress through
   the real web interface and takes a picture of the Work Status section, the side panel and the
   full-page board, each in light and dark.

It ends with a pass or fail for the rehearsal and for the pictures, and names every check that failed.
A passing picture shows the right plan in the right theme; whether it looks right is for a person to
judge, so open them. Everything is in `build/newest-host/<version>/`, which Git ignores: `pictures/`,
`rehearsal.json`, and `pins/` with the versions, dates, digests and lock file. `pins/` has the layout of
`tests/fixtures/host-releases/`, so it is also the starting point for moving a pin.

No one has reviewed the lock file of an unpinned release, so the command creates one and treats it as
untrusted. npm only resolves versions at that point. Every package must then come from the npm registry
with a SHA-512 digest, or the run stops; `npm ci` installs exactly those with package scripts off; and
the host first runs inside the offline sandbox described above, without this account's files or logins.
That sandbox uses Linux namespaces, not a virtual machine: it does not protect against a fault in the
kernel. The digests show that the files are what was published, not that the release is good.

The release preparer runs the opt-in real-host journeys from the promotion
checkout before its PR merges; ordinary CI does not run them. They require Linux isolation tools (`unshare -Urn`, `ip`),
the host module and OpenCode binary of the pinned `minimum` pair (OpenChamber 2.10.2 with OpenCode
2.2.4), unpacked outside any live installation, and Chromium. With `AGENT_PROGRESS_HOST_VERSION` set to
the OpenChamber version of another pinned pair, they expect that pair instead; run
the `--release-journeys` stages on both. Never use a live profile: the fixture creates synthetic
HOME/XDG directories and uses a credential-free scripted provider, not paid models.

```sh
timeout -k 10 900 node --experimental-strip-types tests/fixtures/managed-companion-host.ts \
  --release-journeys --host-module "$ISOLATED_HOST_MODULE" \
  --opencode-binary "$INDEPENDENT_OPENCODE_BINARY" --chromium "$CHROMIUM" \
  --artifacts /tmp/opencode/release-journeys
```

### Versioned main promotions and releases

Maintainers first accept source on `dev`, then create a local promotion branch:

```sh
bun run promote main dev promote/<version>
```

Both revisions are required and pinned to commits at command start. Start clean,
with the documented Node/Bun versions available. The command refuses to start
unless the `bun` on the search path reports exactly the pinned version: CI rebuilds
every output with that version and fails on any byte of difference, and two builds
with one other Bun agree with each other, so the build-twice check cannot catch it. The command freezes dependency
installation in a disposable worktree, merges source changes, refuses any
distribution-only change absent from `dev`, builds twice, checks version stamps
and creates one commit on the new local branch. Its parents are the given `main`
tip then the accepted `dev` revision; its tree is exactly `dev` plus the nine
force-added outputs. Neither input branch moves. It never pushes, tags or
publishes. A failed command creates no promotion branch; fix the reported problem
and retry with the same inputs or newly accepted source.

Rehearse two consecutive promotions only in a disposable clone with its remote
removed. For a real release, check out the promotion branch and complete the
supported native-host Git/folder/ZIP, companion lifecycle and release-journey
gates **before its PR merges into `main`**. Portable CI is not a substitute.
Start with a [rehearsal on real hosts](#rehearse-a-release-on-real-hosts) of the accepted `dev`
revision, before creating the promotion. Then run the advisory
[check against the newest OpenChamber](#check-against-the-newest-openchamber), look at its pictures, and
tell the maintainer about anything that failed or looks wrong.
After acceptance, the maintainer pushes only the promotion branch and opens its
PR into `main`; checks validate the merge result. Use a merge commit (or an
explicitly approved fast-forward), not a squash that loses the source ancestry.
The destination push validates that exact revision and runs unchanged publication
eligibility. Do not merge or fast-forward the resulting `main` back into `dev`.

Bring a main-only fix to `dev` through a separate source-only PR before another
promotion. If the promotion is refused, neither branch needs rollback. If an
incorrect direct merge has already left `main` missing/stale outputs, prepare a
correct promotion on top and rerun its gates; do not publish the broken revision.
To roll back this tooling change on `dev`, revert it and regenerate all nine in
the same PR, restoring strict committed-equals-rebuilt validation. If a new-style
promotion already reached `main`, the next old-style promotion can have add/add
output conflicts: resolve them to the rebuilt `dev` bytes and validate strictly.
Never repair a release by moving or deleting its tag.

A **higher numeric `major.minor.patch` package version reaching `main`** makes the included workflow eligible to validate that exact revision and automatically publish a matching `v<version>` tag and release assets: extension/companion ZIPs and checksum inventories. The release name is **`Agent Progress v<version>: <headline>`**. The body contains only the curated notes and editorial contributor credits: no GitHub-generated What's Changed list or automatic Full Changelog footer.

#### Prepare curated release notes

In the version-bump PR, commit `release-notes/<version>.md` (numeric `major.minor.patch`, no `v` prefix or leading zeroes). The first line must be `# <headline>`: one short, plain-text headline only, without the product name or version, trailing whitespace or closing heading markers. The publisher adds the product/version prefix; the complete title must fit 256 UTF-8 bytes. After a blank line, write a nonempty Markdown body:

- Use `## New`, `## Improvements`, `## Fixes`, and `## Misc` as appropriate; omit empty sections.
- Start each bullet with the product area and explain in plain language what changed for the user. Put the few headline items in **bold**, with a sentence explaining their benefit.
- A bullet that comes from an outside contributor's pull request ends with `(thanks to [@login](https://github.com/login))`. Do not tag the repository owner's own pull requests or bots' pull requests. Do not use emojis. Keep the technical Keep-a-Changelog record in `CHANGELOG.md` separate; the publisher does not parse it.

List first-time outside contributors in a final `## New contributors` section, one bullet per person in this form:

```md
## New contributors

- [@contributor](https://github.com/contributor) made their first contribution in #123
```

Omit the entire section when there are none. Credits and first-time status remain **editorial rules checked by the release preparer and reviewer**. On version-bump pull requests and pushes, CI posts a **non-blocking Release credit reminder** in the workflow run's job summary and step output; missing or unexpected credits also get a warning annotation. It can be wrong or unavailable and never gates tests, eligibility or publication. The publisher does not query pull requests.

Before opening the release PR, run `node --experimental-strip-types scripts/release-credits.ts`. An optional `GITHUB_TOKEN` improves the public API rate limit; without one, the command uses unauthenticated reads when the limit allows. It reads the notes at the tested Git commit (locally, HEAD), not uncommitted notes. A failure prints `Release credit reminder could not be produced (data or history unavailable).` and exits successfully. CI uses a separate, `continue-on-error` step with read-only permissions and a token passed only to that step, never to the test suite.

The reminder uses the highest numeric version below the candidate among published, non-draft GitHub releases with a local tag. If reading releases fails, it explicitly reports a fallback to the highest lower local numeric tag; with neither, all reachable history counts. It reads PRs with `state=all` in created order, then selects merged PRs whose merge commits are in the candidate's ancestry but not the baseline's. The API stays pinned to `2022-11-28`, which retains `merge_commit_sha`. Lists are bounded to 20 pages each, ancestry to 100,000 commits, and API work to a 60-second budget. First-time means no PR by that login in baseline ancestry; reverted merges still count, and main-only promotion history need not be reachable on `dev`. Deleted/unresolved authors are listed by PR number for manual review, not treated as a failure. Bots and the repository owner are excluded.

The Markdown mention scan ignores code spans, fenced code, comments and link destinations; it compares whole logins case-insensitively and reports missing/extra New contributors entries. Tag/attribute regions form mention boundaries and are skipped through matching unquoted angle brackets on the same line, or through line end if incomplete. This is a conservative reminder, not a Markdown renderer or proof of attribution: review the rendered notes, first-time status and unresolved authors yourself. API indexing delays, account changes, cherry-picks or rewritten history can make advice incomplete. A local-tag fallback can include stranded tags, which is why the report names its baseline source.

LF and CRLF line endings are accepted. Control/format characters (including tabs and invisible direction controls) and Unicode line/paragraph separators are refused; use ordinary spaces and newlines. The body is exactly the Markdown after the headline, normalized to LF and trimmed at its outer edges. Nothing is appended, and the submitted body ends without trailing whitespace. The complete body must fit 125,000 Unicode characters; no space needs to be reserved for a generated suffix.

Every portable PR/push check validates every notes file in the tested Git revision; a missing directory or README-only directory is valid. When the package version increases compared with the PR base SHA or the push's `before` SHA, that revision must also contain its matching notes file. This catches missing notes on `dev` before promotion. An eligible `main` push rechecks the requirement, and publish reads the file again at the exact candidate SHA **before any API operation**. Same-version pushes do not require historical notes (including 1.0.0); do not backfill them just to pass CI. No notes are read from workflow inputs or the working tree.

The [Create a release REST API](https://docs.github.com/en/rest/releases/releases#create-a-release) receives the derived name and complete Markdown body as JSON with `generate_release_notes: false`. Its response exposes raw `body` separately from rendered fields. The publisher verifies the body immediately after draft creation and on every retry: on both strings, convert CRLF to LF and trim trailing whitespace, then require equality. No leading or internal whitespace is normalized by this comparison. GitHub's documentation does not promise all whitespace round-trip details; this accommodates line-ending and final-whitespace differences without accepting substantive edits. On retry, the exact derived name, bot author, target SHA and owned tag marker are still required, and asset checksums are verified as before. A matching interrupted draft resumes missing uploads and publication; a complete published release is verified read-only. An edited or missing body, mismatching identity or conflicting asset refuses publication; no body, release, tag or asset is overwritten, deleted or replaced.

The entire body is size-checked before any tag is created, but GitHub can still reject release creation for other reasons, or a draft can fail body verification. Inspect the tag and any draft read-only. If a persistent rejection needs corrected content, leave that version's tag unchanged: never delete, move or reuse it by hand. Retrying the same commit resubmits the same content. Correct the notes in a file for a higher package version, prepare matching source/compiled versions and accepted artifacts, and promote through the normal gates. The publisher treats it as a new release with a new tag; the stranded earlier tag or draft remains untouched. Editing notes without increasing the version does not trigger publication, and the new version must still pass all validation and collision checks.

The automation does not bump versions, commit to `main`, or publish to npm. Same-version pushes—including the earlier 0.2.5 launch setup—skip publication without creating a tag or release; an empty release history does not bootstrap one. Version 0.2.6 starts the versioned release sequence; publication requires the exact main revision to pass the workflow. This publication policy is separate from OpenChamber's Git update discovery and approval. Host offers follow the installed ref and require a higher package version; same-version commits alone do not produce an offer. Agent Progress makes no separate remote version check or update notice, and managed companion bytes ship with the extension rather than a second update confirmation. See [Setup](docs/setup.md#updates-observations-and-integrity) for approval deferral and loaded-byte observation limits.

## Before opening a PR

- Explain the user-visible outcome and keep unrelated changes out.
- Add focused regression coverage for meaningful behavior changes; list commands, results, and any skipped checks. For docs-only edits, check local links and documented commands instead of rebuilding runtime bundles.
- For visible UI changes, include sanitized screenshots and relevant interaction checks. Update documentation/contracts when their behavior changes.
- Preserve license notices in copied or bundled third-party code. Adding a dependency or redistributing a bundle needs a license/notice review; the root MIT license does not relicense dependencies. See [third-party notices](THIRD_PARTY_NOTICES.md), including the documented attribution and interpretation limits.
- Review the entire intended diff and attachments for private data. Do not commit databases, bindings, dependencies, generated archives, local instructions, or private evidence.

See [setup and safety boundaries](docs/setup.md), [reporting contracts](docs/contracts.md), and [UI behavior](docs/ui.md) for existing design constraints. Ask in the PR if a technical guide's historical note conflicts with current source; do not silently relax a safety contract to make a check pass.
