---
paths:
  - "packages/cli/src/release-board.ts"
  - "packages/cli/src/board/index.html"
  - "packages/cli/src/board/app.js"
  - "packages/cli/src/board/lib.js"
  - "packages/cli/src/board/board.css"
  - "tests/board-shell-characterization.test.ts"
  - "docs/board.md"
---

# Board shell (BC-Board)

> Concept slice across the board's server (`release-board.ts`), the `board` command and the page's shell modules.
> Adopted 2026-11-22. Decided by recommendation plus four answers from the user. The model is in
> `docs/domain/events.yaml` (`BC-Board`, no aggregate), the decisions in ADR 0049 (proposed, amends 0030), and gaps
> G-207–G-218 in `docs/domain/gap-register.md`.

## Purpose

The board is the workspace's local page. Its shell hosts the board views of the other contexts behind one
navigation:
- it starts the server (`board`, alias `release-board`; `--host`, `--port`, `--watch`);
- it routes requests and addresses, and serves the page and the whitelisted files;
- it guards every write and chooses the language.

It owns no state. Every write goes to the module of the context that owns it.

## Key terms

Board, Board View, Board Navigation, Write Guard, Activity. All are in `docs/glossary.md`. "Release board" is the
release view only. "Page", "screen" and "sidebar" are not terms; "tab" is only the switch between a project's views.

## As-is boundary

- `boardHandler` (`packages/cli/src/release-board.ts`) is one request handler, kept apart from `startBoard` so tests
  call it directly. The order is:
  - `trustedWrite` for every request that is not a GET;
  - the page (`/`, `/board/<lower-case>.js|css`) and the guide view's docs (`/docs/…`);
  - the live stream `GET /api/events` (`board-live.ts`, loopback `Host` required);
  - production and activity, review, the library, the wizard, the files, the channel, then the release routes,
    the calendar, `/calendar.ics` and `/media`;
  - 404 for anything else.
- Hosted agent sessions (ADR 0069, ADR 0070, `agent-host.ts`, ST-168): `POST /api/agent/(projects|series)/<slug>/sessions` starts the installed Claude Code only from a loopback connection (`loopbackPeer`), and the `/api/agent*` reads need a loopback `Host` (`trustedRead`). `POST …/messages` (ST-169) sends the user's message from the loopback too. `POST …/stop` (ST-170) interrupts the running turn, likewise. `POST …/end` (ST-171) ends the session, likewise (during a running turn only with `{ confirmed: true }`); `POST …/permissions/<request>/decide` (ST-172) answers Claude Code's `can_use_tool` request with allow once, always allow (only the suggested `addRules`) or deny with a note, likewise; the board checks its sessions every minute (`checkSessions`) and ends one idle for 60 minutes. Claims and conversations live in `.cache/agent-sessions/`; the live channel announces the claim as the kind `session` and the conversation as `conversation`, which the page draws in place (`refreshConversation`), never under the message input. The board command ends the sessions on SIGINT and SIGTERM (`startBoard`'s `stop`).
- Errors: a `ValidationError` is 400, anything else 500, both as `{ error }` with the message.
- File serving goes through `serveMedia`: `nosniff`, a sandboxing CSP, and single byte ranges.
  - Whitelists: `PROJECT_FILES`, `SERIES_FILES`, `PAGE_FILE`, `DOC_FILE` (the guide view's top-level docs and
    `docs/assets/` images).
  - `/media` checks only that the path stays inside the release folder.
- Two sets of projects. `projectDirs`/`seriesDirs` (every project and series) serve production, review, files and
  the wizard. `releaseProjectDirs` (a release folder or a calendar, in `release-facts.ts`) serves the release routes
  and `/media`, and the autopilot reads it too.
- The page (`packages/cli/src/board/`) is static ES modules with no build step:
  - `app.js` holds the hash routes, the user's refresh and the live reload (`live.js`, one server-sent event stream, no poll, ADR 0069); `nav.js` the board navigation, a
    bar across the top with fixed entries only (ADR 0058), and `viewBusy`; `projects.js` the project list;
  - `markdown.js` renders the markdown subset of the docs and the project documents as DOM nodes, never as HTML;
    `guide.js` shows a page of the workspace's `docs/` with it, and `production.js` a project document
    (`#/p/<slug>/doc/<path>`);
  - `lib.js` holds the DOM helper, `api`/`post`/`upload`, the waiting feedback (`loading` for a view, wrapped once
    in `app.js` `route`; `pending` for every button or form that sends a request), the string tables
    (`addStrings`/`t`/`setLang`), dates, and a project's tabs;
  - each view registers its own strings.

## Boundaries

- The shell never writes a workspace file itself. A new write goes into the owning context's module and is reached
  through a route, behind the write guard.
- Every new route that is not a GET passes `trustedWrite`. Uploads use `/api/upload/…` with a raw
  `application/octet-stream` body.
- Never serve `project.yaml`, `state.json`, a dot file or a path outside its folder. A served file never runs a script.
- The board listens on the loopback. `--host 0.0.0.0` is for the container only, whose port is published on the
  loopback.
- The release view speaks the project's language and every other view the browser's. Do not add a third language.
- The views (`production.js`, `review.js`, `release.js`, `wizard.js`, `characters.js`) and their server modules
  belong to their own slices (`.claude/rules/pipeline.md`, `review.md`, `release.md`, `publish.md`, `character.md`).

## Typical pitfalls

- Do not bring back a poll or a timer that redraws a view: the board announces changes over `GET /api/events`
  (`board-live.ts`) and the page reloads what it shows. A refresh and a live update keep a view with a playing video or
  a field marked `data-edited` (`nav.js` `viewBusy`, `liveBusy`).
- Reads answer any `Host`, so a rebinding page can read unreleased renders (G-209, medium). Writes are guarded.
- `/media` serves dot files (G-210).
- A malformed JSON body is a 400 (`body()`, ST-168); a broken `%` escape in the address is a 500, an unknown slug a 400 (G-211). `--watch` is checked after the server listens.
- `serveMedia`'s read stream has no error handler, and a reversed range is a 416 (G-212).
- The refresh queue runs one refresh per change (G-213).
- Routes are half inline, half delegated, and the file is named `release-board` (G-214).
- The page carries its own CSP (`PAGE_CSP`, ST-166), so a new origin the page talks to needs it widened. Server errors are English only (G-216).
- A route placed after the 404 fallthrough never answers. A new page file must match `PAGE_FILE`.

## Read next

- `docs/glossary.md` (the board terms), `docs/adr/0030-board-as-hub.md`, `docs/adr/0031-watchdog-and-board-container.md`,
  `docs/adr/0049-board-shell.md`
- `docs/board.md`; `tests/board-production.test.ts`, `tests/release-autopilot.test.ts` (the write guard),
  `tests/board-shell-characterization.test.ts`
