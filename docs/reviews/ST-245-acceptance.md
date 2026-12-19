# Acceptance – ST-245: Ripple a clip from one edited frame
Date: 2026-12-19 · Tests run: `npx vitest run tests/ripple-clip.test.ts` → 4 passed, 0 failed · Preview: none

Other checks:
- `lint-story.ts ST-245` is green.
- `check-scenarios.ts ST-245` reports "4/4 scenarios covered. Scenario traceability OK."
- The full suite and verify were not run here; the gate runs separately.
- I read `packages/cli/src/ripple.ts`, the CLI wiring in `index.ts`, the mock change and the test side by side with the Gherkin, and compared the code with `patch.ts`, which the story names as its model. No probe; the edge cases below come from reading the code.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Ripple makes the next attempt of the shot's clip | `tests/ripple-clip.test.ts` | **Given:** a real 5 s, 24 fps clip with sound, filed as `assets/clips/shot-004.mp4` in a copy of the demo project; `verdicts.jsonl` holds a clip verdict for `shot-004` with attempt 2. **When:** `rippleClip` (the command's function) with at 2, the change and the subject. **Then:** the `editImage` call gets the prompt "her raincoat is red" with the extracted frame as its first reference; the `rippleVideo` call gets `rippleAtSeconds` 2 and the edited frame as its only reference; the result is `assets/clips/attempts/shot-004-a3.mp4`, attempt 3, `replaced: false`, and the file exists; `ripples.jsonl` has exactly one record with clip, second 2, change, edited frame, attempt 3, attempt file and subject. | Pass (remarks 1, 2) |
| A replaced clip keeps the old one as the previous attempt | same | **Given:** the same project. **When:** `rippleClip` with `replace: true`. **Then:** `shot-004.mp4` has the bytes of `attempts/shot-004-a3.mp4`, and `attempts/shot-004-a2.mp4` the bytes of the original clip. | Pass |
| A ripple without a change is refused | same | **When:** the prompt is `'  '`. **Then:** it rejects with the exact literal "Pass --prompt: what the edit changes in the frame."; the provider recorder shows no call. | Pass |
| A second outside the clip is refused before the edit | same | **Given:** a 5 s clip. **When:** second 6. **Then:** it rejects with "ripple: the edited frame at 6.0 s lies outside the 5.0 s clip"; no call, and `assets/ripples` does not exist, so no frame was taken. The check is a dry run of the Ripple item with the clip in place of the edited frame. | Pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Scenario <-> test traceability | yes | `check-scenarios.ts ST-245`: 4/4 covered, titles exact. | OK |
| Domain rule documented | yes | `CMD-RippleClip` and `EVT-ClipRippled` exist in `events.yaml` (delegated rule marked). `workspace/AGENTS.md` gains the `ripple` command row. | OK |
| Every command writes its journal entry | yes | The event's data goes to `assets/review/ripples.jsonl`, like `patches.jsonl` for a region patch: clip, second, change, edited frame, references, attempt, attempt file (`out`), subject, time. | OK |
| Every refusal before any generation | yes | Empty change: first line of `rippleClip`. Second outside the clip, clip too long, unreadable clip: the dry run of the Ripple item before the frame is taken and the edit runs. | OK |
| Texts from the message catalogs | n/a | The strings are the literals the scenarios fix. No UI. | OK |
| No personal data in logs | yes | `log: false` for the batches; the record holds project-relative paths and the change text. | OK |
| Mock provider | yes | The mock's `rippleVideo` copies the given clip, so a filed Ripple result is a real clip. | OK |
| Usable at design size and fast lists | n/a | CLI only. | n/a |
| Security and robustness | yes | `--at` must be a finite number of 0 or more (CLI), the schema checks it again. A missing clip or reference is a `ValidationError`. ffmpeg is called with an argument array. | OK (remark 3) |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| `--replace` when `attempts/<name>-a<n-1>.mp4` already exists | Context: "the old clip is kept as the previous attempt". The code skips the copy if that file exists, as `patch.ts` does; in the queue flow the filed clip normally equals that attempt file. | Question 1: keep the `patch` convention (default answer, no change). |
| `--attempt abc` (or `0`, negative, fractional) | No rule. `Number('abc')` is NaN and the result would be filed as `...-aNaN.mp4`; `patch` behaves the same. | Remark 3 |
| `--out` the same file as `--clip` | No rule; same as `patch`. | Remark 4 |
| A shot whose clip has no verdict yet, or no `--shot` | Context: "else 2". The code gives attempt 2. | OK |
| A reviewed attempt of the shot's keyframe only | The clip's verdicts are kept apart from the keyframe's (`latestVerdicts` key "<id> (clip)"); the code reads that key. | OK |
| A clip off the 17n+5 grid | ST-244 fills it to the grid and cuts the result back; test 1 shows the filled copy `shot-004-124f.mp4` is what the Ripple receives. | OK |
| Two ripples at the same time on one clip | No rule; both pick the same attempt number, as with `patch`. | No action |

## Remarks (noted, not fixed)
1. Scenario 1 does not check that the extracted frame is the one at second 2; the frame number comes from `h3FrameAt`, which ST-244 tests.
2. The recorded edited frame is compared with the result's `edited` field, not with a literal path (the path is generated).
3. `--attempt` and `--seed` are checked only loosely. Same as `patch`.
4. `--out` equal to `--clip` would overwrite the clip. Same as `patch`.

## Verdict: accepted with remarks
All four scenarios have a test with the exact title, each Given/When/Then is checked against the scenario's literals, and the four tests pass. Both refusals happen before any generation. Merge blockers: 0.

## Triage (by the implementer, delegated, not reviewed by the user)
The acceptance tester could not write in the worktree (hook); this file is its report, written by the implementer with the user's standing go.
- Remark 3: `--attempt` must now be a whole number of 2 or more, `--at` non-empty, `--seed` a whole number.
- Remark 4: an existing attempt file, `--clip` included, is refused (code review #1).
- Question 1: the `patch` convention stays (default answer).
- Remarks 1, 2, 4: kept.
