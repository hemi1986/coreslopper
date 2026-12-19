# Acceptance – ST-264: The film plays a world shot as it was rendered
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: 69aabbcae60b · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

## Questions

- (product) Should a world shot be able to carry overlays and sound cues (`motion.props.overlay` and `motion.props.chimes`)? – evidence: ST-264 Context says the shot's text and overlays stay, and ST-258 Context says text and overlays stay as for every shot. But packages/core/src/timing.ts:728 refuses any `motion` block on a world shot, following docs/domain/events.yaml:297 ('A world shot has no motion', user, 2026-12-19). Overlays and chimes live only in `motion.props`, so only the text can be added today. The renderer would draw overlays if validation let them through.
  - A (recommended): Allow a `motion` block that holds only `props.overlay` and `props.chimes`, with no component. – Signs, banners, end cards and sound cues work on a world shot; the validation rule, its test and the events.yaml invariant change.
  - B: Keep refusing the whole `motion` block. – A world shot gets text only, with no overlay or sound cue, and the 'overlays stay' wording should be corrected.
- (technical) Should a new world render make the film's existing format renders stale? – evidence: The render record and the segment cache hash the props and the audio, not the clip bytes (packages/cli/src/render.ts:619-627 and 701-704). `world render` files new clips under the same paths, so a film rendered with draft or older clips still counts as current for `release` after the final world render. This is the known asset-bytes gap (HS-147), which world shots make a routine case.
  - A (recommended): Put the world render record's inputHash and quality, or the played clips' file hashes, into the props of a film with world shots. – `release` renders again after a new world render, and resumed segments are not reused from old clips.
  - B: Leave it to the existing gap and have the skills render the film again after each world render. – A release can ship a film that still shows the draft or an outdated world picture.

Verdict: accepted

Pass on code and test reading only: I could not run the tests or the typecheck (`npx vitest run` and `npm test -- -t "ST-264"` were both denied in don't-ask mode), so the gate must be green before the merge. All 4 scenarios have an exactly titled test that checks its Given/When/Then, and I found no gap or merge blocker; open points are that a world shot cannot carry overlays and that a new world render does not make existing film renders stale.
