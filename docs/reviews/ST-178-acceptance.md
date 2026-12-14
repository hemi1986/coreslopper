# Acceptance – ST-178: Provider facts live in one table
Date: 2026-12-14 · Tests run: `npx vitest run tests/provider-table.test.ts` → 8 passed; `npm test` → 2721 passed, 28 skipped (220 files passed, 7 skipped); `npm run typecheck` → green; `npm run schema` → no diff (`git status` clean) · Preview: none

Type is `chore`: no Gherkin scenarios (`check-scenarios.ts`: 0/0, traceability OK). The four acceptance checklist items are checked against evidence instead.

## Scenarios
| Checklist item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| 1. Core exports one provider table; schema enums derived from it | `packages/core/src/provider-table.ts` (`PROVIDER_TABLE`), `schema.ts` (`providerNames(group)`); `tests/provider-table.test.ts` "derives the provider enums of the schema…" asserts the literal option lists of all five enums | Yes, literals asserted, not recomputed | OK |
| 2. No other file lists provider names to decide what a provider may do; CLI options, `FREE_PER_GENERATION`, `LENGTH_FROM_AUDIO`, wizard lists (server, board), board "free" labels read the table | `index.ts`, `npx.ts`, `init.ts`, `generate.ts`, `board-wizard.ts`, `board/wizard.js`, `board/models.js` all read the table (diff checked). Tests: "lists the mock first…", "knows which providers cost nothing…", "sends the table to the board…" | Mostly. `packages/cli/src/onboarding.ts:389-402` still hand-writes the `init` provider choice (`mock`, `fal`, `higgsfield`, `topview` with labels, hints and `.env` names) and `:329` `CLOUD_LABELS`; `:416` hand-writes `comfyui` as the local video choice. This is the CLI's provider options, named in the item | **Gap (blocker)** |
| 3. A test fails when a provider name appears in a hand-written list of two or more providers outside the table and its tests | `tests/provider-table.test.ts` "keeps every list of two or more providers in packages/ inside the table" + the detector's own unit test | Detector finds string-literal neighbours and `"a \| b"` text. It is blind to a list whose entries are objects (`{ value: 'fal', … }, { value: 'higgsfield', … }`), which is exactly what `onboarding.ts` still has, so the test is green while item 2 is violated | **Gap (blocker, same cause as 2)** |
| 4. `npm test` and `npm run typecheck` green without a changed expectation; `npm run schema` no diff | Ran all three. The diff adds only `tests/provider-table.test.ts`; no existing test file is touched | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Behaviour unchanged | yes | Provider option sets, order (mock first), free and length-from-audio sets are asserted as literals and equal the removed lists. Two tiny exceptions are listed below (whitespace-only `FAL_KEY`/`COMFYUI_URL`) | OK, remark |
| Journal entry for commands | no (refactor, no new command) | – | n/a |
| Texts from the message catalogs | yes (board "free" labels) | Labels are still in the board's de/en dictionaries, now keyed by kind (`local`, `rented`, `mock`) instead of provider name | OK |
| No personal data in logs / exposed | yes | The table sent to the board holds provider names, kinds and `.env` variable names only, never values; board is local-only | OK |
| Package import direction | yes | `providers` imports only `core`; `core` imports nothing (`providerConfigured` in providers, table in core) | OK |
| Docs / metrics committed | yes | story checklist ticked, `docs/stories/metrics/ST-178.json` committed | OK |
| Usable at design size, list speed | no (no new screen, lists of six names) | – | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| `onboarding.ts` `init` prompt (`--visual` options, `CLOUD_LABELS`, local ComfyUI choice) hand-lists the providers | Yes: story AC 2 ("the CLI's provider options") and AC 3 | **fix now.** Build the choices from `providersOfKind('mock', 'cloud')` and `providersOfKind('local')`, keep labels/hints in a name-keyed map (or add a `label` to the table), take the "needs `<ENV>`" hint from the row's `env`. Then widen the detector to also flag object-list entries (e.g. count provider-name literals within one bracketed list) so item 3 holds. If the user prefers to keep the labels where they are, change AC 2 and AC 3 instead, but do not leave them ticked as written |
| `patch.ts:92` `provider === 'comfyui' \|\| provider === 'mock'` decides "local, no aspect ratio" | Not a list by the story's test; excludes `vast`, so it is not `freePerGeneration`. It is provider routing, out of scope ("provider-specific routing in `generate.ts`", rest of HS-100) | no fix – routing, HS-100 remainder; not a facts list |
| `vast.ts` `join(repoRoot(), 'comfyui/vast')` was changed from `'comfyui', 'vast'` | Not a rule. It reads like a way to get past the detector, the behaviour is identical on every platform | no fix – harmless; a comment would do |
| Whitespace-only `FAL_KEY` or `COMFYUI_URL` now counts as "not set up" (`providerConfigured` trims; before `Boolean(env.X)`) | No rule | no fix – matches what `VAST_API_KEY` already did; effect is a correct "no key" hint |
| Board wizard-options test only covers `boardCatalog().providers`, not that `wizard.js` renders from `options.models.providers` | No rule | no fix – the existing wizard tests pass unchanged and read the same path |
| Merge blockers (security, 5xx on client input, rule bypass) | – | none found: no new input path, the CLI validation accepts exactly the old sets |

## Verdict
**not accepted.** Checklist items 2 and 3 are ticked but `onboarding.ts` still keeps a hand-written provider list that the detector cannot see. Fix it (or change the two items), then re-check. Everything else is in order: 8 new tests and the full suite pass, typecheck and schema are clean, and no existing expectation changed.

Findings: blocker 1 (item 2 and 3 share one cause, counted once), major 0, minor 3, question 0. Merge blockers: 0.

---

# Round 2 (after fix commit e2f8cea2)
Date: 2026-12-14 · Tests run: `npx vitest run tests/provider-table.test.ts tests/board-provider-table.test.ts` → 16 passed; `npm test` → 2729 passed, 28 skipped (221 files passed, 7 skipped); `npm run typecheck` → green; `npm run schema` → no diff (`git status` clean) · Preview: none

## Round-1 blocker
| Finding | Check | Result |
|---|---|---|
| `onboarding.ts` hand-writes the `init` provider choice, `CLOUD_LABELS` and the local ComfyUI choice | The `--visual` prompt is now `VISUAL_PROVIDERS.map(...)` (= `providersOfHosting('mock', 'cloud')`), label from the row's `label`, hint from its `env`. The video prompt takes the local choices from `providersOfHosting('local')`. `CLOUD_LABELS` is gone. `grep` of `onboarding.ts`, `index.ts`, `npx.ts` and `board/*.js` finds only per-provider branches (`video === 'comfyui'`, `image === 'fal' \|\| video === 'fal'`: one provider asked whether its key is needed), no list | Fixed |
| The detector was blind to a list of objects | `providerLists` now flags any `[...]` holding two or more different provider names (objects, comments inside the list) and chains of comparisons (`p === 'a' \|\| p === 'b'`, except in `generate.ts`, named in the test as HS-100 routing). Unit tests cover the object list, the comment inside a list, a single-name list (no hit) and the chain. The whole-tree test passes | Fixed |

## Scenarios
| Checklist item | Evidence | Really checked? | Result |
|---|---|---|---|
| 1. One table in core; schema enums derived | unchanged since round 1; the `hosting`/`label` rename is covered by the literals in "names every provider once, with its hosting…" | Yes | OK |
| 2. No other file lists provider names for what a provider may do | `onboarding.ts` now reads the table; `patch.ts` chain was rewritten to read the table (its test and the detector agree) | Yes | OK |
| 3. A test fails on a hand-written list outside the table | Detector widened as above; the scan of `packages/{core,providers,cli,remotion}/src` is green, and its own tests show the shapes it must catch | Yes | OK |
| 4. `npm test`, `typecheck` green without a changed expectation; `schema` no diff | Ran all three. `git diff` against the base touches only `tests/provider-table.test.ts` and `tests/board-provider-table.test.ts`, both new | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Behaviour unchanged | yes | Option sets and order asserted as literals; the `init` prompt offers the same providers. Texts differ in one place, see minor 1 | OK, remark |
| Texts from the message catalogs | yes | `label` is a provider's own name (`fal.ai`, `Higgsfield`), not a translatable sentence; the board's free labels still come from its de/en dictionaries | OK |
| Package import direction | yes | `cli` imports `providerFacts`/`providersOfHosting` from `core` only | OK |
| No personal data exposed | yes | the table sent to the board carries names, labels, hostings and `.env` names, no values | OK |
| Docs / metrics committed | yes | unchanged | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| The local choice of the `init` video prompt had the hint "workflows from comfyui/workflows/, free; lip-sync…"; it is now the generic "runs on your GPU, free; lip-sync…" | No rule; the story says behaviour does not change, but this is help text | no fix – generic wording fits the second local provider (ST-179); no test pins the old text |
| `vast.ts` path written as `'comfyui/vast'` to get past the detector (round 1) | No rule | no fix – identical on every platform; the detector's doc comment now names this exact case |
| Merge blockers (security, privacy, 5xx on client input, rule bypass) | – | none found; no new input path, `validateChoice` accepts the same sets |

## Verdict
**accepted with remarks.** The round-1 blocker is fixed in both parts (the CLI's provider options read the table, the detector sees object lists and comparison chains), all four checklist items hold, and the full suite, typecheck and schema are clean.

Findings: blocker 0, major 0, minor 1 (changed local-choice hint text), question 0. Merge blockers: 0.
