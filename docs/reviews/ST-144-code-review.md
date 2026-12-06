# Code review – ST-144: publish-auth youtube asks for the analytics scope
Base: marathon/2026-12-06-4 · Commits: 2 · Date: 2026-12-06

Scope of the diff: one new constant and the third entry in `YOUTUBE_SCOPES` (`packages/providers/src/publish/youtube.ts`), two test changes, `docs/publishing.md`, story, backlog and metrics.

Security pass (OAuth scopes, authorization):
- The added scope is `yt-analytics.readonly`, read-only, the narrowest one Google's `reports.query` names (HS-279). It grants no write access.
- The consent URL still uses PKCE (S256), `state`, `access_type=offline` and `prompt=consent`. Because of `prompt=consent`, running `publish-auth youtube` again returns a new refresh token that carries all three scopes.
- No token, secret or personal data reaches a log, an error message or the board through this change. The masking paths (`http.ts`, `tokenRequest` secrets) are unchanged.
- Readiness (`autopilotReadiness`, `doctor` `youtube-publish`) never looked at scopes, so an older token stays ready. That matches the story and the `AGG-PlatformCredentials` invariant "a platform is ready by one rule".
- With Google's granular consent, a user can untick a scope. A token without the analytics scope keeps publishing; detecting the missing scope belongs to the pull (ST-145), as the story says. The existing 403 hint for a missing `force-ssl` is still correct.
- No merge blocker found.

Narrow tests run: `tests/publish-autopilot-adapters.test.ts` and `tests/publish.test.ts` filtered to the scope, analytics and publish-auth tests, all green. `check-language.ts` reports no warning in the changed files.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Docs | docs/publishing.md:55 | The instruction to enable **YouTube Analytics API** under **APIs & Services → Library** sits at the end of step 3 (consent screen), but step 2 is the Library step. Someone setting up step by step goes back a screen, or misses the sentence, and the pull then fails with "API not enabled". | Story AC 3 (the docs name the scope and what it needs) | Move it into step 2: "enable **YouTube Data API v3** and **YouTube Analytics API**". |
| 2 | minor | Domain model | docs/domain/events.yaml:79 | The YouTube external system's description still says "scopes youtube.upload and youtube.force-ssl". Since this change it is three scopes, while the rule at :2448 already names the third. | `CMD-AuthorizePlatform` rules; events.yaml is the source of truth for the model | Add `yt-analytics.readonly` to the description at :79. |
| 3 | minor | Test quality | tests/publish-autopilot-adapters.test.ts:174-183 | The new readiness test passes `{ microsite: false } as never`. That bypasses the type of `autopilotReadiness`'s settings parameter, so a change to that signature would not break compilation here. The test also lives in the provider adapters file but imports two CLI modules dynamically. As a guard it is right: it pins the "older token stays ready" behaviour, which is otherwise only implicit. | tdd: tests go through the public interface with its real types | Type the argument with the real settings type (or a typed minimal object) instead of `as never`; static imports are enough. Moving the test to the CLI readiness or doctor tests is optional. |
| 4 | minor | Scope / docs | docs/publishing.md:28,55,76; packages/providers/src/publish/youtube.ts:12 | The docs and the constant's comment name `short-numbers pull`, which does not exist yet (ST-145, which depends on this story). | Story text asks for exactly this wording | no fix – ST-145 in the same feature adds the command; the story mandates the reference. |

Verdict: ready to merge
Most important finding: #1 – the "enable YouTube Analytics API" step is in the consent-screen step instead of the Library step, so the setup instructions are easy to miss.
