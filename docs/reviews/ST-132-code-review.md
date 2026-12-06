# Code review – ST-132: A Short opener is checked by validation
Base: marathon/2026-12-06-2 · Commits: 3 · Date: 2026-12-06

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | blocker | merge-blocker: rule-bypass | packages/core/src/timing.ts:776 | "The line on screen" goes through `highlightedWords`, whose `wordMatches` also accepts a token of more than two letters that is only *contained in* a word. A probe confirms that the shot text `"chin"` and the text `"ork on"` both pass as showing the hook line "It works on my machine". So a fragment that is not a word passes as "a run of consecutive words" of the line. Highlights accept substrings on purpose, because the renderer marks words that contain a one-word highlight. An opener has to show the line itself. | AGG-Storyboard invariant "its text is the line or a run of consecutive words of it"; ADR 0066 §1 "shows the line from its first frame" | Normalise both sides with `displayWords` and `wordKey`, which keeps case, punctuation and parentheses handling the same as for highlights. Then require that the opener's tokens equal a run of the line's word keys exactly, with no `includes`. Add a test case: the text `"chin"` is refused. |
| 2 | minor | Correctness | packages/core/src/timing.ts:766 | The post-credits check compares the *line's* start with `songSeconds`, not the shot's resolved `startSeconds`. That is the same for a line anchor. For a word anchor it is only the same while no line straddles the song's end. `startSeconds` is already in scope at the call site. | ADR 0063, AGG-Storyboard invariant "No Short opener lies in a music video's post-credits scene" | Pass `startSeconds` and compare that value, or keep the current check and write down why the line's start is enough. |
| 3 | minor | Test quality | tests/short-opener.test.ts:189 | The branch for a cut with a duration (`its transition is a cut of 0.5 s`) has no test. Its wording also differs from the story's `its transition is <type>`. | tdd: every branch of a rule goes through the seam; story Context, hard cut message | Add a case with `{ type: "cut", duration: 0.5 }` and assert the literal message. |
| 4 | minor | Code smell | packages/core/src/timing.ts:734-749 | `describeAnchor` has the offset formatter copied three times. It also drops the offset of `beat` and `downbeat` anchors, so the message for `downbeat 3 + 0.2 s` reads `downbeat 3`. The anchor labels in `resolveAnchor` (`timing.ts:375-416`) are another separate rendering of the same anchors. | Duplicated Code | Move the offset suffix into one helper and use it for every anchor type that has an offset. |
| 5 | minor | Correctness | packages/core/src/timing.ts:778 | Text that is only whitespace (`"   "`) fails correctly, but the message then reads `its text is    .` instead of `missing`. | Story Context, message wording | Use `shot.text?.trim() ? shot.text : 'missing'`. |

Checked without a finding:
- The check sits in `resolveStoryboard`, the aggregate's single consistency check (ADR 0040). Its only caller is `validateProject`.
- The `shortOpener` field is in `ShotSchema` and `schema/` has been regenerated (ADR 0004).
- Malformed `shortOpener` values are rejected by Zod.
- Unknown hook lines fail earlier, when the anchor is resolved.
- The `cue` edge is refused.
- KineticLyrics follows the same rule.
- Tests sit at the core-function seam from the seam catalog, carry the exact scenario titles, and assert literal messages.
- `check-language.ts` is green.
- Nothing is in scope of ST-133 or ST-135.

Verdict: fix blockers first.
Most important finding: #1. The opener's text check inherits the substring tolerance of highlights, so a word fragment such as "chin" passes as the hook line.
