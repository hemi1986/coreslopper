# MiniMax H3 on the rented vast GPU

The comparison of vast's MiniMax H3 at its sizes: 0.9 MP as the catalog runs it against Full HD (2.07 MP: 1920x1080, 1080x1920 for 9:16), each with and without the Lightning LoRA, one 15 s clip, and lip-sync at 0.4 MP against 2.07 MP. Every clip costs $0; the rental carries the cost.

## Targets

`vast-h3` (0.9 MP clips, 0.4 MP lip-sync), `vast-h3-lightning`, `vast-h3-fhd` (2.07 MP clips up to 10 s, lip-sync as the catalog's `minimax-h3-fhd-lipsync`), `vast-h3-fhd-lightning` (the catalog's `minimax-h3-fhd`: 2.07 MP with Lightning, up to 15 s). A target turns Lightning on with `node_inputs: { "cs:lightning.value": true }` (8 steps for first frame and first/last frame instead of 20), or names a catalog model by its id (`model: minimax-h3-fhd`) and runs with its params and length limit. A case longer than its target's limit is refused in the dry run. `update` never overwrites `bench/targets.yaml`, so in an older workspace copy the four entries from the upstream `bench/targets.yaml` before step 1. Done when `bench list` shows all four.

## Cases

Make one case per scene with the user, from their accepted vast or Pika shots (see *Adding a case*), all in the set `h3`:

- `imageToVideo` in 16:9 and in 9:16 (`width: 1080`, `height: 1920` and a portrait start frame);
- `firstLastFrameToVideo` in 16:9 and in 9:16;
- one `imageToVideo` with `durationSeconds: 15`;
- one `lipSync` with a lead-only vocal of at most 10 s.

Rubric for every clip: `identity`, `anatomy`, `artifacts`, `face-sharpness`. The aspect lives in the case; the target sets only the megapixels. Done when `bench list` shows every case of the set with `fixtures ok`.

## Rent and run

1. `npm run cli -- bench run --targets vast-h3,vast-h3-lightning,vast-h3-fhd,vast-h3-fhd-lightning --set h3 --dry-run` prints `vast rent: about … at most $…/h -> about $…`: boot plus the estimated compute time, at `VAST_MAX_PRICE_PER_HOUR`. Give the user the line; the user decides and rents with `gpu up` (or Rent GPU in the board).
2. The same command without `--dry-run`. Without a ready rental it stops before the first clip. A clip that runs out of GPU memory is recorded as `error` with its message: that is the result for its size, so leave it as it is and run no retry.
3. `gpu down` right after the last clip.

## Verdict

Per case and target: the art director's verdict on the four criteria, the compute time per clip (`elapsedSeconds` in `run.json`), and the rent cost per clip (`elapsedSeconds / 3600 ×` the rental's hourly price from `gpu status`). Failed cases (out of memory) are listed as failed with their size.
