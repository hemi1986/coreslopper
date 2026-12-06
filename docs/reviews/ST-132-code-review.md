# Code review – ST-132: A Short opener is checked by validation
Base: marathon/2026-12-06-2 · Commits: 6 · Date: 2026-12-06 · Round 2 (fix commit 21c46bf)

## Round 2

The worker fixed all five findings of round 1 in 21c46bf; the original rows are listed under "Round 1" below.

- **#1** is fixed. The opener's text is now compared with `isRunOfWords`, which needs an exact match of the `wordKey` of each word against a run of the line's words, with no substrings. The texts `"chin"` and `"ork on"` are refused in tests. The case and parentheses variant (`"works ON my (machine)"`) still passes.
- **#2** is fixed. The resolved `startSeconds` is now compared with `songSeconds`.
- **#3** is fixed. A new test covers "a cut with a duration is no hard cut" and asserts the literal message.
- **#4** is fixed. A single `offsetSuffix` helper is used, and `beat` and `downbeat` now show their offset.
- **#5** is fixed. Text made only of whitespace now reads `missing` and has a test.

All 6 tests in `tests/short-opener.test.ts` pass, and `npm run typecheck` is green.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 6 | minor | Correctness | packages/core/src/timing.ts:757 | `isRunOfWords` builds on `wordKey`, which keeps only `a-z0-9äöüß`. A hook line written entirely in another script (Cyrillic, CJK) or made of accented words only therefore reduces to no keys, and every opener on it is refused. Highlights already have the same limit. | Shared highlight rule (HS-81, G-77) | No fix: the limit comes from the shared `wordKey` and already exists for highlights. Widening the alphabet (Unicode `\p{L}\p{N}`) changes highlights too and needs its own change. |

## Round 1

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | fixed (was blocker, rule-bypass) | Correctness | packages/core/src/timing.ts:776 | The opener's text check reused the substring tolerance of highlights, so a fragment such as `"chin"` passed as showing the hook line. | AGG-Storyboard invariant "a run of consecutive words of it"; ADR 0066 §1 | Fixed in 21c46bf: the words now have to match exactly. |
| 2 | fixed (was minor) | Correctness | packages/core/src/timing.ts:766 | The post-credits check compared the line's start, not the shot's resolved start. | ADR 0063 | Fixed in 21c46bf. |
| 3 | fixed (was minor) | Test quality | tests/short-opener.test.ts | The branch for a cut with a duration had no test. | tdd | Fixed in 21c46bf. |
| 4 | fixed (was minor) | Code smell | packages/core/src/timing.ts:734-749 | `describeAnchor` copied the offset formatter three times and dropped the offset of `beat` and `downbeat`. | Duplicated Code | Fixed in 21c46bf. |
| 5 | fixed (was minor) | Correctness | packages/core/src/timing.ts:778 | Text made only of whitespace was not reported as `missing`. | Story Context | Fixed in 21c46bf. |

Checked without a finding:
- The check sits in `resolveStoryboard`, the aggregate's single consistency check (ADR 0040).
- `ShotSchema` and `schema/` are regenerated (ADR 0004).
- Malformed input is rejected by Zod.
- The `cue` edge is refused.
- KineticLyrics follows the same rule.
- Tests sit at the core-function seam and carry the exact scenario titles.
- `check-language.ts` is green.
- Nothing is in scope of ST-133 or ST-135.

Verdict: ready to merge.
Most important finding: #6. A hook line in a non-Latin script can never carry an opener. This is a limit of the shared `wordKey`, accepted here without a fix.
