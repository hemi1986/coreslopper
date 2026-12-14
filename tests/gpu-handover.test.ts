// ST-184: the GPU Handover between the two local providers (AGG-TelaServer). The seam is the provider wrapped with the
// handover, as the batch builds it; both servers are fakes behind one fetch, and the calls are recorded in order.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Provider, ProviderInput } from '../packages/providers/src/index.ts';
import { loadEvents } from '../packages/cli/src/production-watch.ts';
import { GpuHandover, HANDOVER_POLL_MS, HANDOVER_WAIT_MS, telaFree, withGpuHandover, type LocalProvider } from '../packages/cli/src/gpu-handover.ts';

const COMFY = 'http://127.0.0.1:8188';
const TELA = 'http://127.0.0.1:8765';
const env = { COMFYUI_URL: COMFY, TELA_URL: TELA };

interface Servers {
  comfy?: { running: number };
  tela?: { running: number; started?: boolean };
}

function world(servers: Servers) {
  const calls: string[] = [];
  let clock = 0;
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const down = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    if (url.startsWith(COMFY)) {
      if (!servers.comfy) return down();
      if (method === 'POST') calls.push(`comfyui free ${String(init?.body)}`);
      return json({ queue_running: Array(servers.comfy.running).fill(['x']), queue_pending: [] });
    }
    if (!servers.tela) return down();
    if (method === 'POST') {
      calls.push('tela free');
      return json({ ok: true });
    }
    return json({ ok: true, version: '0.5.21', jobs_in_progress: servers.tela.running, jobs_queued: 0, vram_free_mb: calls.includes('tela free') ? 15_000 : 2_600 });
  }) as typeof fetch;
  const events: string[] = [];
  const handover = new GpuHandover('/unused', {
    env,
    fetchImpl,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      // The prompt that runs on ComfyUI finishes after a minute.
      if (servers.comfy && clock >= 60_000) servers.comfy.running = 0;
    },
    record: async (detail) => void events.push(detail),
  });
  const provider = (kind: LocalProvider): Provider => {
    const generate = async (_input: ProviderInput) => {
      calls.push(`${kind} generates`);
      return { files: [] };
    };
    return withGpuHandover(
      { name: kind, generateImage: generate, editImage: generate, textToVideo: generate, imageToVideo: generate, firstLastFrameToVideo: generate, lipSync: generate },
      kind,
      handover,
    );
  };
  return { calls, events, provider, fetchImpl, clock: () => clock };
}

const input: ProviderInput = { prompt: 'a clip' } as ProviderInput;

describe('GPU handover', () => {
  it('ST-184: ComfyUI frees its GPU memory before a generation on tela', async () => {
    const w = world({ comfy: { running: 0 }, tela: { running: 0 } });
    await w.provider('tela').imageToVideo(input);
    expect(w.calls).toEqual(['comfyui free {"unload_models":true,"free_memory":true}', 'tela generates']);
    expect(w.events).toEqual(['comfyui, handover']);
  });

  it('ST-184: Tela frees its GPU memory before a generation on comfyui', async () => {
    const servers: Servers = { comfy: { running: 0 }, tela: { running: 0 } };
    const w = world(servers);
    await w.provider('comfyui').generateImage(input);
    expect(w.calls).toEqual(['tela free', 'comfyui generates']);
    // Freeing stops nothing: the server is still there and was never asked to stop.
    expect(servers.tela).toBeDefined();
    expect(w.calls.some((call) => call.includes('stop'))).toBe(false);
  });

  it('ST-184: A server that does not answer is skipped', async () => {
    const servers: Servers = { comfy: { running: 0 } };
    const w = world(servers);
    await w.provider('comfyui').generateImage(input);
    expect(servers.tela).toBeUndefined();
    expect(w.calls).toEqual(['comfyui generates']);
    expect(w.events).toEqual([]);
  });

  it('ST-184: The handover waits while the other provider generates', async () => {
    const w = world({ comfy: { running: 1 }, tela: { running: 0 } });
    await w.provider('tela').imageToVideo(input);
    expect(w.clock()).toBe(60_000);
    expect(w.calls).toEqual(['comfyui free {"unload_models":true,"free_memory":true}', 'tela generates']);
  });

  it('fails the item when the other provider is still generating after 30 minutes', async () => {
    const w = world({ comfy: { running: 1 }, tela: { running: 1 } });
    await expect(w.provider('comfyui').generateImage(input)).rejects.toThrow('Tela was still generating after 30 minutes');
    expect(w.clock()).toBe(HANDOVER_WAIT_MS);
    expect(w.clock() % HANDOVER_POLL_MS).toBe(0);
    expect(w.calls).toEqual([]);
  });

  it('a Tela setting the handover does not use never fails a ComfyUI generation', async () => {
    const w = world({ comfy: { running: 0 }, tela: { running: 0 } });
    const handover = new GpuHandover('/unused', { env: { ...env, TELA_VRAM_BUDGET: 'lots', TELA_MODELS: 'relative' }, fetchImpl: w.fetchImpl, record: async () => undefined });
    await handover.before('comfyui');
    expect(w.calls).toEqual(['tela free']);
  });

  it('looks again for the other server on the next generation when it was not running', async () => {
    const servers: Servers = { comfy: { running: 0 } };
    const w = world(servers);
    await w.provider('comfyui').generateImage(input);
    servers.tela = { running: 0 };
    await w.provider('comfyui').generateImage(input);
    expect(w.calls).toEqual(['comfyui generates', 'tela free', 'comfyui generates']);
  });

  it('hands over once per stretch on one provider, and again when the batch switches', async () => {
    const w = world({ comfy: { running: 0 }, tela: { running: 0 } });
    await w.provider('tela').imageToVideo(input);
    await w.provider('tela').imageToVideo(input);
    await w.provider('comfyui').generateImage(input);
    expect(w.calls).toEqual(['comfyui free {"unload_models":true,"free_memory":true}', 'tela generates', 'tela generates', 'tela free', 'comfyui generates']);
  });
});

describe('tela free', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'tela-free-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('frees on request, reports the free memory before and after, and records the event', async () => {
    const w = world({ tela: { running: 0 } });
    const lines: string[] = [];
    const result = await telaFree(root, { env, fetchImpl: w.fetchImpl, log: (line) => lines.push(line) });
    expect(w.calls).toEqual(['tela free']);
    expect(result).toEqual({ url: TELA, freeMbBefore: 2_600, freeMbAfter: 15_000 });
    expect(lines).toEqual(['Tela freed its GPU memory: 2.5 GB free before, 14.6 GB after. It keeps running and loads its model again with the next generation.']);
    expect(await loadEvents(root)).toEqual([expect.objectContaining({ kind: 'gpu-memory-freed', detail: 'tela, request' })]);
  });

  it('says when no Tela server answers', async () => {
    const w = world({});
    await expect(telaFree(root, { env, fetchImpl: w.fetchImpl, log: () => undefined })).rejects.toThrow(`No Tela server answers at ${TELA}; there is nothing to free.`);
  });
});
