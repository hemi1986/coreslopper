/**
 * ST-234: a storyboard shot names up to three guide frames (`guideFrames`), pictures its AI clip passes through at a
 * moment of the song or script.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CharacterBibleSchema,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  resolveStoryboard,
  type Timing,
} from '@coreslopper/core';

const style = StyleBibleSchema.parse({
  name: 'guide-frames',
  palette: { background: '#101010', text: '#ffffff' },
  typography: { body: { family: 'Inter', weight: 400 } },
});

const characters = CharacterBibleSchema.parse({
  version: 1,
  characters: [{ id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' }],
});

const timing: Timing = {
  version: 1,
  audio: { path: 'audio/song.wav', duration: 20, sampleRate: 48_000 },
  beats: [],
  downbeats: [],
  onsets: [],
  energy: { hop: 512, fps: 10, values: [0] },
  sections: [{ id: 'verse', label: 'verse', start: 0, end: 20, confidence: 1, sources: [] }],
  lines: [],
  meta: { generator: 'test' },
};

const at = (seconds: number) => ({ type: 'time', seconds });
const guideFrame = (seconds: number) => ({ at: at(seconds), prompt: `Mara at ${seconds} s` });

function shot(id: string, start: number, end: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    section: 'verse',
    start: at(start),
    end: at(end),
    source: 'ai-clip',
    description: 'A cinematic moment.',
    prompts: { keyframe: 'k.png', video: 'slow move' },
    refs: { characters: ['mara'] },
    ...extra,
  };
}

/** A storyboard whose "shot-004" runs from 12 s to 17 s. */
function resolve(extra: Record<string, unknown> = {}) {
  const shots = [shot('shot-001', 0, 12), shot('shot-004', 12, 17, extra), shot('shot-005', 17, 20)];
  return resolveStoryboard(StoryboardSchema.parse({ version: 1, shots }), timing, style, characters, 30);
}

function message(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).message;
  }
  throw new Error('expected a ValidationError');
}

describe('storyboard guide frames', () => {
  it('ST-234: A shot with guide frames validates', () => {
    const resolved = resolve({ guideFrames: [guideFrame(14), guideFrame(16)] });

    expect(resolved.shots[1]!.guideFrames).toEqual([
      { at: { type: 'time', seconds: 14 }, prompt: 'Mara at 14 s', afterStartSeconds: 2 },
      { at: { type: 'time', seconds: 16 }, prompt: 'Mara at 16 s', afterStartSeconds: 4 },
    ]);
    expect(resolved.shots[0]!.guideFrames).toBeUndefined();
  });

  it('ST-234: A guide frame outside its shot is refused', () => {
    expect(message(() => resolve({ guideFrames: [guideFrame(17.5)] }))).toBe(
      "shot-004: guide frame 1 lies at 17.5 s, after the shot's end at 17 s",
    );
  });

  it('accepts a guide frame at the end of its shot', () => {
    const resolved = resolve({ guideFrames: [guideFrame(17)] });

    expect(resolved.shots[1]!.guideFrames![0]!.afterStartSeconds).toBe(5);
  });

  it('ST-234: Guide frames too close, out of order or too many are refused', () => {
    const refusal = (...seconds: number[]) => message(() => resolve({ guideFrames: seconds.map(guideFrame) }));

    expect(refusal(14, 14.3)).toBe('shot-004: guide frame 2 lies 0.3 s after guide frame 1; at least 0.5 s');
    expect(refusal(12.2)).toBe("shot-004: guide frame 1 lies 0.2 s after the shot's start; at least 0.5 s");
    expect(refusal(13, 14, 15, 16)).toBe('shot-004: a shot names at most three guide frames, got 4');
    expect(refusal(16, 14)).toBe('shot-004: guide frame 2 lies -2 s after guide frame 1; at least 0.5 s');
  });

  it('ST-234: A shot of another kind refuses guide frames', () => {
    const guideFrames = [guideFrame(14)];
    const others: Record<string, unknown>[] = [
      { lipSync: { character: 'mara' } },
      { cameraShot: 'dolly-zoom' },
      { blockout: true },
      { chaining: { enabled: true, from: 'shot-001' } },
      { source: 'motion', motion: { component: 'TitleCard' } },
    ];

    for (const other of others) {
      expect(message(() => resolve({ ...other, guideFrames })), JSON.stringify(other)).toBe(
        'shot-004: only an AI clip without lip-sync, camera shot, blockout and chaining names guide frames',
      );
      // Each of these shots validates without guide frames, so the refusal is about them alone.
      expect(resolve(other).shots).toHaveLength(3);
    }
  });

  it('accepts guide frames on a shot whose chaining is off', () => {
    const resolved = resolve({ chaining: { enabled: false, from: 'shot-001' }, guideFrames: [guideFrame(14)] });

    expect(resolved.shots[1]!.guideFrames).toHaveLength(1);
  });

  it('accepts three guide frames exactly 0.5 s apart from the start and each other', () => {
    // 12.7 - 12.2 is 0.4999999999999982 in floating point.
    const shots = [shot('shot-001', 0, 11.7), shot('shot-004', 11.7, 17, { guideFrames: [12.2, 12.7, 13.2].map(guideFrame) })];
    const storyboard = StoryboardSchema.parse({ version: 1, shots: [...shots, shot('shot-005', 17, 20)] });

    const resolved = resolveStoryboard(storyboard, timing, style, characters, 30);

    expect(resolved.shots[1]!.guideFrames).toHaveLength(3);
  });

  it('refuses an empty list of guide frames and a guide frame without a prompt', () => {
    expect(() => resolve({ guideFrames: [] })).toThrow();
    expect(() => resolve({ guideFrames: [{ at: at(14) }] })).toThrow();
    expect(() => resolve({ guideFrames: [{ at: at(14), prompt: '' }] })).toThrow();
    expect(() => resolve({ guideFrames: [{ at: at(14), prompt: '   ' }] })).toThrow('prompt must not be blank');
    expect(() => resolve({ guideFrames: [{ at: at(14), prompt: ' \n\t' }] })).toThrow('prompt must not be blank');
  });

  it('keeps the prompt of a guide frame as written', () => {
    const resolved = resolve({ guideFrames: [{ at: at(14), prompt: ' Mara turns.\n' }] });

    expect(resolved.shots[1]!.guideFrames![0]!.prompt).toBe(' Mara turns.\n');
  });

  it('warns about the explicit time anchor of a guide frame', () => {
    const symbolic = (id: string) => ({ start: { type: 'section', id }, end: { type: 'section', id, edge: 'end' } });
    const whole = shot('shot-001', 0, 20, { ...symbolic('verse'), guideFrames: [guideFrame(2)] });

    const resolved = resolveStoryboard(StoryboardSchema.parse({ version: 1, shots: [whole] }), timing, style, characters, 30);

    expect(resolved.warnings).toEqual(['Shot "shot-001" uses an explicit time anchor; prefer a symbolic anchor.']);
  });

  it('matches the generated storyboard JSON Schema file', () => {
    const committed = JSON.parse(readFileSync(join(process.cwd(), 'schema/storyboard.schema.json'), 'utf8'));

    expect(JSON.stringify(committed)).toBe(
      JSON.stringify(z.toJSONSchema(StoryboardSchema, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' })),
    );
  });
});

describe('storyboard end keyframes', () => {
  it('accepts an end keyframe on an AI clip with a keyframe prompt', () => {
    const resolved = resolve({ prompts: { keyframe: 'k', video: 'v', endKeyframe: 'Mara now sits.' } });
    expect(resolved.shots[1]!.prompts?.endKeyframe).toBe('Mara now sits.');
  });

  it('refuses an end keyframe beside guide frames, a camera shot or chaining', () => {
    const prompts = { keyframe: 'k', video: 'v', endKeyframe: 'Mara now sits.' };
    for (const other of [{ guideFrames: [guideFrame(14)] }, { cameraShot: 'dolly-zoom' }, { chaining: { enabled: true, from: 'shot-001' } }]) {
      expect(message(() => resolve({ ...other, prompts })), JSON.stringify(other)).toBe(
        'shot-004: only an AI clip without lip-sync, camera shot, blockout, guide frames and chaining names prompts.endKeyframe',
      );
    }
  });
});
