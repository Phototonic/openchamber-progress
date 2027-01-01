<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/agent-progress-header-dark.svg">
    <img src="docs/images/brand/agent-progress-header-light.svg" alt="Agent Progress — an OpenChamber extension" width="1600">
  </picture>
</h1>

**See the plan. Follow the work. Know what was actually reported.**

Agent Progress is an [OpenChamber](https://github.com/openchamber/openchamber) extension that turns your agents' plans into a calm, live progress view. One glance tells you what's done, what's running, what's blocked and what needs you. When you want more, the detail is one click away.

<p align="center">
  <img src="docs/images/readme/replay-map.gif" alt="A plan playing back on its map: cards turn from waiting to in progress to done, light runs along the arrows to the tasks that open up, and the bars below fill in as time passes" width="860">
</p>

## Why you'll like it

- **At a glance, then in depth.** A map or task list sits below the plan's progress bar, followed by *Needs you* and *Sub-agents*. Expand a task for its reason, next step, prerequisites and who's on it.
- **See who reported an update.** In a plan's **History**, open **Activity** below the revisions. Page back to earlier updates to see who reported them and which task IDs they named.
- **See how the work connects.** Plans with recorded prerequisites open on an interactive dependency map, with pan, zoom, keyboard navigation and a clear *Ready* / *Unlocks next* view. Blue dashes run along the arrows into a task reported working, and an arrow from a blocked task ends in a stop bar.
- **Play it back.** Press play under the map to watch the plan unfold from its first report, or drag the strip to any earlier moment. **History** opens with a timeline of when each task was worked on or blocked.
- **Know when it's your turn.** *Needs you* is one list of everything that waits for you: decisions and reviews the main session asks you to handle, and the sub-agents and workflow runs that wait for a permission, an approval or an answer. Type your answer to a request right there: it goes into the message box of the chat that asked, and you press Send.
- **See your whole day.** On the board, **Plans → Today** shows what finished today or yesterday, what is moving and what is stuck, across all projects.
- **Bring your planning tools.** *Project plans* shows the plans your project keeps in Beads, GSD, Oh My OpenAgent, OmO-Slim, OpenSpec, Spec Kit and Superpowers on one screen.
- **Watch your sub-agents.** Running sub-agents get one line each. When your coordinator prepares several handoffs, each waiting note shows which handoff its tasks belong to.
- **Open the right session's progress.** Choose **Open Agent Progress** in a session's menu, even while another chat is visible. The panel stays on the clicked session. Choose **Show current session** to follow the visible chat again without closing the rail; see [what happens when you reopen it](docs/ui/summaries-sessions.md#native-session-entry-and-optional-host-context).
- **Read the saved plan.** Choose **Document** beside **Map** and **List**.
- **Plan views and actions.** Switch between Map, List, Document and History. In the rail, **More** holds **Copy update**, **Handoff note**, **Preview completions**, **Hide quiet plans** and **Settings** (language, Setup and Troubleshooting); the board has the same plan actions in its plan **More** and keeps a **Settings** gear.
- **Make room for current plans.** The rail and board hide active plans that haven’t reported in seven days by default. Use **Hide quiet plans** in the rail's **More**, or the board's **Filters**, to change that. No reports does not mean the work has stopped or finished.
- **Close a plan you no longer need.** Choose **More → Finish as cancelled** and confirm. History and unfinished tasks stay available; the action does not stop running agents.
- **Honest and private.** Progress comes from what agents deliberately report, never from guesses. Everything stays in a local store on your machine.
- **Built for everyone.** Full keyboard support, tested with the Orca screen reader, and friendly to forced colours and zoom.

## Three places to follow along

<table>
  <tr>
    <th width="50%">Right rail</th>
    <th width="50%">Work Status</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/readme/rail.png" alt="Right rail in dark theme: the plan title with its picker and More, the Waiting for you state word with the 3/13 bar, the Map, List, Document and History switch, the Map with task cards joined by arrows, the How it’s going strip below it, and a footer bar with Nothing running now and Needs you" width="390"></td>
    <td align="center"><img src="docs/images/readme/work-status.png" alt="Work Status: plan title with position picker, the Waiting for you state word with the 3/7 count and bar, the running and Needs you counts and Open progress" width="322"></td>
  </tr>
  <tr>
    <td>The current session's plan, right beside your chat.</td>
    <td>A compact summary of the plan that matters most right now.</td>
  </tr>
  <tr>
    <th colspan="2">Fullscreen board</th>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/images/readme/board-search.png" alt="Fullscreen board: a search for pages in the top bar beside Filters, Needs you and Settings; the matching task is highlighted in the plan's List, under a header with the Waiting for you state word, the 3/13 count and More" width="820"></td>
  </tr>
  <tr>
    <td colspan="2">Every plan across projects, worktrees and sessions, with search, filters, history and the dependency map.</td>
  </tr>
</table>

## Every plan and every day in one place

<p align="center">
  <img src="docs/images/project-plans-board.png" alt="Project plans on the board: a grid of cards from different planning tools, most with a small map and a progress bar, all with the name of their tool" width="820">
</p>

**Project plans** puts the plans of seven planning tools side by side, with a small map and a progress bar wherever the tool keeps track of tasks. Open one as a Map or a List, and read its documents where the tool has them. It is read-only.

<p align="center">
  <img src="docs/images/board-today.png" alt="Today on the board: finished tasks by plan on the left, moving and waiting work on the right" width="820">
</p>

**Today** gathers what finished, what is moving and what is stuck, from every project.

## Get started

1. In **OpenChamber → Settings → Extensions**, install from this Git URL:

   ```text
   https://github.com/Phototonic/openchamber-progress.git
   ```

2. Review the permissions and choose **Allow and enable**. **Add a plugin to OpenCode** runs with your account's full access inside OpenCode. **Read project plans and todos** and **See workflow runs** are read-only: Agent Progress reads them only for the project and session on screen, and your notes and agent memory stay private.
3. In **Agent progress**, open **More → Settings → Setup** (on the board, the **Settings** gear → **Setup**). Review what changes on your computer, then confirm. Setup creates a private progress folder, connects it to OpenCode, turns on recording and checks that it works. No global plugin installation is needed. Agents with `agent_progress_report` receive guidance without special prompts or agent names; reporting still depends on the agent following that guidance.

No build step or dependency install is needed. Prefer a download? Each version is also published as a ZIP on [GitHub Releases](https://github.com/Phototonic/openchamber-progress/releases).

**Verifying a download (Linux):** Download both ZIPs, `entries-<version>.sha256` and `sha256.txt` into an empty folder. In that folder, run `sha256sum -c --ignore-missing sha256.txt`. The inventory also lists files inside the ZIPs; `--ignore-missing` skips those before extraction. To check extracted files, unpack each ZIP into its matching `agent-progress-extension-<version>` or `agent-progress-companion-<version>` folder, then run `sha256sum -c entries-<version>.sha256` from the download folder, replacing `<version>` with the release number.

**Updating:** Git installs use **Settings → Extensions → Check for updates → Update**. The URL above follows the remote default branch (`main` here); append `#main` to select it explicitly, or a published tag such as `#v1.1.1` to stay on that tag. A fixed tag does not follow later releases. `dev` is source only and not installable. Existing `#dev` installations keep their files when an update lacks built entries; replace them with a default-branch or tagged installation. Offers depend on a higher package version, not just a new commit: same-version changes produce no offer. Folder and ZIP installs need manual replacement, not Git update checks. See [update and approval details](docs/setup.md#updates-observations-and-integrity).

**Updating to 1.13.0 or later:** update OpenChamber to 2.10.2 or later first; an older one refuses the update, and 2.8.2 does not say why. An update from 1.14.0 has nothing new to approve. From an earlier version, Agent Progress disappears after the update until you approve its new permissions (1.14.0 added one program, `bd`, for Beads issues): open **Settings → Extensions → Agent progress → Review permissions → Allow and enable**. Your progress history is kept, but agents cannot report until then. See [what to expect](docs/setup.md#approve-new-permissions-after-an-update).

**Requires:** OpenChamber 2.10.2 or later. If you cannot update OpenChamber, use an earlier Agent Progress release supported by your host. The checks on Linux and Windows have different scopes and do not certify every host or platform. See [tested configurations](docs/compatibility.md).

## Good to know

- **Three interface languages.** Use **Settings → Language** to follow OpenChamber or choose English, Russian or Simplified Chinese. Progress summaries follow the choice; plan and task text is never translated.
- **Calm, qualified counts.** A `+` means a number may be low; **Some counts may be incomplete** explains it once, with **Load more** when available. Technical limits stay in **Troubleshooting → Advanced details** and the support summary.
- **Phone views.** Open the rail or fullscreen board on a phone, with larger touch controls and a tap/pan/pinch dependency map. Physical-phone acceptance is deferred to the live release; current checks use browser emulation.
- **Project plans in one place.** The **Plan | Project plans** switch, at the top of the rail and above the board's plan list, lists the plans your project keeps in Beads, GSD, Oh My OpenAgent, OmO-Slim, OpenSpec, Spec Kit and Superpowers, and opens each with a Map (where the plan names prerequisites), a List and its documents. It is read-only, says only what the files and tools say, and is kept apart from the progress your agents report. Choose which tools you see under **Settings → Planning tools**. See [what it shows](docs/ui/project-plans.md).
- **OpenSpec changes.** Project plans shows each change with its stage and its Map, List, Document and History, with the plans your agents reported for it kept apart from the files. **Explore an idea**, **Propose a change**, **Continue in chat** and **Archive** only add a fixed draft to the active chat for you to review and send; nothing is sent, run or changed for you. It runs the `openspec` command when it is installed in a form and at a release the extension has been tested with, and otherwise reads the files directly. The extension declares the programs it may start (`openspec`, `node` to run OpenSpec's own script, and `taskkill` on Windows to stop a command), which OpenChamber lists when it asks for your approval. See [what it does](docs/ui/openspec.md).
- **Beads issues.** For a project that uses [Beads](https://github.com/gastownhall/beads), Project plans shows its epics, and for one epic a Map and a List of what is ready, what waits and what finishing an issue releases. It is read-only and separate from plan progress. It needs `bd` 1.4.0, 1.4.1 or 1.4.2, which only ever runs on a short-lived private copy of the project's Beads data. See [what it does](docs/setup.md#beads-issues-command-and-private-copy).
- **Windows setup and upgrades.** New setup and migration run in short, resumable steps with visible progress rather than one long request. Windows no longer starts PowerShell for permission checks, which had blocked OpenCode while the companion loaded. See [setup and recovery limits](docs/setup.md#install-review-confirm).

- **Child reports are deliberate.** Assigned children with reporting permission receive their task brief only after verified binding, on a naturally occurring context. A first-turn-only child may finish without reporting. A bare final handoff records a claim only; an explicit combined handoff can atomically report assigned task changes too. Neither means the coordinator accepted the work. Optional host agent/resource labels are context, not task authority.
- **Child-plan progress stays separate.** A coordinator can link a separately reported plan to one parent task. Its own progress and attention appear on that row and in compact views without changing the parent's counts or finish. See [Child plans](docs/ui/map.md#child-plans).

- **Capture follows managed delivery.** Watched-file delivery retires capture after extension disable/removal; caller-owned configuration requires an explicit OpenCode restart. Mode may be unknown. Terminal, external/remote, isolated-space and VS Code runtimes are outside this managed path. A legacy plugin or explicit **Add to global config** entry can outlive the extension and needs deliberate separate removal. History is retained; a held-permission session may need interruption.
- **Your data stays local.** Plans live in a private SQLite store on your machine. It can contain plan text and project paths, so treat it, and any screenshots, as private.
- **Updates follow the host.** OpenChamber checks the selected Git source; Agent Progress no longer makes a separate version-metadata request or shows its own update notice. Companion bytes ship with the extension under host approval/update rules. Loaded-byte differences warn, not block reporting: this is explicitly weaker than the old private hash-attested payloads, not publisher authentication. See Setup for approval, load observations, migration and recovery caveats.

The [setup guide](docs/setup.md) covers each of these in full.

## Learn more

- [Setup, updates, diagnostics and removal](docs/setup.md)
- [The progress views in detail](docs/ui.md)
- [Reporting and API contracts](docs/contracts.md)
- [Tested compatibility](docs/compatibility.md)
- [Contributing, development and releases](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [Logo assets and usage](docs/images/brand/README.md)

## License

[MIT](LICENSE). Bundled dependencies keep their own terms; see the [third-party notices](THIRD_PARTY_NOTICES.md).
