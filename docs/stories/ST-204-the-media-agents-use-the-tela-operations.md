---
id: ST-204
title: The media agents know when to use a clip edit, an extension, a dub, a control video and a reference module
type: task
context: BC-Pipeline
ui: false
priority: should
size: null
risk: null
depends_on: [ST-187, ST-188, ST-192, ST-193, ST-194, ST-195, ST-196, ST-203]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Task
Make the new operations part of the media workflow: the agents use them through `generate` and the queue when they
are the right tool, and never outside the project's own material. Decided by the user on 2026-12-14 (Q11, Q12).
Load `writing-for-agents` before writing any of these files.

## Acceptance Criteria
- [ ] `workspace/AGENTS.md` – the generation section names the tela provider as the second local provider, the
      four new generation operations, and the two rules that hold for all of them: a source is a clip or footage of
      the same project, and the rule for real people holds unchanged.
- [ ] `workspace/.claude/skills/ai-clips/tela.md` (file from ST-203) gets the decision table, one row per tool:
      - **Reference module** – a character, a character state or a set appears in two or more reference-to-video
        clips: list its references under `modules`; the batch bakes and reuses them.
      - **Clip edit, mask** – a local defect in one place of a good clip. **Face fix** – a soft or drifting face.
        **Prompt edit** – the whole frame changes and the motion stays.
      - **Character swap** – the project's character takes over the motion of the project's own footage.
        **Keyframe edit** – a change made in a few frames is carried through the clip.
      - **Clip extension** – a good take needs seconds; never to stretch a shot beyond its storyboard slot.
      - **Clip dub** – the picture is good and the sound is not; never for a lip-sync shot.
      - **Control video** – the motion or layout of a clip the project has decides the motion; a pose track's
        control clip (ST-206) for dance and gesture.
      - **Restore pass** – on request only (`params.restore: upscale`), for shots that need the full master size.
      Each row names the item fields with one example item.
- [ ] `workspace/.claude/skills/ai-clips/SKILL.md` – the workflow step that handles a failed clip says: a verdict
      with a fix operation is requeued by the queue (ST-200); outside the queue the agent runs the named operation
      itself; a clip that failed as a whole is generated again.
- [ ] `workspace/.claude/skills/footage/SKILL.md` – one paragraph: footage of the project can be the source of a
      character swap or a control video on tela, with the pointer to `tela.md`.
- [ ] `workspace/.claude/agents/stage-runner.md` – one sentence where it lists what a stage may generate: the new
      operations run through `generate` like every generation (budget, cache, manifest).
- [ ] `docs/glossary.md` terms are used exactly (Clip Edit, Clip Extension, Clip Dub, Control Video, Reference
      Module, Local Provider, GPU Handover); no new term is introduced in the skills.
- [ ] `docs/pipeline.md` or the page that lists the generation operations gets the four new ones, with their
      catalog operations.
