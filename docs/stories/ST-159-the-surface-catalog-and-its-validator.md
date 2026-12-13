---
id: ST-159
title: The surface catalog and its validator
type: tech-task
ui: false
priority: must
size: null
risk: null
depends_on: []
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: ready-for-human-review
---

## Context
First step of feature `a2ui-board` (ADR 0069, proposed; HS-287). A **surface** is what a board question or an agent
report shows: an A2UI 1.0 document. `ask` (ST-160), `agent-report` (ST-176) and the board's renderer (ST-162) all
need one definition of what a surface may hold and one function that checks it. No behaviour a user sees changes.

The research read the specification through a summarizing fetch (`docs/research/a2ui.md`, *Conflicts, caveats and
gaps*), so no JSON shape is written from memory here: every shape comes from the vendored schema files. What is
known: a message is an object with `"version": "1.0"` and exactly one of `createSurface`, `updateComponents`,
`updateDataModel`, …; `createSurface` may carry `components` and `dataModel` inline; exactly one component has the id
`root`; bindings are `{"@path": "/…"}`; an input declares `@checks` with a `condition` such as
`{"@call": "required", …}`; a Button's `action` is an `event` (name, context) or a local `functionCall`.

## Task
- **Vendor the A2UI 1.0 JSON Schemas** (`agent_to_renderer.json`, `common_types.json`, `catalog_definition.json` and
  the Basic Catalog) from `github.com/a2ui-project/a2ui` at one named commit, with the Apache-2.0 notice in
  `docs/THIRD_PARTY.md`, and classify the new files in `scripts/runtime-files.mjs`.
- **The surface catalog**, one file in the catalog-definition format, id `urn:coreslopper:surface-catalog:1`:
  - from the Basic Catalog, unchanged: `Text`, `Row`, `Column`, `Card`, `Divider`, `Image`, `Video`, `AudioPlayer`,
    `ChoicePicker`, `TextField`, `CheckBox`, `Slider`, `Button`; the function `required`;
  - own: `CandidatePicker` (2 to 12 candidates, each an id, a label, a file and an optional caption; the chosen id is
    bound to a data path; one choice by default, several with `multiple`) and `ShotRef` (a shot id of the project's
    storyboard).
- **A surface document** is a JSON array of agent-to-renderer messages: one `createSurface`, then any
  `updateComponents` and `updateDataModel` of the same surface. Nothing else.
- **`validateSurface`** in `packages/core`: takes the document, its kind (`question` or `report`) and a function that
  says whether a project-relative path is a file the board may serve and that exists. It returns every fault as a JSON
  pointer into the document plus one sentence. It checks: the vendored schema; version `1.0`; one surface with one
  `root`; every component and function is in the surface catalog; every child reference resolves; at most 200
  components, 24 media and 256 KB; every file of an `Image`, `Video`, `AudioPlayer` or candidate is a relative path
  that the function accepts (no scheme, no `//`, no `..`); a `question` has at least one Button with an `event`
  action; a `report` has none.
- **One served-file rule.** The predicate behind the board's file route (`CMD-OpenBoardFile`: `renders/`, `review/`,
  `assets/`, `characters/`, `sets/`, `props/` and the written documents; never `project.yaml`, `state.json` or a dot
  file) moves to where both the route and the validator import it; the route's tests pass unedited.

## Acceptance Criteria
- [ ] The vendored schema files name their source commit, `docs/THIRD_PARTY.md` lists them under Apache-2.0, and `tests/runtime-files.test.ts` is green
- [ ] The surface catalog validates against the vendored `catalog_definition.json`
- [ ] Valid fixtures pass with no fault: a candidate choice of 3 images with a note field and one Button; a ChoicePicker question; a text with two Buttons; a report with a Video and no Button
- [ ] Each invalid fixture returns its fault with the JSON pointer of the place: the component `Tabs`; version `0.9`; two components with the id `root`; a child id that does not exist; 201 components; 25 media; a document of 257 KB; the file `https://example.com/a.png`; the file `state.json`; the file `../other/a.png`; a file that does not exist; a `functionCall` other than `required`; a `question` without an `event` action; a `report` with one
- [ ] A document with two faults returns both
- [ ] The file property names of `Image`, `Video` and `AudioPlayer` are the vendored Basic Catalog's (the research did not read them), and are listed in the story's `## Open Points` with anything else the schema settled differently from this story
- [ ] `npm test` and `npm run typecheck` are green

## Out of Scope
- Rendering a surface (ST-162), `ask` (ST-160), `agent-report` (ST-176)
- `List`, `Tabs`, `Modal`, `Icon`, `DateTimeInput`, templates over a data list, and every function but `required`
- Files of a series canon or of the libraries as media: a surface shows its own project's or series' files only
