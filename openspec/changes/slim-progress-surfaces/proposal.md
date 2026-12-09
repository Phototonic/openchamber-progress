# Slim the rail, the board and their panel text

## Why

The rail spends about 350 CSS pixels and six controls before its first task, then adds three sections under the task list. The board repeats controls that do one job between its top bar, list header and Finished area. Panels explain what their own controls do in full sentences, and several lines restate a fact that is already on screen. The reader has to scan past all of it to see what the plan is doing.

Two things on the map also work against it: on a standard rail and on a phone the opening view shows empty grid beyond the plan while cutting off cards, and a caption below the map repeats what the Fit control does.

The sub-agent list has the same problem in a small space: each row runs its state words, agent, time and plan context together, an opened row repeats them, and everything except running rows sits in one undivided list, so the reader cannot see at a glance which sub-agent needs them or where one sub-agent's details end and the next begin. Blocker details and Activity spend most of each reporter line on the words "reported by" and "reported directly by".

This change keeps every action, fact and honesty qualification reachable and makes the default surfaces show less.

## What Changes

| Surface | Change |
|---|---|
| Rail header | The plan chooser shows the plan's title, replacing the position text and the separate title line. One More menu holds Copy update, Handoff note, Preview completions, Sessions, Hide quiet plans, Settings (Language, Setup, Troubleshooting) and Finish as cancelled; the gear, the quiet switch and the two text buttons leave the header. The state label becomes a text pill on one line with the linked chips and the whole-plan count. The counts line under the bar goes. |
| Rail reading | List gets one unfinished-only toggle at the end of the view row instead of a help-and-filters disclosure. Rows expand without a chevron. Activity moves from List into History. |
| Rail footer | Needs you and Sub-agents become one footer bar; each entry opens its list in a sheet. The bar is absent when neither has anything to show or reach. |
| Sub-agent list | In the rail sheet and under the board's line, each sub-agent is one card: its title, one state chip and one line with the parent of a nested run, the agent type and one time. Cards are ordered waiting for you, failed, running, idle, interrupted; finished and unknown runs fold into one quiet group that ends with the existing pager. An opened card lists Run, Says and Task and one Open button. "Requested during this plan" leaves every row and becomes one sentence under the ⓘ. The count line, the footer entry, the counts and the runs the service features are unchanged. |
| Board top bar | Search, Filters, Needs you and Settings stay. Hide quiet plans moves into Filters. Needs you shows no number or badge at zero. |
| Board list | Select, Tidy and Insights become entries of one Plans menu in the list header. |
| Board plan | Title, state pill, whole-plan count and More on one line; More holds the plan actions. Sub-agents become one line under the plan that expands in place. |
| Search | Results name plans and tasks by title; a raw identifier shows only when it is what matched. The idle Filters panel loses its help paragraphs. |
| Summaries | Copy update and Handoff note open a labelled dialog with the text, Copy and Close. |
| Opened task, History, Document | One short "reported by" line; fields that only say nothing was recorded are omitted. Blocker details and Activity name their reporter with a short phrase, "from …" or "via … for …", and Activity drops its "Reported by:" label. History rows show counts only where they change. The captured document's age line reads "not rechecked". One Compare versions control replaces a heading, a sentence and a button. |
| Setup and Troubleshooting | Configured status details shrink to two status lines, the full-access sentence and a link to the setup guide, with short caveats only in the delivery modes and observation states that need them. Troubleshooting keeps one sentence. |
| Dependency map | The opening view and Focus current work stay on the plan instead of showing empty grid, and centre the current card. The Fit caption goes; the Fit control's name and tooltip carry the task count. Content cut at the left or right edge fades over 36 CSS pixels. The help's key hints and arrow legend get shorter wording with the same meaning. Cards, card wording and the toolbar are unchanged. |
| Defects | Zero Needs you badge on an empty board; no Set up action on the rail and board when setup is not done; a narrow-board chooser total that disagrees with the list; a separator mark starting a wrapped metadata line. |

The archived change that made Copy update and Handoff note compact header buttons is superseded: both become More entries.

## Visual acceptance before each pull request

Every unit captures matched before and after Chromium screenshots from the production guests on synthetic fixtures: dark and light, the rail at 390 CSS pixels, the phone layout at 375 CSS pixels with touch emulation, and Russian and Simplified Chinese for anything that carries text. Each unit also asserts fit by measurement, not by eye: no text overlapping a neighbour, no fraction shortened, and full wording kept in accessible names at 390, 375 and 320 CSS pixels. Setup, Troubleshooting, History, Document and the phone layouts were approved from a written description only, so their captures need the owner's review on the pull request. The sub-agent cards are also captured on the board at 1100 CSS pixels, on the rail at 320 CSS pixels and in forced colours.

## Capabilities

**New:** None.

**Modified:** `progress-surface-hierarchy` (headers, menus, reading views, rail footer, sub-agent cards, reporter phrases, board library controls, state label); `needs-you-inbox` (rail entry, zero count); `phone-progress-surfaces` (narrow layouts); `session-progress-context` (chooser and linked chips); `closed-plan-tidy` (Tidy entry and focus target); `device-remembered-view-state` (rail sheets are not restored); `plan-scope-history` (row counts); `interface-localization` (where the language entry lives); `managed-companion-delivery` (status details); `dependency-map-view-controls` (opening frame, Fit name, edge fade).

## Scope

**IN:** The session rail, the fullscreen board, their shared guest presentation, the Setup and Troubleshooting panels, the dependency map's opening frame, Fit name and edge fade, the affected rendered checks, and the UI guide, setup guide and README navigation text.

### Must NOT have

No change to action effects, authorization, confirmation, bulk target scope, search matching, report, capture or read contracts. No service, protocol, schema, permission or storage-record change. No removal of a failed-read line, retry, plus mark, unknown qualification or consent line. No change to the support summary's lines. No change to map card size, card content or wording or the map toolbar; the map's help keeps every control and every meaning it explains. No redesign of Work Status. No new dependency, palette or banner, and no new card other than the sub-agent card and its one group container. No change to which sub-agent runs the service features, counts or pages, and no extra read to find runs that are not loaded. No change to the opened task's "Reported by" line or to the task-report history's wording. No support for other planning formats; that is a later change. No release, version bump or generated runtime output on the development branch.
