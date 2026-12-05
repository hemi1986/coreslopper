---
id: ST-114
title: init writes an example local motion kit, and nothing ships below local/
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-108, ST-113]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Task
Feature `local-motion-registry`, ADR 0065.

- **Template**: `templates/local-motion/` (ships; `templates/` is classified already) holds `manifest.ts`,
  `index.ts`, one 2D example component `ExampleCard.tsx` with a props schema, and `ExampleCard.test.ts` that checks
  the manifest loads into the registry and the schema refuses a wrong prop. The example uses only public API from
  `@coreslopper/core/browser` and `packages/remotion` (no relative imports into upstream internals beyond the
  documented ones).
- **init**: `initWorkspace` copies the template to `local/motion/` unless `local/` exists (a step after copying the
  runtime). Existing workspaces copy it by hand; the docs say how.
- **Tests in a workspace**: `vitest.config.ts` includes `local/**/*.test.ts`; `tsconfig.json` includes `local/`.
- **Nothing ships below `local/`**: `scripts/runtime-files.mjs` refuses a tracked file below `local/` (a test in
  `tests/runtime-files.test.ts`); this repository's `.gitignore` ignores `local/` below the workspace rules (a
  workspace's own `.gitignore` must not, so its kit is committed).

## Acceptance Criteria
- [x] `init --yes` in an empty folder leaves `local/motion/` with the four template files, and its Vitest run passes the example test
- [x] `init` into a folder whose `local/` exists leaves it as it is
- [x] A tracked file below `local/` stops the runtime build with a message naming it
- [x] The example component validates and renders a still in a fresh workspace (`npm run dev:workspace`, by hand once)
- [x] `npm run typecheck`, `npm test` green

## Out of Scope
- Writing `local/motion/` during `update`

## Open Questions
- none
