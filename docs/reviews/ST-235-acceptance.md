# Acceptance – ST-235: The queue makes a keyframe item per guide frame and a clip item that carries them
Base: staffellauf/2026-12-18-2 · Round: 1 · Reviewed commit: 60ac8aba547f · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|

No open finding.

## Questions

- (technical) Who makes the art director judge a guide frame against its own prompt? – evidence: A guide frame item has review {shot}. buildReviewPrompt (packages/cli/src/review-image.ts) then tells the reviewer to check the image against the shot's keyframe prompt, and a failed verdict's fix prompt replaces the item's guide frame prompt on requeue (queue.ts, startReview). ST-239 assigns judging guide frames to the agents but touches only workspace/** and docs, not review-image.ts.
  - A (recommended): ST-239 also changes review-image.ts: for a guide frame image the review prompt names that guide frame's prompt and the shot's keyframe – Deterministic and testable; ST-239 gets a small packages/cli change.
  - B: ST-239 handles it in art-director.md only – No code change, but the agent's instructions contradict the prompt it is given; guide frames can be failed and rewritten towards the keyframe.
- (technical) Should guide frame verdicts keep the shot id as their subject, the same as the keyframe's verdicts? – evidence: Verdicts are logged with subject = shot id and readers take the latest line per subject, so a passing guide frame can hide a failed sibling in `verdicts --failed` and on the board, and `patch --shot` reads that latest attempt number. Queue item status, which gates the clip and the assets stage, is per item and unaffected.
  - A (recommended): Keep the shot id – Matches the data model (verdict target: ShotId or reference label); the verdict views mix keyframe and guide frames.
  - B: Give each guide frame its own subject, e.g. shot-004:guide-1 – Clean verdict views, but it changes the data model and the readers of the verdict log.
- (product) What happens when a guide frame's second lies past the clip item's length? – evidence: atSeconds is clipIn + seconds after the shot's start (as the story says), while clipSeconds ignores clipIn and caps at 10 s. For example, a 6 s shot with clipIn 2 and a guide frame at 5.5 s gives atSeconds 7.5 on a 6 s clip; the storyboard accepts it and ST-236 refuses such a frame at run time.
  - A (recommended): Keep the item as built; ST-236 refuses it and the agent sets motion.props.clipSeconds (taught in ST-239) – No change here; the problem shows only when the queue runs.
  - B: queue add lengthens the clip to cover its last guide frame – Runs more often, but changes the clip length rule and still cannot pass the model's maximum.
  - C: queue add refuses the clip item – Fails earlier, but duplicates ST-236's refusal and needs the model's frame rounding in the queue.

Verdict: accepted

Accepted on a code reading, but I did not run the tests: `npm test -- -t "ST-235"` and the `npx vitest` run were both denied in this session, so the gate has to confirm they are green. All 4 scenarios have exactly titled tests that set up the Given and assert every Then line, and the diff matches them; the most important open point is outside this story: the art director's review prompt checks a guide frame against the shot's keyframe prompt (question, ST-239).
