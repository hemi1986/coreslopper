---
id: ST-113
title: Update leaves the workspace's local/ folder alone
type: domain
context: BC-Workspace
aggregate: AGG-WorkspaceMarker
command: CMD-UpdateWorkspace
ui: false
priority: must
size: null
risk: null
events: [EVT-WorkspaceUpdated, EVT-ConflictCopyWritten]
depends_on: [ST-108]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: in-progress
---

## Story
As a user with a local motion kit, I want `update` never to touch `local/`, so that a workspace that only adds kits
updates without a single conflict copy.

## Context
ADR 0065; ADR 0012/0047 for the update itself. `update` decides only runtime files, so a workspace file
upstream does not ship is left alone already; this story makes `local/` workspace-owned explicitly, so that a
runtime that ever carried a file below it could not overwrite, remove or report one. A path prefix `local/` beside
the user-owned files in `update.ts`, never installed, never in the baseline, never named in the report – also with
`--force` and in a dry run. `docs/onboarding.md` lists `local/` with the other workspace-owned paths (the
workspace rule of `.claude/rules/workspace.md`).

## Acceptance Criteria
Scenario: A workspace with a local motion kit updates without a conflict
  Given a workspace on a runtime with a local motion kit in local/motion/ and a storyboard that names its component
  When the user updates it to a runtime that changed ShotRenderer.tsx and timing.ts
  Then no conflict copy is written
  And every file below local/ is byte for byte as before
  And the update report names no file below local/

Scenario: A runtime file below local/ is never installed
  Given a workspace with local/motion/manifest.ts of its own
  And a new runtime that carries a file local/motion/manifest.ts
  When the user updates the workspace with --force
  Then local/motion/manifest.ts is the workspace's own
  And the baseline has no entry below local/

## Out of Scope
- Creating `local/motion/` (ST-114)
- Workspaces that edited shipped files: they get conflict copies as before

## Open Questions
- none
