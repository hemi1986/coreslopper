---
topic: h3-ideogram-prompting
question: "What do the official prompt-writing guides and agent skills for MiniMax H3 (video) and Ideogram 4.6 (image) prescribe, and which further skills or best practices exist, for an agent writing prompts run through Tela or ComfyUI?"
created: 2026-12-14
retrieved: 2026-12-14
expires: 2027-12-14
stack: ["tela@0.5.20", "comfyui>=0.48.0 (Ideogram 4.6)", "comfyui>=0.44.0 (H3 context windows)"]
---

# Research: h3-ideogram-prompting

## Question
What do the official prompt guides and agent skills for MiniMax H3 (video) and Ideogram 4.6 (image) prescribe, and
which further skills or best practices exist, for an agent writing prompts run through Tela or ComfyUI?

Method note (researcher): the fetch tool returns model-made summaries, not verbatim text. Quoted tag syntax is as
reported by that tool. Items marked "not read" were not fully read. Not read: the second half of Tela `docs/cli.md`
(about 9 KB at the end), `models/minimax-h3.md`, and `tasks/*`.

## Findings

### F1 – H3 base prompt: a fixed three-field structure for T2VA, I2VA, FL2VA and L2VA
- **Statement:**
  - Order:
    1. An instruction line (I2VA/FL2VA/L2VA only; T2VA omits it). It aligns pictures to seconds with exactly two decimals: I2VA "Picture 1 at 0.00 s"; FL2VA Picture 2 at the S.SS mark; L2VA Picture 1 at S.SS from the final shot.
    2. `integrated_multimodal_description`, a timeline starting with `[Shot 1]`.
    3. `overall_soundscape`, 1–4 sentences.
    4. `non_diegetic_music`, 1–3 sentences, with "N/A" if there is no score.
  - Timing: Shot 1 carries no timestamp. Later shots read `[Shot N] At MM:SS.mmm,` with strictly increasing times inside the clip length. Cut phrasing is "the camera cuts to…". Dissolves, fades and wipes only on request.
  - Cuts: a cut must bring new subject, space, state, viewpoint or time. A small angle change is camera motion, not a cut.
  - Language: English prompt. Speech, lyrics and on-screen text stay verbatim in their original language. On-screen text goes in English double quotes.
  - Length: no word count for base. The skill asks for clip length 4–15 s.
  - Camera vocabulary: Zoom In/Out, Push In/Pull Out, Pan, Truck, Tilt, Pedestal, Arc Shot, Tracking Shot, Static Shot, Shake Slightly/Strongly, POV, Roll CW/CCW. Optional "small/large amplitude" and "slow/fast speed". Write camera as a natural action inside the sentence, not as trailing labels.
  - Avoid: a timestamp on Shot 1, translating dialogue or text, repeating speech in the soundscape, mood adjectives in the music line, stacking camera labels.
  - Negative prompts: the base guide has no negative-prompt section. The ComfyUI prompt guide lists "no negative prompts" and cfg 1 (secondary summary).
- **Source:** MiniMax-H3 `docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md` – https://huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md ; ComfyUI prompt guide – https://docs.comfy.org/tutorials/video/minimax/minimax-h3-prompt-guide.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F2 – H3 reference-to-video (Ref2VA): six sections and four label types
- **Statement:**
  - Sections, in order: `subject_definitions`, `summary` (opens with a task-type prefix), `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`.
  - Labels:
    - `<Subject N>`: reusable visible content (person, environment, prop, style, action). A content unit, not a file, and it can combine several assets.
    - `<Picture N>`: only for an image used as a concrete frame anchor (first, key or last frame) or a storyboard. Appearance-only or style-only images are cited inside the `<Subject N>`.
    - `<Video N>`: a whole-video relationship (edit source, continuation start, camera, cut or rhythm source).
    - `<Audio N>`: standalone audio, or an enabled track of a reference video.
    - Numbering is independent per category, and a label never changes meaning.
  - Task types (combined with " + "): keyframe completion, reference generation, video editing, video continuation, audio reuse, audio reference.
  - Visible relationship markers: `fully_preserved`, `partially_preserved`, `attribute_transfer`, `weak_reference`.
  - Audio markers: `fully_copy`, `partially_copy`, `reference`, `weak_reference`.
  - Length: `detailed_description` is normally 350–500 English words for generation tasks, with one or two style sentences before `[Shot 1]`. Dialogue-heavy content outranks the word count.
  - Input limits (HF model card): up to 9 images, 3 videos (2–15 s each, 15 s total), 3 audio clips, 12 files total. ComfyUI maps `ref_image_0` to `<Picture 1>`, and video soundtracks take `<Audio N>` numbers before standalone clips.
  - ComfyUI: state in the prompt which reference drives identity, style, motion, camera or voice. A style LoRA competes with references (use about 0.5).
  - Tela: a one-sentence prompt on Ref2VA "frequently collapses into copying `<Video 1>`" (at cfg 1.0 with distilled LoRAs).
- **Source:** `VIDEO_PROMPT_WRITING_GUIDE_ref_en.md` – https://huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md ; https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native.md (Reference tags) ; https://huggingface.co/MiniMaxAI/MiniMax-H3 (limits) ; Tela `docs/cli.md` "Prompting MiniMax-H3" – https://github.com/sfumato-ai/tela/blob/main/docs/cli.md#prompting-minimax-h3
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F3 – H3 audio and speech: speaker IDs, `<d>` blocks, soundscape and music fields
- **Statement:**
  - Speaker IDs `(S1)`, `(S2)` are assigned once, in order of vocal events, and only to characters who speak or sing. Joint speech is `(S1,S2)`. Ref2VA writes `<Subject N> (Sx)`, marks off-screen speakers as `off-screen`, and never writes `(Sx)` in `retention_analysis`.
  - On first appearance, identify the voice (type, age, pitch, timbre, rate, accent) outside `<d>`. Inside `<d>` only the language tag and the exact words: `<d>[English] ...</d>`.
  - Voiceover: "says in an off-screen voiceover", then state that the on-screen lips stay closed.
  - Cross-cut dialogue: `<scenetrans>` where the audio continues across a cut. `<cutoff>` where speech is truncated by the clip end.
  - `overall_soundscape` covers ambience, physical and non-verbal sounds, and never repeats dialogue or diegetic music. `non_diegetic_music` names instrumentation, tempo, rhythm and dynamics, and no abstract mood. Music the characters can hear goes in the main description.
  - A supplied audio track:
    - Audio carries timbre, not words, and the prompt states delivery (ComfyUI).
    - Use one audio reference per speaker when voice assignment must be exact.
    - Reused source words keep their original language, with `[unclear]` for gaps. Timbre-only or rhythm-only references do not carry the dialogue.
    - Tela `--audio` modes: `forced`, `generate`, `none`, or a path with an optional `:start-end` window.
  - Output is 32 kHz stereo. Stable dialogue in 11 languages (Arabic, Chinese, English, French, German, Italian, Japanese, Korean, Portuguese, Russian, Spanish).
  - ComfyUI two-pass trick: a cheap audio-only pass first, then the saved track as `ref_audio`.
- **Source:** the two HF guides – https://huggingface.co/MiniMaxAI/MiniMax-H3/tree/main/docs ; https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native.md (Audio) ; https://huggingface.co/MiniMaxAI/MiniMax-H3 ; Tela `docs/cli.md` `--audio` – https://github.com/sfumato-ai/tela/blob/main/docs/cli.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F4 – H3 multi-shot, first/last frame and long clips
- **Statement:**
  - I2VA: start from Picture 1 and develop forward (anchor, action onset, development, result).
  - FL2VA: prefers one continuous shot that interpolates Picture 1 to Picture 2. Multiple shots only when the user specifies them. Describe the motion path, and do not re-describe the two stills. The final shot must reach the last frame.
  - L2VA: the picture is the final frame of the last shot, not Shot 1. Infer an earlier state and converge on the image.
  - Multi-shot for T2VA and Ref2VA uses `[Shot N] At MM:SS.mmm,`.
  - ComfyUI long clips: the full prompt is applied to every context window, so write one continuous scene and not a timed cut list.
  - ComfyUI and the HF card: length snaps to 17k+5 frames at 24 fps (about 124–362 frames, 4–15 s). A turbo schedule softens fast motion first.
  - Tela `--shots @storyboard.json`: each entry has `prompt`, `prompt_neg`, `frames` or `seconds`, `seed`, `cfg`, `refmod`, `ref`, `first_frame` and `last_frame` ("prev" or "chain"), and `chain`.
  - Tela `--extend` does seamless continuation.
- **Source:** the two HF guides – https://huggingface.co/MiniMaxAI/MiniMax-H3/tree/main/docs ; https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native.md ; Tela `docs/cli.md` (`--shots`) – https://github.com/sfumato-ai/tela/blob/main/docs/cli.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F5 – The `h3-prompt-writing` skill is a thin router to the two guides
- **Statement:**
  - Workflow:
    1. Identify the mode (T2VA, I2VA, FL2VA, L2VA, Ref2VA).
    2. Read `references/base-en.txt` for base modes or `references/ref-en.txt` for Ref2VA.
    3. Keep field names, order, labels and timing exactly as in the chosen guide.
  - Inputs asked for: mode, clip length (4–15 s), any first or last keyframes, labelled references, and dialogue, lyrics or visible text in the original language.
  - Output: the three base fields, or the six Ref2VA sections.
  - Style tips: concrete visual and audio details over "cinematic" or "beautiful". Avoid plot summaries, unresolved labels, and timing that does not match the requested duration.
  - Files: `SKILL.md`, `references/base-en.txt`, `references/ref-en.txt`, and optional `agents/openai.yaml`.
  - Needs no API calls or MiniMax tools.
  - Repo `skills/` folder: 9 folders. Besides `h3-prompt-writing` there are 8 style generators, each with `SKILL.md` and `SKILL.cn.md` (not opened): `3d-animation-short-generator`, `brand-promo-video-generator`, `co-op-game-intro-generator`, `handdrawn-live-video-generator`, `minimalist-product-ad-generator`, `music-video-subtitle-generator`, `paper-collage-explainer-generator`, `papercraft-stop-motion-explainer`. There is also `skills/README.md`.
  - The repo also holds copies at `.agents/skills/h3-prompt-writing` and `.claude/skills/h3-prompt-writing`, plus `skills-lock.json`.
  - The skill text states no licence. The repo is under the "MiniMax H3 Community License Agreement". No LICENSE file was visible in the top-level listing, and the raw `/LICENSE` URL returned 404.
- **Source:** https://raw.githubusercontent.com/MiniMax-AI/MiniMax-H3/main/skills/h3-prompt-writing/SKILL.md ; https://github.com/MiniMax-AI/MiniMax-H3/tree/main/skills ; https://github.com/MiniMax-AI/MiniMax-H3
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none. The sub-files `base-en.txt` and `ref-en.txt` were not opened, only the HF `.md` equivalents; that they are identical is assumed, not verified.

### F6 – Tela's own additions (flags, settings) for H3 and Ideogram
- **Statement:**
  - `skills/tela/` holds `SKILL.md`, `models/` and `tasks/`. Referenced, not individually listed (the listing was not expanded): `models/minimax-h3.md`, `models/ideogram-4.6.md`, `tasks/minimax-h3/*` (t2i, i2i, t2v, i2v, ref2v, v2v-edit, long-video, refmod), `tasks/image-edit.md`, `upscale.md`, `low-vram-ram.md`, `serve.md`, `quantize.md`. A sibling model file other than these two was not confirmed.
  - Golden rule: read the model guide and the task playbook before composing a prompt. Default cfg is 1.0. Sizes are multiples of 32. Never combine `--steps` and `--knots`.
  - `--prompt <text|@file>`: HTTP endpoints take literal strings only.
  - `--ref <path>:prompt` sends a reference only to the prompt encoder. It is allowed on models with `supports_prompt_refs` and rejected for standalone audio, refmod, `--remake` and pinned slots.
  - `--dial <name>[:strength[:hold]]` is a steering vector on models with `supports_dials`.
  - RefMods are built with `tela refmod --ref … --concept … --retention … --description …`. Retention accepts `0..1`, `fully_preserved`, `partially_preserved`, `attribute_transfer` or `weak_reference`. Use with `--refmod name[:strength[:copies]]`.
  - Recommended settings per `docs/cli.md`:
    - Ref2VA + Pika H3 Flex LoRA (default): 6 steps, `lcm`, cfg 1.0, 0.92 MP.
    - FL2VA + LightX2V: 8 steps, `euler`, cfg 1.0, `--shift 6/3`.
    - FL2VA base: 25 steps, `euler`, cfg 1.0.
    - Base H3 undistilled: 32 steps, `euler`, cfg 4.5–5.0, `--shift 6/3` for video and `3/3` for stills.
    - AnyFlow 2.0: 4 steps (6 or 8 supported), `euler`, cfg 1.0, `--shift 12/3`.
    - H3-Image stills: 6 steps (PDD), `euler`, cfg 1.0, 16 MP default.
    - Ideogram 4.6 dev: 12 steps, `euler` only, CFG-free, no `--prompt-neg`.
  - The two worked Ref2VA examples show `--ref face.png:0.92mp`, `--frames 124`, `--audio generate`, and `--audio forced` for reused speech.
- **Source:** https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/SKILL.md ; https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md ("Prompting MiniMax-H3", flags, "Recommended settings per model")
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F7 – Ideogram 4.6 prompting: natural sentences, quoted text, CFG-free, surgical edits
- **Statement:**
  - Tela `models/ideogram-4.6.md`:
    - Plain natural-English sentences. No templated sections or picture tags.
    - Photographic cues (lens, light direction, grain, material) work. Inputs are referred to by position ("the woman from the first image").
    - Text rendering: exact copy in quotes, plus where it sits, the weight of the typeface, and the material.
    - Negative prompts are rejected, and cfg above 1.0 fails. Describe only what should appear.
    - Edits: name what changes and what stays. `--snapback on` (default when the size matches `ref[0]`) keeps untouched pixels. Use `off` for global restyle, relight, scene swap and multi-reference fusion, and set `--size` explicitly.
    - Limits: 12 steps, `euler` only. Sides are multiples of 16 (32 recommended), 256–8192, at most 4096x4096, aspect at most 6:1. At most 20480 reference tokens and 2048 prompt tokens. The `ideogram4.6` preset pins 1024x1024, so omit it for edits.
  - Ideogram official docs (4.x):
    - Full sentences, main idea first, describe what is visible.
    - Phrase positively ("an empty street", not "no people").
    - No weight or flag syntax: `::1`, `--ar` are read as words.
    - Text to render goes in quotes, near the start.
    - Plain language or JSON prompts are accepted on 4.6, 4.5 and 4.0.
    - Model, aspect ratio, size and transparency are settings, not prompt words.
    - Magic Prompt rewrites short prompts. Turn it off to test your own wording.
    - On 4.6 and 4.5 it disappears when references turn the prompt into an edit instruction.
  - HF model card: JSON captions give the most control (`color_palette` with hex, `bbox`, `compositional_deconstruction`). Edit one change at a time, say what stays, use "image 1/2". The prompt enhancer (Qwen3-VL LoRA) is on by default in `run_inference.py`, with `--no-magic-prompt` to disable it.
  - ComfyUI doc: quote the text and say where it sits, use hex codes, 2–4 large words over a short standfirst, one change per edit. Default canvas is 2 MP, and 4 MP keeps type crisp. The magic prompt makes the same seed non-reproducible. If the reference latent has no VAE wired, references are ignored silently.
  - Failure modes beyond Tela's: a third-party guide (Morphic, tier 3) reports invented extra text and darker-than-requested hex colours.
- **Source:** https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/models/ideogram-4.6.md ; https://docs.ideogram.ai/using-ideogram/getting-started/prompting-guide ; https://huggingface.co/ideogram-ai/Ideogram-4.6-dev ; https://docs.comfy.org/tutorials/image/ideogram/ideogram-4-6.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none. Tier 3 for the Morphic and Runware items; medium confidence for the numeric limits.

### F8 – Further sources
- **Statement:**
  - ComfyUI official MiniMax H3 guide set (tier 2), under `https://docs.comfy.org/tutorials/video/minimax/`:
    - `minimax-h3-prompt-guide` (links the HF guides and the skills, adds canvas sizes, shots, camera, dialogue, ten community embeddings, and "no negative prompts" at cfg 1).
    - `minimax-h3-native`, `minimax-h3-multiframe`, `minimax-h3-fun-controlnet`, `minimax-h3-fastvideo`.
    - Native defaults: 1344x768 canvas, 20 steps (turbo 8, floor 4), duration snapped to 17k+5.
  - Ideogram official: `docs.ideogram.ai` pages ("Fix Common Problems" and the "5 common pitfalls and fixes" page were found by search but not read).
  - Community, tier 3:
    - Runware's Ideogram 4.6 prompting guide (prompt order: purpose, subject, setting, placement, lighting and camera; up to 10,000 characters).
    - ImagineArt's 4.6 edit guide.
    - Morphic's 4.6 guide.
    - Ideogram skills on GitHub: `artokun/comfyui-mcp` `ideogram-ultra` (local ComfyUI, needs custom nodes), `Anil-matcha` Ideogram connector (hosted-API connector, MIT per the listing), and `jeremylongshore` generic Ideogram skills (one had a Snyk prompt-injection advisory). None of them was opened or vetted.
    - Community H3 workflows on HF (`RuneXX`, `BennyDaBall`) and Civitai.
  - No H3 image, negative-prompt, audio-only or non-English prompt guide was found. The HF `docs/` folder holds exactly three files: `QA-about-License.md`, and the base and ref guides. The README says the guides "are not copied" into the GitHub repo. Only English guides exist, and READMEs exist in zh, ko and ja.
- **Source:** https://docs.comfy.org/tutorials/video/minimax/minimax-h3-prompt-guide.md ; https://huggingface.co/MiniMaxAI/MiniMax-H3/tree/main/docs ; search results listed in the statement
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none. The community items are tier 3.

### F9 – Licences
- **Statement:**
  - H3 weights and repo: "MiniMax H3 Community License Agreement". `QA-about-License.md` covers territory only (with an application form). The licence text is at platform.minimax.io/h3-license and was not read. Correction 2026-12-16 (ST-210): the licence text (huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/LICENSE, read that day) grants use worldwide *excluding* the EU, the UK, South Korea and the US ("Excluded Territories"); there a licence is on request. No source states whether the guides or the skill text may be redistributed.
  - The guides and the `h3-prompt-writing` skill carry no stated licence in the content read.
  - Tela: BSL 1.1 with an Additional Use Grant (change date 2030-12-07 to Apache-2.0), copyright Sfumato AI. It covers the software and does not separately address the docs. A displayed copy must carry the licence. Production use is free below US$1M Total Finances. GitHub reports the SPDX id as NOASSERTION. Whether `skills/tela/*.md` is covered by the licence is unclear.
  - Ideogram 4.6 dev: code Apache-2.0, weights "Ideogram 4.6 Non-Commercial" (commercial use allowed for organisations under US$1M annual revenue; API or hosting needs a separate agreement; gated).
  - ComfyUI docs: no licence stated for the pages.
- **Source:** https://huggingface.co/MiniMaxAI/MiniMax-H3 ; https://huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/docs/QA-about-License.md ; https://raw.githubusercontent.com/sfumato-ai/tela/main/LICENSE ; https://huggingface.co/ideogram-ai/Ideogram-4.6-dev
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** low
- **Domain-model impact:** the workspace states "MIT for our code and docs", and `docs/THIRD_PARTY.md` lists vendored skills with licences. Vendoring H3 or Tela text would need a THIRD_PARTY entry, and for H3 and Tela the licence is unclear. Confidence is low on whether the guide text can be vendored into an MIT repository (no source grants it); the licence facts themselves are medium to high.

### F10 – Comparison with the repository
- **Statement:** Read: `workspace/.claude/skills/ai-clips/vast.md` fully; only matching lines of `ai-clips/SKILL.md` (lines 21, 40, 46–48, 84–89) and `docs/providers.md` (lines 44, 56–59, 64–66, 195–213, 272). `model-bench/*` was not read.
  - `vast.md` "The prompt" prescribes a plain-text form: a look line, "`SHOT 1:`", "`Audio:`", and a negative sentence ("No text, no extra people"). It refers to `<Picture 1>`.
    - Official: the required structure is `integrated_multimodal_description` with `[Shot N]` (not "SHOT 1:"), then `overall_soundscape` and `non_diegetic_music` fields. Ref2VA needs six sections.
    - The repo's form is not the official format. The official guides do not mention it. This is a difference, not necessarily an error: vast's own template worked in ST-070 with it.
  - `vast.md` uses `<Picture 1>` for the keyframe. The official guide reserves `<Picture N>` for frame anchors and puts identity or appearance in `<Subject N>`. Using `<Picture 1>` for a keyframe matches. A "Keep the woman… from `<Picture 1>`" line (identity through a picture tag) differs from the official `subject_definitions` plus `retention_analysis`. ComfyUI states roles in the prompt.
  - `vast.md` ends a prompt with "No text, no extra people, no camera movement." Official: no negative prompt syntax; the HF guides contain none. ComfyUI says cfg 1 means no negative prompts. Whether a trailing negative sentence helps or harms is not covered by any source.
  - `vast.md`: "Nobody speaks, mouths stay closed." The official guide has the lips-closed statement only after a voiceover. No official statement for silent shots.
  - `vast.md` lip-sync example: `she sings "…" in German`. Official: the words go in `<d>[German] …</d>` with a speaker ID `(S1)` and a voice description outside `<d>`. The repo's example has no `<d>` block.
  - `vast.md` limits "1–4 reference images (up to 9 with `max_references`), no audio reference". Official H3: up to 9 images, 3 videos, 3 audio, 12 files. Tela's examples use Ref2VA audio. The "no audio reference" limit is a vast-template limit, not a model limit (not verified).
  - `vast.md`: "First/last frame on plain H3 is unproven". Official FL2VA guide: an instruction line aligning Picture 1 at 0.00 and Picture 2 at S.SS, one continuous shot.
    - The repo's prose "begins exactly on image 1 and ends exactly on image 2" lacks the timed instruction line.
    - Pika FL2VA in `SKILL.md` line 84–89 does write the alignment line (`generate` writes it with the second marks), which matches the guide's instruction line.
    - `SKILL.md` line 89 names keyframes `Picture 1` without angle brackets for FL2VA; the official guide's instruction line was reported with "Picture 1" and no angle brackets. Matches (low confidence, summary only).
  - Frames `17n+5` and 24 fps in the repo agree with the official sources.
  - `providers.md` line 56–59 (the repo's own bench): Magic Prompt on and 24 steps with Snapback off render almost the same as the default; Magic Prompt off made person shots worse (58 %). The official sources say the magic prompt rewrites the prompt and that the default is on. The repo's finding that Snapback off did not fix the pasted look is a bench result, not covered by any source.
  - `providers.md`: "Person shots… qwen-image-quality". No official Ideogram source discusses face identity.
  - Official H3 guidance on short prompts: Tela warns a one-sentence Ref2VA prompt copies `<Video 1>`. The repo's lip-sync templates are 2–3 sentences for cloud or LTX. No conflict for those models.
- **Source:** the repository files listed in the statement; F1–F7
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none found (`CONTEXT.md` was not read by the researcher).

Method note for F11–F20 (second run, 2026-12-14): all four raw URLs were fetched OK, but through a summarising
fetcher again. Quotes below are what the fetcher returned as verbatim. The fetcher truncated some lines and the tela
cli.md text was only read up to char 100000 of 111128. Treat quotes as likely-but-not-byte-checked (hence "medium"
in places).

### F11 – Base guide: prompt layout is `label: text` lines, one blank line after the instruction, three fields in fixed order
- **Statement:** Layout: instruction line first, one blank line, then three fields each as `field_name: text` with the text on the same line as the label. Order is `integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music`. The fetcher says a blank line separates the fields. In the Case 2 example it showed the three lines but not the gaps between them, so that gap is only summary-level.
  Skeleton (verbatim lines from Case 2, I2VA):
  ```
  For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

  integrated_multimodal_description: [Shot 1] Live-action, cinematic, the young woman shown in <Picture 1> ...
  overall_soundscape: The train wheels produce a steady metallic rhythm beneath a low ventilation hum.
  non_diegetic_music: Sustained cello notes at a slow tempo ...
  ```
  (The blank lines between the three fields in this block follow the fetcher's summary; the example did not show them.) Quote on placement: "The instruction must be the first line of the final prompt, followed by one blank line before the core fields." Not JSON, not Markdown headings. `integrated_multimodal_description:` is a label followed directly by `[Shot 1] ...` on the same line.
- **Source:** MiniMax-H3 VIDEO_PROMPT_WRITING_GUIDE_base_en.md – https://huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md (Case 2 example; instruction placement rule)
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** medium
- **Domain-model impact:** none

### F12 – Base guide: instruction lines for I2VA, FL2VA, L2VA
- **Statement:** Verbatim:
  - I2VA: `For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.`
  - FL2VA: `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot N) aligns with the S.SS-second mark of the target video.` (The fetcher gave this as two quote fragments joined at "mark" / "of the target video"; and it printed `Picture 1` / `Shot 1` without angle brackets or square brackets here, unlike I2VA and L2VA. It is unclear whether that is a guide inconsistency or fetcher normalisation.)
  - L2VA: `How the reference pictures align with the target video — <Picture 1> (from [Shot N]) aligns with the S.SS-second mark of the target video.`
  - The line stands first in the prompt, before the first field (F11). Placeholder `S.SS` = "the effective video duration formatted to exactly two decimal places"; `N` = "the index of the actual final shot". Separator after "video" is an em dash with spaces as returned. Seconds format: two decimals, e.g. `0.00`.
- **Source:** same base guide URL (instruction-line section and Cases)
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** medium
- **Domain-model impact:** none

### F13 – Base guide: shot markers
- **Statement:** First shot: `[Shot 1]` with no time. Later shots: `[Shot 2] At 00:03.500, the camera cuts to...` – the sentence continues on the same line after `At MM:SS.mmm,` (comma after the time). The rule: "a strictly increasing cut time that falls within the video duration". The fetcher stated the `MM:SS.mmm` format is inferred from examples in the base guide; the ref guide and tela doc both state it as `[Shot N] At MM:SS.mmm` (see F16, F20). Cut verbs seen: "the camera cuts to", "the shot transitions to".
- **Source:** base guide (shot rules); ref guide; tela skills/tela/models/minimax-h3.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/models/minimax-h3.md
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** medium
- **Domain-model impact:** none

### F14 – Ref guide: six sections as `label:` lines, fixed order
- **Statement:** Order: `subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`. Each label is followed by a colon. In the Section 7 example, `subject_definitions:` stands alone on its line and its entries (one per line) follow on the next lines. For the other labels, the fetcher did not return whether text is on the same line or on following lines. Tela's templates show `summary:` followed by `[reference generation] ...` (layout unclear: next line or same line). The fetcher said "a blank line between sections" at summary level only.
- **Source:** ref guide – https://huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md (Section 7 example); tela minimax-h3.md (Templates 1–2)
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** low
- **Domain-model impact:** none

### F15 – Ref guide: `subject_definitions` entry syntax
- **Statement:** One entry per line, `<Subject N> is <description> in <Picture K>, ...`. Verbatim examples:
  - `<Subject 2> is the fluffy white Samoyed in <Picture 2>, <Picture 3>, and <Picture 4>, with thick white fur, ...` (several images of one subject: "in <Picture 2>, <Picture 3>, and <Picture 4>")
  - `<Subject 1> is the woman whose appearance comes from <Picture 1> and whose walking motion comes from <Video 1>.` (mixed assets in one subject)
  Citations use `<Picture N>`, `<Video N>`, `<Audio N>`, not "image 1". Rule: an image gets its own `<Picture N>` entry only when it is a concrete frame (first frame, keyframe, last frame, storyboard reference). If it only defines character, scene, costume or style, it is cited inside a `<Subject N>` definition. Tela templates use a colon form instead: `<Subject 1>: The woman from <Picture 1>, keeping her exact face, ...` – a difference to the guide's `is` form.
- **Source:** ref guide (subject_definitions, Section 7 example); tela minimax-h3.md Template 1
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** medium
- **Domain-model impact:** none

### F16 – Ref guide: `summary` prefix and `retention_analysis` entries
- **Statement:**
  - Summary starts with a square-bracketed task-type prefix ("It begins with a square-bracketed task-type prefix:"). Task types (as listed by the fetcher, wording as returned): keyframe completion, reference generation, video editing, video continuation, audio reuse, audio reference. Combine with " + ", no repeats: `[video continuation + keyframe completion]`. Single: `[reference generation]`.
  - Subject entry: `<Subject 1> (appears in [Shot 1], [Shot 3]): fully_preserved - ...` (label, shot list in parentheses, colon, marker, " - ", text).
  - Audio entry: `<Audio 1>: fully_copy - <Audio 1> is reused 1:1 as the target video's complete final audio track.`
  - Visual markers listed: `fully_preserved`, `partially_preserved`, `attribute_transfer`, `weak_reference`. Audio markers: `fully_copy`, `partially_copy`, `reference`, `weak_reference`. The marker attaches after the colon of the `<Subject N>` / `<Audio N>` label.
  The task-type list was returned as a bullet list, not a verbatim quote; check exact casing/wording against the raw file.
- **Source:** ref guide, Sections 3, 4.1, 4.2
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** medium
- **Domain-model impact:** none

### F17 – Speech patterns
- **Statement:**
  - Speaker id placed after the visual label: `<Subject 2> (S1)`; compound `(S1,S2)`; same id across shots; ids assigned in order of actual vocal events; off-screen speakers use the same form and are marked "off-screen".
  - Dialogue: `<d>[English] I get off at the next station.</d>` (ref guide: `<d>[Language] ...</d>`, original language kept). Inside `<d>` only the language tag and the spoken content.
  - Voiceover wording: "says in an off-screen voiceover", followed by the on-screen character's lips remaining closed (base guide). Ref guide gives no voiceover wording.
  - `[unclear]` for unintelligible spans (ref guide only; base guide does not mention it).
  - `<scenetrans>` and `<cutoff>`: named (dialogue across a cut; speech cut off by video end; continuous audio across shots). No syntax obtained in either guide as returned; the ref guide defers to the base guide, and the base guide's treatment was not returned in detail. GAP.
- **Source:** base guide; ref guide (speech section)
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** medium
- **Domain-model impact:** none

### F18 – Tela: forced audio (lip-sync) wording
- **Statement:** In `--audio forced` mode, no speaker tags: do not add `(S1)` or `<d>` tags. The prompt states that `<Subject 1>` lip-syncs `<Audio 1>` or the original vocal performance of `<Video 1>`. Template 1 example sentence: "Her lips move in tight synchronization with <Audio 1>". Tela cli.md Example B: "Matches <Audio 1> verbatim with synchronized lip motion." and "lip-synced speech timing as the performer in <Video 1>". cli.md section "Prompting MiniMax-H3" does not mention `--audio forced`; the rule is in skills/tela/models/minimax-h3.md. Flag table (cli.md, Core Flags): `--audio` "`forced`, `generate`, `none`, or path to an external audio file"; "`forced` with single guide or single audio, else `generate`"; "multiple audio refs default to `generate` and reject `forced`."
- **Source:** tela minimax-h3.md (lip-sync/forced section) – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/models/minimax-h3.md ; https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md (Core Flags, Example B)
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F19 – Tela: label numbering per type, in `--ref` order
- **Statement:** Each media type is numbered "1-based in CLI `--ref` order" and keeps the same meaning in every section (minimax-h3.md). So `<Picture N>`, `<Video N>`, `<Audio N>` are counted per type. cli.md `--ref` row: "Reference image `<Picture 1..N>`", "reference video `<Video 1..K>`", "each keeps its own aspect ratio and soundtrack `<Audio j>`", "standalone audio `<Audio 1..N>`". Example B: "`--ref guide.mp4` (`<Video 1>` + `<Audio 1>`)" – a video's soundtrack takes an `<Audio>` number. How the video soundtrack `<Audio j>` and standalone audio share one counter was not stated in what was returned. `--first-frame` / `--last-frame` are "unlabeled keyframes" and create no `<Picture K>` slot: never write `<Picture 1>` for them. Limits: up to 16 videos in one Ref2VA render; up to 16 discrete voice tracks.
- **Source:** tela minimax-h3.md (label rules); cli.md Core Flags
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F20 – Limits a checker could enforce
- **Statement:**
  - `overall_soundscape`: "Use 1–4 English sentences in one continuous paragraph." (base guide)
  - `non_diegetic_music`: "Use 1–3 English sentences." (base guide)
  - `detailed_description` (ref guide): normally 350-500 English words for generation tasks; dense dialogue takes priority; video-editing tasks are not bound.
  - Shots: base guide FL2VA "generally favors a single shot"; multiple only when explicitly specified. Later shot times strictly increasing and within the video duration. No maximum shot count, no minimum shot length, no base-guide word counts stated.
  - Languages: body in English; dialogue, lyrics, visible text keep original language. `<d>` allowed languages: no list given (examples show `[English]`).
  - Camera terms: no closed list. Examples: "Push In / Pull Out", "Tracking Shot", "with small amplitude", "at slow speed"; "Add amplitude and speed only when they are meaningful." Ref guide asks for movement type, amplitude, speed in natural English.
- **Source:** base guide; ref guide
- **Retrieved:** 2026-12-14
- **Tier:** 1
- **Confidence:** medium
- **Domain-model impact:** none

Method note for F21–F27 (third run, 2026-12-14): all 7 raw URLs were fetched OK (no 404). The fetcher is a
summariser; quotes are as returned. Most playbooks defer the prompt format to `models/minimax-h3.md`, which the
fetcher answered only partly. Base URL: https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/

### F21 – Tela i2v / first-last frame: FL2VA checkpoint, no prompt skeleton, keyframes never labelled
- **Statement:** Checkpoints named: FL2VA "minimax_h3_fl2va_pruned_int8_convrot.safetensors" / "minimax-h3-fl2va-int4.safetensors"; Ref2VA "minimax-h3-ref2va-int4.safetensors" (listed on the page). Flags: "--first-frame start.png", "--last-frame end.png". i2v.md gives no prompt skeleton (defers to models/minimax-h3.md). It says "never write `<Picture 1>` in `--first-frame`/`--last-frame` prompts"; models guide: they "are unlabeled keyframes and do **not** create `<Picture K>` slots"; "Non-speech `FL2VA` transitions (`--first-frame`/`--last-frame`) & loops"; "Keep prompts to 1–3 concrete sentences describing the camera trajectory". The base guide's instruction line ("For the target video…" / "How the reference pictures align…") is not mentioned in either file: neither required nor forbidden (gap). So Tela's prompt form for keyframes is short prose, not the three base fields (inferred from "1–3 concrete sentences"; no skeleton shown).
- **Source:** tasks/minimax-h3/i2v.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/minimax-h3/i2v.md ; models/minimax-h3.md (first/last frame notes)
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F22 – Tela t2v: checkpoint FL2VA int4, format deferred
- **Statement:** t2v.md shows checkpoint "minimax-h3-fl2va-int4.safetensors" and "--prompt @/abs/speech_prompt.txt". It states: "Prompt format, mandatory speech syntax, `17k + 5` frame cadence & official knots: read [`../../models/minimax-h3.md`]". No skeleton given; whether prose, three fields or six sections is not stated in the returned text.
- **Source:** tasks/minimax-h3/t2v.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/minimax-h3/t2v.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F23 – Tela v2v-edit: flags and denoise values; no prompt skeletons
- **Statement:** No prompt skeleton, no `summary` prefix, no `<Video 1>` token on this page (defers to models guide). Flags/values:
  - (b) masked edit: "--canvas scene.mp4 --mask mask.mp4:grow=8:feather=12 --denoise 0.85 --audio scene.mp4"; "`0.85–1.0` for garment/object/background swaps."
  - (c) face fix: "--canvas clip.mp4 --mask face_mask.mp4:feather=12 --facefix --denoise 0.65 --audio clip.mp4"; "Use `0.55–0.75` for `--facefix` or structure-preserving tweaks". The only `<Picture 1>` in the page is in a `--facefix` example prompt.
  - (a) prompt-only edit: not covered.
  - (d) `--remake`: the page has no `--remake` flag; nearest: "`--preset viggle-remake` ships swap knots". ref2v.md: "6-section swap template" = "Template 1" in models/minimax-h3.md, prompt passed as "--prompt @/abs/swap_prompt.txt".
  - (e) keyframe-guided remake: "--ref /abs/edit_source.mp4 --ref /abs/edited_f12.png --ref /abs/edited_f190.png" with "--pins 12,190 --frames 226 --seed 0". Source is a plain `--ref` video; edited keyframes are further `--ref` images, positions by `--pins` (frame indices, comma list, same order as the image refs as shown).
  - A mode "Rejects `--canvas`, `--mask`, `--facefix`, `--denoise < 1.0`, `--extend`, `--controlnet`" (the mode name was not returned).
  models guide: "keeping `<Picture 1>` in a Remake prompt works cleanly with a visual `--refmod`."
- **Source:** tasks/minimax-h3/v2v-edit.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/minimax-h3/v2v-edit.md ; tasks/minimax-h3/ref2v.md ; models/minimax-h3.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F24 – Tela long-video / extension: flags and values; prose prompt
- **Statement:** Syntax: "`--extend <clip>[:<frames>][:at=<idx>][:no-audio][:soft]`" (repeatable; "`off`/`none` clears"). Example "--extend /abs/intro.mp4:39"; default bridging "`5 + 17k` / `39 + 51k` boundaries". "`--window-frames` snaps to `17j + 5`", minimum 39; recommended "`--window-frames 124`" with "`--window-blend warmup:4:5`" for 10–30 s+; "`--window-overlap 22`" (stride about 102). The only continuation prompt example is prose: "She turns toward the window as rain clears and footsteps fade down the corridor." No "video continuation" task type and no `<Video 1>` token on this page. Seconds of source used as context: not stated (frames via `:<frames>` only). Whether `--extend` combines with windowing: not stated.
- **Source:** tasks/minimax-h3/long-video.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/minimax-h3/long-video.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F25 – Tela refmod: parameters; prompt reference form not in playbook
- **Statement:** The playbook does not say how a prompt refers to a baked refmod or the numbering order of refmods vs `--ref` (defers to models guide). Models guide only: "Pre-encoded RefMods inject directly into DiT latent space (bypassing Qwen3-VL)"; `<Picture 1>` stays valid in a Remake prompt with a visual `--refmod`. Verbatim:
  - "Stacks with other `--refmod` and raw `--ref` entries"
  - `--concept`: "Metadata tag only (alias `--concept-type`: `character`, `style`, `object`, `voice`)"
  - `--retention`: "Float in `[0, 1]` or preset: `fully_preserved` (`1.0`), `partially_preserved` (`0.7`), `attribute_transfer` (`0.4`)"; "`effective_strength = strength * retention`"
  - `--description`: "Short description embedded in metadata"
  - `--mask`: "Plain RGB image path only (NO `:invert`/`:grow`/`:feather` modifiers; ignores PNG alpha)"; "**White (`255`) = keep foreground sharp, Black (`0`) = blur/attenuate background**"
  - "Syntax: `--refmod <name|path>[:strength[:copies]]` (repeatable)"; "`strength` in `[0, 1]` (default `1.0`…"; "`copies` in `1..10` (default `1`; duplicates every item `copies` times to boost conditioning weight)"
- **Source:** tasks/minimax-h3/refmod.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/minimax-h3/refmod.md ; models/minimax-h3.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F26 – Tela control / ControlNet
- **Statement:** "Fun ControlNet-Union v2 for Depth, Pose, Canny on MiniMax-H3 video checkpoints." Supported on "`INT8` or `BF16`" checkpoints. Strength syntax: "(defaults `1.0:0.0:1.0`, bare names resolve in `model_patches/`, `off`/`none` clears)" (the meaning of the three numbers was not returned). Clip: "automatically `fit_cover`-cropped and last-frame-clamped to `--frames`". "Incompatible with `--step-cache`, `--reuse-blocks`, `--ref-cache`, `--window-frames`, `--canvas`". Prompt wording rule: "Never name guides, masks, skeletons, dots, or overlays — even to forbid them." No recommended strengths and no control-specific skeleton returned. The exact flag name (`--control` vs `--controlnet`) was listed together, not resolved.
- **Source:** models/minimax-h3.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/models/minimax-h3.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F27 – Tela dub
- **Statement:** Only: "`--dub clip.mp4` (skips Video VAE decode; defaults to `--audio generate`)" (v2v-edit.md). Prompt form, `<Video 1>` naming and language tags for dub: not covered in any of the returned text.
- **Source:** tasks/minimax-h3/v2v-edit.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/minimax-h3/v2v-edit.md ; models/minimax-h3.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** low
- **Domain-model impact:** none

## Conflicts, caveats and gaps
- Max reference images: the repo says 1–4, 9 only via `max_references`. HF and ComfyUI say 9 images, 3 videos, 3 audio, 12 files.
- Negative prompts: Tela documents `prompt_neg` for H3 shots and `--prompt-neg`, with cfg 4.5–5.0 for undistilled base. The HF guides and ComfyUI say nothing or "none". Ideogram 4.6 rejects them in Tela. The Ideogram docs say to phrase positively. This is a split between model, preset and sampler, not a direct contradiction.
- Sampler and steps: Tela gives 6 steps for the Pika Flex LoRA default, ComfyUI native gives 20 (turbo 8, floor about 4–6). Different checkpoints.
- Ideogram edit prompts: the Ideogram docs and Tela agree on "describe the change". ComfyUI and Tela differ on how references reach the rewriter (a wiring detail in ComfyUI, not Tela).
- Max size: Tela says sides must be multiples of 16 (32 recommended), the ComfyUI doc says the 32-pixel grid. Consistent with Tela's recommendation.
- The fetch tool summarises. Exact wording, tag syntax and examples must be confirmed on the raw pages before anything is copied into a skill.
- Not read: Tela `models/minimax-h3.md` and `tasks/*`; the last 9 KB of `cli.md`; `references/*.txt`; MiniMax's blog; platform.minimax.io/h3-license; ComfyUI `minimax-h3.md` overview; Ideogram "5 common pitfalls and fixes"; `docs.ideogram.ai/llms-full.txt`.
- No source says what Tela's H3 base (non-Ref2VA) prompt must look like beyond the HF guides. Tela's `--ref :prompt` use is documented only by its flag description.
- No licence found that allows vendoring guide text. Summarise and link is the safe reading from the evidence, not a stated rule.
- The file counts "4 months ago" on the HF listing look inconsistent with a Dec 2026 H3 release. This was not checked, and it does not affect the findings.
- Second run (F11–F20): F1–F10 were not re-read by the researcher, so no contradiction is asserted. Points to compare: whether F1–F4 claimed a JSON or heading layout (the guide shows `label: text` lines); whether they gave the FL2VA line with or without `<>`/`[]`; and the `<Subject N> is ...` form of the guide against the `<Subject N>: ...` form of Tela's templates.
- Second run, gaps: the guides were read through a summarising fetcher, with no byte-exact raw dump (verify with `curl` on the raw URLs if byte accuracy is needed); the exact blank-line and newline layout between the three base fields and between the six ref sections (same line or next line for `summary:`, `retention_analysis:`, `detailed_description:`) is not confirmed verbatim; the FL2VA line's bracket inconsistency (`Picture 1 (from Shot 1)` without `<>`/`[]`) is unresolved; the `<scenetrans>` / `<cutoff>` syntax was not obtained, and `[unclear]` appears only in the ref guide; the exact wording of the six task types is not confirmed as quotes; Tela's cli.md was read only up to char 100000 of 111128; the shared counter rule between a reference video's soundtrack `<Audio j>` and a standalone `--ref` audio is not stated in the returned text.
- Third run (F21–F27), conflicts with F11–F20: F11/F12 describe the base guide's three fields plus instruction line. Tela's keyframe path shows only "1–3 concrete sentences" and never `<Picture K>`; this is not a verified contradiction (the instruction line is neither required nor forbidden there). I2VA's `<Picture 1>` in the instruction line against Tela's "never write `<Picture 1>`" for `--first-frame`/`--last-frame` is a difference between the model guide and Tela's CLI convention. F19 (per-type numbering) is consistent with the models guide; F23 shows `<Picture 1>` kept in Remake prompts with a refmod.
- Third run, gaps: the summariser did not give `models/minimax-h3.md` Templates 1–N in full (6-section swap template, edit/dub/control skeletons); a direct read of that file is still needed for the prompt-only edit, the remake swap skeleton, the `summary` prefixes per task, the `<Video 1>` naming, dub, control strengths and the meaning of `1.0:0.0:1.0`. Whether FL2VA prompts use the base-guide instruction line is unstated. Refmod numbering against `--ref` is unstated. The seconds of source context for `--extend` are unstated.

## Open questions for the grilling
- Do the shipped prompts for vast and Pika-less H3 move to the official three-field format with `[Shot N]` or keep the vast template's `SHOT 1:` form that worked in ST-070?
- Does Ref2VA (identity references, Flex prompt) use `<Subject N>` and `retention_analysis`, or the existing Flex object?
- Is a trailing negative sentence kept for H3 given no source supports it?
- Is speech written as `<d>[Language] …</d>` with `(Sx)` IDs in lip-sync prompts?
- Does the agent get the full guide text (licence unclear) or a summary with links?
- Does the Ideogram prompt-writing rule apply when Magic Prompt is on (ComfyUI default) versus off (Tela)?
- Which tier of source is the authority when ComfyUI settings (20 steps) and Tela settings (6 steps) disagree?
