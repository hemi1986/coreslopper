---
id: ST-089
title: The agent finds openly licensed images and sounds on Openverse and credits them
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:motion-toolkit]
feature: motion-toolkit
status: in-progress
sources: [https://api.openverse.org/v1/, https://github.com/WordPress/openverse]
---

## Task
Feature `motion-toolkit`, decided by the user on 2026-11-29: the agent may search Openverse on its own, for images
and audio, during the pipeline. It takes only licences that allow commercial use and changes, and the credits reach
the release without anyone writing them.

**Commands.**
- `openverse search <query> --type image|audio [--limit n] [--aspect wide|tall|square]`: queries the public
  Openverse API (`/v1/images/`, `/v1/audio/`) with the licence filter fixed to `cc0, pdm, by, by-sa`. It never
  returns NC or ND media. It prints one JSON line per result: id, title, creator, licence and version, landing
  page, file URL, size or duration, attribution text.
- `openverse fetch <project> <id> --type image|audio --as <name>`:
  - An image goes to `projects/<slug>/assets/openverse/<name>.<ext>` with a provenance sidecar `<name>.source.yaml`:
    `source: openverse`, id, landing URL, creator, licence, licence URL, `credit` (Openverse's attribution text) and
    retrieval date.
  - An audio file goes into the sound library through `sound add` with `licence`, `source` (the landing URL) and
    `credit` filled in. The existing release check and credits for library sounds then apply unchanged.
  - The command refuses an id whose licence is outside the filter, and a name that already exists.
- Without credentials, the API's anonymous rate limit applies. With `OPENVERSE_CLIENT_ID` and
  `OPENVERSE_CLIENT_SECRET` (in `.env.example`, optional), the command gets a token and uses the higher limit.
  A rate-limit answer is reported with the wait time, never retried in a loop.

**Credits.** The release's credits (`credits` of the platform texts, beside the library sound credits) carry the
`credit` of every Openverse image that the storyboard uses: a shot's or layer's `asset`, or a motion component's
`motion.props.src`. An image used only as a look reference is not credited. It stays recorded in its sidecar. A
used file with a sidecar but without `credit`, for example CC BY, is flagged by the release check like a library
sound with `licence=unknown`.

**How the agents use it.**
- `style-bible`: when the user gave no look reference for a set or mood, search images and add up to three to
  `look.references`, each with its sidecar.
- `footage` and mixed shots: a still photo of a real place or object (city skyline, texture, sky) comes from
  Openverse before it is generated. Check the image size against the format, at least the short side of the
  master.
- Memes and sound cues: search audio for an SFX or sting the sound library lacks, fetch it into the library, then
  use it as usual.
- Every skill that uses it says: never a person's face as footage, never a logo or brand, and check the landing
  page title for obvious mislabelling before using a file.

## Acceptance Criteria
- [ ] `openverse search "neon city" --type image` against a recorded API response prints results with licence and
      attribution. The request URL carries the licence filter; tests use no network.
- [ ] `openverse fetch` of an image writes the file and a sidecar that validates. Fetching a result with an NC
      licence is refused with the licence in the message.
- [ ] `openverse fetch` of audio creates a library sound whose `licence`, `source` and `credit` are set.
      `sound check` is green for it.
- [ ] A project whose storyboard uses a fetched CC BY image has that image's attribution in its release credits. A
      look-reference-only image adds none.
- [ ] `style-bible`, `footage`, `new-meme` and the sound-cue docs describe the use (load `writing-for-agents`
      first). `docs/providers.md` documents the commands and the two optional variables.

## Out of Scope
- A board view for Openverse search (the board's sound wizard keeps taking files by hand)
- Other media sources (Freesound directly, Unsplash, Pexels)
- Credits for look references in the platform texts

## Open Questions
- none
