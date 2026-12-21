# MiniMax H3 Max on the rented vast GPU

The rented GPU runs the same MiniMax H3 Max graph as the local one (ADR 0077, ADR 0059). What the bench asks there: which speed, size and weights hold up on hard scenes, and what each costs. Every clip costs $0; the rental carries the cost.

## Cases

The shipped `stress` set (`bench/cases/stress-*.yaml`): fifteen hard scenes – camera moves (orbit, FPV, crash zoom, dolly zoom, whip pans), fast motion (breakdance, chase), many people (crowd, five-piece band, dinner of eight), lip-sync (close-up, rap speed, a small face in a wide band shot), hands on a piano, and a first/last frame from day to night. Their keyframes, character sheet and voices are generated fixtures: `npm run cli -- bench import --set stress` makes them on the local defaults (Ideogram, VoxCPM; `--dry-run` lists them first). Done when `bench list` shows every `stress-*` case with `fixtures ok`. The user's own hard shots can join the set as further cases (`sets: [stress]`, see *Adding a case* in `bench/README.md`).

Each case carries the scene in every prompt form: its `prompt`, an `h3` prompt, and `fl2va` (image-to-video, first/last frame) or `flex` (reference-to-video, lip-sync). A Max target sends the form of its speed, as `ai-clips` writes it: Flex and FL2VA on a Pika speed, the H3 Prompt on any other; text-to-video always the H3 Prompt. `bench run --dry-run` names the form per clip.

## Targets

- Local, one per preset: `local-max-pika` (the default), `local-max-fast`, `local-max-plain`.
- vast, Full HD (2.0 MP) at full size on int8: `vast-max-pika-fhd`, `vast-max-pika-turbo-fhd`, `vast-max-pih3-fhd`, `vast-max-plain-fhd`; and the `fast` preset's half size with Steppe 2x: `vast-max-pih3-upscale`.
- vast, the larger weights: `vast-max-pika-fhd-pruned-bf16`, `vast-max-pika-fhd-bf16`, `vast-max-turbo-fhd-bf16` (the MiniMax turbo LoRAs apply fully only on bf16), `vast-max-plain-fhd-bf16` (the best the model can do).

`update` never overwrites `bench/targets.yaml`: in an older workspace copy the `stress` targets from the upstream file first. Done when `bench list` shows them.

## Rent and run

1. `npm run cli -- bench run --targets <targets> --set stress --dry-run` prints `vast rent: about … at most $…/h -> about $…`. Give the user the line and the targets; the user decides. Start with a few cases on every target (`--cases`), not the whole matrix.
2. The weights decide the rental: `gpu up` for int8 targets only, `gpu up --weights pruned-bf16,bf16` for the bf16 targets (about 434 GB of disk: `VAST_DISK_GB=440` in `.env`; `gpu up` refuses a smaller disk before it rents).
3. The same command without `--dry-run`. Without a ready rental it stops before the first clip. A clip that runs out of GPU memory is recorded as `error` with its message: that is its result; run no retry.
4. `gpu down` right after the last clip.

## Verdict

Per case and target: the art director's rubric score, the compute time per clip (`elapsedSeconds` in `run.json`, warm results only), and the rent per clip (`elapsedSeconds / 3600 ×` the hourly price from `gpu status`). Then, per target, the mean score per kind of scene (camera, motion, people, lip-sync) against its time. The verdict names the default weights and preset for vast: the cheapest target whose scores hold on every kind of scene. Write it into `docs/providers.md` (the vast section) and propose the catalog change to the user; never change `config/models.yaml` on your own.
