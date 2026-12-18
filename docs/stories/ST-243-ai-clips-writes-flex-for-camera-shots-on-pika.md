---
id: ST-243
title: The ai-clips skill writes a Flex prompt for a camera shot benched on Pika
type: chore
ui: false
priority: could
size: null
risk: low
depends_on: [ST-242]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
sources: [docs/research/h3-camera-shots-on-pika.md]
status: in-progress
touches: [workspace/.claude/skills/ai-clips/**, workspace/AGENTS.md]
---

## Context
ST-242 lets a camera-shot item of the five shots the ST-219 bench passed on Pika (`crash-zoom-in`, `whip-pan`,
`orbit-360`, `dutch-angle`, `aerial-pullback`) render on a Pika model when it gives a Flex prompt. The `ai-clips`
skill only writes `h3` prompts for camera shots, so the queue still switches every one to plain MiniMax H3. Follow-up
named in ST-242's Out of Scope and in its reviews; created and approved under the user's blanket go of 2026-12-19
(delegated, not reviewed by the user).

## Task
Teach `ai-clips` (`h3.md`, `SKILL.md`) to write a camera shot's prompt as `flex` when the shot's video model is Pika and
the shot is benched there, mapping the `h3` reference object onto the Flex fields and pointing to the bench cases as
worked examples, and correct the workspace `AGENTS.md` sentence that says every Pika camera shot switches to plain H3.

## Acceptance Criteria
- [x] `workspace/.claude/skills/ai-clips/h3.md` has an **On Pika** part under **Camera-shot clips**: the five shots, the
      `h3` → `flex` field mapping, the refusal of `flex` for any other shot, and `bench/cases/camera-<slug>.yaml` as
      the example
- [x] `ai-clips/SKILL.md` and `workspace/AGENTS.md` say the same; no workspace doc still says a Pika model always
      switches a camera shot to plain H3
- [x] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Benching further camera shots on Pika
- The storyboard skill choosing Pika for a camera shot

## Open Questions
- none
