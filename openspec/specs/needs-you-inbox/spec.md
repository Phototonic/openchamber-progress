# needs-you-inbox Specification

## Purpose
Bring reported decision and review blockers across active plans into one bounded, read-only inbox with honest coverage and safe navigation to the original task.

## Requirements

### Requirement: Source-wide reported attention

The inbox SHALL enumerate each explicitly blocked task once across active visible plans of the verified source. A task SHALL count as Needs you only when its valid current category is decision or review and it meets the main-session membership requirement. Every other eligible blocked task SHALL be counted apart as other blocked work, with honest labels. Closed, archived, deleted, group and unverified-source records MUST NOT enter either group.

#### Scenario: Mixed plans and categories
- **WHEN** several active plans report decision, review, external, dependency, other and unclassified blockers
- **THEN** only decision/review tasks that meet main-session membership contribute to the Needs you count, and all other eligible blocked tasks are counted as other blocked work
- **AND** equal task or plan identifiers in different sources do not collide or leak across the verified binding

#### Scenario: No person-facing blockers
- **WHEN** a complete verified read contains no Needs you item
- **THEN** the board's Needs you entry shows no number or badge and its opened list states that nothing needs the user; the rail shows no Needs you entry, even if other blocked work exists
- **AND** a failed, unsupported or incomplete read is not presented as a verified empty result

### Requirement: Honest bounded inbox reads

Inbox reads SHALL be read-only, bounded and continuable through every eligible task. On every surface and scope, including each board plan row, a positive Needs you count SHALL be exact only with complete coverage of what it counts and otherwise carry a plus mark. A zero count MUST NOT carry a plus mark or a badge; while coverage is incomplete it SHALL show no number and MUST NOT be presented as a verified empty result.

#### Scenario: Eligible task beyond the first read window
- **WHEN** bounded traversal has found some items and has not reached an eligible task yet
- **THEN** the count carries a plus mark, the incomplete-count indicator is available once no first read of sub-agent runs is under way, and continuation reaches that task automatically or through Load more
- **AND** the UI does not claim a complete zero, lose the task at a window boundary or display it twice

#### Scenario: Nothing found yet
- **WHEN** bounded traversal has found no item and has not covered every eligible plan
- **THEN** the Needs you line shows no number and no plus mark, and does not state that nothing needs the user
- **AND** the incomplete-count indicator is available, and continuation proceeds, as for a positive count

#### Scenario: Plan rows
- **WHEN** the board lists plans while the traversal is incomplete
- **THEN** a row shows a Needs you count only when its plan has at least one known item
- **AND** the count carries a plus mark only when that plan's own items may not be fully read

#### Scenario: Source or revision changes
- **WHEN** identity changes or a pinned record changes during continuation
- **THEN** stale requests/results are retired or the traversal restarts
- **AND** no cross-revision detail is silently assembled and the count is not exact until a traversal completes again

#### Scenario: Automatic continuation stays bounded
- **WHEN** the inbox is incomplete in a visible frame across several successful refreshes
- **THEN** each refresh sends at most one inbox request, and automatic continuation stops at its fixed per-traversal window limit
- **AND** further windows load only on an explicit Load more, one window per activation

#### Scenario: Hidden frame
- **WHEN** a frame is hidden while its inbox is incomplete
- **THEN** it requests no continuation and discards any reply still in flight

### Requirement: Reported details and safe navigation

Each item SHALL be one line naming the task, its kind and its history-derived waiting time, with the plan named in the all-plans scope. Opening an item SHALL show its reported reason and next action literally and in place, without changing status, authority, host session or draft. Unknown values SHALL remain unknown. Work Status SHALL show the selected session's Needs you count and open the panel from it.

#### Scenario: Read a waiting task
- **WHEN** the user opens an inbox item
- **THEN** its kind, waiting time and the agent's own reason and next action appear inside the list, with one item open at a time
- **AND** exact, lower-bound and unavailable waiting time retain their existing reported-history meanings
- **AND** when the plan shown is that item's plan, its task is selected on the map or revealed in the list without a separate pinned reading

#### Scenario: An opened item changes or leaves
- **WHEN** a later read no longer contains the opened item, or its details changed
- **THEN** the opened item closes or shows the current details, and the removal is not presented as the user's action

#### Scenario: Accessible phone-width inbox
- **WHEN** the inbox is used with keyboard, touch, English, Russian or Simplified Chinese, light/dark or a phone-width layout
- **THEN** the line, items, empty and error states and actions remain readable and operable with visible focus
- **AND** Escape closes an opened item and returns focus to its line, and no control mutates a task from the inbox

### Requirement: Only a plan's main session supplies Needs you items

A blocked task SHALL be a Needs you item only when the session that reported its current blocker details is the plan's main session and that session is recorded as top-level, with no parent session. A task failing this, or whose main session's parent status is unknown, MUST NOT be shown or counted as needing the user on any surface. It SHALL remain a blocked task with its reported details on its task in the list and the map.

#### Scenario: Sub-agent reports a decision on its assigned task
- **WHEN** a sub-agent reports its assigned task blocked with a decision or review category, directly or together with its final handoff
- **THEN** the task is not listed or counted as Needs you
- **AND** it stays blocked on its task row and map card with its reason and next action, and is counted as other blocked work

#### Scenario: Sub-agent owns the plan
- **WHEN** a session that has a parent session started the plan and reports a decision blocker addressed to its parent
- **THEN** no task of that plan is a Needs you item while that session remains its main session

#### Scenario: Main session reports for a sub-agent
- **WHEN** a top-level main session reports a decision or review blocker on a sub-agent's task, including as a relay attributed to that sub-agent
- **THEN** the task is a Needs you item

#### Scenario: Details change hands
- **WHEN** a sub-agent replaces blocker details that the main session wrote
- **THEN** the task leaves Needs you on the next accepted read and stays blocked
- **AND** it returns only when the main session reports its details again

#### Scenario: Blockers stored before the upgrade
- **WHEN** a store already holds decision or review blockers that sub-agents reported
- **THEN** they are classified by this rule on the first read, without rewriting, migrating or deleting any stored record
- **AND** they remain visible as blocked tasks with their details

#### Scenario: Service cannot supply the main-session fact
- **WHEN** inbox rows arrive without the main session's top-level fact
- **THEN** Needs you is reported unavailable rather than classified without it or shown as empty

#### Scenario: Waiting sub-agent sessions
- **WHEN** the host shows a sub-agent session waiting on a question or permission
- **THEN** that session is counted only on the sub-agents line and adds nothing to the Needs you count

### Requirement: Compact Needs you presentation

The board SHALL expose one inbox disclosure at its top-bar count; the rail SHALL expose its inbox as the Needs you entry of its footer bar, opening a sheet. Both share the existing rows and actions, show other blocked work only as a quiet count and start closed, the board unless a choice was saved. The oldest known wait SHALL remain available inside both lists. Positive incomplete counts carry a plus; unknown coverage MUST NOT become verified zero, and zero shows no number or badge.

#### Scenario: Collapsed line
- **WHEN** two items in scope need the reader and the oldest known wait is 17 hours
- **THEN** the board trigger names Needs you and its global count; the rail entry names Needs you and its scoped count, with the oldest wait in its accessible name and at the top of its sheet; each trigger exposes its expanded state

#### Scenario: Nothing in scope on the rail
- **WHEN** a complete successful read finds nothing in the rail scope or other plans, with nothing hidden
- **THEN** the rail footer has no Needs you entry

#### Scenario: Other blocked work
- **WHEN** four further tasks are blocked without qualifying for Needs you
- **THEN** the expanded inbox shows their quiet count and retains its action pointing to those tasks on the plan shown

#### Scenario: Read failed
- **WHEN** a read fails or has not found an item yet in an incomplete traversal
- **THEN** the failure offers the existing recovery without a zero count; incomplete zero shows no number, plus badge or claim of no items
- **AND** on the rail the failure and its retry are visible at the footer bar without opening the sheet

#### Scenario: Empty board
- **WHEN** a complete successful read finds nothing that needs the reader anywhere in the verified source
- **THEN** the board's top-bar entry reads Needs you with no number and no badge, in every language

### Requirement: One answer field with one button

An opened item SHALL offer one answer field and one button that names what it does. Where the message box of the session that asked cannot be filled safely, the text SHALL be copied for the reader instead.

#### Scenario: Open without text
- **WHEN** the reader presses the button of an empty field for a session the host lists for the verified source
- **THEN** the host is asked to open that session and nothing is sent, drafted or reported

#### Scenario: A long request in the rail's sheet
- **WHEN** the reader opens an item whose request is longer than the sheet, in a frame at least 560 CSS pixels high
- **THEN** the answer field and its button are in view at once and the request scrolls behind them
- **AND** the page behind the sheet does not become longer, and nothing of it shows between the sheet and the footer bar

#### Scenario: Answer on the map
- **WHEN** the reader selects a task on the map that is in Needs you, while its item there is closed
- **THEN** its details show the same answer field and button beside the request, with the words typed for it on this surface, and no second button that opens the session
- **AND** no field is shown there while the item is open in Needs you, or while the map shows an earlier moment, and the words are kept
- **AND** on a phone with its keyboard up, one tap on the button is enough

#### Scenario: Another folder
- **WHEN** the frame lists the session, but in another project or worktree, or as a sub-agent session
- **THEN** the button says that it copies and opens, and the session opens only after the copy succeeded

#### Scenario: Copy refused
- **WHEN** the clipboard refuses the answer
- **THEN** no session opens, the text stays in the field and the reader is told

#### Scenario: Session unavailable
- **WHEN** the main session is not listed by the host or the source is not verified
- **THEN** one plain line says so and the button only copies

### Requirement: An answer is added once to the chat of the session that asked

With text in the answer field, its button SHALL add the answer, after a line naming the task and plan with their reported titles unchanged except that control, line-break and invisible format characters (except the joiners U+200C and U+200D) become a space, to the message box of the session that asked, as an unsent draft, once, and only after the host names that session as the visible one and has finished focusing its message box.

#### Scenario: Add an answer
- **WHEN** the reader types an answer and adds it, with that session's chat elsewhere in the same folder or already visible
- **THEN** the chat is visible with the answer in its message box after any earlier draft, unsent, and the rail's list closes
- **AND** the item says that the answer was added and that the reader sends it, never that it was sent, in words that stay true after the reader pressed Send
- **AND** a phone's sheet keeps its height between the touch and the click, so that one tap is enough

#### Scenario: Add from the board
- **WHEN** the reader adds an answer on the board
- **THEN** the board hands it to the side panel, which opens the chat and adds it once however often the host delivers it
- **AND** when the side panel cannot be reached the answer is copied and the session opens, and the button says from then on that it copies
- **AND** an inbox read that began before the answer arrived neither clears nor changes it

#### Scenario: Edited after a failed hand-over
- **WHEN** the side panel could not add an answer of the board, and the reader edits it on the same open board and adds it again
- **THEN** the edited answer replaces the earlier text in the side panel, which never shows the earlier text as unsent
- **AND** words the reader typed in the side panel itself are kept, once if they equal the board's

#### Scenario: Another answer after a failed hand-over
- **WHEN** the side panel could not add an answer of the board, and the reader opens the board again and adds another answer for the same task
- **THEN** the new answer is added
- **AND** the first one stays in the side panel as an unsent answer

#### Scenario: Side panel without a chat
- **WHEN** the side panel is in its own window, which has no chat, and the board hands it an answer
- **THEN** nothing is added, a notice there says so and offers the answer to copy, and the row is marked

#### Scenario: Side panel tied to another session
- **WHEN** the side panel is still tied to one session after a reload of the app and the reader answers a request of another
- **THEN** the tie ends and the answer reaches the chat of the session that asked

#### Scenario: Reader stays on the board
- **WHEN** the board holds another unsent answer and the reader chooses to stay when the host asks
- **THEN** both texts stay, the pressed one is offered to add again, and one notice says that it is not in the chat
- **AND** the board and the side panel say the same of it, also when the host reports a failure of the hand-over or the other text is cleared meanwhile

#### Scenario: Chat not visible in time
- **WHEN** the host does not name the session as visible within five seconds, or refuses to open it
- **THEN** nothing is added to any chat, not even later, and the text stays in the field with a line that says so

### Requirement: Answering or opening never resolves an item

No action SHALL send a message, change a task, mark an item resolved or remove it, and the typed text MUST NOT be stored or passed to the service. An item SHALL leave only when a later report changes it.

#### Scenario: Request changed
- **WHEN** the main session reports new details for an item that holds typed text
- **THEN** the text stays, a line asks the reader to check it, and a press made before the new request was shown adds nothing

#### Scenario: Item left while typing
- **WHEN** a complete read no longer holds an item whose open field has text
- **THEN** its row stays in place, uncounted, says that it no longer waits, which is announced once, and offers the text to copy until the reader closes it
- **AND** focus on its field or button stays there
- **AND** when the answer stands in the map's details and the task itself leaves the plan, a notice offers the text to copy before the box goes

#### Scenario: After acting
- **WHEN** the reader has opened the session, or added or copied an answer, and no new report has arrived
- **THEN** the item is still listed and counted

### Requirement: Hide an item on this device until its reported state changes

An opened item SHALL offer Hide where device storage is supported. Hidden items SHALL not count or appear in the ordinary list on that device until their reported blocker details change. The expanded inbox itself SHALL state how many are hidden and allow showing and unhiding them, without a More-menu entry. Hiding MUST NOT modify reports or other devices.

#### Scenario: Hide and undo
- **WHEN** the reader hides an item
- **THEN** it leaves its applicable counts, one announcement explains the device hide, and Undo remains available

#### Scenario: Reported state changes
- **WHEN** the main session reports new blocker details for a hidden task
- **THEN** it returns automatically; an unrelated report does not unhide it

#### Scenario: Hidden items stay reachable
- **WHEN** only hidden items remain
- **THEN** the inbox on the board or rail remains reachable and its expanded list can show and unhide them without visiting Settings or plan More

#### Scenario: Device storage unsupported
- **WHEN** the host does not advertise device storage
- **THEN** Hide is not offered and no item is hidden

### Requirement: Automatic inbox continuation adds no polling

Continuation MAY run automatically within the existing per-window bounds, at most one window per existing refresh cycle and a fixed number per traversal. Refresh SHALL add no polling loop, per-task polling, inference or notification; the silent mark for new items on a closed panel's icon is not one.

#### Scenario: Refresh of an incomplete inbox
- **WHEN** a refresh runs while the inbox is incomplete
- **THEN** it starts no polling loop, per-task polling, notification or inference beyond the bounded continuation

### Requirement: A closed panel's icon marks new items silently

While the side panel is closed, its frame SHALL give the host, for the panel's icon, only the number of Needs you items new since the panel was last shown. This silent mark SHALL follow each settled reading made anyway, without another request, timer, permission or stored value. The first settled reading is the baseline; an unsettled or failed one MUST NOT change the mark. Items hidden on this device MUST NOT count. The board and Work Status MUST NOT write it.

#### Scenario: A plan newly asks
- **WHEN** the panel was shown and is closed, and a later settled reading holds two items it did not hold then
- **THEN** the host is given the number 2 once, with no sound, message or focus change
- **AND** new blocker details of an item seen before count as new, while an unrelated report of its plan does not

#### Scenario: Items leave
- **WHEN** one of the two marked items is resolved, archived or hidden on this device
- **THEN** the next settled reading lowers the number to 1, and no number remains when the last one leaves

#### Scenario: Panel shown again
- **WHEN** the panel is shown again, or its account or verified source changes
- **THEN** the mark is cleared and the next settled reading is the new baseline
- **AND** a change of account clears it at once, even if every read for the new account fails

#### Scenario: Nothing to compare with
- **WHEN** the panel has not been opened, or its list is not settled
- **THEN** no item is taken for new and no surface says that nothing waits

#### Scenario: Behind another tab
- **WHEN** the panel is only covered by another tab, which its frame cannot tell from being shown
- **THEN** it counts as shown and new items make no mark

#### Scenario: Observed waits
- **WHEN** only a wait that OpenChamber itself shows appears while the panel is closed
- **THEN** the mark does not change

### Requirement: Unreadable plans prove nothing gone for the icon's mark

For the mark, a reading with unreadable plans MAY add items but MUST NOT count as proof that an item it lacks is gone. Items seen before SHALL stay seen, in bounded memory, until a complete reading replaces them.

#### Scenario: Seen item of a plan that cannot be read for a while
- **WHEN** a plan with a seen item is unreadable in a reading while the panel is shown, and readable again after the panel is closed
- **THEN** its unchanged item makes no mark

#### Scenario: Marked item missing from a reading with unreadable plans
- **WHEN** more plans are unreadable than when the marked item was last read
- **THEN** the mark keeps counting it, because its plan may be one of them
- **AND** when no more plans are unreadable than then, it is taken as answered and no longer counts

#### Scenario: Long list with an unreadable plan
- **WHEN** the list is read in several windows, one plan is unreadable, and a continuation or recheck ends with a new item or without a marked one
- **THEN** the mark changes then, with no further request or timer

### Requirement: Board attention is global and rail attention is session-first

The board top-bar count SHALL cover all eligible items in the verified source regardless of search, filters, archive mode or selection. Its list SHALL open on All plans and offer This plan when selected. The rail and Work Status SHALL retain current-session scope including contributed plans, with explicit widening on the rail. The list MUST NOT change the selected plan or session, or lose an explicit scope on repaint within the same reading.

#### Scenario: Read across the board
- **WHEN** two eligible visible items belong to different plans and only one of those plans is displayed
- **THEN** the top count includes both; opening it shows the list on All plans with plan names
- **AND** choosing This plan narrows the list, not the top count; there is no second inbox under the board plan

#### Scenario: No selected plan
- **WHEN** a board search or Archived view has no selected plan
- **THEN** the same top entry still gives access to the source-wide inbox, without implying hidden or filtered-out rows are absent from the source

#### Scenario: Session scope
- **WHEN** the rail's session has no waiting item but other plans do
- **THEN** its quiet link offers the other plans without widening automatically; a positive session count of uncertain coverage carries a plus
