# Design

## What exists today

The extension reads nothing from OpenSpec. The companion recognises a write to a change's `tasks.md` or `proposal.md` as a possible plan write and raises an advisory hint; it reads no file and that behaviour is unchanged here. The service has no route that opens a project directory, declares no executable (`permissions: {}`) and starts no process anywhere in its runtime. A reported plan may record the canonical path of the document it mirrors; that recorded path is the only existing fact that ties a report to a file.

This change adds a reader, not a writer. OpenSpec files stay the source of what a change contains; verified reports stay the source of who did what and when; the two are shown side by side and never merged.

Upstream facts in this document come from the OpenSpec command 2.2.0 and from the upstream reference pages for the command line, `schema.yaml` and the apply instructions at upstream revision `1cd87c4e811dbfe6f3bd380fe111aafa2fee017e` (package version 2.3.0). An existing MIT-licensed OpenChamber extension for OpenSpec was used as a behaviour reference for the stage board and the workflow drafts; no code is copied.

## One change, several pull requests

The work lands as separate pull requests with separate source files. The service advertises `openspecChanges:1` in ready health only when the routes below are complete, and the interface offers its entry only when it sees the flag, so the development branch never shows a half-built surface. Protocol and schema stay 2. The command runner is connected to the running service in the same pull request that adds the manifest declaration, so the service never starts a command it has not declared and never declares one it cannot run; until then the real service answers from the file route.

## Read routes

Four query-free, authenticated POST reads, following the mention reads' precedent for requests that carry a directory (a path does not belong in a query string):

| Route | Request | Reply |
|---|---|---|
| `/v1/openspec/changes` | directory, optional store id, archived flag, cursor | route and reason, root token, stores (command route), change summaries with identity, both counts, stage and coverage, continuation |
| `/v1/openspec/change` | directory, root token, change identity | artifacts with prerequisites and status, apply requirements, tasks with file, line, heading and number, document list, coverage |
| `/v1/openspec/document` | directory, root token, change identity, document id, cursor | one page of that document's text |
| `/v1/openspec/evidence` | directory, root token, change identity, and the store id and source binding that the other bound reads carry | linked plans, matched evidence per task, unmatched reported tasks, unattached plans, completeness |

Bodies are strict JSON within the existing 16 KiB request limit, with unknown keys refused; a directory is at most 4096 code units without NUL, as for the mention reads. Failures are fixed codes only: invalid, unauthorized, not found, wrong method, conflict (stale root token), too large, busy and unavailable. Raw input, paths and exception text are never echoed; a reason is one of a fixed set of codes, never upstream's or the system's message, because those carry absolute paths. Replies are `no-store` JSON within the existing 256 KiB reply limit. Evidence is its own route because it depends on the Store: a Store that cannot be read must not hide the change's own facts. It checks the source binding as the other bound reads do and answers their binding and unverified-source refusals; the three file reads need no Store and no binding.

Reads are asynchronous and never block the service's event loop; health stays cheap and starts nothing. One read per root runs at a time, and its commands run one after another. Further requests for that root join it or are refused as busy. A read that reaches its time budget returns what it has, marked incomplete.

Initial bounds, fixed in the shared contract module and stated in the contract guide: eight active changes per page, fifty archived changes per page, two hundred files and one thousand tasks per change, the existing 256 KiB document limit per file, a ten-second deadline per command, fifteen seconds per request and four mebibytes of command output.

## Worktree validation and source identity

This is the first route that opens a directory named by a guest, so the boundary is stated on both sides.

**Interface.** A directory is offered only when it is a project root or a ready worktree in the host's current workspace list. Recorded plan directories, typed text and file content are never used as a directory. When the list changes so that the directory leaves it, the reading is retired.

**Service.** On every request the service checks the shape of the directory, resolves it to its canonical path, requires an `openspec` folder directly inside it (it does not walk up to a parent) and derives the root token from the canonical path and the folder's file identity. It opens only regular files whose canonical path lies inside that folder, never follows a link out of it, and never opens a path it did not derive itself or validate against the root. The service cannot ask the host which worktrees exist; that check is the interface's, and the service's guarantee is that whatever directory it is given, it reads only that directory's `openspec` folder and writes nothing.

**Identity.** `origin` (worktree or store) + canonical root or store id + change name + archive entry name or none. The interface keys every reading, late-reply guard and selection by the account, the directory and this identity. An archive entry is the folder name under `changes/archive/`; its change name is the entry name without its leading date.

**Stores.** A store is a standalone OpenSpec repository registered on the machine. The command's store list is the only supported way to learn of one, and its selector is the only supported way to read one, so stores exist on the command route only. A store's root is the path the command reports for it; the same confinement applies inside that root. The file route does not read the registry, whose format is upstream's own.

## Command route

**Grant.** The manifest declares `service.permissions.exec: ["openspec"]`. On the supported host this value is part of the service's approval scope and is compared for equality, so an installation approved for an earlier release must review permissions once after updating; until then the host refuses the service. This is the same host behaviour as when turn observations widened the service scope. The extension adds no consent of its own: a second switch would not be enforceable against the host's model and would only blur who granted what.

**Enforcement.** The host shows the declaration but does not confine the process, so the service confines itself:

- The executable is the first regular, executable file named `openspec` on an absolute `PATH` entry, where neither the entry nor the file's canonical path lies inside the root being read. Relative and empty entries are skipped. Nothing is ever resolved through a package runner, the worktree's dependency folders or the working directory.
- It is started directly, without a shell, with closed input, the root as working directory and an argument list built from fixed templates.
- The only variable parts are a change name and a store id. Each must match a strict pattern (it cannot begin with a hyphen or contain a separator) and must be present in the service's own listing before it is used.
- The environment is built explicitly: search path, home, temporary folder, locale, the configuration and data home overrides when set, and the switches that turn telemetry and update checks off. The search path handed to the process is the same filtered list, so an interpreter named on a script's first line is not found inside the worktree either.
- A deadline stops the process, first politely and then forcibly; an output limit does the same. A stopped or failed command yields an incomplete reading, never a partial parse.

**Commands.** `version --json` (never with the registry check; remembered per executable file until that file changes), `list --json`, `list --archived --json`, `status --all --json`, `status --change <name> --json`, `instructions apply --change <name> --json`, `store list --json`, and the same reads with `--store <id>`. Nothing else. A list request runs the list, the status of all changes and the apply instructions of each change on its page, so that a row and the opened change state the same facts. Upstream's list counts do follow the schema's tracked files, but they silently leave out a file that could not be read and do not say whether task tracking is configured; only the apply instructions report both. A measured run of the standalone 2.2.0 command takes well under a tenth of a second, so a page of eight costs about ten short runs.

**Versions.** The command route needs a 2.x version at or above 2.2.0. Later 2.x releases are accepted, not separately certified. The service reads only the fields it needs (for example `artifacts[].id`, `requires`, `status`, `missingDeps`, `applyRequires`, `tasks[]`, `progress`, `taskTrackingConfigured`, `state`, `unavailableTrackingFiles`, `root.path`) and ignores the rest; real replies carry fields the reference pages do not name. Artifact status values are `done`, `ready`, `blocked` and `skipped`; an unknown value makes the reply unusable. An error reported inside a JSON reply (`status[]` with an error severity) is a failed command.

**Archived changes.** The command lists archived changes with their task counts but refuses their names for status and apply instructions. Their artifacts and tasks therefore come from the file route, and the reading says so.

**Windows.** No process is started on Windows in this release, and the file route is used with that reason. The existing contracts say that Windows starts no process; an installed command there is usually a script shim that needs a shell, and Windows resolves executables from the working directory first. Supporting a real executable on Windows is left to a later change that can show it is safe on both counts and amends those contracts.

**Other routes.** Health, Setup, capture control, reporting and all Store reads start no process on any system. The portable check that observes every process entry point is extended to these routes and to the Windows path of the OpenSpec read.

## File route

The file route applies the default schema as upstream ships it: `proposal` (`proposal.md`), `specs` (`specs/**/*.md`, after proposal), `design` (`design.md`, after proposal) and `tasks` (`tasks.md`, after specs and design); the apply step requires tasks and tracks `tasks.md`. An artifact is done when its output exists, ready when its prerequisites are done or skipped, and blocked otherwise.

It reads two facts without a YAML parser, by exact line form only: the schema name in `openspec/config.yaml` and in a change's metadata file, and the skipped-specs marker in that metadata file. A schema name other than the default, a project schema folder that overrides the default's name, or either key in a form it does not recognise makes the artifacts and the stage unknown. Documents under the default names are still listed.

Tasks are parsed with upstream's rule at the pinned revision: a list item with a checkbox, under any list marker upstream accepts (a hyphen, an asterisk, a plus sign or a number), whose text may wrap onto the following lines. The edge cases are not restated here; they are settled by parity. The parser is proven against pinned upstream apply replies for every fixture, and the corpus includes wrapped text, nested items, numbered markers, an empty checkbox and a checkbox inside a code fence. Headings are read by the service on both routes, because upstream reports a task's file and line but not its section.

The file route always marks its reading as limited to the default schema, because it cannot see a user-level schema override.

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

**Plan to change.** A plan is a candidate when its recorded document path canonically lies inside `openspec/changes/<name>/` or `openspec/changes/archive/<entry>/` of the same root. The path decides the target. Two cases need a rule:

- The recorded path names an active change that no longer exists, and exactly one archive entry carries that name: the plan follows to that entry, marked as moved with the archive.
- The recorded path names an active change that exists while an archive entry also carries that name: the plan could belong to either, so it is attached to neither and listed under both with that reason.

A plan that is finished and reopened keeps its identity and its recorded path, so it stays where it was. A change moved back out of the archive is found again by the original path.

**Task to task.** Upstream task numbers are positions: inserting a task shifts every later number, and a reporter's own identifiers may happen to equal old positions. Evidence is therefore attached only when the reported title and the source text are equal after normalisation (Unicode normal form, case, collapsed white space, and a leading outline number removed from both) and unique on both sides. Everything else stays visible as reported but not matched. This under-attaches on purpose: a wrong attachment would put one task's blocker on another.

**What is shown.** On a matched task: the reported status and since when (exact or a lower bound, as the existing timing read gives it), the assignee, and a current blocker with its reason and report time, each from existing reads and marked as coming from reports. In History: linked plans with an action that opens the plan in the plan reading, unmatched reported tasks, and unattached plans.

## Interface

**Reading kinds.** The frame gains a second kind of reading beside the plan reading. A change reading is keyed by account, directory and change identity, lives in the frame only and is never written to device storage; the plan reading it replaced is kept and restored on return.

**Entries.** One entry per surface inside an existing menu, present only when the service advertises the flag. The proposed places are the rail's More menu and the board's Plans menu. On the rail the stage board is a temporary panel with Back, like Sessions; on the board it takes the plan list's place. The design mock fixes these places. If the approved mock needs an existing requirement that lists a menu's contents to change, this change is amended before interface work starts.

**Stage board.** Plain rows grouped by stage with spacing only. Empty stages take at most their heading. Archived is a closed group that reads on opening. Explore and Propose sit with the board's heading. The route line is one quiet line with the reading's time and Refresh.

**Change header.** The existing header pattern: a chooser showing the change's name (options grouped by stage), one stage chip, the two counts as text, the route line, and Apply and Archive. No combined bar.

**Map.** The existing dependency map draws the artifacts as its cards and the schema's prerequisites as its arrows, plus one apply card. A skipped artifact is drawn as skipped and its outgoing arrows do not make dependents wait. Plan-only parts of the map (attribution, session activity, history jumps, the completion preview) are absent for a change, and the map's wording says artifacts where it says tasks for a plan. One line says what can be written now and what that unlocks, computed from the prerequisites. Cards keep their metrics; names wrap or shorten inside the card and are proven to fit by measurement.

**List.** Groups are task files (when more than one) and their headings; rows are tasks with a read-only checkbox mark, the upstream number and the text; a matched task has one quiet evidence line. The unfinished-only toggle is the existing one.

**Document.** The existing reader and Find, with a chooser of the change's documents: proposal, design, one entry per capability's spec delta, each task file, and with a custom schema each artifact's files. Text is paged from the service and rendered as inert Markdown.

**History.** The evidence lists described above and one sentence that the files' own history is not shown.

**Wording.** The existing plain-language rule applies to every new string and accessible name: the product's internal terms for source, store, coverage and reported, and the phrase "at least", do not appear in default visible text. This document and the requirements use those words for the concepts; the interface does not. A registered store is named as a registered OpenSpec repository with its id as literal text, a lower bound uses the existing plus mark, limited reading is said as reading only the standard OpenSpec layout, and evidence is said as what agents told Agent Progress. The exact strings in the three languages are fixed with the mock and pass the existing wording check.

**Drafts.** Each action calls the host's compose call in append mode, as the session actions do, and nothing else. A draft is a plain sentence that names the upstream workflow skill (`openspec-explore`, `openspec-propose`, `openspec-apply-change`, `openspec-archive-change`) and the change. It is a sentence, not a slash command, because the host appends it to whatever the composer already holds, where a slash command would not be recognised, and because command spellings differ between tools. Templates exist in the three interface languages and are fixed with the mock.

**Refresh.** A reading is made when the stage board or a change is opened and when the reader asks. Ordinary refresh cycles do not touch OpenSpec, so the idle-traffic gate of the plan views is unchanged.

## Compatibility and rollback

- **Older service, newer interface.** No flag, no entry, no request.
- **Newer service, older interface.** The routes are unused.
- **Update.** The host asks for one permission review because the declared executable changed the service scope. Deferring leaves the new files installed and the service refused until approval; nothing is lost.
- **Unsupported or missing command.** The file route, with the reason.
- **Rollback.** Revert the change. Nothing was stored, migrated or written outside existing data, and a later release without the declaration asks the host for one more review, because the scope comparison is an equality.

## Verification approach

- A fixture corpus of synthetic OpenSpec roots: two active changes, a proposal-only change, a custom schema, globbed task files, skipped specs, no task tracking, an unreadable file, an archived change with unchecked tasks, a task list before and after an insertion, the same name in two worktrees, and a store.
- Upstream `status` and apply replies for those fixtures, captured once from a real supported command into sanitized files with a synthetic root, and compared with both routes' output. Portable checks use a recording stand-in for the command, because the command is not installed in continuous integration; a comparison against a real installed command is opt-in and reports a skip honestly.
- Service checks over authenticated HTTP for identity, validation, confinement, read-only behaviour (bytes and times before and after), bounds, and the evidence cases including archive, reopening and a reused name.
- Rendered checks of the stage board and the views at rail and phone widths in three languages, and a rehearsal that reads this repository's own changes on the rail and the board.

## Open points and limits

- The design mock precedes all interface work and may move an entry or change wording; requirement text is written at the level of behaviour so that such a change is an amendment, not a rewrite.
- No store is registered in the development environment. Store replies are pinned from a disposable data home; a real multi-store setup is not rehearsed.
- The permission review on update is verified against the extracted host's scope comparison, not in a native desktop session.
- Text matching will leave evidence unattached when an agent paraphrased a task. That is the intended failure direction.
- A page of the stage board costs about ten command runs. A command installed as a script on a slower runtime starts more slowly than the measured standalone build; the page size and the request budget are tuned by measurement, and a page that runs out of time says so. Trusting upstream's list counts alone was rejected because they hide an unread task file.
