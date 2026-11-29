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

## ffmpeg

- **Use:** footage normalization, frame extraction, and loudness normalization.
- **Install:** on Linux x64, `scripts/install-ffmpeg.sh` downloads a static build from johnvansickle.com into `.tools/ffmpeg` (gitignored). Other platforms should use their package manager.
- **License:** ffmpeg is LGPL/GPL depending on the build and its enabled components. The static build is not committed or redistributed by this repository. Users are responsible for complying with the ffmpeg license and any codec patent requirements in their jurisdiction.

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
