// ST-186: an H3 prompt is checked and rendered for plain MiniMax H3 models. The layout is pinned by the skeletons in
// tests/fixtures/h3/, copied from MiniMax's two prompt-writing guides without their text (HS-300); the scenarios run
// through `runBatch` against the fake Tela server.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkH3Prompt, renderH3Prompt, type H3Prompt } from '@coreslopper/core';
import { BatchSchema, runBatch } from '../packages/cli/src/generate.ts';
import { fakeTela, modelFolder, png, projectFile, telaOptions, telaProject } from './helpers/fake-tela.ts';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', 'h3', name), 'utf8').trimEnd();

const REF: H3Prompt = {
  subjects: ['SUBJECT-ONE in <Picture 1>.', 'SUBJECT-TWO in <Picture 2>.'],
  audios: ['AUDIO-ONE.'],
  summary: { tasks: ['reference generation', 'audio reference'], text: 'SUMMARY' },
  retention: [
    { subject: 1, shots: [1, 2], marker: 'fully_preserved', text: 'KEPT-ONE' },
    { subject: 2, shots: [2], marker: 'partially_preserved', text: 'KEPT-TWO' },
    { audio: 1, marker: 'reference', text: 'KEPT-AUDIO' },
  ],
  style: 'STYLE',
  shots: [{ text: 'SHOT-ONE' }, { text: 'SHOT-TWO', at: 65.25 }],
  soundscape: 'SOUNDSCAPE',
};

describe('the layout of an H3 prompt', () => {
  it('the base form is three label lines with a blank line between them', () => {
    expect(renderH3Prompt({ shots: [{ text: 'SHOT-ONE' }, { text: 'SHOT-TWO', at: 2.5 }], soundscape: 'SOUNDSCAPE' })).toBe(fixture('base.txt'));
  });

  it('an image-to-video prompt on vast opens with the alignment line of the base guide', () => {
    const text = renderH3Prompt(
      { shots: [{ text: 'SHOT-ONE' }], soundscape: 'SOUNDSCAPE', music: 'MUSIC' },
      { alignment: { lastFrame: false, seconds: 4, lastShot: 1 } },
    );
    expect(text).toBe(fixture('base-i2v.txt'));
  });

  it('a first-and-last-frame prompt on vast names the last frame at the clip length to two decimals', () => {
    const text = renderH3Prompt(
      { shots: [{ text: 'SHOT-ONE' }, { text: 'SHOT-TWO', at: 3 }], soundscape: 'SOUNDSCAPE' },
      { alignment: { lastFrame: true, seconds: 6, lastShot: 2 } },
    );
    expect(text).toBe(fixture('base-fl2v.txt'));
  });

  it('the reference form is six sections, each label on its own line', () => {
    expect(renderH3Prompt(REF)).toBe(fixture('ref.txt'));
  });

  it('markers, speaker ids and language tags are checked', () => {
    const context = { form: 'ref' as const, model: 'tela/minimax-h3', references: { images: 2, videos: 0, audios: 1 } };
    expect(() => checkH3Prompt(REF, context)).not.toThrow();
    expect(() => checkH3Prompt({ ...REF, retention: [{ subject: 1, marker: 'fully_copy', text: 'x' }] }, context)).toThrow('takes one of fully_preserved');
    expect(() => checkH3Prompt({ ...REF, retention: [{ audio: 1, marker: 'fully_preserved', text: 'x' }] }, context)).toThrow('takes one of fully_copy');
    expect(() => checkH3Prompt({ ...REF, retention: [{ subject: 1, marker: 'fully_preserved', text: 'she (S1) speaks' }] }, context)).toThrow('no speaker id');
    const second = { text: 'Two.', at: 2 };
    expect(() => checkH3Prompt({ ...REF, shots: [{ text: '<Subject 3> waves.' }, second] }, context)).toThrow('<Subject 3>');
    expect(() => checkH3Prompt({ ...REF, shots: [{ text: 'She says <d>Hallo</d>.' }, second] }, context)).toThrow('language');
    expect(() => checkH3Prompt({ ...REF, shots: [{ text: 'She says <d>[German] Hallo</d>.' }, second] }, context)).not.toThrow();
    expect(() => checkH3Prompt({ ...REF, shots: [{ text: 'One.', at: 1 }, second] }, context)).toThrow('shot 1 has no "at"');
    expect(() => checkH3Prompt({ ...REF, shots: [{ text: 'One.' }, { text: 'Two.', at: 3 }, { text: 'Three.', at: 2 }] }, context)).toThrow('rise strictly');
  });

  it('a base prompt on tela names no <Picture N>: the keyframes are unlabelled', () => {
    expect(() =>
      checkH3Prompt(
        { shots: [{ text: 'The woman of <Picture 1> turns.' }], soundscape: 'Rain.' },
        { form: 'base', model: 'tela/minimax-h3', references: { images: 1, videos: 0, audios: 0 }, unlabelledKeyframes: true },
      ),
    ).toThrow('unlabelled');
  });
});

describe('an H3 prompt in a batch', () => {
  it('ST-186: A base-form prompt with two shots is rendered into the three fields', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const batch = BatchSchema.parse([
      {
        operation: 'textToVideo',
        role: 'video.text_to_video',
        durationSeconds: 5,
        h3: {
          shots: [{ text: 'Live-action, a lighthouse keeper climbs the stairs.' }, { text: 'the camera cuts to the lamp room.', at: 2.5 }],
          soundscape: 'Wind howls against the tower.',
        },
      },
    ]);
    await runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])));
    const prompt = String(fake.videos[0]!.prompt);
    const lines = prompt.split('\n').filter(Boolean);
    expect(lines.map((line) => line.split(':')[0])).toEqual(['integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music']);
    expect(lines[0]).toMatch(/^integrated_multimodal_description: \[Shot 1\] /);
    expect(lines[0]).toContain('[Shot 2] At 00:02.500, the camera cuts to the lamp room.');
    expect(lines[2]).toBe('non_diegetic_music: N/A');
  });

  it('ST-186: A label without a reference is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const image = projectFile(project, 'assets/refs/hero.png', png(1024, 1024));
    const batch = BatchSchema.parse([
      {
        operation: 'referenceToVideo',
        role: 'video.reference_to_video',
        references: [image],
        durationSeconds: 4,
        h3: {
          ...REF,
          subjects: ['the hero in <Picture 1> and <Picture 2>.'],
          audios: [],
          retention: [{ subject: 1, marker: 'fully_preserved', text: 'face' }],
          shots: [{ text: '<Subject 1> waits.' }],
        },
      },
    ]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow(
      'The h3 prompt names <Picture 2>, but the item has 1 image reference',
    );
    expect(fake.calls).toEqual([]);
  });

  it('ST-186: A shot outside the clip is refused', async () => {
    const fake = fakeTela();
    const project = telaProject({ video: 'tela/minimax-h3' });
    const batch = BatchSchema.parse([
      {
        operation: 'textToVideo',
        role: 'video.text_to_video',
        durationSeconds: 4,
        h3: { shots: [{ text: 'One.' }, { text: 'Two.', at: 4.5 }], soundscape: 'Rain.' },
      },
    ]);
    await expect(runBatch(project, batch, telaOptions(fake, modelFolder(['minimax-h3'])))).rejects.toThrow('h3 shot 2 starts at 4.5 s, outside the 4 s clip');
    expect(fake.calls).toEqual([]);
  });

  it('ST-186: An h3 prompt on a Pika model is refused with the right object', async () => {
    const project = telaProject({ video: 'comfyui/minimax-h3-pika' });
    const image = projectFile(project, 'assets/refs/hero.png', png(1024, 1024));
    const batch = BatchSchema.parse([
      { operation: 'referenceToVideo', role: 'video.reference_to_video', references: [image], durationSeconds: 4, h3: REF },
    ]);
    const generated: string[] = [];
    await expect(
      runBatch(project, batch, {
        log: false,
        gpuHandover: false,
        providerFactory: () => {
          throw new Error('nothing is generated');
        },
      }),
    ).rejects.toThrow('comfyui/minimax-h3-pika is a Pika model: give "flex" for it, not "h3".');
    expect(generated).toEqual([]);
  });
});
