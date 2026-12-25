# UX guidelines – coreslopper

<!--
  The yardstick, not the method. The method is `.claude/skills/ux-design/SKILL.md`.
  Every guideline is a rule someone can point at, with the date and the reason it was decided.
  `ux-designer` maintains this file; the user approves a guideline before it is written here.
  A prototype verdict that becomes a recurring rule lands here as a G-number; the prototype itself stays on
  its throwaway branch (`docs/prototypes/<slug>/`).

  Format:
  ## G1 – <short rule>
  <One or two sentences, in the voice of a rule.> (YYYY-MM-DD – reason)
-->

## Devices and context

## G1 – Desktop only, designed at 1440 px
The board is built for a desktop window 1440 px wide; nothing needs horizontal scrolling down to 1280 px, and there is no mobile layout. (2026-11-27 – the board is a production workbench used at a desk; prototype `prototype/board-redesign`, feature `board-redesign`)

## Language

UI language: en. [OPEN] Which terms appear, and which pages are in another language?

## The states every screen needs

[OPEN] Empty, full, rejected, no permission – how does each one look and what does it say?

## G6 – Empty states name the cause and offer the way out
A list with nothing yet says so and links the action that creates the first item ("Noch keine Projekte" + "+ Neu"); a filter with no match says "Kein Projekt passt zu diesen Filtern" and offers "Filter zurücksetzen". (2026-11-27 – an empty list and an over-filtered list need different next steps; prototype `prototype/board-redesign`)

## Layout

## G2 – The main area uses the full window width
Grids, tables, players and the contact sheet grow with the window; running text (documents, guide, wizard forms) stays at about 80 characters per line. (2026-11-27 – wide data needs the space, long lines of prose are hard to read; prototype `prototype/board-redesign`)

## Navigation

## G3 – A top bar with fixed entries, no projects in it
Navigation is a bar across the top with fixed entries only, in two groups: work (Production, Projects, Release calendar) and library (Characters, Sets, Sounds). "+ New" is the one primary button; Guide and Refresh are set apart. Projects never appear as navigation entries. (2026-11-27 – a bar that does not grow with the data stays learnable; prototype verdict nav A, ADR 0058 proposed)

## Patterns

## G10 – Everything that creates something starts at + New
Every new item – a music video, series, episode, meme, or a library character, set or sound – is created through a wizard reached from + New (`#/new`), whose chooser groups Production (video, series, episode, meme) and Library (character, set, sound). A list has a "+ Neu" button that opens its wizard directly, never an inline creation form. Importing characters or sets from a production is a path inside the character/set wizard. Wizards create the item in their first step and stay resumable by address (`#/new/<kind>/<id>`); the last step leads to the new item. (2026-11-28 – one place and one pattern for creating anything; feature `asset-library`)

## G4 – Many records are a dense, sortable table
A list of many records (the project list) is a dense table, sortable by clicking its column headers, newest activity first by default; cards are used only where the item is visual (e.g. contact sheet shots). (2026-11-27 – a table scans and compares faster than cards; prototype verdict list A)

Amended 2026-11-28 (feature `asset-library`): the library lists (Characters, Sets, Sounds) are dense, sortable tables too, like the project list. For visual items (characters, sets) the row carries a small cover thumbnail (about 48 px) instead of switching to cards. Cards stay only for items whose image is the content being judged (e.g. contact-sheet shots). (2026-11-28 – one list pattern across the board is easier to learn; a thumbnail is enough to recognise a character or set; the detail page shows the large images)

## G5 – List state lives in the address hash
A list's search, filters and grouping live in the address hash (e.g. `#/projects?series=x&group=series`), so refresh, back and links keep them. (2026-11-27 – the view survives refresh and can be shared; prototype `prototype/board-redesign`)

## G7 – Grouping is opt-in
Grouping is a switch that is off by default. A grouped series shows its planned episodes only while no search and no state filter is active. (2026-11-27 – a flat list is the common case; planned episodes would otherwise hide real matches; prototype `prototype/board-redesign`)

## G9 – The board never refreshes by itself
The user refreshes; the board does not poll or reload on its own. (2026-11-27 – already decided in ADR 0049; recorded so no screen adds auto-refresh)

Amended 2026-11-28 (feature `vast-gpu`): an action the user started may show its own progress live as the answer to that click until it ends (e.g. renting a GPU: rented, booting, ready, or the error). This is not background polling; everything else on the page still changes only on Refresh. (2026-11-28 – renting takes minutes and the user must see that it works and when it is ready)

Replaced 2026-12-13 by G12 (feature `a2ui-board`): the board now updates live. The text above stays as history.

## G11 – Workspace-wide machine state is a chip in the top bar
State that concerns the whole workspace and costs money while it runs (the rented vast GPU) is a status chip at the right of the top bar next to Refresh, not a navigation entry (G3 stays). The chip reads `vast GPU: off`, `vast GPU: starting…`, `vast GPU: ready · $1.23/h · 0:42 · $0.86` (hourly price, running time, cost so far) or `vast GPU: stopping…`. A click opens a panel with the details (GPU, price, running time, cost so far, idle time left) and the one action, Rent GPU or Shut down. Shut down asks for confirmation when vast items are generating or pending. A page that needs the GPU (the production page of a project whose video provider is vast, when no GPU is ready) shows a notice with its own Rent GPU button. (2026-11-28 – a running cost must stay visible from every page without becoming navigation; feature `vast-gpu`)

Rejection texts for Rent GPU (UI language English), worded exactly:
- "VAST_API_KEY is missing in .env."
- "No <GPU> under $<cap>/h. Cheapest now: $<price>/h. Raise VAST_MAX_PRICE_PER_HOUR or try later."
- vast.ai's own message plus "Top up your vast.ai credit." when the credit is too low.
- "The GPU did not become ready within 20 min and was shut down; cost so far $<x>."

While a GPU rental is active, Rent GPU is not offered. (2026-11-28 – each rejection names its cause and the way out; feature `vast-gpu`)

Amended 2026-12-13 (feature `a2ui-board`): a second chip, **Agent**, sits beside the vast GPU chip. It reads `Agent: idle`, `Agent: 1 session`, `Agent: 2 sessions · 3 waiting` or `Agent: 3 waiting`; "waiting" counts the open board questions and the waiting permission requests of all projects. A click opens a panel that lists the live sessions and what waits, per project, each a link to that project's agent panel. The chip is not shown when hosted sessions are off and nothing waits. (2026-12-13 – what waits for the user must be visible from every page without becoming navigation; G3 stays)

Amended 2026-12-25 (the user removed the chat, ADR 0081): the board hosts no session, so the chip only counts open board questions, `Agent: 3 waiting`, and is not shown while none waits.

## G12 – The board updates live and never redraws under the user's hands
The board reloads what it shows when the files behind it change: a finished stage, a new board question, a session's messages. The page does not poll; the server pushes. A view is never redrawn while the user types in one of its fields, has a form or dialog open, or while a video or sound in it plays; it then shows the notice "New data · Refresh" and reloads on that click or when the user is done. When the live channel is lost the top bar says "Live updates paused · reconnecting…", Refresh keeps working, and the page reconnects by itself. The Refresh button stays. (2026-12-13 – the user wants to see an agent work live; what G9 protected stays: nothing jumps away while typing or watching; feature `a2ui-board`, ADR 0069 accepted)

## G13 – The agent panel sits beside a project's views
Every project and series page has a collapsible agent panel at the right edge, about 420 px wide at the design size (G1); whether it is open is kept per browser. From top to bottom: **Waiting for you** (the open board questions as their surfaces, oldest first, and the waiting permission requests), the conversation of the hosted session, and the message input with Start session, Stop and End session. A project's history – agent reports in full width (G2), answered and dismissed questions, past sessions – is its **Agent** tab, not the panel. (2026-12-13 – the user looks at stills and renders while talking to the agent; a separate chat page would split them; feature `a2ui-board`)

Amended 2026-12-25 (the user removed the chat, ADR 0081): the panel holds **Waiting for you** and the line that a session works on the project in a terminal; it has no conversation, message input or session buttons, and the tab lists no past sessions.

## G14 – Every agent action offers both ways
Where the board names a project's next step, it offers "Start in board" and the command to copy into a terminal side by side; there is no global mode switch. With hosted sessions switched off (`board.agent: false`) or without an installed Claude Code, only the command is shown. While a session is live on the project, the start is replaced by "A session is running in the board (since <time>)" or "A session is active in the terminal (last active <n> min ago)". (2026-12-13 – the user decides per step, and a creator without Claude Code keeps the old way; feature `a2ui-board`)

Amended 2026-12-25 (the user removed the chat, ADR 0081): the board offers only the command to copy, with "A session is active in the terminal (last active <n> min ago)" beside it while one works on the project.

## G15 – A question on the board is the agent's surface in the board's frame
A board question is a card with its title, "asked <n> min ago · terminal session" or "· board session", the surface, and the board's own "Dismiss". The surface's buttons are its answers; an action with an unmet required input is disabled and says which input is missing. An answered question reads "Answered <time>: <action label>" and has no buttons. A question the board cannot show reads "This question cannot be shown: <reason>" and offers only Dismiss. Media in a surface use the board's players and open large on a click, like stills elsewhere. (2026-12-13 – the agent decides the content; the board keeps the frame and the way out the same for every question; feature `a2ui-board`)

## Look

## G8 – Visual direction "Werkstatt", light or dark by system
The look is neutral and calm with the system font and restrained accents; light or dark follows the system setting. (2026-11-27 – a workbench should stay out of the way of the media being reviewed; prototype verdict look A)
