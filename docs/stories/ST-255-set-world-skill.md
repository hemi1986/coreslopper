---
id: ST-255
title: "The set-world skill: the agent builds a set world and its plates"
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-252, ST-254, ST-257]
touches: ["workspace/.claude/skills/set-world/**", "workspace/.claude/skills/style-bible/**", "workspace/.claude/skills/new-series/**", "workspace/skills-lock.json", "packages/core/src/stages.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, CMD-WriteSetWorld. The user decided (2026-12-19): the pipeline builds a set world itself, in
style-character for a music video or meme and with the canon for a series; a set world the user put into
`sets/<set>/world/` is used as it is. Meridian's own instructions are not copied into coreslopper (ADR 0075
decision 1): the skill sends the agent to the installation's `.agents/skills/studio-stage`, `studio-world`,
`studio-assets`, `studio-references`, `studio-lighting` and `studio-materials` and to `docs/Szenenbau.md`, whose
folder `meridian status --json` names (F19 in `docs/research/meridian-studio.md`). Generators live only in the installation (F14); an agent
never edits it. Load `writing-for-agents` before writing the skill; own skills use only `name`, `description` and
`license` in frontmatter. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Write the workspace skill `set-world` and link it from `style-bible` and `new-series`.

## Acceptance Criteria
- [ ] `set-world` says when it applies: a set the treatment or the series bible gives a set world, and Meridian ready; a set whose world folder already holds a venue file the agent did not write is left as it is
- [ ] It gives the steps: read Meridian's instructions and `meridian run -- catalog --json` / `describe`; write `sets/<set>/world/<file>.yaml` (prefab libraries under `studio/prefabs/`) from the set's description, the treatment and the user references; name it in `sets.yaml` and give the plates a `view`; run `world plates --plan` until Meridian accepts it; run `world plates`; have the art director judge the plates like any plate
- [ ] It says what to do when Meridian refuses (the message names the set and the reason) and stops after 3 failed attempts for one set with a report
- [ ] It says: user media enter a set world only through `meridian run -- ref-add` with rights and a credit; no media from the web
- [ ] It says: an object the catalog cannot build is reported in the stage summary as a wish for Meridian, the set then gets generated plates; the installation is never edited
- [ ] `style-bible` and `new-series` point to `set-world` where they write sets and plates; `packages/core/src/stages.ts` lists it for style-character and a test pins the list
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- A real run (closing story)
- New Meridian generators

## Open Questions
- none
