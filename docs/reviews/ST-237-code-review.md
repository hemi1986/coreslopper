# Code review – ST-237: A chained clip on a MiniMax H3 Max model continues the clip it chains from
Base: staffellauf/2026-12-18-5 · Round: 1 · Reviewed commit: 6205fd0b4645 · Date: 2026-12-18

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | Domain rules | packages/cli/src/generate.ts:969 | docs/providers.md now says "The clip to continue needs a sound track", but resolveItem only checks that the clip is a file. A predecessor without audio, for example one filed from a cloud escalation, is sent to the local graph and fails on the server instead of being refused before the call. It is a local, free generation, so the cost is one failed attempt and a ComfyUI restart. | CMD-RunGenerationBatch rule: the item's shape fits its operation … checked before any call | Probe the clip to continue for an audio stream while resolving the item, and either refuse it with a clear ValidationError or chain it from the last frame with a logged note, like the too-long fallback. |

Verdict: ready to merge

Pass. All four scenarios are built at the queue → generate → runner seam, and their tests check each scenario's "Then": the Extend mode and the 107 frames, the cut at frame 23 with the sound from there, the logged fallback, and a cache miss when the predecessor is replaced. The cache key hashes the content of the continued clip, and guide frames combined with chaining are refused before any call. The only finding is a minor: the documented requirement that the clip to continue has a sound track is not checked before the call. I could not run the tests or the language check because Bash was denied after my first read-only command.
