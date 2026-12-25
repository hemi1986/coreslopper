import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { GpuNotReadyError, loadProject, type LoadedProject } from '../packages/core/src/index.ts';
import { addToQueue, loadQueue, runQueue, type QueueDeps, type QueueItemInput } from '../packages/cli/src/queue.ts';
import { BatchItemSchema, projectTarget, runBatch } from '../packages/cli/src/generate.ts';
import { createProvider, type FetchLike } from '../packages/providers/src/index.ts';

/** The queue run on the rented GPU (feature vast-gpu, ST-075). */

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const READY = { VAST_COMFYUI_URL: 'https://quiet-words.trycloudflare.com', VAST_COMFYUI_TOKEN: 'rental-token-0123456789' };

/** A copy of the demo project without media whose clips run on the vast GPU. */
async function vastProject(): Promise<LoadedProject> {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-queue-vast-'));
  temporary.push(dir);
  const root = join(dir, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
  });
  const config = join(root, 'project.yaml');
  writeFileSync(config, readFileSync(config, 'utf8').replace(/^(\s+video:) mock$/m, '$1 vast'));
  mkdirSync(join(root, 'assets', 'keyframes'), { recursive: true });
  writeFileSync(join(root, 'assets', 'keyframes', 'shot-001.png'), 'frame');
  return loadProject(root);
}

const vastClip: QueueItemInput = {
  id: 'clip:shot-001',
  out: 'assets/clips/shot-001.mp4',
  review: { shot: 'shot-001' },
  operation: 'referenceToVideo',
  role: 'video.reference_to_video',
  prompt:
    'Realistic live-action look, cool blue night light. Keep the woman from <Picture 1> exactly.\n' +
    'SHOT 1: The scene opens exactly on image 1. Static locked-off camera. She lifts her head.\n' +
    'Audio: soft room tone. Nobody speaks, mouths stay closed.',
  references: ['assets/keyframes/shot-001.png'],
  durationSeconds: 5,
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

/**
 * The rental's ComfyUI takes the prompt; then the rental is destroyed while the clip is generated (`/history`) or
 * downloaded (`/view`). Its tunnel answers Cloudflare's 530, or does not answer at all.
 */
function destroyedRental(during: '/history/' | '/view?', how: '530' | 'network'): FetchLike {
  return async (url, init) => {
    if (url.endsWith('/upload/image')) return json({ name: ((init?.body as FormData).get('image') as File).name, subfolder: 'coreslopper' });
    if (url.endsWith('/prompt')) return json({ prompt_id: 'p0000000001', number: 1, node_errors: {} });
    if (url.includes('/object_info/')) return json({});
    if (url.includes(during)) {
      if (how === '530') return new Response('error code: 1033', { status: 530 });
      throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND quiet-words.trycloudflare.com') });
    }
    if (url.includes('/history/')) {
      return json({
        p0000000001: {
          status: { status_str: 'success', completed: true },
          outputs: { '82': { images: [{ filename: 'clip.mp4', subfolder: '', type: 'output' }] } },
        },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
}

/** `generate` the way the queue runs it, on the vast provider with the given rental. */
function generateOnVast(fetchImpl: FetchLike): QueueDeps['generate'] {
  return async (project, entry) => {
    const item = BatchItemSchema.parse({ ...entry.item, id: entry.id });
    const [done] = await runBatch(projectTarget(await loadProject(project.paths.root)), [item], {
      log: false,
      providerFactory: () => createProvider('vast', { env: READY, fetchImpl }),
      cacheKey: { test: randomUUID() },
    });
    return { file: done!.result!.files[0]!, provider: done!.resolved.provider };
  };
}

const quiet: Partial<QueueDeps> = {
  check: async () => ({ verdict: 'pass', issues: [], fix_prompt: 'none' }),
  review: async () => ({ verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' }),
  lastFrame: async () => undefined,
  log: () => undefined,
};

describe('the queue run on the vast GPU', () => {
  it('ST-075: A vanished rental puts the item back and stops the run', { timeout: 60_000 }, async () => {
    for (const [during, how] of [
      ['/history/', '530'],
      ['/history/', 'network'],
      ['/view?', '530'],
      ['/view?', 'network'],
    ] as const) {
      const project = await vastProject();
      addToQueue(project, [vastClip]);

      const lines: string[] = [];
      const run = runQueue(project.paths.root, {
        deps: { ...quiet, log: (line) => void lines.push(line), generate: generateOnVast(destroyedRental(during, how)) },
      });
      await expect(run, `${how} during ${during}`).rejects.toThrow(GpuNotReadyError);
      await expect(run).rejects.toThrow('No vast GPU is ready. Rent one with gpu up or Rent GPU in the board.');

      const [entry] = loadQueue(project.paths.assets).items;
      expect(entry, `${how} during ${during}`).toMatchObject({ id: 'clip:shot-001', status: 'pending', attempt: 1, attempts: [] });
      // The cause is logged, the stop message stays the hint to rent.
      expect(lines.some((line) => line.startsWith('stop  clip:shot-001: ') && /530|fetch failed/.test(line)), lines.join('\n')).toBe(true);
    }
  });

  it('ST-075: No ComfyUI restart for the vast GPU', async () => {
    // The provider reports the rental gone, or a request to the rental fails another way (an ordinary failure).
    for (const gone of [new GpuNotReadyError(), new Error('ComfyUI 502: {"raw":"Bad Gateway"}')]) {
      const project = await vastProject();
      addToQueue(project, [vastClip]);
      let restarts = 0;
      await runQueue(project.paths.root, {
        tries: 2,
        deps: { ...quiet, restart: async () => void (restarts += 1), generate: () => Promise.reject(gone) },
      }).catch(() => undefined);
      expect(restarts, gone.message).toBe(0);
    }
  });
});
