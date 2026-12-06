# Acceptance – ST-148: Kind profile in core, read by the existing kind helpers
Date: 2026-12-06 · Tests run: `npm test` → 2141 passed, 23 skipped (187 files); `npm run typecheck` green; `npm run schema` → no diff · Preview: none

## Scenarios
Tech task: no Gherkin; the checklist items are the criteria.

| Checklist item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| `kindProfile` returns six properties per kind, equal to old helper values | `tests/kind-profile.test.ts` (one test per kind: `toEqual` with literals, plus audio path, subtitle default, stage ids) | Yes; limit 30 asserted as literal | OK |
| Test fails when a kind has no profile | same file, "every project kind has a profile" loops `ProjectKindSchema.options` | Yes | OK |
| Helpers read the profile; only post-credits branches name a kind | `state.ts` stagesFor, `project.ts` isScriptedKind/projectAudioPath, `schema.ts` subtitleLanguage, `episode.ts` boundedScript | Yes (diff read) | OK |
| Missing kind is music-video; no `schema/` diff | "a missing kind resolves to the music-video profile"; schema run, git clean | Yes | OK |
| Open Points list file:line | story `## Open Points` | Entries match the remaining kind queries (post-credits, `what: 'a meme'`, `projectTemplate`) | OK |
| `npm test` and typecheck green, no existing test edited | full run; diff touches only a new test file | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | no (no command) | - | n/a |
| Messages from catalogs | no (message text unchanged) | - | n/a |
| Personal data in logs | no | - | OK |
| Package boundaries | yes | `core` imports only itself; lazy table avoids the state.ts/kind-profile.ts import cycle | OK |
| Docs/glossary | yes | `CONTEXT.md` defines Kind Profile | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| Lazy `table()` hides a circular import; a future eager use at module load would fail | no | no fix – commented in code, test imports through index |
| `releaseForm` and `canon` have no reader yet | story says ST-149/ST-150 | no fix – intended |
| `boundedScript` meme message label `'a meme'` is returned for any kind with a limit | listed as open point | no fix – only meme has a limit |
| Unknown kind string at runtime (hand-edited yaml) | schema enum rejects before | no fix |

No merge blockers.

Verdict: accepted
