# Set worlds in the treatment and the series bible

A **set world** is a set built in 3D by Meridian, the optional local studio. The treatment of a music video, or the series bible for a series, decides which set gets one and what for. You propose; the user accepts it with the treatment or the bible, and nothing else approves it.

## Gate

Read `npm run cli -- meridian status --json` before you bring set worlds up. Only `"ready": true` opens this file's proposal; with any other answer, or when Meridian is not installed, say nothing about set worlds.

When the user asks for 3D or a set world anyway: Meridian is optional and not ready. Name `npm run cli -- meridian install` for a missing installation, or the status's `reason` when it is installed and not ready; the production goes on without it.

## What fits

- Fits: a place, a vehicle, or a machine that returns; a camera that moves through it; an event that lands on a beat – a door, a light that switches, sparks; rain, wet ground, haze and lightning over the place.
- Does not fit: characters, faces, fire, cloth, and water that has to behave like a fluid (a wave, a splash, a filling tank); Meridian's water is rain, puddles, a leak that runs to a drain, and a stream. A world shot shows no character, so a set whose scenes need people in frame gets plates only, or no set world.

## What Meridian can build

Before you promise a set world, read `npm run cli -- meridian run -- catalog --json` and match the set against what the catalog lists. Name the catalog entries a set would use. When nothing in it fits, say so and propose no set world for that set.

## The part

Write the part `## Set worlds`, after the shot mix (treatment) or after `## Sets` (series bible). One line per set that gets a set world, named by its id in `sets.yaml` (for a set the project does not hold yet, the id it will get):

```markdown
## Set worlds

- `server-room`: both – the camera flies down the aisle on the chorus, and the plates keep the room's light the same in every keyframe
- `loading-dock`: plates only – people stand in every shot, so no world shot
```

The use is one of `world shots` (the set's own shots rendered by Meridian), `plates only` (the set's plates and references come from the set world, the shots stay as they are), or `both`. Every line gives the reason. A set that is not listed gets no set world. When the user wants none, write no part.
