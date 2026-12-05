# Acceptance – ST-108: A workspace's local motion kit joins the motion registry
Date: 2026-12-05 · Tests run: `CORESLOPPER_RENDER_TESTS=1 npx vitest run -t "ST-108"` → 4 passed, 0 failed; the same switch on `tests/local-motion`, `tests/local-motion-render`, `tests/webpack-override` → 24 passed; on the `motion-fx`, `motion-2d`, `prodkit` and `thumbnail` render files → 12 passed; `npm test` → 1805 passed, 14 skipped (opt-in), 0 failed; `npm run typecheck` green; `boundary-check.ts` 0 violations; `check-scenarios.ts ST-108` 4/4 · Preview: none

Base `marathon/2026-12-05-2`, head `6d611f4`. Probes ran on copies of the head and the base in the session scratch folder, through the real CLI (`tsx packages/cli/src/index.ts`), the bundled npx CLI on plain Node, and the Remotion CLI with `remotion.config.ts`.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A local component is a known motion component | `tests/local-motion.test.ts` | Yes. Real manifest file, motion shot `shot-001` of "PulseCard", `validateProject`; passes, and the registry lists exactly `PulseCard` as local | passed |
| A local component with a built-in name is refused | `tests/local-motion.test.ts` | Yes. Manifest names "TitleCard"; `ValidationError` whose message names "TitleCard" and `local/motion/manifest.ts` and says it is built in | passed (see MB1, MB2 for look-alike names) |
| A manifest name without a component is refused | `tests/local-motion-render.test.ts` (opt-in) | Yes. Manifest names two, the module pairs one; a real `renderProject` still; message `"ScoreBug" has no component in local/motion/index.ts` | passed |
| Without a local motion kit nothing changes | `tests/local-motion-render.test.ts` (opt-in) | Mostly. No `local/`; validate and still on a copy of the demo. "As before" is asserted only as a non-empty file (R1). Checked by hand: the still of frame 130 is byte for byte the same at base and head (sha256 `2e716390…`) | passed |

## Rule violations (merge blockers)
Neither gap replaces a built-in component: every lookup is exact, so `TitleCard` still means the built-in one. What gets around the refusal is a second component whose name reads as a built-in one, and a shot that was refused as unknown before this story now validates against it.

| # | Gap | Rule | Tag | Recommendation |
|---|---|---|---|---|
| MB1 | A manifest naming `'TitleCard '` (trailing space) loads, and a shot with `component: "TitleCard "` validates (tried with the CLI) | "A local name equal to a built-in one is refused at load"; invariant "One name is one component" | merge-blocker: rule-bypass | **fix now**: refuse a local name with surrounding whitespace in `localMotionManifest` (`packages/core/src/motion-registry.ts:82`), through the existing `ValidationError` naming the file. Validation and the bundle both pass through it |
| MB2 | A manifest naming `titlecard` loads beside `TitleCard` (tried with the CLI) | same | merge-blocker: rule-bypass | **fix now**: in `mergeMotionRegistry` (`motion-registry.ts:95`), compare local with built-in names without regard to case and refuse through the existing clash message. If look-alikes by case should be allowed, that is the user's decision, not one to take in code |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Design size, list speed | no | `ui: false`, no screen | n/a |
| Journal entry / state per command | no | loading the registry changes no state | n/a |
| Messages | yes | English, typed `ValidationError`, each names the file and the names; the CLI prints one line and exits 1 | OK |
| No personal data in logs | yes | no log line added; a load error repeats the loader's message, which can hold a local file path, as other errors do | OK |
| Security advisories | no | no dependency change | n/a |
| Input that crashes | yes | `export default null`, `null` entry, empty file, syntax error, throwing module, component module without manifest, misspelt flag: each refused with a message, no stack trace | OK |
| Both CLI entry points load a TypeScript manifest | yes | `tsx` CLI and the bundled npx CLI on plain Node 24 (valid kit passes, built-in name refused). Node 22 was not tried | OK |
| Render bundle and Studio config | yes | mismatched kit refused by `render --still` and by the Remotion CLI with `--config=packages/remotion/remotion.config.ts`; the fixed kit renders with the same webpack cache | OK |
| Types of `defineMotionComponents` catch a missing name | yes | `tsc` on a scratch kit: TS2345, `ScoreBug` missing (but see R4) | OK |
| Docs, runtime classification, schema | yes | `packages/remotion/README.md` updated; new files are under `packages/` and `tests/`, `runtime-files` test green; no schema change | OK |

## Remarks (minor)
| # | Remark | Recommendation |
|---|---|---|
| R1 | The test of scenario 4 asserts `size > 0`, not that the still is as before. A renderer change without a kit would pass it | Compare with a stored reference or pixel values, or accept the manual check above |
| R2 | The tests of scenarios 3 and 4 are skipped in `npm test` and in CI (CI sets the switch for `thumbnail-render` only). The pure tests of `withLocalMotion` cover the refusal in CI, not the bundle wiring | Add the file to the CI render smoke step |
| R3 | From this story on a local component validates, but `ShotRenderer` still reads the built-in registry: a local motion shot draws `TitleCard` and a local overlay is left out, without a word. Out of scope here (ST-111, ST-112) | Do not release between ST-108 and ST-112 |
| R4 | The Context says a workspace's typecheck catches a manifest and module that differ. `tsconfig.json` does not include `local/` yet; ST-114 plans it | Covered by ST-114 |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Long-running board, manifest split over files: a change in a file the manifest imports is not read again, not even after touching the manifest (tried under `tsx`: the old names stay). A change in the manifest itself is read | No rule. The test "reads a changed manifest again, as the running board does" covers the one-file case only | question |
| A local overlay entry is checked for nothing but its name: `props: {formats: 5}` validates | ST-109 gives local overlay props their schema; `formats` is a placement prop no local schema may know | question (ST-109 / ST-112) |
| A manifest entry with the empty name `''` (or another name that is no identifier) loads | No rule. The fix of MB1 could cover it | question |
| Remotion Studio decides the two aliases when it starts: a kit file created while it runs is not seen until a restart (read from the code, not tried) | No rule | question |

## Verdict
**not accepted** – all four scenarios have real tests and pass, but the refusal of built-in names is got around by whitespace and by case (MB1, MB2).

Findings: blocker 2 · major 0 · minor 4 · question 4. Merge blockers: 2.
