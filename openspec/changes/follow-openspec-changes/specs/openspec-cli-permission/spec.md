## ADDED Requirements

### Requirement: The command is requested in the manifest and approved in the host

The package SHALL declare `openspec` as the only executable its service may run. The host's approval of that declaration SHALL be the grant: the extension MUST NOT add an approval, a bypass or a stored consent of its own, and SHALL declare no other new host capability for this feature. The setup guide SHALL say that an update from a release without the declaration needs the host's permission review once.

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

### Requirement: The service confines the command itself

Because the host does not confine a service to its declared executables, the service SHALL enforce the boundary. It SHALL start only a file named `openspec` found on an absolute `PATH` entry outside the root being read, with fixed arguments, without a shell, with closed input, an explicit minimal environment, a deadline after which the process is stopped, and an output limit.

#### Scenario: A look-alike inside the worktree
- **WHEN** the worktree contains its own `openspec` file at its top, in a dependency folder or in a folder that `PATH` names relatively
- **THEN** that file is never started, and the reading uses another installed command or the file route

#### Scenario: Hostile change name
- **WHEN** a change folder's name begins with a hyphen, contains a path separator or does not match the allowed name pattern
- **THEN** it never becomes a command argument, and the change is listed as not readable through the command

#### Scenario: The command hangs
- **WHEN** a command produces no reply before its deadline
- **THEN** the process is stopped, the request ends within its bound and the reading is marked incomplete with that reason

#### Scenario: Oversized output
- **WHEN** a command writes more than the output limit
- **THEN** the process is stopped, nothing of the partial output is used and the reading is marked incomplete

### Requirement: Only read-only commands with fixed arguments

The service SHALL run only these commands, each with JSON output: the version report, the list of active or archived changes, the status of one change or of all active changes, the apply instructions of one change and the list of registered stores, with the store selector for a chosen store. It MUST NOT run a command that writes, installs, updates, checks for a newer version, sends feedback or opens an editor.

#### Scenario: Opening a list and a change
- **WHEN** the reader opens a worktree's list of changes and then one active change
- **THEN** the list starts the version report at most once for an unchanged executable, the change list, the status of all active changes and the apply instructions of each change on the page
- **AND** opening the change starts only that change's status and apply instructions

#### Scenario: No other command across the fixtures
- **WHEN** every fixture is read through a recording stand-in for the command
- **THEN** every recorded invocation matches the fixed list exactly, in arguments and order of options
- **AND** none contains an argument taken from file content

### Requirement: No telemetry, update check or host secret

Every command process SHALL be started with telemetry and update checks turned off through the command's documented environment variables, and SHALL receive only the search path, the home and temporary folders, the locale, the configuration and data home overrides when set, and those switches. The version report MUST NOT ask for a registry check.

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

#### Scenario: Later 2.x with extra fields
- **WHEN** a supported command's reply carries fields the service does not know
- **THEN** the reply is accepted and the unknown fields are ignored

#### Scenario: A needed field is missing
- **WHEN** a status reply has no artifact list
- **THEN** the reply is unusable, and the reading is marked incomplete instead of showing a change without artifacts

### Requirement: Processes belong to OpenSpec reads only, and none on Windows

A command process SHALL be started only while the service answers an OpenSpec read on Linux or macOS. Health, Setup, capture control, reporting and every other route MUST NOT start a process. On Windows the service SHALL start no process and SHALL use the file route, stating the reason.

#### Scenario: Windows
- **WHEN** an OpenSpec read runs on the Windows code path with every process entry point observed
- **THEN** none is called, and the reading comes from the file route and says that the command is not used on Windows in this release

#### Scenario: Other routes
- **WHEN** health, Setup status, a plan list and a plan detail are requested with every process entry point observed
- **THEN** none is called

### Requirement: Command output is untrusted

Paths, names and text returned by the command SHALL be validated before use. A path SHALL be used only when it canonically lies inside the reading's root, a change name only when the service's own listing holds it, and no absolute path SHALL be sent to the interface. Text SHALL be passed on as literal data within the reply bounds.

#### Scenario: A path outside the root
- **WHEN** a reply names a file outside the reading's root
- **THEN** the file is not opened, and the part that depended on it is marked as not read

#### Scenario: Paths in a reply to the interface
- **WHEN** a reading is returned to the interface
- **THEN** every file is named by its path inside the change or the OpenSpec folder, and no absolute path appears
