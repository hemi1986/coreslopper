---
id: ST-222
title: A storyboard shot plans a blockout
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: low
events: [EVT-StoryboardValidated]
depends_on: [ST-212]
labels: [feature:blockout-control]
feature: blockout-control
status: ready-for-human-review
---

## Story
As a stage runner, I want a storyboard shot to plan a blockout, so that a shot a prompt cannot place is marked before
anything is generated and checked against the shot's other plans.

## Context
Feature `blockout-control`, ADR 0073 decision 6. A shot gets the optional field `blockout: true`. Invariant of
AGG-Storyboard: only an AI clip that is no lip-sync shot and names no camera shot plans a blockout. Rule of
CMD-ValidateStoryboard: a shot that breaks it is refused naming the shot. A mixed shot's AI-clip layer plans none.
`npm run schema` regenerates `schema/`. Whether the blockout file exists is not checked here (ST-224, ST-226).

## Acceptance Criteria

Scenario: A shot that plans a blockout validates
  Given a storyboard whose AI clip "shot-004" plans a blockout and shows the characters "mara" and "teo"
  When the stage runner validates the storyboard
  Then the storyboard is validated
  And the resolved shot "shot-004" plans a blockout

Scenario: A blockout and a camera shot on one shot are refused
  Given a storyboard whose AI clip "shot-004" plans a blockout and names the camera shot "dolly-zoom"
  When the stage runner validates the storyboard
  Then validation fails with "shot-004: a shot plans a blockout or names a camera shot, not both"

Scenario: A lip-sync shot cannot plan a blockout
  Given a storyboard whose lip-sync shot "shot-007" plans a blockout
  When the stage runner validates the storyboard
  Then validation fails with "shot-007: only an AI clip without lip-sync plans a blockout"

Scenario: A motion shot cannot plan a blockout
  Given a storyboard whose motion shot "shot-002" plans a blockout
  When the stage runner validates the storyboard
  Then validation fails with "shot-002: only an AI clip without lip-sync plans a blockout"

## Out of Scope
- Deciding which shot plans one: the storyboard agent's work (ST-229)

## Open Questions
- none
