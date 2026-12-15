// ST-202: the board offers the tela provider and its models: the wizard's provider label, the model rows' "not
// installed" note and install hint, the notes and licences of a tela model, and the production events of the server.
import { join } from 'node:path';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { boardCatalog, loadModelsConfig, modelCatalog } from '@coreslopper/core';
import { boardModels } from '../packages/cli/src/tela-status.ts';

type Catalog = ReturnType<typeof boardCatalog>;
type Model = Catalog['models'][number];
interface ModelsModule {
  modelLabel(model: Model, operation: string, catalog: Catalog): string;
  modelDetail(model: Model, operation: string, catalog: Catalog): string[];
  groupModels(catalog: Catalog, group: string, provider: string): Model[];
  operationRows: unknown;
}
interface ProductionModule {
  eventWords(event: { kind: string; detail?: string }): string;
}

const ROOT = join(import.meta.dirname, '..');
let models: ModelsModule;
let production: ProductionModule;
let empty: string;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', { documentElement: {}, createElement: () => ({}), addEventListener: () => undefined });
  vi.stubGlobal('window', { addEventListener: () => undefined, location: { hash: '' } });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  models = (await import('../packages/cli/src/board/models.js')) as ModelsModule;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  production = (await import('../packages/cli/src/board/production.js')) as ProductionModule;
  // A workspace without a model folder: no tela set is installed.
  empty = await mkdtemp(join(tmpdir(), 'board-tela-'));
  await mkdir(join(empty, 'config'), { recursive: true });
  for (const file of ['models.yaml', 'tela-models.yaml']) await writeFile(join(empty, 'config', file), await (await import('node:fs/promises')).readFile(join(ROOT, 'config', file)));
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await rm(empty, { recursive: true, force: true });
});

describe('the board offers the tela provider (ST-202)', () => {
  it('ST-202: A workspace without Tela shows its models as not installed, with the install command', async () => {
    const catalog = await boardModels(empty, { TELA_MODELS: join(empty, 'no-models') });
    const tela = models.groupModels(catalog, 'video', 'tela');
    expect(tela.length).toBeGreaterThan(0);
    const first = tela[0]!;
    expect(models.modelLabel(first, 'text_to_video', catalog)).toBe(`${first.label} – local – free · not installed`);
    const detail = models.modelDetail(first, 'text_to_video', catalog);
    expect(detail[0]).toMatch(/^free · local GPU/);
    expect(detail.at(-1)).toMatch(/^Not installed – install with: npm run cli -- tela install \S+/);
  });

  it('ST-202: A model of another provider has no tela hint, and a catalog without sets marks nothing', async () => {
    const plain = boardCatalog(modelCatalog(await loadModelsConfig(ROOT)));
    const comfy = plain.models.find((model) => model.provider === 'comfyui')!;
    expect(models.modelDetail(comfy, Object.keys(comfy.operations)[0]!, plain)).toEqual([]);
    const tela = plain.models.find((model) => model.provider === 'tela')!;
    expect(models.modelLabel(tela, Object.keys(tela.operations)[0]!, plain)).not.toContain('not installed');
  });

  it('ST-202: The new clip operations are offered under their tela models', async () => {
    const catalog = await boardModels(empty, { TELA_MODELS: join(empty, 'no-models') });
    for (const operation of ['video_edit', 'video_extension', 'video_dub']) {
      expect(catalog.models.some((model) => model.provider === 'tela' && model.operations[operation as 'video_edit']), operation).toBe(true);
    }
  });

  it('ST-202: The production events of the server are worded', () => {
    expect(production.eventWords({ kind: 'tela-started', detail: '12gb · ready after 13 min' })).toBe('started · 12gb · ready after 13 min');
    expect(production.eventWords({ kind: 'tela-stopped' })).toBe('stopped');
    expect(production.eventWords({ kind: 'gpu-memory-freed', detail: 'comfyui · handover' })).toBe('memory freed: comfyui · handover');
  });
});
