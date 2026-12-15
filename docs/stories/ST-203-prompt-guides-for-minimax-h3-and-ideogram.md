---
id: ST-203
title: Prompt guides for MiniMax H3 and Ideogram 4.6, picked by the model an item runs on
type: task
context: BC-Generation
ui: false
priority: must
size: null
risk: null
depends_on: [ST-186]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/h3-ideogram-prompting.md, docs/research/tela-local-provider.md]
status: done
---

## Task
Give the media agents the prompt craft for MiniMax H3 and Ideogram 4.6 and make them read the guide of the model an
item really runs on – on Tela, on ComfyUI and on the rented GPU alike. Decided by the user on 2026-12-14 (Q6: guides
routed by the resolved model; Q7: own-words guides with links, no vendored text, a pointer to the official skill
the user may install; Q8: the vast `SHOT 1:` form is replaced). Load `writing-for-agents` before writing any of
these files. Sources: F1–F27 in `docs/research/h3-ideogram-prompting.md`.

## Acceptance Criteria
- [x] `workspace/.claude/skills/ai-clips/h3.md` – the MiniMax H3 guide in our own words, with a link to each
      official guide it rests on: when to write an H3 prompt and when one to three plain sentences (a
      first-and-last-frame transition, a clip extension); the base form and the reference form as the `h3` object
      of ST-186 with one short example each; shots and cuts (a cut brings a new subject, space, state, viewpoint or
      time); camera written as an action in the sentence; speech (speaker ids in order of the vocal events, the
      voice described outside `<d>`, the words inside it in their own language, voiceover wording); soundscape and
      music fields and what does not belong in them; references (`<Subject N>` as content, `<Picture N>`,
      `<Video N>`, `<Audio N>` counted per kind in reference order; say which reference drives identity, style,
      motion, camera or voice; the retention markers); lip-sync to a given audio (name `<Audio 1>`, no `<d>`, no
      speaker id); keyframes on Tela are unlabelled; no negative prompt; what the guides warn against.
- [x] `workspace/.claude/skills/ai-clips/ideogram.md` – the Ideogram 4.6 guide in our own words with links: the
      prompt as a description of the finished picture; text in the image in double quotes and where it sits; no
      negative prompt and no guidance scale (say what should be there); sizes (multiples of 32, 256 to 4096, aspect
      up to 6:1); edits by instruction, with references named by position; `snapback` and when to turn it off; what
      stays on ComfyUI (character sheets, background removal).
- [x] `workspace/.claude/skills/ai-clips/tela.md` – what is different on the tela provider: the operations only
      Tela has and when each is the right tool (ST-204), reference modules, control videos, the 27-second limit,
      model changes cost minutes so stills and clips are batched by model, the restore pass is on request. (Stage B wrote the
      rest; the Tela-only operations come with ST-204's table and control videos with ST-196, which add them here.)
- [x] `workspace/.claude/skills/ai-clips/vast.md` – rewritten: the `SHOT 1:` form goes; a vast H3 item takes an `h3`
      prompt (or a plain one); the rest of the file (lip-sync on the rented GPU) stays.
- [x] `workspace/.claude/skills/ai-clips/SKILL.md` – one routing table by the item's resolved model, not by the
      project's provider: `npm run cli -- models resolve` (or the dry run of `generate`) names the model; plain
      MiniMax H3 (tela, vast) → `h3.md`; Pika Flex and Pika FL2VA (comfyui) → the existing Flex and FL2VA sections;
      Ideogram 4.6 (tela, comfyui) → `ideogram.md`; provider `tela` → also `tela.md`; provider `vast` → also
      `vast.md`. The sentence that sends every vast clip to the template's form goes.
- [x] A pointer, in `h3.md` and in `docs/providers.md`: MiniMax publishes an `h3-prompt-writing` skill; the user may
      install it next to the workspace's skills (its text is under MiniMax's licence and is not shipped here). When
      it is installed, `ai-clips` says to follow it for the words and to keep the `h3` object for the form.
- [x] No text of the official guides, of Tela's skill or of the MiniMax skill is copied: rules in our own words,
      short quoted tokens (`<Picture 1>`, field names) only.
- [x] `scripts/runtime-files.mjs` covers the new files (shipped from `workspace/`); `tests/runtime-files.test.ts`
      stays green; `workspace/skills-lock.json` is updated if it lists skill files.
- [x] The keyframe-prompt places of the other skills that name a model's prompt form (`storyboard`,
      `character-bible`, `style-bible`) point to `ideogram.md` when the image model is Ideogram 4.6, in one sentence
      each, instead of repeating rules.
