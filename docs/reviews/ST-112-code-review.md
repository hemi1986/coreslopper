# Code review – ST-112: Local components compose with the shot's media, overlays and text
Base: marathon/2026-12-05-2 · Commits: 7 · Date: 2026-12-05

Scope of this pass, as the main session asked: a quick review of the diff, with a bug-focused look at
`ShotRenderer.tsx` and at which files a local overlay's entry props make public. No tests, typecheck or render were
run (verify is green). `check-language.ts`: OK.

**Built-in shots in `ShotRenderer.tsx`:** they render as before. No built-in manifest entry has `wrapsMedia`, so in a
mixed shot every layer ends up in `drawn` in the same `zIndex` order, with the same keys, and `layers.push(...drawn)`
gives the same tree. No built-in overlay has `drawsText` or `threeD`, so the wider `drawsText` check, `usesThreeD` and
the postfx warning (`drawnComponents`) give the same result for a built-in-only project. `shotOverlays` now reads
from `registry`. `MusicVideo` passes `RENDER_REGISTRY`, which holds the built-ins, and the default stays
`BUILTIN_REGISTRY`. `MotionLayer` now passes `children={undefined}` to the built-ins, which have no effect.

**Files a local overlay makes public:** only the values at the manifest's `assets` paths inside each local overlay
entry's own `props` (`mapAssets(props, assets, serve)` in `localRenderValues`). `localShotAssets` → `localOverlays`
walks exactly the same paths, and `checkLocalShotFiles` checks every one of those values on validation: it has to be a
relative path to an existing file inside the project folder. Any other key of the entry goes to the component unchanged
and is never served. `staticProps` are merged in as they are and not served, the same as for `motion.local` in ST-111.
There is no route to serving a file from outside the project.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | question | Domain rule / placement | packages/remotion/src/components/ShotRenderer.tsx:126-157 | `takeMedia` takes *every* medium drawn so far, including media below a motion layer that does not wrap. In `a.mp4 (z0), Grid (z1), One (z2)`, `a.mp4` moves from below Grid to above it, and a `blend` mode on it then mixes inside the wrapper instead of with Grid. The characterization test (`compose('a.mp4', 'Grid', 'b.mp4', 'One', 'c.mp4')`) fixes this order, and it matches the story text ("the media layers below it"). But nobody has decided that a wrapper may lift media over a motion layer that lies between them. | Story Context, `wrapsMedia: 'one'`; ADR 0065 | Developer decides. Either keep it and say so in the README line on `wrapsMedia`, or let a wrapper take only the media above the nearest motion layer below it that does not wrap. |
| 2 | minor | Design / duplication | packages/remotion/src/components/ShotRenderer.tsx:101-104; packages/core/src/motion-props.ts:43-47; packages/core/src/motion-local.ts:178-186 | `motion.props.overlay` is now parsed in three places, each with its own filter: `drawnComponents` takes every string name, `localOverlays` the local names, and `shotOverlays` the overlays of the registry. The `drawsText` line in ShotRenderer also re-implements `drawnComponents` instead of calling it. A fourth reader of overlay names, or a change to the entry's shape, means changing all of them (Shotgun Surgery). | Duplicated Code, Shotgun Surgery | Have one core reader of overlay entries (`{component, props, index}`) that the other three filter, and compute `drawsText` from `drawnComponents(shot)`. |

Verdict: ready to merge
Most important finding: #1, a media wrapper lifts media above a motion layer that lies between them. This needs a decision, not a fix.
