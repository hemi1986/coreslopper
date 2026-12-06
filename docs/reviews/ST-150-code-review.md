# Code review – ST-150: The CLI reads the kind profile instead of naming kinds
Base: marathon/2026-12-06-6 · Commits: 3 · Date: 2026-12-06

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Scope / story accuracy | `packages/cli/src/status.ts:25`; story `## Open Points` | The Open Points list says `status.ts:24` stays a named check, but the diff converts it to `kindProfile(config.kind).canon === 'series'`. The converted branch still prints the literal `Kind: episode`, so a future series-canon kind would be shown as an episode. The site is now both "reads a property" and "open point", which contradicts the first acceptance criterion. | ADR 0067 (code reads a property *or* the query is a named check); glossary **Kind Profile** | Keep the property read, print `Kind: ${config.kind} · series … · episode …` (output stays byte-identical for an episode), and drop the `status.ts:24` line from Open Points. |
| 2 | minor | Language / story accuracy | `packages/cli/src/episode-track.ts:353-356` | The condition now reads the profile's `maxSeconds`, but the error still says "The meme's track … a meme lasts at most". A kind with a length limit that is not a meme would get a meme message. | ADR 0067 (a query that fits no property stays a named check) | No code change, because the output has to stay byte-identical. Add the message wording to Open Points (same reason as `media.ts:100`, "wording of the error per kind"). |
| 3 | minor | Code smell | `packages/cli/src/release-texts.ts:900-906`, `release.ts:421-422,525`, `release-qa.ts:76-77`, `release-facts.ts:122,141`, `script-canon.ts:126,130` | The same function calls `kindProfile(kind)` two or three times (`readmeText` calls it three times on one input). This is noise rather than a bug: the lookup is cheap and pure. | Duplicated Code | Bind `const profile = kindProfile(kind)` once per function and read `profile.toneSource` / `profile.releaseForm`. |
| 4 | minor | Language / story accuracy | `packages/cli/src/release-qa.ts:48`, `release-board-data.ts:149` | Both types still spell out the kinds as the literal union `'music-video' \| 'episode' \| 'meme'`, so a new kind has to edit them by hand. Open Points lists `release-board-data.ts:149` with the reason "compare the release shape". That reason is wrong: line 149 is a type field, not a comparison. | Shotgun Surgery; ADR 0067 | Use `ProjectKind` from `@coreslopper/core` in both places, then remove `:149` from Open Points. |
| 5 | question | Acceptance | story `## Scripted run` | AC 3 asks for a scripted run on the demo projects of all three kinds. Only `projects/demo` and `projects/demo-episode` were run, because the repository has no meme demo. The meme kind is covered only by the unedited `tests/meme-kind.test.ts` and the release and series tests. | Story AC 3 | Recommendation: accept. The bug pass below confirms that every converted meme branch gives the same result as before, and `tests/meme-kind.test.ts` passes unedited. Note this review as the evidence in `## Scripted run`. |

## Bug pass – converted kind queries, behaviour per kind

Profile values (`packages/core/src/kind-profile.ts`):
- music video: `song` / `own` / `off` / no limit / `music-video`
- episode: `script` / `series` / `en` / no limit / `episode`
- meme: `script` / `own` / `spoken` / 30 s / `meme`

A missing kind maps to `music-video`.

| Site | Old | New | mv / ep / meme | Identical |
|---|---|---|---|---|
| episode-track.ts:353 | `kind === 'meme'` + `MEME_MAX_SECONDS` | `maxSeconds !== undefined` | no / no / yes (30) | yes |
| library-entry.ts:66 | `=== 'episode'` | `canon === 'series'` | project / episode / project | yes |
| publish.ts:496, :505 | `=== 'meme'`, `=== 'episode'` | `releaseForm` | same | yes |
| release-autopilot.ts:327, release-board-data.ts:424, release-calendar.ts:82 | `=== 'meme'` | `releaseForm === 'meme'` | same | yes |
| release-facts.ts:122, release.ts:421, release-qa.ts:76 | `=== 'music-video'` | `toneSource === 'song'` | T / F / F | yes |
| release-facts.ts:141, release.ts:422, release-qa.ts:50,77 | `=== 'meme'` | `releaseForm === 'meme'` | F / F / T | yes |
| release-qa.ts:53, release-texts.ts:904,906,951 | `=== 'music-video'` (spotify, audio/streaming, steps) | `toneSource === 'song'` | T / F / F | yes |
| release-texts.ts:528 | `kind !== 'episode'` (song credit; `kind` optional) | `releaseForm !== 'episode'` | T / F / T; undefined → T in both | yes |
| release-texts.ts:900, :928 | `=== 'meme'` | `releaseForm === 'meme'` | same | yes |
| release.ts:525 | `=== 'episode'` (SRT) | `subtitleDefault === 'en'` | F / T / F | yes |
| release.ts:780 | `=== 'episode'` | `releaseForm === 'episode'` | same | yes |
| render.ts:215 | `=== 'meme' && setting !== 'off'` | `subtitleDefault === 'spoken' && …` | F / F / T | yes |
| script-canon.ts:84, :126 | `meme \|\| music-video` | `canon === 'own'` | T / F / T | yes |
| script-canon.ts:130 | `=== 'music-video'` | `toneSource === 'song'` | T / F / F | yes |
| series.ts:54, status.ts:25, takes.ts:47, validate-file.ts:238, validate.ts:92 | `=== 'episode'` | `canon === 'series'` | F / T / F | yes |
| subtitles.ts:13 | `!== 'episode'` | `subtitleDefault !== 'en'` | T / F / T | yes |
| validate.ts:110 | `episode \|\| meme` | `isScriptedKind` (`toneSource === 'script'`) | F / T / T | yes |

A project without a kind: `ProjectConfigSchema` defaults `kind` to `music-video` (`schema.ts:193`), so every `config.kind` path is the music-video row in both versions. The only optional `kind` input (`footerLines`) resolves the same way, as shown in the table. The CLI has no remaining `MEME_MAX_SECONDS` import and no stray kind query outside the listed open points (checked with grep; all `file:line` references in Open Points match the code, apart from findings 1 and 4).

Checks: `check-language.ts` passes, and `tests/meme-kind.test.ts` plus `tests/episode*.test.ts` pass (60 tests). The diff edits no test.

Verdict: ready to merge
Most important: the `status.ts` site is converted and listed as an open point at the same time, and it still prints a hard-coded `Kind: episode` (finding 1).
