/**
 * ST-213: a storyboard shot names the second of its clip it starts on (`clipIn`) – zero or more seconds, only on an
 * AI clip or footage shot; the resolved shot carries it.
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
  name: 'clip-in-point',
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

describe('storyboard clip in-points', () => {
  it('ST-213: A shot with a clip in-point validates', () => {
    const resolved = resolveShot({ clipIn: 2.5 });

    expect(resolved.shots).toHaveLength(1);
    expect(resolved.shots[0]!.clipIn).toBe(2.5);
  });

  it('ST-213: A negative clip in-point is refused', () => {
    const text = message(() => resolveShot({ clipIn: -1 }));

    expect(text).toContain('shot-004');
    expect(text).toContain('clipIn');
  });

  it('ST-213: A motion shot has no clip in-point', () => {
    const text = message(() =>
      resolveShot({ id: 'shot-002', source: 'motion', motion: { component: 'TitleCard' }, clipIn: 1 }),
    );

    expect(text).toContain('shot-002: only an AI clip or footage shot takes clipIn');
  });
});
