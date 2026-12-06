# Code review – ST-142: The upload data names a Short variant
Base: marathon/2026-12-06-3 · Commits: 3 · Date: 2026-12-06

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Language | packages/core/src/schema.ts:1195 | `addVariantIssues` uses "variant" alone; `check-language.ts` flags it. The glossary term is **Short Variant**, and "variant" alone is an _Avoid_ word because a derivative format is never a variant. The YAML key `variant_of` and the error texts are fixed by the story and stay. | glossary **Short Variant** (_Avoid_: variant alone) | Rename it to `addShortVariantIssues`. |
| 2 | minor | Design | packages/core/src/schema.ts:1122 | `variant_of` is a bare `z.string().min(1)`. It holds a Short name, but `name` (schema.ts:1110-1113) has its own rule (the character regex), and `variant_of` does not reuse it or trim. A value like `" Z1-works"` is still refused ("is no other Short of this file"), so the rule cannot be bypassed. But the name rule is written down only once, at `name`, and the error does not say that the problem is the spaces. | Primitive Obsession / Duplicated Code (a domain identifier as a bare string) | Extract a `ShortNameSchema` (the current `name` rule) and use it for both `name` and `variant_of`. Run `npm run schema` again afterwards. |

Checked without findings:
- **Scenarios:** all four story scenarios have a test with the exact `ST-142: …` title, run at the same seam as ST-129 (`validateChangedFile` + `loadUploadData`, the hook's path). Each asserts the exact error text of its "Then", and the first also checks that the variant is in the loaded data. The fifth test covers the "not itself" and `main` rules from the story's Context.
- **Rules:** the rules of CMD-WriteUploadData (another Short of the file, listed before it, no variant itself) are enforced in the schema in core (ADR 0004). JSON Schema has been regenerated. A cycle (A varies B, B varies A) is refused on both entries as "is itself a variant". A duplicate name still gets its existing error.
- **Security:** a client cannot crash validation: a wrong type is refused by Zod before the refinement runs. The error text only quotes the agent's own value and is not rendered as HTML.
- **Scope:** nothing beyond the story. The QA comparison of the hook lines is left to ST-143, as the story says.

Verdict: ready to merge
Most important finding: #1 – the helper name uses "variant" alone where the glossary requires **Short Variant**.
