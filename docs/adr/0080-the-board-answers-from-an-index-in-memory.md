---
status: accepted
date: 2026-12-25
---

# The board answers from an index in memory; the files stay the only truth

Accepted – 2026-12-25, by the user. Extends [ADR 0030](0030-board-as-hub.md) and
[ADR 0069](0069-board-hosts-agent-sessions-and-surfaces.md).

## Context

The board read and parsed every project on every request. In a workspace with 44 productions the overview took 2.3 s,
the project list's release data 4 to 5 s and the calendar 3.6 s, and Node's one thread kept every other request
waiting meanwhile. In that workspace `assets/` and `renders/` are linked to a Windows drive (`media-link`): each file
access there takes 1 to 2 ms through WSL's 9p mount, against microseconds on the local disk. The live channel
compared the change times of these folders every second. The contact sheet loaded keyframes as PNGs of about 2 MB.

## Decision

1. **The lists come from an index in memory.** What the overview, the project list and the calendar show of a project
   is kept until one of its files changes: name, change time and size of the files that feed it, of its series' canon,
   and of the workspace's `config/`. A project's own page is still read from its files on every request.
2. **No request waits for a slow mount.** Folders on 9p, NFS, SMB, FUSE and vboxsf answer with their last known state
   and are read again in the background: every 2 seconds for a project that changed or was opened in the last
   10 minutes, about once a minute otherwise. **Refresh** and the board's own writes do wait. Folders on a local disk
   are read on every request.
3. **Lists show previews.** `?w=480` (or 960) on a file route answers a WebP kept in `.cache/thumbs/`; without ffmpeg
   the picture itself is served.

## Considered options

- **SQLite as the store.** Agents, the CLI and the user write the files directly, so a database would be a second
  truth to keep in step. As a mere cache it gains nothing over memory at this size. It becomes worth another look for
  full-text search or statistics over all productions.
- **An object store.** The files are local and would be as large there.
- **File watchers only.** They do not fire on the slow mounts, which are the ones that need it.

## Consequences

- A change made outside the board on a slow mount, in a project at rest, shows after about a minute, or at once with
  **Refresh**. This relaxes the 2 seconds of the live channel (ST-166) for these folders only.
- A list that starts to read another file must have its folder in `board-index.ts`; else a change of it shows after
  10 minutes at the latest.
- The first request after a start builds the index; the board begins with it when it starts.
