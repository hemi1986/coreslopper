---
feature: meridian
title: Sets that exist in 3D give plates, world shots and continuity across episodes
---

## Goal

A user who installed Meridian (`meridian install`, optional) gets sets that exist as 3D set worlds. The treatment or
the series bible says which set gets one and what for. The agent builds the set world from Meridian's catalog,
renders the set's plates from it, and plans shots of the place itself as world shots: a world direction per shot,
moves on the beat, one world render in 16:9 and 9:16, judged by the art director and played by the film as
rendered. An episode continues where the earlier one left the set. The user sees world shots on the contact sheet
and opens Meridian's plan from the board; they approve nothing (ADR 0075, `FLOW-Meridian`).

**Real run (open, no times or result yet):** in a `npm run dev:workspace` sandbox on the local GPU: `meridian install`,
`set-world`, plates, two world shots with a downbeat move, final world render in both orientations, art director, film.
Check: real F9 refusal; an unmoved carried part stays in `state_out`; `Plan.html` draws on the board; both clips in a
real render; film re-rendered after the world render; credits in platform texts.

## Out of scope

- A character in a world shot, a performer cut into a set world, 3D figures (HS-308)
- A world shot as the control video of an AI clip: Meridian exports no depth or motion video yet (HS-308)
- A `world` layer in a mixed shot; formats rendered natively in another shape than 16:9 and 9:16
- Meridian's CoreSlopper adapter, vendored Meridian code, new Meridian generators, macOS
- An approval step, starting a render from the board, editing a set world on the board
- Wishes for Meridian, not built here: a device option, a portrait-only production, credits written on every run,
  generators outside the installation

## Interactions

- ST-249, ST-250 · AGG-MeridianInstall – Every Meridian call runs through ST-249's module; ST-250 adds the WSL environment there and tests it on the install's doctor run.
- ST-250, ST-251 · RM-MeridianStatus – Status and `doctor` ask the installation with the same environment as every other call; ST-251 tests the CPU row.
- ST-253, ST-256 · AGG-SetWorld – `world plates` reads `world` and `view` as ST-253 checks them; ST-256 tests it.
- ST-256, ST-257 · AGG-SetWorld – A plate is current by the record ST-256 writes; ST-257 tests it.
- ST-253, ST-258 · AGG-Storyboard – A world shot needs a set whose `world` ST-253 defines; ST-258 tests it.
- ST-258, ST-259 · AGG-WorldRender – A world direction belongs to a shot of source `world`; ST-259 tests it.
- ST-259, ST-260 · AGG-WorldRender – `world render` runs ST-259's check and refuses a world shot without a direction; ST-260 tests it.
- ST-256, ST-260 · CMD-RenderWorldShots – Plates and clips take the final quality from one block `meridian` of `config/defaults.yaml`; ST-260 tests it.
- ST-260, ST-261 · AGG-WorldRender – Not rendered, changed, draft and current come from the record ST-260 writes; ST-261 builds the one function and tests it.
- ST-261, ST-262 · AGG-WorldRender – The earlier episode's stage record is part of the input hash, so its new render makes the later episode changed; ST-262 tests it.
- ST-260, ST-264 · CMD-RenderFormat – The film finds `<shot>.16x9.mp4` and `<shot>.9x16.mp4` where ST-260 files them; ST-264 tests it.
- ST-261, ST-265 · RM-RenderChecks – `qa` reads the state from ST-261's function; ST-265 tests it.
- ST-261, ST-263 · RM-WorldShots – The listing shows the same state; ST-263 tests it.
- ST-261, ST-266, ST-267 · RM-AssetPackages – A verdict names the input hash and quality it judged, and only one on the current final world render closes the package; ST-267 tests it.
- ST-261, ST-269 · RM-ContactSheet – The card's chips are the states of ST-261's function; ST-269 tests them.
- ST-257, ST-270 · HS-309 – The plates' plan viewer is `review/worlds/plates.html`; ST-270 serves exactly that file and tests it.
- ST-261, ST-270 · HS-309 – The shots' plan viewer is `review/worlds/shots.html`; ST-270 serves exactly that file and tests it.
- ST-253, ST-271 · POL-ImportFinishedSets – A finished set bible's set carries `world` into the library; ST-271 tests it.
- ST-271, ST-272 · AGG-LibrarySet – `set use` reads the entry's `world` and files as ST-271 writes them; ST-272 tests it.
- ST-256, ST-260, ST-273 · CMD-BuildReleasePackage – The credits are in the two records as ST-256 and ST-260 write them; ST-273 reads both and tests it.
- ST-254, ST-255 · CMD-WriteSetWorld – `set-world` builds only the sets the treatment's or series bible's part "Set worlds" lists; ST-255 says where it reads them.
- ST-254, ST-268 · CMD-ValidateStoryboard – The storyboard plans world shots only in the sets that part lists for world shots; ST-268 writes the rule.
