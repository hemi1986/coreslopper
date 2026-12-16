/**
 * ST-214: the queue builds a camera-shot clip as a reference-to-video item from the shot's character and prop
 * references, without a keyframe, at the shot library's clip length.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadProject, type LoadedProject } from '../packages/core/src/index.ts';
import { addToQueue, buildShotItems, loadQueue } from '../packages/cli/src/queue.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A demo project with a canon folder holding mara, her rain state, the lantern prop, and a plate. */
async function cameraProject(shots: Record<string, unknown>[]): Promise<LoadedProject> {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-queue-camera-'));
  temporary.push(dir);
  const projectDir = join(dir, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), projectDir, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
  });
  mkdirSync(join(projectDir, 'assets'), { recursive: true });
  const project = await loadProject(projectDir);
  const canon = join(project.paths.root, 'canon');
  for (const file of [
    'characters/mara/states/rain.png',
    'characters/mara/sheet.png',
    'props/lantern/lantern.png',
    'sets/yard/plates/wide.png',
  ]) {
    mkdirSync(join(canon, file, '..'), { recursive: true });
    writeFileSync(join(canon, file), 'png');
  }
  const base = project.storyboard!.shots[0]!;
  const shot = (id: string, extra: Record<string, unknown> = {}) => ({
    ...base,
    id,
    source: 'ai-clip',
    lipSync: undefined,
    chaining: undefined,
    asset: undefined,
    cameraShot: undefined,
    motion: undefined,
    prompts: { keyframe: 'A keyframe.', video: 'A plain video prompt.' },
    refs: { style: [], characters: [], sets: [], props: [], states: {} },
    ...extra,
  });
  return {
    ...project,
    paths: { ...project.paths, series: canon },
    characters: {
      version: 1 as const,
      characters: [
        {
          id: 'mara',
          name: 'Mara',
          description: 'A woman in a raincoat.',
          sheet: 'characters/mara/sheet.png',
          refs: [],
          face: 'full' as const,
          states: [{ id: 'rain', description: 'Rain-soaked.', ref: 'characters/mara/states/rain.png' }],
        },
      ],
    },
    sets: {
      version: 1 as const,
      sets: [
        {
          id: 'yard',
          name: 'Yard',
          description: 'A yard.',
          prompt: 'Yard.',
          refs: [],
          plates: [{ id: 'wide', angle: 'wide', ref: 'sets/yard/plates/wide.png' }],
        },
      ],
      props: [{ id: 'lantern', name: 'Lantern', description: 'A brass lantern.', refs: ['props/lantern/lantern.png'] }],
    },
    storyboard: { ...project.storyboard!, shots: shots.map((entry) => shot(String(entry.id), entry)) },
  } as unknown as LoadedProject;
}

describe('camera-shot clips in the queue', () => {
  it('ST-214: A camera-shot clip is reference-to-video from the character references', async () => {
    const project = await cameraProject([
      {
        id: 'shot-004',
        cameraShot: 'dolly-zoom',
        refs: {
          style: [],
          characters: ['mara'],
          sets: [],
          plate: 'yard/wide',
          props: ['lantern'],
          states: { mara: 'rain' },
        },
      },
    ]);

    const { items } = await buildShotItems(project, { kind: 'clip', shots: ['004'] });
    addToQueue(project, items);

    const item = loadQueue(project.paths.assets).items.find((entry) => entry.id === 'clip:shot-004')!;
    expect(item.item).toMatchObject({
      operation: 'referenceToVideo',
      cameraShot: 'dolly-zoom',
      references: ['canon/characters/mara/states/rain.png', 'canon/props/lantern/lantern.png'],
      durationSeconds: 5.17,
    });
    expect(item.after).toEqual([]);
  });

  it('ST-214: A three-phase camera shot gets 192 frames', async () => {
    const project = await cameraProject([
      {
        id: 'shot-006',
        cameraShot: 'yoyo-zoom',
        refs: { style: [], characters: ['mara'], sets: [], props: [], states: {} },
      },
    ]);

    const { items } = await buildShotItems(project, { kind: 'clip', shots: ['006'] });
    addToQueue(project, items);

    const item = loadQueue(project.paths.assets).items.find((entry) => entry.id === 'clip:shot-006')!;
    expect(item.item).toMatchObject({ operation: 'referenceToVideo', cameraShot: 'yoyo-zoom', durationSeconds: 8 });
  });

  it('ST-214: A planned clip shorter than the camera shot is refused', async () => {
    const project = await cameraProject([
      {
        id: 'shot-004',
        cameraShot: 'dolly-zoom',
        motion: { props: { clipSeconds: 3 } },
        refs: { style: [], characters: ['mara'], sets: [], props: [], states: {} },
      },
    ]);

    await expect(buildShotItems(project, { kind: 'clip', shots: ['004'] })).rejects.toThrow(
      'shot-004: the camera shot dolly-zoom needs a clip of at least 5.17 s',
    );
    expect(loadQueue(project.paths.assets).items).toEqual([]);
  });

  it('ST-214: A camera shot without references is text-to-video', async () => {
    const project = await cameraProject([
      {
        id: 'shot-011',
        cameraShot: 'aerial-pullback',
        refs: { style: [], characters: [], sets: [], props: [], states: {} },
      },
    ]);

    const { items } = await buildShotItems(project, { kind: 'clip', shots: ['011'] });
    addToQueue(project, items);

    const item = loadQueue(project.paths.assets).items.find((entry) => entry.id === 'clip:shot-011')!;
    expect(item.item).toMatchObject({
      operation: 'textToVideo',
      cameraShot: 'aerial-pullback',
      references: [],
    });
    expect(item.after).toEqual([]);
  });
});
