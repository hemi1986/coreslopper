---
status: accepted
date: 2026-11-30
---

# A workspace adds motion components in `local/motion/`, through one motion registry

## Status

Accepted — 2026-11-30 (the user accepted it). Amends ADR 0007 (the renderer's components) and ADR 0012/0047 (what `update` touches).

## Context

A workspace that grows its own motion components today has to register each one in files `update` ships:
`MOTION_COMPONENTS` in `packages/core/src/timing.ts`, the `MotionLayer` switch in
`packages/remotion/src/components/ShotRenderer.tsx`, the 3D detection, public props and project data files in
`packages/cli/src/render.ts`, and core's exports. Every update then writes conflict copies for these files, and a
three-way merge by hand has dropped upstream lines before. The prod kit (0.18.0) showed two more collisions: a
workspace already used `motion.props.overlay`, `world` and `lyrics` with its own meaning, and the prod kit's strict
check refused those projects; and core exported one helper name from both a local and an upstream module.

## Decision

1. **One motion registry.** A motion manifest names each component with its props schema and flags: `threeD`,
   `overlay` (may be drawn as a shot overlay), `wrapsMedia` (`one` or `each`: it gets the media below it as
   children), `drawsText` (it shows the shot's text itself, so the text overlay is left out), `staticProps`,
   `assets` (paths into its props that are project-relative files), and `dataFiles` (project files such as
   `tower.yaml`, with their schema; the parsed file reaches the components as `localData.<key>`). The built-in
   components are a manifest in core, and `MOTION_COMPONENTS`, the 3D set, the prop keys and the overlay list are
   derived from it. The Remotion side pairs a manifest with its React components; the `MotionLayer` switch and the
   overlay map become a lookup. Validation and the renderer read only the registry, so built-in and local
   components take one path.
2. **`local/motion/` in the workspace.** `local/motion/manifest.ts` is a plain module (core and zod only), which
   `validateProject` imports in Node. `local/motion/index.ts` imports that manifest and pairs it with the
   components; the render bundle and Remotion Studio reach it through the webpack alias
   `@coreslopper/local-motion`, which points at an empty module when the folder does not exist. Both sides read one
   list.
3. **Local props live in `motion.local`.** `motion.props` belongs to upstream: its shot keys (`overlay`, `world`,
   `onTwos`, `frameHold`, `lyrics`, `postfx`, `chimes`) always mean what the built-in kit says. A shot's local
   components take their props from `motion.local`, and only their own schemas check it. A local component with
   `overlay: true` may stand in `motion.props.overlay` as `{component, props}`, and its schema checks that entry's
   `props`.
4. **A clash is an error at load.** A local name equal to a built-in name, or a manifest and a component module that
   do not name the same components, refuses the registry and names each clash; a local component never replaces a
   built-in one. Local code imports from core and never exports into it, so a clash between core's exports and a
   workspace's helpers cannot arise.
5. **`local/` belongs to the workspace.** `update` never reads, writes, removes or reports a file below it, and a
   runtime never ships one. `init` writes `local/motion/` from `templates/local-motion/` (manifest, component
   module, one example component and its test); a workspace's Vitest run includes `local/**/*.test.ts`.

## Considered Options

- **Scope the prod kit's check to shots that use it, keep local keys in `motion.props`.** No migration for existing
  projects, but a footage shot with `overlay` cannot say whose key it is, and every future upstream shot key can
  collide again. Rejected by the user for the namespace (2026-11-30).
- **A required name prefix for local components (`local/Name`).** No clash ever, but every storyboard with a local
  component would have to be renamed; a clear error at load is enough, and the user renames when upstream later
  ships the same name (user, 2026-11-30).
- **Registration by side effect (`registerMotionComponent(name, …)` calls).** Order-dependent and invisible to the
  Node side unless it imports the React module; a declarative manifest gives Node and the bundle one list without
  React in Node.

## Consequences

- A workspace that moves its kits into `local/motion/` renames its local keys from `motion.props.X` to
  `motion.local.X` once, and writes a string-form overlay list as `[{component, props}]`.
- A new built-in component is one manifest entry plus its component, not two lists in two packages.
- Follow-ups: local CLI flags through the same kind of extension point, and upstreaming the generic parts of local
  kits (UI helpers, media camera and grade, text overlay positions, a media probe, overlay validation).
