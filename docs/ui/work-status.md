# Work Status

`ui/status` is the compact card in the host sidebar. It is scoped to the section's explicit session and is read-only. It has no map, search, roster, task rows, chips, exports, diagnostics or page background, and never writes a badge.

## Which plan

- **Automatic** features the most recently reported active plan with working task IDs. Otherwise it uses the scoped order: owned first, then active, then recent, with closed plans as a fallback. Live Running or Idle labels never decide.
- A position picker offers Automatic and every plan. A manual choice survives refreshes and newer reports, returns to Automatic when its plan is gone, and is cleared when store, binding or account changes. It is frame-local and never stored.
- Session streams go to the selected session's own project first, then the featured plan's, within the cap of two.

## Rows

1. Title and position, with a plus for a partial total. The title takes two lines at most; its full text is in the tooltip and the picker's name.
2. [State word](plan-header.md#plan-status-word), whole-plan count and [bar](plan-header.md#progress-bar), here without buttons. The fraction never breaks across lines.
3. Activity (`status-activity`), only when nonzero: running sub-agents, and the **session's** [Needs you](needs-you.md) count, which holds its reported tasks and its sub-agents that wait. It holds no workflow runs, because this card reads none. That count can be positive while the featured plan is In progress. Working tasks never become running agents.
4. Only when needed: the last report's age for an active plan older than one hour, or **Recording is off**.
5. **Open progress**, which opens the rail (`openSurface`). It selects nothing there. The Needs you count does the same: it passes no task and expands nothing.

The [Since you last looked](document-history.md#since-you-last-looked) line can follow row 2, and [child plans](map.md#child-plans) use row 2. Failed refresh, detail, inbox, runs and history each have their own line, on closed plans too. A failure never becomes zero. Retry for the refresh is here; the rest is recovered on the rail.

![Compact Work Status at 280 px in dark theme: title with position picker, the state word with the fraction and whole-plan bar, the running and Needs you counts and Open progress (synthetic example)](../images/design-refactor/S4/work-status-280.png)

## Folded

OpenChamber 2.11 or later can show one line beside the title of a folded section, for example **4/9 · Dec 22 2:05 PM**: done and
total tasks of the plan the card shows, and when they were read (`folded-summary.ts`).

- Folding closes this frame, and the host keeps the last text until the section is opened again. It cannot be corrected
  meanwhile, so it never says anything that goes stale without its time: no working, no Needs you.
- It is cleared without a plan or tasks, by a failed read, for a plan or setup that is not verified, and with another session,
  account, store or binding: those last three clear it at once, with the other host reads, before anything is read
  again. A failed read clears it at once too, also while an open popup or selected text holds back the repaint. A reading
  remembered from an earlier visit is not used, not even right after coming back: only a read that succeeded since.
- An unchanged refresh updates the time without a repaint. The date is always there, because a section can stay folded for
  days. Its format follows the interface language, as in the open card; the host reports no separate time setting.
- Text longer than the host's 60 characters is not sent. The host also cuts what does not fit beside the title, about
  150 px at the usual width. The count therefore has no words, as in the host's own Tasks section, and the least important
  part is last. Measured in the host's text style on Linux, counts under 100 fit, except in a few English cases with a
  two-digit hour and a wide month. From 100 tasks the end of the time can be cut, mostly in English.
- The host drops the text when the session or project changes, on a reload, and when the sidebar is closed. The folded title
  then stands alone until the section is opened. An account or store that changes while it is folded clears nothing, because
  no frame is there to notice.
- A refusal is silent, and the next refresh tries again. Without `features.statusSummary` nothing is sent.

## Height and refresh

- The one-hour and seven-day limits are checked on the ordinary refresh, without another timer or request.
- `setHeight` follows the content. A dropped request is retried at most three times with growing waits. A host clamp (480 px) counts as applied. A hidden frame sends nothing. A card painted while its frame had no size, as in a closed section, asks as soon as the frame has one again.
- The section copies the look of the host's own Work Status rows, in one CSS block in `style.ts`: 26 px rows, 13 px regular text, 11 px notes, a 4 px bar and small pill buttons. Colours are host tokens. Sizes are `rem`, because the host sets the frame's `rem` to its own 14 px text step, so they follow the reader's interface size. Older hosts draw plain sections and newer ones draw cards; one look serves both, with no version check and no background of our own.
- Everything wraps at 190 px without horizontal overflow. The host owns the side gutters and scrolling, so the frame adds no inset or scrollbar gutter.
