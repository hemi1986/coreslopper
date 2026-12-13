# The surface catalog

A surface is an A2UI 1.0 document: a JSON array of messages. `ask` checks it against the catalog (`urn:coreslopper:surface-catalog:1`, ADR 0069) and refuses it with one line per fault (`<JSON pointer>: <reason>`); fix every line and ask again. The examples in `examples/` pass the check.

## The document

- The first message is `{ "version": "1.0", "createSurface": { "surfaceId": "<key>", "catalogId": "urn:coreslopper:surface-catalog:1", "components": [ … ], "dataModel": { … } } }`. Later messages (`updateComponents`, `updateDataModel`) may only name the same surface; one `createSurface` holds everything a question needs.
- Every component has a unique `id` and names its type in `component`. The component `root` is the top; every other component is the child of exactly one component (a tree), and every component root does not reach is a fault.
- Children are listed by id: `child` (one) or `children` (a list of ids).
- Inputs bind to the data model with `{ "@path": "/<name>" }`. Start every bound path in `dataModel`: `""` for a text or a single choice, `[]` for a `ChoicePicker` or a `CandidatePicker` with `multiple`, `false` for a `CheckBox`, a number for a `Slider`.
- Limits: 200 components, 24 media (each `Image`, `Video`, `AudioPlayer`, and each candidate), 256 KB.

## Files

A file is a plain path relative to the project folder (or the series canon for a series' question): `assets/…`, `renders/…`, `review/…`, `characters/…`, `sets/…`, or `props/…`. No URL, no absolute path, no `..`, no dot folder, and the file must exist when you ask. A file from outside these folders – a library sound, a file under `.cache/` – is copied into the project's `review/ask/<key>/` first.

## Components

| Component | Properties | Use |
|---|---|---|
| `Text` | `text`, `variant` (`body`, `caption`) | The question in one or two sentences; simple Markdown |
| `Column`, `Row` | `children`; `weight` on a child | Layout; `root` is usually a `Column` |
| `Card` | `child` | Groups one child (wrap several in a `Column`) |
| `Divider` | – | A line |
| `Image` | `url`, `description` | A still; a click opens it large |
| `Video` | `url`, `posterUrl` | A clip in the board's player |
| `AudioPlayer` | `url`, `description` | A take in the board's player |
| `CandidatePicker` | `candidates` (2 to 12: `id`, `label`, `file`, `caption`), `value`, `multiple` | The choice between files: each candidate shown in its player (still, clip, or audio by extension) with a radio button, or a check box with `multiple`; `value` gets the chosen `id` (a list with `multiple`) |
| `ChoicePicker` | `label`, `options` (`label`, `value`), `value`, `variant` (`mutuallyExclusive`, `multipleSelection`) | A choice between named options; `value` is always a list of option values |
| `TextField` | `label`, `value`, `placeholder`, `variant` (`shortText`, `longText`, `number`) | A note in the user's words, beside the choice |
| `CheckBox` | `label`, `value` | Yes or no beside the choice |
| `Slider` | `label`, `value`, `min`, `max` | A number in a range |
| `ShotRef` | `shot` | Links one shot of the storyboard |
| `Button` | `child` (a `Text` with its label), `variant` (`primary`), `action` | Answers the question |

## Answering

- A question needs at least one `Button` whose `action` is `{ "event": { "name": "<action>", "context": { … } } }`. A click answers the question once: `ask` prints `action` (the event's name), `context` (the event's context with each `@path` resolved), and `data` (the whole data model at the click).
- Two buttons, two actions: `keep` and `redo`, for example. Bind everything you need in each button's `context`.
- A required input: `"@checks": [{ "condition": { "@call": "required", "args": { "value": { "@path": "/<name>" } } }, "message": "<what is missing>" }]` on the input or on the `Button`. The board keeps the button disabled and shows "Missing: <message>" until the input has a value. A `CandidatePicker` takes no checks: put the check on its button.
