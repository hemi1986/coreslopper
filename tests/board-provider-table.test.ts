// ST-178: the board reads the provider table the server sends with the catalog (`catalog.providers`): the "free"
// labels of the model rows and the wizard's provider lists and defaults. Behaviour is the one the lists had before.
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { boardCatalog, loadModelsConfig, modelCatalog } from '@coreslopper/core';

type Catalog = ReturnType<typeof boardCatalog>;
type Model = { provider: string; id: string; label: string; operations: Record<string, unknown> };
interface ModelsModule {
  modelLabel(model: Model, operation: string, catalog: Catalog): string;
}
interface WizardModule {
  providersFor(options: unknown, group: string): string[];
  bestProvider(options: unknown): string;
  videoDefaultProvider(options: unknown): string;
}

let catalog: Catalog;
let models: ModelsModule;
let wizard: WizardModule;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', { documentElement: {}, createElement: () => ({}), addEventListener: () => undefined });
  vi.stubGlobal('window', { addEventListener: () => undefined, location: { hash: '' } });
  catalog = boardCatalog(modelCatalog(await loadModelsConfig(join(import.meta.dirname, '..'))));
  // @ts-expect-error the board's page modules are plain JS without type declarations
  models = (await import('../packages/cli/src/board/models.js')) as ModelsModule;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  wizard = (await import('../packages/cli/src/board/wizard.js')) as WizardModule;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

function model(provider: string, operation: Record<string, unknown>): Model {
  return { provider, id: 'm', label: 'Model', operations: { image_to_video: operation } };
}

describe('the board label of a model', () => {
  it('says what a provider that costs nothing per generation is, by its hosting', () => {
    expect(models.modelLabel(model('comfyui', { model: 'x' }), 'image_to_video', catalog)).toBe('Model – local – free');
    expect(models.modelLabel(model('vast', { model: 'x' }), 'image_to_video', catalog)).toBe('Model – rented GPU – free per clip');
    expect(models.modelLabel(model('mock', { model: 'x' }), 'image_to_video', catalog)).toBe('Model – mock – free');
  });

  it('shows the rent per clip of a rented model that has one', () => {
    expect(models.modelLabel(model('vast', { model: 'x', rent: { usd: 0.5, clipSeconds: 5 } }), 'image_to_video', catalog)).toBe('Model – rent ≈ $0.50 per 5 s clip');
  });

  it('shows the price of a cloud model, or that it has none', () => {
    expect(models.modelLabel(model('fal', { model: 'x', pricing: { usd: 0.1, unit: 'second' } }), 'image_to_video', catalog)).toBe('Model – $0.1/s');
    expect(models.modelLabel(model('fal', { model: 'x' }), 'image_to_video', catalog)).toBe('Model – no price');
  });
});

describe("the wizard's providers", () => {
  const options = (providers: Record<string, boolean>) => ({ models: catalog, providers });

  it('offers each group the providers of the table, mock first', () => {
    const all = options({});
    expect(wizard.providersFor(all, 'image')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela']);
    expect(wizard.providersFor(all, 'video')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast']);
    expect(wizard.providersFor(all, 'lipsync')).toEqual(['mock', 'fal', 'higgsfield', 'topview', 'comfyui', 'tela', 'vast']);
    expect(wizard.providersFor(all, 'audio')).toEqual(['mock', 'comfyui']);
  });

  it('preselects the first cloud provider with a key, and the local one for clips when it is set up', () => {
    expect(wizard.bestProvider(options({ fal: false, higgsfield: false, topview: false, comfyui: false, vast: false }))).toBe('mock');
    expect(wizard.bestProvider(options({ fal: false, higgsfield: true, topview: true, comfyui: false, vast: true }))).toBe('higgsfield');
    expect(wizard.videoDefaultProvider(options({ fal: true, comfyui: false }))).toBe('fal');
    expect(wizard.videoDefaultProvider(options({ fal: true, comfyui: true }))).toBe('comfyui');
    expect(wizard.videoDefaultProvider(options({ comfyui: false }))).toBe('mock');
  });
});
