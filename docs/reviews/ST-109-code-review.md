# Code review – ST-109: A local component's props live in motion.local and are checked by its own schema
Base: marathon/2026-12-05-2 · Commits: 6 · Date: 2026-12-05

Scope of the review: `packages/core/src/motion-local.ts` (new), `prodkit.ts`, `schema.ts`, `timing.ts`,
`schema/storyboard.schema.json`, `tests/local-motion-props.test.ts`, the storyboard skill and `data-model.md`.
Three passes: conformance (ADR 0065, ADR 0040, `CMD-ValidateStoryboard` rules, glossary), bugs (storyboard schema and
validation), security (storyboard values checked by workspace-supplied schemas).

Checked and in order:
- ADR 0065 §3 is implemented as decided: `motion.local` sits beside `motion.props`; upstream shot keys in
  `motion.props` keep the built-in check (scenario 2 proves `motion.props.world: hud` still fails while
  `motion.local.world: hud` passes); a local overlay's entry `props` is checked only by its own schema; a local
  component without `overlay: true` in the overlay list and the string form stay refused by the existing enum and
  array schema (`prodkit.ts:84`, covered by `tests/local-motion.test.ts:85` and the new string-form test).
- Checks run inside `resolveStoryboard` only (`.claude/rules/storyboard.md`), after `validateSource`, so every
  component name reaching `validateLocalProps` is known to the registry.
- `ShotSchema` change comes with the regenerated `schema/storyboard.schema.json`, the skill line and the data model;
  the glossary already names `motion.local` (Local Motion Kit). `check-language.ts`: OK.
- Each scenario has its test with the exact title, at the Command seam of the seam catalog (`validateProject` on a
  temp workspace); each test checks the scenario's "Then" including the named shot, component and field. 10/10 green.
- Security: a non-object `motion.local` (`"three"`, `null`, a list) is refused by `ShotSchema` as a
  `ValidationError`; a schema that throws or checks asynchronously is caught and refuses the shot naming it
  (`motion-local.ts:20-24`), so storyboard input cannot turn a schema failure into a crash. The parse result is
  discarded, so a schema's transforms do not change the resolved storyboard. The schema itself is workspace code
  imported in Node by decision of ADR 0065 §2 – trusted like the rest of the workspace, not a new trust boundary.
  Error messages carry the shot id, component and field path, no personal data.
- Scope: rendering from `motion.local` is ST-111, data and project files ST-110, generic overlay checks ST-121;
  nothing of these leaked into the diff.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Domain / usability | packages/core/src/motion-local.ts:31-37 | A `motion.local` on a shot that renders no local component (a footage shot, a built-in `TitleCard`, a mixed shot whose local layer was removed) passes silently, and so do a local component's keys still in `motion.props` from before the move. The second is the migration path ADR 0065 names ("renames its local keys … once"): with an all-optional local schema, an unmigrated project validates and, after ST-111, renders the component without its props, with no hint. | ADR 0065 Consequences; rule of `CMD-ValidateStoryboard` (motion.local belongs to the shot's local components) | Consider a warning (not a refusal) for a `motion.local` without a rendered local component, and for `motion.props` keys a rendered local component's schema names. Migration itself is out of scope; a warning is cheap help for it. Main session decides. |
| 2 | minor | Design / code smell | packages/core/src/motion-local.ts:34, packages/core/src/prodkit.ts:173 | Two definitions of "local component": `!Object.hasOwn(BUILTIN_MOTION, name)` in `validateLocalProps` and `!Object.hasOwn(OVERLAY_PROP_SCHEMAS, name)` in `validateProdkit`. They agree today only because `OVERLAY_PROP_SCHEMAS` is derived from the built-in manifest. | Duplicated Code / Shotgun Surgery; ADR 0065 §1 (lists derived from one registry) | One predicate (e.g. `isLocalMotionComponent(name)` next to the registry) used by both. |
| 3 | minor | Design / code smell | packages/core/src/motion-local.ts:26-27, packages/core/src/prodkit.ts:119-122, packages/core/src/timing.ts:617-619 | The "first zod issue as `<prefix>.<path>: <message>`" formatting now exists three times; `checkLocalProps` could reuse prodkit's `issueText` (or the other way round). | Duplicated Code | Move one formatter next to `formatZodError` in `errors.ts` and use it in all three places. |
| 4 | minor | Bug (robustness) | packages/core/src/motion-local.ts:26, :35 | Two non-null assertions rest on assumptions outside the function: `result.error.issues[0]!` assumes the workspace's duck-typed schema (manifest accepts any object with `safeParse` and `shape`, `motion-registry.ts:63-66`) returns a zod-shaped failure; `registry[component]!` assumes `validateSource` ran first (temporal coupling in `resolveStoryboard`). A hand-rolled schema returning `{ success: false }` gives a `TypeError` instead of a `ValidationError` naming the shot. Not reachable from storyboard input with a real zod schema, so not a merge blocker. | Temporal coupling; ADR 0065 §2 (workspace zod may be another instance) | Treat a failure without issues like a throwing schema ("its props schema failed"), and look the entry up with a guard (`registry[component]?.props`). |
| 5 | minor | Test quality | tests/local-motion-props.test.ts:100-106 | "refuses a motion.local that is no map of props" asserts only the class `ValidationError`; any other refusal of the shot (e.g. a fixture change) would keep it green. | tdd skill (assertion that does not pin the behaviour) | Also assert the field, e.g. `rejects.toThrow('motion.local')`. |
| 6 | minor | Design | packages/core/src/motion-local.ts:17 | `checkLocalProps(schema, value, owner, field)` takes two free-form strings that only together form the message prefix; both call sites assemble the owner text by hand in different shapes (`Shot "x" PulseCard` vs `ScoreBug overlay of shot "x"`). The shapes follow existing messages, so this is a judgement call. | Data Clumps / Primitive Obsession | Leave as is, or pass a single `prefix` string. |

Verdict: ready to merge
Most important finding: #1 – a `motion.local` without a local component, and unmigrated local keys in `motion.props`, pass silently; a warning would make the migration ADR 0065 asks for visible.
