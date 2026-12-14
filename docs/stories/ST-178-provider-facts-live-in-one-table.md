---
id: ST-178
title: Provider facts live in one table
type: chore
ui: false
priority: must
size: null
risk: null
depends_on: []
labels: [feature:tela-provider]
feature: tela-provider
status: ready-for-human-review
---

## Context
Feature `tela-provider`, groundwork (HS-295, recommendation, not reviewed by the user – delegated, 2026-12-14).
HS-100 decided on 2026-11-21 that the provider list exists once; the gap is open. Today the list of providers and
what each one is sits in about fifteen places: the four provider enums in `packages/core/src/schema.ts`, the
`validateChoice` lists in `packages/cli/src/index.ts` and `npx.ts`, `IMAGE_PROVIDERS` and `VIDEO_PROVIDERS` in
`board-wizard.ts` and `board/wizard.js`, `FREE_PER_GENERATION` and `LENGTH_FROM_AUDIO` in `generate.ts`, the `free`
labels in `board/models.js`. A seventh provider would copy all of them again.

## Task
One table in `packages/core` that names every provider once with its facts, and every list above reads it:

- its kind: cloud, local, rented, or mock;
- whether a generation on it costs nothing on its own;
- the model groups it may be picked for (`image`, `video`, `lipsync`, `audio`);
- whether a lip-sync clip's length comes from its audio;
- whether it needs a key, and which `.env` name says it is set up.

The board gets the table from the server with the wizard options instead of keeping its own lists. Behaviour does
not change: this story adds no provider.

## Acceptance Criteria
- [ ] `packages/core` exports one provider table; the provider enums of `schema.ts` are derived from it
- [ ] No other file of `packages/` lists provider names to decide what a provider may do: the CLI's provider options, `FREE_PER_GENERATION`, `LENGTH_FROM_AUDIO`, the wizard's provider lists (server and board) and the board's "free" labels read the table
- [ ] A test fails when a provider name appears in a hand-written list of two or more providers outside the table and its tests
- [ ] `npm test` and `npm run typecheck` are green without a changed expectation; `npm run schema` produces no diff

## Out of Scope
- The provider-specific routing in `generate.ts` (ComfyUI, Pika, LTX, Wan, SeedVR2 rules): the rest of HS-100
- The `tela` provider itself (ST-179)

## Open Questions
- none
