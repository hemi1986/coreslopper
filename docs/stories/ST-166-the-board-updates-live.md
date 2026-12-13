---
id: ST-166
title: The board updates live
type: task
ui: true
priority: should
size: null
risk: null
depends_on: [ST-162]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: ready-for-human-review
---
## Task
Build `POL-AnnounceBoardChanges`: the board tells its open pages what changed, and they reload what they show (ADR
0069, proposed, which replaces "the user refreshes the board" of ADR 0049; user, 2026-12-13, Q8, Q21; HS-285).
`ui: true`; G12 replaces G9.

- **One live channel.** The page opens one server-sent event stream to the board; the page never polls. The stream
  is a read: it needs a loopback `Host` like every request (ADR 0049), and the page's content security policy allows
  it for the board's own origin only.
- **What is announced.** A change of a project's or series' pipeline state, generation queue, review files (notes,
  rounds, questions, reports) or renders. An event names the kind and the project, nothing else; the page fetches
  through the routes it already uses.
- **How the server notices.** It watches those files and, because file events do not arrive on every mount (a
  Windows drive under WSL, a bind mount of the board container), also compares their change times at least every
  2 seconds. Several changes within 500 ms are one event.
- **Never under the user's hands** (G12). A view with a field the user typed in, an open form or dialog, or a playing
  video or sound is not redrawn; it shows the notice "New data · Refresh" and reloads on that click or once the user
  is done. What the user typed into a board question's inputs survives a reload of the list.
- **Lost channel.** The top bar reads "Live updates paused · reconnecting…"; Refresh keeps working; the page
  reconnects by itself, at first after 1 second and then at most every 10 seconds, and reloads once it is back.
- **Refresh stays** in the navigation and does what it does today.
- Update what says otherwise: the **Board** entry of `docs/glossary.md` ("refreshes it by hand"), `docs/board.md`,
  both board guides, `docs/engineering/conventions.md`, and `CMD-RefreshBoard`'s as-is note in
  `docs/domain/events.yaml`.

## Acceptance Criteria

Scenario: A new question appears without a click
  Given the user has the project "demo-song" open on the board with nothing waiting
  When an agent session asks the board question "s012-still" for "demo-song"
  Then the agent panel shows the question's card within 2 seconds, without a click
  And the top bar shows the chip "Agent: 1 waiting"

Scenario: A view the user is typing in is not redrawn
  Given the user has typed "warmer light" into the note field of the open board question "s012-still"
  When an agent session asks a second board question for the same project
  Then the panel is not redrawn and shows the notice "New data · Refresh"
  And after a click on the notice both questions are shown and the note field still reads "warmer light"

Scenario: A lost live channel is named and comes back by itself
  Given the user has the production view open
  When the board's server stops and starts again 20 seconds later
  Then the top bar reads "Live updates paused · reconnecting…" while the server is down
  And within 10 seconds of the restart the text is gone and the view is reloaded

Scenario: A stage finished in a terminal shows on the production view
  Given the user has the production view open and the stage "storyboard" of "demo-song" is running
  When a terminal session completes the stage
  Then the production view shows the stage as done within 3 seconds, without a click

## Out of Scope
- Desktop or push notifications; a sound when a question arrives
- Streaming an agent's text (ST-169 uses the same channel)
- Polling for clients without server-sent events
