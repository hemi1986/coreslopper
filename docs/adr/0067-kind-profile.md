---
status: proposed
date: 2026-12-06
---

# A project kind is a profile entry, not a branch through the code

`docs/product/vision.md` says a new project kind is a profile entry and its stages. Today `kind === 'meme'`, `'episode'` and `'music-video'` are asked in about sixty places of `packages/core` and `packages/cli`, so a new kind touches all of them. We decide that `packages/core` holds one profile per kind with six properties: stage list, tone source (`song` or `script`), canon (`own`, `series` or `none`), subtitle default, length limit and release form (the base shape; `short-episode` stays derived from length and format). Code reads a property; a query that fits none of the six stays a named check and is recorded as an open point instead of a seventh property. The template folder, the next-production command, the `--kind` choices and the post-credits scene (an optional feature of one kind) are such open points. The change adds no kind and no behaviour: `state.json` and `project.yaml` keep their shape (a missing `kind` is still `music-video`), command output stays the same. Feature `project-type-profile`, stories ST-148 to ST-150. Builds on [ADR 0016](0016-episode-projects.md) (kind-specific stage lists in code).
