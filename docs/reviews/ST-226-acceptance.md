# Acceptance – ST-226: The queue makes the clip of a blockout shot an item with its control video
Base: staffellauf/2026-12-17-4 · Round: 1 · Reviewed commit: 7624c6e608cb · Date: 2026-12-17

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | minor · fix now | queue | packages/cli/src/queue.ts:341 | currentBlockout parses the render record with BlockoutRenderRecordSchema but never compares `record.shot` with `shot.id`. A record copied from another shot whose blockout bytes and characters match would be accepted and its preview/depth paths (pointing at the other shot's videos) would become the item's control video. | Context pack / ST-224 interaction: the render record at assets/blockouts/<shot>.render.json identifies its shot; currentness belongs to that shot's record (BlockoutRenderRecordSchema has `shot` required). | Add `record.shot !== shot.id` to the refusal condition (treat as not current and throw the `changed` refusal that names `blockout <project> <shot>`), instead of silently using another shot's record. |
| AT-2 | minor · fix now | tests | tests/queue-blockout.test.ts:152 | The scenario-1 shot has no `refs.plate`, so the test does not exercise the rule that a blockout clip carries no plate; a regression that dropped `{ includePlate: false }` in the blockout branch would still pass the exact-references assertion. | Story Context, rule of CMD-AddQueueItem: the blockout clip has "no keyframe, no plate and no after: keyframe:<shot>". | Add `plate: 'yard/wide'` to shot-004's refs in this test (the fixture already creates sets/yard/plates/wide.png); the expected references stay the rain state and the lantern, so the assertion then also proves the plate is dropped. |

Verdict: accepted with remarks

All four ST-226 scenarios are traced and pass through buildShotItems + addToQueue (the two steps queue add --kind clip runs), the assertions match the scenario literals, and typecheck plus related test suites are green. Two minor hardening points remain: the render record's `shot` field is never compared with the shot id, and the scenario-1 test sets no plate so the 'no plate' rule of the context pack is not pinned by the test.
