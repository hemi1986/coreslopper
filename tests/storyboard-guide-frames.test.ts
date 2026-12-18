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

describe('storyboard guide frames', () => {
  it('ST-234: A shot with guide frames validates', () => {
    const resolved = resolve({ guideFrames: [guideFrame(14), guideFrame(16)] });

    expect(resolved.shots[1]!.guideFrames).toEqual([
      { at: { type: 'time', seconds: 14 }, prompt: 'Mara at 14 s', afterStartSeconds: 2 },
      { at: { type: 'time', seconds: 16 }, prompt: 'Mara at 16 s', afterStartSeconds: 4 },
    ]);
    expect(resolved.shots[0]!.guideFrames).toBeUndefined();
  });

  it('matches the generated storyboard JSON Schema file', () => {
    const committed = JSON.parse(readFileSync(join(process.cwd(), 'schema/storyboard.schema.json'), 'utf8'));

    expect(JSON.stringify(committed)).toBe(
      JSON.stringify(z.toJSONSchema(StoryboardSchema, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' })),
    );
  });
});
