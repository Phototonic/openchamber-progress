## ADDED Requirements

### Requirement: The command is requested in the manifest and approved in the host

The package SHALL declare `openspec` as the only executable its service runs to read anything. The host's approval of that declaration SHALL be the grant: the extension MUST NOT add an approval, a bypass or a stored consent of its own, and SHALL declare no other new host capability. The setup guide SHALL say that an update from a release without the declaration needs the host's permission review once.

#### Scenario: Fresh install
- **WHEN** the package is installed on a supported host
- **THEN** the host's approval dialog names `openspec` as the command the local service runs, and nothing is run before the reader approves

#### Scenario: Update from a release without the declaration
- **WHEN** an installation approved for an earlier release updates to this one
- **THEN** the host treats the earlier service approval as no longer matching and asks for a permission review
- **AND** until it is approved the host refuses the service, and the interface shows its existing service-unavailable state, not an empty library

#### Scenario: Declared scope
- **WHEN** the manifest is checked
- **THEN** the executable list is exactly `openspec`, and the declared capabilities are the same as in the previous release

#### Scenario: Declared and visible together
- **WHEN** a build is packaged
- **THEN** packaging fails if the manifest declares the executable while the rail or board bundle lacks the OpenSpec entry, and fails if a bundle offers the entry while the manifest declares nothing

### Requirement: The service confines the command itself

Because the host does not confine a service to its declared executables, the service SHALL enforce the boundary. It SHALL resolve the command itself, from absolute local search-path entries outside the root being read, and start only the first match, only in a supported form, by its full path, with fixed arguments, without a shell or launcher, with closed input and an explicit minimal environment.

#### Scenario: A look-alike inside the worktree
- **WHEN** the worktree contains its own `openspec` file at its top, in a dependency folder or in a folder that the search path names relatively
- **THEN** that file is never started, and the reading uses the installed command or the file route

#### Scenario: Hostile change name
- **WHEN** a change folder's name begins with a hyphen, contains a path separator or does not match the shared name pattern
- **THEN** it never becomes a command argument, and the change is read through files only

#### Scenario: The first match decides
- **WHEN** the first `openspec` on the search path is in an unsupported form and a supported one follows in a later entry
- **THEN** nothing is started, and the file route states that this form of the command is not supported

### Requirement: Only a native program or OpenSpec's own Node script is started

The service SHALL start the command only when it is a native program still named `openspec` once links are resolved, or the entry script that the OpenSpec package's own manifest names, started through a native `node` found on the same filtered search path. A wrapper script, a script for another interpreter, a file in a version manager's shim folder and any other form SHALL be refused with a fixed reason, and the file route SHALL be used.

#### Scenario: Script for another interpreter
- **WHEN** the first match is a script whose first line names an interpreter other than `node`
- **THEN** neither the script nor that interpreter is started, and the file route states the reason

#### Scenario: Wrapper or shim
- **WHEN** the first match is a shell wrapper, or resolves into a version manager's shim folder or to a launcher with another name
- **THEN** nothing is started and the file route states the reason

#### Scenario: Node entry script
- **WHEN** the first match resolves to the entry that the manifest of the `@fission-ai/openspec` package names for `openspec`
- **THEN** it is started as an argument of the `node` program found on the filtered search path, which must itself be a native program outside the root

### Requirement: The command never runs inside a worktree or a store

A command SHALL be started only in a private folder inside the service's own data folder: for a worktree read, one holding nothing but a link to that root's validated `openspec` folder; otherwise an empty one. The service SHALL remove the link itself, never by a recursive delete, when the read ends and when it finds one left over. When that folder would lie inside the root, the command route MUST NOT be used for that root.

#### Scenario: Start-up configuration in the worktree
- **WHEN** the worktree's top folder holds configuration that a runtime or a version manager loads from the working directory, including one that names code to run at start-up
- **THEN** none of it is loaded and none of that code runs
- **AND** the reading equals the reading of the same root without those files

#### Scenario: The link is removed and the root is untouched
- **WHEN** a read ends, fails, is stopped at its deadline, or a link is found left over when the service starts
- **THEN** the link is removed as a link, and every file under the root keeps its bytes, name and modification time

#### Scenario: Reads that need no root
- **WHEN** the version report, the store list or a read with the store selector runs
- **THEN** its working directory is an empty private folder, not a worktree and not the store

#### Scenario: The root contains the service's folder
- **WHEN** the named root is an ancestor of the service's own data folder
- **THEN** the command route is not used for that root, and the file route states the reason

### Requirement: Only read-only commands with fixed arguments

The service SHALL run only these commands, each with JSON output: the version report, the list of registered stores, the list of active or archived changes, the status of one change or of all active changes, and the apply instructions of one change, with the store selector for a chosen store. It MUST NOT run a command that writes, installs, updates, checks for a newer version, sends feedback or opens an editor.

#### Scenario: Opening a list and a change
- **WHEN** the reader opens a worktree's list of changes and then one active change
- **THEN** the list starts the version report at most once for an unchanged executable, the store list, the change list, the status of all active changes and the apply instructions of each change on the page
- **AND** opening the change starts only that change's status and apply instructions

#### Scenario: No other command across the fixtures
- **WHEN** every fixture is read through a recording stand-in for the command
- **THEN** every recorded invocation matches the fixed list exactly, in arguments and order of options
- **AND** none contains an argument taken from file content

### Requirement: No telemetry, update check or host secret

Every command process SHALL be started with telemetry and update checks turned off through the command's documented environment variables, and SHALL receive only the filtered search path, the home, profile and temporary folders, the locale, the system folder variables Windows needs, the configuration and data home overrides when set, and those switches. The version report MUST NOT ask for a registry check.

#### Scenario: Environment of a started command
- **WHEN** a command is started while the service's own environment holds other variables
- **THEN** the process receives only the listed variables and the switches that turn telemetry and update checks off

#### Scenario: Version report
- **WHEN** the service asks the command for its version
- **THEN** the request carries no option that contacts a registry

### Requirement: Supported versions and tolerant parsing

The command route SHALL be used only when the version report names a 2.x release at or above 2.2.0, the tested baseline. The service SHALL read only the documented fields it needs, ignore unknown fields, and treat a missing or mistyped needed field as an unusable reply. Any other version SHALL use the file route with the reason stated.

#### Scenario: Unsupported version
- **WHEN** the installed command reports a 1.x or 3.x version, or a 2.x version below the baseline
- **THEN** the reading uses the file route and says that this `openspec` version is not supported, naming the version found

#### Scenario: Version text that is not a version
- **WHEN** the version report's text is not a plain version number
- **THEN** the command is treated as unsupported and that text is not passed to the interface

#### Scenario: Later 2.x with extra fields
- **WHEN** a supported command's reply carries fields the service does not know
- **THEN** the reply is accepted and the unknown fields are ignored

#### Scenario: A needed field is missing
- **WHEN** a status reply has no artifact list
- **THEN** the reply is unusable, and the reading is marked incomplete instead of showing a change without artifacts

### Requirement: A command is stopped completely and commands never pile up

A command that exceeds its deadline or its output limit SHALL be stopped together with every process it started: its process group on Linux and macOS, its process tree on Windows. The request SHALL end on its own timer, not on the command's exit. Error output SHALL be discarded, and at most two commands SHALL run at once across all roots. A stopped command SHALL yield an incomplete reading, never a partial parse.

#### Scenario: The command hangs
- **WHEN** a command produces no reply before its deadline
- **THEN** it is stopped, the request ends within its bound and the reading is marked incomplete with that reason

#### Scenario: The command started a child
- **WHEN** a command that started a process of its own exceeds its deadline
- **THEN** both processes are stopped, and the request ended on its timer without waiting for them

#### Scenario: Oversized output
- **WHEN** a command writes more than the output limit
- **THEN** it is stopped, nothing of the partial output is used and the reading is marked incomplete

#### Scenario: Many roots at once
- **WHEN** reads of five roots arrive together
- **THEN** no more than two commands run at any moment, and the others wait within their request budget or are refused as busy

### Requirement: Processes belong to OpenSpec reads only, on every system

A process SHALL be started only while the service answers an OpenSpec read, and SHALL be the declared command or, on Windows, the system's own tool for ending a process tree, used only to stop that command. Health, Setup, permission checks, capture control, reporting, the companion and every other route MUST NOT start a process on any system. This SHALL be the one stated exception to the documented rule that the runtime starts no process.

#### Scenario: Other routes on the real service
- **WHEN** health, Setup status, a plan list and a plan detail are requested from the service as it is really wired, with every process entry point observed, on the Linux and the Windows code paths
- **THEN** none is called

#### Scenario: OpenSpec read on the real service
- **WHEN** a list of changes and one change are read with every process entry point observed
- **THEN** every process started is an allowlisted invocation of the declared command
- **AND** on Windows the tree-ending tool appears only after a deadline or output limit, with fixed arguments

#### Scenario: Product source
- **WHEN** the product source is scanned
- **THEN** exactly one service module refers to a process-starting interface, and the companion, Setup and shared code refer to none

#### Scenario: The exception is written down
- **WHEN** the contributing, backend, setup, compatibility and contract guides are read after this change
- **THEN** each statement that the runtime, or Windows, starts no process names this exception and its limits

### Requirement: The Windows command route starts no launcher

On Windows the service SHALL look the command up through the search path and its extension list and SHALL start only a native `openspec.exe`, or OpenSpec's Node entry script through a native `node.exe`. It MUST NOT run a `.cmd` or `.bat` file or the command interpreter. Network and device paths SHALL be refused for roots, search-path entries and executables. The tree-ending tool SHALL be started only by its full path under the validated system folder.

#### Scenario: npm launcher
- **WHEN** the first match is the `openspec.cmd` launcher of an npm installation
- **THEN** the launcher is not run; the entry script named by the package's manifest beside it is started through `node.exe`, with an argument list and no shell

#### Scenario: Other launchers
- **WHEN** the first match is a `.bat` file, or a `.cmd` file with no OpenSpec package beside it
- **THEN** nothing is started and the file route states that this form of the command is not supported

#### Scenario: Network or device path
- **WHEN** the named directory, a search-path entry or the resolved executable is a network share or a device path
- **THEN** it is refused or skipped, and is never opened or started

#### Scenario: Stopping a tree
- **WHEN** a command on Windows must be stopped
- **THEN** the tool that ends its tree is the system's own, started by full path with fixed arguments and never found through the search path, and the command process is ended directly if that tool is unavailable

### Requirement: Command output is untrusted

Paths, names and text returned by the command SHALL be validated before use. A path SHALL be used only when it lies inside the confinement base of the reading's root, a change name only when the service's own listing holds it, and no absolute path SHALL be sent to the interface. Text SHALL be passed on as literal data within fixed caps, with shortened text marked.

#### Scenario: A path outside the root
- **WHEN** a reply names a file outside the reading's root
- **THEN** the file is not opened, and the part that depended on it is marked as not read

#### Scenario: A task names a file outside its change
- **WHEN** an apply reply lists a task whose file lies outside that change's folder
- **THEN** the task is dropped before any of its fields is used, and the reading is marked incomplete

#### Scenario: Paths in a reply to the interface
- **WHEN** a reading is returned to the interface
- **THEN** every file is named by its path inside the change or the OpenSpec folder, and no absolute path appears
