# Acceptance – ST-109: A local component's props live in motion.local and are checked by its own schema
Date: 2026-12-05 · Tests run: `npx vitest run -t "ST-109"` → 3 passed, 0 failed; `npx vitest run tests/local-motion-props.test.ts` → 10 passed, 0 failed; `npm test` → 1823 passed, 14 skipped (opt-in), 0 failed; `npm run typecheck` green; `boundary-check.ts` 0 violations; `check-scenarios.ts ST-109` 3/3; `lint-story.ts ST-109` green · Preview: none

Base `marathon/2026-12-05-2`, head `154591f`. Probes ran through the real CLI (`tsx packages/cli/src/index.ts validate`) in a scratch workspace with its own `local/motion/manifest.ts`. `verify.ts` was not run as one step; the render tests are opt-in and were not run (the story renders nothing).

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A local component's props are checked by its schema | `tests/local-motion-props.test.ts` | Yes. Real manifest file with a number `count`, motion shot `shot-003` of "PulseCard" with `motion.local.count: three`, `validateProject`; a `ValidationError` whose message holds `Shot "shot-003" PulseCard motion.local.count: `. Same through the CLI, exit 1 | passed |
| Upstream shot keys keep their meaning beside a local component | `tests/local-motion-props.test.ts` | Yes. `motion.local` with `world: hud` and `lyrics.style` passes without warnings and is kept; the same shot with `motion.props.world: hud` fails with `motion.props.world: world must be real or skin` | passed |
| A local overlay is checked by its own schema | `tests/local-motion-props.test.ts` | Yes. "ScoreBug" with `overlay: true` and a text `label`, footage shot `shot-004` with `label: 3`; the message names `shot-004` and `motion.props.overlay.0.props.label` | passed |

## Context rules, checked beyond the scenarios
| Rule of the story | Evidence | OK? |
|---|---|---|
| `motion.props` keeps its meaning on a shot with a local component | CLI refuses bad `world`, `lyrics`, `onTwos`, `frameHold` and `postfx` there; `motion.local` takes the same key names with any value | yes |
| Several local components each check `motion.local` | Test "checks motion.local against the schema of every local component of a shot"; a mixed layer is refused through the CLI | yes |
| A local overlay without `overlay: true` is refused | CLI refuses "PulseCard", "Loose", "Nope", `constructor`, `__proto__` as overlay entries | yes |
| No case or whitespace variant gets around a check | `scorebug`, `ScoreBug `, `pulsecard`, `PulseCard ` are refused as unknown | yes |
| The string form of the overlay list is not accepted | `"ScoreBug"` and `"InkStamp + ScoreBug"` are refused | yes |
| A component without a schema accepts any `motion.local` | Test "accepts any motion.local and overlay props for a component without a schema" | yes |
| `schema/` regenerated | `scripts/generate-schema.ts` run into a scratch folder is identical to `schema/` | yes |
| The storyboard skill names `motion.local` | `workspace/.claude/skills/storyboard/SKILL.md` line 33 (wording: R3) | yes |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Design size, list speed | no | `ui: false`, no screen | n/a |
| Journal entry per command | no | there is no event journal (conventions, "Commands and events"); validation records no state | n/a |
| Messages | yes | English, typed `ValidationError`, each names shot, component and field | OK |
| No personal data in logs | yes | no log line added | OK |
| Security advisories | no | no dependency change | n/a |
| Input that crashes | yes | `motion: null`; `motion.local` and overlay entry `props` as null, string, number, list, boolean; `overlay` as null, map, string, `[null]`; an extra key in an entry: each a one-line refusal, exit 1. The user's own async schema: R1 | OK |
| Boundaries, schema change, docs | yes | boundary check green; `npm run schema` output current; `docs/architecture/data-model.md` updated; glossary and `events.yaml` already name `motion.local` | OK |

## Remarks (minor)
| # | Remark | Recommendation |
|---|---|---|
| R1 | A local props schema with an async check that **rejects** (`refine(async () => { throw … })`) is refused with the right message, and then the unhandled rejection ends the Node process with a stack trace. Reproduced with a script that calls `validateProject({ write: false })` and catches the refusal: the process dies right after. The board calls it that way (`board-contact-sheet.ts`, `board-review.ts`), so by Node's default it would stop too (not reproduced in the board itself). The tested async case resolves and does not show this. New with this story, since local schemas did not run before. Not tagged: it needs this code in the user's own `local/motion/manifest.ts`, not input a client sends. Cosmetic in the same path: the message ends in `..` | Attach a no-op catch to the promise, or refuse an async check without running it |
| R2 | Validation accepts a local overlay and `motion.local`, but `ShotRenderer` still reads the built-in registry: a local overlay is left out without a word and no component gets `motion.local`. Out of scope (ST-111, ST-112). The skill, which ships to workspaces, already tells the agent to write `motion.local` | Do not release between ST-109 and ST-112 |
| R3 | The skill says `motion.local` is what "every local component of the shot reads" and then names the local overlay without saying that it reads the `props` of its own entry, not `motion.local`. An agent can put overlay props in the wrong place; with optional fields that passes (E1) | Add "and takes its props from that entry's `props`" |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| E1: `motion.local` on a shot that renders no local component (footage shot, built-in `TitleCard`, a shot with only a local overlay) passes without a warning | No. The story says what local components read, not what an unread `motion.local` is | question |
| E2: A misspelt `motion.locals` is dropped silently. A schema with required fields still catches it; one with only optional fields does not | No. `motion` has never refused unknown keys | question |
| E3: Props of a local component left in `motion.props` pass when its schema has no required field, and the component will not get them | No. Migration is out of scope; "`motion.props` belongs to upstream" | question |
| E4: A local overlay with `formats` (per-format overrides, as built-in overlays have): the key goes to the local schema as it is; a non-strict object ignores a bad override or an unknown format, a strict one refuses the key | No. "its schema checks the entry's `props`" | question, for ST-112 |
| E5: Defaults and transforms of a local schema are applied during the check and then discarded | No. ST-111 merges `staticProps` and `motion.local` and does not say whether parsed values reach the component | question, for ST-111 |

## Verdict
**accepted with remarks** – blocker 0, major 0, minor 3, question 5; merge blockers 0.
