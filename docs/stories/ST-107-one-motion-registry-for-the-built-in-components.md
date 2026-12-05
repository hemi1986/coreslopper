---
id: ST-107
title: One motion registry for the built-in motion components
type: tech-task
ui: false
priority: must
size: null
risk: null
depends_on: []
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Task
Groundwork for feature `local-motion-registry`, ADR 0065. Today a motion component is listed by hand in
several places: `MOTION_COMPONENTS` (`packages/core/src/timing.ts`), `THREE_D_COMPONENTS` (`motion-fx.ts`),
`MOTION_PROP_KEYS` (`motion-props.ts`), `OVERLAY_COMPONENTS` (`prodkit.ts`), and the `MotionLayer` switch and the
`OVERLAYS` map in `packages/remotion/src/components/ShotRenderer.tsx`. Move the built-in components onto one
registry, so that a local motion kit (ST-108) later takes the same path. Behaviour stays the same.

- **Core** (browser-safe, in `@coreslopper/core/browser`): `defineMotionManifest({ Name: { props?, threeD?, overlay?,
  wrapsMedia?: 'one' | 'each', drawsText?, staticProps?, assets?, dataFiles? } })` and the built-in manifest
  `BUILTIN_MOTION`. `MOTION_COMPONENTS`, `THREE_D_COMPONENTS`, `MOTION_PROP_KEYS` and `OVERLAY_COMPONENTS` are derived
  from it (keep the exported names as long as anything imports them). `KineticLyrics` is `drawsText: true`; the
  `kinetic` special case in `ShotRenderer` reads the flag. `mergeMotionRegistry(builtin, local?)` returns the
  registry; with `local` undefined it is the built-ins.
- **Remotion**: `defineMotionComponents(manifest, components)` pairs a manifest with its React components; the types
  require the same names on both sides. One component props contract (`MotionComponentProps`: `shot`, `timing`,
  `style`, `props`, `localData`, `energy`, `beatProgress`, `downbeat`, `width`, `height`, `layer`, `children`); the
  built-ins that take other props get a thin adapter in their registry entry, not a change of their own code.
  `MotionLayer` and the overlays look the component up in the registry; an unknown name still falls back to
  `TitleCard`/`Grid` as today (G-75 stays as it is).
- **Docs for engineering**: `.claude/rules/storyboard.md` and `.claude/rules/render.md` say "add one entry to the
  built-in manifest and its component", not "add it to two lists"; `packages/remotion/README.md` the same.

## Acceptance Criteria
- [ ] Adding a built-in component needs one manifest entry in core and one entry in the Remotion registry, nothing else
- [ ] `MOTION_COMPONENTS`, the 3D set, the prop keys and the overlay list are derived from `BUILTIN_MOTION`; no hand-kept copy is left
- [ ] `ShotRenderer.tsx` has no switch over component names; motion layers and overlays come from the registry
- [ ] A test fails when a built-in manifest name has no Remotion component or the other way round
- [ ] The existing validation and render tests pass unchanged (including the opt-in render tests with `CORESLOPPER_RENDER_TESTS=1`)
- [ ] `npm run typecheck`, `npm test` and the boundary checks green

## Out of Scope
- Loading a local motion kit (ST-108), `motion.local` (ST-109)
- Changing what any built-in component draws

## Open Questions
- none
