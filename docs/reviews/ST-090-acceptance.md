# Acceptance – ST-090: Lottie animations and GSAP kinetic lyrics as motion components
Date: 2026-11-29 · Tests run: `CORESLOPPER_RENDER_TESTS=1 npx vitest run tests/motion-2d.test.ts tests/motion-2d-render.test.ts` → 21 passed, 0 failed; `npm test` → 1521 passed, 8 skipped (opt-in); `npm run typecheck` green; `npm run schema` leaves the tree clean · Preview: none

Type `task`: no Gherkin; every checklist item needs evidence.

## Checklist items
| Item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| Lottie still equals the full render frame; `sync: beat` cycle = one bar | tests/motion-2d-render.test.ts (still 40 vs. frame 40 of a real render, frame 10 differs, frame 70 == frame 10 at 120 BPM); tests/motion-2d.test.ts (`lottieFrameAt`, `barSeconds(120)` = 2) | Yes, real still and render with hashes | OK |
| No sidecar fails validation naming the file; sidecar `credit` in release credits | tests/motion-2d.test.ts through `validateProject` and `releaseMediaCredits` (literal messages; missing credit becomes a TODO; sidecar not read as an Openverse image; hook validates the sidecar) | Yes. "when the shot is in the storyboard" is covered through the storyboard fixture | OK |
| `rise`: first visible frame = sung start frame (±1); no lyric text fails with id | Unit test seeks the GSAP timeline at start-1 (opacity 0) and start (opacity > 0), literal frames 15/30/45/60. Render test compares real stills at start-2, start-1 and start for 4 words. Refusal message literal includes `shot-007` | Yes, exact frame | OK |
| Two `scramble` renders pixel-identical | Render test: same frame rendered twice gives the same hash; the next frame differs. Unit test: seeded glyphs | Yes | OK |
| Docs: `remotion-motion`, `storyboard`, `new-meme`, README, THIRD_PARTY; `npm test`/typecheck/schema green | SKILL.md files changed; README lines 16, 17, 27; THIRD_PARTY "Lottie and GSAP" section (lottie-web MIT, @remotion/lottie, GSAP licence and URL). Gates run above | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Determinism (paused timeline, `seek(frame/fps)`, no ticker, no bare `gsap.to`) | yes | src/lib/kinetic.ts uses a paused timeline, `fromTo` and `lazy:false`; grep finds no `gsap.to`/`ticker` use; scramble seeded from shot id; README documents the rule | OK |
| Validation texts and sidecar schema | yes | `schema/lottie-source.schema.json` generated; messages name shot and file | OK |
| Untrusted input (src path) | yes | `LOTTIE_SRC` allows only `assets/lottie/<name>.json` with no `/` or `\` in the name; no traversal | OK |
| Third-party licence recorded | yes | docs/THIRD_PARTY.md | OK |
| ST-087 craft rules for easing and timing | partly | ST-087 is `ready` and not on this base. Easings are fixed in code (`power3.out`, `sine.out`, `back.out(2.5)`, `none`, `sine.inOut`) with no ST-087 reference. The agent docs have no ST-087 cross-reference | OK as far as possible on this base (see remark) |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| Sidecar present but with an unknown licence or malformed YAML | The code wraps it in a ValidationError (checked in `checkLottieFiles`); the sidecar schema test covers a missing licence | Fine |
| Malformed Lottie JSON or a huge file | No rule | Question: should validation parse the file? |
| `sync: beat` plus `playbackRate` | Warning is emitted and tested | Fine |
| KineticLyrics line that does not match any timed line | `timedLyricWords` presumably falls back to the shot span; no scenario for it | Question |
| Very long lyric text or `chars` split on a long line | No rule | Question |
| ST-087 craft rules: once ST-087 lands, the easings and the "choose easing and timing" wording in the three skills should point to it | Story text says they apply | Question: the developer or the next ST-087 integration adds the link. The criterion is not in the acceptance list |

## Findings
- Blockers: 0
- Majors: 0
- Minors: 1 (no ST-087 cross-reference in the skills, impossible on this base)
- Questions: 3 (malformed Lottie JSON, unmatched lyric line, very long text)
- Merge blockers: 0

Verdict: accepted-with-remarks
