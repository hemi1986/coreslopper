# Acceptance – ST-256: world plates renders the plates of a set from its set world
Date: 2026-12-19 · Tests run: `npx vitest run tests/world-plates.test.ts` → 12 passed, 0 failed (`check-scenarios.ts ST-256`: 4/4 covered; full suite not run, as instructed) · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Plates with a plate view are rendered | `ST-256: Plates with a plate view are rendered` (tests/world-plates.test.ts) | Given: 1920x1080 master, set "hangar" with a world and two plates with views. When: `renderWorldPlates`, the function behind the CLI action. Then: PNG headers asserted as [1920,1080], refs as literals, record parsed and its hash compared with `hashSetWorld`, version '0.3.0'; also stage input (hold, frames 2, notes), frame arguments (profile, height, samples 48, rays 512), plan viewer, build folder cleaned | pass |
| A plate without a plate view is left alone | `ST-256: A plate without a plate view is left alone` | Generated image and its ref unchanged; shot list holds only "door-wide"; record lists only "door-wide" | pass |
| Without Meridian the run is refused | `ST-256: Without Meridian the run is refused` | Refusal contains the literal "Meridian is not installed – run meridian install" and names hangar; no Meridian call; no plates or record; `sets.yaml` byte-identical | pass |
| A plate view Meridian cannot solve is refused with its message | `ST-256: A plate view Meridian cannot solve is refused with its message` | First run produces plates; world changed; stage answers exit 3 with "door: hidden from every camera position"; refusal names hangar and message; plates, record and `sets.yaml` byte-identical; no `frame` call | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry | no | `docs/engineering/conventions.md`: there is no event journal | n/a |
| Texts from catalogs | yes | CLI lines from `worldPlatesLines`, English, consistent with the sibling Meridian commands | OK |
| No personal data in logs | yes | log lines name set and plate only | OK |
| No provider call, no cost | yes | only Meridian is called | OK |
| Config block `meridian` in `config/defaults.yaml` and `DefaultsSchema` | yes | samples 48, rays 512, crf 14, with ranges and defaults | OK |
| Input handling / no crash on bad input | yes | venue path via `isSetWorldPath`, set ids via `isMeridianName`, plate ids via `ScriptIdSchema`; bad JSON, missing `stage.json` and missing frame end in `ValidationError` | OK |
| Refusals name every set before anything is built; nothing replaced until all is rendered | yes | upfront problem list; installs after all frames; YAML comments preserved | OK |
| Usable at design size / fast lists | no | CLI, no list or UI | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Two concurrent runs for the same slug share `.cache/meridian/<slug>-world-plates` and clobber each other | no rule | question |
| Plan viewer install fails after plates and record were written: the run errors but the plates stay | no rule | question |
| A plate that later loses its view keeps its image and ref; the record no longer lists it | consistent with "a plate without a plate view is left alone" | no action |
| `--series`, `--plan`, `--set`, skipping current plates | built by ST-257 (story Out of Scope) | no action |
| Tests call `renderWorldPlates`, not the `world plates` command (CLI wiring untested) | usual pattern in this repo | no action |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 2. Merge blockers: 0.
