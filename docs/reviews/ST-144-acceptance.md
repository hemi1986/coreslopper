# Acceptance – ST-144: publish-auth youtube asks for the analytics scope
Date: 2026-12-06 · Tests run: `npx vitest run tests/publish.test.ts tests/publish-autopilot-adapters.test.ts` → 57 passed, 0 failed · Preview: none

Type `task`: no Gherkin scenarios (`check-scenarios.ts` reports 0/0, traceability OK). The three checklist items are the acceptance criteria.

## Checklist items
| Item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| The consent URL of `publish-auth youtube` contains the three scopes | `tests/publish.test.ts` (publish-auth test runs the real `publish-auth` flow with an `open` hook and asserts the `scope` parameter equals the three literal URLs, in order); `tests/publish-autopilot-adapters.test.ts` ("asks for the upload, force-ssl and analytics scopes", `youtubeAuthUrl`) | Yes: literals, not recomputed, in the command's entry point. The adapter test compares against `YOUTUBE_SCOPES`, but the command test pins the literal string. | OK |
| A stored token without the analytics scope still passes the readiness check for publishing and the autopilot | `tests/publish-autopilot-adapters.test.ts` ("a YouTube token from before the analytics scope") – `autopilotReadiness(...).ready.youtube === true` and doctor's `youtube-publish` check `ok` | Yes, both readiness paths (autopilot and doctor) with a token env of client id, secret and refresh token. Readiness never looks at scopes, so this is a regression guard. | OK |
| `docs/publishing.md` names the scope, what it is for, and that an older token needs a new consent only for `short-numbers pull` | `docs/publishing.md`: platform paragraph, consent screen step 3 (also says to enable the YouTube Analytics API), and a new "Things to know" bullet | Read: all three parts are present and match the story. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Single scope list (consent URL and docs consistent) | yes | `YOUTUBE_SCOPES` in `packages/providers/src/publish/youtube.ts` is the only source; `youtubeAuthUrl` joins it. `grep` finds no other code that hard-codes the scopes. | OK |
| Domain model matches | yes | `CMD-AuthorizePlatform` rule in `docs/domain/events.yaml` already states the new scope and that an older token keeps posting. The code now agrees. | OK |
| Security and privacy: tokens not logged | yes | Only a scope constant was added. No token handling changed. | OK |
| Existing insufficient-permission hint | yes | The 403 hint in `youtube.ts` names only force-ssl. That is correct, since the autopilot never calls the Analytics API. ST-145 must add its own hint for a missing analytics scope. | OK |
| Message catalogs, journal, UI size, list performance | no | No UI, no new command, no list. | n/a |
| Package import direction | yes | The change is confined to `providers`. | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| The YouTube Analytics API must be enabled in the Google project, separately from the Data API | Not in the story | Done: `docs/publishing.md` step 3 says to enable it. No fix needed. |
| Tokens still in Google's Testing status expire after seven days and need a new consent anyway | `docs/publishing.md` "Things to know" | no fix – already documented. |
| A user who has the scopes configured on the consent screen without `yt-analytics.readonly` gets a Google error at consent time | Not in the story | no fix – the docs name the scope for the consent screen. |
| What `short-numbers pull` does with a 403 for a missing scope | Belongs to ST-145 | no fix here – ST-145 owns the hint. |
| Decision HS-279 (`yt-analytics.readonly` only, not `youtube.readonly`) was made by recommendation and not reviewed by the user | `events.yaml` HS-279 | no fix – the story and the hotspot already record it. If Google's page sentence about `youtube.readonly` proves right, ST-145's first real pull will show it. |

No merge blockers found. Nothing a client can send is touched: the change is a constant, with no new input path.

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 0. Merge blockers: 0.
