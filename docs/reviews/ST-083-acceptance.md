# Acceptance – ST-083: A shot's card opens its keyframe, clip attempts and prompts
Date: 2026-11-29 · Tests run: `npx vitest run tests/board-shot-detail.test.ts tests/board-contact-sheet.test.ts` → 31 passed, 0 failed · Preview: none

Type `task`: acceptance is a checklist; `check-scenarios.ts` reports 0/0 scenarios (as expected). Evidence per checklist item below.

## Scenarios (checklist items)
| Item | Test (file) | Really checked? | Result |
|---|---|---|---|
| AI shot, three attempts: modal with filed clip playing, three attempts, filed one marked | `shot-detail: an AI shot with three attempts…` (API); `the shot modal: opens with the filed clip playing…` (UI: video src, autoplay, 3 attempts, filed class/chip, click plays attempt 3) (tests/board-shot-detail.test.ts) | Yes, API and rendered DOM, literals | OK |
| Attempt shows score, verdict, provider, model | `an attempt has its score, verdict, provider and the model from the manifest`; `an attempt shows its score, verdict, provider and model` | Yes, literal values incl. "model unknown" fallback | OK |
| Motion shot: still, no clip strip | `a motion shot has its still and no clip…`; `a motion shot's modal shows its still and no clip strip` | Yes (no VIDEO/strip nodes) | OK |
| Shot id in a review note opens the modal | `a shot id in a review note opens that shot's modal` | Asserts link hrefs `#/p/demo/contact-sheet/<shot>`; routing to the modal covered by the card/URL tests | OK |
| Unknown shot: "This shot is not in the storyboard" and the grid | `a shot that is not in the storyboard is unknown`; `an unknown shot in the URL shows…` | Yes (text, no modal, 2 cards) | OK |

Further task bullets covered: prompts read-only with copy button and "no prompt"; route `/api/production/projects/<slug>/contact-sheet/<shot>` (200 and unknown); close returns to the sheet URL; German catalog entries added.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from message catalogs (de/en) | yes | `shot*` keys in both languages in contact-sheet.js | OK |
| Journal entry per command | no (read-only route) | GET only | n/a |
| No personal data in logs | yes | nothing logged | OK |
| Design tokens (no raw colours) | yes | follow-up commit "backdrop uses a colour token" | OK |
| Untrusted input | yes | shot id only compared against the storyboard; rendered via `el` text (no innerHTML with data); link ids `encodeURIComponent`; unknown id returns JSON, no 5xx | OK |
| Lists fast | yes | per-request build like the contact sheet; manifest read only when attempts exist | OK |
| Authorization | yes | route sits behind the same `workspaceDir` project resolution as the sibling routes | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| Attempt file missing on disk | handled ("file missing", button disabled) | none |
| Unreadable queue | handled (`queueError` shown) | none |
| Manifest line missing for an attempt | handled ("model unknown") | none |
| Shot id percent-encoded oddly in URL (`%zz`) | no rule; API returns `unknown` JSON, no crash | question (minor): manual browser check of a malformed hash |
| Modal keyboard focus trap beyond Escape/focus | ux-guidelines not breached found | question (minor) |
| Which attempt is "filed" when queue note is not "accepted attempt N" | heuristic: last passed; documented in code | question (minor): confirm with user |

Merge blockers: 0.

Verdict: **accepted with remarks** (minor questions only).
