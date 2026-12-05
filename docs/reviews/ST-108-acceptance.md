# Acceptance – ST-108: A workspace's local motion kit joins the motion registry
Date: 2026-12-05 · Tests run: `CORESLOPPER_RENDER_TESTS=1 npx vitest run -t "ST-108"` → 4 passed, 0 failed; `npm test` → 1813 passed, 14 skipped (opt-in), 0 failed; `npm run typecheck` green; `boundary-check.ts` 0 violations; `verify.ts` passed; `check-scenarios.ts ST-108` 4/4 (render files: see below) · Preview: none

Second round. Base `marathon/2026-12-05-2`, head `1479bd6`; fix pass `403b0d1..6df5e30`. Probes ran through the real CLI (`tsx packages/cli/src/index.ts`) and the Remotion CLI with `remotion.config.ts`, in a scratch workspace.

Render files with `CORESLOPPER_RENDER_TESTS=1`: `motion-fx`, `motion-2d`, `prodkit`, `thumbnail` together → 12 passed. With eight files at once (these four, `local-motion`, `local-motion-render`, `webpack-override`, `motion-registry`) → 50 passed, 2 failed, in two runs, not the same two tests both times; the captured message is "Timed out after 30000ms while setting up the headless browser". `prodkit` and `motion-fx`, which failed in the first run, then passed serially (6/6). Taken as load on this machine, not as a defect of the story.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A local component is a known motion component | `tests/local-motion.test.ts` | Yes. Real manifest file, motion shot `shot-001` of "PulseCard", `validateProject`; passes, and the registry lists exactly `PulseCard` as local | passed |
| A local component with a built-in name is refused | `tests/local-motion.test.ts` | Yes. Manifest names "TitleCard"; `ValidationError` whose message names "TitleCard" and `local/motion/manifest.ts` and says it is built in | passed |
| A manifest name without a component is refused | `tests/local-motion-render.test.ts` (opt-in) | Yes. Manifest names two, the module pairs one; a real `renderProject` still; message `"ScoreBug" has no component in local/motion/index.ts` | passed |
| Without a local motion kit nothing changes | `tests/local-motion-render.test.ts` (opt-in) | Mostly. No `local/`; validate and still on a copy of the demo. "As before" is asserted only as a non-empty file (R1). Checked by hand again: the still of frame 130 is byte for byte the same at base and head (sha256 `d2964e31…`) | passed |

## Merge blockers of the first round
| # | Gap in round 1 | Now | Evidence |
|---|---|---|---|
| MB1 | A manifest naming `'TitleCard '` loaded | fixed | CLI refuses leading and trailing space, tab, newline, NBSP, BOM, ideographic space, `'titlecard '` and a local twin `'PulseCard '`, each in one line naming the file and the name. The bundle refuses it too. Tested in `tests/local-motion.test.ts` |
| MB2 | A manifest naming `titlecard` loaded beside `TitleCard` | fixed | CLI refuses `titlecard`, `TITLECARD`, `neonSign`, `Lottielayer` with the built-in message. The bundle refuses it too. Tested in `tests/local-motion.test.ts` |

No merge blocker is open.

## Did the fixes break anything?
| Check | Result |
|---|---|
| A valid kit (props schema, one overlay) | loads in the bundle; a CLI still of the demo with it is byte for byte the one without a kit |
| `export default null` in `manifest.ts`, with and without `index.ts` | validation and bundle now give the same refusal, "does not export a motion manifest" |
| `export default null` in `index.ts` | the bundle refuses it, "does not export its components" |
| A paired or empty paired registry as the manifest; a component without a manifest entry | refused, naming the file or the name |
| Input that crashes: `null`, number, string, list, boolean, `undefined`, `Map`, `null` entry, `props: null`, `dataFiles: null`, empty file, syntax error, `throw`, `throw null`, component module alone | each a typed refusal, exit 1, no stack trace |
| Kit aliases of the webpack override | now covered in the default suite (`tests/webpack-override.test.ts`) |

The Remotion CLI probe with a valid kit, and without a kit, ends in a font 404 after the bundle loaded: it runs without the public folder that `render` prepares. The refusals above happen before that. The bundled npx CLI was not rebuilt in this round; `packages/cli` is unchanged since round 1, where it was checked.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Design size, list speed | no | `ui: false`, no screen | n/a |
| Journal entry / state per command | no | loading the registry changes no state | n/a |
| Messages | yes | English, typed `ValidationError`, each names the file and the names | OK |
| No personal data in logs | yes | no log line added; a load error repeats the loader's message, which can hold a local file path | OK |
| Security advisories | no | no dependency change | n/a |
| Input that crashes | yes | see the table above | OK |
| Render bundle and Studio config | yes | refusals reproduced with the Remotion CLI and `--config=packages/remotion/remotion.config.ts`; `render --still` with a valid kit | OK |
| Docs, runtime classification, schema | yes | `packages/remotion/README.md` updated; `runtime-files` test green in `npm test`; no schema change | OK |

## Remarks (minor)
| # | Remark | Recommendation |
|---|---|---|
| R1 | The test of scenario 4 asserts `size > 0`, not that the still is as before (open from round 1) | Compare with a stored reference or pixel values, or accept the manual check |
| R2 | The tests of scenarios 3 and 4 are still skipped in `npm test` and CI. The alias wiring is now covered by default; the real render is not | Add the file to the CI render smoke step |
| R3 | A local component validates, but `ShotRenderer` still reads the built-in registry: a local motion shot draws `TitleCard` and a local overlay is left out, without a word. Out of scope (ST-111, ST-112) | Do not release between ST-108 and ST-112 |
| R4 | A workspace's typecheck does not include `local/` yet, so it does not catch a manifest and module that differ | Covered by ST-114 |
| R5 | Names that only look like a built-in still load: with a zero-width space or joiner (`TitleCard` + U+200B or U+200C), or a fullwidth letter. So do `''` and `Title Card`. None replaces a built-in and every lookup is exact. Not tagged: neither case nor whitespace, and reaching one takes a deliberately odd key in the user's own code | If wanted, allow identifiers only (`^[A-Za-z][A-Za-z0-9_]*$`) in `manifestProblems` |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Two local names that differ in case only (`PulseCard`, `pulsecard`) both load | No. The story refuses a local name equal to a built-in one; "One name is one component" names that case and a manifest/module mismatch. Both entries are the user's own, side by side in one file | question |
| Long-running board, manifest split over files: a change in a file the manifest imports is not read again (round 1; loader unchanged) | No rule | question |
| A local overlay entry is checked for nothing but its name | ST-109 gives local overlay props their schema | question (ST-109 / ST-112) |
| Remotion Studio decides the two aliases when it starts: a kit file created while it runs is not seen until a restart (read from the code, not tried) | No rule | question |

## Verdict
**accepted with remarks** – both merge blockers of round 1 are fixed, all four scenarios have real tests and pass, and the fixes broke nothing that was checked.

Findings: blocker 0 · major 0 · minor 5 · question 4. Merge blockers: 0.
