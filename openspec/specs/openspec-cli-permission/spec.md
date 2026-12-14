# openspec-cli-permission Specification

## Purpose

Bound what the service may start: the declared executables, run only while answering an OpenSpec read, in supported forms and tested releases, from private run folders.

## Requirements

### Requirement: The executables are requested in the manifest and approved in the host

The package SHALL declare exactly the executables `openspec`, `node` and `taskkill` for its service. `node` SHALL be started only to run OpenSpec's own Node script for `openspec`, never for anything else; `taskkill` SHALL be used only on Windows and only to stop that command. The host's approval of the declaration SHALL be the grant: the extension MUST NOT add an approval, a bypass or a stored consent of its own, and SHALL declare no other new host capability.

#### Scenario: Fresh install
- **WHEN** the package is installed on a supported host
- **THEN** the host's approval dialog names `openspec`, `node` and `taskkill` as the commands the local service runs, and nothing is run before the reader approves

#### Scenario: Update from a release without the declaration
- **WHEN** an installation approved for an earlier release updates to this one
- **THEN** the host treats the earlier service approval as no longer matching and asks for a permission review
- **AND** until it is approved the host refuses the service, and the interface shows its existing service-unavailable state, not an empty library

#### Scenario: Declared scope
- **WHEN** the manifest is checked
- **THEN** the executable list is exactly `openspec`, `node` and `taskkill`, and the declared capabilities are the same as in the previous release

#### Scenario: The guides say what runs
- **WHEN** the setup guide is read after this change
- **THEN** it says that an update needs the host's permission review once
- **AND** it says what is actually started: the `openspec` command, through `node` when the installation is a Node script, and `taskkill` on Windows when that command must be stopped

#### Scenario: Declared and visible together
- **WHEN** a build is packaged
- **THEN** packaging fails if the manifest declares the executables while the rail or board bundle lacks the OpenSpec entry, and fails if a bundle offers the entry while the manifest declares none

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

The service SHALL start only a supported native program still named `openspec` after resolution, or the entry script named by the installed `@fission-ai/openspec` manifest through native `node` on the same filtered search path. On POSIX the `node` match may resolve to native `nodejs`. Native format SHALL be recognised by content, not name. Other forms SHALL be refused with a fixed reason and the file route used.

#### Scenario: Script for another interpreter
- **WHEN** the first match is a script whose first line names an interpreter other than `node`
- **THEN** neither the script nor that interpreter is started, and the file route states the reason

#### Scenario: Wrapper or shim
- **WHEN** the first match is a shell wrapper, or resolves into a version manager's shim folder or to a launcher with another name
- **THEN** nothing is started and the file route states the reason

#### Scenario: Node entry script
- **WHEN** the first match resolves to the entry that the manifest of an installed `@fission-ai/openspec` package names for `openspec`
- **THEN** it is started as an argument of the `node` program found on the filtered search path, which must itself be a native program outside the root

#### Scenario: Debian Node link
- **WHEN** the first eligible POSIX `node` resolves to a native executable named `nodejs` outside the excluded roots and shim folders and the installation passes the other checks
- **THEN** the service runs the verified OpenSpec entry through that Node installation without a new executable declaration or shell
- **AND** a file found only by searching for `nodejs` is not an alternative to the declared `node` lookup

#### Scenario: A file that only has a program's name
- **WHEN** a file named `openspec` or `node`, with or without the system's program extension, or the resolved `nodejs` target does not hold a native executable
- **THEN** it is not started as a native program

#### Scenario: A package with another name
- **WHEN** the manifest found for the script names any package other than `@fission-ai/openspec`, or no manifest lies within the fixed number of folders above the script
- **THEN** nothing is started and the file route states the reason

#### Scenario: An entry that leaves its package
- **WHEN** the manifest's entry for `openspec` is absolute, contains `..`, is not a JavaScript file, reaches its file through a link, or lies inside the root being read
- **THEN** nothing is started and the file route states the reason

#### Scenario: The manifest is read safely
- **WHEN** the package manifest is a link, is not a regular file or exceeds its size limit
- **THEN** it is not read, nothing is started and the file route states the reason

#### Scenario: `node` is a launcher
- **WHEN** the first `node` on the filtered search path is a script, a `.cmd` or `.bat` file or a version manager's shim
- **THEN** neither it nor the entry script is started, and no later `node` is tried

#### Scenario: Manifest and command disagree
- **WHEN** the version the command reports differs from the version in its package manifest
- **THEN** the command is treated as unsupported and the file route is used

### Requirement: The command never runs inside a worktree or a store

A command SHALL be started only in a run folder of its own inside the service runtime folder, accessible to the service's user only, validated as the design states, and never shared or reused. For a worktree read it SHALL hold nothing but a link to that root's validated `openspec` folder; otherwise it SHALL be empty. The runtime folder MUST lie outside the managed binding folder, the progress store and, once resolved, the root being read; otherwise the command route MUST NOT be used.

#### Scenario: Start-up configuration in the worktree
- **WHEN** the worktree's top folder holds configuration that a runtime or a version manager loads from the working directory, including one that names code to run at start-up
- **THEN** none of it is loaded and none of that code runs
- **AND** the reading equals the reading of the same root without those files

#### Scenario: Recorded working directory
- **WHEN** every fixture is read through a recording stand-in for the command
- **THEN** every recorded working directory is a run folder that held only the link or nothing, and none is a worktree, a store or a folder inside one

#### Scenario: Reads that need no root
- **WHEN** the version report, the store list or a read with the store selector runs
- **THEN** its working directory is an empty run folder of its own, not a worktree and not the store

#### Scenario: Runtime folder ownership on Linux and macOS
- **WHEN** the dedicated parent or the runtime folder is a link, is owned by another user, or has a group or other write bit
- **THEN** the command route is not used and the file route states the reason
- **AND** the guides distinguish the requested creation mode from the checks on existing folders

#### Scenario: Runtime folder check on Windows
- **WHEN** the dedicated parent or the runtime folder is a link or reparse point, or is not on a drive-qualified local path (a UNC path is refused)
- **THEN** the command route is not used; no ownership or ACL query is made on Windows, and the limits of ownership and reparse detection are stated

#### Scenario: The root contains the runtime folder
- **WHEN** the named root, once resolved, is an ancestor of the service runtime folder
- **THEN** the command route is not used for that root, and the file route states the reason

#### Scenario: The link cannot be created
- **WHEN** the link to the root's `openspec` folder cannot be created
- **THEN** the reading uses the file route with a fixed reason, and no directory or copy named `openspec` is created in its place

#### Scenario: Nothing is created without a command
- **WHEN** health, Setup, status or inspection is answered, or a change is read through files without attempting a command
- **THEN** the service runtime folder is neither created nor touched

#### Scenario: The root changes while the command runs
- **WHEN** the root's `openspec` folder is replaced between the start of a command and its reply
- **THEN** the reply is discarded and the request is refused as a conflict

### Requirement: A run folder is removed without touching what it links to

The service SHALL remove a run folder only after its command has exited. It SHALL remove the entry only when it is the link that run created, as a link, and then the empty folder. It MUST NOT use a recursive delete. Anything else SHALL be left as found. Leftovers of an earlier run SHALL be cleared only under the criterion in the scenarios, in the dedicated parent, once older than the longest request plus a margin.

#### Scenario: The link is removed and the root is untouched
- **WHEN** a read ends, fails or is stopped at its deadline, and its command has exited
- **THEN** the link is removed as a link and the run folder after it, and every file under the root keeps its bytes, name and modification time

#### Scenario: The entry is not the run's link
- **WHEN** a run folder holds a real directory named `openspec`, another link or any other file
- **THEN** nothing in it is deleted and the folder is left as found

#### Scenario: The command has not exited
- **WHEN** a stopped command is not yet known to have exited
- **THEN** its run folder is not removed and is left for the later clearing

#### Scenario: The entry is busy
- **WHEN** the system refuses a removal because the entry is in use
- **THEN** the removal is retried a bounded number of times and then left for the later clearing

#### Scenario: Leftovers of an earlier run
- **WHEN** the first command of a service run finds run folders in the dedicated parent
- **THEN** only those older than the longest request budget plus a margin are cleared, by the same rule
- **AND** a newer one, which another running service may be using, and anything outside the dedicated parent are left alone

#### Scenario: A leftover that meets the criterion
- **WHEN** an old leftover folder's name matches the service's random-name pattern, its only entry is `openspec`, and `lstat` says that entry is a link or junction
- **THEN** the link is removed as a link and then the empty folder

#### Scenario: A leftover that does not meet the criterion
- **WHEN** an old folder's name does not match the pattern, or it holds any other entry, or its `openspec` entry is a real directory or a file
- **THEN** nothing in it is deleted, the folder is left as found, and a fixed diagnostic is recorded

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

### Requirement: Only tested releases use the command route

The command route SHALL be used only for a release in the exact tested list that the contract records (initially 2.2.0 and 2.3.0). A release SHALL enter the list only after the reply comparison and the canary have passed against it on Linux and on native Windows. The service SHALL read only documented fields, ignore unknown ones, and treat a missing or mistyped needed field as unusable. Any other version SHALL use the file route with the "version not tested yet" reason.

#### Scenario: Version not in the tested list
- **WHEN** the installed command reports a version that the list does not name, such as an older release, 2.4.0 or another major version
- **THEN** the reading uses the file route and says that this `openspec` version is not tested yet, naming the version found

#### Scenario: Untested patch release of a listed minor
- **WHEN** the installed command reports 2.3.1 while the list names 2.2.0 and 2.3.0
- **THEN** the reading uses the file route with the "version not tested yet" reason, and the command route is not used until 2.3.1 has passed the comparison and the canary and is added to the list

#### Scenario: Version text that is not a version
- **WHEN** the version report's text, or the manifest's version, does not match exactly `^\d+\.\d+\.\d+$`
- **THEN** the command is treated as unsupported and that text is not passed to the interface

#### Scenario: Prerelease or build suffix
- **WHEN** the version text carries a prerelease or build suffix, such as a hyphen or plus sign part
- **THEN** it is not a plain version number and the file route is used with the reason stated

#### Scenario: Extra fields from a tested release
- **WHEN** a reply of a listed release carries fields the service does not know
- **THEN** the reply is accepted and the unknown fields are ignored

#### Scenario: A needed field is missing
- **WHEN** a status reply has no artifact list
- **THEN** the reply is unusable, and the reading is marked incomplete instead of showing a change without artifacts

#### Scenario: Canary
- **WHEN** a real command of each release in the list reads a root whose OpenSpec configuration and project schema carry hook-like keys and templates that would write a marker file if anything ran them
- **THEN** no marker appears, and every file under the root keeps its bytes and times

#### Scenario: The list equals what was tested
- **WHEN** the contract's list is compared with the releases whose lock folders the native Windows job installs and tests
- **THEN** both name exactly the same releases, and that job may not skip the comparison or the canary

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

A process SHALL be started only while the service answers an OpenSpec read, and SHALL be the declared `openspec` command, the `node` program that runs its entry script, or on Windows `taskkill`, used only to stop that command. Health, Setup, permission checks, capture control, reporting, the companion and every other route MUST NOT start a process on any system. This SHALL be the one stated exception to the documented rule that the runtime starts no process.

#### Scenario: Other routes on the real service
- **WHEN** health, Setup status, a plan list and a plan detail are requested from the service as it is really wired, with every process entry point observed, on the Linux and the Windows code paths
- **THEN** none is called

#### Scenario: OpenSpec read on the real service
- **WHEN** a list of changes and one change are read with every process entry point observed
- **THEN** every process started is an allowlisted invocation of the declared command, directly or through `node`
- **AND** on Windows `taskkill` appears only after a deadline or output limit, with its fixed arguments

#### Scenario: Product source
- **WHEN** the product source is scanned
- **THEN** exactly one service module refers to a process-starting interface, and the companion, Setup and shared code refer to none

#### Scenario: The exception is written down
- **WHEN** the contributing, backend, setup, compatibility and contract guides are read after this change
- **THEN** each statement that the runtime, or Windows, starts no process names this exception and its limits

### Requirement: The Windows command route starts no launcher

On Windows the service SHALL look the command up through the search path and its extension list and SHALL start only a native `openspec.exe`, or OpenSpec's Node entry script through a native `node.exe`. It MUST NOT read or run a `.cmd` or `.bat` file, or start the command interpreter. Network and device paths SHALL be refused for roots, search-path entries and executables.

#### Scenario: npm launcher
- **WHEN** the first match is the `openspec.cmd` launcher of a global npm installation
- **THEN** the launcher is neither read nor run; the package manifest is taken from the one fixed place beside it, and the entry script it names is started through `node.exe`, with an argument list and no shell

#### Scenario: Other launchers
- **WHEN** the first match is a `.bat` file, or a `.cmd` file with no OpenSpec package at the fixed place beside it
- **THEN** nothing is started and the file route states that this form of the command is not supported

#### Scenario: Network or device path
- **WHEN** the named directory, a search-path entry or the resolved executable is a network share or a device path
- **THEN** it is refused or skipped, and is never opened or started

#### Scenario: Names differing only in case
- **WHEN** the package folder, the script or the root is spelled with other letter case or in a short form of its name
- **THEN** paths are compared in their resolved form without regard to case, and a script inside the root is still refused

### Requirement: On Windows only the system's own `taskkill` stops a command

To stop a command on Windows the service SHALL start only `System32\taskkill.exe` under the folder that the system-root variable names, after checking that the variable is a drive-qualified local path and that the file is a regular file. Its arguments SHALL be fixed apart from the process id of a command the service started that has not yet exited. It MUST NOT be found through the search path or started once that command has exited.

#### Scenario: Stopping a tree
- **WHEN** a command on Windows that started a child must be stopped
- **THEN** `taskkill` is started by its full path with the tree and force options and that command's process id, and both processes end

#### Scenario: The command already exited
- **WHEN** the command exits before the stop is carried out
- **THEN** `taskkill` is not started, because the process id may by then belong to another program

#### Scenario: The system folder cannot be trusted
- **WHEN** the system-root variable is missing, relative, a network or device path, or no regular `taskkill.exe` lies under it
- **THEN** `taskkill` is not started and the service ends the command process itself
- **AND** nothing claims that processes started by that command have ended

#### Scenario: Another `taskkill` on the search path
- **WHEN** a file named `taskkill` lies in a search-path entry or in the working directory
- **THEN** it is never started

### Requirement: A reported path is never opened as reported

A file path returned by the command MUST NOT be opened, resolved or inspected as reported. It SHALL be accepted only under the run folder's link or the root's own `openspec` folder, in a spelling the service itself knows, and only its relative part below `openspec` SHALL be opened, through the confined reader. The reported root SHALL be checked for shape, resolved and equal to the run folder, or for a store read to that store's validated root; otherwise the reply SHALL be unusable.

#### Scenario: A file reported under the link
- **WHEN** a reply names a file under the run folder's `openspec` link
- **THEN** that file is read under the root's own folder through the confined reader, and the reading equals the one from a reply that names it under the real folder

#### Scenario: A folder spelled two ways
- **WHEN** the system spells the run folder or the root in more than one way, such as an alias of a system folder or a short and a long name, and a reply uses the other spelling
- **THEN** the reply is accepted, and each file is still opened only by its relative part

#### Scenario: The reported root is another folder
- **WHEN** the root that the command reports for a worktree read, once checked for shape and resolved, is not the run folder
- **THEN** the reply is unusable and nothing it names is opened

#### Scenario: The root reported for a store
- **WHEN** a read with the store selector reports its root
- **THEN** that root, once checked for shape and resolved, must be the root the service validated for that store, and its files are accepted only under that root's own `openspec` folder

#### Scenario: A path that climbs out
- **WHEN** the part of a reported path below `openspec` contains `..` or is itself absolute
- **THEN** the file is not opened, and the part that depended on it is marked as not read

#### Scenario: A path outside the root
- **WHEN** a reply names a file that lies neither under the link nor under the root's `openspec` folder
- **THEN** the file is not opened, and the part that depended on it is marked as not read

### Requirement: Command output is untrusted

Names and text returned by the command SHALL be validated before use. A change name SHALL be used only when the service's own listing holds it, and an apply reply only when every task's file lies inside its change's folder. No absolute path SHALL reach the interface, and text SHALL be passed on as literal data within fixed caps, with shortened text marked.

#### Scenario: A name the listing does not hold
- **WHEN** a reply names a change that the service's own listing of the root does not hold
- **THEN** that entry is dropped and the reading is marked incomplete

#### Scenario: A task names a file outside its change
- **WHEN** an apply reply lists a task whose file lies outside that change's folder
- **THEN** none of that reply's tasks or fields is used, and the reading is marked incomplete

#### Scenario: Paths in a reply to the interface
- **WHEN** a reading is returned to the interface
- **THEN** every file is named by its path inside the change or the OpenSpec folder, and no absolute path appears

### Requirement: Failed version reports have a bounded lifetime

The service SHALL share a version check for an unchanged installation, briefly remember a final probe failure and record the fixed cause once per remembered installation in the service. It MUST NOT log private paths, fingerprints or command text, schedule a background recheck, or turn a caller's cancellation into a cached failure.

#### Scenario: A failed check is repeated
- **WHEN** a nonzero exit persists after any eligible retry, the version command times out, exceeds its output budget or gives an unusable reply
- **THEN** the service records the corresponding failure category and further reads within the short failure interval obtain it without another start or duplicate diagnostic

#### Scenario: Recovery
- **WHEN** the interval expires or the installation fingerprint changes
- **THEN** the next eligible read can check again and a successful result restores the command route

#### Scenario: One caller leaves
- **WHEN** a caller stops waiting for a shared check
- **THEN** its cancellation alone neither invalidates a successful result nor suppresses other callers' checks

### Requirement: Run-folder diagnostics describe the work actually done

The first-command cleanup and unsuccessful acquisition SHALL produce bounded service diagnostics, not new guest content. Diagnostics MUST NOT contain paths, entry names, arbitrary messages or command output.

#### Scenario: First read with leftovers
- **WHEN** concurrent first reads encounter removable and retained folders
- **THEN** one shared pass reports the removal count and fixed reasons for retained entries, even if the pass completes after the wait limit
- **AND** no extra pass runs just to produce the diagnostic

#### Scenario: Cannot examine
- **WHEN** the runs folder cannot be examined because validation or listing failed
- **THEN** diagnostics distinguish this from a missing folder or a successful empty scan

#### Scenario: Scan and acquisition bounds
- **WHEN** more than 1000 entries are present
- **THEN** the bounded pass says it did not examine everything
- **AND** an acquisition refusal caused by denied access or a link loop retains that safe cause category without changing the public refusal

### Requirement: Standalone Windows support is verified separately

The service SHALL support the standalone Windows form only with native verification of the real program for the tested releases, separately from npm verification. The compatibility guide SHALL state the outcome and the scope tested.

#### Scenario: Native distribution accepted
- **WHEN** standalone support is claimed
- **THEN** the Windows job starts the verified standalone executable directly through the runner and passes the reply comparison and no-write canary for the tested releases

#### Scenario: Standalone form cannot be verified
- **WHEN** the standalone form lacks the required native verification at delivery
- **THEN** the resolver refuses it without starting it or searching past it, the file route gives the unsupported-form reason and the guide explains the limitation
- **AND** the supported npm path remains independently tested
