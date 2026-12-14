## MODIFIED Requirements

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

## ADDED Requirements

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
