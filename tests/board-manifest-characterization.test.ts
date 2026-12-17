// Characterization tests for the board manifest reader (`packages/cli/src/board-manifest.ts`) before ST-215 records
// the camera shot on a generation's manifest line.
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assetGeneration, manifestLines } from '../packages/cli/src/board-manifest.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('the board manifest reader (characterization)', () => {
  it('reads the parsed JSON lines and skips blank or broken ones', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'coreslopper-manifest-'));
    temporary.push(dir);
    await mkdir(join(dir, 'assets'), { recursive: true });
    await writeFile(
      join(dir, 'assets', 'manifest.jsonl'),
      `${JSON.stringify({ status: 'ok', provider: 'comfyui', model: 'h3-ref2va' })}\nnot json\n\n`,
    );
    expect(await manifestLines(dir)).toEqual([{ status: 'ok', provider: 'comfyui', model: 'h3-ref2va' }]);
  });

  it('names the provider and model of the latest generation whose file matches an asset', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'coreslopper-manifest-'));
    temporary.push(dir);
    await mkdir(join(dir, 'assets', 'clips'), { recursive: true });
    await writeFile(join(dir, 'assets', 'clips', 'shot-004.mp4'), 'clip bytes');
    await appendFile(
      join(dir, 'assets', 'manifest.jsonl'),
      `${JSON.stringify({
        status: 'ok',
        operation: 'referenceToVideo',
        provider: 'comfyui',
        model: 'h3-ref2va',
        files: ['assets/clips/shot-004.mp4'],
      })}\n`,
    );
    const lines = await manifestLines(dir);
    expect(await assetGeneration(dir, 'assets/clips/shot-004.mp4', lines)).toEqual({
      provider: 'comfyui',
      model: 'h3-ref2va',
    });
  });

  it('follows a restore pass back to the generation of the clip it restored', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'coreslopper-manifest-'));
    temporary.push(dir);
    await mkdir(join(dir, 'assets', 'clips'), { recursive: true });
    await writeFile(join(dir, 'assets', 'clips', 'raw.mp4'), 'raw');
    await writeFile(join(dir, 'assets', 'clips', 'shot-004.mp4'), 'restored');
    await appendFile(
      join(dir, 'assets', 'manifest.jsonl'),
      [
        JSON.stringify({
          status: 'ok',
          operation: 'referenceToVideo',
          provider: 'comfyui',
          model: 'h3-ref2va',
          files: ['assets/clips/raw.mp4'],
        }),
        JSON.stringify({
          status: 'ok',
          operation: 'upscaleVideo',
          provider: 'comfyui',
          model: 'seedvr2-upscale',
          references: ['assets/clips/raw.mp4'],
          files: ['assets/clips/shot-004.mp4'],
        }),
      ].join('\n') + '\n',
    );
    const lines = await manifestLines(dir);
    expect(await assetGeneration(dir, 'assets/clips/shot-004.mp4', lines)).toEqual({
      provider: 'comfyui',
      model: 'h3-ref2va',
    });
  });
});
