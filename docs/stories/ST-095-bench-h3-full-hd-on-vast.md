---
id: ST-095
title: Bench MiniMax H3 in Full HD and up to 15 s on vast
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:h3-full-hd]
feature: h3-full-hd
status: done
---

## Task
Feature `h3-full-hd`. MiniMax H3 can do up to 2K and 15 s; our vast workflows run at 0.4/0.9 MP and 10 s.

- Bench cases in `bench/` (`model-bench` skill) for vast: `h3-i2v` and `h3-flf2v` at 0.9 MP and 2.07 MP
  (1920x1080, 1080x1920 for 9:16), each with and without the Lightning LoRA; one 15 s case; `h3-ref2va-lipsync` at
  0.4 MP against 2.07 MP.
- The vast workflows take the resolution through `cs:aspect` from params and the length from the item.
- Before `gpu up` the run prints the estimated rent time and cost; the user starts the run.
- Measured per case: the art director's verdict (identity, anatomy, artifacts, face sharpness), compute time per
  clip, rent cost per clip. A case that runs out of memory is recorded as failed, not retried.
- Results go into `bench/` and a short summary in the story.

## Acceptance Criteria
- [x] The bench config lists all cases and a dry run prints rent time and cost without starting a GPU
- [x] A test: a vast item with 1920x1080 params and 15 s passes resolution and length to the workflow
- [x] After the user's run: verdict, time and cost per case are recorded

## Results
Run 2026-11-29 in the sandbox: one RTX PRO 6000 S at $1.51/h for 1:29 h, $2.25 in all (13 min boot); the GPU was
shut down after the last clip. Narrowed with the user before renting: 0.9 MP is known from ST-070 and the cases'
goldens, so only Full HD ran – clips with Lightning (`vast-h3-fhd-lightning`), lip-sync without
(`vast-h3-fhd`), six cases of set `h3`, one seed. Clips came out at 1952x1120 (1120x1952 for 9:16), 24 fps. No case
ran out of memory.

| Case | Clip | Compute | Rent | Verdict |
|---|---|---|---|---|
| `h3-i2v-16x9` | i2v, 5 s | 333 s | $0.14 | pass: sharp profile, identity and LED heart hold |
| `h3-i2v-9x16` | i2v, 4 s, painted | 255 s | $0.11 | pass: style and motion hold; small face mostly turned away |
| `h3-i2v-15s` | i2v, 15 s | 2120 s | $0.89 | pass: the whole action, face still sharp in the last second |
| `h3-flf-16x9` | first/last, 6 s | 530 s (first job, models loaded) | $0.22 | pass: lands on the end frame without a cross-fade; face sharper than the golden |
| `h3-flf-9x16` | first/last, 4 s, painted | 284 s | $0.12 | fail: shrinks into a video-call window on black, then cross-fades into the end frame |
| `h3-lipsync` | lip-sync, 6.7 s | 1394 s | $0.58 | pass: sharp, identity holds; the user judged the sync "very good" |

Rent per clip = compute × $1.51/h. Compute grows faster than pixels × frames: 15 s takes about 6x a 5 s clip.

**The user's decision (2026-11-29), for ST-096:** "H3 Full HD" becomes its own vast catalog model, picked per
project or shot; the vast default stays the 0.9 MP model (the bench did not rank the sizes against each other).
Image to video and first/last frame with Lightning, `maxDuration` 15 (a note says 15 s takes about half an hour);
first/last frame stays in, since the cross-fade is H3's, not the size's; lip-sync at 2.07 MP stays in. Prices
per clip from the times above. Full HD without Lightning was not run.

## Out of Scope
- 1:1 and 2K beyond 1080p
- Changing the catalog (ST-096)

## Open Questions
- none
