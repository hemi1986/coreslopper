---
id: ST-187
title: Bake a reference module from a character's, a character state's or a set's references
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-BakeReferenceModule
ui: false
priority: must
size: null
risk: null
events: [EVT-ReferenceModuleBaked]
depends_on: [ST-185]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want the references of a character, a character state or a set to be baked once into a reference
module, so that every reference-to-video clip on Tela reads the same identity without encoding the images again.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (Q10). A **Reference Module** is Tela's RefMod: the
pre-encoded references of one subject in a small file MiniMax H3 reads in place of the raw images (F15, F22 in
`docs/research/tela-local-provider.md`). Baking is a generation of its own (`bakeReference`), so the **Generation
Cache** and the **Manifest** work for it as for a clip.

- **Input.** A `bakeReference` item names 1 to 9 reference images, a `subject` (`character`, `character_state` or
  `set`), an optional description, and a retention: `fully_preserved` (default), `partially_preserved`,
  `attribute_transfer` or `weak_reference`.
- **How.** Tela bakes with `tela refmod` on the machine of the Tela server; the server offers no bake over HTTP
  (F22). A character and a character state are baked with Tela's concept `character`; a set without a concept. In
  the spike a one-image module took 21 seconds and needed no clip model in GPU memory.
- **Where.** The baked file is the generation's result in the generation cache. Because the server reads a module
  only by name from its own folder (spike: "must be a bare model identifier without path separators"), the adapter
  also puts it into `refmods/` of the Tela model folder under a name made of its cache key, and puts it back there
  when it is missing.
- **Reuse.** The cache key covers every reference image's content, the subject, the description and the retention.
  Unchanged references reuse the module at no cost; any changed image bakes a new one.
- **Cost.** 0; one manifest line.
- Baking needs the loopback Tela of the workspace (`TELA_BIN` and the Tela model folder). With a remote `TELA_URL` no
  module is baked and reference-to-video sends the raw images (ST-188).

## Acceptance Criteria

Scenario: A character's references are baked once and reused
  Given a bakeReference item with two reference images of one character on the tela provider
  When the generation batch runs twice
  Then the first run bakes one reference module and the second run reuses it from the generation cache
  And the manifest has two lines for it, the second marked as a reuse at cost 0

Scenario: A changed reference image bakes a new module
  Given a baked reference module of a character and one of its reference images replaced by another picture
  When the generation batch runs the bakeReference item again
  Then a new reference module is baked
  And the earlier module stays in the generation cache

Scenario: A module missing in the Tela model folder is put back
  Given a reference module in the generation cache whose file was deleted from refmods/ of the Tela model folder
  When the generation batch runs the bakeReference item
  Then the generation is a reuse
  And the module's file exists again in refmods/ of the Tela model folder

Scenario: A reference that is no image fails the item before anything is baked
  Given a bakeReference item whose second reference is a WAV file
  When the generation batch runs
  Then the item fails with "bakeReference takes 1 to 9 images; reference 2 is not an image"
  And Tela is not called

## Out of Scope
- Reference modules from video or audio references
- Using a module in a clip (ST-188)
- Deleting old modules from the Tela model folder

## Open Questions
- none
