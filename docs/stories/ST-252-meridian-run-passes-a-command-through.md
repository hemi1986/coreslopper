---
id: ST-252
title: meridian run passes a command to the installed Meridian
type: task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-250]
touches: ["packages/cli/src/meridian.ts", "packages/cli/src/index.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, rule of CMD-WriteSetWorld: the agent reads Meridian's catalog and schemas and never invents an
asset id. It needs Meridian's own commands – `catalog`, `describe <asset>`, `schema <kind>`, `validate`, `plan`,
`inspect`, `ref-add` (F2, F14 in `docs/research/meridian-studio.md`) – with the workspace's installation, Python and GPU environment, without
knowing where they are. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Add `meridian run -- <args…>`: it runs Meridian's command line through the module of ST-249 from the current folder and passes stdout, stderr and the exit code through unchanged.

## Acceptance Criteria
- [ ] `meridian run -- catalog --json` prints exactly what Meridian printed and exits with its exit code (0, 2, 3 or 130)
- [ ] The arguments reach Meridian as given, without a shell: an argument with spaces, quotes or `;` stays one argument; a test pins it
- [ ] Without an installation it exits 1 with "Meridian is not installed – run meridian install" and runs nothing
- [ ] Meridian's CoreSlopper adapter commands – `slots`, `board`, `suggest`, `publish`, `handoff` – are refused with "coreslopper does not use Meridian's CoreSlopper adapter (ADR 0075)"
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Wrapping single Meridian commands in commands of their own

## Open Questions
- none
