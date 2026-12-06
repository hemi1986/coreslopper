---
id: ST-131
title: The release skill picks hook windows and checks every opening
type: task
ui: false
priority: must
size: null
risk: null
depends_on: [ST-125, ST-126, ST-127, ST-128, ST-129, ST-130]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
Rewrite the Shorts part of `workspace/.claude/skills/video-qa/release.md` (sections 2, 3 and 7, and Completion) and
the texts that repeat its rules. Load `writing-for-agents` first. Today the skill asks for 30–50 s, names the intro
as moment 1, cuts on section boundaries and tells the agent to move a boundary until the length warning is gone
(user, 2026-12-06, HS-272, HS-274, HS-276; ADR 0066, proposed).

What the skill says afterwards:

- **Pick three hook lines**, not intro / chorus / climax: the lines that carry the title, the punchline or the
  strongest image. The intro is a Short only when it is itself the hook. Three different lines.
- **Window:** `--from line:<id>` or `--from word:<line>:<n>`, never `section:`; 10–20 s (the Short target of
  `config/defaults.yaml`); `--to downbeat:<n>` so the cut ends on a bar boundary. A Short over the target is allowed
  up to 60 s and gets `length_reason` in `upload.yaml`. The agent never stretches a window to reach a length.
- **Loop cut:** `--loop` when the end leads back into the hook line (the phrase comes round again); otherwise the
  fade-out. It is a choice per Short.
- **Opening check after every cut:** `npm run cli -- short-opening projects/<slug> --name <name>`. On `SWIPE`
  (exit code 2) cut again on another start or another hook line, at most twice per Short. When nothing holds, delete
  that Short's files in `renders/shorts/` and write `shorts_note` in `upload.yaml`; never keep a `SWIPE` Short.
  Fewer than three Shorts is a warning, not a stop.
- **Upload data:** per Short `hook: { line, frame0, why_stop }`; the YAML example carries them.
- **Completion:** no FAIL in `Short openings` and `Short hooks`.
- No example cuts from `section:intro`; the example names stay `<Letter><n>-<word>`.

## Acceptance Criteria
- [ ] `release.md` sections 2, 3, 7 and Completion say the above; no "30–50 s", no "Cut on section boundaries", no `--from section:` example remains
- [ ] `workspace/.claude/skills/video-qa/SKILL.md` names a Short that opens on a setup as a failure and points to the opening check
- [ ] `workspace/AGENTS.md`: the `short` row names `--loop` and the hook-line start, and a `short-opening` row exists; `docs/pipeline.md` says the same for `qa-export`
- [ ] `workspace/.claude/skills/release-backfill/SKILL.md` no longer states the old Shorts rules where it repeats them
- [ ] `docs/glossary.md` (Short, Hook Line, Loop Cut, Opening Check) and the skill use the same words
- [ ] `npm test` is green (the skill and docs tests that quote these files)

## Out of Scope
- Picking windows from the storyboard's Short openers (ST-135) and reading the Short learnings (ST-141)
- Short variants (ST-143)

## Open Questions
- none
