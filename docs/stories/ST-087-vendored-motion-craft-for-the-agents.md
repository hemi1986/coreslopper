---
id: ST-087
title: Vendored motion craft and a style choice the motion agent follows
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:motion-toolkit]
feature: motion-toolkit
status: in-progress
sources: [https://github.com/remotion-dev/skills, https://github.com/LottieFiles/motion-design-skill, https://github.com/alexgreensh/anidoodle, https://github.com/xikhar/papercraft, https://github.com/Vincentwei1021/mg-styles-15]
---

## Task
Feature `motion-toolkit`, decided by the user on 2026-11-29. Workspaces get outside craft knowledge for motion
shots, and `style.yaml` names the craft style a production follows, so the agent that writes motion components
knows what to read. Licences: the Remotion skills fall under the Remotion licence the workspace already accepts (user,
2026-11-29); motion-design-skill, papercraft and mg-styles-15 are MIT; anidoodle is Apache-2.0 (keep its `LICENSE`
and `NOTICE`).

**What is vendored and where.** Everything is vendored at a pinned commit and recorded in `docs/THIRD_PARTY.md`
(source, commit, paths, licence, changes). Nothing becomes a discoverable skill: every source lands under
`workspace/.claude/skills/remotion-motion/craft/`, where it is only read when `remotion-motion` points to it.
`remotion-motion` stays the one entry for motion work.

| Source | Vendored | Location in `remotion-motion/craft/` |
|---|---|---|
| `remotion-dev/skills`: `remotion-markup/` (the topic files: `3d.md`, `lottie.md`, `transitions.md`, `effects.md`, `light-leaks.md`, `motion-blur.md`, `audio-visualization.md`, `text-highlights.md`, `measuring-text.md`, `color-correction.md`, `timing.md`, fonts, …), `remotion-docs/`, `remotion-captions/`; not the `remotion-maps/` subfolder | adapted (below) | `remotion/` |
| `LottieFiles/motion-design-skill` (`skills/motion-design/`) | as-is | `motion-design/` |
| `alexgreensh/anidoodle`: `skills/anidoodle/SKILL.md` and `references/`; the engine, `example/`, the music and the 54 MB of assets are **not** vendored | as-is | `anidoodle/` |
| `xikhar/papercraft`: `skills/papercraft/` including its three.js plumbing; without `scripts/*.py` | as-is | `papercraft/` |
| `Vincentwei1021/mg-styles-15`: per film its style notes, prompt and source; `rubric.md`, `template.md`; no rendered films or photos | as-is | `mg-styles/` |

Why nothing is discoverable: `remotion-best-practices` is a router, and its first rule sends "make a video" to
`remotion-create`, "whether or not a Remotion project already exists". That command scaffolds a separate Remotion
project with `npx create-video`, outside `projects/<slug>/`, and bypasses storyboard, state, budget, board and
release. `remotion-render` renders with `npx remotion render` and asks for a licence key; our `render` muxes the
song and sound cues, limits and picks software GL. `remotion-interactivity` restructures markup for editing in
Remotion Studio, but the storyboard is our source. So the router, `create`, `studio`, `render`,
`interactivity`, `elements`, `license`, `saas`, `upgrade`, `multimedia` and `maps` stay out. anidoodle and
papercraft are full agent skills with their own intake, renderer and soundtrack; discoverable, they would take
over a "make an animation" request and ask the user questions.

**Adapting vendored files.** We may change vendored text where it works against our pipeline; the user allowed
it (2026-11-29). Every changed file is listed in `docs/THIRD_PARTY.md` under "Vendored with changes", with what
changed and why, so a re-vendor reapplies it. Changes known now, all in `remotion/`:
- Remove the pointers to skills that are not vendored ("load Remotion Best Practices instead", `remotion-create`,
  `remotion-studio`, `remotion-interactivity`, `remotion-maps`, `remotion-elements`), and the rule to structure
  markup for Studio editing (the `timeline-structure.md` reading step and schema advice).
- Replace render instructions (`npx remotion render`, licence key) with a one-line pointer to
  `npm run cli -- render`.
- Keep `MUST`/`SHOULD` wording and every API fact untouched.
Further adaptations follow when the sandbox check below shows a vendored passage still misleading the agent.

**The style choice.** `style.yaml` gets an optional `motion.craft`: `{ source: anidoodle | papercraft | mg-styles,
style: <id> }`. Ids come from each source's index: anidoodle `references/styles/INDEX.md`, the mg-styles film
folders, and `papercraft` for papercraft (one style). Validation refuses an unknown source or an id that is not in
the vendored index. `npm run schema` regenerates `schema/`.

**How the agents use it.**
- `style-bible`: when the treatment's look matches one of the vendored styles, set `motion.craft` and say why in
  one line. Use `craft/mg-styles/` style notes and prompts as a catalog of looks and as prompt material for
  keyframes. A meme decides it autonomously, like every choice of its bibles.
- `remotion-motion`: a new section, **Craft**:
  1. Before writing or changing a component, read `craft/motion-design/` for timing, easing and choreography.
  2. When `motion.craft` is set, read that source's style file and the files it points to (anidoodle: the style
     and `references/styles.md`; papercraft: `SKILL.md`, `references/look.md`, `references/motion.md` and its
     three.js plumbing; mg-styles: the film's notes and source).
  3. Build the style as a Remotion component in `packages/remotion/src/components/` with the existing rules. A 3D
     style uses `@remotion/three`.
  4. For Remotion API questions, read `craft/remotion/remotion-markup/` by topic (a table in `remotion-motion`
     maps shot needs to files: 3D → `3d.md`, a Lottie layer → `lottie.md`, a transition → `transitions.md`, …); for
     an API it does not cover, follow `craft/remotion/remotion-docs/` to the current docs.
- **Precedence**, written once in `remotion-motion` and as one line in `workspace/AGENTS.md`: our rules win over
  vendored text. Vendored material never makes the agent ask the user, run an intake, compose or download music,
  add sound beyond the song and the shot's sound cues, use its own renderer or capture script, use `Math.random`,
  `Date.now` or a real-time clock, create a project outside `projects/<slug>/`, or restructure components for
  editing in Remotion Studio.
- `storyboard`: a motion shot of a production with `motion.craft` names a component built in that craft, or notes
  `craft: <source>/<style>` in its description so `remotion-motion` builds it.

## Acceptance Criteria
- [ ] `craft/` holds the five sources. None of them is discoverable as a skill (no vendored `SKILL.md` directly
      under `.claude/skills/`), and `runtime/` has no anidoodle engine, rendered film or audio sample.
- [ ] The vendored Remotion files have no pointer to a left-out skill, no `npx remotion render` and no Studio
      editing rule; `docs/THIRD_PARTY.md` lists each changed file with its change.
- [ ] `docs/THIRD_PARTY.md` names every source with commit, vendored paths and licence; anidoodle's `NOTICE` ships
      beside its files.
- [ ] `style.yaml` with `motion.craft: { source: anidoodle, style: <an id from INDEX.md> }` validates; an unknown
      source or style id is refused with the valid ids in the message.
- [ ] `remotion-motion`, `style-bible`, `storyboard` and `workspace/AGENTS.md` state the use and the precedence
      above (load `writing-for-agents` first).
- [ ] In a sandbox from `npm run dev:workspace`, the motion agent asked for a motion shot of a project with
      `motion.craft` set reads the craft files and builds a registered component. It asks no question and adds no
      audio.
- [ ] In the same sandbox, "make a video for my song" starts `new-video`, not a Remotion scaffold.

## Out of Scope
- Running the anidoodle engine or papercraft's `capture.py` (user, 2026-11-29: style knowledge only)
- New motion components (ST-088, ST-090)
- Remotion Elements (reusable components from Element libraries): each needs adapting to our registry and style
  tokens; a story of its own when wanted
- An update command for vendored references; re-vendoring is a manual chore with a new commit pin

## Open Questions
- none
