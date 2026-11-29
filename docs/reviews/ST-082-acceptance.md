# Acceptance – ST-082: The contact sheet shows a still for motion and footage shots
Date: 2026-11-29 · Tests run: `npx vitest run tests/contact-sheet-stills.test.ts` → 10 passed, 0 failed; `npm run typecheck` green · Preview: none

Task story (fast lane): no Gherkin, so acceptance is checked per checklist item. `check-scenarios` reports 0/0 scenarios, which is OK.

## Checklist items
| Item | Test (file) | Really checked? | Result |
|---|---|---|---|
| After "Render stills", a motion card and a footage card show a picture with the "Still" chip | tests/contact-sheet-stills.test.ts: renderStills "gives a motion card and a footage card a still…", route test, tab test "shows a still with its chip…" | Yes. Real `renderStills` and `contactSheet` on a project copy, the board route, and the page module with a fake DOM. The motion still comes from the composition's middle frame and the footage still from the clip. The chip text is asserted. The renderer is injected, so the real Remotion/ffmpeg path is not run (it reuses the `thumbnail`/`qa` setup). | OK |
| `assets/keyframes/` is unchanged after a stills run | same file, first test | Yes. Directory listing and keyframe bytes are compared before and after. | OK |
| A second run renders only stills older than the storyboard or the shot's asset | "a second run renders only…" | Yes. Covers all current with no bundle, a newer asset, and a newer storyboard. | OK |
| A failing still shows its error on the card and the run goes on | "a failing still…", "a footage shot whose clip is missing…", tab test | Yes. The failure is an injected renderer error and a missing clip, not a real unknown component. The test comment says the storyboard checks already reject an unknown component. The next shot still renders, the error shows on the card, and a later run clears it. | OK |
| Texts in German and English | "says it in German too" | Yes. Button, error and summary are asserted in German. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at design size / ux-guidelines | yes | The button sits in the tab bar and the log is `aria-live`. The chip is styled in `board.css`. | OK |
| Lists fast with realistic data | yes | Stills are not rendered while listing. The sheet only `stat`s two extra files per card. | OK |
| Texts from the catalogs | yes | `addStrings` de/en. | OK |
| No personal data in logs | yes | Only shot ids and error messages. | OK |
| Write guard, input safety, no 5xx | yes | The route is behind the loopback/JSON guard (403 asserted). An unknown project or invalid storyboard gives 400. Shot ids match `^shot-[0-9]{3}$`, so no path traversal. Card texts use `el({text})`, so no HTML injection. A concurrent run is refused by a lock (`STILLS_RUNNING`) and shown as an error line. | OK |
| No polling (ADR 0049) | yes | The user refreshes, and the log tells them to. | OK |
| Docs / classification | yes | `docs/board.md` and `workspace/AGENTS.md` updated. `review/stills/` is git-ignored in both. | OK |
| CLI `contact-sheet --stills` | yes | The wiring is in `index.ts`. It reuses the tested `renderStills`, but no test calls the CLI entry point. | OK (remark) |
| Journal entry | n/a | The story has no command or event. | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| The CLI `--stills` option has no test | No (the checklist item is not specific to the CLI) | question |
| Stale error file next to an existing newer still: the card shows both the still and the error | No | question. It clears on the next run. |
| A mixed shot whose asset is a clip: the outdated check uses its mtime, which is sensible | No | question |
| Two parallel runs (CLI and board) | Handled by the lock file | none |
| The error text can contain an absolute path (a local path on the user's own machine, loopback only) | No | question |
| Real Remotion `renderStill` is not run in the tests (only the injected fake) | No | question. Same pattern as `thumbnail`, but untested here. |

## Verdict
accepted with remarks

All 5 checklist items have real tests and pass. Typecheck is green. No merge blockers. The remarks are minor: the CLI entry point and the real renderer are untested.
