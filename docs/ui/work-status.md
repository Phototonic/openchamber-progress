# Work Status

`ui/status` is the compact card in the host sidebar. It is scoped to the section's explicit session and is read-only. It has no map, search, roster, task rows, chips, exports, diagnostics or page background, and never writes a badge.

## Which plan

- **Automatic** features the most recently reported active plan with working task IDs. Otherwise it uses the scoped order: owned first, then active, then recent, with closed plans as a fallback. Live Running or Idle labels never decide.
- A position picker offers Automatic and every plan. A manual choice survives refreshes and newer reports, returns to Automatic when its plan is gone, and is cleared when store, binding or account changes. It is frame-local and never stored.
- Session streams go to the selected session's own project first, then the featured plan's, within the cap of two.

## Rows

1. Title and position, with a plus for a partial total. The title takes two lines at most; its full text is in the tooltip and the picker's name.
2. [State word](plan-header.md#plan-status-word), whole-plan count and bar. The fraction never breaks across lines.
3. Activity (`status-activity`), only when nonzero: running sub-agents, waiting sub-agents, and the **session's** Needs you count. That count can be positive while the featured plan is In progress. Working tasks never become running agents.
4. Only when needed: the last report's age for an active plan older than one hour, or **Recording is off**.
5. **Open progress**, which opens the rail (`openSurface`). It selects nothing there. The Needs you count does the same: it passes no task and expands nothing.

The [Since you last looked](document-history.md#since-you-last-looked) line can follow row 2, and [child plans](map.md#child-plans) use row 2. Failed refresh, detail, inbox, runs and history each have their own line, on closed plans too. A failure never becomes zero. Retry for the refresh is here; the rest is recovered on the rail.

![Compact Work Status at 280 px in dark theme: title with position picker, the state word with the fraction and whole-plan bar, the running and Needs you counts and Open progress (synthetic example)](../images/design-refactor/S4/work-status-280.png)

## Height and refresh

- The one-hour and seven-day limits are checked on the ordinary refresh, without another timer or request.
- `setHeight` follows the content. A dropped request is retried at most three times with growing waits. A host clamp (480 px) counts as applied. A hidden frame sends nothing.
- The section copies the look of the host's own Work Status rows, in one CSS block in `style.ts`: 26 px rows, 13 px regular text, 11 px notes, a 4 px bar and small pill buttons. Colours are host tokens. Sizes are `rem`, because the host sets the frame's `rem` to its own 14 px text step, so they follow the reader's interface size. Older hosts draw plain sections and newer ones draw cards; one look serves both, with no version check and no background of our own.
- Everything wraps at 190 px without horizontal overflow. The host owns the side gutters and scrolling, so the frame adds no inset or scrollbar gutter.
