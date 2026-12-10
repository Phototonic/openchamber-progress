# Design

## What exists today

The extension reads nothing from OpenSpec. The companion recognises a write to a change's `tasks.md` or `proposal.md` as a possible plan write and raises an advisory hint; it reads no file and that behaviour is unchanged here. The service has no route that opens a project directory, declares no executable (`permissions: {}`) and starts no process anywhere in its runtime. A reported plan may record the canonical path of the document it mirrors; that recorded path is the only existing fact that ties a report to a file.

This change adds a reader, not a writer. OpenSpec files stay the source of what a change contains; verified reports stay the source of who did what and when; the two are shown side by side and never merged.

Upstream facts in this document come from the OpenSpec command 2.2.0 and from the upstream reference pages for the command line, `schema.yaml` and the apply instructions at upstream revision `1cd87c4e811dbfe6f3bd380fe111aafa2fee017e` (package version 2.3.0, whose manifest names `./bin/openspec.js` as the `openspec` entry). The published 2.x releases at the time of writing end with 2.2.0 and 2.3.0. An existing MIT-licensed OpenChamber extension for OpenSpec was used as a behaviour reference for the stage board and the workflow drafts; no code is copied.

## Contracts this change amends

Six documented statements change, each deliberately. Each is rewritten in the guides, by name, before the pull request that makes it true is merged. None is relaxed to make a check pass.

| Statement today | After this change |
|---|---|
| The runtime starts no process; on Windows in particular "no child process is part of the runtime" (contributing guide, backend, setup and compatibility guides, and the portable and native no-process checks). | The project owner approved one exception, on every system including Windows: while answering an OpenSpec read the service may start the declared `openspec` command, through `node` when it is installed as a Node script, and on Windows `taskkill`, the system's own tool for ending a process tree, when that command must be stopped. Health, Setup, permission checks, capture control, reporting, the companion and every other route still start nothing, and the checks prove both halves. |
| "The service never exposes project files, shell, SQL or generic fetch APIs" (backend guide). | One exception: read-only text of regular files under the `openspec` folder of a directory the request names, through the four fixed routes below. Still no shell, SQL, fetch or general file endpoint. |
| The service contribution declares `permissions: {}`. | It declares `exec: ["openspec", "node", "taskkill"]`; the host asks every installation to review permissions once. |
| The rail's More menu and the board's Plans menu list their entries exactly (`progress-surface-hierarchy`). | Each gains one entry, OpenSpec changes, present only when the service advertises OpenSpec reading; with it the Plans menu always exists. The two requirements are restated in this change from their latest text, with the placement the approved design mock fixed, and this change is archived after the change that last restated them. |
| When any count on the rail or board may be low, the surface shows one "Counts may be incomplete." indicator, last in its content (`incomplete-count-indicator`). | The indicator is absent while the stage board or a change is shown, as it already is in the product while a temporary panel is open. Plus marks stay, and a change states its own possibly low counts on its row and route line. The requirement is restated in this change. |
| "Tidy is always available on the full page": search, filtering, narrow screens or no eligible plans never hide the Tidy entry in the Plans menu (`closed-plan-tidy`). | While the OpenSpec stage board or a change is shown, the Plans menu, and Tidy in it, is one Back to plans away; the stage board's heading row keeps no Plans menu trigger. One scenario is added and the requirement is restated from its latest text. This change is archived after `slim-progress-surfaces`, which holds that text. |

The existing requirements of `windows-setup-responsiveness` and `managed-companion-delivery` concern health, Setup, permission checks and the companion. They stay true as written and are not modified. The plan map's own requirements (`dependency-map-view-controls`, `follow-reported-work`) describe a plan's map and also stay as written: the prerequisite line, the three-line title, the artifact wording of Fit and the absence of Follow work apply to a change's map only.

One new location on disk appears: the service runtime folder described under "Working directory". It is created by the first OpenSpec read that starts the command and by nothing else, so the documented statements that opening Setup, asking for status and inspecting create nothing stay true as written. The setup guide names the folder among the product's folders and in its removal steps.

## One change, several pull requests

The work lands as separate pull requests with separate source files. The service advertises `openspecChanges:1` in ready health once the routes answer; until the last step the real service answers from the file route only and the interface keeps its entry switched off. The built bundles expose the switch's state, so a packaging check can read it.

One pull request goes live: it adds the manifest declaration, connects the command runner to the running service and switches the interface entry on. A packaging check fails any build whose manifest declares the executables while its rail or board bundle lacks the OpenSpec entry, or the reverse. So no revision declares a permission it does not use, starts a command it has not declared, or shows a half-built surface. Protocol and schema stay 2.

## Read routes

Four query-free, authenticated POST reads, following the mention reads' precedent for requests that carry a directory (a path does not belong in a query string):

| Route | Request | Reply |
|---|---|---|
| `/v1/openspec/changes` | directory, optional store id, archived flag, cursor | route and reason, root token, stores (command route), change summaries with identity, both counts, stage and coverage, continuation |
| `/v1/openspec/change` | directory, root token, change identity | artifacts with prerequisites and status, apply requirements, tasks with file, line, heading and number, document list with opaque ids, coverage |
| `/v1/openspec/document` | directory, root token, change identity, document id, cursor | one page of that document's text |
| `/v1/openspec/evidence` | directory, root token, change identity, and the progress Store identifier and source binding that the other bound reads carry | linked plans, matched evidence per task, unmatched reported tasks, unattached plans, completeness |

Bodies are strict JSON within the existing 16 KiB request limit, with unknown keys refused. Failures are fixed codes only: invalid, unauthorized, not found, wrong method, conflict (stale root token, or a root that changed during the read), busy and unavailable. Raw input, paths and exception text are never echoed; a reason is one of a fixed set of codes, never upstream's or the system's message, because those carry absolute paths.

**Reply budget.** The shared contract defines one OpenSpec reply budget below the service's general 1 MiB reply limit (512 KiB to start with) and a cap for each text field (names by the name pattern, task text, headings, document pages). The service assembles a reply up to the budget; what does not fit is left out and the reply is marked incomplete, with a continuation where one exists, and shortened text is marked as shortened. A large change is therefore never refused as too large. Replies are `no-store` JSON.

Evidence is its own route because it depends on the Store: a Store that cannot be read must not hide the change's own facts. It checks the source binding as the other bound reads do and answers their binding and unverified-source refusals; the three file reads need no Store and no binding.

Reads are asynchronous and never block the service's event loop; health stays cheap and starts nothing. One read per root runs at a time; further requests for that root join it or are refused as busy. A request ends on its own timer and returns what it has, marked incomplete.

Initial bounds, fixed in the shared contract module and stated in the contract guide: eight active changes per page, fifty archived changes per page, two hundred files and one thousand tasks per change, a bounded number of entries and depth for any folder walk, the existing 256 KiB document limit per file, a ten-second deadline per command, fifteen seconds per request, four mebibytes of command output and at most two commands at once.

## Worktree validation and source identity

This is the first route that opens a directory named by a guest, so the boundary is stated on both sides.

**Interface.** A directory is offered only when it is a project root or a ready worktree in the host's current workspace list. Recorded plan directories, typed text and file content are never used as a directory. When the list changes so that the directory leaves it, the reading is retired.

**Service.** One module, the confined reader, is the only code that opens a file for reading; both routes, the document read and heading enrichment go through it. On every request it:

- checks the shape of the directory: absolute, local, within the path limit, no NUL; on Windows drive-qualified only, with network (`\\server\share`) and device (`\\?\`, `\\.\`) forms refused;
- resolves the directory and requires `openspec` directly inside it (no walking up) to be a real directory, not a link or junction: the entry itself is inspected, and its resolved path must equal the resolved root plus `openspec`. That path is the one confinement base for everything else. A change's own files are further confined to that change's folder;
- accepts a file only as a path relative to the confinement base, without `..`; it is never handed an absolute path to open;
- opens a file without following a link and without blocking, then checks on the open handle that it is a regular file and the same file it looked up, and reads at most one byte more than the limit;
- on Windows, where a file cannot be opened without following a link, first inspects every folder and the file along the relative path and refuses any link, junction or other reparse point, then opens the file and compares the open handle with what it inspected;
- never follows a directory link while walking, and caps entries and depth;
- derives the root token from the resolved path and the folder's device, file id and change or creation time, keyed with a secret that lives for one service run. The token is opaque: it reveals no path and cannot be forged or carried across runs.

On Windows a link swapped in between the inspection and the opening is a remaining race. The identity comparison narrows it and it is stated as a limit, not claimed closed.

The service cannot ask the host which worktrees exist; that check is the interface's. The service's guarantee is that whatever directory it is given, it reads only regular text files under that directory's real `openspec` folder and writes nothing there.

**Identity.** A change is `origin` (worktree or store) + root + change name + archive entry name or none. On the wire the root is the directory the request itself named, or the store id, bound by the root token. The canonical path never leaves the service: no reply field, token, document id or reason contains it. Document ids are opaque and resolved by the service against the change's own document list. The interface keys every reading, late-reply guard and selection by the account, the directory and this identity. An archive entry is the folder name under `changes/archive/`; its change name is the entry name without its leading date.

**Names.** The shared contract defines one ASCII pattern, `^[a-z0-9][a-z0-9._-]{0,63}$`, for change names and store ids. Only a matching name can become a command argument or part of a draft. A change folder whose name does not match is still listed and read through the file route, addressed by exact membership in the service's own listing; the interface shows a cleaned, shortened label with control and direction-changing characters removed. The command's version is shown only when it is a plain version number, defined as exactly `^\d+\.\d+\.\d+$`; prerelease and build suffixes are unsupported and use the file route. The name pattern is also the Windows quoting guarantee for command arguments and must not be loosened.

**Stores.** A store is a standalone OpenSpec repository registered on the machine. The command's store list is the only supported way to learn of one, and its selector is the only supported way to read one, so stores exist on the command route only. A store's root is the path the command reports for it; it passes the same shape and real-directory checks and gets the same confinement base. The file route does not read the registry, whose format is upstream's own.

## Command route

**Grant.** The manifest declares `service.permissions.exec: ["openspec", "node", "taskkill"]`. The host documents this list as the named programs a service starts. It shows the list in its approval dialog and makes it part of the service's approval scope, which it compares for equality, so an installation approved for an earlier release must review permissions once after updating; until then the host refuses the service. This is the same host behaviour as when turn observations widened the service scope. The extension adds no consent of its own: a second switch would not be enforceable against the host's model and would only blur who granted what. The service cannot observe approval either. An installation that has not approved the permission has no service to answer, and the interface shows its existing service-unavailable state, so "permission not approved" is not a reason a reading or its route line can carry.

What is actually started is said in the same words in the requirements and the guides: the `openspec` command, directly when it is a native program and through `node` when it is installed as OpenSpec's own Node script; and on Windows `taskkill`, only to stop that command. `taskkill` is listed because it is a separate tool with a job of its own. `node` is declared because an npm-installed `openspec` runs as OpenSpec's own script through a native `node`; the service never starts `node` for anything else. The permission review therefore shows what actually runs.

The host shows the declaration but does not confine the process, so the service confines itself. The rules below are in order of importance.

**Working directory.** The command is never started inside a worktree or a store. A runtime or a version manager may read configuration from the working directory, and such configuration can name code to load at start-up. Reading a change must not run code from the repository being read, and upstream has no option that names the root, so the command runs in a folder of the service's own.

- *The service runtime folder* is a folder named `agent-progress-runtime` under the user's state folder: `XDG_STATE_HOME` when it is set to an absolute path, otherwise `.local/state` under the home folder, and on Windows the local application data folder. It is separate from the managed binding folder, the progress store and the extension's code folder. An explicit value that is not usable is an error, not a reason to fall back.
- It holds one dedicated parent for run folders. Both are created by the first read that starts the command, with access for the service's user only on Linux and macOS and with the profile's inherited per-user permissions on Windows. Ownership checks differ by system. On Linux and macOS the parent and the runtime folder must each be a real directory (not a link), owned by the service's user, with no group or other write bit; otherwise the command route is not used. On Windows the check is only that each is a real directory, not a link or reparse point, on a drive-qualified local path (UNC refused); no ownership or ACL query is made, following the setup guide's Windows rule, so that limit is stated rather than hidden. Health, Setup, status, inspection and reads through files neither create nor touch them.
- Every command gets a run folder of its own, newly created under that parent with a random name and the same access, never shared and never reused. The version report, the store list and every read with the store selector get an empty one.
- For a worktree read the run folder holds nothing but a link named `openspec` (a symbolic link, or a junction on Windows) to the confinement base. If the link cannot be created the file route is used with a fixed reason; a real directory or a copy named `openspec` is never made in its place.
- The command is started with the resolved run folder as its working directory.
- When the runtime folder cannot be determined, validated or created, or when, once resolved, it lies inside the root being read, the command route is not used.
- After the command returns, the root's `openspec` folder is identified again. If it is no longer the folder the read started with, the reply is discarded as a conflict.

**Removing a run folder.** The link points into a worktree, so removal is the one place where this design could alter one. The rules are therefore narrow:

1. Removal starts only once the command is known to have exited.
2. The entry itself is inspected and, for the current run, must be the link that this run created. Anything else in a run folder (a real directory, another link, a file) is never deleted: the folder is left as found and a fixed diagnostic is recorded. For leftovers from an earlier service run the criterion is different, because there is no run to identify: a folder is removed only if all three hold: its name matches the service's random-name pattern; its only entry is `openspec`; and `lstat` says that entry is a link or junction. Anything else is left as found, with a diagnostic.
3. The link itself is removed: by unlinking on Linux and macOS, by removing the directory entry on Windows.
4. The empty run folder is then removed without recursion. No recursive delete and no helper that deletes trees is ever used.
5. A removal refused because the entry is busy is retried a bounded number of times and then left.
6. Leftovers are cleared, by the same rules and in the dedicated parent only, before the first command of a service run. Only run folders older than the longest request budget plus a margin are touched, because a newer one may belong to another running service.

**Which file is started.** The service resolves the command itself and passes a full path; it never relies on the system's own search, which on Windows looks in the working directory first.

- The search path is the `PATH` of the service, keeping only absolute local entries outside the root being read. Relative, empty, network and device entries are skipped. On Windows the extension list (`PATHEXT`) orders the candidates in each entry.
- The first match is the one the user's own shell would run, and it decides. If it is not in a supported form the command route is not used; the service never skips past it to a later match.
- Whether a file is a native program is decided by its leading bytes (the executable format of the system), never by its name or extension.
- **Native program.** A native executable that is still named `openspec` (`openspec.exe` on Windows) after links are resolved, lies outside the root and is not in a version manager's shim folder.
- **OpenSpec's own Node entry script.** The script is found through the installed package's manifest, at a fixed place:
  - on Linux and macOS the first match resolves, through links, to a script whose first line names `node` through `env`; the manifest is the nearest `package.json` within a small fixed number of folders above that script;
  - on Windows the first match is the `openspec.cmd` launcher of a global npm installation. The launcher is neither read nor run. The manifest is looked for at exactly `node_modules\@fission-ai\openspec\package.json` beside it.
  - The manifest is read through the confined reader's bounded, no-link read. Its `name` must be exactly `@fission-ai/openspec`. Its entry for `openspec` must be a relative path without `..`, ending in `.js`, `.mjs` or `.cjs`, that names a regular file inside the package folder with no link along the way; on Linux and macOS it must be the script the first match resolved to. The package folder and the script must lie outside the root. On Windows paths are compared case-insensitively in their resolved native form.
  - The manifest's version must match `^\d+\.\d+\.\d+$`, be in the tested list and equal the version the command then reports.
  - The script is started as `node <script> <arguments>`. `node` is resolved by the same rules: the first match on the filtered search path, a native program by content, still named `node` (`node.exe`) after links are resolved. A `node.cmd`, a `.bat` file, a script or a shim in that place means the command route is not used.
- Everything else is refused with a fixed reason and the file route is used: `.bat` files, other `.cmd` files, wrapper scripts, scripts for another interpreter, shim folders, other package managers' layouts and local `.bin` launchers on Windows.
- Nothing is ever resolved through a package runner, the worktree's dependency folders or the working directory, and the command interpreter is never started.

**Arguments and environment.** The command is started directly with an argument list built from fixed templates, without a shell, with closed input and a hidden window. The only variable parts are a change name and a store id, each matching the name pattern and present in the service's own listing. The environment is built explicitly: the filtered search path, home and temporary folders, locale, the configuration and data home overrides when set, on Windows the profile and system folder variables a program needs, and the switches that turn telemetry and update checks off.

**Stopping and limits.** A deadline or the output limit stops the command together with anything it started. The request ends on its own timer, not when the command exits. Error output is discarded. At most two commands run at once across all roots. A stopped or failed command yields an incomplete reading, never a partial parse.

- On Linux and macOS the command runs in its own process group, which is signalled to end and then killed after a short grace period.
- On Windows the service ends the process tree with `taskkill`, under these guards. The tool is `System32\taskkill.exe` under the folder the system-root variable names; that variable must be a drive-qualified local path and the file a regular file; it is never looked up on the search path. Its arguments are the tree and force options and one process id, which is the integer id of a command the service itself started and that has not yet reported its exit. It is never started after that exit, because the id may by then belong to another program. It has a short deadline of its own and its output is discarded.
- If the tool is unusable or fails, the service ends the command process itself. Anything that process had started may then outlive it; this is stated as a limit and no claim is made that it ends with the service.

**Commands.** `version --json` (never with the registry check; remembered per executable file until that file changes), `store list --json`, `list --json`, `list --archived --json`, `status --all --json`, `status --change <name> --json`, `instructions apply --change <name> --json`, and the same reads with `--store <id>`. Nothing else. A first list request runs the store list, the change list, the status of all changes and the apply instructions of each change on its page, so that a row and the opened change state the same facts. Upstream's list counts do follow the schema's tracked files, but they silently leave out a file that could not be read and do not say whether task tracking is configured; only the apply instructions report both. A measured run of the standalone 2.2.0 command takes well under a tenth of a second.

**Versions.** A plain version number is exactly `^\d+\.\d+\.\d+$` (the reported version and the manifest version alike); prerelease and build suffixes are unsupported and use the file route. The command route is used only for a release named in the tested list, an exact allowlist that the shared contract records and the contract guide states: at this release, 2.2.0 and 2.3.0. A release enters the list only after the reply comparison and the canary below have passed against it, on Linux and on the native Windows job; any other version, an untested patch release such as 2.2.1 or 2.3.1 included, is read through files with the "version not tested yet" reason until a release of this extension has tested it. If a release named here does not pass before going live, it is taken out of the list first.

For a listed release the service reads only the fields it needs (for example `artifacts[].id`, `requires`, `status`, `missingDeps`, `applyRequires`, `tasks[]`, `progress`, `taskTrackingConfigured`, `state`, `unavailableTrackingFiles`, `root.path`) and ignores the rest; real replies carry fields the reference pages do not name. Artifact status values are `done`, `ready`, `blocked` and `skipped`; an unknown value makes the reply unusable. An error reported inside a JSON reply is a failed command.

**Canary.** The run folder's link exposes the whole `openspec` folder to the command, and a later upstream release could start acting on what a repository writes there: a hook, a script or a template named in `openspec/config.yaml` or in a project schema. The corpus therefore holds a root whose configuration and project schema carry hook-like keys and templates that would write a marker file if anything ran them. The canary reads that root with a real command of each release in the list and asserts that no marker appears and that every file keeps its bytes and times. It runs in the opt-in real-command test and on the native Windows job.

**Untrusted output.** The command reports its root and its files as absolute paths. Their spelling depends on the system and on how the command resolves links: a file may be reported under the run folder's link or under the real `openspec` folder, and one folder may be spelled in more than one way (a system alias such as `/var` and `/private/var`, a short and a long name on Windows).

- The reported root must pass the directory shape check, is then resolved, and must equal the resolved run folder, compared case-insensitively on Windows. A read with the store selector runs in an empty run folder, so its reported root must instead equal the root the service validated for that store. Otherwise the reply is unusable. What the command reports as the root of a store read is pinned with the store replies before this rule is built.
- A reported file is never opened, resolved or inspected as reported. Its text is matched by prefix against the spellings the service itself knows of two folders: the link inside the run folder (as created and as resolved, and on Windows in both resolved forms) and the confinement base. The rest, below `openspec`, must be a relative path without `..`. Only that relative path is given to the confined reader, which opens it under the confinement base with all its checks. A path that matches neither folder is dropped. A store has no link, so its files are matched against its confinement base only.
- A task whose file lies outside its change's folder is dropped before any of its fields is used, and the reading is marked incomplete. Names are used only when the service's own listing holds them. Text is passed on as literal data within the field caps.

**Archived changes.** The command lists archived changes with their task counts but refuses their names for status and apply instructions. Their artifacts and tasks therefore come from the file route, and the reading says so.

**Other routes.** Health, Setup, capture control, reporting and all Store reads start no process on any system. The static check allows exactly one service module to refer to the process API. The dynamic checks observe every process entry point, including starts made from worker threads, and prove on the real service that those routes start nothing and that an OpenSpec read starts only allowlisted invocations.

## File route

The file route applies the default schema as upstream ships it: `proposal` (`proposal.md`), `specs` (`specs/**/*.md`, after proposal), `design` (`design.md`, after proposal) and `tasks` (`tasks.md`, after specs and design); the apply step requires tasks and tracks `tasks.md`. An artifact is done when its output exists, ready when its prerequisites are done or skipped, and blocked otherwise.

It reads two facts without a YAML parser, by exact line form only: the schema name in `openspec/config.yaml` and in a change's metadata file, and the skipped-specs marker in that metadata file. A schema name other than the default, a project schema folder that overrides the default's name, or either key in a form it does not recognise makes the artifacts and the stage unknown. Documents under the default names are still listed.

Tasks are parsed with upstream's rule at the pinned revision: a list item with a checkbox, under any list marker upstream accepts (a hyphen, an asterisk, a plus sign or a number), whose text may wrap onto the following lines. The edge cases are not restated here; they are settled by parity. The parser is proven against pinned upstream apply replies for every fixture, and the corpus includes wrapped text, nested items, numbered markers, an empty checkbox and a checkbox inside a code fence.

The file route always marks its reading as limited to the default schema, because it cannot see a user-level schema override.

## Who does what

These duties are shared between modules and each has one owner, fixed as interfaces in the shared contract:

| Duty | Owner |
|---|---|
| Validating a root and opening, listing and reading files inside it | The confined reader. No other module opens a file for reading. |
| Reading the few files the command route needs outside any root: the package manifest, the first line of the entry script, the leading bytes of an executable | The confined reader's bounded, no-link read under a base folder the caller names. The command route opens no file itself. |
| Creating and removing run folders and their links | The command route's run-folder module, by the rules above. It starts nothing, and no other module creates or removes anything. |
| Starting and stopping a process | The command runner. It is the one module that refers to a process-starting interface. |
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

**Entries.** One entry per surface, named OpenSpec changes, inside an existing menu, present only when the service advertises the flag; without the flag there is no entry, no request and no statement about changes, and both menus list exactly what they list today. The approved design mock fixed the places, and the two menu requirements are restated accordingly (see the table above).

- *Rail, More.* With a plan shown, the entry follows Sessions, the other temporary panel, and comes before the separator and the rail-wide rows (Hide quiet plans, Settings). With no plan shown it is the first row, followed by a separator, so a worktree with changes but no plan still reaches it. With a change open, the plan's own rows (Copy update, Handoff note, Preview completions, Sessions and Finish as cancelled) are absent; the entry stays first and returns to the stage board.
- *Board, Plans menu.* The entry is the last row, after Insights, and like Insights it is a checked entry for a view. It needs neither the cleanup capability nor a closed plan, so with the flag advertised the menu exists even when it would otherwise hold nothing. Keyboard order is Select plans, the Tidy entry, Insights, OpenSpec changes. The board's More holds plan actions only: it never lists the entry and is not offered for a change.

**Placement.** On the rail the stage board is a temporary panel under the plan header with Back, like Sessions; a session without a plan shows the same panel without a plan header. On the board it takes the plan list's column, with Back to plans above its heading, and a chosen change opens in the detail column beside it; until one is chosen that column shows a neutral empty state in the existing empty-detail pattern (a plain Choose a change line where none fits), never the previous plan reading. Below the 820 CSS pixel browse breakpoint the plan list is only a chooser, so the stage board takes the detail column and the chooser's row is not shown with it. The plan list's header row, which holds the Plans menu, is replaced together with the list, and so is a shown search with its results; Back to plans brings the header row, the Plans menu and the reader's search and filter back, scope included.

**Stage board.** Plain rows grouped by stage with spacing only. Empty stages take at most their heading. Archived is a closed group that reads on opening. Above the rows come, in order, the return, the heading, what the stage board is scoped to (the worktree's name on the rail, the scope choice on the board), one row holding the two buttons Explore and Propose, and the route line with the reading's time and Refresh. That two-button row is deliberate and is the stage board's only row of draft buttons; it is allowed beside the rule that the stage board adds no second bank of controls.

**Change header.** The existing header pattern: the change's name, one stage chip, the two counts as text, the route line, and Apply and Archive. No combined bar. Where no stage board is shown beside the change, on the rail and on the narrow board, the name is a chooser of the worktree's changes. The host kit's select has no option groups, so "grouped by stage" is realised as stage order, the five stages and then the changes whose stage is not known, with each option's stage as its hint.

**Route line.** One quiet line in one of two forms: read by the `openspec` command, naming its version; or files read directly, standard layout only, followed by one reason. The contract's reasons map onto four visible ones: the command was not found; this way of installing it is not supported (an unsupported form, and a version that is not a plain number, which is never shown); its version is not supported yet, naming the version (a release outside the tested list, or a reported version that differs from the installed package's); and the command cannot be used for this folder (the link or the service's runtime folder could not be used). A command that was started and failed reads as the command having stopped with an error, beside whatever the files gave. The contract's code for a reply that never had a command to try has no wording of its own; the line then gives the files sentence alone. Unread files and a possibly incomplete list are added to the same line. There is no "permission not approved" form, for the reason given under "Grant".

**Map.** The existing dependency map draws the artifacts as its cards and the schema's prerequisites as its arrows, plus one apply card. A skipped artifact is drawn as skipped and its outgoing arrows do not make dependents wait. Plan-only parts of the map (attribution, session activity, history jumps, the completion preview and Follow work) are absent for a change, and the map's wording says artifacts where it says tasks for a plan, in the Fit control's accessible name and tooltip too. One line says what can be written now and what that unlocks, computed from the prerequisites. Cards keep their metrics, and their text is proven to fit by measurement.

A waiting card has one prerequisite line for what it still waits for. The line names the prerequisite only when there is exactly one and its name fits; otherwise it gives a count, as in "After 2 artifacts". The arrows and the card's accessible name carry the names. This is how a proposal-only change shows that tasks waits for specs and design: by the two arrows, the accessible name and the line that says what writing both unlocks. A title may take three lines when its card has no prerequisite line, and two otherwise, so long artifact names of a custom schema fit. A plan's cards keep their two-line title.

**List.** Groups are task files (when more than one) and their headings; rows are tasks with a read-only checkbox mark, the upstream number and the text; a matched task has one quiet evidence line. The unfinished-only toggle is the existing one.

**Document.** The existing reader and Find, with a chooser of the change's documents: proposal, design, one entry per capability's spec delta, each task file, and with a custom schema each artifact's files. Text is paged from the service and rendered as inert Markdown. Only `http` and `https` links can be activated; every other link is shown as text.

**History.** The evidence lists described above, each under a heading in plain words, and one sentence that the files' own history is not shown. The History view's existing heading keeps its wording.

**Incomplete-count indicator.** The "Counts may be incomplete." indicator is not shown while the stage board or a change is shown, on either surface, and comes back under its existing rules when the reader returns to plans. No plan is read beside the stage board, so nothing it explains is on screen; its Load more and dismissal act on counts read for plans. The one exception is an incomplete zero count in the rail footer or the board's top bar, which shows no number and so keeps the indicator beside it. Other counts that stay in view and may be low keep their plus mark. A change's own possibly low counts carry the plus mark and give their reason on the change's row or on the route line.

**Wording.** The existing plain-language rule applies to every new string and accessible name: the product's internal terms for source, store, coverage and reported, and the phrase "at least", do not appear in default visible text. This document and the requirements use those words for the concepts; the interface does not. A registered store is named as a registered OpenSpec repository with its id as literal text, a lower bound uses the existing plus mark, a limited reading is said as "standard layout only" (the requirements and the contract keep "default schema only" as the internal term), and evidence is said as updates from agents, as in "Agent updates that match no task" and "Updates from agents could not be read". The exact strings in the three languages were fixed with the approved mock and pass the existing wording check.

**Drafts.** Each action calls the host's compose call in append mode, as the session actions do, and nothing else. A draft is a plain sentence that names the upstream workflow skill (`openspec-explore`, `openspec-propose`, `openspec-apply-change`, `openspec-archive-change`) and the change. It is a sentence, not a slash command, because the host appends it to whatever the composer already holds, where a slash command would not be recognised, and because command spellings differ between tools. Drafts are offered only for names that match the name pattern, so no draft can carry a line break or a direction-changing character. Templates exist in the three interface languages and are fixed with the mock.

**Refresh.** A reading is made when the stage board or a change is opened and when the reader asks. Ordinary refresh cycles do not touch OpenSpec, so the idle-traffic gate of the plan views is unchanged.

## Compatibility and rollback

- **Older service, newer interface.** No flag, no entry, no request.
- **Newer service, older interface.** The routes are unused.
- **Update.** The host asks for one permission review because the declared executables changed the service scope. Deferring leaves the new files installed and the service refused until approval; nothing is lost.
- **Unsupported, missing or refused command.** The file route, with the reason.
- **A newer upstream release.** Read through files, with the reason, until a release of this extension has tested it and added it to the list.
- **Rollback.** Revert the change. Nothing was stored or migrated, and nothing was written to a worktree, a store, the progress Store or the managed binding. What may remain is the service runtime folder with run folders that are empty or hold one link; the setup guide says how to remove it and warns against tools that follow junctions. A later release without the declaration asks the host for one more review, because the scope comparison is an equality. Reverting also restores the earlier no-process statements, so the guides are reverted with the code.

## Verification approach

- A fixture corpus of synthetic OpenSpec roots: two active changes, a proposal-only change, a custom schema, globbed task files, skipped specs, no task tracking, an unreadable file, an archived change with unchecked tasks, a task list before and after an insertion, the same name in two worktrees, a store, a root whose `openspec` entry is a link, the canary root, and a root whose top folder holds a file with a synthetic name that one stand-in variant loads when it finds it in its working directory.
- Upstream `version`, `list`, `status` and apply replies for those fixtures, captured from each release of the tested list, installed from a committed lock file with install scripts off and run through the run-folder arrangement, into sanitized files with a synthetic root, and compared with both routes' output.
- A recording stand-in for the command in the supported Node-script form, which records its working directory, arguments and environment. Variants hang, start a child of their own, overflow, fail, report other versions, report their files under the link instead of the real folder, load the synthetically named file from the working directory, and come in each refused form (another interpreter's script, a wrapper script, a shim folder, a `.bat` and a foreign `.cmd`). The working-directory rule is proven with these alone: every recorded working directory is a run folder that held only the link, and the variant that would load a file from a worktree's top folder never finds it.
- The real command is run in two places. An opt-in test compares replies and runs the canary against a real installed command and reports a skip honestly where none is installed. The native Windows job installs each release of the tested list from its lock file and runs the same test, where it may not skip; a check keeps the contract's list equal to exactly the set of releases whose lock folders that job installs and tests.
- Service checks over authenticated HTTP for identity, validation, confinement, read-only behaviour (bytes and times before and after, including after link removal), bounds, the reply budget, and the evidence cases including archive, reopening and a reused name.
- Rendered checks of the stage board and the views at rail and phone widths in three languages, and a rehearsal that reads this repository's own changes on the rail and the board.

**Windows is proven in three tiers.** Portable checks run the Windows decision logic with stand-ins on Linux: lookup order with the extension list, refusals, the fixed manifest place, the argument list, the guards on `taskkill`, both spellings of reported paths, and that no shell or launcher is ever started. The native Windows job then proves on a real system what stand-ins cannot: the Node-script form started through a real `node.exe`, the junction and its removal with the root unchanged, files reported in both forms, stopping a command that started a child, the real command of each tested release in its npm form with the canary, and the launch counts of the real service (zero for health and Setup, only allowlisted starts for an OpenSpec read). Not verified anywhere: a real standalone `openspec.exe` on Windows and other package managers' layouts. The reader's remaining race on Windows, a link swapped in between inspection and opening, is accepted and not tested.

## Open points and limits

- The approved design mock fixed the two menu entries, and the menu and indicator requirements are restated in this change. That amendment makes an earlier review of this change stale for those requirements, and this change cannot be archived before the change that last restated the menu requirements.
- The mock shows neither the board's More for an open change nor a Plans menu beside the stage board. Both are settled from existing rules: the board's More holds plan actions only, so it is not offered for a change, and the plan list's header row is replaced together with the list. The Plans menu, and Tidy in it, returns with Back to plans, which the restated `closed-plan-tidy` requirement says; the stage board's heading row keeps no Plans menu trigger.
- Deliberate deviation from the approved captures: the wide-board captures show a More trigger (three dots) in the change header. This change drops it, because the board's More holds plan actions only and would be empty for a change.
- A waiting card with several outstanding prerequisites shows only their number. A sighted reader gets the names from the arrows and from the line that says what unlocks next; the accessible name lists them.
- No store is registered in the development environment. Store replies are pinned from a disposable data home; a real multi-store setup is not rehearsed.
- The permission review on update is verified against the supported host's scope comparison from an extracted host package, not in a native desktop session.
- The native form of the command cannot be imitated by a stand-in, so its start is exercised only with a real installed command, in the opt-in test. On the native Windows job the real command runs in its npm form only.
- A native launcher that starts another program cannot be told apart from the command itself. What covers it is the working-directory rule, the fixed arguments and the tree stop, not the form check.
- A command installed through a version manager's shim, another package manager's wrapper or a local `.bin` launcher on Windows is refused and read through files. That is a deliberate loss of coverage in exchange for never running a launcher.
- A reader whose command is not in the tested list reads through files until a release of this extension adds it to the list. That is the cost of accepting only what was tested.
- On Windows, when `taskkill` is unusable, a process started by a stopped command may outlive it.
- Starting the Node script under Node's own permission model, so that the runtime itself refuses writes and child processes, is a possible later hardening. It is not part of this change.
- Text matching will leave evidence unattached when an agent paraphrased a task, and path matching will leave it unattached when the reporting worktree was removed. Both are the intended failure direction.
- A page of the stage board costs about ten command runs. A command installed as a script starts more slowly than the measured standalone build; the page size and the request budget are tuned by measurement, and a page that runs out of time says so. Trusting upstream's list counts alone was rejected because they hide an unread task file.
