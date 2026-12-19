/**
 * ST-258: a storyboard shot can be a world shot (shot source `world`) – ADR 0075 decision 4. It names exactly one set,
 * the set has a set world, and it shows no character and has none of an AI clip's inputs.
 */
import { describe, expect, it } from 'vitest';
import {
  CharacterBibleSchema,
  SetBibleSchema,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  resolveStoryboard,
  type Timing,
} from '@coreslopper/core';
import { isAiShot } from '../packages/cli/src/assets-plan.ts';
import { buildShotItems } from '../packages/cli/src/queue.ts';

const style = StyleBibleSchema.parse({
  name: 'world',
  palette: { background: '#101010', text: '#ffffff' },
  typography: { body: { family: 'Inter', weight: 400 } },
});

const characters = CharacterBibleSchema.parse({
  version: 1,
  characters: [{ id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' }],
});

const sets = SetBibleSchema.parse({
  version: 1,
  sets: [
    { id: 'hangar', name: 'Hangar', description: 'A hangar.', prompt: 'Hangar.', world: 'sets/hangar/world/venue.yaml' },
    { id: 'street', name: 'Street', description: 'A street.', prompt: 'Street.' },
  ],
  props: [{ id: 'lantern', name: 'Lantern', description: 'A brass lantern.' }],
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

function worldShot(extra: Record<string, unknown> = {}, id = 'shot-003', set: string | null = 'hangar') {
  return {
    id,
    section: 'verse',
    start: { type: 'time', seconds: 0 },
    end: { type: 'time', seconds: 8 },
    source: 'world',
    description: 'The hangar door rises.',
    refs: { sets: set === null ? [] : [set] },
    ...extra,
  };
}

function resolve(shot: Record<string, unknown>) {
  return resolveStoryboard(StoryboardSchema.parse({ version: 1, shots: [shot] }), timing, style, characters, 30, 1, { sets });
}

/** Every problem the refusal reports: its message, then its details. */
function problems(run: () => unknown): string[] {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return [(error as ValidationError).message, ...(error as ValidationError).details];
  }
  throw new Error('expected a ValidationError');
}

describe('storyboard world shot', () => {
  it('ST-258: A world shot in a set with a set world validates', () => {
    const resolved = resolve(worldShot());

    expect(resolved.shots).toHaveLength(1);
    expect(resolved.shots[0]!.source).toBe('world');
    expect(resolved.shots[0]!.durationInFrames).toBe(240);
  });

  it('ST-258: A world shot in a set without a set world is refused', () => {
    expect(problems(() => resolve(worldShot({}, 'shot-003', 'street')))).toEqual([
      'shot-003: a world shot needs a set with a set world, and street has none',
    ]);
  });

  it('ST-258: A world shot that shows a character is refused', () => {
    expect(problems(() => resolve(worldShot({ refs: { sets: ['hangar'], characters: ['mara'] } })))).toEqual([
      'shot-003: a world shot shows no character (mara)',
    ]);
  });

  it('ST-258: A world shot with a camera shot is refused', () => {
    expect(problems(() => resolve(worldShot({ cameraShot: 'crane-rise' })))).toEqual([
      'shot-003: a world shot has no cameraShot – its camera is in the world direction',
    ]);
  });

  it('a world shot: A world shot names exactly one set', () => {
    expect(problems(() => resolve(worldShot({}, 'shot-003', null)))).toEqual([
      'shot-003: a world shot names exactly one set in refs.sets, and this one names none',
    ]);
    expect(problems(() => resolve(worldShot({ refs: { sets: ['hangar', 'street'] } })))).toEqual([
      'shot-003: a world shot names exactly one set in refs.sets, and this one names 2 (hangar, street)',
    ]);
  });

  it('a world shot: A lip-sync shot is no world shot, and its character shows', () => {
    expect(problems(() => resolve(worldShot({ lipSync: { character: 'mara' } })))).toEqual([
      'shot-003: a world shot shows no character (mara)',
      'shot-003: a world shot is no lip-sync shot',
    ]);
  });

  it('a world shot: A world shot refuses props, prompts, asset, layers, blockout, guide frames, chaining and clipIn', () => {
    const found = problems(() =>
      resolve(
        worldShot({
          refs: { sets: ['hangar'], props: ['lantern'] },
          prompts: { keyframe: 'k', video: 'v' },
          asset: 'assets/clips/shot-003.mp4',
          layers: [{ type: 'motion', component: 'Grid' }],
          blockout: true,
          guideFrames: [{ at: { type: 'time', seconds: 2 }, prompt: 'g' }],
          chaining: { enabled: true, from: 'shot-002' },
          clipIn: 1,
        }),
      ),
    );

    expect(found).toEqual([
      'shot-003: a world shot names no prop (lantern)',
      'shot-003: a world shot has no prompts',
      'shot-003: a world shot has no asset',
      'shot-003: a world shot has no layers',
      'shot-003: a world shot plans no blockout',
      'shot-003: a world shot has no guide frames',
      'shot-003: a world shot is not chained',
      'shot-003: a world shot has no clipIn',
    ]);
  });

  it('a world shot: Every broken rule is reported with the shot id', () => {
    const found = problems(() =>
      resolve(worldShot({ refs: { sets: ['street'], characters: ['mara'] }, cameraShot: 'crane-rise' })),
    );

    expect(found).toEqual([
      'shot-003: a world shot needs a set with a set world, and street has none',
      'shot-003: a world shot shows no character (mara)',
      'shot-003: a world shot has no cameraShot – its camera is in the world direction',
    ]);
  });

  it('a world shot: A world shot has no motion', () => {
    expect(problems(() => resolve(worldShot({ motion: { component: 'Grid' } })))).toEqual([
      'shot-003: a world shot has no motion – it plays its world render',
    ]);
  });

  it('a world shot: No shot chains from a world shot', () => {
    const board = StoryboardSchema.parse({
      version: 1,
      shots: [
        worldShot({ end: { type: 'time', seconds: 4 } }),
        {
          id: 'shot-004',
          section: 'verse',
          start: { type: 'time', seconds: 4 },
          end: { type: 'time', seconds: 8 },
          source: 'ai-clip',
          description: 'The door is open.',
          prompts: { keyframe: 'k', video: 'v' },
          chaining: { enabled: true, from: 'shot-003' },
        },
      ],
    });

    expect(problems(() => resolveStoryboard(board, timing, style, characters, 30, 1, { sets }))).toEqual([
      `Shot "shot-004" chains from world shot "shot-003" – a world shot's clip comes from world render, not the queue.`,
    ]);
  });

  it('a world shot: A world shot lasts at least 2 frames', () => {
    const short = worldShot({ end: { type: 'time', seconds: 0.04 } });

    expect(problems(() => resolve(short))).toEqual(['shot-003: a world shot lasts at least 2 frames, and this one lasts 1']);
  });

  it('a world shot: A world shot is no AI shot and gets no queue item', async () => {
    expect(isAiShot({ source: 'world' })).toBe(false);
    const project = {
      paths: { root: '/nonexistent', assets: '/nonexistent/assets' },
      config: { kind: 'music-video' },
      // The shot carries prompts (storyboard validation would refuse them), so only the world-shot skip keeps it out.
      storyboard: StoryboardSchema.parse({
        version: 1,
        shots: [worldShot({ prompts: { keyframe: 'A hangar.', video: 'The door rises.' } })],
      }),
    } as never;

    for (const kind of ['keyframe', 'clip'] as const) {
      const { items, skipped } = await buildShotItems(project, { kind, shots: ['003'] });
      expect(items).toEqual([]);
      expect(skipped).toEqual([{ shot: 'shot-003', reason: 'world shot: Meridian renders it from the set world (world render)' }]);
    }
  });
});
