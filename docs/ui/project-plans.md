# Project plans

The rail and the board show the plans a project keeps in its planning tools: Beads, GSD, Oh My OpenAgent, OmO-Slim, OpenSpec, Spec Kit and Superpowers. Nearly every project uses one of them, so the screens are about plans, not about tools: one entry, one grid of cards, and one way to open a plan, which leads to its map. No tool is the main one: wherever tools are listed, they are in the order of their names.

This page holds what they share and how plans kept in files are shown. What only one tool has is in [OpenSpec changes](openspec.md) and [Beads issues](beads.md). The five other tools are read from their files ([contract](../contracts.md#project-plan-reading-additive-v2-read-revision-1)). OpenChamber's own [Plans & to-dos](board.md#plans--to-dos) are something else.

- **Read-only.** No view writes a file, ticks a task or stores anything on the device. A draft goes to the chat box and is never sent.
- **Seen before read.** A map, bars and ticked boxes come first. How and when something was read, and what was not, is one step away behind an ⓘ. A failure is always said in the open.
- **Not progress.** These plans are what files and tools say. They are never counted as reported work, and Work Status never has the entry.

![The wide board in dark theme with Project plans and nothing open: the switch Plan and Project plans above a grid of cards over the whole width, each with a small map of its plan, the title, done of total and a bar with a block for each task; Offline mode has a Needs you chip, small lines name the tool of each card, and the last card is Start something new with Explore an idea and Propose a change (synthetic example)](../images/project-plans-board.png)

## Modules

| Module in `ui/shared` | Role |
| --- | --- |
| `project-plans-shell.ts` | `ToolPlans`: the entry, the folder, the list, Refresh, the way back, and which plan is open |
| `project-plans-reading.ts` | What the shell needs of a tool's reader |
| `project-plans-scope.ts` | Which folder is read, and what retires a reading |
| `project-plans-list.ts` | The cards, their order and the fold |
| `project-plans-parts.ts`, `project-plans-pages.ts` | Of every detail: header, corner, task row and facts; the strip under the map, the pages and the sheet of a document |
| `project-plans-visuals.ts` | Block bar, small map, tick, ring, stamp and page drawing. They are decoration: the words beside them say the same |
| `project-plans-copy.ts` | Shared words, and those of plans kept in files, in three languages |
| `project-plans-files.ts`, `project-plans-model.ts`, `project-plans-file-view.ts`, `project-plans-draft.ts` | The five file-based tools: reader, meaning, detail and drafts |

Each tool's reader (`openspec-shell.ts`, `beads-shell.ts`, `project-plans-files.ts`) reads, keeps and retires its own plans and hands them over as data. The list alone decides how they look and in which order they stand. A tool's views never import another tool's. The frame (`app.ts`, `ui/page/main.ts`, `ui/panel/main.ts`) knows only the shell.

## Entry and leaving

- **Plan | Project plans** (`readingSwitch`) is the way in and back on both surfaces: at the top of the board's plan column, and in the rail's [plan header](plan-header.md#header-line). It says which of the two is shown, keeps its place and focus when pressed, and is there when the service can read at least one tool that [Planning tools](shared.md#planning-tools) offers; otherwise nothing hints at it. The rail also has a row in **More**. The board's Plans menu has none, since it would say the same twice.
- **Rail.** The entry opens a temporary panel. The switch takes the place of the reported plan's title, with More beside it and, over the list, the ⓘ and Refresh: a greyed title over another plan would only ask whose it is. **Plan**, or Escape, leads back; there is no other Back. Of the reported plan nothing else stays, so its progress is not read as the other plan's: its rows in More, its summary dialog and Finish as cancelled are absent. Choosing the row in More again returns to the list.
- **Board.** The list replaces the plan list, its menu and the open plan; **Plan** returns them with search, filters and selection untouched. Changing Current/Archived, the filters, the submitted search or the Insights page closes it. Selecting another plan does not.
- **The place is remembered** while the page is open: Project plans returns to the folder and the plan it was left on, for the same account and session. That may be a finished plan or an archived change; the fold of finished plans is as it was left. Everything is read again; only the place is kept, in the frame's memory, never on the device. A plan that is gone leaves the list.
- With no plan open the cards have the whole width, in as many columns as fit. At 820 px and wider an open plan stands beside them: they become one column of smaller cards at the left, and focus stays on the chosen card there. That card is brought into view when the plan opens or the column comes back, by scrolling the column only; once the reader has scrolled it, it stays. The switch, the folder and Refresh stay at the column's top while the cards scroll, and the column ends with the window, so it never makes the page scroll. Below that, and on the rail, the plan takes their place. Everywhere **All project plans** (an arrow beside the plan's title) leads back to the cards, with focus on the one it was opened from.
- **The only unfinished plan opens by itself** when Project plans is opened, with the way back to all plans. Of several, the rail opens the only one that its tool keeps as the current plan and recorded the rail's session for. Oh My OpenAgent and OmO-Slim's Deepwork record sessions; the list has at most five of each plan, so when a tool recorded more, this session may not be found. The cards are shown when no plan or more than one matches, and on the board, which has no session. Nothing says that the session is working on the plan. Either way that needs every list read whole: after a failure, where something may be missing, or when a tool has more plans than are listed, the list is shown instead. It happens once for each opening, never when a remembered plan is returned to, after a Refresh or another choice of the reader's.

### The way to and from a plan

**Plan | OpenSpec** in the plan header leads to the OpenSpec change the plan follows, and back ([rules](openspec.md#from-a-plan)). On the rail that takes the place of **Plan | Project plans**, which every other plan has. **Open plan** on a change leads the [other way](openspec.md#opening-a-plan-from-a-change). A plan kept in files that names an OpenSpec change links to it when this folder's list has that change; otherwise the name stands as plain text.

### Folder

- Only a folder the host lists exactly (a project root or a ready worktree) is read, under the host's own spelling. The rail reads the session's folder, or the folder of the change a plan follows.
- The board starts on its own folder, else the first listed. If that one is known to use none of the tools, it starts on the first that does. Opened before the host has listed its folders for the first time, it waits for that list and then starts; a folder is called unknown only when a finished list does not have it. **Show plans of** changes it and is there only when there is more than one to choose from. It also has the registered repositories that OpenSpec listed; those hold OpenSpec changes only. The folder's name is behind the list's ⓘ.
- A folder that leaves a *settled* host list says **This folder is no longer listed by OpenChamber.** and nothing is read until the person chooses again. A loading list, or a failed project list, is not settled, so the last settled one stands.

### Retiring a reading

- The frame offers its context on every paint and before it accepts each reply. A different account or session, a cache reset, disposal and leaving close everything. Another folder drops what was read and reads the list there. A tool the service stops advertising loses its reader.
- Starting a read retires the older read of the same thing. A late reply paints nothing.

## List

- **One grid of cards** for all plans, without headings or sections. While plans of several tools are shown, each card names its tool in a small line; with one tool nothing does. A hidden tool is not read, nor is one set to Automatic that the folder does not use; one that comes to be wanted while the list is open is read then. **Always show** reads it, and says when there is no plan.
- **Order**, from the list's facts alone: what needs a person, what is under way, what has open problems (its tasks may be done, but its verification found gaps), what has not begun, what has no tasks yet, and last what only has to be put away. Within one rank the tools stand by name. A drawing that arrives later never moves a card, so a Beads epic keeps the place of its counts when its graph shows that a person is needed.
- **A card** has a small map, the title, done of total and the same [progress bar](plan-header.md#progress-bar) as a reported plan (a block for each task, proportional parts where blocks would be too narrow). **Needs you** appears only where the tool itself says that a person is needed. A word is seen only where the bar cannot say it, such as **Paused**. The accessible name has all of it, with the tool's own word for the state. A title is cut after two lines and is whole in its tooltip.
- **Small maps.** The list knows counts, not tasks, so a card's plan is read after the list is painted: for the first six always, and for any other whose picture is in the frame or within half a frame below it, also after a scroll or when the frame is made larger. The reads go one after another, never beside another read, are kept with the list and dropped with it. Nothing is read in a hidden frame, which goes on when it is seen again, and no further card once 48 plans were read since the list was. A repaint reads nothing.
- **The picture's place.** The first six cards keep it from the start; until their map arrives the bar stands alone. Beyond them it holds a block for each task the list counted until the map takes over at the same size, and it is there only in a frame wider than 560 px: in a narrower one, where cards stand in one column, and beside an open plan, those cards stay short and are not read for a map. **Needs you** stands on the picture's edge wherever there is one, so neither a map nor a chip that arrives with it changes a card's height. A card without a count has no picture there. More than 60 tasks are drawn as their groups, or as rows of blocks. A read the person asks for waits for the card's read, because the service reads one thing of an OpenSpec folder at a time.
- **Start something new** is the last card, for a tool that has drafts for it. That is OpenSpec, with [two](openspec.md#workflow-drafts). It is there without any plan too, and names its tool only while the cards do.
- **Finished** plans, and archived OpenSpec changes, are small dimmed cards behind one fold. OpenSpec's and Beads' are a read of their own, made when the fold is first opened, so it shows no count before. An open fold stays open.
- **One quiet corner** has the ⓘ and Refresh. The ⓘ says how each tool was read, the oldest reading's age, the folder, and what was left out: plans not listed, files not read (which, and why), and **The list may be incomplete.** While something was left out the ⓘ is marked and its name says so. Without any card those lines are said in the open instead. Refresh reads every listed tool again, and on the wide board the open plan, except an OpenSpec change, which has its own. It is `aria-busy` meanwhile, and the end is said once.
- **No tool waits for another.** What was read is shown while the rest is read. A tool that failed is named above the cards with the reason, keeps its last reading and empties no other. The five tools that keep files are one read, so their failure is said once. There is no polling; nothing is read before the entry is opened.
- A repaint or a Refresh moves neither scroll, focus, the open plan nor what is unfolded.

![Project plans on the rail in dark theme: the switch Plan and Project plans with the information control, Refresh and More on one line, then one card under another, each with a small map, the title, done of total, a bar and the name of its tool; the first has a Needs you chip (synthetic example)](../images/project-plans-rail.png)

## Plans kept in files

GSD, Oh My OpenAgent, OmO-Slim, Spec Kit and Superpowers.

**These files are not reports.** What the screen may say follows from that:

- A task is **Done**, **Not done**, **Stopped** or **Not tracked**. It is never called ready, started or in progress: an empty checkbox cannot tell whether work began. The details name what the state was read from.
- **Waits for T010, T011** appears only while a prerequisite that the file names by id is not done. When all are done, nothing is said. Where the file tracks no progress it reads **Comes after …**, because nobody can say whether it still waits.
- Order, groups, waves, stories and a parallel mark are shown as words and never become an arrow.
- The graph of an Oh My OpenAgent `mass-ulw` workflow run is not read. It belongs to that project's own `omo` program and not to its OpenCode plugin, is normally kept outside the project folder, and names neither a plan file nor a plan's tasks, so an arrow taken from it would be a guess. The arrows of its plans come from "Blocked by" and the dependency table alone.
- Ids that are not clearly in the plan, and a prerequisite in the file's own words, are shown as written.
- What a tool recorded about work or sessions is behind the plan's ⓘ with the tool's name. It never says that a session is running.
- **Superpowers plans need not lie in its own folder.** Those in `docs/plans`, `plans`, `.agents/plans` and `specs/plans`, and files directly in `docs` or the project folder with "plan" in their name, are cards like any other when they begin with the header Superpowers gives its plans ([contract](../contracts.md#superpowers-plans-in-other-places)). There is nothing to set. A plan kept anywhere else, in a folder inside these or without that header is not found. A Spec Kit feature that is itself called `plans` keeps the notes about its own files.
- **Superpowers** never asks its agents to tick the boxes of a plan. Tasks turn done as the tool's own record of the run (`.superpowers/sdd`) names them; their steps are then listed without boxes. That record is deleted after a clean final review and lies in the worktree where the run happens, so the same plan in another worktree does not show it. Without a record, and while no step is ticked, the plan reads **Progress not tracked**, never "0 of 12": nothing is said to come next, but **Continue in chat** and a task's **Do this** stay.
- A file without checkboxes or states has no count, only **Progress not tracked**. Counts are of all tasks, also of those a large reply left out, which are counted in a line of their own.
- An incomplete reading marks the plan's ⓘ, which says what is missing.
- **A Deepwork run of OmO-Slim** is prose that its agent writes over as it works ([what is read](../contracts.md#project-plan-reading-additive-v2-read-revision-1)). Its lanes, or its passes when it names no lane, are the cards. They stand beside each other without arrows and numbers, are always **Not tracked** and have no **Do this**: a ticked box changes nothing, and a word such as "accepted" is only repeated in the details, as part of the file's own line. The plan's **Continue in chat** stays. The ⓘ says that the file shows only what it says now. When a newer reading has the open entry no more, the screen says that it is no longer shown, and that this does not say whether it was accepted.

**The word** of a plan is in its card's name, and seen there and in the header where the bar cannot say it. It is the first that applies: verification found gaps or needs a person, abandoned, paused, current, marked as completed (only while its own tasks disagree), tasks stopped, started, progress not tracked. A plan is finished when every task is done or its tool closed it, unless its verification asks for more.

## An open plan

Every tool's plan has the same frame: the title, one main button **Continue in chat** where the plan has a [draft](#draft-prompt), the ⓘ and Refresh; under them done of total with the block bar; then **Map | List | Document**, of which it has those that make sense.

- **Map** opens first for every plan with tasks and uses the [canvas for supplied states](map.md#maps-with-supplied-states). An arrow leads from a named prerequisite to the task that names it, and there are no others. A plan of files that names none is its tasks in the order of the file, numbered, without arrows, and its key says that the numbers are no prerequisites. A task with steps shows how many are ticked; one that waits says for how many. Its group, wave and story are in its details. The [key](map.md#maps-with-supplied-states) beside the tools has the words of the plan's own cards. The switch of the views stands in the map's toolbar. Escape closes the details of a selected task from anywhere in the plan; only with none open does it leave Project plans.
- **Under the map**, while no task is selected. Its panels are as high as what the fullest one holds, from 140 to 226 px where the map is at least 760 px wide, and scroll inside. A selected card's details take all the room beside the pages, or beside the first card, so selecting changes no height. From 480 px they are set in two columns; what goes on below the edge fades there and scrolls. In a narrower map they stand in the row's place, no higher than what the canvas leaves (150 px at least; at most 25% of the frame, or 19% in a map up to 480 px wide, whose strip has its parts one under another and may go on below the frame), except on touch, where the page scrolls:
  - A plan of several documents shows them as little pages. A written one has a ticked corner; one that is not written is a dashed, empty page; the page of the tasks has their real ticks as its lines and gets its corner once all are done. A page opens Document. Beside them stands what comes next.
  - A plan of one document shows up to three cards of what comes next.
  - A Deepwork run has **This pass** (its name, else its goal; under a name the goal) and **Next step** in their place, as far as the file says them, and only **Next step** beside pages. They open `progress.md`. A finished run has neither.
  - Pages get smaller, down to 64 px, before any is cut off. A row that still does not fit scrolls and fades out at its end while there is more.
  - Such a card has its steps as boxes and, where the tool has a draft for one task, **Do this**. For plans of files the headings are **Next** and **Not done**, by the order of the file: they never say that a task can begin. Its title selects the task on the map and focus goes to its card.
- **List** is one line for each task by the file's own groups, with a mark, the title and a bar for its steps. A group whose tasks are all done is folded. A row opens in place with its steps, prerequisites, what names it, and its facts; each named task leads to its row. **Unfinished** hides done tasks.
- **Document** has the pages at the left, or in a row on top when narrow, and the chosen document as a sheet.
  - The document that holds the tasks is shown as **Sections**: each with a ring or a tick, its count and its boxes. A finished section has a **DONE** stamp and is folded while others are open; when everything is done all are open. **Text** shows the words of the file as Markdown, without the YAML block at its start and the tags some tools put around its parts. The sections are part of the plan as read; the text is read when it is asked for.
  - Any other document is text, one page at a time, formatted when it is Markdown. Find works on every text as in a [plan's document](document-history.md).
  - A plan whose tasks are not all known is never shown as sections.
  - A plan without tasks opens here. A Deepwork run without lanes then has **This pass** and **Next step** above the sheet, and on its empty Map.
- **A box is a picture of the file, not a control.** It takes no focus and no press; screen readers hear **Done** or **Not done** before each step, and that the boxes cannot be changed here. Everything from a file enters the page as text.

View, selected task, map position, document and what is folded belong to the open plan and survive a Refresh. A task that is gone is said once; a plan that is gone says so in place of its views, and the list is read again.

## Draft prompt

- A plan kept in files has **Continue in chat** while it is unfinished, and each unfinished task with an id has **Do this** in its details and on its card under the map. One press appends one fixed sentence to the active chat's composer: read the plan at its path, then continue with it, or work on that one task.
- Only the plan's path and the task's id enter the sentence, each only when made of letters, digits, `.`, `_`, `-` and, in a path, `/`. Titles, steps and headings are written by others and could carry instructions, so none of them does. Otherwise the place of the button says why there is none.
- **Outcomes**, for these drafts and those of [OpenSpec](openspec.md#workflow-drafts) and [Beads](beads.md#draft-prompt) (`compose-draft.ts`). Added: the draft is in the active chat, which can work in another folder than the one shown, and was not sent. Refused: the same text in a read-only box with **Copy**, which [asks the host](summaries-sessions.md#preview-and-copy) and, if that is refused, selects the text. Uncertain: check the chat before trying again, with no copy offer. There is no automatic retry and one draft at a time per row. Buttons are `aria-disabled` while the host is asked. The result is said once and is dropped with the plan or when another task is chosen.
