# Language, wording, accessibility and phones

## Interface language

- The guests use English, Russian and Simplified Chinese. Automatic follows the host: any Russian locale gives Russian, any Chinese locale (Traditional too) gives Simplified Chinese, everything else English. An explicit choice wins.
- The choice covers extension text, accessible names, announcements, dates, durations, counts and plurals. The document's `lang` follows it. Titles, session names, blocker details, queries, paths and document text are never translated. Machine keys, IDs, error codes, revision numbers and `data-*` values do not change.
- `interface-language.v1` stores only `{v: 1, preference: 'auto' | 'en' | 'ru' | 'zh-CN'}` as a [device record](shared.md#what-may-be-stored). A missing record is `undefined`; `null`, an unknown version or a malformed record is a read failure, not an absent choice, and is not repaired.
- Without device storage the guests use automatic mode, disable the choices and say why. A choice applies only after its save succeeds. A failure keeps the previous mode. Raw storage errors are not shown.
- Frames read the choice at readiness, with the ordinary refresh and on return to view. There is no language timer or channel, and no promise of instant change in other frames. A read that started before a local choice cannot undo it. Hidden frames do not repaint.
- **A language change only presents.** It starts no progress read, retry or report, marks nothing reviewed, and keeps selection, filters, search, disclosures and map position. Language is never part of a cache or reading identity.
- An open preview is formatted again from the same snapshot; a copy of the old text can no longer confirm. English output stays byte-identical for the same input. Support-summary bytes do not depend on language.
- Each module holds its own words; `interface-chinese.test.ts` checks the catalogs.

## Wording

- Tasks are **In progress**, **Blocked**, **Waiting on earlier tasks** or **Done**. Only sessions and sub-agents are **Running**. **Ready** is not permission to start. A run, a child's claim and task progress are three facts.
- A translation must not turn unknown into empty, skipped into Done, or a retained capture into the current file.
- A notice is one calm sentence and a button names an action. Internal terms stay in Troubleshooting → Advanced details, the support summary and Setup's technical disclosure. Fixture or probe labels never appear.

## Accessibility

- Meaning never depends on colour alone. Forced colours keep shapes and edges. Reduced motion removes every animation.
- Use native buttons, `details` and headings in normal Tab order. Focus is always visible. An unavailable action that had focus stays focusable with `aria-disabled`.
- One persistent polite region per outcome lives outside the repainted root. It speaks each explicit result once, never a poll or repaint.
- Text wraps, without page-level horizontal scrolling, at narrow widths and at 200% and 400% zoom. Only the map canvas and wide document tables scroll sideways.
- A background repaint never calls `focus()` in an unfocused document. Focus returns only when the frame regains it and nothing else was chosen.

## Phone layout

`ui/shared/phone-layout.ts` owns this for the rail and board, which are offered on the host's mobile surfaces. Work Status and the map keep their own rules.

- `applyDeviceHooks` turns the host's hints into `data-device-form-factor`, `data-device-pointer` and the `--ap-safe-*` and `--ap-keyboard-height` variables on every ready event. An absent, unknown, negative or implausible value (over 4,096 px) removes the hook. Hints affect presentation only, never identity, permission, visibility or reads.
- With a coarse pointer (the hint, else the media query) controls are at least 44 × 44 px and inputs use at least 16 px text.
- **Insets.** The phone rail uses 14 px or the guest viewport's own top inset, because the outer shell already cleared the reported one. Elsewhere the larger of the reported inset and normal padding applies. Missing hints fall back to `env()`. A focused or last control can always scroll above the keyboard and the footer bar.
- At 480 px and below the board uses smaller padding and gaps. In landscape a phone board keeps one column and no pinned list. On a landscape coarse rail, the view switch and map tools share a row when the map is at least 620 px wide.
- View labels are never cut; buttons wrap whole.
