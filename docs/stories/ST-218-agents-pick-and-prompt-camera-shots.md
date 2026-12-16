---
id: ST-218
title: The storyboard and ai-clips agents pick, prompt and judge camera shots
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-211, ST-212, ST-213, ST-214, ST-215]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
status: ready-for-human-review
---

## Task
Teach the media agents to use the shot library (ADR 0072): the storyboard agent decides where a camera shot serves the
video, the ai-clips agent writes its H3 prompt from the recipe, and the art director judges whether the move
happened. Load `writing-for-agents` before editing any skill or agent.

## Acceptance Criteria
- [ ] `storyboard` skill: in the grilling of the shot list (step 2), the agent asks where a camera shot carries the
      moment – the theme, the song's or script's peaks, the genre – picks from `shots/INDEX.md` by what a viewer sees,
      and writes `cameraShot` on AI clips only. Rules: a camera shot is a highlight, not every shot's default; mind the
      library's needs (opening framing, subjects, a place with foreground or a horizon); the clip is 5.17 s or 8 s, so
      a shorter shot gets `clipIn` after the clip is watched; no camera shot on lip-sync shots; `storyboard.md` lists
      each camera shot with its reason.
- [ ] `ai-clips` `h3.md`: a section on camera-shot clips – read the shot's recipe, map `references/scaffold.md` onto
      the `h3` reference object (`subjects`, `summary` with `reference generation`, `retention`, `style`, the shot line
      in `shots[0]`, `soundscape`), set the opening framing, follow the four rules (type + amplitude + speed, open
      where the subject is largest, observable result, nothing the model cannot do), keep gear cosmetic, write the
      environment in text; base form for a text-to-video camera shot. One worked example.
- [ ] `ai-clips` `SKILL.md`: the queue builds camera-shot clips without keyframe (ST-214), `generate` renders them
      slow (about four to five times a fast clip) and ramps crash zooms; after the verdict, the agent watches the clip
      and sets `clipIn` on a shot shorter than the clip.
- [ ] `art-director` agent: a clip with a camera shot is judged against the recipe's "what a viewer sees"; a move
      that did not happen is a blocking defect; the `h3-shot-iteration` skill's failure modes guide the fix prompt.
- [ ] The board's shot card and the contact sheet show a shot's camera shot by name.
- [ ] `workspace/AGENTS.md`, `docs/glossary.md` (Camera Shot, Shot Library, Clip In-Point – done in discovery),
      `comfyui/README.md` (the new tags) and `docs/providers.md` name the feature where they list H3 behaviour.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- New camera shots beyond the library

## Open Questions
- none
