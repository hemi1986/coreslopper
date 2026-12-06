---
id: ST-132
title: A Short opener is checked by validation
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: []
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user making a music video, I want the storyboard to mark the shots a Short will open on and have them checked
before anything is generated, so that frame 0 of a Short is built as an opener instead of being whatever the cut
happens to hit.

## Context
Shorts are picked after the render, so no shot is built to open one. Decided by the user on 2026-12-06 (HS-272,
HS-275, Q7); ADR 0066 (proposed). `validate` checks only what is mechanical; the subject size is the art director's
call on the keyframe (ST-135).

A shot may carry `shortOpener: true` (`ShotSchema`; `npm run schema`). For such a shot `validate` requires:

- **Start on the hook line.** `start` is a `line` anchor or a `word` anchor with the edge `start` and no offset.
  Otherwise: `Short opener "<shot>" must start on a line or word start without an offset; its start is <anchor>.`
- **Inside the song.** A line of a music video's post-credits scene is refused:
  `Short opener "<shot>" lies in the post-credits scene; a Short is song only.` (the same check, a unit case).
- **Hard cut.** No transition blends the previous shot into it: the transition at its start is `cut` with the
  duration 0. Otherwise: `Short opener "<shot>" must start with a hard cut; its transition is <type>.`
- **The line on screen.** The shot's `text` is the hook line's text or a run of consecutive words of it, compared
  as highlights are (case and punctuation ignored, the renderer's handling of parentheses). A shot with
  `motion.component: KineticLyrics` follows the same rule. Missing or other text:
  `Short opener "<shot>" must show its hook line "<line text>"; its text is <text or "missing">.`

A shot without the mark is checked as before.

## Acceptance Criteria

Scenario: A marked shot on its hook line validates
  Given a music video whose timing has the line "l24" with the text "It works on my machine" and a storyboard whose shot "shot-012" is a Short opener that starts on line "l24", starts with a cut and has the text "It works on my machine"
  When the stage runner validates the project
  Then the storyboard validates

Scenario: An opener that starts on a section is refused
  Given the same storyboard, but the start of "shot-012" is the section "chorus_1"
  When the stage runner validates the project
  Then validation fails with 'Short opener "shot-012" must start on a line or word start without an offset'

Scenario: An opener that does not show its hook line is refused
  Given the same storyboard, but the text of "shot-012" is "Everything is fine"
  When the stage runner validates the project
  Then validation fails with 'Short opener "shot-012" must show its hook line "It works on my machine"'

Scenario: An opener that fades in is refused
  Given the same storyboard, but "shot-012" starts with a dissolve of 0.5 s
  When the stage runner validates the project
  Then validation fails with 'Short opener "shot-012" must start with a hard cut; its transition is dissolve.'

## Out of Scope
- How many openers a storyboard needs (ST-133)
- Subject size, motion from the first frame, no title card: the storyboard skill and the art director (ST-135)
- A threshold in pixels or percent (HS-275)

## Open Questions
- none
