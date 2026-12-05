# Acceptance – ST-110: A local component's project data files and project files are checked
Date: 2026-12-05 · Tests run: `npx vitest run -t "ST-110"` → 3 passed / 0 failed; `npx vitest run tests/local-motion-files.test.ts` → 30 passed / 0 failed; `npm test` → 1852 passed / 1 failed / 14 skipped (the failure is an `afterEach` hook timeout in `tests/series-status.test.ts`, unrelated to this story; that file passes alone, 3/3); `npm run typecheck` → passed · Preview: none

Base ref: `marathon/2026-12-05-2`. Traceability: `check-scenarios.ts ST-110` reports 3/3 scenarios covered.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A project data file that does not fit its schema is refused | `ST-110: A project data file that does not fit its schema is refused` (`tests/local-motion-files.test.ts`) | Yes. Given: a local manifest with `PulseCard`, data file `scoreboard.yaml`, a number `score` per team, and a project file with `score: ten` for the first team. When: `validateProject`, the entry point behind the `validate` command. Then: refused with a `ValidationError` whose message contains the literal `scoreboard.yaml teams.0.score: `. | passed. Black box through the CLI `validate`: exit 1, `scoreboard.yaml teams.0.score: Invalid input: expected number, received string.` |
| A missing project file of a local component is refused | `ST-110: A missing project file of a local component is refused` (same file) | Yes. Given: `PulseCard` with `assets: ['image']`, `shot-005` (a motion shot of the demo) with `motion.local.image: assets/local/missing.png`; the workspace copy leaves out `assets/`. When: `validateProject`. Then: the full literal message with shot, component, field and path. | passed. CLI: exit 1, `Shot "shot-005" PulseCard motion.local.image: assets/local/missing.png does not exist.` |
| A project without the data file validates | `ST-110: A project without the data file validates` (same file) | Yes. Given: `PulseCard` declares `scoreboard.yaml`, the demo project has no such file, `shot-003` (a motion shot) uses `PulseCard`. When: `validateProject`. Then: it resolves, the shot keeps `PulseCard`, `localData` is `{}`. | passed. CLI with a `PulseCard` shot and no data file: exit 0. |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size (G1, 1440 px) | no | `ui: false`; no board page changed | – |
| Lists fast with realistic data | no | no list; one existence check per named file and one parse per declared data file | – |
| Journal entry per command | no | no event journal exists (`docs/engineering/conventions.md`, "Commands and events"); a refusal happens before `writeEffectiveTiming`, so a failure records nothing (EVT-StoryboardValidated) | yes |
| Texts from the message catalogs | no | no catalog exists; CLI messages are inline English strings (`conventions.md`, "UI and texts") | yes |
| No personal data in logs | yes | messages name file, shot, field and the path value; a YAML syntax error quotes the offending line, as for every other project YAML file | yes |
| Paths and untrusted input | yes | probed: `../`, absolute path, URL, folder, null byte, number, `null`, empty text, alias bomb, two YAML documents are all refused with a `ValidationError`; a data file name with a folder part is refused at load; `ink-lyrics.yaml` is refused also in other letter case. Symlinks inside the project are followed, which the linked media directory needs | yes |
| No crash on bad input | yes | probed: `motion.local` as `null`, text or list; `motion.props.overlay` as `null`, text, `[null]`, `['ScoreBug']`, `props: null` are refused with a clear error | yes |
| Package import direction | yes | core only walks values (`motion-local.ts`); file access is in `packages/cli/src/local-files.ts`; `tests/package-boundaries.test.ts` and `tests/runtime-files.test.ts` pass | yes |
| Security advisories of the stack | no | no new dependency | – |
| Docs | partly | `docs/architecture/data-model.md` and `docs/domain/events.yaml` name data files and asset paths; the user docs belong to ST-115. See remark R1 | yes |

## Probes beyond the scenarios (all behaved as the story says)
- A local motion layer of a mixed shot with a missing file is refused, naming shot and component.
- A local overlay is checked per list entry (`motion.props.overlay.1.props.logo`).
- A data file of a component that no shot uses is still checked ("When the project has it").
- Two keys that read the same file are each checked by their own schema.

## Remarks
| # | Severity | Remark |
|---|---|---|
| R1 | minor | The code adds refusals that neither the story, ADR 0065, `events.yaml` nor `data-model.md` states: two components that declare one data key differently refuse the registry (the same schema object is required, so two equal inline `z.object(...)` calls clash), and a project file path that is absolute or leaves the project folder is refused, also when the file exists. Both are conservative and tested; they should be written where the rules live (or in the ST-115 docs) so a kit author can find them. |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| The agent edits a local data file such as `scoreboard.yaml`: the PostToolUse hook does not check it (its tracked names are fixed; `ink-lyrics.yaml` is among them). The error shows at the next `validate`, render or storyboard edit. | No. The story's When is "the stage runner validates the project", and render validates first (CMD-ValidateStoryboard) | question |
| A misspelt `assets` path in the manifest (`imgae`) checks nothing and says nothing | No. "A path the value does not have names no file" is how absent optional props pass | question: should a path whose first step is not in the component's props schema be refused at load? |
| The project holds the data file under another spelling (`Scoreboard.yaml` on Linux, `scoreboard.yml`): it counts as absent and validation passes | No. "A project without the file validates" | question: is a warning wanted? |
| A path that only a props schema default supplies is not checked (`motion.local` is checked as written; data files are checked on their parsed value) | No. The story names "paths into the component's `motion.local`". ST-111 should pass the same value to the render that is checked here | no action; note for ST-111 |

## Verdict
**accepted with remarks** – all three scenarios have real tests and pass, no rule of the story is violated, no merge blocker. One minor remark and three questions.
