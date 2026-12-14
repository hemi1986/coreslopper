import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MODEL_GROUP_OPERATIONS,
  MODEL_OPERATIONS,
  catalogProviders,
  defaultModelAt,
  groupOfOperation,
  loadModelsConfig,
  modelCatalog,
  providersFor,
  resolveOperation,
  type ModelOperation,
  type ProviderKind,
} from '@coreslopper/core';
import { inspectWorkflow, parseWorkflow, type Operation } from '../packages/providers/src/index.ts';

// ADR 0062: every ComfyUI model of the catalog names a workflow that ships in comfyui/workflows/ (vast: comfyui/vast/)
// and fits the operation it is listed for; every shipped workflow is in the catalog; and every provider and
// operation resolves to something that runs.

const ROOT = join(__dirname, '..');
const WORKFLOWS = join(ROOT, 'comfyui', 'workflows');
const VAST = join(ROOT, 'comfyui', 'vast');

/** The operations only tela runs (ADR 0071): no ComfyUI or vast workflow, no local default to fall back to. */
const TELA_ONLY = ['video_edit', 'video_extension', 'video_dub'] as const;
type TelaOnly = (typeof TELA_ONLY)[number];

/** The generation operation a catalog operation sends to the adapter. */
const GENERATION: Record<Exclude<ModelOperation, TelaOnly>, Operation> = {
  text_to_image: 'generateImage',
  image_edit: 'editImage',
  character_sheet: 'editImage',
  background_removal: 'editImage',
  text_to_video: 'textToVideo',
  image_to_video: 'imageToVideo',
  first_last_frame: 'firstLastFrameToVideo',
  reference_to_video: 'referenceToVideo',
  video_upscale: 'upscaleVideo',
  lipsync: 'lipSync',
  voice: 'generateAudio',
  voice_design: 'generateAudio',
  sfx: 'generateAudio',
  music: 'generateAudio',
};

const catalog = modelCatalog(await loadModelsConfig(ROOT));
const local = catalog.models.filter((model) => model.provider === 'comfyui' || model.provider === 'vast');
const entries = local.flatMap((model) =>
  (Object.entries(model.operations) as [ModelOperation, { model: string }][]).map(([operation, entry]) => ({
    provider: model.provider,
    id: model.id,
    operation,
    workflow: entry.model,
  })),
);

describe('the model catalog and the shipped workflows (ADR 0062)', () => {
  it.each(entries)('$provider/$id: $operation runs workflow $workflow, which exists and fits', ({ provider, operation, workflow }) => {
    const path = join(provider === 'vast' ? VAST : WORKFLOWS, `${workflow}.json`);
    expect(existsSync(path), `${path} is missing`).toBe(true);
    const inspection = inspectWorkflow(parseWorkflow(readFileSync(path, 'utf8'), workflow));
    expect(inspection.operations).toContain(GENERATION[operation as Exclude<ModelOperation, TelaOnly>]);
  });

  it('every shipped workflow is named by a catalog model', () => {
    const named = new Set(entries.filter((entry) => entry.provider === 'comfyui').map((entry) => entry.workflow));
    const shipped = readdirSync(WORKFLOWS).filter((file) => file.endsWith('.json')).map((file) => file.replace(/\.json$/, ''));
    expect(shipped.filter((name) => !named.has(name))).toEqual([]);
    expect(shipped.length).toBeGreaterThanOrEqual(23);
  });

  it('every operation has a local default, so a provider that lacks it still runs – but the tela-only ones', () => {
    for (const operation of MODEL_OPERATIONS) {
      const local = defaultModelAt(catalog, 'comfyui', operation)?.operations[operation];
      if ((TELA_ONLY as readonly string[]).includes(operation)) expect(local, operation).toBeUndefined();
      else expect(local, operation).toBeDefined();
    }
    expect(TELA_ONLY.map((operation) => providersFor(catalog, operation))).toEqual([['tela'], ['tela'], ['tela']]);
  });

  it('every provider and operation resolves to a model that does it', () => {
    for (const provider of [...catalogProviders(catalog)] as ProviderKind[]) {
      for (const operation of MODEL_OPERATIONS) {
        const group = groupOfOperation(operation);
        // vast rents clips and lip-sync only; its project still picks image and audio elsewhere.
        if (provider === 'vast' && group !== 'video' && group !== 'lipsync') continue;
        // tela runs images, clips, and lip-sync; audio, character sheets, and cutouts fall back to comfyui.
        if (provider === 'tela' && group === 'audio') continue;
        // A tela-only operation has nothing to fall back to: it resolves only at tela.
        if ((TELA_ONLY as readonly string[]).includes(operation) && provider !== 'tela') continue;
        const providers = { image: 'comfyui', video: 'comfyui', lipsync: 'comfyui', audio: 'comfyui', [group]: provider } as never;
        const resolution = resolveOperation(catalog, { operation, config: { providers } });
        expect(resolution.entry, `${provider}/${operation}`).toBeDefined();
        expect(resolution.model.operations[operation]).toBe(resolution.entry);
        expect([provider, 'comfyui']).toContain(resolution.provider);
        if ((TELA_ONLY as readonly string[]).includes(operation)) expect(resolution.provider).toBe('tela');
      }
    }
  });

  it('a group model hands an operation it lacks to its provider default, else to the local one', () => {
    const config = {
      providers: { image: 'fal', video: 'fal', lipsync: 'fal', audio: 'comfyui' },
      model_choice: { image: { provider: 'fal', model: 'flux-2-dev' }, video: { provider: 'fal', model: 'kling-4-flash' } },
    } as never;
    expect(resolveOperation(catalog, { operation: 'text_to_image', config }).model.id).toBe('flux-2-dev');
    // FLUX.2 [dev] has no edit: fal's default edit model.
    expect(resolveOperation(catalog, { operation: 'image_edit', config }).model.id).toBe('flux-2-pro');
    // fal has no first/last-frame model: the local default.
    const flf = resolveOperation(catalog, { operation: 'first_last_frame', config });
    expect([flf.provider, flf.model.id, flf.source]).toEqual(['comfyui', 'minimax-h3-pika', 'local']);
  });

  it('each group lists its operations once, and only providers that offer one', () => {
    expect(Object.values(MODEL_GROUP_OPERATIONS).flat().sort()).toEqual([...MODEL_OPERATIONS].sort());
    expect(providersFor(catalog, 'lipsync')).toEqual(expect.arrayContaining(['fal', 'higgsfield', 'topview', 'comfyui', 'vast']));
    expect(providersFor(catalog, 'music')).toEqual(['comfyui', 'mock']);
  });
});
