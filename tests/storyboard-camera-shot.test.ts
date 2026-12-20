/**
 * ST-212: a storyboard shot names a camera shot of the shot library – one slug of the catalog in core, valid only
 * on an AI clip that is no lip-sync shot, with enough characters on screen for the shot's subjects.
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
  name: 'shot-library',
  palette: { background: '#101010', text: '#ffffff' },
  typography: { body: { family: 'Inter', weight: 400 } },
});

const characters = CharacterBibleSchema.parse({
  version: 1,
  characters: [{ id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' }],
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
    refs: { characters: ['mara'] },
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

describe('storyboard camera shots', () => {
  it('ST-212: A shot with a known camera shot validates', () => {
    const resolved = resolveShot({ cameraShot: 'dolly-zoom', refs: { characters: ['mara'] } });

    expect(resolved.shots).toHaveLength(1);
    expect(resolved.shots[0]!.cameraShot).toBe('dolly-zoom');
  });

  it('refuses a cameraRoute without a camera shot', () => {
    expect(message(() => resolveShot({ cameraRoute: 'reference' }))).toBe('shot-004: cameraRoute needs a cameraShot');
  });

  it('ST-212: An unknown camera shot is refused with the known ones', () => {
    const text = message(() => resolveShot({ cameraShot: 'bullet-time' }));

    expect(text).toContain('shot-004: unknown camera shot bullet-time');
    expect(text).toMatch(/known camera shots/i);
    expect(text).toContain('dolly-zoom');
  });

  it('ST-212: A motion or lip-sync shot cannot name a camera shot', () => {
    const lipSync = message(() =>
      resolveShot({ id: 'shot-007', cameraShot: 'orbit-360', lipSync: { character: 'mara' } }),
    );
    expect(lipSync).toContain('shot-007: only an AI clip without lip-sync takes a camera shot');

    const motion = message(() =>
      resolveShot({ id: 'shot-002', source: 'motion', motion: { component: 'TitleCard' }, cameraShot: 'orbit-360' }),
    );
    expect(motion).toContain('shot-002: only an AI clip without lip-sync takes a camera shot');
  });

  it('ST-212: A camera shot of two subjects needs two characters on screen', () => {
    const text = message(() =>
      resolveShot({ id: 'shot-009', cameraShot: 'whip-pan', refs: { characters: ['mara'] } }),
    );

    expect(text).toContain('shot-009: the camera shot whip-pan needs 2 characters on screen, the shot has 1');
  });
});
