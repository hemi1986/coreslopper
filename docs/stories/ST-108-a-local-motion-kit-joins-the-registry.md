---
id: ST-108
title: A workspace's local motion kit joins the motion registry
type: domain
context: BC-Render
aggregate: AGG-MotionRegistry
command: CMD-LoadMotionRegistry
ui: false
priority: must
size: null
risk: null
events: [EVT-MotionRegistryLoaded, EVT-MotionRegistryRefused]
depends_on: [ST-107]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Story
As a user with my own motion components, I want my workspace to add them in `local/motion/` without editing a file
`update` ships, so that every update merges without conflict copies.

## Context
ADR 0065. `local/motion/manifest.ts` is a plain module (imports only core and zod) whose default export is
a `defineMotionManifest(...)`; `validateProject` imports it in Node (the CLI runs under tsx).
`local/motion/index.ts` imports the manifest and default-exports `defineMotionComponents(manifest, { ... })`; the
render bundle and Remotion Studio reach it through the webpack alias `@coreslopper/local-motion`, which points at an
empty module in `packages/remotion` when `local/motion/index.ts` does not exist. The registry merges built-in and
local entries (`mergeMotionRegistry`).

- A local component is a known motion component for `source: motion` shots, `type: motion` layers and – with
  `overlay: true` – shot overlays.
- A local name equal to a built-in one is refused at load, naming the name and `local/motion/manifest.ts`; nothing
  is overridden. Component names stay bare (no prefix) – user, 2026-11-30.
- Manifest and component module must name the same components; the types of `defineMotionComponents` catch it in a
  workspace's typecheck, and the bundle refuses it at load, naming each missing one.
- A manifest whose default export is not a motion manifest is refused, naming the file.
- Local code imports from core and never exports into it, so an export-name clash with core cannot arise.

## Acceptance Criteria
Scenario: A local component is a known motion component
  Given a workspace whose local motion manifest names the component "PulseCard"
  And a storyboard with a motion shot of component "PulseCard"
  When the stage runner validates the project
  Then validation passes
  And the motion registry lists "PulseCard" as a local component

Scenario: A local component with a built-in name is refused
  Given a workspace whose local motion manifest names the component "TitleCard"
  When the stage runner validates the project
  Then validation fails with a message that "TitleCard" in local/motion/manifest.ts is a built-in motion component

Scenario: A manifest name without a component is refused
  Given a workspace whose local motion manifest names "PulseCard" and "ScoreBug"
  And whose component module pairs only "PulseCard"
  When the stage runner renders a still of the project
  Then the render fails with a message that "ScoreBug" has no component in local/motion/index.ts

Scenario: Without a local motion kit nothing changes
  Given a workspace without local/motion/
  When the stage runner validates and renders a still of the demo project
  Then validation passes and the still is rendered as before

## Out of Scope
- Checking a local component's props (ST-109) and its data files and project files (ST-110)
- Rendering local components (ST-111, ST-112)
- Local CLI flags (follow-up ST-116)

## Open Questions
- none
