# Find in the saved plan document

## Why

The board can search plan and task names, but that does not find a passage inside an open plan. A reader should be able to jump to the next occurrence without leaving the saved document, including on a phone without a keyboard.

## What Changes

- Add a compact Find control on the Document header line in the rail and fullscreen board. Show the match count and allow moving in either direction.
- Search the text the reader sees in the captured body: formatted Markdown, a literal document, or the literal fallback for complex Markdown.

### Non-goals

No library-wide content search, comparison search, live file access, regex mode, replace/edit, new view or setting. Work Status has no Document reader. No change to capture, storage, permissions, host floor or service API.

## Capabilities

### Modified Capabilities

- `progress-surface-hierarchy`: local find within the two existing Document readers on desktop and phone.

## Impact

Shared guest document presentation, reading state, translations, browser checks and `docs/ui.md`. The proposal adds no generated runtime entry.
