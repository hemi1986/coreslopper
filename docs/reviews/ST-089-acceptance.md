# Acceptance – ST-089: The agent finds openly licensed images and sounds on Openverse and credits them
Date: 2026-11-29 · Tests run: `npx vitest run tests/openverse.test.ts` → 14 passed, 0 failed, 0 skipped (ffmpeg is present, so the audio test ran); `npm run typecheck` green; story linter green · Preview: none

Type `task`: the checklist items are the acceptance criteria. Traceability check: 0/0 scenarios, OK.

## Scenarios (checklist)
| Item | Test (file) | Really checked? | Result |
|---|---|---|---|
| 1. `search "neon city" --type image` prints results with licence and attribution; request carries the licence filter; no network | `openverse search > prints results…` (tests/openverse.test.ts) | Yes. A fake fetch records the request. It asserts path, `q`, `license=cc0,pdm,by,by-sa`, `aspect_ratio` and `page_size`. It asserts literal licence, creator, URLs, size and attribution. An NC result in the response is dropped. Rate limit (429 with wait time, one request, no retry), token flow and bad-argument tests are extra. | OK |
| 2. Image fetch writes file and a sidecar that validates; NC licence refused with the licence in the message | `fetch > writes the image and a sidecar…`, `refuses an NC licence…`, `refuses a broken sidecar…` | Yes. File bytes, the sidecar against the schema and literal fields (licence URL, credit, retrieval date with a fixed clock) are asserted. `validateChangedFile` is called. The NC refusal contains `CC BY-NC 2.0` and writes no file. A name that exists is refused with no further request. | OK |
| 3. Audio fetch creates a library sound with licence, source and credit; `sound check` green | `fetch > creates a library sound…` | Yes. A real ffmpeg tone goes through `addLibrarySound` (`sound add`). It asserts licence, source (landing URL), credit and `use_when`, and `checkSoundLibrary` has no issues. `--use-when` required before download is also tested. | OK |
| 4. A used CC BY image's attribution is in the release credits; a look-reference-only image adds none | `Openverse credits in the release > puts a used CC BY image's attribution…`, `flags a used CC BY image without its credit…`, plus sound-cue, media-path and YouTube-description tests | Yes. It goes through `buildRelease`. The CC BY image is used via `motion.props.src` and a CC0 image is only in `look.references`. The YouTube text contains the first attribution and not the second. A missing credit gives the literal TODO line. | OK |
| 5. Skill and provider docs | none (docs) | Evidence found. `workspace/.claude/skills/style-bible`, `footage` and `new-meme` have sections, each with the face, logo and landing-page rules. `docs/sound-library.md` and `.de.md` (the sound-cue docs) were updated. `docs/providers.md` has the commands and both variables. `.env.example` lists both optional variables. `workspace/AGENTS.md` has the command rows. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from message catalogs | CLI messages in English, same style as neighbouring commands | n/a | OK |
| No personal data in logs | Yes | Credentials are only read from env and sent as a bearer token. No log or error echoes them. Error bodies are cut to 300 characters. | OK |
| Journal entry | Not a domain command; no journal for `sound add` equivalents | n/a | n/a |
| Schema regenerated | Yes | `schema/openverse-source.schema.json` and `generate-schema.ts` changed | OK |
| Validation hook | Yes | `validate-file` and the workspace hook cover the sidecar (tested) | OK |
| Typecheck | Yes | green | OK |
| Docs and runtime classification | Yes | docs updated, `.env.example` updated | OK |
| UX design size / list performance | No (CLI only) | n/a | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Hostile or malformed input: `--as` with a path (`../x`), uppercase or spaces; a non-id string such as `../` | Handled. `NAME` regex and the id regex `^[A-Za-z0-9-]+$` reject them (`ValidationError`, not a crash). No merge blocker. | none |
| Same name with other case or extension | Handled. `--as` is lower-case only, and the name check covers any extension and the sidecar. | none |
| Licence code in another case (`BY-NC`, `By`) | Handled. `openverseLicenceAllowed` lower-cases and trims. | none |
| Download size: a very large file is read fully into memory with a 30 s timeout. The URL comes from the API response. | No rule. | question: should there be a size cap or a content-type check (image or audio)? |
| Fetched bytes are not checked to be an image. Only the extension is checked against the API's `filetype`. | No rule. | question |
| An API 200 with a JSON `null` body gives a TypeError in `search` (`body.results`). The input comes from Openverse, not a client. | No client-sendable input. | question (minor hardening) |
| A used image without a sidecar (hand-placed) gets no credit and no flag. | The story only covers files with a sidecar. | question |
| Audio fetch under a CC BY-SA licence: the credit is carried, but the ShareAlike effect on the video is not mentioned. | Story filter explicitly allows `by-sa`. | question |
| Library sound id taken: refused before download (checked in code). Not tested separately. | Story: "a name that already exists" refused. | minor: add a test for the audio name-taken case |
| Concurrent fetch of the same name: the `wx` write flag makes the second one fail. | none | none |

## Findings
- Blocker: 0
- Major: 0
- Minor: 1 (the audio name-taken refusal has no test of its own; the code path exists)
- Question: 5 (download size and content type, the `null` body, a used image without a sidecar, the CC BY-SA remark)
- Merge blockers: 0

## Verdict
accepted with remarks
