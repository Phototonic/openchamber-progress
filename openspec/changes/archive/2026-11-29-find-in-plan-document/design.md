# Design

## Use the displayed body, not the Markdown source

The rail and board call the same `documentView` and `documentBlock`. Attach Find to that header and its ready `document-text` body, not to a frame-wide search handler. For Markdown, match displayed text in reading order, including inline emphasis, link labels, alt text and code. Do not match hidden destinations or combine adjacent unrelated blocks or table cells. In a literal body, punctuation and Markdown delimiters are ordinary searchable text. Use case-insensitive, literal, non-overlapping matches; no regular expression language. A query without matches or an empty query in the open field has count zero and no current match.

Decorate text or ranges in the existing safe rendering. Do not serialize and reparse HTML, add links, replace a control with text, or change what a selection copies. Preserve existing link activation, disabled checkboxes and horizontal table scrolling. Reuse the capture-size and parser limits. A short query in a large literal capture can have many hits: count across the whole body without building a new element tree per match or truncating the total. For example, index offsets once per body/query and paint marks in the reading viewport plus the active hit. Moving through results should not reparse the document or trigger a service read.

## Keep focus and navigation in the reader

Start with an accessible Find icon beside the saved name and Back. Opening it exposes a compact field, position/count and previous/next buttons in that header, not a floating panel or a notice. On narrow screens allow the name to shorten visually while retaining the full accessible name. Moving wraps between the first and last occurrences, reveals the active match in the document and, when needed, its table scroller; it does not move the user into another plan or steal typing focus. The focused reader handles Ctrl+F or Cmd+F, not shortcuts in the host chat, plan list or comparison controls. Escape closes Find first and returns focus to its opener; the reader’s existing Back/Escape behavior then applies. Localize control names and counts using the existing guest language and use only host theme tokens.

Keep the query, active hit and selection local to this open reader. An ordinary repaint of the same reading and capture must not lose the typing position or unexpectedly scroll to a hit. Rebuild highlights against the current DOM when needed. Retire the visit on leaving Document, a different capture, or a change of reading identity; no stale highlights, query or focus should appear in the next plan. Loading, failed reads, missing bodies and retained earlier captures keep their existing semantics. No automatic request or retry for Find.

## Compatibility and rollback

No host or protocol feature negotiation, migration or new dependency is needed. Removing Find restores the existing reader, with no stored queries, capture rewrites or external action to undo.
