# Acceptance – ST-111: The render draws local components with their data, their files and in 3D

Date: 2026-12-05 · Tests run: `npx vitest run` on `tests/local-motion-release.test.ts`, `tests/local-motion-3d.test.ts`, `tests/local-motion-video-props.test.ts` (one after the other), then `CORESLOPPER_RENDER_TESTS=1 npx vitest run tests/local-motion-render.test.ts -t "ST-111"` → 13 passed, 0 failed (release 2, 3D 6, video props 4, render 1; the two ST-108 render tests were skipped) · Preview: none

The render test timed out twice while setting up the headless browser (load average about 16) and passed unchanged on the third run. This is load, not a finding. `npm test`, `verify.ts` and the typecheck were not run (the caller reports verify green). `check-scenarios.ts ST-111`: 3/3 scenarios covered. No black-box probes beyond the tests.

## Scenarios

| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A local component draws its data file and its project file | `ST-111: A local component draws its data file and its project file` (`tests/local-motion-render.test.ts`) | Yes. Given: a real local kit with `PulseCard`, `scoreboard.yaml`, a green `assets/local/badge.png`, the shot's text and highlights removed. When: `renderProject` renders a real still. Then: green pixels where the image stands; bright pixels where the title stands, which differ between the titles `HOME` and `AWAY`, so the title comes from the file. | passed (third run) |
| A local 3D component renders with software GL | `ST-111: A local 3D component renders with software GL` (`tests/local-motion-3d.test.ts`) | Yes, at the option level. Given: `Crate3D` marked `threeD`, on the demo's only 3D shot, with `postfx: ['bloom']`. When: `renderProject` of the master. Then: the first segment gets `gl: 'swangle'` and concurrency 1; no warning contains `postfx`. The bundler and renderer are stubbed and the kit has no component module. A control test shows `angle` for a project without a 3D component. See remark R1. | passed |
| A changed data file makes the render stale | `ST-111: A changed data file makes the render stale` (`tests/local-motion-release.test.ts`) | Yes. Given: a recorded 16:9 master of a project whose `PulseCard` shot declares `scoreboard.yaml` (record written by the test, see remark R2). When: a score changes from 3 to 4. Then: `buildRelease`, with its own inputs hash and fake media tools, renders `16x9`. A control test shows no render while the file is unchanged. | passed |

## Definition of done

| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size | no | `ui: false`, no screen changed | – |
| Lists fast with realistic data | no | no list | – |
| Command writes its journal entry | no | the project has no event journal (`docs/engineering/conventions.md`, Commands and events); the render record is written as before | – |
| Texts from the message catalogs | no | no new user-facing text and no catalog in the CLI | – |
| No personal data in logs | yes | no new log line; the bundle line still prints the slug and a file count | yes |
| Critical security advisories within 48 hours | no | no dependency change in the diff | – |
| Served files stay inside the project | yes | `checkLocalShotFiles` and `readLocalData` refuse absolute paths, paths leaving the project and missing files before `localRenderValues` makes them public (`packages/cli/src/local-files.ts`) | yes |
| Projects without a local kit unchanged (recorded renders stay current) | yes | tests "are the keys the demo has always had" and "adds nothing for a project that uses neither a local component nor a data file" | yes |
| Previews, passages and stills behave alike (story Context) | yes | one `renderProject` path; the contact sheet still passes the registry to `renderGl`, tested. QA's determinism stills: see Q2 | yes |
| Docs updated | yes | `packages/remotion/README.md` | yes |

## Edge cases not covered by the story

| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Q1: a file named only in a component's `staticProps` at an `assets` path (no `motion.local` override) is neither checked nor made public, so `staticFile` would not find it (from reading `localRenderValues` and `localShotAssets`, not probed) | The story limits the rewrite to files "in `motion.local` and in data files". ADR 0065 says "paths into its props that are project-relative files", and the merged props include `staticProps` | question |
| Q2: `qa --determinism` renders its two stills without `chromiumOptions`, so a 3D shot there does not get software GL (`packages/cli/src/qa.ts`) | Story Context: "Previews, passages and stills share the bundle and behave alike". Existing behaviour, the same for built-in 3D components, not changed by this story | question |
| Q3: two local components of one shot share `motion.local`; a path that one declares as an asset is rewritten to the public path for the other as well, even if it treats the value as plain text | No rule; a documented choice in `localRenderValues` | question |
| Files named by a local overlay's props are checked but not made public | Out of Scope: overlays are ST-112 | – |
| Changed bytes of a local file, or changed code of a local component, leave the recorded render current | Known gap (story Context, G-138; `AGG-Render` evidence) | – |

## Remarks

- R1 (minor): no test renders a real local 3D component, and "`motion.props.postfx` applies to it" is shown only by the missing warning. The effects apply only if the component places `<PostFx {...usePostFx(shot, style, timing)} />` itself, as `packages/remotion/README.md` says.
- R2 (minor): the release test writes the render record itself (`renderArtifactKeys`, `renderInputsHash`) instead of letting `renderProject` record it. It matches what `renderProject` does today, but would not notice if the two drifted apart.

## Verdict

**accepted with remarks** – blockers 0, major 0, minor 2, questions 3, merge blockers 0.
