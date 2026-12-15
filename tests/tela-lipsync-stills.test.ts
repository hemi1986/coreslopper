// ST-189 and ST-190: lip-sync clips and stills on the tela provider, against the fake Tela server.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadModelsConfig } from '@coreslopper/core';
import { silentWav, type Provider, type ProviderInput } from '@coreslopper/providers';
import { BatchSchema, quoteOperation, runBatch, type BatchConfig } from '../packages/cli/src/generate.ts';
import { imageSize } from '../packages/cli/src/clip-options.ts';
import { GpuHandover } from '../packages/cli/src/gpu-handover.ts';
import { probeDuration } from '../packages/cli/src/media.ts';
import { TELA_URL, fakeTela, manifest, modelFolder, png, projectFile, telaOptions, telaProject } from './helpers/fake-tela.ts';

const REF2VA = 'minimax_h3_ref2va_pruned_int8_convrot.safetensors';
const IDEOGRAM = 'ideogram_4.6_int8_convrot.safetensors';

/** The data of a `data:` URI written to a file, to measure it. */
function dataFile(uri: string, name: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'cs-tela-sent-')), name);
  writeFileSync(file, Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64'));
  return file;
}

describe('lip-sync on tela', () => {
  it('ST-189: A lip-sync clip is generated from the keyframe and the vocal segment', async () => {
    const fake = fakeTela();
    const project = telaProject({}, { providers: { video: 'mock', lipsync: 'tela' } });
    const keyframe = projectFile(project, 'assets/keyframes/shot-004.png', png(1920, 1080));
    const stem = projectFile(project, 'audio/stems/vocals.wav', silentWav(20));
    const batch = BatchSchema.parse([
      { operation: 'lipSync', role: 'video.lipsync', prompt: 'Her lips move in tight synchronization with <Audio 1>.', references: [keyframe], audio: stem, audioStartSeconds: 12, durationSeconds: 3, out: 'assets/clips/shot-004.mp4' },
    ]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])));

    const body = fake.videos[0]!;
    expect(body).toMatchObject({ model: REF2VA, frames: 73, audio: 'forced' });
    const refs = body.refs as string[];
    expect(refs.map((ref) => ref.slice(0, ref.indexOf(';')))).toEqual(['data:image/png', 'data:audio/wav']);
    // Seconds 12 to 15 of the stem: a 3-second segment goes to Tela, never the whole stem.
    expect(probeDuration(dataFile(refs[1]!, 'segment.wav'))).toBeCloseTo(3, 1);
    expect(manifest(project).at(-1)).toMatchObject({ provider: 'tela', operation: 'lipSync', costUsd: 0 });
  });

  it('an h3 lip-sync prompt counts the item audio as <Audio 1>', async () => {
    const fake = fakeTela();
    const project = telaProject({}, { providers: { video: 'mock', lipsync: 'tela' } });
    const keyframe = projectFile(project, 'assets/keyframes/shot-004.png', png(1920, 1080));
    const segment = projectFile(project, 'audio/segments/line-1.wav', silentWav(3));
    const h3 = {
      subjects: ['the singer in <Picture 1>'],
      audios: ['her lead vocal'],
      summary: { tasks: ['keyframe completion', 'audio reuse'], text: 'A close-up of the singer.' },
      retention: [
        { subject: 1, shots: [1], marker: 'fully_preserved', text: 'face and hair' },
        { audio: 1, marker: 'fully_copy', text: 'the whole soundtrack' },
      ],
      shots: [{ text: 'Static close-up. Her lips move in tight synchronisation with <Audio 1>.' }],
      soundscape: 'Only her vocal.',
    };
    const batch = BatchSchema.parse([{ operation: 'lipSync', role: 'video.lipsync', h3, references: [keyframe], audio: segment }]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])));
    expect(String(fake.videos[0]!.prompt)).toContain('<Audio 1> is her lead vocal');
  });

  it('ST-189: A prompt that writes out the words is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({}, { providers: { video: 'mock', lipsync: 'tela' } });
    const keyframe = projectFile(project, 'assets/keyframes/shot-004.png', png(1920, 1080));
    const segment = projectFile(project, 'audio/segments/line-1.wav', silentWav(3));
    const batch = BatchSchema.parse([
      { operation: 'lipSync', role: 'video.lipsync', prompt: 'She sings <Audio 1>: <d>[German] Guten Morgen</d>', references: [keyframe], audio: segment },
    ]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow(
      'A lip-sync prompt on tela names <Audio 1> and carries no <d> block or speaker id: the words come from the audio',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-189: A vocal segment longer than 27 seconds is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({}, { providers: { video: 'mock', lipsync: 'tela' } });
    const keyframe = projectFile(project, 'assets/keyframes/shot-004.png', png(1920, 1080));
    const segment = projectFile(project, 'audio/segments/verse.wav', silentWav(30));
    const batch = BatchSchema.parse([
      { operation: 'lipSync', role: 'video.lipsync', prompt: 'He lip-syncs <Audio 1>.', references: [keyframe], audio: segment },
    ]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow(
      'tela/minimax-h3-lipsync makes clips of at most 27 s; this item asks for 30 s',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-189: A tela video project lip-syncs on tela without a lip-sync provider', async () => {
    const config = { providers: { image: 'mock', video: 'tela' }, models: {}, formats: { master: { width: 1920, height: 1080 } } } as unknown as BatchConfig;
    const quote = quoteOperation('lipsync', { models: await loadModelsConfig(), config });
    expect(`${quote.provider}/${quote.resolved.catalogId}`).toBe('tela/minimax-h3-lipsync');
  });
});

describe('stills and image edits on tela', () => {
  it('ST-190: A keyframe is generated on Ideogram 4.6 through Tela', async () => {
    const fake = fakeTela();
    const project = telaProject({ image: 'tela/ideogram-4.6' });
    const batch = BatchSchema.parse([
      { operation: 'generateImage', role: 'image.keyframe', prompt: 'A lighthouse at dusk, the sign "HARBOUR" above the door.', out: 'assets/keyframes/shot-001.png' },
    ]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['ideogram-4.6'])));

    expect(fake.images).toHaveLength(1);
    const body = fake.images[0]!;
    expect(body.model).toBe(IDEOGRAM);
    const [width, height] = String(body.size).split('x').map(Number) as [number, number];
    expect(width % 32).toBe(0);
    expect(height % 32).toBe(0);
    expect(Math.abs(width / height - 16 / 9)).toBeLessThan(0.02);
    expect(imageSize(join(project.paths.root, 'assets/keyframes/shot-001.png'))).toEqual({ width, height });
    expect(manifest(project).at(-1)).toMatchObject({ provider: 'tela', costUsd: 0 });
    expect(project.state.budget.spentUsd).toBe(1.25);
  });

  it('ST-190: An edit keeps the size of the image it edits', async () => {
    const fake = fakeTela();
    const project = telaProject({ image: 'tela/ideogram-4.6' });
    const frame = projectFile(project, 'assets/keyframes/shot-002.png', png(1344, 768));
    const character = projectFile(project, 'assets/characters/mara/front.png', png(1024, 1024));
    const batch = BatchSchema.parse([
      { operation: 'editImage', role: 'image.edit', prompt: 'Put the woman from the second image at the table.', references: [frame, character], out: 'assets/keyframes/shot-002-edit.png' },
    ]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['ideogram-4.6'])));

    const body = fake.images[0]!;
    expect(body.refs as string[]).toHaveLength(2);
    expect(body.size).toBe('1344x768');
    expect(imageSize(join(project.paths.root, 'assets/keyframes/shot-002-edit.png'))).toEqual({ width: 1344, height: 768 });
  });

  it('an edit without the image to edit is refused before anything runs', async () => {
    const fake = fakeTela();
    const project = telaProject({ image: 'tela/ideogram-4.6' });
    const batch = BatchSchema.parse([{ operation: 'editImage', role: 'image.edit', prompt: 'Make it night.' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['ideogram-4.6'])))).rejects.toThrow(
      'editImage on tela needs the image to edit as the first reference.',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-190: A negative prompt is refused on Ideogram', async () => {
    const fake = fakeTela();
    const project = telaProject({ image: 'tela/ideogram-4.6' });
    const batch = BatchSchema.parse([{ operation: 'generateImage', role: 'image.keyframe', prompt: 'A harbour.', negativePrompt: 'blurry' }]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['ideogram-4.6'])))).rejects.toThrow(
      'Ideogram 4.6 takes no negative prompt: describe what should be in the picture',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-190: A character sheet of a tela image project runs on the local default', async () => {
    const fake = fakeTela();
    const project = telaProject({ image: 'tela/ideogram-4.6' });
    const portrait = projectFile(project, 'assets/characters/mara/portrait.png', png(1024, 1024));
    const calls: string[] = [];
    const comfy = {
      COMFYUI_URL: 'http://127.0.0.1:8188',
    };
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(comfy.COMFYUI_URL)) return new Response(JSON.stringify({ queue_running: [], queue_pending: [] }), { status: 200 });
      if (url.endsWith('/free')) calls.push('tela frees its GPU memory');
      return fake.fetchImpl(input, init);
    }) as typeof fetch;
    const handover = new GpuHandover('/unused', { env: { ...comfy, TELA_URL }, fetchImpl, record: async () => undefined });
    const generate = async (input: ProviderInput) => {
      calls.push('comfyui generates');
      const file = join(input.outputDir, 'sheet.png');
      writeFileSync(file, png(2048, 1024));
      return { files: [file] };
    };
    const comfyProvider: Provider = { name: 'comfyui', generateImage: generate, editImage: generate, textToVideo: generate, imageToVideo: generate, firstLastFrameToVideo: generate, lipSync: generate };
    const batch = BatchSchema.parse([{ operation: 'editImage', role: 'image.character_sheet', prompt: 'A turnaround of the woman.', references: [portrait] }]);
    const [result] = await runBatch(project, batch, { log: false, gpuHandover: true, handover, providerFactory: () => comfyProvider, cacheKey: { test: Math.random() } });

    expect(result!.resolved.provider).toBe('comfyui');
    expect(calls).toEqual(['tela frees its GPU memory', 'comfyui generates']);
  });
});
