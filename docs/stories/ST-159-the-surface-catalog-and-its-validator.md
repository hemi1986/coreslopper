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
status: in-progress
---

## Context
First step of feature `a2ui-board` (ADR 0069, accepted; HS-287). A **surface** is what a board question or an agent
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
- [x] The vendored schema files name their source commit, `docs/THIRD_PARTY.md` lists them under Apache-2.0, and `tests/runtime-files.test.ts` is green
- [x] The surface catalog validates against the vendored `catalog_definition.json`
- [x] Valid fixtures pass with no fault: a candidate choice of 3 images with a note field and one Button; a ChoicePicker question; a text with two Buttons; a report with a Video and no Button
- [x] Each invalid fixture returns its fault with the JSON pointer of the place: the component `Tabs`; version `0.9`; two components with the id `root`; a child id that does not exist; 201 components; 25 media; a document of 257 KB; the file `https://example.com/a.png`; the file `state.json`; the file `../other/a.png`; a file that does not exist; a `functionCall` other than `required`; a `question` without an `event` action; a `report` with one
- [x] A document with two faults returns both
- [x] The file property names of `Image`, `Video` and `AudioPlayer` are the vendored Basic Catalog's (the research did not read them), and are listed in the story's `## Open Points` with anything else the schema settled differently from this story
- [x] `npm test` and `npm run typecheck` are green

## Out of Scope
- Rendering a surface (ST-162), `ask` (ST-160), `agent-report` (ST-176)
- `List`, `Tabs`, `Modal`, `Icon`, `DateTimeInput`, templates over a data list, and every function but `required`
- Files of a series canon or of the libraries as media: a surface shows its own project's or series' files only

## Open Points
What the vendored schemas (commit `0ceb6de7`, `packages/core/src/surface/a2ui/SOURCE.md`) settled differently from,
or beyond, this story:
- **File properties.** `Image`, `Video` and `AudioPlayer` hold their file in `url`; `Video` has a second file,
  `posterUrl`, which the validator checks like `url`. All three are a `DynamicString`, so the schema would accept a
  data binding or a function there; the validator accepts only a literal path, which it can check.
- **Button label.** A `Button` has no text of its own: its `child` (required) names a component, usually a `Text`,
  and `action` is required.
- **ChoicePicker value.** `value` is a list of strings (`DynamicStringList`) for both variants, also for one choice
  (`mutuallyExclusive`).
- **Catalog ids.** `createSurface.catalogId`, a component's `@catalogId` and a function call's `catalogId` are
  optional. The validator accepts them absent or equal to `urn:coreslopper:surface-catalog:1` and refuses any other.
- **`@index`.** `common_types.json` defines a system function `@index` for list templates; it is not in the surface
  catalog and is refused like any function but `required`.
- **Templates.** A `Row` or `Column` may take its children from a data list (`{componentId, path}`); the catalog keeps
  the Basic Catalog's schema unchanged, and the validator refuses that form (templates are out of scope).
- **Updates.** A component sent again with the same id in a later message replaces the earlier one (A2UI's
  `updateComponents`), so the limits, `root` and the references count the surface as it ends up; two components with
  one id in one message are a fault.
- **Own components.** `CandidatePicker`: `candidates` (2–12 of `id`, `label`, `file`, optional `caption`), `value`
  (a data binding), `multiple` (default `false`), `weight`; candidate ids are unique. `ShotRef`: `shot` (a shot id),
  `weight`. Both carry `weight` like every Basic Catalog component; neither takes `@checks`.
- **Media.** The 24-media limit counts each `Image`, `Video` and `AudioPlayer` and each candidate of a
  `CandidatePicker`.
- **Size.** 256 KB is 262 144 bytes of the document's UTF-8 text.
- **Signature (review round 1).** `validateSurface(document, kind, { owner, exists })`: `owner` is `project` or
  `series`, and the validator applies `boardServesFile(owner, path)` itself, so the callback only says whether the
  plain (not URL-encoded) path exists. The Task's "a function that says whether a path is a file the board may serve
  and that exists" is split this way, so no caller can leave out the served-file rule. An unknown `kind` throws a
  `ValidationError`.
- **Tree (review round 1).** Every component must be reachable from `root`, and each one has one parent: a second
  reference to an id, in the same list or from another component, is a fault. Media and the question/report rule count
  only what root reaches.
- **Limits stop the work (review round 1).** An oversize document gets only the size fault. Nesting deeper than 32
  arrays and objects gets one fault at the first place deeper. Over 200 components gets that fault and no tree checks.
  A file path with an ASCII control character is not a relative path.
- **Fault list (review round 2).** `validateSurface` returns at most 100 faults (`SURFACE_FAULT_LIMIT`) and then one
  fault at `''` that counts the rest, so a document full of faults stays cheap to check. A fault about the whole
  document or a whole component (no root, no answering Button, not reachable, over a limit) hides no schema fault;
  only the file and function checks replace the schema fault at their own place. An unknown `owner` throws a
  `ValidationError`, like an unknown `kind`.
- **List limit (review rounds 3 and 4).** Any one array in the document holds at most 256 items, and any one object
  at most 256 properties (`SURFACE_LIMITS.items`); a longer one gets one fault at the list or object and no further
  checks. The schema validator's cost grows with the square of
  a long failing list, and no list of a surface needs more (200 components, 12 candidates). Each component is checked
  against its own catalog type only, never against all of them inside its message's schema.
- **Alternatives (review rounds 4 and 5).** Where the schema offers alternatives (`oneOf`) and an object fits none,
  an object that names one of the offered alternatives by its marker – `@path` a data binding, `@call` a function
  call, `event` or `functionCall` an action – is checked against that one alone, so no fault points at a property that
  is right. Any other object there – naming none, two, or one the place does not offer – gets one fault at its place:
  none of the forms allowed there fits. The argument `value` of `required` is any value in the vendored catalog, so
  it is not checked further.
