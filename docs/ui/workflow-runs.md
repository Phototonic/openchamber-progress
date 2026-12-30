# Workflow runs

The rail and the board show the native OpenChamber workflow runs of one session, and open a run in OpenChamber's Workflows panel. Work Status has none. The read itself is in [project knowledge and workflow runs](../ui.md#project-knowledge-and-workflow-runs), the grant in [host permissions](../contracts.md#host-permissions).

## Scope

- **One exact session.** Rail: the selected session, also without a reported plan. The runs stay away while the rail shows a plan that another session or setup leads, reads a plan by its own address (a mention or a chat card) or still checks a clicked session. Board: the coordinator of the selected plan, verified source only, not in Insights, OpenSpec or Plans & to-dos. A run belongs only to the session that started it, so a child session has none.
- **Nothing to show, nothing painted.** No runs, workflows switched off, a refused or unsupported read, an unknown session, a failed first read and loading all leave the view as it was, without a message.
- Changing the session drops the runs at once and ignores late replies. A session that the host did not know is asked again when the host lists it. A failed read is asked again when the frame becomes visible. The frame repaints only when a run, its marks or an opening can look different.
- A run that waits for you is in the [Needs you](needs-you.md#waits-openchamber-shows) list and count. Apart from that, runs change no task, count, plan state, badge, handoff or stored record, and nothing about them reaches the service. A completed run accepts nothing. Phases are not dependencies and never appear on the map.

## What a row says

- **State** is what OpenChamber shows, not proof that something works. After a restart a run and its agents can stay Running with nothing behind them, so nothing moves, no word says "live" or "still", and the explanation beside the list says it.
- **Waiting for you** covers Needs your approval and Needs your answer. Both stand out on their cards. The closed entry or line says what runs, else quietly that a run waits, else how the last one ended: the one call for attention is Needs you.
- **Phase** has a number only when its name occurs once in a list of 2 to 99 phases; the host cuts longer lists. A completed run has no phase.
- **Attempt** appears from the second one. A resumed run is the same row. Its agents are counted once, and it says "resumed" with the time of that attempt.
- **Order.** Runs that wait for you, then running ones, then the one that ended last; newest first in each group. A fold holds the rest.
- **Limits.** A list with entries missing says how many of how many. One the host does not vouch for says that some may be missing, or that it may be out of date. Entry counts then have a plus.
- Names, descriptions and phases are written by agents: literal text, isolated from the text direction around them.

## Sub-agents

A run's agent and a sub-agent card are joined only by the exact session ID, never by a title. When a run has an agent that the sub-agent list shows, its agent count becomes a button to that list, and the card names the workflow with a button back. The agent is not listed a second time. An agent without a shown card is only counted.

## Opening a run

**Open** asks OpenChamber once at a time. A refusal gives one short reason under that run and is announced, here and in Needs you; it goes with the next press or another session. When the reason is where the reader is, **Open session** is offered beside it: always on the board, which can cover the chat, and on the rail only while it shows a session other than the chat's. What OpenChamber refuses is in [compatibility](../compatibility.md#project-knowledge-and-workflow-runs).
