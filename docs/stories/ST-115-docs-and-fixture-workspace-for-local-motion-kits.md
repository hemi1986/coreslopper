---
id: ST-115
title: Docs and a fixture workspace for local motion kits
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-111, ST-112, ST-113, ST-114]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Task
Feature `local-motion-registry`, ADR 0065. The end-to-end check the feature promises, and the docs a
person or an agent meets.

- **Fixture workspace** `tests/fixtures/local-motion-workspace/` (small, generic, no copyrighted material): a
  `local/motion/` with a 2D component, a 3D component, a component with a project data file, and one with a
  project-relative asset prop; one project whose storyboard uses all four. A test (`tests/local-motion.test.ts`):
  - validates the project;
  - renders a still of each shot (opt-in with `CORESLOPPER_RENDER_TESTS=1`, like the other render tests);
  - runs a simulated `update` (baseline from runtime A, a runtime B that changed `ShotRenderer.tsx`, `timing.ts` and
    `render.ts`) and asserts no conflict copy and `local/` unchanged.
  Copy fixtures into a temp folder; never copy git-ignored renders (`projects/demo*` pitfall).
- **Docs**: a new page `docs/motion-kits.md` (classify it as shipped in `scripts/runtime-files.mjs`): the folder,
  manifest and component module, every manifest option, `motion.local`, data files and asset props, the clash rule,
  how an existing workspace starts (copy `templates/local-motion/`), and how to move a kit (rename `motion.props.X`
  to `motion.local.X`, overlay string form to the list form). `packages/remotion/README.md` gets a section that
  points there. `workspace/AGENTS.md` and the storyboard skill name `motion.local` for local components and the
  registry as the list of known components; `docs/onboarding.md` names `local/` as workspace-owned.

## Acceptance Criteria
- [ ] The fixture test validates the project and survives the simulated update without a conflict copy in plain `npm test`
- [ ] With `CORESLOPPER_RENDER_TESTS=1` it renders a still of each of the four shots
- [ ] `docs/motion-kits.md` ships and is linked from `packages/remotion/README.md`, `workspace/AGENTS.md` and `docs/onboarding.md`
- [ ] `npm run typecheck`, `npm test` green

## Out of Scope
- Moving any real workspace's kits

## Open Questions
- none
