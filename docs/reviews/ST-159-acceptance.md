# Acceptance – ST-159: The surface catalog and its validator
Date: 2026-12-13 · Tests run: `npx vitest run tests/surface.test.ts tests/runtime-files.test.ts tests/board-production.test.ts tests/board-shell-characterization.test.ts` → 62 passed; `npm test` → 2242 passed, 23 skipped, 0 failed; `npm run typecheck` → clean · Preview: none

Tech task: no Gherkin; every checklist item is checked for evidence (`check-scenarios.ts`: 0/0 scenarios, traceability OK).

## Scenarios (checklist items)
| Item | Test / evidence (file) | Really checked? | Result |
|---|---|---|---|
| Vendored schemas name their commit, THIRD_PARTY lists Apache-2.0, runtime-files green | `packages/core/src/surface/a2ui/SOURCE.md` (commit 0ceb6de7…), `docs/THIRD_PARTY.md` section, LICENSE; `tests/runtime-files.test.ts` "ships the vendored A2UI schemas…" | Yes: all 4 schemas, LICENSE, SOURCE.md and the catalog are classified; test green | OK |
| Catalog validates against vendored `catalog_definition.json` | `tests/surface.test.ts` "validates against the vendored catalog_definition.json" (+ id literal) | Yes, Ajv with vendored common_types; id asserted as literal | OK |
| Basic Catalog parts unchanged | `tests/surface.test.ts` "takes its Basic Catalog components … unchanged" | Yes, deep-equal against vendored basic catalog, component list literal | OK |
| 4 valid fixtures pass with no fault | 4 tests in "valid surfaces" (3 images + note + Button; ChoicePicker; text with 2 Buttons; report with Video) | Yes, `toEqual([])` through `validateSurface` | OK |
| Each invalid fixture returns its fault with the JSON pointer | 14 tests in "faults" (Tabs, 0.9, two roots, missing child, 201 components, 25 media, 257 KB, https URL, state.json, ../, missing file, functionCall, question without event, report with event) | Yes; pointers are literals. Boundaries tested too (200 passes, 24 media pass). Existence/state.json go through the real `boardServesFile` | OK |
| Two faults both returned | "returns both faults of a document with two faults" | Yes, both pointers asserted in order | OK |
| File property names listed in `## Open Points` | Story `## Open Points` (url, posterUrl); test "reads the files … from the Basic Catalog property names" | Yes | OK |
| `npm test` and typecheck green | full run above | Yes | OK |
| One served-file rule moves to core; route tests unedited | `packages/core/src/board-files.ts`, `release-board.ts` imports it; `tests/board-production.test.ts` and `board-shell-characterization.test.ts` pass, no diff in them | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at design size, lists fast | No (no UI) | – | n/a |
| Journal entry per command | No (no command) | – | n/a |
| Message catalogs | No (fault sentences are an English API for agents; no UI text) | – | n/a |
| No personal data in logs | Yes | validator logs nothing; fault messages echo only the offending path/id from the document | OK |
| Third-party licence | Yes | Apache-2.0 LICENSE shipped, THIRD_PARTY.md, Ajv MIT noted | OK |
| Crash on client input | Yes | Fuzzed (scratch test, removed): `null`, numbers, `[null]`, `createSurface: null`, `components: {}`, components with `__proto__`/`constructor`/`toString` as id or type, candidates as string/null, `url: null`, non-object children → no throw, faults returned | OK |
| Dependency on Ajv | Yes | `ajv ^8.20.0` in root `package.json`; imports from core resolve | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| Path with a `.` segment (`assets/./a.png`) or other case (`Assets/a.png`) | Story forbids scheme, `//`, `..` only; `servesFile` decides the rest, and the caller's predicate (not the validator) checks existence | no fix – the injected function is the authority; ST-160 must pass a function that checks existence on disk |
| Path-escape through a symlink inside the project | Not in the story | question: the existence check lives in the caller (ST-160); no fix here |
| Series surfaces (a surface shows its own series' files) | Out of Scope names it; `boardServesFile` has the `series` owner | no fix – the caller picks the owner |
| Document with `updateComponents` before any component exists, only `createSurface` with no `root` | Covered: "No component has the id root" | no fix |
| Non-ASCII text near 256 KB | Size is counted in UTF-8 bytes (Open Points) | no fix |

## Findings
Blocker 0 · Major 0 · Minor 0 · Question 0 · Merge blockers 0

## Verdict
accepted
