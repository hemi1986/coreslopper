# Acceptance – ST-275: A set world goes from the set bible to the rendered film
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: bbce9eff9f81 · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | minor · fix now | feature documentation | docs/features/meridian.md | The story's Task ends with the developer's real run on the local GPU, with times and result recorded in this file. The file has no such record and no note that it is still_open, so it can be lost once the story is done. No test here covers a real Meridian, a real Remotion render of world clips, a real plan viewer in a browser, or a sandbox built by `npm run dev:workspace` (the tests use a temp workspace). | ST-275 Task: 'records the times and the result in docs/features/meridian.md (no test: the builder has no GPU)' | Add a short section 'Real run (open)' with no invented results. List the steps from the Task and what to check: the real F9 refusal, a carried part that episode 2 does not move staying in its state_out, Plan.html drawing on the board, the 16:9 and 9:16 clips in a real render, rendering the film again after the final world render, and credits reaching the platform texts. |
| AT-2 | minor · fix now | test stand-in | tests/helpers/meridian-stand.ts:114 | The stand-in counts each shot's `local` frame range across the whole run (one `start` for all sets). Meridian gives every set its own clock, so `local` restarts per set; only `film` is cumulative. With two or more sets the stand-in writes frames that a real stage.json would not. The one-set scenario of this story is not affected. | docs/research/meridian-studio.md F8 (per-world clocks) and F7 (local:[start,end)) | Keep one running start per `shot.world`, and change the comment to 'in its set's clock (F8)'. |

Verdict: accepted with remarks

Pass on static review only: I could not run the tests, because `npm test -- -t "ST-275"` was denied in this session, so the gate or CI has to show the four tests green before the merge. All 4 scenarios have a test that sets up the Given, drives the function behind the command or page and asserts every Then (no merge blockers); the main open item is the developer's real GPU run, which is not recorded yet.
