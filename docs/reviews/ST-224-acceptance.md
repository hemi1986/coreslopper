# Acceptance – ST-224: A blockout is checked and rendered into its preview and control videos
Base: staffellauf/2026-12-17-4 · Round: 1 · Reviewed commit: a5377510be00 · Date: 2026-12-17

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | minor · fix now | test coverage – Blockout composition metadata | tests/blockout-command.test.ts:89 | Scenario 1's Then 'written with 73 frames each' is asserted against a mocked selectComposition that fabricates durationInFrames from the input props, so the real blockoutMetadata in packages/remotion/src/Root.tsx (props.durationInFrames/width/height), added by this story, is never exercised. If Root.tsx stopped honouring those props, a 3 s shot (blockout seconds: 3 → 72 frames) would render 72-frame videos while this test stayed green. | ST-224 scenario 'A blockout is rendered into a preview and a depth video' (Then: preview and depth video written with 73 frames each); conventions seam 'Remotion render' you do not run as opt-in integration | Add a direct test of the metadata calculation (export a pure function or invoke the calculateMetadata function with {durationInFrames: 73, width: 864, height: 480} and assert the returned metadata), or an opt-in CORESLOPPER_RENDER_TESTS=1 run of renderBlockout that checks the written videos have 73 frames. |
| AT-2 | minor · fix now | concurrency – render record hash | packages/cli/src/blockout.ts:105 | checkBlockout parses the contents read at line 76 but computes blockoutHash with hashFile(paths.file) at line 105, re-reading the file. An edit of the blockout file between those two reads makes the render record's hash describe different bytes than the blockout parsed and rendered, breaking the AGG-Blockout rule that the videos and hash come from one blockout file. | AGG-Blockout invariant 'The preview and the depth video are written in one run from one blockout file and record its hash and the shot's characters on screen'; ST-224 Context | Read the file once as a Buffer, parse its UTF-8 text and hash that same Buffer (e.g. sha256(buffer)) for blockoutHash, so the recorded hash always names the exact file parsed and rendered. |

## Questions

- (domain) May a blockout contain two named mannequins for the same character on screen? – evidence: AGG-Blockout's invariant says every named mannequin is a character on screen and every character on screen is a named mannequin, with at most 3 named mannequins and 6 in all. blockoutProblems (packages/core/src/blockout.ts:79-101) compares sets, so two mannequins both naming 'mara' pass today, and the render record lists 'mara' once because characters are deduplicated.
  - A (recommended): One mannequin per character on screen; a second mannequin naming the same character is refused. – Add a duplicate-character refusal to blockoutProblems with its own message and test; valid blockouts with one mannequin per character are unaffected.
  - B: A character may have more than one named mannequin in the same shot. – Keep the current behaviour; no rule or test change is needed.

Verdict: accepted with remarks

ST-224 is complete: all four scenarios pass through renderBlockout and the real artifacts hook, the AGG-Blockout invariants are checked with their numbers, and typecheck is green. Two minor fix-now items remain: the Blockout composition metadata that turns the props into 73 frames is not exercised by any test, and the render record's hash comes from a second file read instead of the bytes parsed and rendered.
