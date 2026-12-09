# Design

## What exists today

The extension reads nothing from OpenSpec. The companion recognises a write to a change's `tasks.md` or `proposal.md` as a possible plan write and raises an advisory hint; it reads no file and that behaviour is unchanged here. The service has no route that opens a project directory, declares no executable (`permissions: {}`) and starts no process anywhere in its runtime. A reported plan may record the canonical path of the document it mirrors; that recorded path is the only existing fact that ties a report to a file.

This change adds a reader, not a writer. OpenSpec files stay the source of what a change contains; verified reports stay the source of who did what and when; the two are shown side by side and never merged.

Upstream facts in this document come from the OpenSpec command 2.2.0 and from the upstream reference pages for the command line, `schema.yaml` and the apply instructions at upstream revision `1cd87c4e811dbfe6f3bd380fe111aafa2fee017e` (package version 2.3.0, whose manifest names `./bin/openspec.js` as the `openspec` entry). An existing MIT-licensed OpenChamber extension for OpenSpec was used as a behaviour reference for the stage board and the workflow drafts; no code is copied.

## Contracts this change amends

Four documented statements change, each deliberately. Each is rewritten in the guides, by name, before the pull request that makes it true is merged. None is relaxed to make a check pass.

| Statement today | After this change |
|---|---|
| The runtime starts no process; on Windows in particular "no child process is part of the runtime" (contributing guide, backend, setup and compatibility guides, and the portable and native no-process checks). | The project owner approved one exception, on every system including Windows: while answering an OpenSpec read the service may start the declared `openspec` command, and on Windows the system's own tool for ending a process tree when that command must be stopped. Health, Setup, permission checks, capture control, reporting, the companion and every other route still start nothing, and the checks prove both halves. |
| "The service never exposes project files, shell, SQL or generic fetch APIs" (backend guide). | One exception: read-only text of regular files under the `openspec` folder of a directory the request names, through the four fixed routes below. Still no shell, SQL, fetch or general file endpoint. |
| The service contribution declares `permissions: {}`. | It declares `exec: ["openspec"]`; the host asks every installation to review permissions once. |
| The rail's More menu and the board's Plans menu list their entries exactly (`progress-surface-hierarchy`). | Expected to gain one entry each. The design mock fixes the placement; this change is then amended with the modified requirements, restated from their latest text, and is archived after the change that last restated them. |

The existing requirements of `windows-setup-responsiveness` and `managed-companion-delivery` concern health, Setup, permission checks and the companion. They stay true as written and are not modified.

## One change, several pull requests

The work lands as separate pull requests with separate source files. The service advertises `openspecChanges:1` in ready health once the routes answer; until the last step the real service answers from the file route only and the interface keeps its entry switched off. The built bundles expose the switch's state, so a packaging check can read it.

One pull request goes live: it adds the manifest declaration, connects the command runner to the running service and switches the interface entry on. A packaging check fails any build whose manifest declares the executable while its rail or board bundle lacks the OpenSpec entry, or the reverse. So no revision declares a permission it does not use, starts a command it has not declared, or shows a half-built surface. Protocol and schema stay 2.

## Read routes

Four query-free, authenticated POST reads, following the mention reads' precedent for requests that carry a directory (a path does not belong in a query string):

| Route | Request | Reply |
|---|---|---|
| `/v1/openspec/changes` | directory, optional store id, archived flag, cursor | route and reason, root token, stores (command route), change summaries with identity, both counts, stage and coverage, continuation |
| `/v1/openspec/change` | directory, root token, change identity | artifacts with prerequisites and status, apply requirements, tasks with file, line, heading and number, document list with opaque ids, coverage |
| `/v1/openspec/document` | directory, root token, change identity, document id, cursor | one page of that document's text |
| `/v1/openspec/evidence` | directory, root token, change identity, and the progress Store identifier and source binding that the other bound reads carry | linked plans, matched evidence per task, unmatched reported tasks, unattached plans, completeness |

Bodies are strict JSON within the existing 16 KiB request limit, with unknown keys refused. Failures are fixed codes only: invalid, unauthorized, not found, wrong method, conflict (stale root token), busy and unavailable. Raw input, paths and exception text are never echoed; a reason is one of a fixed set of codes, never upstream's or the system's message, because those carry absolute paths.

**Reply budget.** The shared contract defines one OpenSpec reply budget below the service's general 1 MiB reply limit (512 KiB to start with) and a cap for each text field (names by the name pattern, task text, headings, document pages). The service assembles a reply up to the budget; what does not fit is left out and the reply is marked incomplete, with a continuation where one exists, and shortened text is marked as shortened. A large change is therefore never refused as too large. Replies are `no-store` JSON.

Evidence is its own route because it depends on the Store: a Store that cannot be read must not hide the change's own facts. It checks the source binding as the other bound reads do and answers their binding and unverified-source refusals; the three file reads need no Store and no binding.

Reads are asynchronous and never block the service's event loop; health stays cheap and starts nothing. One read per root runs at a time; further requests for that root join it or are refused as busy. A request ends on its own timer and returns what it has, marked incomplete.

Initial bounds, fixed in the shared contract module and stated in the contract guide: eight active changes per page, fifty archived changes per page, two hundred files and one thousand tasks per change, a bounded number of entries and depth for any folder walk, the existing 256 KiB document limit per file, a ten-second deadline per command, fifteen seconds per request, four mebibytes of command output and at most two commands at once.

## Worktree validation and source identity

This is the first route that opens a directory named by a guest, so the boundary is stated on both sides.

**Interface.** A directory is offered only when it is a project root or a ready worktree in the host's current workspace list. Recorded plan directories, typed text and file content are never used as a directory. When the list changes so that the directory leaves it, the reading is retired.

**Service.** One module, the confined root reader, is the only code that touches a root's files; both routes, the document read and heading enrichment go through it. On every request it:

- checks the shape of the directory: absolute, local, within the path limit, no NUL; on Windows drive-qualified only, with network (`\\server\share`) and device (`\\?\`, `\\.\`) forms refused;
- resolves the directory and requires `openspec` directly inside it (no walking up) to be a real directory, not a link or junction: the entry itself is inspected, and its resolved path must equal the resolved root plus `openspec`. That path is the one confinement base for everything else. A change's own files are further confined to that change's folder;
- opens a file without following a link and without blocking, then checks on the open handle that it is a regular file and the same file it looked up, and reads at most one byte more than the limit;
- never follows a directory link while walking, and caps entries and depth;
- derives the root token from the resolved path and the folder's device, file id and change or creation time, keyed with a secret that lives for one service run. The token is opaque: it reveals no path and cannot be forged or carried across runs.

The service cannot ask the host which worktrees exist; that check is the interface's. The service's guarantee is that whatever directory it is given, it reads only regular text files under that directory's real `openspec` folder and writes nothing there.

**Identity.** A change is `origin` (worktree or store) + root + change name + archive entry name or none. On the wire the root is the directory the request itself named, or the store id, bound by the root token. The canonical path never leaves the service: no reply field, token, document id or reason contains it. Document ids are opaque and resolved by the service against the change's own document list. The interface keys every reading, late-reply guard and selection by the account, the directory and this identity. An archive entry is the folder name under `changes/archive/`; its change name is the entry name without its leading date.

**Names.** The shared contract defines one ASCII pattern, `^[a-z0-9][a-z0-9._-]{0,63}$`, for change names and store ids. Only a matching name can become a command argument or part of a draft. A change folder whose name does not match is still listed and read through the file route, addressed by exact membership in the service's own listing; the interface shows a cleaned, shortened label with control and direction-changing characters removed. The command's version is shown only when it is a plain version number.

**Stores.** A store is a standalone OpenSpec repository registered on the machine. The command's store list is the only supported way to learn of one, and its selector is the only supported way to read one, so stores exist on the command route only. A store's root is the path the command reports for it; it passes the same shape and real-directory checks and gets the same confinement base. The file route does not read the registry, whose format is upstream's own.

## Command route

**Grant.** The manifest declares `service.permissions.exec: ["openspec"]`. On the supported host this value is part of the service's approval scope and is compared for equality, so an installation approved for an earlier release must review permissions once after updating; until then the host refuses the service. This is the same host behaviour as when turn observations widened the service scope. The extension adds no consent of its own: a second switch would not be enforceable against the host's model and would only blur who granted what.

The host shows the declaration but does not confine the process, so the service confines itself. The rules below are in order of importance.

**Working directory.** The command is never started inside a worktree or a store. A runtime or a version manager may read configuration from the working directory, and such configuration can name code to load at start-up. Reading a change must not run code from the repository being read, and upstream has no option that names the root, so:

- for a worktree read the service creates a private folder inside its own data folder that holds nothing but a link named `openspec` (a symbolic link, or a junction on Windows) to the root's validated `openspec` folder, and starts the command there. The command then reports that folder as its root, which the service requires, and reports files by their real paths, which the service validates against the confinement base;
- the version report, the store list and every read with the store selector run in an empty private folder;
- the link is removed when the read ends, and any left over is removed when the service starts. Removal is always the removal of the link itself, never a recursive delete, so nothing behind it can be touched;
- if that folder would lie inside the root being read, or the service has no data folder, the command route is not used for that root.

**Which file is started.** The service resolves the command itself and passes a full path; it never relies on the system's own search, which on Windows looks in the working directory first.

- The search path is the `PATH` of the service, keeping only absolute local entries outside the root being read. Relative, empty, network and device entries are skipped. On Windows the extension list (`PATHEXT`) orders the candidates in each entry.
- The first match is the one the user's own shell would run, and it decides. If it is not in a supported form the command route is not used; the service never skips past it to a later match.
- Two forms are supported. A **native program**: a file that is a native executable for the system, still named `openspec` (`openspec.exe` on Windows) after links are resolved, and not in a version manager's shim folder. Or **OpenSpec's own Node entry script**: the file that the manifest of the `@fission-ai/openspec` package names for `openspec`. On Linux and macOS that is what the `openspec` link of an npm installation resolves to, and its first line names `node` through `env`. On Windows the `openspec.cmd` launcher of an npm installation is never run; the service reads the package's manifest beside it to find the same script. The script is started as `node <script> <arguments>`, where `node` is found on the same filtered search path and must itself be a native program under the same rule.
- Everything else is refused with a fixed reason and the file route is used: `.bat` files, other `.cmd` files, wrapper scripts, scripts for another interpreter, shim folders, other package managers' layouts.
- Nothing is ever resolved through a package runner, the worktree's dependency folders or the working directory, and the command interpreter is never started.

**Arguments and environment.** The command is started directly with an argument list built from fixed templates, without a shell, with closed input and a hidden window. The only variable parts are a change name and a store id, each matching the name pattern and present in the service's own listing. The environment is built explicitly: the filtered search path, home and temporary folders, locale, the configuration and data home overrides when set, on Windows the profile and system folder variables a program needs, and the switches that turn telemetry and update checks off.

**Stopping and limits.** A deadline or the output limit stops the command together with anything it started. On Linux and macOS the command runs in its own process group, which is signalled to end and then killed after a short grace period. On Windows the service ends the process tree with the system's `taskkill`, started by its full path under the validated system folder with fixed arguments and never looked up on the search path, and falls back to ending the command process itself; the command is not detached, so anything left ends with the service. This is the only other program the service starts. The request ends on its own timer, not when the command exits. Error output is discarded. At most two commands run at once across all roots. A stopped or failed command yields an incomplete reading, never a partial parse.

**Commands.** `version --json` (never with the registry check; remembered per executable file until that file changes), `store list --json`, `list --json`, `list --archived --json`, `status --all --json`, `status --change <name> --json`, `instructions apply --change <name> --json`, and the same reads with `--store <id>`. Nothing else. A first list request runs the store list, the change list, the status of all changes and the apply instructions of each change on its page, so that a row and the opened change state the same facts. Upstream's list counts do follow the schema's tracked files, but they silently leave out a file that could not be read and do not say whether task tracking is configured; only the apply instructions report both. A measured run of the standalone 2.2.0 command takes well under a tenth of a second.

**Versions.** The command route needs a 2.x version at or above 2.2.0. Later 2.x releases are accepted, not separately certified. The service reads only the fields it needs (for example `artifacts[].id`, `requires`, `status`, `missingDeps`, `applyRequires`, `tasks[]`, `progress`, `taskTrackingConfigured`, `state`, `unavailableTrackingFiles`, `root.path`) and ignores the rest; real replies carry fields the reference pages do not name. Artifact status values are `done`, `ready`, `blocked` and `skipped`; an unknown value makes the reply unusable. An error reported inside a JSON reply is a failed command.

**Untrusted output.** Every path the command returns is validated against the confinement base before use. A task whose file lies outside its change's folder is dropped before any of its fields is used, and the reading is marked incomplete. Names are used only when the service's own listing holds them. Text is passed on as literal data within the field caps.

**Archived changes.** The command lists archived changes with their task counts but refuses their names for status and apply instructions. Their artifacts and tasks therefore come from the file route, and the reading says so.

**Other routes.** Health, Setup, capture control, reporting and all Store reads start no process on any system. The static check allows exactly one service module to refer to the process API. The dynamic checks observe every process entry point, including starts made from worker threads, and prove on the real service that those routes start nothing and that an OpenSpec read starts only allowlisted invocations.

## File route

The file route applies the default schema as upstream ships it: `proposal` (`proposal.md`), `specs` (`specs/**/*.md`, after proposal), `design` (`design.md`, after proposal) and `tasks` (`tasks.md`, after specs and design); the apply step requires tasks and tracks `tasks.md`. An artifact is done when its output exists, ready when its prerequisites are done or skipped, and blocked otherwise.

It reads two facts without a YAML parser, by exact line form only: the schema name in `openspec/config.yaml` and in a change's metadata file, and the skipped-specs marker in that metadata file. A schema name other than the default, a project schema folder that overrides the default's name, or either key in a form it does not recognise makes the artifacts and the stage unknown. Documents under the default names are still listed.

Tasks are parsed with upstream's rule at the pinned revision: a list item with a checkbox, under any list marker upstream accepts (a hyphen, an asterisk, a plus sign or a number), whose text may wrap onto the following lines. The edge cases are not restated here; they are settled by parity. The parser is proven against pinned upstream apply replies for every fixture, and the corpus includes wrapped text, nested items, numbered markers, an empty checkbox and a checkbox inside a code fence.

The file route always marks its reading as limited to the default schema, because it cannot see a user-level schema override.

## Who does what

Three duties are shared by both routes and each has one owner, fixed as interfaces in the shared contract:

| Duty | Owner |
|---|---|
| Validating a root and opening, listing and reading files inside it | The confined root reader. No other module opens a path. |
| Finding the heading above a task (upstream reports a task's file and line, not its section) | The file route's task parser, as a pure function over text. The reading facade applies it to the command route's tasks. |
| Reading an archived change's artifacts and tasks | The file route. The reading facade sends every archived detail there; the command runner never receives an archived name. |

The reading facade also chooses the route, states it with its reason, and assembles replies within the budget.

## Stage rule

| Order | Condition | Stage |
|---|---|---|
| 1 | The change lies under the archive | Archived |
| 2 | A needed fact is unknown (schema unresolved, a tracked file unread, reply unusable) | Unknown |
| 3 | An artifact the apply step requires is missing and not skipped | Planning |
| 4 | At least one tracked task exists and every tracked task is checked | Complete |
| 5 | At least one task is checked | In progress |
| 6 | Otherwise (including no task tracking, and a task file without tasks) | Ready |

An archived change keeps its counts, so one archived with unchecked tasks says so. Counts use the product's existing convention: skipped items leave the total and are stated apart.

## Reported evidence

Nothing new is stored. The lookup reads existing plan summaries and details of the verified source within fixed bounds. The existing list read matches a directory exactly, and a plan may be reported from a session in another directory, so the lookup makes two passes over active and archived plans: first the plans recorded for the root itself, then the rest of the source without a directory filter, up to a fixed number of pages. When the second pass stops at its bound, the evidence is marked as possibly incomplete.

**Plan to change.** A plan is a candidate when its recorded document path, compared as text with the root the service resolved, lies inside `openspec/changes/<name>/` or `openspec/changes/archive/<entry>/` of that root. The recorded path is data a reporter's session supplied: it is never opened and never resolved. The path decides the target. Two cases need a rule:

- The recorded path names an active change that no longer exists, and exactly one archive entry carries that name: the plan follows to that entry, marked as moved with the archive.
- The recorded path names an active change that exists while an archive entry also carries that name: the plan could belong to either, so it is attached to neither and listed under both with that reason.

A plan that is finished and reopened keeps its identity and its recorded path, so it stays where it was. A change moved back out of the archive is found again by the original path. A plan reported from a worktree that was later removed records a path in no existing root; it is linked to nothing, which is the intended direction.

**Task to task.** Upstream task numbers are positions: inserting a task shifts every later number, and a reporter's own identifiers may happen to equal old positions. Evidence is therefore attached only when the reported title and the source text are equal after normalisation (Unicode normal form, case, collapsed white space, and a leading outline number removed from both) and unique on both sides. Everything else stays visible as reported but not matched. This under-attaches on purpose: a wrong attachment would put one task's blocker on another.

**What is shown.** On a matched task: the reported status and since when (exact or a lower bound, as the existing timing read gives it), the assignee, and a current blocker with its reason and report time, each from existing reads and marked as coming from reports. In History: linked plans with an action that opens the plan in the plan reading, unmatched reported tasks, and unattached plans.

## Interface

**Reading kinds.** The frame gains a second kind of reading beside the plan reading. A change reading is keyed by account, directory and change identity, lives in the frame only and is never written to device storage; the plan reading it replaced is kept and restored on return.

**Entries.** One entry per surface inside an existing menu, present only when the service advertises the flag; without the flag there is no entry, no request and no statement about changes. The proposed places are the rail's More menu and the board's Plans menu, which is why the menu requirements are expected to be amended (see the table above). On the rail the stage board is a temporary panel with Back, like Sessions; on the board it takes the plan list's place.

**Stage board.** Plain rows grouped by stage with spacing only. Empty stages take at most their heading. Archived is a closed group that reads on opening. Explore and Propose sit with the board's heading. The route line is one quiet line with the reading's time and Refresh.

**Change header.** The existing header pattern: a chooser showing the change's name (options grouped by stage), one stage chip, the two counts as text, the route line, and Apply and Archive. No combined bar.

**Map.** The existing dependency map draws the artifacts as its cards and the schema's prerequisites as its arrows, plus one apply card. A skipped artifact is drawn as skipped and its outgoing arrows do not make dependents wait. Plan-only parts of the map (attribution, session activity, history jumps, the completion preview) are absent for a change, and the map's wording says artifacts where it says tasks for a plan. One line says what can be written now and what that unlocks, computed from the prerequisites. Cards keep their metrics; names wrap or shorten inside the card and are proven to fit by measurement.

**List.** Groups are task files (when more than one) and their headings; rows are tasks with a read-only checkbox mark, the upstream number and the text; a matched task has one quiet evidence line. The unfinished-only toggle is the existing one.

**Document.** The existing reader and Find, with a chooser of the change's documents: proposal, design, one entry per capability's spec delta, each task file, and with a custom schema each artifact's files. Text is paged from the service and rendered as inert Markdown. Only `http` and `https` links can be activated; every other link is shown as text.

**History.** The evidence lists described above and one sentence that the files' own history is not shown.

**Wording.** The existing plain-language rule applies to every new string and accessible name: the product's internal terms for source, store, coverage and reported, and the phrase "at least", do not appear in default visible text. This document and the requirements use those words for the concepts; the interface does not. A registered store is named as a registered OpenSpec repository with its id as literal text, a lower bound uses the existing plus mark, limited reading is said as reading only the standard OpenSpec layout, and evidence is said as what agents told Agent Progress. The exact strings in the three languages are fixed with the mock and pass the existing wording check.

**Drafts.** Each action calls the host's compose call in append mode, as the session actions do, and nothing else. A draft is a plain sentence that names the upstream workflow skill (`openspec-explore`, `openspec-propose`, `openspec-apply-change`, `openspec-archive-change`) and the change. It is a sentence, not a slash command, because the host appends it to whatever the composer already holds, where a slash command would not be recognised, and because command spellings differ between tools. Drafts are offered only for names that match the name pattern, so no draft can carry a line break or a direction-changing character. Templates exist in the three interface languages and are fixed with the mock.

**Refresh.** A reading is made when the stage board or a change is opened and when the reader asks. Ordinary refresh cycles do not touch OpenSpec, so the idle-traffic gate of the plan views is unchanged.

## Compatibility and rollback

- **Older service, newer interface.** No flag, no entry, no request.
- **Newer service, older interface.** The routes are unused.
- **Update.** The host asks for one permission review because the declared executable changed the service scope. Deferring leaves the new files installed and the service refused until approval; nothing is lost.
- **Unsupported, missing or refused command.** The file route, with the reason.
- **Rollback.** Revert the change. Nothing was stored, migrated or written outside existing data, and a later release without the declaration asks the host for one more review, because the scope comparison is an equality. Reverting also restores the earlier no-process statements, so the guides are reverted with the code.

## Verification approach

- A fixture corpus of synthetic OpenSpec roots: two active changes, a proposal-only change, a custom schema, globbed task files, skipped specs, no task tracking, an unreadable file, an archived change with unchecked tasks, a task list before and after an insertion, the same name in two worktrees, a store, a root whose `openspec` entry is a link, and a root whose top folder holds working-directory configuration that names a start-up file.
- Upstream `status` and apply replies for those fixtures, captured once from a real supported command through the private-folder arrangement into sanitized files with a synthetic root, and compared with both routes' output.
- A recording stand-in for the command in the supported Node-script form, with variants that hang, start a child of their own, overflow, fail, report other versions, and come in each refused form (another interpreter's script, a wrapper script, a shim folder, a `.bat` and a foreign `.cmd`). The command is not installed in continuous integration; a comparison against a real installed command is opt-in and reports a skip honestly.
- Service checks over authenticated HTTP for identity, validation, confinement, read-only behaviour (bytes and times before and after, including after link removal), bounds, the reply budget, and the evidence cases including archive, reopening and a reused name.
- Rendered checks of the stage board and the views at rail and phone widths in three languages, and a rehearsal that reads this repository's own changes on the rail and the board.

**Windows is proven in three tiers.** Portable checks run the Windows decision logic with stand-ins on Linux: lookup order with the extension list, refusals, the npm layout, the argument list, the stop command, and that no shell or launcher is ever started. The native Windows job then proves on a real system what stand-ins cannot: the Node-script form started through a real `node.exe`, the junction and its removal with the root unchanged, stopping a command that started a child, and the launch counts of the real service (zero for health and Setup, only allowlisted starts for an OpenSpec read). Not verified anywhere: a real standalone `openspec.exe` on Windows, other package managers' layouts, and the real command on Windows.

## Open points and limits

- The design mock precedes all interface work and is expected to add the two menu entries; the amendment to the menu requirements follows the mock and makes an earlier review of this change stale.
- No store is registered in the development environment. Store replies are pinned from a disposable data home; a real multi-store setup is not rehearsed.
- The permission review on update is verified against the supported host's scope comparison from an extracted host package, not in a native desktop session.
- The native form of the command cannot be imitated by a stand-in, so its start is exercised only with a real installed command.
- A command installed through a version manager's shim or another package manager's wrapper is refused and read through files. That is a deliberate loss of coverage in exchange for never running a launcher.
- Text matching will leave evidence unattached when an agent paraphrased a task, and path matching will leave it unattached when the reporting worktree was removed. Both are the intended failure direction.
- A page of the stage board costs about ten command runs. A command installed as a script starts more slowly than the measured standalone build; the page size and the request budget are tuned by measurement, and a page that runs out of time says so. Trusting upstream's list counts alone was rejected because they hide an unread task file.
