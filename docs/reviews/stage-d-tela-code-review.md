# Code review – stage D, first half, of the tela provider (ST-197, ST-198)
Base: origin/main · Commits: 2 (fa0f6b4d, 815ae5b6) · Date: 2026-12-15

One review for both stories, as in stages A and B. Each finding is **fix now** (a real defect or a broken story rule or
invariant) or **later** (robustness on rarer paths, test quality, wording).

Narrow tests: `tela-queue`, `tela-patch`, `tela-clips`: 21 passed. `check-language.ts`: no _Avoid_ term in the diff
(the remaining warnings are the generic words of the whole repository). I read the masked-edit request form against
F18, F21 and F23 of `docs/research/tela-local-provider.md` and the spike's table: `image`, `mask` (white = edit),
`options: ["denoise=…", "facefix=on"]` match what the research lists for `/v1/images/edits`. The developer checked
the form on a real Tela 0.5.21; I did not repeat that.

Stage B row #5 is closed. A tela item never runs `COMFYUI_RESTART_COMMAND` (`restart` is undefined for `tela`,
queue.ts:831). A failed try is followed by `POST /free`, and the item is tried once more. A tela item counts as hung after 100
minutes (`telaTimeoutSeconds`). On that timeout the signal reaches the adapter, which deletes the job and waits for an idle
`/health`, and the queue awaits it before it goes on (queue.ts:836-843, tela.ts:396-415). The part that stays open is a run
that is stopped from outside (#1).

| # | Severity | Area | File:line | Finding | Source | Suggested direction | Fix |
|---|---|---|---|---|---|---|---|
| 1 | major | story rule | packages/cli/src/queue.ts:836-843; packages/cli/src/index.ts:1986-2004 | Only the timeout aborts the running try. A run that is stopped from outside (Ctrl+C, a `kill` of the background run, the end of the hosted session that started it) has no signal handler, so the clip job keeps rendering on the server for up to 90 minutes. The next `queue run` puts the item back to pending (a killed run's generating items) and sends a new `POST /v1/videos` without waiting. The new job queues behind the orphan, which eats into its own 90-minute deadline, and the orphan's result stays on the server. ST-197: "When a queue run gives up on a running tela generation (the run is stopped or times out), the job is deleted on the server and the next request waits for an idle server". HS-299: "waits until the server's health answer shows no job in progress before it sends the next one". | ST-197 Context; HS-299; ADR 0071 (line 73) | Do both. (a) In `queue run`, on SIGINT/SIGTERM, abort the running try's controller (one run-wide controller linked into each try's signal), await the generation with the same 35-minute bound as on a timeout, then exit. (b) The part that also covers `kill -9`: before the first clip job of a batch, `TelaBatch.prepare` waits for an idle `/health` (`jobs_in_progress + jobs_queued === 0`), using the adapter's `giveUp` loop. Add a test: a fake with a job in progress before the run → the first POST comes only after `/health` shows idle. | fix now |
| 2 | major | event model | packages/cli/src/queue.ts:701-705 | The free after a failed tela try is a bare `POST /free`. It writes no `gpu-memory-freed` event, while the GPU handover (gpu-handover.ts:54) and `tela free` (gpu-handover.ts:187) do. EVT-GpuMemoryFreed lists "a failed Tela generation" as a reason, CMD-FreeGpuMemory is the step POL-FreeTelaOnFailure triggers, and RM-TelaStatus is fed by the event. So the policy runs without its event, and `tela status`/the board never show it. | events.yaml EVT-GpuMemoryFreed, CMD-FreeGpuMemory, POL-FreeTelaOnFailure | After an ok answer, append `{ kind: 'gpu-memory-freed', detail: 'tela, failed generation' }` to the project's events, e.g. through a small `freeTelaAfterFailure(root, env)` in gpu-handover.ts next to `telaFree`. Keep the silent skip when no server answers. Assert the event in the scenario-1 test. | fix now |
| 3 | minor | message | packages/cli/src/tela-generation.ts:107-111 | `telaNotUsable` puts "Tela does not answer at <url>. Run: npm run cli -- tela start" in front of every start refusal, also where the server answers or `tela start` cannot help: HTTP 401 ("check TELA_API_KEY"), a port taken by another program, a start of this workspace already in progress, an https `TELA_URL`, an unreadable GPU memory for `auto`. The story wants that hint for a server that "does not answer and cannot be started". The reason follows on the next line, so the user still sees the cause. | ST-197 "Not usable → pending and stop" | Use the prefix only for no answer: a remote that is silent or gone, `no-answer`, `timeout`, `exited`, no binary. Rethrow ConfigErrors that name their own fix unchanged; they still put the item back and stop the run. | later |
| 4 | minor | timeout | packages/cli/src/queue.ts:739, 843; packages/cli/src/tela-generation.ts:189-197 | The 100 minutes cover the whole `runBatch` of the item: a start (TELA_START_TIMEOUT, default 20, up to 120), possibly `waitForTelaReady` (the same timeout again), bakes (`runLocal`, up to 60 min each), the clip job (adapter deadline 90) and a restore pass (another job). A healthy item with an upscale, or a start timeout above 100, is given up on and tried again. The abort reaches neither `startTela` nor `runLocal`. After 35 minutes the queue goes on while a start or a local `tela render` still holds the GPU, and the next try then stops on the "start in progress" refusal. | ST-197 (timeout); HS-299 | Count the queue's tela timeout from the job submit (the adapter has its own deadlines), or derive it per item (start timeout + 90, + 90 with a restore). Pass the signal to `execFile` in `runLocal`. | later |
| 5 | minor | docs vs code | docs/providers.md:139; packages/cli/src/index.ts:1986-2000 | The doc names `telaTimeoutSeconds`, but `queue run` exposes only `--timeout`, so the user cannot set it. The JSDoc "at least `timeoutSeconds`" holds only for the default. | ST-203 (docs say what the code does) | Add `--tela-timeout <s>`, or say "100 minutes" without the option name. | later (one line) |
| 6 | minor | design | packages/cli/src/queue.ts:827-853 | Five places in the try loop switch on the provider: no restart for `vast`/`tela`, the tela timeout, free vs restart, awaiting the give-up, the tela log line. A third local provider means editing all five. | Repeated Switches | Deepening: one `recoveryFor(provider)` that returns the timeout, the recover step and whether a given-up try is awaited. | later |
| 7 | minor | design | packages/cli/src/patch.ts:63, 133; packages/cli/src/tela-generation.ts:509-510; packages/providers/src/tela.ts:277 | The masked-edit default 0.85 is written three times, the 0.05-0.95 range twice. `TELA_PATCH_STRENGTH` is exported but used only in patch.ts. | Duplicated Code | Keep the defaults and the range in one place (core, next to the tela catalog). Patch always sends `strength`, so the adapter needs no default of its own. | later |
| 8 | minor | design | packages/cli/src/patch.ts:85-105 | `maskedEditTarget` repeats tela knowledge from elsewhere: the loopback decision (`telaLocal` in generate.ts), "model set installed" (`TelaBatch.checkModelSets`), and a `model_choice` override built by hand. | Feature Envy | Deepening: `telaMaskModel(config, env)` in tela-generation.ts that returns the mask model or undefined. patch.ts only asks. | later |
| 9 | minor | robustness | packages/cli/src/patch.ts:217-246; packages/cli/src/tela-generation.ts:525 | The masked path sends the whole image at its full size. The crop path capped the edit at `--size` 1024, and H3 Image has no size check (Ideogram has 256-4096). A 4K keyframe goes to H3 Image at 3840x2176. | ST-198 "On tela"; ST-190 | Check the largest size H3 Image takes on 0.5.21 and scale the image and mask down to it. `cropScaled` already scales the result back to the original. | later |
| 10 | minor | test quality | tests/tela-queue.test.ts | Not covered: (a) a tela item is not cut at `timeoutSeconds` (the 100-minute path); (b) a missing model set stops a queue run with the item back to pending (an ST-197 rule); (c) the default `freeTela` dep, which every test replaces. | tdd skill; ST-197 rules | (a) `timeoutSeconds: 0.05` and a fake job that completes after a few polls with `pollMs: 5` → passes. (b) `modelFolder([])` → `ConfigError` with `tela install minimax-h3`, item pending. | later |
| 11 | minor | robustness | packages/providers/src/tela.ts:291-296 | A still given up on ends only the wait. The server keeps rendering, the queue sends `POST /free` into the render, and the next try queues behind it. The comment says so; the effect is a slow retry, not a wrong result. | HS-299 | After an aborted still, wait for an idle `/health` as `giveUp` does, if Tela 0.5.21 counts a still as a job in progress. | later |
| 12 | minor | message | packages/cli/src/queue.ts:884 | On a tela stop the reason appears twice: the `stop <id>:` line logs the cause, and the thrown ConfigError already carries it (`telaNotUsable` appends it). | – | no fix – cosmetic | later |

Checked and fine:
- **ST-197:** scenarios 1-4 each have a titled test at the `runQueue` seam, with the real `runBatch` and the fake behind
  fetch, and each test checks its "Then". ConfigError and BudgetError put the item back to pending without spending an
  attempt. ComfyUI and vast items behave as before. The signal reaches only `TelaBatch`. A server that died during a job
  is started again on the next try (loopback), or stops the run (remote). A server that answers but still loads is
  waited for (`waitForTelaReady`), with a test.
- **ST-198:** the masked path applies only for `image.edit`, on tela/minimax-h3-image, or on another tela model with H3
  Image installed and a loopback `TELA_URL`. `--face-fix` and `--strength` without a masked target are refused. The mask
  is drawn by ffmpeg from integer box values, passed as an argument array. The cache key holds the mask path,
  `strength` and `face_fix`, plus the hash of the image. The pixel test compares every pixel outside the box against the
  original with a fake result of another size. The Ideogram fallback sends only the crop. The patched image stays the
  subject's next attempt (HS-40). The docs describe what the code does; "inpaint" (_Avoid_) does not appear.
- **Security:** the `TELA_URL` in the new messages is validated without credentials, the start refusals are masked, and
  no key or personal data goes into the new log lines.

Verdict: ready to merge
Most important: #1. A queue run that is stopped from outside leaves its clip job rendering on the server, and the next
run sends its job without waiting for an idle server, which is what ST-197 and HS-299 rule out. Fix #1 and #2 in this
stage before you merge.

## Fixed before merge

- #1: `queue run` gives up on its running generation on SIGINT/SIGTERM (a tela job is deleted and waited out, the item
  is pending again, the run ends with `QueueStopped`); a batch's first tela job waits until the server shows no job of
  anyone else (`waitForTelaIdle`), which also covers a killed run. Tests in `tela-queue` and `tela-clips`.
- #2: the free after a failed try goes through `freeTelaAfterFailure`, which records `gpu-memory-freed`
  ("tela, failed generation"); asserted in the scenario-1 test.
- #5: providers.md no longer names the option, and describes the stop.
