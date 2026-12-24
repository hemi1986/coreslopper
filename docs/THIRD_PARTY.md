# Third-Party Notices

This file records third-party skills, libraries, assets, and terms used by this repository. It is updated whenever a dependency or vendored file changes.

## Matt Pocock skills

- **Source:** <https://github.com/mattpocock/skills>
- **License:** MIT
- **Pinned commit:** `4ae2317ddb22b046e26455e4f9c9b3aaaf62212d` (2026-10-31)
- **Installed:** 2026-11-08 via `npx skills add`; the adopted skills and their supporting files were copied into `.claude/skills/`.
- **Vendored location:** `grill-me` and `grilling` ship to workspaces from `workspace/.claude/skills/`; `writing-for-agents` and `domain-modeling` are engineering skills in the upstream repository's `.claude/skills/` and do not ship ([ADR 0036](adr/0036-workspace-payload.md)).

### Adopted skills

| Skill | Upstream path | Purpose | Adaptation |
|---|---|---|---|
| `grill-me` | `skills/productivity/grill-me/SKILL.md` | User-invoked wrapper that starts the grilling interview | Vendored as-is. Keeps upstream `disable-model-invocation: true`. |
| `grilling` | `skills/productivity/grilling/SKILL.md` | Relentless interview that sharpens a plan, brief, treatment, or storyboard | Vendored as-is. |
| `writing-for-agents` | `skills/productivity/writing-for-agents/SKILL.md` + `SKILL-MECHANICS.md` | How to write skills, `AGENTS.md`, and `CLAUDE.md` | Vendored as-is. Replaces the requested `write-a-skill`, which no longer exists upstream. |
| `domain-modeling` | `skills/engineering/domain-modeling/SKILL.md` + `GLOSSARY-FORMAT.md` + `ADR-FORMAT.md` | Build and sharpen the domain model, glossary, and ADRs | Adapted to read/write `docs/glossary.md` and `docs/adr/` instead of root `GLOSSARY.md`. Replaces the requested `ubiquitous-language`, which no longer exists upstream. |

### Summary for review

- **`grilling`** treats a plan as a design tree and asks the whole current frontier in rounds, one numbered question per decision, each with a recommended answer. It waits for answers before the next round and does not act until the user confirms shared understanding. `grill-me` is a thin user-invoked entry point that calls it.
- **`writing-for-agents`** explains how agent-consumed documents work: context pointers, context vs. cognitive load, information hierarchy, progressive disclosure, completion criteria, splitting, leading words, and pruning. `SKILL-MECHANICS.md` covers frontmatter, model-invoked vs. user-invoked skills, and router skills. We use it whenever we create or revise a skill.
- **`domain-modeling`** is the active discipline for terminology: challenge fuzzy words, test edge cases, update the glossary inline, and write a short ADR only when a decision is hard to reverse, surprising without context, and the result of a real trade-off. `GLOSSARY-FORMAT.md` defines the glossary shape; `ADR-FORMAT.md` defines the one-paragraph ADR shape.

### MIT license text

```text
MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Loopforge H3 camera shots (Shot Library, vendored)

- **Source:** <https://github.com/loopforge0/minimaxh3-shots-skills>
- **License:** MIT License (Copyright (c) 2026 Loop Forge); the license text ships beside each `SKILL.md` as `LICENSE`
- **Pinned commit:** `91cf6e2b6ee793b054f1754b2a0f316371fa558c` (2026-10-28), vendored 2026-12-16 (ST-211)
- **Vendored location:** `workspace/.claude/skills/h3-camera-shots/` (`SKILL.md`, `shots/`, `references/`) and `workspace/.claude/skills/h3-shot-iteration/` (`SKILL.md`, `references/`) ship to workspaces from `workspace/.claude/skills/`; `workspace/skills-lock.json` pins both skills.
- **Left out on purpose:** `prompts/`, `scripts/` and `docs/` of the upstream repository are not copied. MiniMax's own `h3-prompt-writing` skill is not vendored (`h3.md`).

### MIT license text

```text
MIT License

Copyright (c) 2026 Loop Forge

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## MiniMax H3 Ultimate Max workflow (the_frizzy1, vendored)

- **Source:** <https://github.com/Thefrizzy1/The_frizzy1-Workflows/tree/main/workflows/minimax/h3-ultimate-max-12gb>
- **License:** MIT License (Copyright (c) 2026 The_frizzy1), text below
- **Version:** v1.3.1 (2026-12-16), vendored 2026-12-18 (ST-232)
- **Vendored location:** `comfyui/workflows/h3-max.json`, an API export of the workflow. Adapted: the input loaders the
  export drops are restored and wired as in the UI export, the inputs coreslopper fills carry `cs:` tags, the save
  prefix is `video/H3_Max`, and the ControlNet patch is the Fun ControlNet Union 2.0 int8 file (ADR 0073).
- **Not vendored:** the model weights (MiniMax H3 Community License, see *Model providers*) and the node packs
  ComfyUI-piFlow, ComfyUI-Steppe and ComfyUI-WepeNerd, which the user installs into ComfyUI.

### MIT license text

```text
MIT License

Copyright (c) 2026 The_frizzy1

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Mannequin library (Quaternius Universal Animation Library 1 and 2)

- **Source:** Quaternius, Universal Animation Library – <https://quaternius.itch.io/universal-animation-library> and <https://quaternius.com/packs/universalanimationlibrary.html>; Universal Animation Library 2 – <https://quaternius.itch.io/universal-animation-library-2> and <https://quaternius.com/packs/universalanimationlibrary2.html>
- **Tier:** Standard (free) of both packs; the paid Pro and Source tiers and Mixamo files are not shipped
- **License:** CC0 1.0 Universal (public domain dedication); each pack's licence text ships beside its GLB (`UAL1_License.txt`, `UAL2_License.txt`)
- **Downloaded:** 2026-12-17 from itch.io
- **Vendored location:** `packages/remotion/public/mannequin/` – the in-place `UAL1_Standard.glb`, `UAL2_Standard.glb` and the female mesh `Female Mannequin/Unreal-Godot/Mannequin_F.glb`; the `_RM` root-motion GLBs, FBX files and `.blend` sources stay out
- **Use:** the workspace's mannequin library and its moves (`packages/core/src/mannequin-moves.ts`; ADR 0074 decision 3)

## Claudia (library character)

- **Source:** <https://claudia.gallery/> – the identity text and rules from <https://claudia.gallery/claudia/>, the reference sheets from <https://claudia.gallery/kit/> (`claudia-reference-sheet.jpg`, `claudia-face-sheet.jpg`, unchanged)
- **Author:** anabology. Claudia is an open character; the sheets are AI-generated images
- **Terms:** <https://claudia.gallery/use/> – images, videos, songs, stories, games, and merch with her are allowed, commercial or not, without asking; a credit ("Claudia by anabology") is appreciated, not required. She is always an adult, and nothing explicit is made with her. The kit that holds the sheets is under the MIT License (Copyright (c) 2026 claudia.gallery contributors)
- **Not covered, not shipped:** the films' songs and stems, the Suno voice, and third-party material in the films. Claudia is fan work about Claude, not affiliated with or endorsed by Anthropic
- **Downloaded:** 2026-12-24
- **Vendored location:** `library/characters/claudia/`

### MIT license text

```text
MIT License

Copyright (c) 2026 claudia.gallery contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Onboarding and build dependencies

The published `coreslopper` package uses these MIT-licensed libraries in addition to the runtime dependencies:

| Package | License | Use |
|---|---|---|
| `@clack/prompts` | MIT | Interactive onboarding prompts |
| `tsup` | MIT | Bundling the npx entry point with esbuild |

`commander`, `yaml`, and `zod` are also MIT-licensed and are declared in the root `package.json`.

## Remotion

- **Package:** `remotion`, `@remotion/three`, and related `@remotion/*` packages
- **Version:** 4.0.541 (pinned in `package.json`)
- **License:** Remotion License — source-available, not OSI open source
- **Terms:** <https://www.remotion.dev/docs/license>
- **Summary:** Free for individuals, for-profit organizations with up to 3 employees, and non-profit organizations. Larger for-profit organizations need a company license. The license does not cover third-party codec patents.
- **Obligation:** This repository's MIT license does not relicense Remotion. Users are responsible for complying with the Remotion License for their entity and use case.

## Motion craft (vendored references)

Outside craft knowledge for motion shots, vendored at a pinned commit on 2026-11-29 (ST-087). Everything lands under
`workspace/.claude/skills/remotion-motion/craft/` (`.claude/skills/remotion-motion/craft/` in a workspace), where it is
read only when the `remotion-motion` skill points to it; none of it is a discoverable skill. Re-vendoring is a manual
chore with a new commit pin that reapplies the changes listed under "Vendored with changes".

| Source | Commit | Vendored paths | Location in `craft/` | Licence |
|---|---|---|---|---|
| <https://github.com/remotion-dev/skills> | `a3f4098a2afd0e13f6a6f8c8760e275f75457ea9` (2026-11-24, skills 4.0.547) | `skills/remotion-markup/` (Markdown only, without `remotion-maps/`), `skills/remotion-docs/SKILL.md`, `skills/remotion-captions/` (Markdown only) | `remotion/` | Remotion License, the licence a workspace already accepts with Remotion (see "Remotion" above) |
| <https://github.com/LottieFiles/motion-design-skill> | `d77a9fc8cb371cab1ba5420df5bfd232cd14c9bb` (2026-11-19) | `skills/motion-design/`, plus `LICENSE` | `motion-design/` | MIT |
| <https://github.com/alexgreensh/anidoodle> | `4ae27d2c281fcfd01bce87ab13dc5ad4df81a795` (2026-11-05) | `skills/anidoodle/SKILL.md`, `skills/anidoodle/references/`, plus `LICENSE` and `NOTICE` | `anidoodle/` | Apache-2.0; `LICENSE` and `NOTICE` ship beside the files |
| <https://github.com/xikhar/papercraft> | `30e9aaff8aa244e2237f3ea8921952dcd2e8cda8` (2026-11-28) | `skills/papercraft/` with its three.js plumbing (`assets/lib/`, `assets/templates/`, `assets/examples/`, `assets/lights.json`), plus `LICENSE` | `papercraft/` | MIT |
| <https://github.com/Vincentwei1021/mg-styles-15> | `51703de5019bd945e8b1ffe1417f425615f9c144` (2026-11-29) | per film: `prompts/<film>.md` as `<film>/prompt.md` and the film's source from `demos/<film>/` as `<film>/source/`; `rubric.md`, `template.md`, `LICENSE` | `mg-styles/` | MIT |

Left out on purpose:

- `remotion-dev/skills`: the router `remotion-best-practices` and `remotion-create`, `remotion-studio`, `remotion-render`,
  `remotion-interactivity`, `remotion-elements`, `remotion-license`, `remotion-saas`, `remotion-upgrade`,
  `remotion-multimedia`, `remotion-markup/remotion-maps/`; the Codex metadata (`agents/openai.yaml`) and icons; and
  `remotion-markup/connected-compositions.md`, `compositions.md` and `video-editing.md`, which are about editing a
  timeline in Remotion Studio (the storyboard is the source of a production's timeline).
- anidoodle: the engine, `example/`, `assets/` (the gallery sheet), the music and the sound pack.
- papercraft: `scripts/*.py` (capture and texture tools) and the gallery images in `assets/gallery/`.
- mg-styles-15: the rendered films, photos, textures, the HDRI, the instrument samples (`lib/audio/`), the renderer
  (`harness/`), the site, and per film `audio.py`, `out/` (render output), `tools/`, `work/` and `assets/` (asset
  preparation scripts and data, map data, glyph meshes).

### Vendored with changes

Only Remotion files changed; every API fact and the `MUST`/`SHOULD` wording stay as upstream wrote them.

| File in `craft/` | Change | Why |
|---|---|---|
| `remotion/remotion-markup/SKILL.md` | Removed the "load Remotion Best Practices" line, the `timeline-structure.md` reading step and the Remotion Interactivity pointer, both "Maps" sections, the "Connected compositions" and "Compositions and stills" sections and the `video-editing.md` pointer; the Studio rationale dropped from the fps and transform examples; the example uses a plain `div` instead of `Interactive.Div`; the captions pointer goes to `../remotion-captions/SKILL.md`; "Visual checks" points to `npm run cli -- render` instead of `remotion-studio` and `remotion-render` | Pointers to skills that are not vendored; Studio editing is not how a workspace builds; our `render` does the frames |
| `remotion/remotion-markup/multi-scene-video.md` | Removed the `timeline-structure.md` and connected-compositions pointer | Not vendored |
| `remotion/remotion-markup/calculate-metadata.md` | `remotion-multimedia` helpers point to `../remotion-docs/SKILL.md` | Not vendored |
| `remotion/remotion-markup/audio.md` | `remotion-multimedia` `getAudioDuration` points to `../remotion-docs/SKILL.md` | Not vendored |
| `remotion/remotion-markup/sequencing.md` | Removed the `Interactive.create()` editing advice, the `timeline-structure.md` and `video-editing.md` pointers | Studio editing; not vendored |
| `remotion/remotion-markup/transitions.md` | Removed the Studio timeline note; the `Chapter` example no longer points to `timeline-structure.md` | Studio editing; not vendored |
| `remotion/remotion-markup/text-highlights.md` | "Keep `progress` inline for Studio interactivity" became "Drive `progress` with `interpolate` from the current frame" | Pointer to `remotion-interactivity` |
| `remotion/remotion-markup/cropping.md` | Removed the Interactivity Best Practices line | Pointer to `remotion-interactivity` |
| `remotion/remotion-markup/timing-props.md` | Removed the `remotion-interactivity` pointer | Not vendored |
| `remotion/remotion-markup/timing.md` | "Studio-editable animation patterns" became "Transform shorthands", without the Studio rationale | Studio editing rule |
| `remotion/remotion-markup/html-in-canvas.md` | `npx remotion render --gl=angle` and the Studio config became a pointer to `npm run cli -- render` | Our `render` picks the GL renderer |
| `remotion/remotion-markup/light-leaks.md` | "Keep `progress` inline so it is editable in Remotion Studio" became "Compute `progress` from the current frame" | Studio editing rule |
| `remotion/remotion-markup/effects.md` | Removed "editable in Studio" from the reasons to prefer a custom effect | Studio editing rule |
| `remotion/remotion-markup/color-correction.md` | Removed "so Studio can edit them" and the "Studio workflow" section, keeping its rule for animating Curves points as "Animating curves" | Studio editing rule |
| `remotion/remotion-captions/SKILL.md` | Removed "Post-creation" (load Remotion Best Practices, open Remotion Studio) | Not vendored; Studio |
| `remotion/remotion-captions/display-captions.md` | The Basic Captions element and `remotion elements use` section became a note to build the caption component in `packages/remotion/src/components/`; removed the Caption editor paragraph | Remotion Elements are out of scope; Studio editing |
| `remotion/remotion-docs/SKILL.md` | Removed the "load Remotion Best Practices" line | Not vendored |

Vendored as-is from `remotion-dev/skills`: `remotion/remotion-markup/` `3d.md`, `arabic-text.md`,
`audio-visualization.md`, `embedding-videos.md`, `ffmpeg.md`, `gifs.md`, `google-fonts.md`, `images.md`,
`local-fonts.md`, `lottie.md`, `measuring-dom-nodes.md`, `measuring-text.md`, `motion-blur.md`, `parameters.md`,
`sfx.md`, `silence-detection.md`, `video-matting.md`; `remotion/remotion-captions/import-srt-captions.md`,
`remotion/remotion-captions/transcribe-captions.md`. Every file of the other four sources is vendored as-is.

The vendored Remotion skills are written for Remotion 4.0.547; the workspace pins 4.0.541 (`package.json`).

## 3D postprocessing and particles

| Package | License | Use |
|---|---|---|
| `@react-three/postprocessing` | MIT | The postprocessing stack of the 3D layers (`packages/remotion/src/components/PostFx.tsx`); its dependencies `maath` (MIT) and `n8ao` (ISC) come along |
| `postprocessing` | Zlib | The effects and the composer under `@react-three/postprocessing` (its peer dependency) |
| `three.quarks` (and its dependency `quarks.core`) | MIT | The particle component `VfxParticles` (`packages/remotion/src/components/VfxParticles.tsx`); pinned to 0.16, the last line that supports `three` 0.181 |

Sources: <https://github.com/pmndrs/react-postprocessing>, <https://github.com/Alchemist0823/three.quarks>.

## Lottie and GSAP

| Package | License | Use |
|---|---|---|
| `@remotion/lottie` | Remotion License (see above) | Remotion's `Lottie` component, which plays a Lottie animation frame by frame (`packages/remotion/src/components/LottieLayer.tsx`); pinned to the Remotion version |
| `lottie-web` | MIT | The Lottie player under `@remotion/lottie` (its peer dependency); pinned to 5.13.0. The render bundle uses its light SVG player (`build/player/lottie_light.js`), which has no expression engine |
| `gsap` (with `SplitText`) | GSAP Standard "no charge" License | The paused timelines and the text splitting of `KineticLyrics` (`packages/remotion/src/components/KineticLyrics.tsx`, `src/lib/kinetic.ts`); pinned to 3.15.1 |

GSAP is not open source. Its standard "no charge" licence lets anyone use GSAP and its plugins, `SplitText`
included, without a fee, also commercially; it excludes use in a product that competes with Webflow's visual
animation tools. coreslopper renders videos with it. The terms are at <https://gsap.com/standard-license>; the `gsap`
package names them in its own `package.json` and README. coreslopper does not bundle or redistribute GSAP: it is a
dependency that each workspace installs from npm. Webflow can amend the licence and can terminate it on a breach, so
users are responsible for the current terms. As with Remotion, the repository's MIT licence does not relicense GSAP.

Lottie files are content, not code: every file a project plays carries its provenance sidecar
`assets/lottie/<name>.source.yaml` (source, page, creator, licence, credit), and the release credits carry its credit.

Sources: <https://www.remotion.dev/docs/lottie>, <https://github.com/airbnb/lottie-web>, <https://gsap.com/standard-license>.

## A2UI 1.0 schemas (vendored)

The surface validator (`packages/core/src/surface.ts`, [ADR 0069](adr/0069-board-hosts-agent-sessions-and-surfaces.md))
checks board questions and agent reports against the JSON Schemas of the A2UI 1.0 specification, vendored unchanged.

- **Source:** <https://github.com/a2ui-project/a2ui>
- **License:** Apache-2.0 (Copyright Google LLC); the license text ships beside the files as `LICENSE`
- **Pinned commit:** `0ceb6de7831fef6e3028c7f6531ba9e9a7d0637e` (2026-12-11), vendored 2026-12-13 (ST-159)
- **Vendored location:** `packages/core/src/surface/a2ui/`; `SOURCE.md` there maps each file to its upstream path

| File | Upstream path |
|---|---|
| `agent_to_renderer.json` | `specification/v1_0/json/agent_to_renderer.json` |
| `common_types.json` | `specification/v1_0/json/common_types.json` |
| `catalog_definition.json` | `specification/v1_0/json/catalog_definition.json` |
| `basic_catalog.json` | `catalogs/basic/v1/catalog.json` |

The surface catalog (`packages/core/src/surface/surface-catalog.json`) copies thirteen components and the function
`required` of the Basic Catalog unchanged and adds coreslopper's own `CandidatePicker` and `ShotRef`. The schemas are
read with **Ajv** (MIT, a dependency in the root `package.json`).

## ffmpeg

- **Use:** footage normalization, frame extraction, and loudness normalization.
- **Install:** on Linux x64, `scripts/install-ffmpeg.sh` downloads a static build from johnvansickle.com into `.tools/ffmpeg` (gitignored). Other platforms should use their package manager.
- **License:** ffmpeg is LGPL/GPL depending on the build and its enabled components. The static build is not committed or redistributed by this repository. Users are responsible for complying with the ffmpeg license and any codec patent requirements in their jurisdiction.

## Meridian (optional)

- **Source:** <https://github.com/hemi1986/meridian>
- **License:** MIT (Copyright (c) 2026 hemi1986 and Meridian Studio contributors)
- **Use:** an optional local 3D studio that renders set worlds: plates and world shots ([meridian.md](meridian.md)).
- **Install:** the user installs it. `meridian install` downloads tag `v0.6.0` (commit `16a5856`) into `.tools/meridian/` (gitignored) and installs the packages of its `requirements.txt`, each under its own license, into an environment of its own; its ffmpeg is the binary of the `imageio-ffmpeg` package. Meridian is not vendored, committed, or redistributed by this repository. Users who reference their own images and models in a set world are responsible for the rights to them.

## Fonts (example brand)
The example brand uses only SIL Open Font License (OFL) fonts. License files are stored next to the font files in `brand/example/fonts/`.

| Font | License | Use |
|---|---|---|
| Orbitron | SIL OFL 1.1 | Display / logo lockups |
| Space Grotesk | SIL OFL 1.1 | Body and UI |
| JetBrains Mono | SIL OFL 1.1 | Monospace / technical overlays |

## Model providers

- **fal.ai** — image and video generation, including lip-sync. `FAL_KEY` is read from the environment. Generated assets are not committed. Users are responsible for fal.ai's terms and the terms of the individual models they select.
- **Higgsfield** — image and video generation, including lip-sync (Speak v2), through the Higgsfield API. Credentials (`HIGGSFIELD_API_KEY` or `HF_API_KEY_ID` + `HF_API_KEY_SECRET`) are read from the environment. The adapter uploads local references through Higgsfield's presigned-upload endpoint and downloads outputs before caching. Generated assets are not committed. Users are responsible for Higgsfield's terms and the terms of the individual models they select.
- **Topview** — image and video generation through the Topview platform API (`platform-backend.topview.ai`). The key (`TOPVIEW_API_PLATFORM_KEY`) is read from the environment. The adapter uploads local references to Topview media storage (retained there for 60 days) and downloads outputs before caching. Lip-sync (Avatar 4) uses the Topview OpenAPI (`api.topview.ai`) with `TOPVIEW_UID` and `TOPVIEW_OPENAPI_KEY`; the face and the vocal segment are uploaded to Topview's S3 storage. Generated assets are not committed. Users are responsible for Topview's terms and the terms of the individual models they select.
- **python-audio-separator** (MIT) and the MelBand-Roformer karaoke model by aufr33 and viperx — optional lead/backing split in `scripts/audio-analysis/separate_lead.py`. Neither is a dependency of the workspace; the script runs them in an ad-hoc environment and downloads the model on first use. Check the model's license before commercial use.

- **rtmlib** (Apache-2.0), **RTMPose** and **YOLOX** ONNX models by OpenMMLab (Apache-2.0), **onnxruntime** (MIT), and **OpenCV** (Apache-2.0) — pose tracks in `scripts/pose/` (`pose-extract`). The engine is the `engine` extra of that uv project; the models download from OpenMMLab (or rtmlib's Hugging Face mirror) on first use into the workspace's `.cache/pose/models/` and are not committed. A pose track holds keypoints only, no image or sound of the source clip; the user is responsible for the rights to the clips they analyze.

## Demo and test media

- Test fixtures are generated by scripts from synthetic signals and deterministic mock assets.
- Any CC0 or royalty-free demo track must be recorded here with its source, author, license, and download date before it is committed.
- No user songs or stems, fal.ai output, Higgsfield output, Topview output, or copyrighted commercial music is committed.

## Node and Python dependencies

Third-party libraries are installed from npm and PyPI under their own licenses. Before the first public release, generate a dependency license report and review it for:

- copyleft licenses that would affect distribution,
- non-commercial or research-only model licenses,
- required attribution notices.

The generated report will be stored in `docs/third-party/dependency-licenses.md` and linked here.

## Repository license

Our code and documentation are MIT-licensed. See `LICENSE`.
