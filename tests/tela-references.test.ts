// ST-187 and ST-188: reference modules are baked once by the Tela of this computer and passed by name; reference-to-
// video clips run on Tela with images, clips and audio inside the request. `tela refmod` is a fake that writes its file.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { refmodName, type H3Prompt } from '@coreslopper/core';
import { silentWav } from '@coreslopper/providers';
import { BatchSchema, runBatch, type BatchRunOptions } from '../packages/cli/src/generate.ts';
import { fakeTela, manifest, modelFolder, png, projectFile, telaOptions, telaProject } from './helpers/fake-tela.ts';

const REF2VA = 'minimax_h3_ref2va_pruned_int8_convrot.safetensors';

/** `tela refmod` and `tela render` on this computer: each run is recorded and writes the file `-o` names. */
function localTela() {
  const runs: string[][] = [];
  const runLocal = async (args: string[]) => {
    runs.push(args);
    writeFileSync(args[args.indexOf('-o') + 1]!, `refmod ${runs.length}`);
  };
  return { runs, runLocal };
}

function options(fake: ReturnType<typeof fakeTela>, models: string, local: ReturnType<typeof localTela>, env: Record<string, string> = {}): BatchRunOptions {
  return telaOptions(fake, models, env, { runLocal: local.runLocal });
}

const H3_TWO_PICTURES_ONE_AUDIO: H3Prompt = {
  subjects: ['the singer in <Picture 1>.', 'the stage in <Picture 2>.'],
  audios: ['the voice the singer speaks with.'],
  summary: { tasks: ['reference generation', 'audio reference'], text: '<Subject 1> sings on <Subject 2>.' },
  retention: [
    { subject: 1, shots: [1], marker: 'fully_preserved', text: 'face and coat' },
    { subject: 2, shots: [1], marker: 'partially_preserved', text: 'the red curtain' },
    { audio: 1, marker: 'reference', text: 'the timbre of <Audio 1>' },
  ],
  shots: [{ text: '<Subject 1> steps to the microphone on <Subject 2>.' }],
  soundscape: 'A murmuring crowd.',
};

describe('reference modules', () => {
  it("ST-187: A character's references are baked once and reused", async () => {
    const fake = fakeTela();
    const local = localTela();
    const models = modelFolder(['minimax-h3']);
    const project = telaProject({ video: 'tela/minimax-h3' });
    const front = projectFile(project, 'assets/characters/mara/front.png', png(1024, 1024));
    const side = projectFile(project, 'assets/characters/mara/side.png', png(1024, 1024));
    const batch = BatchSchema.parse([{ operation: 'bakeReference', role: 'character.refmod', subject: 'character', description: 'Mara, the courier', references: [front, side] }]);
    const run = options(fake, models, local);
    const [first] = await runBatch(project, batch, run);
    const [second] = await runBatch(project, batch, run);

    expect(local.runs).toHaveLength(1);
    expect(local.runs[0]).toEqual(expect.arrayContaining(['refmod', '--concept', 'character', '--retention', 'fully_preserved', '--description', 'Mara, the courier']));
    expect(local.runs[0]!.filter((arg) => arg === '--ref')).toHaveLength(2);
    expect(first!.result!.cached).toBe(false);
    expect(second!.result!.cached).toBe(true);
    const lines = manifest(project);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ cached: true, costUsd: 0, operation: 'bakeReference', provider: 'tela' });
    expect(existsSync(join(models, 'refmods', `${refmodName(first!.result!.hash)}.safetensors`))).toBe(true);
    // Baking needs no server; a running one only frees its GPU memory first.
    expect(fake.calls).toEqual(['POST /free']);
  });

  it('ST-187: A changed reference image bakes a new module', async () => {
    const fake = fakeTela();
    const local = localTela();
    const models = modelFolder(['minimax-h3']);
    const project = telaProject({ video: 'tela/minimax-h3' });
    const front = projectFile(project, 'assets/characters/mara/front.png', png(1024, 1024));
    const batch = BatchSchema.parse([{ operation: 'bakeReference', role: 'character.refmod', subject: 'character', references: [front] }]);
    const run = options(fake, models, local);
    const [first] = await runBatch(project, batch, run);
    projectFile(project, front, png(800, 1200));
    const [second] = await runBatch(project, batch, run);

    expect(local.runs).toHaveLength(2);
    expect(second!.result!.hash).not.toBe(first!.result!.hash);
    expect(existsSync(first!.result!.files[0]!)).toBe(true);
    expect(readFileSync(join(models, 'refmods', `${refmodName(first!.result!.hash)}.safetensors`), 'utf8')).toBe('refmod 1');
    expect(readFileSync(join(models, 'refmods', `${refmodName(second!.result!.hash)}.safetensors`), 'utf8')).toBe('refmod 2');
  });

  it('ST-187: A module missing in the Tela model folder is put back', async () => {
    const fake = fakeTela();
    const local = localTela();
    const models = modelFolder(['minimax-h3']);
    const project = telaProject({ video: 'tela/minimax-h3' });
    const front = projectFile(project, 'assets/sets/harbour.png', png(1024, 1024));
    const batch = BatchSchema.parse([{ operation: 'bakeReference', role: 'set.refmod', subject: 'set', references: [front] }]);
    const run = options(fake, models, local);
    const [first] = await runBatch(project, batch, run);
    const placed = join(models, 'refmods', `${refmodName(first!.result!.hash)}.safetensors`);
    rmSync(placed);
    const [second] = await runBatch(project, batch, run);

    expect(second!.result!.cached).toBe(true);
    expect(existsSync(placed)).toBe(true);
    // A set is baked without a concept.
    expect(local.runs[0]).not.toContain('--concept');
  });

  it('ST-187: A reference that is no image fails the item before anything is baked', async () => {
    const fake = fakeTela();
    const local = localTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const front = projectFile(project, 'assets/characters/mara/front.png', png(1024, 1024));
    const voice = projectFile(project, 'audio/voice.wav', silentWav(1));
    const batch = BatchSchema.parse([{ operation: 'bakeReference', role: 'character.refmod', subject: 'character', references: [front, voice] }]);
    await expect(runBatch(project, batch, options(fake, modelFolder(['minimax-h3']), local))).rejects.toThrow(
      'bakeReference takes 1 to 9 images; reference 2 is not an image',
    );
    expect(local.runs).toEqual([]);
    expect(fake.calls).toEqual([]);
  });
});

describe('reference-to-video on tela', () => {
  it('ST-188: A clip is generated from two image references and a voice reference', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const singer = projectFile(project, 'assets/refs/singer.png', png(1024, 1024));
    const stage = projectFile(project, 'assets/refs/stage.png', png(1920, 1080));
    const voice = projectFile(project, 'audio/voice.wav', silentWav(2));
    const batch = BatchSchema.parse([
      { operation: 'referenceToVideo', role: 'video.reference_to_video', references: [singer, stage, voice], durationSeconds: 5, h3: H3_TWO_PICTURES_ONE_AUDIO, out: 'assets/clips/shot-002.mp4' },
    ]);
    await runBatch(project, batch, options(fake, modelFolder(['minimax-h3']), localTela()));

    const body = fake.videos[0]!;
    expect(body).toMatchObject({ model: REF2VA, frames: 124 });
    const refs = body.refs as string[];
    expect(refs).toHaveLength(3);
    expect(refs.map((ref) => ref.slice(0, ref.indexOf(';')))).toEqual(['data:image/png', 'data:image/png', 'data:audio/wav']);
    expect(refs[1]).toBe(`data:image/png;base64,${readFileSync(join(project.paths.root, stage)).toString('base64')}`);
    expect(existsSync(join(project.paths.root, 'assets/clips/shot-002.mp4'))).toBe(true);
    expect(manifest(project).at(-1)).toMatchObject({ costUsd: 0 });
  });

  it('ST-188: A module is baked once and used by two clips', async () => {
    const fake = fakeTela();
    const local = localTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const images = ['front', 'side', 'back'].map((view) => projectFile(project, `assets/characters/mara/${view}.png`, png(1024, 1024)));
    const scene = projectFile(project, 'assets/refs/harbour.png', png(1920, 1080));
    const item = (prompt: string) => ({
      operation: 'referenceToVideo',
      role: 'video.reference_to_video',
      references: [scene],
      modules: [{ images, subject: 'character', description: 'Mara, the courier' }],
      durationSeconds: 3,
      prompt,
    });
    await runBatch(project, BatchSchema.parse([item('Mara walks along <Picture 1>.'), item('Mara waits at <Picture 1>.')]), options(fake, modelFolder(['minimax-h3']), local));

    expect(local.runs).toHaveLength(1);
    expect(fake.videos).toHaveLength(2);
    const [first, second] = fake.videos.map((body) => body.options as string[]);
    expect(first).toEqual(second);
    const refmod = first!.find((option) => option.startsWith('refmod='))!;
    expect(refmod).toMatch(/^refmod=cs_[0-9a-f]{24}$/);
    for (const body of fake.videos) expect(body.refs as string[]).toHaveLength(1);
  });

  it('ST-188: More references than the model takes are refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const images = Array.from({ length: 10 }, (_, index) => projectFile(project, `assets/refs/${index}.png`, png(512, 512)));
    const batch = BatchSchema.parse([{ operation: 'referenceToVideo', role: 'video.reference_to_video', references: images, durationSeconds: 3, prompt: 'Ten.' }]);
    await expect(runBatch(project, batch, options(fake, modelFolder(['minimax-h3']), localTela()))).rejects.toThrow(
      'tela/minimax-h3 takes at most 9 images, 3 videos, 3 audio files and 12 files in all; this item has 10 images',
    );
    expect(fake.calls).toEqual([]);
  });

  it("ST-188: With a remote Tela the module's images are sent as references", async () => {
    const fake = fakeTela();
    const local = localTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const scene = projectFile(project, 'assets/refs/harbour.png', png(1920, 1080));
    const images = ['front', 'side'].map((view) => projectFile(project, `assets/characters/mara/${view}.png`, png(1000 + view.length, 1024)));
    const batch = BatchSchema.parse([
      { operation: 'referenceToVideo', role: 'video.reference_to_video', references: [scene], modules: [{ images, subject: 'character' }], durationSeconds: 3, prompt: 'Mara at <Picture 1>.' },
    ]);
    const remote = telaOptions(fake, '/nowhere', { TELA_URL: 'http://gpu-box.local:8765' }, { runLocal: local.runLocal });
    // The fake answers wherever TELA_URL points.
    const fetchImpl = fake.fetchImpl;
    remote.tela!.fetchImpl = ((input: string | URL | Request, init?: RequestInit) => fetchImpl(String(input).replace('http://gpu-box.local:8765', 'http://127.0.0.1:8765'), init)) as typeof fetch;
    await runBatch(project, batch, remote);

    expect(local.runs).toEqual([]);
    const refs = fake.videos[0]!.refs as string[];
    expect(refs).toHaveLength(3);
    expect(refs[0]).toBe(`data:image/png;base64,${readFileSync(join(project.paths.root, scene)).toString('base64')}`);
    expect(fake.videos[0]!.options ?? []).not.toEqual(expect.arrayContaining([expect.stringMatching(/^refmod=/)]));
  });
});
