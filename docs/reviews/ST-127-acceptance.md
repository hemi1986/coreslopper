# Acceptance – ST-127: The opening check judges a Short's first two seconds
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-opening.test.ts` → 8 passed, 0 failed; `tsc --noEmit` clean; `check-scenarios.ts ST-127` 4/4 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A Short judged STAY keeps its opening check | tests/short-opening.test.ts | Given: a Short of 14.5 s with its record, a judge injected with a STAY answer. When: `checkShortOpening`, the function the CLI action calls (the commander wiring in index.ts is not run). Then: four file names, four times 0/0.5/1/2, 360x640 size read from the JPEG, prompt holds the four files and shares (literals) and no other path, record keeps the cut and gains verdict/stopper/near_black, exit code 0 via `openingExitCode`. | pass |
| A Short judged SWIPE ends with exit code 2 | tests/short-opening.test.ts | Given: no record. Then: record keys are exactly `name`, `opening`, `version`; verdict and reason match the scenario's literals; exit code 2. | pass |
| An answer without a verdict records nothing | tests/short-opening.test.ts | Message text asserted; the record equals the old one and has no opening. | pass |
| A Short that does not exist is refused | tests/short-opening.test.ts | Exact message asserted; the judge and the frame extraction were not started. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | not for this CLI stage command (the event is the Short record) | Record written atomically, `EVT-ShortOpeningJudged` data all present | OK |
| Texts from a message catalog | not applicable, CLI errors in English as in the neighbouring commands | – | OK |
| No personal data in logs | applies | Only the opening JSON line is printed; the judge prompt holds frame paths and shares only | OK |
| Judge blind to the project | applies | Prompt asserted free of the project dir; judge started in `process.cwd()` with `Read` only | OK (see question 1) |
| Schema and docs | applies | `ShortOpeningSchema`, `schema/short-record.schema.json` regenerated, `workspace/AGENTS.md` updated, typecheck clean | OK |
| Real ffmpeg path (frame extraction and near-black measurement) | applies | Tests inject fake media tools; the real ffmpeg calls have no test | OK as remark (minor 1) |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| The judge's answer has the verdict but lacks another line, or a non-number percent | The parser refuses it and records nothing (stricter than the story, tested) | no fix – conservative, consistent with "an answer without a verdict records nothing" |
| A malformed or invalid existing `.short.json` | Not covered; `readShortRecord` throws a Zod error, nothing written | no fix – refused, nothing recorded; the message is not friendly but the path is safe |
| Bad name (`../x`, `a b`) | Name invariant (letters, digits, hyphens); refused by `shortNameArg`, tested | OK, no fix |
| Time past the Short's end (Short shorter than 2 s) | Rule 1; last frame 0.05 s before the end, tested | OK, no fix |
| The judge runs headless in `process.cwd()`, which in a workspace loads its AGENTS.md/CLAUDE.md into the agent's context | Rule "nothing of the project" (events.yaml) concerns what the command hands over | question 1: decide in ST-128 (agent definition) whether the judge should run in a neutral directory; recommended |
| The opening-judge agent does not exist yet | Out of scope, ST-128 | no fix – the command fails with "could not start/exit" until ST-128 lands; ST-128 is the dependent story |
| Concurrent cut and opening check of one Short | Invariant "an opening verdict belongs to one cut" | no fix – a rare race; a later cut removes the verdict |

## Verdict
accepted with remarks

Findings: blocker 0, major 0, minor 1 (real ffmpeg frame and luma code has no test, mock-only per the story), question 1 (neutral working directory for the judge). Merge blockers: 0.
