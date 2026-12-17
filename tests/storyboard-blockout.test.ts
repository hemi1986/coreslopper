/**
 * ST-222: a storyboard shot plans a blockout (`blockout: true`) – only an AI clip that is no lip-sync shot and names
 * no camera shot (ADR 0073 decision 6).
 */
import { describe, expect, it } from 'vitest';
import {
  CharacterBibleSchema,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  resolveStoryboard,
  type Timing,
} from '@coreslopper/core';

const style = StyleBibleSchema.parse({
  name: 'blockout',
  palette: { background: '#101010', text: '#ffffff' },
  typography: { body: { family: 'Inter', weight: 400 } },
});

const characters = CharacterBibleSchema.parse({
  version: 1,
  characters: [
    { id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' },
    { id: 'teo', name: 'Teo', description: 'A man with a lantern.' },
  ],
});

const timing: Timing = {
  version: 1,
  audio: { path: 'audio/song.wav', duration: 8, sampleRate: 48_000 },
  beats: [],
  downbeats: [],
  onsets: [],
  energy: { hop: 512, fps: 10, values: [0] },
  sections: [{ id: 'verse', label: 'verse', start: 0, end: 8, confidence: 1, sources: [] }],
  lines: [],
  meta: { generator: 'test' },
};

function resolveShot(extra: Record<string, unknown> = {}, id = 'shot-004') {
  const shot = {
    id,
    section: 'verse',
    start: { type: 'time', seconds: 0 },
    end: { type: 'time', seconds: 8 },
    source: 'ai-clip',
    description: 'A cinematic moment.',
    prompts: { keyframe: 'k.png', video: 'slow move' },
    refs: { characters: ['mara', 'teo'] },
    ...extra,
  };
  return resolveStoryboard(StoryboardSchema.parse({ version: 1, shots: [shot] }), timing, style, characters, 30);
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

describe('storyboard blockout', () => {
  it('ST-222: A shot that plans a blockout validates', () => {
    const resolved = resolveShot({ blockout: true });

    expect(resolved.shots).toHaveLength(1);
    expect(resolved.shots[0]!.blockout).toBe(true);
  });

  it('ST-222: A blockout and a camera shot on one shot are refused', () => {
    const text = message(() => resolveShot({ blockout: true, cameraShot: 'dolly-zoom' }));

    expect(text).toBe('shot-004: a shot plans a blockout or names a camera shot, not both');
  });

  it('ST-222: A lip-sync shot cannot plan a blockout', () => {
    const text = message(() => resolveShot({ id: 'shot-007', blockout: true, lipSync: { character: 'mara' } }));

    expect(text).toBe('shot-007: only an AI clip without lip-sync plans a blockout');
  });

  it('ST-222: A motion shot cannot plan a blockout', () => {
    const text = message(() =>
      resolveShot({ id: 'shot-002', source: 'motion', motion: { component: 'TitleCard' }, blockout: true }),
    );

    expect(text).toBe('shot-002: only an AI clip without lip-sync plans a blockout');
  });
});
