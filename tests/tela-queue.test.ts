// ST-197: the queue run with a tela item. The seam is `runQueue` with the real batch runner behind `generate`, the Tela
// server as a fake behind fetch (tests/helpers/fake-tela.ts), and the review answered by a stub.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError, loadProject, type LoadedProject } from '../packages/core/src/index.ts';
import { addToQueue, loadQueue, queueBatchItem, QueueStopped, runQueue, type QueueDeps, type QueueItemInput } from '../packages/cli/src/queue.ts';
import { freeTelaAfterFailure } from '../packages/cli/src/gpu-handover.ts';
import { eventsPath } from '../packages/cli/src/production-watch.ts';
import { projectTarget, runBatch } from '../packages/cli/src/generate.ts';
import { TELA_URL, fakeTela, modelFolder, png, telaOptions, type FakeTela } from './helpers/fake-tela.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A copy of the demo project without media whose clips run on tela, with the keyframe of shot-001. */
async function project(): Promise<LoadedProject> {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-queue-tela-'));
  temporary.push(dir);
  const root = join(dir, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
  });
  mkdirSync(join(root, 'assets', 'keyframes'), { recursive: true });
  writeFileSync(join(root, 'assets', 'keyframes', 'shot-001.png'), png(1920, 1080));
  const config = join(root, 'project.yaml');
  writeFileSync(config, `${readFileSync(config, 'utf8').trimEnd()}\nmodel_choice:\n  video: { provider: tela, model: minimax-h3 }\n`);
  return loadProject(root);
}

/** A clip on tela without a review: a generated attempt is filed and passes. */
const telaClip: QueueItemInput = {
  id: 'clip:shot-001',
  out: 'assets/clips/shot-001.mp4',
  operation: 'imageToVideo',
  role: 'video.image_to_video',
  prompt: 'She turns to the window.',
  references: ['assets/keyframes/shot-001.png'],
  durationSeconds: 4,
};

/** `generate` the way the queue runs it, on the tela provider against the fake. */
function generateOnTela(fake: FakeTela, env: Record<string, string> = {}, pollMs = 0): QueueDeps['generate'] {
  const options = telaOptions(fake, modelFolder(['minimax-h3']), env, { pollMs });
  return async (target, entry, signal) => {
    const [done] = await runBatch(projectTarget(await loadProject(target.paths.root)), [queueBatchItem(entry)], {
      ...options,
      tela: { ...options.tela, ...(signal ? { signal } : {}) },
    });
    return { file: done!.result!.files[0]!, provider: done!.resolved.provider };
  };
}

function deps(fake: FakeTela, lines: string[], extra: Partial<QueueDeps> = {}): Partial<QueueDeps> {
  return {
    review: async () => ({ verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' }),
    lastFrame: async () => undefined,
    freeTela: async () => void (await fake.fetchImpl(`${TELA_URL}/free`, { method: 'POST' })),
    log: (line) => void lines.push(line),
    generate: generateOnTela(fake),
    ...extra,
  };
}

describe('the queue run with a tela item', () => {
  it('ST-197: A failed tela item succeeds on the retry after a free', async () => {
    const fake = fakeTela({ failJobs: ['CUDA out of memory. Tried to allocate 2.00 GiB'] });
    const target = await project();
    addToQueue(target, [telaClip]);
    const lines: string[] = [];
    const workspace = mkdtempSync(join(tmpdir(), 'coreslopper-queue-tela-ws-'));
    temporary.push(workspace);
    const freeTela = () => freeTelaAfterFailure(workspace, { env: { TELA_URL }, fetchImpl: fake.fetchImpl });

    const result = await runQueue(target.paths.root, { deps: deps(fake, lines, { freeTela }) });

    const jobs = fake.calls.filter((call) => call === 'POST /v1/videos' || call === 'POST /free');
    expect(jobs).toEqual(['POST /v1/videos', 'POST /free', 'POST /v1/videos']);
    expect(result.passed).toEqual(['clip:shot-001']);
    const [entry] = loadQueue(target.paths.assets).items;
    expect(entry).toMatchObject({ status: 'passed', attempt: 1 });
    expect(entry!.attempts).toEqual([expect.objectContaining({ n: 1, provider: 'tela' })]);
    expect(lines.join('\n')).toContain('CUDA out of memory');
    // The free is recorded as EVT-GpuMemoryFreed for tela status and the board.
    expect(readFileSync(eventsPath(workspace), 'utf8')).toContain('"kind":"gpu-memory-freed","detail":"tela, failed generation"');
  });

  it('ST-197: The second failure is the item\'s failed attempt and restarts nothing', async () => {
    const fake = fakeTela({ failJobs: ['CUDA out of memory (first)', 'CUDA out of memory (second)'] });
    const target = await project();
    addToQueue(target, [telaClip]);
    let restarts = 0;

    const result = await runQueue(target.paths.root, {
      deps: deps(fake, [], { restart: async () => void (restarts += 1) }),
    });

    expect(result.errors).toEqual(['clip:shot-001']);
    const [entry] = loadQueue(target.paths.assets).items;
    expect(entry).toMatchObject({ status: 'error', attempt: 1, attempts: [] });
    expect(entry!.error).toContain('Tela failed the clip: CUDA out of memory (second)');
    expect(restarts).toBe(0);
    expect(fake.calls.filter((call) => call === 'POST /free')).toHaveLength(1);
  });

  it('ST-197: An unreachable Tela puts the item back and stops the run', async () => {
    const fake = fakeTela({ down: true });
    const target = await project();
    addToQueue(target, [telaClip]);
    const remote = 'http://192.168.7.20:8765';

    const run = runQueue(target.paths.root, { deps: deps(fake, [], { generate: generateOnTela(fake, { TELA_URL: remote }) }) });

    await expect(run).rejects.toThrow(ConfigError);
    await expect(run).rejects.toThrow(`Tela does not answer at ${remote}. Run: npm run cli -- tela start`);
    const [entry] = loadQueue(target.paths.assets).items;
    expect(entry).toMatchObject({ status: 'pending', attempt: 1, attempts: [] });
    expect(fake.spawned).toEqual([]);
  });

  it('ST-197: A Tela that is too old stops the run with the update hint', async () => {
    const fake = fakeTela({ version: '0.5.19' });
    const target = await project();
    addToQueue(target, [telaClip]);

    const run = runQueue(target.paths.root, { deps: deps(fake, []) });

    await expect(run).rejects.toThrow('Tela 0.5.19 is too old; coreslopper needs 0.5.21 or later. Update Tela with its installer');
    const [entry] = loadQueue(target.paths.assets).items;
    expect(entry).toMatchObject({ status: 'pending', attempt: 1, attempts: [] });
    expect(fake.videos).toEqual([]);
  });

  it('A stopped queue run deletes its tela job and leaves the item pending', async () => {
    const fake = fakeTela({ hang: true });
    const target = await project();
    addToQueue(target, [telaClip]);
    const stop = new AbortController();
    const generate = generateOnTela(fake, {}, 5);

    const run = runQueue(target.paths.root, {
      signal: stop.signal,
      deps: deps(fake, [], {
        generate: (project, entry, signal) => {
          setTimeout(() => stop.abort(), 100);
          return generate(project, entry, signal);
        },
      }),
    });

    await expect(run).rejects.toThrow(QueueStopped);
    expect(fake.calls).toContain('DELETE /v1/videos/vid_1');
    expect(fake.calls.filter((call) => call === 'POST /v1/videos')).toHaveLength(1);
    const [entry] = loadQueue(target.paths.assets).items;
    expect(entry).toMatchObject({ status: 'pending', attempt: 1, attempts: [] });
  });

  it('A queue run that gives up on a tela job deletes it on the server', async () => {
    const fake = fakeTela({ hang: true });
    const target = await project();
    addToQueue(target, [telaClip]);

    const result = await runQueue(target.paths.root, {
      tries: 1,
      telaTimeoutSeconds: 0.2,
      deps: deps(fake, [], { generate: generateOnTela(fake, {}, 5) }),
    });

    expect(result.errors).toEqual(['clip:shot-001']);
    expect(fake.calls).toContain('DELETE /v1/videos/vid_1');
    // After the delete the adapter waited for an idle server before the run went on.
    expect(fake.calls.lastIndexOf('GET /health')).toBeGreaterThan(fake.calls.indexOf('DELETE /v1/videos/vid_1'));
  });
});
