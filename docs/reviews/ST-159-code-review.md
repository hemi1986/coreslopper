# Code review – ST-159: The surface catalog and its validator
Base: origin/main · Commits: 16 · Date: 2026-12-13 · Round 6 (fix pass 04c40c52; round 1 against marathon/2026-12-13, round 2 against fix pass 92da5e75, round 3 against fix pass 834c6a0b, round 4 against fix pass 81ef7f7e, round 5 against fix pass 8cb68d35)

Scope: `packages/core/src/surface.ts`, `packages/core/src/board-files.ts`, the vendored schemas and the surface
catalog, the route change in `packages/cli/src/release-board.ts`, `tests/surface.test.ts`, packaging (`ajv`, the
`./surface` export, `vitest.config.ts`). Besides the normal pass, a bug pass and a security pass were run against
`validateSurface` with throw-away probes (not committed): deep nesting, oversize documents, component chains, DAGs,
orphans, `__proto__`/`constructor` as ids, types and function names, control characters and percent escapes in
file paths, and schema-error reporting. `npm test` for `tests/surface.test.ts`, `tests/runtime-files.test.ts` and
`tests/board-production.test.ts` is green; `check-language.ts` is green.

What holds: `boardServesFile` moved unchanged and the route's tests pass unedited (the route still decodes and
`serveMedia` still checks containment, so the move weakens nothing). `__proto__`, `constructor` and
`hasOwnProperty` as a component type, id, message key or `@call` are refused cleanly (Sets, Maps and `Object.hasOwn`
all the way). The Ajv validator cache is keyed only by catalog types, so arbitrary types cannot grow it. No
user-supplied regex reaches Ajv (`regex` is not in the catalog). URL, scheme, `//`, absolute, backslash and `..`
file paths are refused before the callback runs.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | blocker | server-error – **fixed (round 2)** | packages/core/src/surface.ts:184-194 | `walk` recurses once per nesting level of any component property, so a 4 KB document crashes the validator: `{"id":"l","component":"Text","text": [[[…2000 levels…]]]}` (or the same under `weight`, `action.event.context`, `@checks`) throws `RangeError: Maximum call stack size exceeded` at surface.ts:185 instead of returning a fault. `validateSurface` is the one check every reader of an agent-written file runs (`ask`, the board – ST-160, ST-162); a throw there is a 500 or a stack trace on input the agent writes. Probed: depth 2000, 5000, 10000 all throw. | Story Task ("It returns every fault"); merge-blocker rule "a crash on input a client can send" | Before any recursive pass (and before Ajv, whose `$ref`-recursive validators recurse on data too), measure the parsed document's nesting depth iteratively and return a fault at the first place deeper than a fixed bound (e.g. 32 – no catalog component needs more than ~8). Make `walk` iterative or keep it behind that guard. Add a test: a too-deeply nested property returns one fault, no throw. |
| 2 | blocker | server-error – **fixed (round 2)** | packages/core/src/surface.ts:137-140, 298-308 | The 256 KB limit only adds a fault and then parses, schema-validates and walks the whole document anyway; the 200-component limit likewise only faults and keeps going. A 2.2 MB document with 50 000 components takes ~350 ms of synchronous work, and a 900 KB chain of 20 000 `Column`s (each the parent of the next) crashes the recursive cycle check `visit` with `RangeError: Maximum call stack size exceeded`. Within 256 KB a chain stays below ~5 000 and passes (probed), so the crash exists only because the limit does not stop the work. | Story Task (limits: 200 components, 256 KB); merge-blocker rule "a crash on input a client can send" | Return right after the size fault (the conservative choice: an oversize document gets one fault, `''`); the AC "a document of 257 KB" stays green. Optionally make `visit` iterative as well. Add a test: a 300 KB chain returns the size fault without throwing. |
| 3 | blocker | rule-bypass – **fixed (round 2)** | packages/core/src/surface.ts:311-332 | The question/report rule counts every Button in the surface, also one no path from `root` reaches. A question whose root is a lone `Text` and whose only event Button is an orphan returns no fault (probed) – the board draws from `root`, so the user can never answer and `ask` (ST-161) waits forever. Orphans also count toward the media limit and pass the file checks, which is harmless; the Button rule is not. | Story Task ("a `question` has at least one Button with an `event` action"); glossary **Board Question** ("the actions to answer with") | Compute the set of components reachable from `root` (the traversal at 296-308 already has the child lists) and either refuse every unreachable component with a fault at its pointer (simplest, also closes #4's sibling cases) or count only reachable Buttons for the question/report rule. Add the orphan-Button question as a fault fixture. |
| 4 | major | Bug / security (renderer DoS) – **fixed (round 2)** | packages/core/src/surface.ts:280-308 | The check only refuses cycles; a component with two parents, or a child id listed twice (`children: ["x","x"]`), passes, although the fault text says "a surface is a tree". 30 Rows each holding the next one twice (1.9 KB, probed: no fault) make a renderer that draws recursively (ST-162) draw 2^30 nodes – a hung board tab from one agent-written file. | Code's own rule (surface.ts:280 comment, fault text at :302); ADR 0069 ("The board renders surfaces itself") | Count parents while building `children`: a second reference to an id (in the same list or from another component) is a fault at that reference's pointer ("… already has a parent; a surface is a tree"). Add the duplicated-child fixture. |
| 5 | major | Bug – **fixed (round 2)** | packages/core/src/surface.ts:101-106 | `schemaFaults` keeps only the deepest error of each subtree, so a `required` error (reported by Ajv at the parent object) disappears whenever a sibling property is also wrong. Probed: `createSurface` without `surfaceId` and with `dataModel: 5` reports only `dataModel`; a Button without `child` and with `event.context: 5` and no `event.name` reports only `context`. The agent fixes one fault, resubmits, and only then learns of the next. | Story Task ("It returns every fault"); AC "A document with two faults returns both" | Treat a `required` error as a leaf at `${instancePath}/${params.missingProperty}` before the deepest-filter (the filter is there to drop `oneOf` alternatives, not missing properties). Extend the "schema fault at the place" test with a missing `child` beside a wrong sibling. |
| 6 | minor | Bug – **fixed (round 2)** | packages/core/src/surface.ts:265-268 | A component's schema is validated only when its catalog checks pass, so a component with a bad file and an unknown property reports only the file (probed: `{component:"Image", url:"https://x", evil:1}` → one fault). The document is still refused. | Story Task ("It returns every fault") | Run the component schema whenever the type is in the catalog; let the existing `placed` filter drop schema faults at a pointer the catalog check already reported. |
| 7 | minor | Security (defence in depth) – **fixed (round 2)** | packages/core/src/surface.ts:162-173 | `checkFile` hands paths with ASCII control characters (a NUL) or percent escapes (`assets/%2e%2e/%2e%2e/state.json`) to the caller's `servesFile`. Nothing leaks today – the board route decodes and re-checks, and `serveMedia` checks containment – but a NUL makes `fs.stat`/`statSync` in the caller's adapter throw `ERR_INVALID_ARG_VALUE` instead of answering false, and the validator checks the raw string while the route checks the decoded one. | ADR 0069 ("its media are files the board already serves"); glossary **Surface** ("no address outside the project") | Refuse control characters (`/[\u0000-\u001f\u007f]/`) in `checkFile` with the "not a path relative to the project" fault; state in the `servesFile` doc comment that the path is a plain, not URL-encoded path (the renderer encodes each segment). |
| 8 | minor | Robustness – **fixed (round 2)** | packages/core/src/surface.ts:132, 327-332 | `kind` is only a TypeScript type; a caller that passes a CLI argument through (`ask --kind …`, ST-160/176) with any other string gets no question/report check at all and an empty fault list for a surface without a Button (probed: `'bogus'` → `[]`). | Story Task (kind is `question` or `report`) | Refuse an unknown kind: a fault at `''`, or throw a `ValidationError` since it is a programming error, not a document fault. |
| 9 | minor | Test quality – **fixed (round 2)** | tests/surface.test.ts:118-123 | The test titled "reads the files of Image, Video and AudioPlayer from the Basic Catalog property names" asserts only that the vendored file has `url`/`posterUrl`; it does not fail if `MEDIA_FILES` (surface.ts:40) drifts from them, and no behaviour test covers `posterUrl` (probed: it is checked correctly). | tdd skill (a test must check its "Then" through the interface) | Add a fault fixture with a `Video` whose `posterUrl` is `https://…`, expecting `…/posterUrl`; keep the vendored-name assertion as it documents the Open Point. |
| 10 | question | Design (leaking seam) – **fixed (round 2)** | packages/core/src/surface.ts:128-132 | The served-file rule sits outside the validator: every caller must compose `boardServesFile(owner, p) && exists(p)` itself (the test does, tests/surface.test.ts:18). A caller that passes only an existence check – the natural adapter in `ask` – accepts `state.json` and `project.yaml`, and the "one served-file rule" the story moves into core is then not applied by the one function meant to enforce it. The signature is the story's own, hence a question. | Story Task ("One served-file rule"); codebase-design (depth, locality); ADR 0030 whitelist | Recommendation: `validateSurface(document, kind, { owner: 'project' \| 'series', exists })` – apply `boardServesFile` inside and narrow the callback to existence. Small, inside this story, and ST-160/162/176 get it right without remembering. If kept, document in the JSDoc that the callback must include `boardServesFile`. |

Round-1 line numbers refer to the code before the fix pass.

## Round 2

How it was checked: the round-1 probes ran again against 92da5e75 with throw-away scripts (not committed). Then new
probes targeted what the fix pass added: the iterative depth bound, the parent count, the reachability pass,
`{ owner, exists }`, the `required` leaf rule and the new `covered` prefix filter. `tests/surface.test.ts`,
`tests/board-production.test.ts` and `tests/runtime-files.test.ts` pass (66 tests). `check-language.ts` passes.

Fix status, as probed:
- **#1 fixed.** `tooDeep` works without recursion and runs before Ajv and `walk`. 2 000 nested arrays, 120 000 nested
  arrays (240 KB) and 40 000 nested objects in a property or in `dataModel` each return one fault at the first level
  past 32. None throws, and the slowest takes 17 ms. V8's `JSON.parse` handles that depth within the 256 KB limit.
- **#2 fixed.** The size limit returns at once. The recursive cycle check is gone. A 4 000-Column chain (226 KB)
  returns the component-limit fault in 117 ms, and a 300 KB chain returns only the size fault (new test).
- **#3 fixed.** Only components that root reaches count. An orphan event Button, or a Button cut off when a later
  message replaces root, gives "not reachable" faults plus the question fault.
- **#4 fixed.** A child listed twice, a 30-level DAG, root listed as a child, a self-reference and a two-node cycle
  outside root are all refused. Each run is linear.
- **#5 fixed.** A missing `surfaceId` next to `dataModel: 5` gives both faults. A Button without `child`, with
  `event.context: 5` and with no `event.name`, gives all three. The alternatives that `oneOf` tries for `action` are
  still dropped.
- **#6–#9 fixed.** Each has a test.
- **#10 fixed** as recommended. `boardServesFile` runs inside the validator, and the test shows that `state.json` is
  refused even when it exists.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 11 | blocker | server-error – **fixed (round 3)** | packages/core/src/surface.ts:125, 182-185 | Two fault filters compare every pair, so their cost grows with the square of the fault count. One is `schemaFaults`' deepest filter (`kept.filter(e => !kept.some(o => o.instancePath.startsWith(…)))`). The other is `result()`'s `covered` filter (every schema fault against every covered place). Measured with one Column whose `children` holds integers: 10 000 (20 KB) take 1.4 s, 30 000 (60 KB) take 15 s, and about 128 000 fit in 256 KB, which extrapolates to about 4 minutes. A CandidatePicker with 6 000 candidates, each with a URL `file` and an unknown property, takes 7 s. The work is synchronous, so one agent-written file blocks the board server's event loop (ST-162) or `ask` (ST-161) for minutes. This code was already in round 1, and round 1 missed it. | Merge-blocker rule "a crash on input a client can send" (a stalled server answers no request); Story Task (limits) | Since #1, no pointer has more than 32 segments, so both filters can be linear. Put every ancestor path of every error in a `Set`; an error is deepest when its own path is not in that set. For `covered`, look up each schema fault's ancestor prefixes in a `Set` of covered places. Also cap the faults returned (for example the first 100, then one "and N more" fault at `''`), so the list stays bounded too. Add a test: 100 000 wrong `children` entries return within about 1 s. |
| 12 | major | Bug (new in the fix pass) – **fixed (round 3)** | packages/core/src/surface.ts:177-185 | `covered` now matches by prefix, and every `fault()` covers its own pointer by default. A fault at `''` therefore covers every pointer and drops every schema fault. Probed: a question with no event Button plus a Text with the unknown property `evil` returns only the Button fault. The same happens with `dataModel: 5`, and with `action: {}` on the only Button. A missing root does the same. Faults for an unreachable component and for the 201st component also drop that component's own schema faults. The document is still refused, but the agent fixes one fault, writes the file again, and only then sees the rest. Round 1 matched exact pointers only (`placed`). | Story Task ("It returns every fault"); AC "A document with two faults returns both" | Make covering explicit. Only the catalog checks that repeat a schema check pass a cover place: `checkFile` (the file property) and the `@call` check, which already passes one. Document-level faults (`''`) and component-level faults (unreachable, over the limit, duplicate id, child reference) cover nothing. Add a test: a question without a Button plus an unknown property returns both faults. |
| 13 | minor | Robustness – **fixed (round 3)** | packages/core/src/surface.ts:227; packages/core/src/board-files.ts:19 | `files.owner` is checked only by the TypeScript type. At runtime any value other than `'series'` gets the project whitelist. Probed: `owner: 'bogus'` accepts `brief.md` as an Image. Unknown `kind` now throws (#8), but unknown `owner` does not. | Same reasoning as #8 | Throw a `ValidationError` for an owner that is neither `project` nor `series`, at the top of `validateSurface`, next to the `kind` check. |
| 14 | minor | Wording – **fixed (round 3)** | packages/core/src/surface.ts:341, 357 | Root starts in `parented`, so root listed as a child gets "The component "root" already has a parent; a surface is a tree." Root has no parent. The real fault is that root is listed as a child. | Fault messages are one plain sentence for the agent (Story Task) | Give root as a child its own message, for example "root is the top of the surface; it cannot be a child." |

Round 2 verdict: fix blockers first. Most important: #11 – the `schemaFaults` and `covered` filters compare every pair. 60 KB of wrong `children` entries keep `validateSurface` busy for 15 s, and a full 256 KB document would take minutes. All round-1 blockers are fixed.

## Round 3

How it was checked: `git show 834c6a0b`, then throw-away probes (not committed) against `validateSurface`, each
document grown by binary search to the largest size under 256 KB. Slow cases were profiled with `--cpu-prof`.
`tests/surface.test.ts`, `tests/board-production.test.ts` and `tests/runtime-files.test.ts` pass (71 tests).
`check-language.ts` passes. No `push(...spread)` of an unbounded array is left. The one argument spread,
`queue.push(...children.get(id))` (surface.ts:396), holds at most 199 ids, because the tree pass runs only within the
200-component limit and `parented` drops repeats.

Fix status, as probed:
- **#11 fixed.** Both filters are now linear. The wrong-children Column at the largest size (130 990 integers,
  262 144 bytes) takes 457 ms. It returns 100 faults and "And 130890 more faults.". The CandidatePicker with 5 135 URL
  candidates, each with an unknown property, takes 142 ms. 65 000 references to a missing id take 147 ms, and 65 000
  repeats of one child take 142 ms. 24 826 unknown properties take 146 ms, and 16 374 bad messages take 112 ms. The
  round-2 test (100 000 children) runs in about 410 ms. The tag is removed. The stall is not gone, though: #15 reaches
  it through Ajv.
- **#12 fixed.** A question without a Button, next to an unknown property, `dataModel: 5` or `action: {}`, now returns
  both faults. So do a missing root next to a schema fault, the 201st component with its own schema fault, and the 25th
  medium with its own schema fault. One case is left over and is filed as #16.
- **#13 fixed.** An unknown `owner` throws a `ValidationError`, and a test covers it.
- **#14 fixed.** Root as a `children` entry, or as a Button's `child`, gets "root is the top of the surface; it cannot
  be a child." Root no longer starts in `parented`. A component that lists itself still gets "not reachable", which
  holds.
- What the fix added holds. `ancestors('')` is empty, and a pointer's `~1` never splits. `SURFACE_FAULT_LIMIT` caps
  only `result()`. The early returns (size, not JSON, not an array, empty, too deep) give one fault each. The "And N
  more" fault counts after the covered filter, so the count is exact. `cover: null` is passed where the story note
  lists it.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 15 | blocker | server-error – **fixed (round 4)** | packages/core/src/surface.ts:315-318, 342-344 | Ajv's own error collection is quadratic. With `allErrors`, every call into a `$ref` subschema copies all errors collected so far: `vErrors = vErrors.concat(errs)` in `ajv/dist/vocabularies/core/ref.js:87` and `compile/validate/keyword.js:78`. So an array whose items are `$ref` schemas and all fail costs the square of its length. The profile puts almost all of the time (the rest is GC) in Ajv's generated `validate22`/`validate74`; surface.ts itself is negligible. Measured: a `createSurface.components` list of non-objects (`1`) takes 1.7 s at 4 000 entries (8 KB) and 6.2 s at 8 000 (16 KB). The list of `{}` takes 7.5 s at 8 000. At 256 KB (about 130 000 entries) the probe passed its 100 s timeout, and the curve extrapolates to about 25 min. A TextField with 8 725 `@checks` whose condition is `5` (256 KB) takes 11.3 s. A ChoicePicker with 10 914 options whose label is `5` takes 6.9 s. A Text with 8 600 `@checks` takes 9.4 s. The message schema checks every component against the `oneOf` of all 15 catalog types and then drops those errors (`skip`, :317), so the worst case is work whose result is thrown away. The round-2 test does not catch this, because `children` items are an inline `type: string` and not a `$ref`. Same harm as #11: one agent-written file blocks the board server (ST-162) or `ask` (ST-161) synchronously. | Merge-blocker rule "a crash on input a client can send" (a stalled server answers no request), as for #11; Story Task (limits) | Bound the input before Ajv, as the depth already is. In the iterative pre-pass (`tooDeep`), give an array longer than any surface needs (for example 200 items, the component limit) one fault at its pointer and stop the checks. Also skip the components in the message-schema pass, because each one is validated again on its own and those errors are dropped anyway. Then a long `components` list of non-objects never reaches Ajv's `oneOf`. Add tests that each return within 1 s: 100 000 `1`s in `components`, and a TextField with 8 000 failing `@checks`. |
| 16 | minor | Bug (rest of #12) – **fixed (round 4)** | packages/core/src/surface.ts:425, 313 | The story note says "only the file and function checks replace the schema fault at their own place". Yet every fault without `null` still covers its subtree. Two of them hide distinct faults. (1) The report fault at `…/action/event` hides that event's own schema faults. Probed: a report whose Button has `event: { context: 5 }` returns only the report fault, while the same Button in a question returns `…/event/name` (missing) and `…/event/context`. An agent that turns the report into a question learns of them one write later. (2) "A surface document creates one surface only" at `/i/createSurface` hides every schema fault of that message (`dataModel: 5`). The other covering faults (version, surfaceId, catalogId, child references, the data-list `children`, a candidate's duplicate id) only repeat or replace what the schema would say, which is fine. | Story Task ("It returns every fault"); the story's own round-2 note | Pass `null` for the report-Button fault and for the second-`createSurface` fault, or narrow the story note to name the faults that cover. Add the report-Button case to the round-2 test group. |

Round 3 verdict: fix blockers first.
Most important in round 3: #15 – Ajv's `$ref` error concatenation is quadratic: 16 KB of non-object entries in `components` keep `validateSurface` busy for 6 s, and a 256 KB document for minutes. #11–#14 are fixed.

## Round 4

How it was checked: `git show 81ef7f7e`, then throw-away probes (not committed) against `validateSurface`, each
document grown by bisection to the largest size under 256 KB (262 144 bytes). `tests/surface.test.ts`,
`tests/board-production.test.ts` and `tests/runtime-files.test.ts` pass (76 tests). `check-language.ts` passes.

Fix status, as probed:
- **#15 fixed.** A list over 256 items gets one fault at the list before Ajv runs. The round-3 cases (100 000 `1`s in
  `components`, 8 725 failing `@checks`, 10 914 bad ChoicePicker options) each return that one fault. Within the
  limit, at the largest size, every case stays below 200 ms: 52 TextFields with 256 failing checks each take 171 ms,
  and 21 ChoicePickers with 256 bad options and 256 bad checks each take 193 ms. 199 Columns with 256 missing
  references each take 113 ms. 150 `updateComponents` messages of 30 failing components take 123 ms, and 256
  `updateDataModel` messages take 95 ms. A 262 000-character text, component type, property name, file path,
  extension key or `@` key takes at most 88 ms. The tag is removed. The stall is not gone, though: #17 reaches the
  same Ajv concatenation through an object's keys.
- **#16 fixed.** The report Button fault and the second-`createSurface` fault pass `null`. A report Button with
  `event: { context: 5 }` returns the report fault, `…/event/name` and `…/event/context`. A second `createSurface`
  with `evil` returns both faults. Tests cover both.
- **The placeholder hides no message-level fault.** These each return the schema fault at `…/components` ("fewer than
  1 items", "must be array" or the missing property): an empty list; a number, `null`, a string or an object in place of
  the list; and an `updateComponents` without `components`, with `[]` or with `7`. A list of non-objects returns "A
  component is a JSON object." for each item. Two components with one id are still reported. A `components` list in
  `updateDataModel` returns "\"components\" is not a property here", unless #19 hides it.
- **Wide objects without `$ref` values stay linear.** 24 826 unknown properties on a component take 147 ms. 24 831
  unknown keys in `createSurface` take 141 ms, and 19 509 keys in `dataModel` take 94 ms. 19 504 bad extension keys
  take 144 ms, 19 500 unknown `args` of `required` take 134 ms, and 19 499 `@` keys in one context value take 220 ms.
  None of these goes through a `$ref` per key.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 17 | blocker | server-error – **fixed (round 5)** | packages/core/src/surface.ts:164-184 (:172); packages/core/src/surface/a2ui/common_types.json:324 | `tooLarge` bounds the length of an array but not the number of keys in an object. A Button's `action.event.context` is `additionalProperties: { $ref: DynamicValue }`, so each key is one `$ref` call, and Ajv's error concatenation (#15) makes a context full of failing values quadratic. With `null` as the value, doubling the keys quadruples the time: 2 000 keys (25 KB) take 155 ms, 4 000 (51 KB) 712 ms, 8 000 (103 KB) 2.8 s, and 19 499 keys (262 133 bytes) take 16.9 s. With `{"@call": 5}` as the value, 12 999 keys take 8.4 s. The context sits on the answering Button of a question, the very place an agent writes. Same harm as #11 and #15: one file blocks the board server (ST-162) or `ask` (ST-161) synchronously. | Merge-blocker rule "a crash on input a client can send" (a stalled server answers no request), as for #11 and #15; the story's "List limit" note | Bound objects in the same pre-pass as arrays. An object with more than `SURFACE_LIMITS.items` (256) keys gets one fault at its pointer and no further checks. What that limit still allows, probed: 60 Buttons with 256 `null` context keys each take 177 ms, one context of 256 keys that each hold 124 `@` keys takes 486 ms, and 256 `@checks` with 121 unknown `args` each take 146 ms. If a surface needs a larger data model, exempt `dataModel` and `updateDataModel.value` (no `$ref` below them) rather than raise the limit. Add a test: a context with 20 000 `null` values returns one fault within 1 s. Extend the story's "List limit" note to objects. |
| 18 | major | Bug (false faults) – **fixed (round 5)**, rest in #22 | packages/core/src/surface.ts:122-135 | When a `oneOf` fails, `schemaFaults` drops only the `required` errors at the `oneOf`'s own place. Every other error that the alternatives raised there or below is reported as a fault. So one wrong key produces faults that are not faults, and they send the agent the wrong way. Probed: a TextField with `value: {"@path": "/x", "evil": 1}` returns `…/value` "must be string", the true `…/value/evil`, and the false `…/value/@path` "\"@path\" is not a property here" (from the FunctionCall alternative's `unevaluatedProperties`). A `required` check whose condition carries an extra `evil` returns "must have required property '@path'", "\"@call\" is not a property here" and "\"args\" is not a property here" beside the one true fault. `args: {value: 1, evil: 1}` reports `…/args/value` as "not a property here" (from the `@index` alternative). An agent that follows these faults removes `@path`, `@call` or `value` and breaks the correct part. The `alternatives` rule dates from round 2; rounds 2 and 3 missed this. | Story Task ("It returns every fault as a JSON pointer into the document plus one sentence"); AC "Each invalid fixture returns its fault with the JSON pointer of the place" | Report only the alternative the value was meant to be. Assign each error under a failed `oneOf`/`anyOf` to its alternative, either with Ajv's `schemaPath` or by validating the value against each alternative once it has failed. Drop the alternatives that fail on `type` at the `oneOf`'s place, or on the `const` of `@call`, and keep the errors of the remaining one with the fewest. When none remains, report one fault at the place, for example "is none of: a string, a data binding, a function call". Add the three probes as fixtures. |
| 19 | minor | Bug (twin of #5) – **fixed (round 5)** | packages/core/src/surface.ts:136-143 | The deepest filter compares `instancePath`. An unknown-property error sits at its object's path and only gets the property name afterwards (`extra`, :141), so any deeper error in the same object drops it. Probed: a Text with `text: 5` and `evil: 1` returns only `…/text`. An event with `evil` and no `name` returns only `…/event/name`. An `updateDataModel` with `components` and no `value` returns only `…/value`. The document is still refused, but the agent learns of `evil` one write later. | Story Task ("It returns every fault"); #5 | Move the property name into the path before the deepest filter, as #5 did for `required`: in the `.map` at :130-135, turn an `additionalProperty` or `unevaluatedProperty` error into `${instancePath}/${token(property)}`. Add `{ text: 5, evil: 1 }` to the round-2 test group. |

**Verdict:** fix blockers first
**Most important:** #17 – `tooLarge` bounds arrays but not objects: a Button's `event.context` with 19 499 `null` values (256 KB) keeps `validateSurface` busy for 17 s through the same Ajv `$ref` concatenation as #15. #15 and #16 are fixed.

## Round 5

How it was checked: `git show 8cb68d35`, then throw-away probes (not committed) against `validateSurface`. Each
document was grown by bisection to the largest size under 256 KB. The same probes also ran against 81ef7f7e, the code
before the fix pass, extracted with `git archive`. A CPU profile located the slow case. `tests/surface.test.ts`,
`tests/board-production.test.ts` and `tests/runtime-files.test.ts` pass (80 tests). `check-language.ts` passes.

Fix status, as probed:
- **#17 fixed.** An object with more than 256 keys gets one fault at the object before Ajv runs. The new test (19 000
  `null` context values) checks this within 1 s. The tag is removed.
- **#18 fixed for objects that name an alternative.** All three round-4 probes now return only the true fault:
  `value: {"@path": "/x", "evil": 1}`, a `required` condition with `evil`, and `args: {value: 1, evil: 1}`. So do an
  event without `name` that has `evil`, an action with `evil` beside a wrong `event.name`, and a context value
  `{"@path": 5, "evil": 1}`. An action `{}` or `{"evil": 1}` gets the one "none of the forms" fault. So does a condition
  that names both `@path` and `@call`. A `@call` other than `required` is not narrowed, and the catalog's function
  fault covers its place. Keys such as `a/b`, `~1`, `__proto__`, `constructor` and `""` resolve correctly in
  `valueAt`, so they cause no false fault and no throw. Objects that name no alternative still leak errors. That rest
  is filed as #22. The narrowing also brings a rule bypass (#20) and a new stall (#21).
- **#19 fixed.** `{text: 5, evil: 1}` returns `…/text` and `…/evil`. An event with `evil` and no `name` returns both.
  An `updateDataModel` with `components` and no `value` returns `…/value` and `…/components`.
- **The fallback fault hides or repeats nothing in the probes.** It shows up only where no kept error lies at or
  below its place. Where a catalog fault covers the place (`@call: "foo"`), the fallback is covered as well, and the
  catalog fault stays. No case produced two faults for one place.
- **Timing of the recursion stays low; the filter around it does not (#21).** A whole document of `@checks` with
  `required` and bad args (247 KB) takes 386 ms. With missing args and `evil`, it takes 492 ms. Context values nested
  as `{event: {context: …}, "@x": 0}` to depth 2–5 take at most 199 ms; depth 8 reaches the depth limit. A
  functionCall `required` with bad args takes 31 ms, and `@index` with a bad offset takes 45 ms. 256 context values
  that each hold an event with 40 bindings take 329 ms. No probe threw.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 20 | blocker | rule-bypass – **fixed (round 6)** | packages/core/src/surface.ts:101-107, 160-168 | `errorsOf` narrows every failed `oneOf` by the marker the object carries. It does not check that this `oneOf` offers that alternative. If the named alternative passes, every error at the place is dropped, and so the document is accepted. Probed, each returning `[]` (81ef7f7e refused all of them): a Text with `text: {"event": {"name": "x"}}` or with `text: {"functionCall": {"@call": "required", "args": {"value": 1}}}`. A Button with `action: {"@path": "/a"}` or with `action: {"@call": "required", "args": {"value": 1}}`. A TextField condition `{"event": {"name": "x"}}`, a CheckBox `value: {"event": {"name": "x"}}`, and an event's `userMessage: {"event": {"name": "q"}}`. The renderer (ST-162) then gets an object where A2UI allows only a string, a binding or a function call. It also gets an action that is neither an event nor a function call. The same mistake produces false faults: a context value `{"event": {"name": 5}, "@x": 0}` reports `…/event/name` "must be string", which is not a fault of a plain object. | Story Task (a surface is valid A2UI 1.0, built from the surface catalog only); merge-blocker rule "a surface that should be refused is accepted" | Narrow only to an alternative that the failed `oneOf` offers. With Ajv's `verbose: true`, a `oneOf` error carries `schema` (its alternatives). `@path` may narrow only when they contain the `DataBinding` ref, `@call` only with the `FunctionCall` ref (or `anyFunction` inside it), and `event`/`functionCall` only at `Action`'s own `oneOf`. Conservative minimum: never drop the place without a fault. If the narrowed alternative yields no error, keep the "none of the forms allowed here fits" fault at the place. Add the seven probes above as fault fixtures. |
| 21 | blocker | server-error – **fixed (round 6)** | packages/core/src/surface.ts:161, 168 | `errorsOf` filters the whole error list once per narrowed place (`errors.filter(… startsWith(\`${place}/\`))`, :168). It also scans every narrowed place for each failed place (`narrowed.some`, :161). Both allocate a template string per comparison. A component with 256 narrowed places and about 2 500 errors therefore costs about 650 000 comparisons. At the largest size, this is 10–12 times slower than 81ef7f7e. 50 Buttons, each with 256 context values `{"@path": 5}` (262 KB), take 2.0 s, against 165 ms before. Context values `{"@path": "/a", "e": 1}` take 1.3 s (159 ms before). A Button with 256 failing context values and 256 failing `@checks` takes 1.2 s. ChoicePickers with 256 bound option labels and 256 `@checks` take 1.2 s. The profile shows 1.8 of 2.0 s in `errorsOf` and its filter arrows, not in Ajv. Same harm as #11, #15 and #17: one agent-written file blocks the board server (ST-162) or `ask` (ST-161) synchronously. | Merge-blocker rule "a stall beyond about 1 s on input under 256 KB", as for #11/#15/#17 | Make the pass linear, as #11 did. First collect the places to narrow in a `Set`. A place counts as already narrowed when one of its `ancestors()` is in that set (at most 32 lookups). Then filter the error list once: drop an error when its path or one of its ancestors is a narrowed place. After that, append the inner errors of each place. Add a test: 50 Buttons with 256 `{"@path": 5}` context values each return within 1 s. |
| 22 | minor | Bug (rest of #18) – **fixed (round 6)** | packages/core/src/surface.ts:177-199 | An object that names no alternative still gets the deep errors of the alternatives it did not name. Then the deepest filter drops the true fault. Probed: `text: {"args": {"value": 1}}` returns only `…/text/args/value` "\"value\" is not a property here" (from `@index`'s args schema). The true fault, `…/text` "must be string", is gone. The agent is pointed at `value` and fixes nothing. The document is still refused. | Story Task ("It returns every fault"); #18 | Treat a failed `oneOf` that `errorsOf` did not narrow as one place. Drop every error below it, keep its own type errors, and use the fallback when none is left. Errors below a tried place belong to an alternative the object did not name. Add the `args` probe to the round-4 test group. |

**Verdict:** fix blockers first
**Most important:** #20 – `errorsOf` narrows by marker even where the `oneOf` does not offer that alternative, so `text: {"event": {"name": "x"}}` and `action: {"@path": "/a"}` are accepted (81ef7f7e refused them). #21 is the second blocker: the narrowing's filter turns 256 KB of failing bindings into a 2 s stall. #17–#19 are fixed.

## Round 6

How it was checked: `git show 04c40c52`, then throw-away probes (not committed) against `validateSurface`, run side
by side against 81ef7f7e (the last state before alternatives were narrowed) and 8cb68d35, each extracted with
`git archive`. The bypass check was a differential one: 25 920 documents enumerated from 18 value forms (string,
number, list, `null`, plain object, binding, bad binding, `required` with and without `args`/`value`, `@index`, an
unknown function, `event`, bad `event`, `functionCall`, bad `functionCall`, a children template) × 12 changes (an extra
key, an `@` key, an added `@path`/`@call`/`event`/`functionCall`/`args`, wrapped in a context, in `args.value`, in a
`userMessage`, in a `functionCall`), applied twice, at 10 places (Text `text`, Button `action`, a context value,
`userMessage`, a check condition, CheckBox, Slider and ChoicePicker `value`, Column `children`, an unknown property),
plus 100 000 random documents. The same enumeration flags 2 355 bypasses in 8cb68d35, so it does see #20.
`tests/surface.test.ts`, `tests/board-production.test.ts` and `tests/runtime-files.test.ts` pass (83 tests).
`check-language.ts` passes.

Fix status, as probed:
- **#20 fixed.** The seven round-5 probes each return one "none of the forms allowed here fits" fault at the place.
  Against 81ef7f7e, the accepted set is identical: no document that 81ef7f7e refused is accepted, and none that it
  accepted is refused (0 of 25 920 enumerated, 0 of 100 000 random). Why it holds: a failed `oneOf` at an object now
  always leaves one fault there – the narrowed alternative's errors, or the synthetic fault that `schemaFaults` keeps
  (`settled`). The tag is removed. The round-5 test covers six of the seven probes; the TextField condition
  `{"event": {"name": "x"}}` is missing (refused correctly, probed).
- **#21 fixed.** `errorsOf` is one pass with a `Set` of settled places and ancestor lookups. At the largest size under
  256 KB: 50 Buttons with 256 `{"@path": 5}` context values take 324–381 ms (2.0 s in round 5; 81ef7f7e 229 ms).
  `{"@path": "/a", "e": 1}` takes 241–272 ms, context values of `@` keys 231 ms, failing context values plus failing
  `@checks` 141 ms, ChoicePickers with bound labels and `@checks` 69 ms. The widest case, 256 bindings in one context
  with about 145 extra keys each (37 789 faults), takes 539 ms (81ef7f7e 356 ms). The narrowing recurses at most
  three levels (an action, its event, a context value), because only `Action` offers `event`/`functionCall` and the
  `required` and binding alternatives hold no further `oneOf`. The tag is removed.
- **#22 fixed.** `text: {"args": {"value": 1}}` returns one fault at `…/text`, and a test covers it. A plain context
  value with `@` keys now collapses to one fault, not one per key.
- **No throw.** `null`, `[null]`, `[[]]`, and `__proto__`, `constructor`, `""`, `a/b` and `~1` as context keys around
  bindings and calls each return faults and no exception.
- **`{"@call": "required", "args": {"value": {"@path": 5}}}` is acceptable.** The vendored Basic Catalog declares
  `args.value` of `required` without a schema (`basic_catalog.json:695`), the surface catalog copies it unchanged, and
  81ef7f7e accepted it too. The catalog walk still checks every nested `@call` and `catalogId` (an unknown function in
  `args.value` is refused, probed). It means the renderer (ST-162) has to take `args.value` as an unchecked value, not
  as a binding it can trust. No finding.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 23 | minor | Bug (fault quality, new in the fix pass) | packages/core/src/surface.ts:113 | `@call` narrows only where an offered alternative is the `FunctionCall` ref. A Button's `action.functionCall` is reached through `Action`'s `functionCall` alternative, so the `oneOf` that fails at `…/action/functionCall` is `FunctionCall`'s own (`anyFunction` or `IndexSystemFunction`), and it gets the synthetic fault. Probed: `{"functionCall": {"@call": "required", "args": {}}}` returns only `…/action/functionCall` "none of the forms allowed here fits"; 81ef7f7e and 8cb68d35 returned `…/functionCall/args/value` "must have required property 'value'". The same happens for a missing `args` and for an extra key in `args`. The document is still refused; the agent is not told what is wrong inside the call. In a check condition or a context value the same call is narrowed correctly. | Story Task ("It returns every fault as a JSON pointer into the document plus one sentence"); the story's "Alternatives" note; round-5 suggestion for #20 ("or `anyFunction` inside it") | Let `@call` also narrow when the offered alternatives contain the `anyFunction` ref (`refers('anyFunction')` with a `catalog.json#/$defs/` suffix, or match the ref exactly). Add `{"functionCall": {"@call": "required", "args": {}}}` and the TextField condition `{"event": {"name": "x"}}` to the round-5 test group. |

**Verdict:** ready to merge
**Most important:** #20 and #21 are fixed – no document that 81ef7f7e refused is accepted (25 920 enumerated and 100 000 random documents), and the round-5 stall drops from 2.0 s to under 400 ms; #23 (a Button's `functionCall` with a fault inside it gets only the generic fault) is a small fix in this story.

**After round 6:** #23 fixed in 949e5113 – `@call` also narrows where the catalog's functions (`anyFunction`) are offered; both suggested cases are in the round-5 test group. The fix pass for a minor is not reviewed again; the round-6 enumeration (25 920 documents) and fuzzing (20 000) were re-run against 81ef7f7e with no difference in what is accepted.
