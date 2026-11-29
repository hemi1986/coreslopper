# Acceptance – ST-079: Pick provider and model for keyframes, clips and lip-sync in the wizard
Date: 2026-11-29 · Tests run: `npx vitest run tests/model-choice.test.ts tests/vast-new-production.test.ts` → 15 passed, 0 failed; `tests/board* runtime-files schema*` → 186 passed; `npm run typecheck` green; `npm run schema` leaves no diff · Preview: none

## Checklist (type: task – no Gherkin; every item needs evidence)
| Item | Evidence (tests/model-choice.test.ts) | Really checked? | Result |
|---|---|---|---|
| The three wizards show the three rows; a provider change refills its model list with models and prices | "the music video / series / meme wizard shows the three rows…" (l.176-195) renders the real `wizard.js`, asserts labels, the follow line, option lists with literal prices ($0.05/image, $0.063/s, local – free) | Yes | OK |
| A new music video's `project.yaml` has `providers.*` and `model_choice` as picked | "a music video gets the providers and model_choice as picked" – `createVideoProject`, reads config back; series and meme variants too; CLI path writes none | Yes, literals | OK |
| A new episode gets its series' `model_choice` | "a series writes it, and a new episode … gets the same model_choice" | Yes | OK |
| `validate-file` rejects `clip: { fal, unknown/model }` listing allowed models | "rejects model_choice.clip … in project.yaml and series.yaml" via `validateChangedFile` | Yes (message regex names purpose, provider, allowed) | OK |
| Schema regenerated, texts in German and English | `npm run schema` gives no diff; `de` and `en` blocks both carry the new strings | Yes (texts read in the diff) | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from message catalogs | Yes | `addStrings` de/en for every new label, units, follow line | OK |
| Catalog from `config/models.yaml`, not duplicated | Yes | `modelCatalog(loadModelsConfig)` served by `wizardOptions` | OK |
| Untrusted input (`/api/new/*` body) | Yes | `modelChoiceInput` parses with `ModelChoiceSchema`, rejects non-objects, missing purposes, off-catalog models, and a provider field that disagrees; `null` means no choice | OK |
| Authorization | Yes | Existing board routes unchanged; no new route | OK |
| Journal entry / personal data in logs | n/a | No new command, no personal data | OK |
| Design size / list performance | Marginal | A select-only form group | OK |
| Typecheck, full board tests | Yes | Green | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| A hand-edited `project.yaml` where `model_choice.clip.provider` differs from `providers.video` – `validate-file` checks only the catalog | ADR 0060 does not say; ST-080 consumes the choice | question (settle in ST-080) |
| Provider without credentials is chosen in the model rows (it is shown with "(no access in .env)" as today) | Story: "not offered, as today" – same behavior as before | question, no change |
| Provider with no catalog entry for a purpose (e.g. keyframe at vast) | Shows "(no model in config/models.yaml)" and a disabled select; the server rejects it on submit | question: whether the wizard should hide such providers |
| `model_choice` as null, string or array through the API | Rejected with `ValidationError`, no 5xx | none |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 3. Merge blockers: 0.
