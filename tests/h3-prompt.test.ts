// ST-186: an H3 prompt is checked and rendered for plain MiniMax H3 models. The layout is pinned by the skeletons in
// tests/fixtures/h3/, copied from MiniMax's two prompt-writing guides without their text (HS-300); the scenarios run
// through `runBatch` on the vast models of the catalog, with a recording provider in place of the rented GPU.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkH3Prompt, renderH3Prompt, type H3Prompt } from '@coreslopper/core';
import { MockProvider, type Provider, type ProviderInput } from '@coreslopper/providers';
import { BatchSchema, runBatch, type BatchRunOptions, type BatchTarget } from '../packages/cli/src/generate.ts';

/** A project whose model choice names `provider/model` per group. */
function project(choice: Record<string, string>): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-h3-'));
  mkdirSync(join(root, 'assets', 'refs'), { recursive: true });
  writeFileSync(join(root, 'assets', 'refs', 'hero.png'), 'png');
  const model_choice = Object.fromEntries(Object.entries(choice).map(([group, pick]) => [group, { provider: pick.split('/')[0], model: pick.split('/')[1] }]));
  return {
    label: 'project',
    config: {
      providers: { image: 'mock', video: 'mock' },
      models: {},
      formats: { master: { id: 'master', aspect: '16:9', width: 1920, height: 1080, fps: 24 }, derivatives: [] },
      batch_cap_usd: undefined,
      kind: 'music-video',
      model_choice,
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 1.25, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

/** Batch options whose provider records every generation and answers like the mock. */
function recording(): { calls: ProviderInput[]; options: BatchRunOptions } {
  const calls: ProviderInput[] = [];
  const factory = (): Provider => {
    const mock = new MockProvider();
    return new Proxy(mock, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        if (typeof value !== 'function' || key === 'cacheKey') return value;
        return (input: ProviderInput) => {
          calls.push(input);
          return value.call(target, input);
        };
      },
    });
  };
  return { calls, options: { log: false, providerFactory: factory, cacheKey: { test: Math.random() } } };
}

/** A Flex prompt, which a plain H3 model refuses. */
const FLEX = {
  subjects: [{ is: 'the hero', picture: 1, role: 'identity anchor', features: 'red cape', avoid: 'the white backdrop of <Picture 1>' }],
  summary: 'A four-second single shot: he lifts his head.',
  retention: [{ subject: 1, appears: '[Shot 1]', label: 'fully_preserved', note: 'face, cape' }],
  backgrounds: [{ picture: 1, label: 'weak_reference', note: 'its backdrop is discarded' }],
  style: 'Realistic live-action look, cool night light.',
  shots: [['The camera holds on <Subject 1>.', 'At about three seconds he lifts his head.']],
  soundscape: 'Soft room tone.',
};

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

  it('(ST-208) the frames a clip is anchored to are defined after the subjects and kept in the retention analysis', () => {
    const text = renderH3Prompt({
      subjects: ['the woman in <Picture 1>.'],
      pictures: [
        { picture: 1, text: 'the first frame of [Shot 1], showing FIRST.' },
        { picture: 2, text: 'the last frame of [Shot 1], showing LAST.' },
      ],
      summary: { tasks: ['keyframe completion'], text: 'SUMMARY' },
      retention: [
        { subject: 1, shots: [1], marker: 'fully_preserved', text: 'KEPT-ONE' },
        { picture: 1, marker: 'fully_preserved', text: 'KEPT-FIRST' },
        { picture: 2, marker: 'fully_preserved', text: 'KEPT-LAST' },
      ],
      shots: [{ text: 'SHOT-ONE' }],
      soundscape: 'SOUNDSCAPE',
    });
    expect(text.split('\n\n')[0]).toBe(
      [
        'subject_definitions:',
        '<Subject 1> is the woman in <Picture 1>.',
        '<Picture 1> is the first frame of [Shot 1], showing FIRST.',
        '<Picture 2> is the last frame of [Shot 1], showing LAST.',
      ].join('\n'),
    );
    expect(text).toContain('<Picture 1>: fully_preserved - KEPT-FIRST\n<Picture 2>: fully_preserved - KEPT-LAST');
  });

  it('(ST-208) a picture entry needs its definition, a subject marker and a reference', () => {
    const context = { form: 'ref' as const, model: 'vast/minimax-h3', references: { images: 2, videos: 0, audios: 0 } };
    const frames: H3Prompt = {
      subjects: ['the woman in <Picture 1>.'],
      pictures: [{ picture: 1, text: 'the first frame of [Shot 1].' }, { picture: 2, text: 'the last frame of [Shot 1].' }],
      summary: { tasks: ['keyframe completion'], text: 'SUMMARY' },
      retention: [{ picture: 2, marker: 'fully_preserved', text: 'x' }],
      shots: [{ text: 'SHOT-ONE' }],
      soundscape: 'SOUNDSCAPE',
    };
    expect(() => checkH3Prompt(frames, context)).not.toThrow();
    expect(() => checkH3Prompt({ ...frames, pictures: [frames.pictures![0]!] }, context)).toThrow('which "pictures" does not define');
    expect(() => checkH3Prompt({ ...frames, retention: [{ picture: 2, marker: 'fully_copy', text: 'x' }] }, context)).toThrow('takes one of fully_preserved');
    expect(() => checkH3Prompt({ ...frames, retention: [{ picture: 2, subject: 1, marker: 'fully_preserved', text: 'x' }] }, context)).toThrow('one subject, one audio or one picture');
    expect(() => checkH3Prompt(frames, { ...context, references: { images: 1, videos: 0, audios: 0 } })).toThrow('defines <Picture 2>, but the item has 1 image reference');
  });

  it('markers, speaker ids and language tags are checked', () => {
    const context = { form: 'ref' as const, model: 'vast/minimax-h3-lipsync', references: { images: 2, videos: 0, audios: 1 } };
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
});

describe('an H3 prompt in a batch', () => {
  it('ST-186: A base-form prompt with two shots is rendered into the three fields', async () => {
    const { calls, options } = recording();
    const target = project({ video: 'vast/minimax-h3' });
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
    await runBatch(target, batch, options);
    const prompt = String(calls[0]!.prompt);
    const lines = prompt.split('\n').filter(Boolean);
    expect(lines.map((line) => line.split(':')[0])).toEqual(['integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music']);
    expect(lines[0]).toMatch(/^integrated_multimodal_description: \[Shot 1\] /);
    expect(lines[0]).toContain('[Shot 2] At 00:02.500, the camera cuts to the lamp room.');
    expect(lines[2]).toBe('non_diegetic_music: N/A');
  });

  it('ST-186: A label without a reference is refused', async () => {
    const { calls, options } = recording();
    const target = project({ video: 'vast/minimax-h3' });
    const image = 'assets/refs/hero.png';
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
    await expect(runBatch(target, batch, options)).rejects.toThrow('The h3 prompt names <Picture 2>, but the item has 1 image reference');
    expect(calls).toEqual([]);
  });

  it('(ST-208) A first/last-frame clip on vast takes the reference form, its frames as <Picture 1> and <Picture 2>', async () => {
    const { calls, options } = recording();
    const target = project({ video: 'vast/minimax-h3' });
    writeFileSync(join(target.paths.root, 'assets', 'refs', 'end.png'), 'png');
    const frames = { operation: 'firstLastFrameToVideo', role: 'video.first_last_frame', references: ['assets/refs/hero.png', 'assets/refs/end.png'], durationSeconds: 5 };
    const h3 = {
      subjects: ['the hero in <Picture 1>.'],
      pictures: [{ picture: 1, text: 'the first frame of [Shot 1].' }, { picture: 2, text: 'the last frame of [Shot 1].' }],
      summary: { tasks: ['keyframe completion'], text: 'The hero walks from <Picture 1> to <Picture 2>.' },
      retention: [{ picture: 1, marker: 'fully_preserved', text: 'the opening frame' }, { picture: 2, marker: 'fully_preserved', text: 'the closing frame' }],
      shots: [{ text: 'The shot begins from <Picture 1>; <Subject 1> walks to the door and ends on <Picture 2>.' }],
      soundscape: 'Steps on wood.',
    };
    await runBatch(target, BatchSchema.parse([{ ...frames, h3 }]), options);
    expect(calls[0]!.model).toBe('h3-flf2v');
    expect(String(calls[0]!.prompt)).toMatch(/^subject_definitions:\n<Subject 1> is the hero in <Picture 1>\.\n<Picture 1> is the first frame/);

    const base = { shots: [{ text: 'The hero walks to the door.' }], soundscape: 'Steps on wood.' };
    await expect(runBatch(target, BatchSchema.parse([{ ...frames, h3: base }]), recording().options)).rejects.toThrow(
      'takes the reference form of the h3 prompt here',
    );
  });

  it('(ST-209) the local plain H3 model takes the h3 prompt like vast and refuses a Flex prompt', async () => {
    const { calls, options } = recording();
    const target = project({ video: 'comfyui/minimax-h3' });
    const h3 = { shots: [{ text: 'Live-action, a lighthouse keeper climbs the stairs.' }], soundscape: 'Wind.' };
    await runBatch(target, BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', durationSeconds: 5, h3 }]), options);
    expect(calls[0]!.model).toBe('h3-t2v');
    expect(String(calls[0]!.prompt)).toMatch(/^integrated_multimodal_description: \[Shot 1\] Live-action/);

    const flex = BatchSchema.parse([{ operation: 'referenceToVideo', role: 'video.reference_to_video', references: ['assets/refs/hero.png'], durationSeconds: 4, flex: FLEX }]);
    await expect(runBatch(target, flex, recording().options)).rejects.toThrow('comfyui/minimax-h3 runs plain MiniMax H3');
    const untimed = BatchSchema.parse([{ operation: 'textToVideo', role: 'video.text_to_video', h3 }]);
    await expect(runBatch(target, untimed, recording().options)).rejects.toThrow('h3-t2v needs durationSeconds');
  });

  it('ST-186: A shot outside the clip is refused', async () => {
    const { calls, options } = recording();
    const target = project({ video: 'vast/minimax-h3' });
    const batch = BatchSchema.parse([
      {
        operation: 'textToVideo',
        role: 'video.text_to_video',
        durationSeconds: 4,
        h3: { shots: [{ text: 'One.' }, { text: 'Two.', at: 4.5 }], soundscape: 'Rain.' },
      },
    ]);
    await expect(runBatch(target, batch, options)).rejects.toThrow('h3 shot 2 starts at 4.5 s, outside the 4 s clip');
    expect(calls).toEqual([]);
  });

  it('an h3 prompt on a model without the H3 form is refused, and the message says what the model takes', async () => {
    const { calls, options } = recording();
    const target = project({ video: 'higgsfield/happy-wan' });
    const batch = BatchSchema.parse([
      { operation: 'referenceToVideo', role: 'video.reference_to_video', references: ['assets/refs/hero.png'], durationSeconds: 4, h3: REF },
    ]);
    await expect(runBatch(target, batch, options)).rejects.toThrow('higgsfield/happy-wan takes no h3 prompt: give "prompt" for it.');
    expect(calls).toEqual([]);
  });
});
