# Acceptance – ST-179: The tela provider, its models and three clip operations enter the model catalog
Date: 2026-12-14 · Tests run: `npx vitest run tests/tela-catalog.test.ts tests/provider-table.test.ts tests/board-provider-table.test.ts tests/model-catalog-workflows.test.ts tests/runtime-files.test.ts` → 102 passed, 0 failed; full `npm test` → 2753 passed, 28 skipped, 0 failed; `npm run typecheck` green; `npm run schema` re-run leaves no diff · Preview: none

The story is a `task`: it has no Gherkin scenarios, so `check-scenarios.ts` reports 0/0 and traceability is OK. Each acceptance checklist item is checked for evidence instead.

## Scenarios (checklist items)
| Item | Test (file) | Really checked? | Result |
|---|---|---|---|
| tela model choice resolves `image_to_video`, `reference_to_video`, `video_edit`, `video_extension`, `video_dub` to `tela/minimax-h3`, `video_upscale` to `tela/relayvsr` | `tests/tela-catalog.test.ts` "resolves the clip operations and the three new ones to tela/minimax-h3, the restore pass to tela/relayvsr" | Yes. It goes through `resolveOperation` with a project config holding `model_choice.video` and expects the literal ids from the story. It also checks `lipsync` on tela. | OK |
| Stills resolve to the image provider's default and audio to `comfyui`; a plain `comfyui` project resolves nothing to `tela` | same file, "resolves stills to the image provider's default and every audio operation to comfyui" and "resolves no operation to tela for a project without a model choice on tela" | Yes. `text_to_image` gives `comfyui/ideogram-4.6`, and all four audio operations give `comfyui/`. The plain project loops over `MODEL_OPERATIONS` and skips the three tela-only ones, which fail by design. | OK |
| The three clip operations fail with the message naming `tela`, no fallback to `comfyui` | same file, "fails a clip operation only tela offers with the providers that offer it, and never falls back to comfyui" | Yes. Exact message regex "comfyui has no video_edit model in config/models.yaml; pick one of tela in model_choice.video_edit." for each of the three. It also checks a `fal` group pick. I confirmed the same output through the real `npm run cli -- models demo`. | OK |
| Catalog schema refuses a tela audio model, an unlisted `requires` entry, and two defaults | same file, "the catalog schema" (4 tests); `modelsConfigWithSets` is exercised through `loadModelsConfig` on a copied config with `no-such-set` | Yes. The messages are asserted. The unlisted set is refused when the file is loaded, and the error text names the set. Zero defaults, `control`/`requires` on a non-tela model and an invalid `h3` value are refused as well. | OK |
| Every file of `config/tela-models.yaml` names repository, licence and size; every required set exists | same file, "config/tela-models.yaml" (6 tests) | Yes. Per file it checks the repository format, licence, an https licence page and size > 0. Required sets are compared against the keys of the file, and both `minimax-h3-int4` and `minimax-h3-controlnet` are asserted as required by no operation. | OK |
| `npm run schema` run, `schema/` committed; `docs/providers.md` lists tela models and licences | no test; evidence: `npm run schema` leaves no diff, `schema/models.schema.json` and `schema/tela-models.schema.json` are in the diff, `docs/providers.md` has the new section | The table has all nine models with their licences, the sets, and the h3/control/requires fields. | OK |
| `scripts/runtime-files.mjs` ships `config/tela-models.yaml` | `tests/runtime-files.test.ts` "ships the model sets of the tela provider with the catalog" | Yes. The whole `config/` directory is on the shipped list, and `runtimePath` returns the literal path. | OK |
| Task 1–6 details not in the checklist: provider table row, `providerConfigured` with `TELA_URL` or binary, `operationOfItem` mapping, `h3` on `vast`, nine models at price 0, `models <project>` output, `validate-file` | `tests/provider-table.test.ts`, `tests/board-provider-table.test.ts`, `tests/model-catalog-workflows.test.ts`, `tests/tela-catalog.test.ts` | Yes, with literals from the story (default sets, operations per model, 27 s, notes with licence). I ran `validate-file` by hand: `tela` in `providers.image/video` and in `model_choice` is accepted, `providers.audio: tela` is refused. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at design size / lists fast | partly: catalog and `models` output only | `models` prints 17 lines; no list of realistic size is involved | OK |
| Every command writes its journal entry | no: no command is added | the story adds data, schema and a table row | n/a |
| Texts from the message catalogs | yes: board operation names | `packages/cli/src/board/models.js` has `video_edit`, `video_extension`, `video_dub` in de and en ("Clip edit", "Clip extension", "Clip dub", as ST-202 words them) | OK |
| No personal data in logs | yes | the new error messages carry only provider, model and set names | OK |
| Package import direction, boundaries | yes | `typecheck` and `tests/package-boundaries` in the full run are green; `core` imports nothing new | OK |
| Glossary and docs | yes | `Tela`, `Model Set`, `Control Video`, `H3 Prompt` are in `CONTEXT.md`; `docs/providers.md` updated | OK |
| Shipping, schema regeneration | yes | see checklist rows above | OK |
| Licence facts, no weights committed | yes | `config/tela-models.yaml` names the licence and page per file, and `gated` for Ideogram only; no model file in the diff | OK |
| Critical security advisories | no new dependency | none | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| `providers.video: tela` (or a tela model choice) is accepted, and the board wizard already lists `tela` (`tests/board-provider-table.test.ts`), but `createProvider('tela')` throws "The tela provider cannot generate yet". A project created now fails at `generate`, with an explicit error. | The story's Out of Scope says "Running anything on Tela (ST-185 and later)". `docs/providers.md` states the interim message. The failure is a clean thrown error, not a crash on malformed input. | no fix – a deliberate interim state; ST-185 builds the adapter and ST-202 reworks the board offer. |
| `models <project>` for every project on a cloud, `mock` or `comfyui` provider now prints three `✖` lines (video_edit, video_extension, video_dub) | Required by the checklist: no fallback to `comfyui`, the message names `tela`. | no fix – intended; the message tells the user what to pick. |
| A per-operation pick `model_choice.video_edit: tela/viggle-remake` resolves to tela while `providers.video` is `comfyui`. A `video: tela/relayvsr` group pick resolves `image_to_video` to the provider's default `tela/minimax-h3`. | Matches the glossary: "optionally another model for a single Catalog Operation" and "what the chosen provider cannot do runs on the provider's default". | no fix – consistent with ADR 0062; the GPU handover between providers belongs to later stories. |
| The catalog does not name the control set (`minimax-h3-controlnet`) an operation with `control: true` needs. The link lives on the set (`control: true`), and the test comment states it. | Story task 3/4 only says that `control: true` marks the operation and the set exists. | no fix – ST-196 and ST-180 consume the link; no ambiguity today. |
| Licence ids are spelled differently for the same licence (`minimax-h3-community-license-agreement` vs `minimax-h3-community-license`) | none | no fix – cosmetic; the licence pages are right. |
| Hostile input: `null`, `{video_edit: null}`, `" Tela"` (case/space), `providers.audio: tela`, a duplicate key in `project.yaml` | Merge-blocker checklist. | No 5xx and no crash: the schema refuses the first four with `invalid`, and `tela` is never accepted in a variant spelling. A duplicate YAML key is rejected as before, unrelated to this story. |

## Verdict
accepted with remarks

No scenario lacks a real test, no test fails, and no rule is violated. The remarks are minor and none needs a fix in this story. Merge blockers: 0.

Findings: blocker 0, major 0, minor 3 (interim `tela` offer before the adapter, `✖` lines in `models` for non-tela projects, licence-id spelling), question 0. Merge blockers: 0.
