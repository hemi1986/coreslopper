// ST-191: a tela clip gets the restore pass only on request, upscaled by RelayVSR. The fake Tela returns real small
// clips (made with ffmpeg), so the upscaled file's size and sound are measured, not assumed.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BatchSchema, runBatch } from '../packages/cli/src/generate.ts';
import { fakeTela, ffmpegFile, manifest, modelFolder, png, projectFile, telaOptions, telaProject } from './helpers/fake-tela.ts';

const MASTER = { width: 1920, height: 1088 };

function streams(file: string): string[] {
  return execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' })
    .trim()
    .split('\n');
}

function clips() {
  const clip = ffmpegFile(['-f', 'lavfi', '-i', 'testsrc=size=960x544:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-shortest', '-pix_fmt', 'yuv420p'], 'clip.mp4');
  const upscaled = ffmpegFile(['-f', 'lavfi', '-i', 'testsrc=size=1920x1088:d=1', '-pix_fmt', 'yuv420p'], 'upscaled.mp4');
  return { clip, upscaled };
}

const item = (params: Record<string, unknown>, keyframe: string) => ({
  operation: 'imageToVideo',
  role: 'video.image_to_video',
  prompt: 'The boat leaves the harbour.',
  references: [keyframe],
  durationSeconds: 3,
  params,
  out: 'assets/clips/shot-001.mp4',
});

describe('the restore pass on tela', () => {
  it('ST-191: A tela clip that asks for it is rendered at half size and upscaled to the master', async () => {
    const fake = fakeTela(clips());
    const project = telaProject({ video: 'tela/minimax-h3' }, { master: MASTER });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1088));
    const [result] = await runBatch(project, BatchSchema.parse([item({ restore: 'upscale' }, keyframe)]), telaOptions(fake, modelFolder(['minimax-h3', 'relayvsr'])));

    expect(fake.videos).toHaveLength(2);
    expect(fake.videos[0]).toMatchObject({ size: '960x544' });
    expect(fake.videos[0]).not.toHaveProperty('restore');
    expect(fake.videos[1]).toMatchObject({ upscaler: 'relayvsr:x2' });
    expect(result!.upscaled).toMatch(/_upscaled\.mp4$/);
    expect(streams(result!.upscaled!)).toEqual(['video,1920,1088', 'audio']);
    expect(streams(join(project.paths.root, 'assets/clips/shot-001.mp4'))).toEqual(['video,1920,1088', 'audio']);
    const lines = manifest(project);
    expect(lines.map((line) => line.operation)).toEqual(['imageToVideo', 'upscaleVideo']);
    expect(lines.every((line) => line.provider === 'tela' && line.costUsd === 0)).toBe(true);
  });

  it('ST-191: Without the request no restore pass runs', async () => {
    const fake = fakeTela(clips());
    const project = telaProject({ video: 'tela/minimax-h3' }, { master: MASTER });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1088));
    const [result] = await runBatch(project, BatchSchema.parse([item({ quality: 'final' }, keyframe)]), telaOptions(fake, modelFolder(['minimax-h3'])));

    expect(fake.videos).toHaveLength(1);
    expect(result!.upscaled).toBeUndefined();
    const folder = dirname(result!.result!.files[0]!);
    expect(readdirSync(folder).filter((name) => name.endsWith('_upscaled.mp4'))).toEqual([]);
  });

  it('ST-191: A same-size restore is refused on tela', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' }, { master: MASTER });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1088));
    await expect(runBatch(project, BatchSchema.parse([item({ restore: 'restore' }, keyframe)]), telaOptions(fake, modelFolder(['minimax-h3', 'relayvsr'])))).rejects.toThrow(
      'tela upscales by 2 only: use params.restore "upscale"',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-191: A missing upscaler model set is named', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' }, { master: MASTER });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1088));
    const run = runBatch(project, BatchSchema.parse([item({ restore: 'upscale' }, keyframe)]), telaOptions(fake, modelFolder(['minimax-h3'])));
    await expect(run).rejects.toThrow(/^The model set "relayvsr" is not installed: relayvsr_x2_lightx2v_int8_convrot\.safetensors, .+ are missing\. Run: npm run cli -- tela install relayvsr$/);
    expect(fake.calls).toEqual([]);
    expect(existsSync(join(project.paths.root, 'assets/clips/shot-001.mp4'))).toBe(false);
  });

  it('a server started with a LoRA refuses the upscale: it frees its memory and tela render upscales on this computer', async () => {
    const media = clips();
    const fake = fakeTela({ ...media, refuseUpscale: 'relayvsr: --lora is not supported' });
    const runs: string[][] = [];
    const runLocal = async (args: string[]) => {
      runs.push(args);
      writeFileSync(args[args.indexOf('-o') + 1]!, execFileSync('cat', [media.upscaled]));
    };
    const project = telaProject({ video: 'tela/minimax-h3' }, { master: MASTER });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1088));
    const [result] = await runBatch(project, BatchSchema.parse([item({ restore: 'upscale' }, keyframe)]), telaOptions(fake, modelFolder(['minimax-h3', 'relayvsr']), {}, { runLocal }));

    expect(fake.calls).toContain('POST /free');
    expect(runs).toHaveLength(1);
    expect(runs[0]!.slice(0, 1)).toEqual(['render']);
    expect(runs[0]).toEqual(expect.arrayContaining(['--upscaler', 'relayvsr:x2']));
    expect(streams(result!.upscaled!)).toEqual(['video,1920,1088', 'audio']);
  });

  it('a failed restore pass keeps the clip filed and names the reason', async () => {
    const fake = fakeTela({ ...clips(), refuseUpscale: 'relayvsr: --lora is not supported' });
    const runLocal = async () => {
      throw new Error('tela render ran out of GPU memory');
    };
    const project = telaProject({ video: 'tela/minimax-h3' }, { master: MASTER });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1088));
    const run = runBatch(project, BatchSchema.parse([item({ restore: 'upscale' }, keyframe)]), telaOptions(fake, modelFolder(['minimax-h3', 'relayvsr']), {}, { runLocal }));
    await expect(run).rejects.toThrow(/^The restore pass failed; the clip is filed at assets\/clips\/shot-001\.mp4 without it: .*ran out of GPU memory/);
    expect(streams(join(project.paths.root, 'assets/clips/shot-001.mp4'))).toEqual(['video,960,544', 'audio']);
  });

  it('params.seedvr2 is refused on tela with the hint to use params.restore', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' }, { master: MASTER });
    const keyframe = projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1088));
    await expect(runBatch(project, BatchSchema.parse([item({ seedvr2: 'upscale', quality: 'final' }, keyframe)]), telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow(
      'params.seedvr2 is the ComfyUI switch of the restore pass; on tela use params.restore "upscale".',
    );
  });
});
