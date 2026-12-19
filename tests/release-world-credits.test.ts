// ST-273: the release texts credit the media of a set world. The two records are written here as `world render`
// (ST-260) and `world plates` (ST-256) write them; `release` runs with fake media tools and no Meridian.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { buildRelease, releaseMediaCredits } from '../packages/cli/src/release.ts';
import { WorldPlatesRecordSchema, WorldRenderRecordSchema, loadProject, type WorldPlateCredit } from '../packages/core/src/index.ts';
import { cleanupFixtures, fakeDeps, fixture } from './helpers/release-fixture.ts';

afterEach(cleanupFixtures);

const texture = (credit?: string): WorldPlateCredit => ({ id: 'earth', role: 'texture', rights: 'licensed', ...(credit ? { credit } : {}) });

type Shot = Record<string, unknown> & { refs: Record<string, unknown> };

/** A music video with the set world "hangar" and its plate "wide"; `shots` changes shots of the storyboard by id. */
async function setWorldProject(shots: Record<string, (shot: Shot) => Shot> = {}): Promise<string> {
  const dir = await fixture();
  await writeFile(
    join(dir, 'sets.yaml'),
    stringify({
      version: 1,
      sets: [
        {
          id: 'hangar',
          name: 'Hangar',
          description: 'A hangar.',
          prompt: 'Hangar.',
          world: 'sets/hangar/world/venue.yaml',
          plates: [{ id: 'wide', angle: 'wide', view: { target: 'door' }, ref: 'sets/hangar/plates/wide.png' }],
        },
      ],
    }),
  );
  const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Shot[] };
  storyboard.shots = storyboard.shots.map((shot) => shots[shot.id as string]?.(shot) ?? shot);
  await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
  return dir;
}

/** The shot as a world shot in "hangar". */
const worldShot = ({ motion: _motion, camera: _camera, ...shot }: Shot): Shot => ({
  ...shot,
  source: 'world',
  refs: { ...shot.refs, characters: [], sets: ['hangar'] },
});

/** The shot as an AI clip whose keyframe starts from a plate of "hangar". */
const onPlate = ({ motion: _motion, ...shot }: Shot): Shot => ({
  ...shot,
  source: 'ai-clip',
  prompts: { keyframe: 'The hangar.', video: 'A slow push.' },
  refs: { ...shot.refs, sets: ['hangar'], plate: 'hangar/wide' },
});

/** Adds a plate to "hangar" in the set bible. */
async function addPlate(dir: string, plate: Record<string, unknown>): Promise<void> {
  const bible = parse(await readFile(join(dir, 'sets.yaml'), 'utf8')) as { sets: { plates: Record<string, unknown>[] }[] };
  bible.sets[0]!.plates.push(plate);
  await writeFile(join(dir, 'sets.yaml'), stringify(bible));
}

async function writeRecord(file: string, record: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(record, null, 2)}\n`);
}

/** `assets/worlds/render.json` as a world render of "shot-001" in "hangar" writes it. */
const renderRecord = (dir: string, credits: WorldPlateCredit[]) =>
  writeRecord(
    join(dir, 'assets', 'worlds', 'render.json'),
    WorldRenderRecordSchema.parse({
      version: 1,
      meridianVersion: '0.3.0',
      quality: 'final',
      settings: { shortSide: 1080, samples: 8, rays: 256, crf: 15 },
      inputHash: 'a'.repeat(64),
      fps: 30,
      sets: ['hangar'],
      shots: [{ shot: 'shot-001', set: 'hangar', frames: 120, clips: [{ orientation: '16x9', file: 'assets/worlds/shot-001.16x9.mp4' }] }],
      credits,
    }),
  );

/** `sets/hangar/world-plates.json` as `world plates` writes it for the plate "wide", under a canon or project folder. */
const platesRecord = (folder: string, credits: WorldPlateCredit[]) =>
  writeRecord(
    join(folder, 'sets', 'hangar', 'world-plates.json'),
    WorldPlatesRecordSchema.parse({
      version: 1,
      set: 'hangar',
      world: 'sets/hangar/world/venue.yaml',
      worldHash: 'b'.repeat(64),
      meridianVersion: '0.3.0',
      size: { orientation: 'landscape', shortSide: 1080, width: 1920, height: 1080 },
      quality: { samples: 8, rays: 256 },
      plates: [{ id: 'wide', ref: 'sets/hangar/plates/wide.png', view: { target: 'door' } }],
      credits,
    }),
  );

/** Builds the release package; returns the descriptions and captions of every post and `texts/youtube.md`. */
async function release(dir: string) {
  const result = await buildRelease({ projectDir: dir, root: dir, deps: fakeDeps() });
  const youtube = await readFile(join(dir, 'renders', 'release', 'texts', 'youtube.md'), 'utf8');
  const description = result.manifest.plan!.posts.find((post) => post.id === 'youtube')!.texts.description!.value;
  return { result, youtube, description };
}

const mediaCredits = async (dir: string) => (await releaseMediaCredits(await loadProject(dir), dir)).credits;

const occurrences = (text: string, part: string): number => text.split(part).length - 1;

describe('set world credits in the release', () => {
  it("ST-273: A world shot's texture credit reaches the platform texts", async () => {
    const dir = await setWorldProject({ 'shot-001': worldShot });
    await renderRecord(dir, [texture('Earth texture: NASA Blue Marble')]);

    const { youtube, description } = await release(dir);

    expect(await mediaCredits(dir)).toEqual(['Earth texture: NASA Blue Marble']);
    expect(description).toContain('Earth texture: NASA Blue Marble');
    expect(youtube).toContain('Earth texture: NASA Blue Marble');
  });

  it("ST-273: A rendered plate's credit reaches the platform texts", async () => {
    const credit = 'Crate model: A. Example, CC BY 4.0';
    const dir = await setWorldProject({ 'shot-001': onPlate, 'shot-002': onPlate });
    await platesRecord(dir, [{ id: 'crate', role: 'mesh', credit }]);

    const { youtube, description } = await release(dir);

    expect(await mediaCredits(dir)).toEqual([credit]);
    expect(occurrences(description, credit)).toBe(1);
    expect(youtube).toContain(credit);
  });

  it('ST-273: A set world without outside media adds no credit', async () => {
    const dir = await setWorldProject({ 'shot-001': worldShot });
    await renderRecord(dir, []);

    const { result, description } = await release(dir);

    expect(await mediaCredits(dir)).toEqual([]);
    // Nothing stands between the text and its hashtags.
    expect(description).toBe('Zwölf Sekunden Neonregen.\n\n#synthwave #neon');
    expect(result.todos.filter((todo) => todo.includes('world'))).toEqual([]);
  });

  it('adds nothing for a set world no shot uses, or for a plate that was not rendered from it', async () => {
    const generated = (shot: Shot): Shot => ({ ...onPlate(shot), refs: { ...onPlate(shot).refs, plate: 'hangar/painted' } });
    const cases: Parameters<typeof setWorldProject>[0][] = [{}, { 'shot-001': generated }];
    for (const shots of cases) {
      const dir = await setWorldProject(shots);
      await addPlate(dir, { id: 'painted', angle: 'painted', ref: 'sets/hangar/plates/painted.png' });
      await renderRecord(dir, [texture('Earth texture: NASA Blue Marble')]);
      await platesRecord(dir, [{ id: 'crate', role: 'mesh', credit: 'Crate model: A. Example, CC BY 4.0' }]);

      const media = await releaseMediaCredits(await loadProject(dir), dir);

      expect(media.credits).toEqual([]);
      expect(media.todos).toEqual([]);
    }
  });

  it('reports a TODO for world shots without a world render record', async () => {
    const dir = await setWorldProject({ 'shot-001': worldShot });

    const media = await releaseMediaCredits(await loadProject(dir), dir);

    expect(media.credits).toEqual([]);
    expect(media.todos).toEqual(['assets/worlds/render.json is missing, so the credits of its set worlds are unknown (run world render)']);
  });

  it('reports a TODO for a named rendered plate of a set without a record, as after set use', async () => {
    const dir = await setWorldProject({ 'shot-001': onPlate, 'shot-002': onPlate });

    const { result } = await release(dir);

    expect(result.todos.filter((todo) => todo.includes('world'))).toEqual([
      'sets/hangar/world-plates.json does not record plate wide, so the credits of its set world are unknown (run world plates)',
    ]);
  });

  it('reports a TODO for a named rendered plate the record does not list', async () => {
    const onSide = (shot: Shot): Shot => ({ ...onPlate(shot), refs: { ...onPlate(shot).refs, plate: 'hangar/side' } });
    const dir = await setWorldProject({ 'shot-001': onPlate, 'shot-002': onSide });
    await addPlate(dir, { id: 'side', angle: 'side', view: { target: 'door' }, ref: 'sets/hangar/plates/side.png' });
    await platesRecord(dir, [texture('Earth texture: NASA Blue Marble')]);

    const media = await releaseMediaCredits(await loadProject(dir), dir);

    expect(media.credits).toEqual(['Earth texture: NASA Blue Marble']);
    expect(media.todos).toEqual([
      'sets/hangar/world-plates.json does not record plate side, so the credits of its set world are unknown (run world plates)',
    ]);
  });

  it('credits each text once, and nothing for a reference without a credit', async () => {
    const dir = await setWorldProject({ 'shot-001': worldShot, 'shot-002': onPlate });
    await renderRecord(dir, [texture('Earth texture: NASA Blue Marble'), texture()]);
    await platesRecord(dir, [texture('Earth texture: NASA Blue Marble'), { id: 'crate', role: 'mesh', rights: 'own' }]);

    expect(await mediaCredits(dir)).toEqual(['Earth texture: NASA Blue Marble']);
  });

  it('reports a TODO for a record of credits that is there and cannot be read', async () => {
    const dir = await setWorldProject({ 'shot-001': worldShot, 'shot-002': onPlate });
    await writeRecord(join(dir, 'assets', 'worlds', 'render.json'), { version: 2 });
    await writeRecord(join(dir, 'sets', 'hangar', 'world-plates.json'), { version: 2 });

    const media = await releaseMediaCredits(await loadProject(dir), dir);

    expect(media.credits).toEqual([]);
    expect(media.todos).toEqual([
      'assets/worlds/render.json cannot be read, so the credits of its set worlds are unknown (run world render again)',
      'sets/hangar/world-plates.json cannot be read, so the credits of its set world are unknown (run world plates again)',
    ]);
  });

  it("reads an episode's rendered plates from its series canon", async () => {
    const dir = await setWorldProject({ 'shot-001': onPlate });
    const canon = join(dir, 'canon');
    await platesRecord(canon, [texture('Canon texture: A. Example')]);
    const { paths, storyboard } = await loadProject(dir);

    const media = await releaseMediaCredits({ takes: undefined, paths: { ...paths, sets: join(canon, 'sets.yaml') }, storyboard }, dir);

    expect(media.credits).toEqual(['Canon texture: A. Example']);
  });
});
