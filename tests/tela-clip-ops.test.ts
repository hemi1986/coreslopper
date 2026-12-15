// ST-192 to ST-196: clip operations on the tela provider – edit, extend, dub and the control video. The seam is
// `runBatch` with the Tela server as a fake behind fetch; the clips are small ffmpeg files.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TELA_MINIMUM_VERSION, telaFrames } from '@coreslopper/core';
import { BatchSchema, runBatch } from '../packages/cli/src/generate.ts';
import { mediaInfo } from '../packages/cli/src/image-ops.ts';
import { fakeTela, ffmpegFile, modelFolder, png, projectFile, telaOptions, telaProject } from './helpers/fake-tela.ts';

const clipOf = (seconds: number, size = '320x192', sound = true) =>
  readFileSync(
    ffmpegFile(
      ['-f', 'lavfi', '-i', `testsrc=size=${size}:rate=24:d=${seconds}`, ...(sound ? ['-f', 'lavfi', '-i', `sine=d=${seconds}`, '-shortest'] : []), '-pix_fmt', 'yuv420p'],
      'clip.mp4',
    ),
  );
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const dataOf = (value: unknown): Buffer => Buffer.from(String(value).replace(/^data:[^,]*,/, ''), 'base64');
/** The server wants a canvas or a dub picture of exactly the requested frames (the real Tela refused 72 of 73). */
const framesOf = (value: unknown): number => {
  const file = join(mkdtempSync(join(tmpdir(), 'cs-sent-')), 'sent.mp4');
  writeFileSync(file, dataOf(value));
  return mediaInfo(file).frames ?? 0;
};
/** The grey value of one pixel of an image file. */
function pixel(file: string, x: number, y: number): number {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `crop=1:1:${x}:${y},format=gray`, '-f', 'rawvideo', '-'], { encoding: 'buffer' });
  return raw[0]!;
}
const sets = ['minimax-h3'];

describe('a clip that exists is edited on tela (ST-192)', () => {
  it('ST-192: A masked edit regenerates only the box and keeps the sound', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(3));
    const before = sha(join(project.paths.root, source));
    const batch = BatchSchema.parse([
      { operation: 'editVideo', role: 'video.edit', source, edit: 'mask', box: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, prompt: 'a red scarf around her neck', out: 'assets/clips/shot-001-edit.mp4' },
    ]);
    const [result] = await runBatch(project, batch, telaOptions(fake, modelFolder(sets)));

    const body = fake.videos[0]!;
    expect(body).toMatchObject({ prompt: 'a red scarf around her neck', frames: telaFrames(3), options: expect.arrayContaining(['denoise=0.85']), mask_feather: 12 });
    expect(framesOf(body.canvas)).toBe(telaFrames(3));
    const mask = join(mkdtempSync(join(tmpdir(), 'cs-mask-')), 'mask.png');
    writeFileSync(mask, dataOf(body.mask));
    expect(pixel(mask, 160, 96)).toBe(255);
    expect(pixel(mask, 10, 10)).toBe(0);
    expect(body).not.toHaveProperty('size');
    expect(existsSync(result!.out!)).toBe(true);
    expect(sha(join(project.paths.root, source))).toBe(before);
  });

  it('ST-192: A face fix needs a mask', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'face_fix', prompt: 'a sharp face' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow('editVideo face_fix needs a box or a mask around the face');
    expect(fake.calls).toEqual([]);
  });

  it('a face fix with a box sends facefix on at its own strength', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'face_fix', box: { x: 0.4, y: 0.1, width: 0.2, height: 0.3 }, prompt: 'a sharp face' }]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(sets)));
    expect(fake.videos[0]!.options).toEqual(expect.arrayContaining(['denoise=0.65', 'facefix=on']));
  });

  it('ST-192: A source outside the project is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const other = telaProject({ video: 'tela/minimax-h3' });
    const foreign = projectFile(other, 'assets/clips/shot-009.mp4', clipOf(2));
    const batch = BatchSchema.parse([
      { operation: 'editVideo', role: 'video.edit', source: join(other.paths.root, foreign), edit: 'prompt', prompt: 'warmer light' },
    ]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow(
      'editVideo edits a clip or footage of this project; the source is outside it',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-192: A project without a clip-edit model names where one is', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'comfyui/ltx-2.5' }, { providers: { video: 'comfyui' } });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'prompt', prompt: 'warmer light' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow(/comfyui has no video_edit model.*tela/);
    expect(fake.calls).toEqual([]);
  });

  it('an edit by prompt sends the clip as the canvas at strength 0.6 and no mask', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    await runBatch(project, BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'prompt', prompt: 'warmer light' }]), telaOptions(fake, modelFolder(sets)));
    expect(fake.videos[0]).toMatchObject({ options: ['denoise=0.6'] });
    expect(fake.videos[0]).not.toHaveProperty('mask');
  });

  it('a strength outside 0.05 to 0.95 is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'prompt', strength: 1, prompt: 'x' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow('The strength of an editVideo is 0.05 to 0.95');
  });
});

describe('a character swap and edited keyframes (ST-193)', () => {
  const viggle = { video_edit: 'tela/viggle-remake' };

  it('ST-193: A character replaces the person in a clip', async () => {
    const fake = fakeTela();
    const project = telaProject(viggle);
    const source = projectFile(project, 'assets/footage/walk.mp4', clipOf(4));
    const sheet = projectFile(project, 'assets/characters/mara.png', png(512, 512));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'swap', references: [sheet], prompt: 'Mara replaces the man in the coat' }]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['viggle-remake'])));
    const body = fake.videos[0]!;
    expect(body).toMatchObject({ model: 'viggle-remake-swap-int4.safetensors', options: ['remake=on'], frames: telaFrames(4) });
    expect(body.refs).toHaveLength(2);
    expect(dataOf((body.refs as string[])[0]).equals(readFileSync(join(project.paths.root, source)))).toBe(true);
    expect(body).not.toHaveProperty('canvas');
  });

  it('ST-193: A swap without a character reference is refused', async () => {
    const fake = fakeTela();
    const project = telaProject(viggle);
    const source = projectFile(project, 'assets/footage/walk.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'swap', prompt: 'x' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['viggle-remake'])))).rejects.toThrow('editVideo swap needs 1 to 4 reference images of the character');
    expect(fake.calls).toEqual([]);
  });

  it('ST-193: Edited keyframes are carried through the clip', async () => {
    const fake = fakeTela();
    const project = telaProject(viggle);
    const source = projectFile(project, 'assets/footage/walk.mp4', clipOf(8, '64x64', false));
    const a = projectFile(project, 'assets/keyframes/a.png', png(64, 64));
    const b = projectFile(project, 'assets/keyframes/b.png', png(64, 64));
    const batch = BatchSchema.parse([
      { operation: 'editVideo', role: 'video.edit', source, edit: 'keyframes', frames: [{ image: a, seconds: 0.5 }, { image: b, seconds: 7.9 }], prompt: 'a red coat all through the clip' },
    ]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['viggle-remake'])));
    const body = fake.videos[0]!;
    expect(body).toMatchObject({ model: 'viggle-remake-edit-int4.safetensors', pins: [12, 190], options: ['remake=on'], frames: telaFrames(8) });
    expect(body.refs).toHaveLength(3);
  });

  it('ST-193: A keyframe outside the clip is refused', async () => {
    const fake = fakeTela();
    const project = telaProject(viggle);
    const source = projectFile(project, 'assets/footage/walk.mp4', clipOf(8, '64x64', false));
    const a = projectFile(project, 'assets/keyframes/a.png', png(64, 64));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'keyframes', frames: [{ image: a, seconds: 9 }], prompt: 'x' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['viggle-remake'])))).rejects.toThrow('editVideo keyframes: 9 s is outside the 8 s source clip');
    expect(fake.calls).toEqual([]);
  });

  it('a swap on the plain H3 edit model is sent to the Viggle model', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/footage/walk.mp4', clipOf(2));
    const sheet = projectFile(project, 'assets/characters/mara.png', png(512, 512));
    const batch = BatchSchema.parse([{ operation: 'editVideo', role: 'video.edit', source, edit: 'swap', references: [sheet], prompt: 'x' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow('runs on tela/viggle-remake');
  });
});

describe('a clip is continued (ST-194)', () => {
  const extend = (project: ReturnType<typeof telaProject>, seconds = 4) =>
    BatchSchema.parse([
      { operation: 'extendVideo', role: 'video.extend', source: projectFile(project, 'assets/clips/shot-001.mp4', clipOf(5)), durationSeconds: seconds, prompt: 'She turns to the window as the rain stops' },
    ]);

  it('ST-194: A clip is continued by the seconds the item asks for', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = join(project.paths.root, 'assets/clips/shot-001.mp4');
    const before = () => (existsSync(source) ? sha(source) : '');
    const batch = extend(project);
    const first = before();
    await runBatch(project, batch, telaOptions(fake, modelFolder(sets)));
    const body = fake.videos[0]!;
    expect(body).toMatchObject({ frames: telaFrames(9), options: expect.arrayContaining(['extend_frames=39']) });
    expect(dataOf(body.extend).equals(readFileSync(source))).toBe(true);
    expect(before()).toBe(first);
  });

  it('on a server that refuses the extension the Tela of this machine renders it', async () => {
    const fake = fakeTela({ refuseFields: ['extend'] });
    const project = telaProject({ video: 'tela/minimax-h3' });
    const ran: string[][] = [];
    const out = join(mkdtempSync(join(tmpdir(), 'cs-local-')), 'x.mp4');
    const options = telaOptions(fake, modelFolder(sets), {}, {
      runLocal: async (args) => {
        ran.push(args);
        writeFileSync(args[args.indexOf('-o') + 1]!, 'mp4');
        void out;
      },
    });
    await runBatch(project, extend(project), options);
    expect(fake.calls).toContain('POST /free');
    expect(ran).toHaveLength(1);
    expect(ran[0]).toEqual(expect.arrayContaining(['render', '--frames', String(telaFrames(9)), '--prompt', 'She turns to the window as the rain stops']));
    expect(ran[0]!.find((arg) => arg.endsWith(':39'))).toContain('shot-001.mp4');
    expect(ran[0]![ran[0]!.indexOf('--extend')]).toBe('--extend');
  });

  it('ST-194: An extension on a Tela without it is refused with the version', async () => {
    const fake = fakeTela({ version: '0.5.20' });
    const project = telaProject({ video: 'tela/minimax-h3' });
    await expect(runBatch(project, extend(project), telaOptions(fake, modelFolder(sets)))).rejects.toThrow(`Tela 0.5.20 is too old; coreslopper needs ${TELA_MINIMUM_VERSION} or later`);
    expect(fake.sent()).toEqual([]);
  });

  it('ST-194: An extension by more than 27 seconds is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    await expect(runBatch(project, extend(project, 40), telaOptions(fake, modelFolder(sets)))).rejects.toThrow('extendVideo adds 1 to 27 s; this item asks for 40 s');
    expect(fake.calls).toEqual([]);
  });

  it('ST-194: A remote server that refuses the extension fails the item with the reason', async () => {
    const fake = fakeTela({ refuseFields: ['extend'] });
    const project = telaProject({ video: 'tela/minimax-h3' });
    const options = telaOptions(fake, modelFolder(sets), { TELA_URL: 'http://tela.example.test:8765' });
    await expect(runBatch(project, extend(project), options)).rejects.toThrow(
      'This Tela server takes no clip extension over HTTP; extendVideo needs the Tela of this machine (a loopback TELA_URL)',
    );
  });
});

describe('a clip gets a new soundtrack (ST-195)', () => {
  it('ST-195: A clip gets a generated soundtrack and keeps its picture', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(4));
    const before = sha(join(project.paths.root, source));
    const batch = BatchSchema.parse([{ operation: 'dubVideo', role: 'video.dub', source, prompt: 'Rain on a tin roof, a door closes in the next room' }]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(sets)));
    const body = fake.videos[0]!;
    expect(body).toMatchObject({ frames: telaFrames(4), prompt: 'Rain on a tin roof, a door closes in the next room' });
    expect(framesOf(body.dub)).toBe(telaFrames(4));
    expect(sha(join(project.paths.root, source))).toBe(before);
  });

  it('ST-195: A dub of a lip-sync shot is refused', async () => {
    const fake = fakeTela();
    const project = { ...telaProject({ video: 'tela/minimax-h3' }), shots: { 'shot-001': {} }, lipSyncShots: ['shot-001'] };
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'dubVideo', role: 'video.dub', shot: 'shot-001', source, prompt: 'new words' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow(
      'dubVideo does not move mouths: generate the lip-sync clip again with the new audio',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-195: A source without a picture stream is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const wav = ffmpegFile(['-f', 'lavfi', '-i', 'sine=d=1'], 'a.wav');
    const source = projectFile(project, 'assets/audio/a.wav', readFileSync(wav));
    const batch = BatchSchema.parse([{ operation: 'dubVideo', role: 'video.dub', source, prompt: 'rain' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow('dubVideo needs a clip as its source');
    expect(fake.calls).toEqual([]);
  });

  it('ST-195: A project without a dub model names where one is', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'comfyui/ltx-2.5' }, { providers: { video: 'comfyui' } });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'dubVideo', role: 'video.dub', source, prompt: 'rain' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets)))).rejects.toThrow(/comfyui has no video_dub model.*tela/);
    expect(fake.calls).toEqual([]);
  });

  it('a remote server that refuses the dub fails the item with the reason', async () => {
    const fake = fakeTela({ refuseFields: ['dub'] });
    const project = telaProject({ video: 'tela/minimax-h3' });
    const source = projectFile(project, 'assets/clips/shot-001.mp4', clipOf(2));
    const batch = BatchSchema.parse([{ operation: 'dubVideo', role: 'video.dub', source, prompt: 'rain' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets), { TELA_URL: 'http://tela.example.test:8765' }))).rejects.toThrow(
      'This Tela server takes no clip dub over HTTP; dubVideo needs the Tela of this machine (a loopback TELA_URL)',
    );
  });
});

describe('a control video steers a clip (ST-196)', () => {
  const sets196 = ['minimax-h3', 'minimax-h3-controlnet'];
  const keyframe = (project: ReturnType<typeof telaProject>) => projectFile(project, 'assets/keyframes/shot-001.png', png(1920, 1080));
  const item = (project: ReturnType<typeof telaProject>, extra: Record<string, unknown> = {}, seconds = 4) => ({
    operation: 'imageToVideo',
    role: 'video.image_to_video',
    prompt: 'A dancer on a rooftop at dusk.',
    references: [keyframe(project)],
    durationSeconds: seconds,
    ...extra,
  });

  it('ST-196: A pose clip steers an image-to-video clip', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const control = projectFile(project, 'assets/poses/dance.control.mp4', clipOf(4, '64x64', false));
    const options = telaOptions(fake, modelFolder(sets196));
    const [plain] = await runBatch(project, BatchSchema.parse([item(project)]), options);
    const [steered] = await runBatch(project, BatchSchema.parse([item(project, { control: { video: control, type: 'pose' } })]), options);
    const body = fake.videos[1]!;
    expect(dataOf(body.control).equals(readFileSync(join(project.paths.root, control)))).toBe(true);
    expect(body.options).toEqual(expect.arrayContaining([expect.stringMatching(/^controlnet=minimax_h3_fun_controlnet_union_2\.0_pruned_int8_convrot\.safetensors:1$/)]));
    expect(fake.videos[0]).not.toHaveProperty('control');
    expect(steered!.result!.hash).not.toBe(plain!.result!.hash);
  });

  it('a control video needs the model set of the patch', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const control = projectFile(project, 'assets/poses/dance.control.mp4', clipOf(4, '64x64', false));
    await expect(runBatch(project, BatchSchema.parse([item(project, { control: { video: control, type: 'pose' } })]), telaOptions(fake, modelFolder(sets)))).rejects.toThrow(
      'The model set "minimax-h3-controlnet" is not installed',
    );
  });

  it('ST-196: A model without control refuses the control video', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'comfyui/ltx-2.5' }, { providers: { video: 'comfyui' } });
    const control = projectFile(project, 'assets/poses/dance.control.mp4', clipOf(4, '64x64', false));
    await expect(runBatch(project, BatchSchema.parse([item(project, { control: { video: control, type: 'pose' } })]), telaOptions(fake, modelFolder(sets196)))).rejects.toThrow(
      /comfyui\/\S+ takes no control video/,
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-196: A control clip that is too short is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const control = projectFile(project, 'assets/poses/dance.control.mp4', clipOf(3, '64x64', false));
    await expect(runBatch(project, BatchSchema.parse([item(project, { control: { video: control, type: 'pose' } }, 8)]), telaOptions(fake, modelFolder(sets196)))).rejects.toThrow(
      'The control video is 3 s for an 8 s clip; it must cover at least half of it',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-196: A prompt that names the skeleton is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const control = projectFile(project, 'assets/poses/dance.control.mp4', clipOf(4, '64x64', false));
    const batch = BatchSchema.parse([item(project, { prompt: 'A dancer, follow the skeleton', control: { video: control, type: 'pose' } })]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(sets196)))).rejects.toThrow(
      'With a control video the prompt describes the scene and never names the skeleton or the guide',
    );
    expect(fake.calls).toEqual([]);
  });
});
