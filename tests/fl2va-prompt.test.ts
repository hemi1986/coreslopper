import { mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FLEX_NO_MUSIC,
  checkFl2vaPrompt,
  checkFlexPrompt,
  pikaEndMark,
  pikaFrames,
  renderFl2vaPrompt,
  withFl2vaAlignment,
  type Fl2vaPromptInput,
} from '../packages/core/src/index.ts';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.js';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const fl2va: Fl2vaPromptInput = {
  style: 'Flat pop-art studio look, hard frontal light.',
  shots: [
    [
      'The shot begins exactly on Picture 1: she holds the sticker pizza at chin height.',
      'At about one and a half seconds she spins once, and the shot settles into the final composition.',
    ],
  ],
  soundscape: 'A papery tear, a short whoosh, a radio in the corner plays a faint pop song.',
};

/** A 5 s prompt with an end frame, as a hand-written FL2VA prompt reads. */
const examplePrompt = [
  'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark ' +
    'of the target video; Picture 2 (from Shot 1) aligns with the 5.17-second mark of the target video.',
  'integrated_multimodal_description: [Shot 1] Editorial pop-art photography, flat hard frontal light, a seamless red ' +
    'field. The shot begins exactly on Picture 1: tight portrait framing, lips just touching the tip of the flat sticker ' +
    'pizza held at chin height. At about half a second she bites the sticker and pulls her head back. At about one and a ' +
    'half seconds she spins a full turn on the spot. At about three and a half seconds she lands facing the lens in the ' +
    'pose of Picture 2: arms overhead, her face breaking into a wide open laugh. The shot settles into the final ' +
    'composition of Picture 2 and holds.',
  'overall_soundscape: A crisp papery bite, one short airy whoosh for the spin, a light thump of her landing, and her ' +
    'open laugh over a dry studio room with no reverb.',
  `non_diegetic_music: ${FLEX_NO_MUSIC}`,
].join('\n\n');

describe('Pika Flex frame count and end mark', () => {
  it('rounds to 17n+5 frames at 24 fps like the graph', () => {
    expect([3, 4.4, 5, 8].map(pikaFrames)).toEqual([73, 107, 124, 192]);
    expect([3, 4.4, 5, 8].map(pikaEndMark)).toEqual(['3.04', '4.46', '5.17', '8.00']);
    expect(pikaFrames(0.1)).toBe(5);
    expect(() => pikaFrames(0)).toThrow(/positive duration/);
  });
});

describe('FL2VA prompt schema', () => {
  it('accepts the template example: 5 s with an end frame, music line "none"', () => {
    expect(examplePrompt).toContain(`non_diegetic_music: ${FLEX_NO_MUSIC}`);
    expect(() => checkFl2vaPrompt(examplePrompt, { seconds: 5, lastFrame: true })).not.toThrow();
  });

  it('renders the alignment line from the duration; Picture 2 only with an end frame', () => {
    const both = renderFl2vaPrompt(fl2va, { seconds: 4.4, lastFrame: true });
    expect(both.split('\n')[0]).toBe(
      'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark ' +
        'of the target video; Picture 2 (from Shot 1) aligns with the 4.46-second mark of the target video.',
    );
    const single = renderFl2vaPrompt(fl2va, { seconds: 4.4, lastFrame: false });
    expect(single.split('\n')[0]).toBe(
      'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video.',
    );
    expect(single).toContain('integrated_multimodal_description: [Shot 1] Flat pop-art studio look, hard frontal light. The shot begins');
    expect(single).toContain('overall_soundscape: A papery tear');
    expect(single.endsWith(`non_diegetic_music: ${FLEX_NO_MUSIC}`)).toBe(true);
  });

  it('prepends the alignment line to a raw prompt, but never fixes a wrong one', () => {
    const body = renderFl2vaPrompt(fl2va, { seconds: 3, lastFrame: false }).split('\n\n').slice(1).join('\n\n');
    const fixed = withFl2vaAlignment(body, { seconds: 3, lastFrame: false });
    expect(() => checkFl2vaPrompt(fixed, { seconds: 3, lastFrame: false })).not.toThrow();
    expect(() => checkFl2vaPrompt(examplePrompt, { seconds: 3, lastFrame: true })).toThrow(/expected: .*3\.04-second mark/);
    expect(() => checkFl2vaPrompt(body, { seconds: 3, lastFrame: false })).toThrow(/must start with the alignment line/);
  });

  it('rejects Picture 2 without an end frame and the template score', () => {
    expect(() => checkFl2vaPrompt(examplePrompt, { seconds: 5, lastFrame: false })).toThrow(/Picture 2 has no keyframe/);
    const scored = examplePrompt.replace(FLEX_NO_MUSIC, 'A bright brass figure.');
    expect(() => checkFl2vaPrompt(scored, { seconds: 5, lastFrame: true })).toThrow(/non_diegetic_music must be exactly/);
    // A held shot needs no time marks.
    const held = examplePrompt.replaceAll(/at about/gi, 'around');
    expect(() => checkFl2vaPrompt(held, { seconds: 5, lastFrame: true })).not.toThrow();
  });

  it('never mixes with the Ref2VA Flex schema, in either direction', () => {
    const ref2vaText = [
      'subject_definitions:\n<Subject 1> is the pilot in <Picture 1>.',
      'summary:\n[reference generation] One shot.',
      'retention_analysis:\n<Subject 1>: fully_preserved - helmet.',
      'detailed_description:\nLook.\n\n[Shot 1] At about 1 second the pilot turns.',
      'overall_soundscape:\nHum.',
      `non_diegetic_music:\n${FLEX_NO_MUSIC}`,
    ].join('\n\n');
    expect(() => checkFlexPrompt(ref2vaText, 1)).not.toThrow();
    expect(() => checkFl2vaPrompt(ref2vaText, { seconds: 3, lastFrame: false })).toThrow(/Ref2VA schema in an FL2VA prompt/);
    expect(() => checkFlexPrompt(examplePrompt, 2)).toThrow(/FL2VA schema in a Ref2VA prompt/);
  });
});

/** A PNG header with the given size: enough for imageSize(). */
function png(width: number, height: number): Buffer {
  const data = Buffer.alloc(33);
  data.writeUInt32BE(0x89504e47, 0);
  data.writeUInt32BE(0x0d0a1a0a, 4);
  data.writeUInt32BE(13, 8);
  data.write('IHDR', 12);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}

function target(choice?: Record<string, unknown>): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-fl2va-'));
  temporary.push(root);
  writeFileSync(join(root, 'start.png'), png(928, 1632));
  writeFileSync(join(root, 'end.png'), png(928, 1632));
  return {
    label: 'project',
    config: {
      kind: 'episode',
      providers: { image: 'comfyui', video: 'comfyui' },
      ...(choice ? { model_choice: choice } : {}),
      models: {},
      formats: { master: { id: '9x16', width: 1080, height: 1920 } },
      batch_cap_usd: undefined,
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

describe('FL2VA batch items', () => {
  const item = {
    operation: 'firstLastFrameToVideo',
    role: 'video.first_last_frame',
    references: ['start.png', 'end.png'],
    durationSeconds: 5,
    params: {},
    fl2va,
  };

  it('renders "fl2va" with its alignment line and runs on the Max graph, the local default, on its pika preset', async () => {
    const batch = BatchSchema.parse([item]);
    expect(batch[0]!.prompt).toContain('Picture 2 (from Shot 1) aligns with the 5.17-second mark');
    const [entry] = await runBatch(target(), batch, { dryRun: true, log: false });
    expect(entry?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(entry?.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 0.92, better_sound: false });
    expect(entry?.resolved.prompt).toContain('Picture 2 (from Shot 1) aligns with the 5.17-second mark');
  });

  it('runs a pick of the earlier id minimax-h3-pika on the Max graph too', async () => {
    const earlier = target({ video: { provider: 'comfyui', model: 'minimax-h3-pika' } });
    const [entry] = await runBatch(earlier, BatchSchema.parse([item]), { dryRun: true, log: false });
    expect(entry?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(entry?.resolved.params).toMatchObject({ speed: 'Pika Flex', megapixels: 0.92, better_sound: false });
  });

  it('stops when the end frame has another aspect than the start frame, instead of fitting it without a word', async () => {
    const other = target();
    writeFileSync(join(other.paths.root, 'wide.png'), png(1632, 928));
    const wide = BatchSchema.parse([{ ...item, references: ['start.png', 'wide.png'] }]);
    await expect(runBatch(other, wide, { dryRun: true, log: false })).rejects.toThrow(
      /end frame wide\.png is 1632x928, the start frame start\.png 928x1632\. Both frames need the same aspect ratio/,
    );
    const close = target();
    writeFileSync(join(close.paths.root, 'end.png'), png(930, 1632));
    await expect(runBatch(close, BatchSchema.parse([item]), { dryRun: true, log: false })).resolves.toHaveLength(1);
  });

  it('rejects "fl2va" off the Max graph, without a duration, or next to another prompt', async () => {
    // LTX and plain MiniMax H3 have no FL2VA prompt: the message names the model that takes it.
    const ltx = target({ video: { provider: 'comfyui', model: 'ltx-2.5' } });
    await expect(runBatch(ltx, BatchSchema.parse([item]), { dryRun: true, log: false })).rejects.toThrow(
      /"fl2va" prompts need the Max graph; this item runs comfyui\/.*pick comfyui \/ minimax-h3-max as the video model/,
    );
    const plain = target({ video: { provider: 'comfyui', model: 'minimax-h3' } });
    await expect(runBatch(plain, BatchSchema.parse([item]), { dryRun: true, log: false })).rejects.toThrow(
      /gives "fl2va", which only the Max graph takes \(comfyui \/ minimax-h3-max\)/,
    );
    expect(() => BatchSchema.parse([{ ...item, durationSeconds: undefined }])).toThrow(/needs durationSeconds/);
    expect(() => BatchSchema.parse([{ ...item, prompt: 'x' }])).toThrow(/exactly one of/);
    expect(() => BatchSchema.parse([{ ...item, operation: 'referenceToVideo' }])).toThrow(/only for imageToVideo and firstLastFrameToVideo/);
  });
});
