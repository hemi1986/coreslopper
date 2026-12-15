// ST-198: a region patch on tela runs as a masked edit of the whole image, or as a face fix. The seam is `patchImage`
// with the real batch runner and the Tela server as a fake behind fetch (tests/helpers/fake-tela.ts); images are real
// PNGs made with ffmpeg, so the paste-back runs as in production.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { imageSize } from '../packages/cli/src/clip-options.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { patchImage } from '../packages/cli/src/patch.ts';
import { fakeTela, modelFolder, telaOptions } from './helpers/fake-tela.ts';

const ffmpeg = resolveBinary('ffmpeg');
const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** The demo project without media whose image edit resolves to the given tela model, with a 640x360 keyframe. */
function project(imageEdit: string): { root: string; keyframe: string } {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-tela-patch-'));
  temporary.push(dir);
  const root = join(dir, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, { recursive: true, filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source) });
  const config = join(root, 'project.yaml');
  writeFileSync(config, `${readFileSync(config, 'utf8').trimEnd()}\nmodel_choice:\n  image_edit: { provider: tela, model: ${imageEdit} }\n`);
  mkdirSync(join(root, 'assets', 'keyframes'), { recursive: true });
  const keyframe = join(root, 'assets', 'keyframes', 'shot-001.png');
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360', '-frames:v', '1', keyframe]);
  return { root, keyframe };
}

/** What the fake Tela answers: a solid blue picture of another size than the keyframe, so it differs everywhere. */
function blueStill(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-tela-still-'));
  temporary.push(dir);
  const file = join(dir, 'blue.png');
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=640x384', '-frames:v', '1', file]);
  return file;
}

/** RGB pixels of an image, row by row. */
function rgb(path: string): Buffer {
  return execFileSync(ffmpeg, ['-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', '-'], { maxBuffer: 64 * 1024 * 1024 });
}

/** The grey value of a data URI's image at a point. */
function grey(dataUri: string, x: number, y: number): number {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-tela-mask-'));
  temporary.push(dir);
  const file = join(dir, 'mask.png');
  writeFileSync(file, Buffer.from(dataUri.replace(/^data:[^,]+,/, ''), 'base64'));
  return execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-frames:v', '1', '-'])[0]!;
}

const H3_IMAGE = 'minimax_h3_image_pruned_int8_convrot.safetensors';

describe('a region patch on tela', () => {
  it('ST-198: A region patch on tela sends the whole image with a mask', async () => {
    const fake = fakeTela({ stillFile: blueStill() });
    const { root, keyframe } = project('minimax-h3-image');
    const result = await patchImage(root, {
      image: keyframe,
      box: '200,100,160,120',
      prompt: 'a relaxed hand with five fingers',
      subject: 'shot-001',
      run: telaOptions(fake, modelFolder(['minimax-h3-image'])),
    });

    expect(fake.images).toEqual([]);
    expect(fake.edits).toHaveLength(1);
    const body = fake.edits[0]!;
    expect(body).toMatchObject({ model: H3_IMAGE, prompt: 'a relaxed hand with five fingers', size: '640x352' });
    expect(body.image).toBe(`data:image/png;base64,${readFileSync(keyframe).toString('base64')}`);
    expect(body.options).toEqual(expect.arrayContaining(['denoise=0.85']));
    expect(body.options).not.toEqual(expect.arrayContaining(['facefix=on']));
    // White inside the box, black outside.
    expect(grey(String(body.mask), 280, 160)).toBe(255);
    expect(grey(String(body.mask), 199, 160)).toBe(0);
    expect(grey(String(body.mask), 280, 221)).toBe(0);
    // The patched image is the keyframe's next attempt.
    expect(result).toMatchObject({ out: 'assets/keyframes/attempts/shot-001-a2.png', attempt: 2, box: { x: 200, y: 100, width: 160, height: 120 } });
  });

  it('ST-198: Pixels outside the box stay the original\'s', async () => {
    const fake = fakeTela({ stillFile: blueStill() });
    const { root, keyframe } = project('minimax-h3-image');
    const box = { x: 200, y: 100, width: 160, height: 120 };
    const result = await patchImage(root, {
      image: keyframe,
      box: `${box.x},${box.y},${box.width},${box.height}`,
      prompt: 'a relaxed hand with five fingers',
      feather: 16,
      run: telaOptions(fake, modelFolder(['minimax-h3-image'])),
    });

    const out = join(root, result.out);
    expect(imageSize(out)).toEqual({ width: 640, height: 360 });
    const original = rgb(keyframe);
    const patched = rgb(out);
    let outside = 0;
    for (let y = 0; y < 360; y += 1) {
      for (let x = 0; x < 640; x += 1) {
        if (x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height) continue;
        const at = (y * 640 + x) * 3;
        expect(patched.subarray(at, at + 3).equals(original.subarray(at, at + 3)), `pixel ${x},${y}`).toBe(true);
        outside += 1;
      }
    }
    expect(outside).toBe(640 * 360 - box.width * box.height);
    // The middle of the box is the edit's.
    const middle = ((box.y + 60) * 640 + box.x + 80) * 3;
    const [red, green, blue] = [...patched.subarray(middle, middle + 3)];
    expect(red! + green!).toBeLessThan(4);
    expect(blue).toBeGreaterThan(250);
  });

  it('ST-198: A face fix patches the box at the face-fix strength', async () => {
    const fake = fakeTela({ stillFile: blueStill() });
    const { root, keyframe } = project('minimax-h3-image');
    await patchImage(root, {
      image: keyframe,
      box: '0.4,0.2,0.2,0.3',
      prompt: 'her face, calm, as on the character sheet',
      faceFix: true,
      run: telaOptions(fake, modelFolder(['minimax-h3-image'])),
    });

    expect(fake.edits).toHaveLength(1);
    expect(fake.edits[0]!.options).toEqual(expect.arrayContaining(['facefix=on', 'denoise=0.65']));
    expect(fake.edits[0]!.mask).toEqual(expect.stringMatching(/^data:image\/png;base64,/));
  });

  it('ST-198: An Ideogram project without the H3 Image set patches as a crop edit', async () => {
    const fake = fakeTela({ stillFile: blueStill() });
    const { root, keyframe } = project('ideogram-4.6');
    const result = await patchImage(root, {
      image: keyframe,
      box: '160,90,320,180',
      prompt: 'a relaxed hand with five fingers',
      run: telaOptions(fake, modelFolder(['ideogram-4.6'])),
    });

    expect(fake.edits).toEqual([]);
    expect(fake.images).toHaveLength(1);
    const body = fake.images[0]!;
    expect(String(body.model)).toMatch(/^ideogram/);
    // The crop, scaled for the edit, is the one image Ideogram gets.
    expect(body.refs).toEqual([`data:image/png;base64,${readFileSync(join(root, result.crop)).toString('base64')}`]);
    expect(imageSize(join(root, result.crop))).toEqual({ width: 1024, height: 576 });
    expect(result).not.toHaveProperty('mask');
  });

  it('An Ideogram project with the H3 Image set installed patches on H3 Image with a mask', async () => {
    const fake = fakeTela({ stillFile: blueStill() });
    const { root, keyframe } = project('ideogram-4.6');
    const result = await patchImage(root, {
      image: keyframe,
      box: '160,90,320,180',
      prompt: 'a relaxed hand with five fingers',
      run: telaOptions(fake, modelFolder(['ideogram-4.6', 'minimax-h3-image'])),
    });

    expect(fake.images).toEqual([]);
    expect(fake.edits[0]).toMatchObject({ model: H3_IMAGE });
    expect(result.mask).toMatch(/^assets\/patches\/shot-001-mask-/);
  });
});
