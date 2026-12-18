---
id: ST-239
title: The storyboard, ai-clips and art-director agents plan, prompt and judge guide frames and continued clips
type: task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-236, ST-237]
touches: ["workspace/**", "docs/providers.md", "comfyui/README.md"]
labels: [feature:h3-max]
feature: h3-max
status: ready-for-human-review
---

## Task
Teach the media agents the two things MiniMax H3 Max adds to a storyboard (FLOW-H3Max): guide frames and chained
clips that continue their predecessor. Load `writing-for-agents` before editing any skill or agent.

## Acceptance Criteria
- [ ] `storyboard` skill: the agent gives a shot guide frames where its clip has to pass through a picture at a
      moment the timing names – a pose on a downbeat, an object revealed on a word – as a highlight, never as every
      shot's default; at most three, each with an anchor and a keyframe prompt; never on a lip-sync shot, a camera
      shot, a blockout shot or a chained shot; only when the project's video model is a MiniMax H3 Max model.
      `storyboard.md` lists each shot's guide frames with their reason.
- [ ] `storyboard` skill: a take that runs longer than one clip is planned as chained shots; on a Max model a
      chained clip continues its predecessor's motion and sound, so the cut between them is a cut of zero duration.
- [ ] `ai-clips`: a guide frame's prompt says what differs from the shot's keyframe and keeps framing, set and
      light; `queue add --kind keyframe` builds the guide frame items, the art director judges each like a keyframe
      and against the shot's keyframe, then `queue add --kind clip`. The clip's H3 prompt is the reference form with
      the keyframe and every guide frame under `pictures` and a time mark at each guide frame's second, given
      through `--overrides`; `h3.md` shows one worked example.
- [ ] `ai-clips`: the H3 prompt of a chained clip on a Max model describes only what happens after its
      predecessor's last frame and does not describe the scene again.
- [ ] `art-director` agent: a guide frame that changes the character, the set, the light or the framing of the
      shot's keyframe is a blocking defect; a clip with guide frames is judged at each guide frame's second against
      that guide frame, and a guide frame the clip does not reach is a blocking defect; a continued clip's first
      frame is judged against the last frame of its predecessor, and a visible jump is a blocking defect.
- [ ] `workspace/AGENTS.md`, `comfyui/README.md` and `docs/providers.md` name guide frames and continued clips
      where they list H3 Max behaviour; the glossary terms **Guide Frame** and **Frame Chaining** are used as written.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Ripple: its agent rules follow the spike (ST-240)

## Open Questions
- none
