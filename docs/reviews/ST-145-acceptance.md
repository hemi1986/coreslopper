# Acceptance – ST-145: The user pulls the 7-day numbers of YouTube Shorts by API
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-measurement-pull.test.ts` → 11 passed, 0 failed (the 4 scenario tests plus 7 supporting ones); `check-scenarios.ts ST-145` → 4/4 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The pull fills an open 7-day point | `ST-145: The pull fills an open 7-day point` (tests/short-measurement-pull.test.ts) | Given: Short posted 12 days ago with the live URL, API fake answering 1500/900/31.43. When: `pullShortMeasurements`, the function behind the command (not the commander wiring). Then: numbers `{views 1500, engaged_views 900, average_viewed 31.4}` as literals, no `viewed`, `by: 'api'`, 168 h, no `measure:Z1-works:7d` mark. It also checks the request (video id, metrics, window) and `learnings/shorts.md`. | pass |
| A number the user entered stays | `ST-145: A number the user entered stays` | Given: user point 1400/41.2/30 without engaged views. Then: views 1400, average 30, engaged 900, and the user's stamp kept. Literals from the scenario. | pass |
| A post younger than ten days is skipped | `ST-145: A post younger than ten days is skipped` | Given: posted 8 days ago. Then: the skip line names "Z2-deploy ... posted 8 days ago", no file is written, and no call is made at all. | pass |
| Without the analytics scope the pull is refused | `ST-145: Without the analytics scope the pull is refused` | Given: token refresh answers with the upload scopes only. Then: rejects with the exact message, no report request, no measurements file, no learnings file. The token refresh to Google's token endpoint is sent, because the scope is only known from it. The test asserts "no report request", not "no request" (see edge cases). | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Context rule: "a pulled measurement without a viewed percentage ... the card shows the pulled numbers and still asks for 'Viewed', and the measure event stays open (ST-139)" | yes | The measure event stays open: `isComplete` in `short-measurements.ts` and the scenario 1 assertion. The card side is not built: `board/release.js` is untouched. A pulled point is drawn like a saved one (lines without "Viewed", plus a "Change" button), so nothing asks for "Viewed". No test covers either the card or a later save (TikTok) leaving the measure event open when the YouTube point has no viewed percentage. | no – major |
| Tests are the scenario's own | yes | The 4 titled tests plus 7 more: log fallback, Google refusal, no row yet, entered views below engaged views, already full, `--mock`, `--project` | ok |
| Command is a user command, never a stage; `--mock` with no network | yes | `index.ts` wiring, `MockYouTubeAnalytics`, the mock test | ok |
| Writes under the release lock; learnings written again | yes | `withReleaseLock`, test reads `learnings/shorts.md` | ok |
| Journal entry per command | no | `conventions.md` states there is no event journal | n/a |
| Secrets / no personal data in logs | yes | `fetchWithRetry` and `httpError` mask the secrets. The "Google's own message" branch builds `PublishError` from the raw message without masking, although the comment says it is masked (minor, no fix – Google does not echo the bearer token). | ok |
| Schema / docs | yes | `schema/short-measurements.schema.json` regenerated (`viewed` optional), `workspace/AGENTS.md` row added | ok |
| Texts from message catalogs / other language | no | CLI texts are English only, as in the story's literals; the board is untouched | n/a |
| Lists fast with realistic data | yes | One report call per Short that still has an empty field; none for a full point | ok |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| A pulled point (no `viewed`) on the board card: nothing asks for "Viewed" | Yes – Context: "the card shows the pulled numbers and still asks for 'Viewed'" | fix now: show a "Viewed" prompt on a YouTube point without `viewed` (e.g. open the form with the pulled values, or a line "Viewed: missing"), with a board test next to `savedLines` |
| Measure event after a pull: the user saves TikTok's 7d, and the YouTube point has no `viewed` | Yes – Context: "the measure event stays open (ST-139)". The code does it (`isComplete`), but nothing tests it | fix now: add a test in `tests/short-measurements.test.ts` (saved TikTok point, pulled YouTube point without `viewed` → no `measureDone`) |
| "no request is sent" in scenario 4 versus the token refresh the check needs | The scenario wording; the Context says "fails before any request" | question – recommended: the story says "no analytics request is sent", and the developer sends the wording back through `review`. No fix in code. |
| The Google error message is not masked | – | no fix – Google's message carries no secret; the generic branch masks |
| The pull skips a point that already has all three fields and names it ("already there") | No rule, sensible | no fix |
| A post with no row from the API yet (e.g. a new video, 10 days old) is skipped and named | Context: delay 48–72 h; the story does not say what a missing row does | no fix – the skip is named and nothing is written |
| Merge blockers tried: malformed API JSON, non-object body, non-numeric cells, a video id with odd characters (query-encoded), the same Short in two projects, `--project` unknown | – | No 5xx or crash path, no injection, no rule bypass found. An unknown project is a `ValidationError`. |

## Verdict
**not accepted.** A rule of the story's Context is violated, and the open measure event after a pulled point has no test.

1. Blocker: the board card does not ask for "Viewed" on a pulled point (`board/release.js` is untouched). It is not tagged as a merge blocker, because it is a missing feature and not a security, privacy, server-error or rule-bypass gap.
2. Major: no test covers "the measure event stays open" after a later save while the YouTube point has no `viewed`.

Findings: blocker 1, major 1, minor 1 (unmasked Google message, no fix), question 1 (scenario 4 wording "no request is sent"). Merge blockers: 0.

---

# Round 2
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-measurement-pull.test.ts tests/board-release.test.ts tests/short-measurements.test.ts` → 3 files, 40 passed, 0 failed; `check-scenarios.ts ST-145` → 4/4 covered · Preview: none

## Round-1 findings
| Finding | Fix | Verified | Result |
|---|---|---|---|
| Blocker: the card does not ask for "Viewed" on a pulled point | `savedLines(measurement, platform)` in `board/release.js` adds the line "Viewed: still to enter" (de: "Angesehen: noch einzutragen") for a YouTube point without `viewed`. `renderNumbersPoint` passes `entry.numbers.platform` (the only caller). The Change button opens the form prefilled with the pulled values, so the user types the viewed percentage and saves. | `tests/board-release.test.ts` has a test with literals: a pulled YouTube point gives `['Views: 1500', 'Average percentage viewed: 31.4 %', 'Engaged views: 900', 'Viewed: still to enter', 'entered after 168 h']`; a YouTube point with `viewed` and a TikTok point have no such line; the German text is checked too. | fixed |
| Major: "the measure event stays open" after a pull was untested | New describe "a pulled point and the measure event" in `tests/short-measurement-pull.test.ts` | Not vacuous: after the pull the event is not done; after the TikTok 7d is saved it is still not done (this fails if `isComplete` ignored `viewed`); after the YouTube point gets `viewed: 41.2` the result names `measure:Z1-works:7d` and the status file says done. | fixed |

Further changes since round 1 (reviewed): one YouTube token module (`youtube-token.ts`), Google's message masked, `--mock` writes nothing, and completing a pulled point keeps the pull's 168 h with `by: 'user'` (own test); changing a pulled number gives the real hours (289 h, own test). The 4 scenario tests are unchanged in title, and all pass.

## Scenarios
| Scenario | Test | Result |
|---|---|---|
| The pull fills an open 7-day point | `ST-145: The pull fills an open 7-day point` | pass |
| A number the user entered stays | `ST-145: A number the user entered stays` | pass |
| A post younger than ten days is skipped | `ST-145: A post younger than ten days is skipped` | pass |
| Without the analytics scope the pull is refused | `ST-145: Without the analytics scope the pull is refused` (wording stays as decided) | pass |

## Findings of this round
| Finding | Severity | Recommendation |
|---|---|---|
| The board test covers `savedLines`, not the DOM wiring (`renderNumbersPoint` passing the platform). The call is one line and the only caller. | minor | no fix – the board's pure helpers are tested this way in this file (ST-138), and the call is trivial |
| The Context says the card "still asks for Viewed"; it does so with a status line plus the Change button, not by opening the form on its own. | minor | no fix – the line says what is missing and the form is one click away, as round 1 allowed |

Merge blockers tried again (malformed or odd API answers, `--mock` writes, `--project` unknown, Google message masked): none found.

## Verdict
**accepted with remarks.** Blocker and major of round 1 are fixed and tested, all 4 scenarios keep an exact `ST-145: <title>` test, and all pass.

Findings of this round: blocker 0, major 0, minor 2 (both `no fix`), question 0. Merge blockers: 0.
