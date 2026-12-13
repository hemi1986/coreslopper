# Vendored A2UI 1.0 schemas

Copied unchanged from <https://github.com/a2ui-project/a2ui> at commit
`0ceb6de7831fef6e3028c7f6531ba9e9a7d0637e` (2026-12-11), under the Apache License 2.0 (`LICENSE` in this folder;
`docs/THIRD_PARTY.md`). The surface validator (`packages/core/src/surface.ts`) reads them.

| File | Upstream path |
|---|---|
| `agent_to_renderer.json` | `specification/v1_0/json/agent_to_renderer.json` |
| `common_types.json` | `specification/v1_0/json/common_types.json` |
| `catalog_definition.json` | `specification/v1_0/json/catalog_definition.json` |
| `basic_catalog.json` | `catalogs/basic/v1/catalog.json` |
| `LICENSE` | `LICENSE` |

To move to a newer commit, copy the same files again, change the commit here and in `docs/THIRD_PARTY.md`, and run
`npm test`: `tests/surface.test.ts` checks that the surface catalog's Basic Catalog components are still the
vendored ones.
