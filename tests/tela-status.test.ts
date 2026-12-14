// ST-201: `tela status` and doctor's Tela group say whether the tela provider can run (RM-TelaStatus, RM-ModelSets).
// A fake Tela server behind fetch, a temp workspace with the real catalog, a temp Tela model folder.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { TELA_MINIMUM_VERSION, type TelaModelsConfig } from '../packages/core/src/index.ts';
import { formatTelaStatus, telaChecks, telaStatus, type TelaCheckDeps } from '../packages/cli/src/tela-status.ts';

const repo = join(import.meta.dirname, '..');
const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function workspace(projects: Record<string, string> = {}) {
  const base = await mkdtemp(join(tmpdir(), 'tela-status-'));
  temps.push(base);
  const root = join(base, 'workspace');
  const models = join(base, 'models');
  await mkdir(join(root, 'config'), { recursive: true });
  await mkdir(models, { recursive: true });
  for (const file of ['models.yaml', 'tela-models.yaml']) await cp(join(repo, 'config', file), join(root, 'config', file));
  for (const [slug, providers] of Object.entries(projects)) {
    await mkdir(join(root, 'projects', slug), { recursive: true });
    await writeFile(join(root, 'projects', slug, 'project.yaml'), `providers:\n${providers}`);
  }
  const env = { TELA_MODELS: models, TELA_URL: 'http://127.0.0.1:8765', TELA_VRAM_BUDGET: 'auto', HOME: base };
  const sets = (parse(await readFile(join(root, 'config', 'tela-models.yaml'), 'utf8')) as TelaModelsConfig).sets;
  return { root, models, env, sets };
}

/** Installs every file of a set into the model folder, at its size (sparse: only the size counts). */
async function install(models: string, sets: TelaModelsConfig['sets'], name: string) {
  for (const file of sets[name]!.files) {
    const target = join(models, file.folder, file.path.split('/').at(-1)!);
    await mkdir(join(target, '..'), { recursive: true });
    const handle = await (await import('node:fs/promises')).open(target, 'w');
    await handle.truncate(file.size);
    await handle.close();
  }
}

function server(answers: boolean, version = TELA_MINIMUM_VERSION) {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    if (!answers) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    if (url.endsWith('/v1/models')) return new Response(JSON.stringify({ data: [{ id: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors' }] }));
    return new Response(JSON.stringify({ ok: true, ready: true, version, jobs_in_progress: 1, jobs_queued: 2, vram_free_mb: 3_072, vram_total_mb: 16_302 }));
  }) as typeof fetch;
}

const deps = (overrides: Partial<TelaCheckDeps> = {}): TelaCheckDeps => ({
  fetchImpl: server(false),
  isAlive: () => false,
  isTelaProcess: async () => true,
  findBinary: () => '/fake/tela',
  runVersion: async () => `tela ${TELA_MINIMUM_VERSION}`,
  readGpuMemory: async () => 16_302,
  hfPresent: async () => true,
  ...overrides,
});

describe('tela status', () => {
  it('without a server: says how to start one, and still reads the model sets', async () => {
    const { root, env } = await workspace();
    const status = await telaStatus(root, env, deps());
    expect(status).toMatchObject({ url: 'http://127.0.0.1:8765', reachable: false, managed: false, neededVersion: TELA_MINIMUM_VERSION });
    expect(formatTelaStatus(status)[0]).toBe('No Tela server at http://127.0.0.1:8765. Start it with: npm run cli -- tela start');
    const h3 = status.sets.find((set) => set.set === 'minimax-h3')!;
    expect(h3).toMatchObject({ installed: false, present: [], gated: false });
    expect(h3.neededBy.length).toBeGreaterThan(0);
    expect(status.sets.find((set) => set.set === 'ideogram-4.6')).toMatchObject({ gated: true, gatedSources: ['ideogram-ai/Ideogram-4.6-dev-Comfy'] });
  });

  it('with a server: version, readiness, generations, GPU memory, checkpoints, and whether the workspace started it', async () => {
    const { root, env } = await workspace();
    const status = await telaStatus(root, env, deps({ fetchImpl: server(true) }));
    expect(status).toMatchObject({
      reachable: true,
      managed: false,
      version: TELA_MINIMUM_VERSION,
      ready: true,
      running: 1,
      waiting: 2,
      vramFreeMb: 3_072,
      vramTotalMb: 16_302,
      checkpoints: ['minimax_h3_ref2va_pruned_int8_convrot.safetensors'],
    });
    const lines = formatTelaStatus(status);
    expect(lines[0]).toBe('Tela at http://127.0.0.1:8765: ready, not started by this workspace');
    expect(lines).toContain('Generations: 1 running, 2 waiting');
    expect(lines).toContain('GPU memory: 3.0 GB free of 15.9 GB');
  });
});

describe("doctor's Tela group", () => {
  it('is not there in a workspace that never names tela and has no Tela installed', async () => {
    const { root, env } = await workspace({ local: '  image: comfyui\n  video: comfyui\n' });
    expect(await telaChecks(root, env, deps({ findBinary: () => undefined }))).toEqual([]);
  });

  it('names a missing set of a model a project uses, with the command, as a failure', async () => {
    const { root, env } = await workspace({ clips: '  image: comfyui\n  video: tela\n' });
    const checks = await telaChecks(root, env, deps());
    const ids = checks.map((check) => check.id);
    expect(ids.slice(0, 4)).toEqual(['tela', 'tela-version', 'tela-vram-budget', 'tela-server']);
    expect(checks.find((check) => check.id === 'tela-vram-budget')!.detail).toBe('GPU memory budget 12gb (auto, 16 GB GPU)');
    expect(checks.find((check) => check.id === 'tela-server')).toMatchObject({ ok: false, required: false });
    expect(checks.find((check) => check.id === 'tela-server')!.detail).toContain('only needed when a provider is tela');
    const set = checks.find((check) => check.id === 'tela-set-minimax-h3')!;
    expect(set).toMatchObject({ ok: false, required: true });
    expect(set.detail).toContain('Run: npm run cli -- tela install minimax-h3.');
    expect(set.detail).toContain('diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors');
    expect(checks.find((check) => check.id === 'tela-hf')).toMatchObject({ ok: true, required: false });
  });

  it('an installed set is fine, and a missing hf is named with its install hint', async () => {
    const { root, env, models, sets } = await workspace({ clips: '  image: comfyui\n  video: tela\n' });
    await install(models, sets, 'minimax-h3');
    const checks = await telaChecks(root, env, deps({ hfPresent: async () => false }));
    expect(checks.find((check) => check.id === 'tela-set-minimax-h3')).toMatchObject({ ok: true });
    expect(checks.find((check) => check.id === 'tela-hf')).toMatchObject({ ok: false, required: false, detail: 'missing: tela install needs it. Install it with: pip install -U huggingface_hub' });
  });

  it('gives the login hint for a missing gated set', async () => {
    const { root, env } = await workspace({ posters: '  image: tela\n  video: comfyui\n' });
    const checks = await telaChecks(root, env, deps());
    const gated = checks.find((check) => check.id === 'tela-set-ideogram-4.6');
    expect(gated).toMatchObject({ ok: false, required: true });
    expect(gated!.detail).toContain('Log in first: hf auth login, and accept the licence at https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy.');
  });

  it('fails a too-old Tela with the update hint, and a missing binary while a project uses tela', async () => {
    const { root, env } = await workspace({ clips: '  image: comfyui\n  video: tela\n' });
    const old = await telaChecks(root, env, deps({ runVersion: async () => 'tela 0.5.20' }));
    expect(old.find((check) => check.id === 'tela-version')).toMatchObject({
      ok: false,
      required: true,
      detail: `Tela 0.5.20 is too old; coreslopper needs ${TELA_MINIMUM_VERSION} or later. Update Tela with its installer, then run tela start again.`,
    });
    const missing = await telaChecks(root, env, deps({ findBinary: () => undefined }));
    expect(missing[0]).toMatchObject({ id: 'tela', ok: false, required: true });
  });

  it('shows the group with Tela installed even when no project uses it, without set lines', async () => {
    const { root, env } = await workspace({ local: '  image: comfyui\n  video: comfyui\n' });
    const checks = await telaChecks(root, env, deps({ fetchImpl: server(true) }));
    expect(checks.map((check) => check.id)).toEqual(['tela', 'tela-version', 'tela-vram-budget', 'tela-server']);
    expect(checks.every((check) => !check.required || check.ok)).toBe(true);
  });
});
