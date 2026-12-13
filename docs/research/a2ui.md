---
topic: a2ui
question: "What is A2UI (format, transport, renderers, catalogs, LLM generation, limits), and how could a Claude-based agent drive it in a TypeScript product?"
created: 2026-12-13
retrieved: 2026-12-13
expires: 2027-06-13
stack: []
---

# Research: a2ui

## Question

What A2UI is, its transport, renderers, catalogs, LLM generation, limitations and comparison to MCP Apps and AG-UI,
for a possible integration into the board. One researcher run on 2026-12-13. Short expiry: the renderer packages are
0.x and move fast.

## Findings

### F1 – A2UI is a declarative, streamed JSON UI protocol; the current spec is v1.0 and the license is Apache-2.0
- **Statement:** An open-source generative UI framework: an agent-optimized protocol, native renderers and SDKs. The
  agent sends declarative JSON, not executable code. Spec v1.0 is current (updated 2026-06-08); v0.9.1 and v0.9 are
  previous, v0.8 deprecated; `specification/versions.json` is the source of truth. Google's blog (2026-11-11) calls
  1.0 the first stable version without a formal compatibility policy; the roadmap says priorities may change.
  Apache-2.0. The GitHub README showed no releases.
- **Source:** https://a2ui.org/ ; https://a2ui.org/specification/v1.0-a2ui/ ; https://a2ui.org/roadmap/ ;
  https://github.com/google/A2UI (the site links https://github.com/a2ui-project/a2ui) ;
  https://developers.googleblog.com/en/a2ui-1-0-generative-ui
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high (stability wording: medium)
- **Domain-model impact:** none

### F2 – Message format: surfaces, components, data model, JSONL, actions
- **Statement:** Agent-to-renderer messages are JSON objects with exactly one top-level key: `createSurface`,
  `updateComponents`, `updateDataModel`, `deleteSurface`, `callRendererFunction`, `agentFunctionResponse` (v1.0
  envelopes `agent_to_renderer` / `renderer_to_agent`). Data binding is JSON Pointer as `{"@path": "..."}`, relative
  inside list templates; `updateDataModel` upserts, `null` removes. Inputs bind two ways but stay local until an
  action is sent. The stream is JSONL; SSE events or WebSocket frames are allowed framings. A component `action` is an
  `event` (`name`, optional `userMessage`, `context`) sent to the agent, or a local `functionCall`. Renderer-to-agent
  messages: `action` (`name`, `surfaceId`, `sourceComponentId`, `timestamp`, `context`), `callAgentFunction`,
  `rendererFunctionResponse`, `error`; with `sendDataModel` the data model travels in transport metadata. v1.0 uses
  `@path`/`@call`, v0.9.1 `path`/`call`.
- **Source:** https://a2ui.org/specification/v1.0-a2ui/ (first 100k of 118k characters read) ;
  https://a2ui.org/concepts/catalogs/
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F3 – Transport: A2A is not required
- **Statement:** The transport must give reliable ordered delivery, framing, metadata and a return channel. Bindings
  exist for AG-UI, A2A and MCP; plain SSE, WebSockets or REST work too. An agent emits A2UI by producing the messages
  (SDK or directly) and writing them to the transport.
- **Source:** https://a2ui.org/specification/v1.0-a2ui/ ; https://github.com/google/A2UI ;
  https://a2ui.org/concepts/sdks/
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F4 – MCP integration: four documented patterns
- **Statement:** (a) A2UI inside an MCP App (`ui://` HTML bundle with an embedded renderer; actions return as
  `tools/call`); (b) an MCP App inside an A2UI surface; (c) A2UI layouts from an MCP server without an iframe, for
  hosts with native A2UI support; (d) MCP tool calls from A2UI web surfaces via `@a2ui/catalog-mcp`. Tool results
  carry an `EmbeddedResource` with `mimeType: "application/a2ui+json"` whose text is a JSON array of messages. Shared
  state between A2UI and the MCP host is planned, not available.
- **Source:** https://a2ui.org/guides/a2ui-in-mcp-apps/ ; https://a2ui.org/llms.txt ; https://a2ui.org/roadmap/
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high (a, d); medium (b, c)
- **Domain-model impact:** none

### F5 – Renderers and packages
- **Statement:** Official renderers: React, Lit, Angular, Flutter, SwiftUI, Jetpack Compose (Compose still v0.9.1).
  npm: `@a2ui/react`, `@a2ui/lit`, `@a2ui/angular`, `@a2ui/web_core`, `@a2ui/markdown-it`, `@a2ui/catalog-mcp`,
  `@a2ui/agent` (TypeScript agent SDK). `@a2ui/react` is 0.17.1 (2026-12-12) with peers react 17–19, react-dom and
  zod ^3.25.76: package versions are 0.x and change fast. Community renderers: Lynx, Svelte, Vue, Go TUI and more.
  CopilotKit's relation (AG-UI, playground) rests on Tier 3 snippets.
- **Source:** https://github.com/google/A2UI ; https://registry.npmjs.org/@a2ui/react ; https://a2ui.org/roadmap/
- **Retrieved:** 2026-12-13
- **Tier:** 2 (CopilotKit: 3)
- **Confidence:** high (CopilotKit: low)
- **Domain-model impact:** none

### F6 – Catalogs and custom components
- **Statement:** The Basic Catalog has 18 components (Row, Column, List, Card, Tabs, Modal, Divider; Text, Image,
  Icon, Video, AudioPlayer; Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput) and 14 functions. A
  custom component is a JSON Schema entry in a catalog, a renderer-side implementation, and the catalog loaded by the
  agent's generator. The renderer announces `supportedCatalogIds`; v1.0 has no fallback for an unresolved catalog. The
  agent can only use component types the renderer implements – never raw HTML, CSS or scripts. No grid component.
- **Source:** https://a2ui.org/concepts/catalogs/ ; https://a2ui.org/roadmap/
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F7 – How an LLM generates A2UI; Claude
- **Statement:** The agent SDKs (`@a2ui/agent` among them) build prompts from catalog schemas, compile and validate
  model output and feed errors back for self-correction; the app keeps model choice and conversation state. A coding
  agent skill exists (`npx skills add a2ui-project/a2ui`). Claude appears only as an MCP Apps host; no Claude Agent
  SDK or Claude Code guide was found.
- **Source:** https://a2ui.org/concepts/sdks/ ; https://a2ui.org/guides/a2ui-in-mcp-apps/ ;
  https://developers.googleblog.com/en/a2ui-1-0-generative-ui
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F8 – Comparison with MCP Apps and AG-UI
- **Statement:** a2ui.org calls MCP Apps complementary (each can embed the other) and contrasts pre-built widgets,
  A2UI composition from approved components, and sandboxed generated HTML. AG-UI is only a listed transport binding;
  positioning claims from CopilotKit are Tier 3.
- **Source:** https://a2ui.org/ ; https://a2ui.org/specification/v1.0-a2ui/
- **Retrieved:** 2026-12-13
- **Tier:** 2 / 3
- **Confidence:** medium / low
- **Domain-model impact:** none

### F9 – Known limitations
- **Statement:** `@a2ui/sandbox` and `@a2ui/catalog-vegachart` unpublished; custom components need one
  implementation per platform; no eval tooling for own catalogs; MCP Apps tooling in development; no catalog
  fallback in v1.0; v0.9 → v1.0 syntax breaks mean renderer and agent versions must match.
- **Source:** https://a2ui.org/roadmap/ ; https://github.com/google/A2UI ; https://a2ui.org/concepts/catalogs/
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

## Conflicts, caveats and gaps

- Repository location: a2ui.org links a2ui-project/a2ui; the README was read from google/A2UI.
- Pages were read through a summarizing fetch; exact JSON shapes and the AG-UI binding are unverified. `@a2ui/agent`,
  `@a2ui/lit` and `@a2ui/web_core` were not checked on npm.
- The board is build-free vanilla ES modules (ADR 0030); every official web renderer assumes a framework or a bundle.

## Open questions for the grilling

- Which spec version (v1.0) would the board and the agent target?
- Host: the board (own renderer, own transport) or an MCP host (MCP Apps iframe)?
- Transport from Claude Code to the board: CLI command plus files, SSE, or MCP tool results?
- Which custom components (shot still grid, video with timecode, audio with waveform)?
- Generator: `@a2ui/agent` or hand-written JSON from a skill?
