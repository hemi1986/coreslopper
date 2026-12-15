// ST-185: the tela provider generates MiniMax H3 clips. The seam is `runBatch` with the Tela server as a fake behind
// fetch, a Tela model folder of sparse files, and the processes of a managed start as fakes.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { telaFrames, telaServerPaths } from '@coreslopper/core';
import { BatchSchema, runBatch } from '../packages/cli/src/generate.ts';
import { telaRunOrder } from '../packages/cli/src/tela-generation.ts';
import { GpuHandover } from '../packages/cli/src/gpu-handover.ts';
import { TELA_URL, fakeTela, manifest, modelFolder, png, projectFile, telaOptions, telaProject } from './helpers/fake-tela.ts';

const FL2VA = 'minimax_h3_fl2va_pruned_int8_convrot.safetensors';
const REF2VA = 'minimax_h3_ref2va_pruned_int8_convrot.safetensors';

describe('the tela provider generates MiniMax H3 clips', () => {
  it('ST-185: An image-to-video clip runs on Tela at no cost', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1080));
    const batch = BatchSchema.parse([
      { operation: 'imageToVideo', role: 'video.image_to_video', prompt: 'She turns to the window.', references: [keyframe], durationSeconds: 4, out: 'assets/clips/shot-001.mp4' },
    ]);
    const [result] = await runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])));

    expect(fake.videos).toHaveLength(1);
    const body = fake.videos[0]!;
    expect(body).toMatchObject({ model: FL2VA, frames: 107, prompt: 'She turns to the window.' });
    // 24 fps is Tela's own rate; the frames are the length rounded up to 17k+5.
    expect(telaFrames(4)).toBe(107);
    expect(String(body.first_frame)).toBe(`data:image/png;base64,${readFileSync(join(project.paths.root, keyframe)).toString('base64')}`);
    expect(JSON.stringify(body)).not.toContain(project.paths.root);
    expect(body).not.toHaveProperty('lora');
    expect(body).not.toHaveProperty('text_encoder');
    expect(existsSync(join(project.paths.root, 'assets/clips/shot-001.mp4'))).toBe(true);
    expect(result!.out).toBe(join(project.paths.root, 'assets/clips/shot-001.mp4'));
    expect(manifest(project).at(-1)).toMatchObject({ provider: 'tela', model: FL2VA, costUsd: 0, status: 'ok' });
    expect(project.state.budget.spentUsd).toBe(1.25);
    // The server's copy is deleted once the clip is fetched.
    expect(fake.calls).toContain('DELETE /v1/videos/vid_1');
  });

  it('ST-185: A missing model file fails the batch with the install command', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1080));
    const batch = BatchSchema.parse([{ operation: 'imageToVideo', role: 'video.image_to_video', prompt: 'A clip.', references: [keyframe], durationSeconds: 4 }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'], [FL2VA])))).rejects.toThrow(
      `The model set "minimax-h3" is not installed: ${FL2VA} is missing. Run: npm run cli -- tela install minimax-h3`,
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-185: A generation starts the Tela server when none runs', async () => {
    const fake = fakeTela({ down: true });
    const project = telaProject({ video: 'tela/minimax-h3' });
    const options = telaOptions(fake, modelFolder(['minimax-h3']));
    const batch = BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', prompt: 'Rain on a window.', durationSeconds: 3 }]);
    await runBatch(project, batch, options);

    expect(fake.spawned).toHaveLength(1);
    const args = fake.spawned[0]!.args;
    expect(args.slice(args.indexOf('--checkpoint'), args.indexOf('--checkpoint') + 2)).toEqual(['--checkpoint', FL2VA]);
    expect(args).toContain('--lora');
    expect(args.slice(args.indexOf('--vram-budget'))).toEqual(['--vram-budget', '12gb']);
    const record = JSON.parse(readFileSync(telaServerPaths(options.tela!.root!).record, 'utf8')) as { startedFor: string; start: { checkpoint: string } };
    expect(record).toMatchObject({ startedFor: 'generation', start: { checkpoint: FL2VA } });
    expect(fake.videos).toHaveLength(1);
    expect(fake.videos[0]).toMatchObject({ frames: 73 });
  });

  it('A batch waits for a Tela that answers but still loads its models', async () => {
    const fake = fakeTela({ loading: 3 });
    const project = telaProject({ video: 'tela/minimax-h3' });
    const batch = BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', prompt: 'Rain on a window.', durationSeconds: 3 }]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])));

    expect(fake.calls.filter((call) => call === 'GET /readyz').length).toBeGreaterThanOrEqual(4);
    expect(fake.videos).toHaveLength(1);
    expect(fake.spawned).toEqual([]);
  });

  it('The first job of a batch waits until the server shows no job of anyone else', async () => {
    const fake = fakeTela({ busy: 3 });
    const project = telaProject({ video: 'tela/minimax-h3' });
    const batch = BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', prompt: 'Rain on a window.', durationSeconds: 3 }]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])));

    const healths = fake.calls.map((call, index) => (call === 'GET /health' ? index : -1)).filter((index) => index >= 0);
    // Three busy answers (the start's probe takes the first), then the idle one; only then the job.
    expect(healths).toHaveLength(4);
    expect(fake.calls.indexOf('POST /v1/videos')).toBeGreaterThan(healths[3]!);
  });

  it('ComfyUI frees its GPU memory before the Tela server starts', async () => {
    const fake = fakeTela({ down: true });
    const events: string[] = [];
    const comfyUrl = 'http://127.0.0.1:8188';
    const handoverFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(comfyUrl)) {
        if (url.endsWith('/free')) events.push('comfyui frees');
        return new Response(JSON.stringify({ queue_running: [], queue_pending: [] }), { status: 200 });
      }
      return fake.fetchImpl(url, init);
    }) as typeof fetch;
    const startDeps = fake.startDeps();
    const spawnServer = startDeps.spawnServer!;
    startDeps.spawnServer = (launch) => {
      events.push('tela starts');
      return spawnServer(launch);
    };
    const project = telaProject({ video: 'tela/minimax-h3' });
    const options = telaOptions(fake, modelFolder(['minimax-h3']));
    const handover = new GpuHandover('/unused', { env: { COMFYUI_URL: comfyUrl, TELA_URL }, fetchImpl: handoverFetch, record: async () => undefined });
    const batch = BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', prompt: 'Rain on a window.', durationSeconds: 3 }]);
    await runBatch(project, batch, { ...options, gpuHandover: true, handover, tela: { ...options.tela, startDeps } });

    expect(events.slice(0, 2)).toEqual(['comfyui frees', 'tela starts']);
  });

  it('ST-185: A clip longer than 27 seconds is refused before any call', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const batch = BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', prompt: 'A long clip.', durationSeconds: 31 }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow(
      'tela/minimax-h3 makes clips of at most 27 s; this item asks for 31 s',
    );
    expect(fake.calls).toEqual([]);
  });

  it('a managed server is restarted for an item with another LoRA, and the items run grouped by start settings', async () => {
    const fake = fakeTela({ down: true });
    const project = telaProject({ video: 'tela/minimax-h3' });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1080));
    const batch = BatchSchema.parse([
      { operation: 'textToVideo', role: 'video.text_to_video', prompt: 'One.', durationSeconds: 3 },
      { operation: 'referenceToVideo', role: 'video.reference_to_video', prompt: 'Two with <Picture 1>.', references: [keyframe], durationSeconds: 3 },
      { operation: 'textToVideo', role: 'video.text_to_video', prompt: 'Three.', durationSeconds: 3 },
    ]);
    const results = await runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])));

    // Both FL2VA clips run before the Ref2VA clip; the results keep the batch's order.
    expect(fake.videos.map((body) => body.prompt)).toEqual(['One.', 'Three.', 'Two with <Picture 1>.']);
    expect(results.map((result) => result.resolved.item.prompt)).toEqual(['One.', 'Two with <Picture 1>.', 'Three.']);
    expect(fake.spawned).toHaveLength(2);
    expect(fake.spawned[1]!.args).toContain(REF2VA);
    expect(fake.spawned[1]!.args.join(' ')).toContain('pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:branch');
  });

  it('a server the user started is not restarted: a batch that needs two starts is refused before any call', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1080));
    const batch = BatchSchema.parse([
      { operation: 'textToVideo', role: 'video.text_to_video', prompt: 'One.', durationSeconds: 3 },
      { operation: 'referenceToVideo', role: 'video.reference_to_video', prompt: 'Two with <Picture 1>.', references: [keyframe], durationSeconds: 3 },
    ]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow(
      /was not started by coreslopper, so it is not restarted, and this batch needs 2 different starts: .*--lora .*; .*--lora /,
    );
    expect(fake.sent()).toEqual([]);
    expect(fake.spawned).toEqual([]);
  });

  it('a server the user started gets the one start the batch needs named', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const lines: string[] = [];
    const options = telaOptions(fake, modelFolder(['minimax-h3']));
    const batch = BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', prompt: 'One.', durationSeconds: 3 }]);
    await runBatch(project, batch, { ...options, tela: { ...options.tela, log: (line: string) => lines.push(line) } });
    expect(lines.join('\n')).toMatch(/its LoRA and text encoder cannot be checked\. This batch needs it started with --checkpoint .*--lora /);
  });

  it('a group joins the place of its first item; other items keep theirs', () => {
    expect(telaRunOrder(['a', undefined, 'b', 'a', undefined, 'b'])).toEqual([0, 3, 1, 2, 5, 4]);
  });

  it('a Flex prompt is refused on tela', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1080));
    const batch = BatchSchema.parse([
      {
        operation: 'referenceToVideo',
        role: 'video.reference_to_video',
        references: [keyframe],
        durationSeconds: 3,
        flex: {
          subjects: [{ is: 'the pilot', picture: 1 }],
          summary: 'The pilot waits.',
          retention: [{ subject: 1, label: 'fully_preserved', note: 'face and suit' }],
          style: 'Realistic.',
          shots: ['At about 1 second she waits.'],
          soundscape: 'Wind.',
        },
      },
    ]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow(
      'tela/minimax-h3 takes a plain prompt or an "h3" prompt; "flex" is for the Pika workflows of ComfyUI.',
    );
  });
});
