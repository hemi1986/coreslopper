/**
 * ST-226: the queue builds the clip of a blockout shot as an item with its control video, at the blockout's length.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError, hashFile, loadProject, type LoadedProject } from '../packages/core/src/index.ts';
import { addToQueue, buildShotItems, loadQueue } from '../packages/cli/src/queue.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const BLOCKOUT = (overrides: Record<string, unknown> = {}) => ({
  seconds: 3,
  mannequins: [
    {
      character: 'mara',
      moves: [{ move: 'idle', at: 0 }],
      path: [{ at: 0, x: 0, z: 0 }],
      facing: 0,
    },
  ],
  props: [],
  camera: [
    { at: 0, position: [0, 1.4, 5], target: [0, 1, 0], focalLength: 35 },
    { at: 3, position: [0, 1.2, 4], target: [0, 1, 0], focalLength: 50 },
  ],
  control: { type: 'depth', strength: 1 },
  ...overrides,
});

/** A demo project with a canon folder holding mara, her rain state, the lantern prop, and a plate. */
async function blockoutProject(shots: Record<string, unknown>[]): Promise<LoadedProject> {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-queue-blockout-'));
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
  const shot = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    section: 'intro',
    start: { type: 'time', seconds: 0 },
    end: { type: 'time', seconds: 3 },
    source: 'ai-clip',
    description: 'A blockout shot.',
    lipSync: undefined,
    chaining: undefined,
    asset: undefined,
    cameraShot: undefined,
    motion: undefined,
    blockout: true,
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

function writeBlockout(project: LoadedProject, shot: string, blockout: Record<string, unknown>): string {
  const dir = join(project.paths.root, 'assets', 'blockouts');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${shot}.json`);
  writeFileSync(file, `${JSON.stringify(blockout, null, 2)}\n`);
  return file;
}

/** Write a render record as `blockout <project> <shot>` and its preview and depth videos leave it. */
async function renderBlockoutFixture(
  project: LoadedProject,
  shot: string,
  blockout: Record<string, unknown>,
  characters: string[],
): Promise<void> {
  const file = writeBlockout(project, shot, blockout);
  const dir = join(project.paths.root, 'assets', 'blockouts');
  writeFileSync(join(dir, `${shot}.preview.mp4`), 'preview video');
  writeFileSync(join(dir, `${shot}.depth.mp4`), 'depth video');
  writeFileSync(
    join(dir, `${shot}.render.json`),
    `${JSON.stringify(
      {
        version: 1,
        shot,
        blockoutHash: await hashFile(file),
        characters,
        preview: `assets/blockouts/${shot}.preview.mp4`,
        depth: `assets/blockouts/${shot}.depth.mp4`,
        frames: 73,
        width: 864,
        height: 480,
      },
      null,
      2,
    )}\n`,
  );
}

describe('blockout clips in the queue', () => {
  it('ST-226: A blockout clip carries the depth video of its blockout', async () => {
    const project = await blockoutProject([
      {
        id: 'shot-004',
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
    await renderBlockoutFixture(project, 'shot-004', BLOCKOUT(), ['mara']);

    const { items } = await buildShotItems(project, { kind: 'clip', shots: ['004'] });
    addToQueue(project, items);

    const item = loadQueue(project.paths.assets).items.find((entry) => entry.id === 'clip:shot-004')!;
    expect(item.after).toEqual([]);
    expect(item.item).toMatchObject({
      operation: 'referenceToVideo',
      references: ['canon/characters/mara/states/rain.png', 'canon/props/lantern/lantern.png'],
      control: { video: 'assets/blockouts/shot-004.depth.mp4', type: 'depth', strength: 1 },
      durationSeconds: 73 / 24,
    });
  });

  it('ST-226: A blockout that is not rendered is refused', async () => {
    const project = await blockoutProject([
      {
        id: 'shot-004',
        refs: { style: [], characters: ['mara'], sets: [], props: ['lantern'], states: { mara: 'rain' } },
      },
    ]);
    writeBlockout(project, 'shot-004', BLOCKOUT());

    const error = await (async () => {
      const { items } = await buildShotItems(project, { kind: 'clip', shots: ['004'] });
      addToQueue(project, items);
    })().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('shot-004: render the blockout first (blockout <project> shot-004)');
    expect(loadQueue(project.paths.assets).items).toEqual([]);
  });

  it('ST-226: A blockout changed after its render is refused', async () => {
    const project = await blockoutProject([
      {
        id: 'shot-004',
        refs: { style: [], characters: ['mara'], sets: [], props: ['lantern'], states: { mara: 'rain' } },
      },
    ]);
    await renderBlockoutFixture(project, 'shot-004', BLOCKOUT(), ['mara']);
    writeBlockout(project, 'shot-004', BLOCKOUT({ control: { type: 'depth', strength: 1.2 } }));

    const error = await (async () => {
      const { items } = await buildShotItems(project, { kind: 'clip', shots: ['004'] });
      addToQueue(project, items);
    })().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('shot-004: the blockout changed since its render (blockout <project> shot-004)');
    expect(loadQueue(project.paths.assets).items).toEqual([]);
  });

  it('ST-226: A blockout shot without references is text-to-video with its control video', async () => {
    const project = await blockoutProject([{ id: 'shot-011' }]);
    await renderBlockoutFixture(project, 'shot-011', BLOCKOUT({ mannequins: [], control: { type: 'pose' } }), []);

    const { items } = await buildShotItems(project, { kind: 'clip', shots: ['011'] });
    addToQueue(project, items);

    const item = loadQueue(project.paths.assets).items.find((entry) => entry.id === 'clip:shot-011')!;
    expect(item.after).toEqual([]);
    expect(item.item).toMatchObject({
      operation: 'textToVideo',
      references: [],
      control: { video: 'assets/blockouts/shot-011.preview.mp4', type: 'pose', strength: 1 },
      durationSeconds: 73 / 24,
    });
  });

  it('refuses a blockout whose characters on screen changed since its render', async () => {
    const project = await blockoutProject([{ id: 'shot-004' }]);
    await renderBlockoutFixture(project, 'shot-004', BLOCKOUT({ mannequins: [] }), ['mara']);

    const error = await buildShotItems(project, { kind: 'clip', shots: ['004'] }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('shot-004: the blockout changed since its render (blockout <project> shot-004)');
  });

  it('refuses a render record belonging to another shot', async () => {
    const project = await blockoutProject([{ id: 'shot-004' }]);
    await renderBlockoutFixture(project, 'shot-004', BLOCKOUT({ mannequins: [] }), []);
    const recordPath = join(project.paths.root, 'assets', 'blockouts', 'shot-004.render.json');
    const record = JSON.parse(readFileSync(recordPath, 'utf8')) as Record<string, unknown>;
    writeFileSync(recordPath, `${JSON.stringify({ ...record, shot: 'shot-011' }, null, 2)}\n`);

    const error = await buildShotItems(project, { kind: 'clip', shots: ['004'] }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('shot-004: the blockout changed since its render (blockout <project> shot-004)');
  });
});
