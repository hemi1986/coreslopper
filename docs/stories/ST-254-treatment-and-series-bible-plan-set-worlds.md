---
id: ST-254
title: The treatment and the series bible plan set worlds
type: chore
ui: false
priority: should
size: null
risk: low
depends_on: [ST-251]
touches: ["workspace/.claude/skills/video-treatment/**", "workspace/.claude/skills/new-video/**", "workspace/.claude/skills/new-series/**", "workspace/.claude/skills/new-episode/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`. The user decided (2026-12-19): the treatment – for a series the series bible – says whether
and for what a production uses 3D: world shots, only plates and references from a set world, or both; the agent
proposes, the user accepts the treatment as always. A set world fits a place, a vehicle or a machine that returns,
a camera that moves through it and an event that lands on a beat; it does not fit characters, faces and organic
effects (HS-308). Load `writing-for-agents` before editing a skill.

## Task
Teach the setup skills to propose set worlds when Meridian is ready, and to record the decision where the later stages read it.

## Acceptance Criteria
- [ ] `video-treatment`: the shot mix names `world` beside motion, AI clip, footage and mixed; a part "Set worlds" lists every set that gets a set world and its use – world shots, plates only, or both – with the reason; the skill proposes it only when `meridian status --json` says ready, and names what a set world fits and what it does not
- [ ] `new-series`: the series bible gets the same part for the sets of the canon; `new-episode` reads it and plans world shots only in sets it lists
- [ ] Without a ready Meridian no skill brings set worlds up; when the user asks for one, the skill names `meridian install`
- [ ] The skills read what Meridian can build from `meridian run -- catalog --json` before they promise a set, and say so when the catalog has nothing that fits
- [ ] `npm test` and the gate are green

## Out of Scope
- Building the set world (ST-255)
- A schema for the treatment

## Open Questions
- none
