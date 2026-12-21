// Hard shots: a shot marked `hard` runs its clip and its lip-sync on the project's hard picks (`model_choice.video_hard`,
// `lipsync_hard`); a shot's own model_choice still wins, and without a hard pick every shot takes the basic one.
import { describe, expect, it } from 'vitest';
import {
  CharacterBibleSchema,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  effectiveShotChoice,
  loadModelsConfig,
  modelCatalog,
  modelChoiceProblems,
  resolveModel,
  resolveStoryboard,
  shotPickReason,
  type ModelChoice,
  type Timing,
} from '@coreslopper/core';
import { formatOperationTable } from '../packages/cli/src/models-command.ts';
import { shotModelChoices } from '../packages/cli/src/generate.ts';

const project: ModelChoice = {
  video: { provider: 'comfyui', model: 'minimax-h3-pika' },
  video_hard: { provider: 'comfyui', model: 'minimax-h3-max-quality' },
  lipsync: { provider: 'comfyui', model: 'minimax-h3-pika-lipsync' },
  lipsync_hard: { provider: 'comfyui', model: 'minimax-h3-pika-lipsync-full' },
};

describe('hard shots', () => {
  it('a hard shot takes the hard picks for the groups it does not pick itself', () => {
    expect(effectiveShotChoice({ hard: true }, project)).toEqual({ video: project.video_hard, lipsync: project.lipsync_hard });
    const own = { video: { provider: 'fal' as const, model: 'kling-4' } };
    expect(effectiveShotChoice({ hard: true, model_choice: own }, project)).toEqual({ ...own, lipsync: project.lipsync_hard });
    expect(effectiveShotChoice({}, project)).toEqual({});
    expect(effectiveShotChoice({ hard: true }, { video: project.video })).toEqual({});
  });

  it('resolves a hard shot clip and lip-sync to the hard models, an ordinary shot to the basic ones', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    const config = { providers: { image: 'comfyui', video: 'comfyui', lipsync: 'comfyui' } as never, model_choice: project };
    const storyboard = StoryboardSchema.parse({
      version: 1,
      shots: [
        { id: 'shot-001', section: 'verse', start: { type: 'time', seconds: 0 }, end: { type: 'time', seconds: 4 }, source: 'ai-clip', description: 'a', hard: true },
        { id: 'shot-002', section: 'verse', start: { type: 'time', seconds: 4 }, end: { type: 'time', seconds: 8 }, source: 'ai-clip', description: 'b' },
      ],
    });
    const shots = shotModelChoices(storyboard, project);
    const run = (shot: string, operation: 'image_to_video' | 'lipsync') => {
      const resolved = resolveModel(catalog, { operation, config, shot: { id: shot, choice: shots[shot] } });
      return [resolved.catalogId, resolved.preset];
    };
    // Every pick names an earlier id of the Max model: it runs the model on that id's preset.
    const hardClip = resolveModel(catalog, { operation: 'image_to_video', config, shot: { id: 'shot-001', choice: shots['shot-001'] } });
    expect(hardClip).toMatchObject({ catalogId: 'minimax-h3-max', preset: 'quality', label: 'MiniMax H3 Max · quality' });
    expect(hardClip.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 2 });
    expect(run('shot-001', 'lipsync')).toEqual(['minimax-h3-max', 'quality']);
    expect(run('shot-002', 'image_to_video')).toEqual(['minimax-h3-max', 'pika']);
    expect(run('shot-002', 'lipsync')).toEqual(['minimax-h3-max', 'pika']);
  });

  it('checks the hard picks against the catalog like any pick', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    expect(modelChoiceProblems(project, catalog)).toEqual([]);
    expect(modelChoiceProblems({ video_hard: { provider: 'comfyui', model: 'qwen-image' } }, catalog)).toEqual([
      expect.stringMatching(/^model_choice\.video_hard: comfyui has no video model "qwen-image"/),
    ]);
  });

  it('names why a shot runs on its pick', () => {
    expect(shotPickReason({ id: 'shot-001', hard: true, hard_reason: 'whole family in a wide shot' }, project, 'video')).toBe(
      'shot-001 is hard (whole family in a wide shot): video runs on model_choice.video_hard',
    );
    expect(shotPickReason({ id: 'shot-002' }, project, 'lipsync')).toBe('shot-002 is not hard: lip-sync runs on the basic pick');
    expect(shotPickReason({ id: 'shot-003', hard: true }, { video: project.video }, 'video')).toMatch(/no model_choice\.video_hard/);
    const line = formatOperationTable(
      [{ operation: 'image_to_video', group: 'video', resolution: { source: 'shot', provider: 'comfyui', model: { label: 'Max quality' }, entry: { model: 'h3-max' } } as never }],
      new Set(['video']),
    )[0];
    expect(line).toContain("the project's hard pick (model_choice.video_hard)");
  });
});

describe('the hard mark in the storyboard', () => {
  const style = StyleBibleSchema.parse({ name: 'hard', palette: { background: '#101010', text: '#ffffff' }, typography: { body: { family: 'Inter', weight: 400 } } });
  const characters = CharacterBibleSchema.parse({ version: 1, characters: [] });
  const timing: Timing = {
    version: 1,
    audio: { path: 'audio/song.wav', duration: 10, sampleRate: 48_000 },
    beats: [],
    downbeats: [],
    onsets: [],
    energy: { hop: 512, fps: 10, values: [0] },
    sections: [{ id: 'verse', label: 'verse', start: 0, end: 10, confidence: 1, sources: [] }],
    lines: [],
    meta: { generator: 'test' },
  };
  const resolve = (extra: Record<string, unknown>) =>
    resolveStoryboard(
      StoryboardSchema.parse({
        version: 1,
        shots: [{ id: 'shot-001', section: 'verse', start: { type: 'time', seconds: 0 }, end: { type: 'time', seconds: 10 }, source: 'ai-clip', description: 'a', prompts: { keyframe: 'k', video: 'v' }, ...extra }],
      }),
      timing,
      style,
      characters,
      30,
    );
  const message = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      return (error as ValidationError).message;
    }
    throw new Error('expected a ValidationError');
  };

  it('accepts a hard AI clip with its reason, and refuses a reason without the mark or a hard pick on a shot', () => {
    expect(resolve({ hard: true, hard_reason: 'crowd' }).shots[0]!.hard).toBe(true);
    expect(message(() => resolve({ hard_reason: 'crowd' }))).toBe('shot-001: hard_reason needs hard: true');
    expect(message(() => resolve({ model_choice: { video_hard: project.video_hard } }))).toMatch(/model_choice\.video_hard belongs in project\.yaml/);
  });
});
