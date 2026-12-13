---
id: ST-162
title: The agent panel shows what waits for the user
type: task
ui: true
priority: must
size: null
risk: null
depends_on: [ST-159, ST-160]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: ready-for-human-review
---
## Task
Build the read model `RM-WaitingForUser` on the board: the **agent panel** of a project's and a series' views with
its part **Waiting for you**, the renderer that draws a surface, and the **Agent** chip in the top bar (ADR 0069,
proposed; user, 2026-12-13, Q3, Q15, Q18, Q19). `ui: true`; G1, G11 (amended), G13, G15.

- **Entry.** The panel is at the right edge of every project and series view, about 420 px wide, collapsible; whether
  it is open is kept in the browser. The chip `Agent: <n> waiting` in the top bar opens a list of what waits per
  project, each a link to that project with the panel open. The chip is not shown while nothing waits (the session
  part of the chip is ST-168).
- **The one job.** Show every open board question of this project as its surface, oldest first, so the user can
  answer it (ST-163) or dismiss it (ST-164). This story shows; it sends nothing.
- **A question card** (G15): the title, "asked <n> min ago · terminal session" or "· board session", the surface,
  and Dismiss.
- **The renderer** is a static module of the board (no build step, the page's content security policy unchanged). It
  draws every component of the surface catalog (ST-159) from a `createSurface` and its updates, binds inputs to the
  surface's data in the page, and disables a Button while a `required` check of its surface fails, naming the input.
  An `Image`, `Video`, `AudioPlayer` and every candidate of a `CandidatePicker` use the board's file routes and
  players; a click on an image opens it large. A `ShotRef` links to the shot on the contact sheet.
- **Empty.** "Nothing is waiting for you. An agent asks here when you need to look or listen."
- **Full.** More than 5 open questions in one project: the oldest 5 and "Show all (<n>)".
- **Unreadable.** A question file the board cannot read or whose surface is no longer valid is a card "This question
  cannot be shown: <reason>" with Dismiss only.
- **Language.** English and German like the board's other texts; the surface's own texts are the agent's and are
  shown as written.
- The view changes on Refresh until ST-166 adds live updates.
- `docs/board.md` and both board guides get a section on the agent panel.

## Acceptance Criteria

Scenario: An open question is shown as its surface in the project's agent panel
  Given the open board question "s012-still" of "demo-song", asked 2 minutes ago by a terminal session, with a candidate picker over three stills and the action "Use this still"
  When the user opens the project "demo-song" on the board
  Then the agent panel shows under "Waiting for you" a card titled "Shot 12: which still?" with "asked 2 min ago · terminal session", the three stills with their labels, the button "Use this still" and "Dismiss"
  And the button "Use this still" is disabled until a still is chosen

Scenario: A project with nothing open says so
  Given the project "demo-song" with one answered board question and no open one
  When the user opens the project "demo-song" on the board
  Then the agent panel reads "Nothing is waiting for you. An agent asks here when you need to look or listen."
  And the top bar shows no Agent chip

Scenario: A question the board cannot show offers only Dismiss
  Given the project "demo-song" whose file "review/questions/s013-still.json" is not valid JSON
  When the user opens the project "demo-song" on the board
  Then the agent panel shows a card that starts with "This question cannot be shown:" and offers "Dismiss" and no other action

Scenario: The Agent chip counts what waits in every project
  Given two open board questions in "demo-song" and one in "demo-meme"
  When the user opens any view of the board
  Then the top bar shows the chip "Agent: 3 waiting"
  And a click on it lists "demo-song" with 2 and "demo-meme" with 1, each linking to that project's agent panel

## Out of Scope
- Answering and dismissing (ST-163, ST-164); live updates (ST-166)
- The conversation, the message input and the session part of the chip (ST-168, ST-169)
- The project's Agent tab with answered questions and reports (ST-176)
