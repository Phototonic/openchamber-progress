# Project plans

The rail and the board show the plans a project keeps in its planning tools: Beads, GSD, Oh My OpenAgent, OmO-Slim, OpenSpec, Spec Kit and Superpowers. There is one entry, one list, one row for every plan and one way to open it. No tool is the main one: wherever tools are listed, they are in the order of their names.

This page holds what they share and how plans kept in files are shown. What only one tool has is in [OpenSpec changes](openspec.md) and [Beads issues](beads.md). The five other tools are read from their files ([contract](../contracts.md#project-plan-reading-additive-v2-read-revision-1)). OpenChamber's own [Plans & to-dos](board.md#plans--to-dos) are something else.

- **Read-only.** No view writes a file, ticks a task or stores anything on the device. A draft goes to the chat box and is never sent.
- **Not progress.** These plans are what files and tools say. They are never counted as reported work, and Work Status never has the entry.

![The wide board in dark theme with Project plans: on the left the list with a section for each of the seven tools, on the right the Spec Kit plan Share an album with its counts, Draft prompt to continue, and a Map whose arrows lead from each task to the tasks that name it (synthetic example)](../images/project-plans-board.png)

## Modules

| Module in `ui/shared` | Role |
| --- | --- |
| `project-plans-shell.ts` | `ToolPlans`: the entry, the folder, the list, Refresh, the way back, and which plan is open |
| `project-plans-reading.ts` | What the shell needs of a tool's reader |
| `project-plans-scope.ts` | Which folder is read, and what retires a reading |
| `project-plans-list.ts`, `project-plans-parts.ts` | The list; header, reading line, task row, facts and document of every detail |
| `project-plans-copy.ts` | Shared words, and those of plans kept in files, in three languages |
| `project-plans-files.ts`, `project-plans-model.ts`, `project-plans-file-view.ts`, `project-plans-draft.ts` | The five file-based tools: reader, meaning, detail and drafts |

Each tool's reader (`openspec-shell.ts`, `beads-shell.ts`, `project-plans-files.ts`) reads, keeps and retires its own plans and hands over its section as data. The shell alone decides how a list looks. A tool's views never import another tool's. The frame (`app.ts`, `ui/page/main.ts`, `ui/panel/main.ts`) knows only the shell.

## Entry and leaving

- **Project plans** is a row in **More** on the rail and the last row of the Plans menu on the board. It shows when the service can read at least one tool that [Planning tools](shared.md#planning-tools) offers.
- **Rail.** The entry opens a temporary panel. **Back** and Escape return focus to **More**. Of the plan only its [title, More and the switch](plan-header.md#header-line) stay, so its progress is not read as the other plan's. While a plan is open here, the reported plan's rows in More, its summary dialog and Finish as cancelled are absent. Choosing the entry again returns to the list.
- **Board.** The list replaces the plan list and its menu; **Back to plans** returns both with search, filters and selection untouched. Focus goes to the menu, or to the list's heading if the menu went with its last row. Changing Current/Archived, the filters, the submitted search or the Insights page closes it. Selecting another plan does not.
- At 820 px and wider the list stays in the left column and the plan, or **Choose a plan**, is beside it. Below that, and on the rail, the plan takes the place of the list; its title is a chooser of every listed plan, and **All project plans** leads back to the row it was opened from.

### The way to and from a plan

**Plan | OpenSpec** in the plan header leads to the OpenSpec change the plan follows, and back ([rules](openspec.md#from-a-plan)). On the rail a plan that follows none has **Plan | Project plans** instead. **Open plan** on a change leads the [other way](openspec.md#opening-a-plan-from-a-change). A plan kept in files that names an OpenSpec change links to it when this folder's list has that change; otherwise the name stands as plain text.

### Folder

- Only a folder the host lists exactly (a project root or a ready worktree) is read, under the host's own spelling. The rail reads the session's folder, or the folder of the change a plan follows.
- The board starts on its own folder, else the first listed. If that one is known to use none of the tools, it starts on the first that does. **Show plans of** changes it. It also has the registered repositories that OpenSpec listed; those hold OpenSpec changes only.
- A folder that leaves a *settled* host list says **This folder is no longer listed by OpenChamber.** and nothing is read until the person chooses again. A loading list, or a failed project list, is not settled, so the last settled one stands.

### Retiring a reading

- The frame offers its context on every paint and before it accepts each reply. A different account or session, a cache reset, disposal and Back close everything. Another folder drops what was read and reads the list there. A tool the service stops advertising loses its reader.
- Starting a read retires the older read of the same thing. A late reply paints nothing.

## List

- One section for each tool the folder uses, headed by its name and the number of open plans. A tool set to Automatic that the folder does not use has no section and is not read. **Always show** gives it one, which says when there is no plan.
- **One tool alone** has no heading; its name stands on the reading line. It must not look like a list of lists.
- **A row** has the title, one muted word or none, and how many tasks are done of how many. The word is the tool's: an OpenSpec stage, how many Beads issues are ready, or what the [files](#plans-kept-in-files) record. The open plan has `aria-current`.
- **Finished** plans, and archived OpenSpec changes, are folded at the end of their section. OpenSpec's and Beads' folds are a read of their own, made when first opened, so they show no count before. An open fold stays open.
- **One reading line and one Refresh** above all sections. The line gives the oldest reading's age; how each tool was read is behind the ⓘ. Refresh reads every listed tool again, and on the wide board the open plan, except an OpenSpec change, which has its own. It is `aria-busy` meanwhile, and the end is said once.
- **No tool waits for another.** Each section shows what was read while the rest is read. A tool that failed says so in its own section, keeps its last reading and empties no other. There is no polling; nothing is read before the entry is opened.
- A repaint or a Refresh moves neither scroll, focus, the open plan nor what is unfolded.
- What was left out is said: plans not listed, files not read (which, and why, behind the ⓘ), and **The list may be incomplete.** when a folder was not looked through to its end.

![Project plans on the rail in dark theme: Back, the heading, the folder, the reading line with Refresh, then a section for each tool with its plans, one word and done of total on each row (synthetic example)](../images/project-plans-rail.png)

## Plans kept in files

GSD, Oh My OpenAgent, OmO-Slim, Spec Kit and Superpowers.

**These files are not reports.** What the screen may say follows from that:

- A task is **Done**, **Not done**, **Stopped** or **Not tracked**. It is never called ready, started or in progress: an empty checkbox cannot tell whether work began. The details name what the state was read from.
- **Waits for T010, T011** appears only while a prerequisite that the file names by id is not done. When all are done, nothing is said. Where the file tracks no progress it reads **Comes after …**, because nobody can say whether it still waits.
- Order, groups, waves, stories and a parallel mark are shown as words and never become an arrow.
- Ids that are not clearly in the plan, and a prerequisite in the file's own words, are shown as written.
- What a tool recorded about work or sessions is under **About this plan** with the tool's name. It never says that a session is running.
- A file without checkboxes or states has no count, only **Progress not tracked**. Counts are of all tasks, also of those a large reply left out, which are counted in a line of their own.
- An incomplete reading says so in the header.

**The word** of a plan is the first that applies: verification found gaps or needs a person, abandoned, paused, current, marked as completed (only while its own tasks disagree), tasks stopped, started, progress not tracked. A plan is finished when every task is done or its tool closed it, unless its verification asks for more.

**The detail** has the shared header, **Draft prompt to continue**, **About this plan**, then:

- **Map**, when at least one task names a prerequisite. It opens first and uses the [canvas for supplied states](map.md#maps-with-supplied-states). An arrow leads from a named prerequisite to the task that names it, and there are no others.
- **List**, by the file's own groups. A group whose tasks are all done is folded. A row opens in place with its steps, prerequisites, what names it, and its facts; each named task leads to its row. **Unfinished** hides done tasks. A plan without prerequisites opens here, and one line says that it has no map.
- **Document**, every file the plan consists of, by a chooser, one page at a time. Find works as in a [plan's document](document-history.md).

View, selected task, map position and document belong to the open plan and survive a Refresh. A task that is gone is said once; a plan that is gone keeps its last reading and says so.

## Draft prompt

- A plan kept in files has **Draft prompt to continue** while it is unfinished, and each unfinished task with an id has **Draft prompt** in its details. One press appends one fixed sentence to the active chat's composer: read the plan at its path, then continue with it, or work on that one task.
- Only the plan's path and the task's id enter the sentence, each only when made of letters, digits, `.`, `_`, `-` and, in a path, `/`. Titles, steps and headings are written by others and could carry instructions, so none of them does. Otherwise the place of the button says why there is none.
- **Outcomes**, for these drafts and those of [OpenSpec](openspec.md#workflow-drafts) and [Beads](beads.md#draft-prompt) (`compose-draft.ts`). Added: the draft is in the active chat, which can work in another folder than the one shown, and was not sent. Refused: the same text in a read-only box with **Copy**. Uncertain: check the chat before trying again, with no copy offer. There is no automatic retry and one draft at a time per row. Buttons are `aria-disabled` while the host is asked. The result is said once and is dropped with the plan or when another task is chosen.
