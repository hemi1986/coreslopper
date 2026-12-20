/**
 * ST-235: the queue builds one keyframe item per guide frame of a shot – an edit of the shot's keyframe – and hands
 * the guide frames to the shot's clip item.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { loadProject, type LoadedProject } from '../packages/core/src/index.ts';
import { addToQueue, buildShotItems, loadQueue, queueBatchItem } from '../packages/cli/src/queue.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const at = (seconds: number) => ({ type: 'time', seconds });
const guideFrame = (seconds: number) => ({ at: at(seconds), prompt: `Mara at ${seconds} s` });

/** An AI clip of the demo song's chorus; "shot-004" runs from 5 s to 11 s. */
function shot(id: string, start: number, end: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    section: 'chorus_1',
    start: at(start),
    end: at(end),
    source: 'ai-clip',
    description: 'A cinematic moment.',
    prompts: { keyframe: 'Mara in the yard.', video: 'A slow move.' },
    refs: { characters: ['mara'] },
    ...extra,
  };
}

/** The demo project on disk, with mara, a prop and a plate, and a storyboard of "shot-001", "shot-004" and "shot-006". */
async function guideProject(shot004: Record<string, unknown> = {}): Promise<LoadedProject> {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-queue-guide-'));
  temporary.push(dir);
  const projectDir = join(dir, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), projectDir, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
  });
  for (const file of [
    'characters/mara/states/rain.png',
    'characters/mara/sheet.png',
    'props/lantern/lantern.png',
    'sets/yard/plates/wide.png',
  ]) {
    mkdirSync(join(projectDir, file, '..'), { recursive: true });
    writeFileSync(join(projectDir, file), 'png');
  }
  mkdirSync(join(projectDir, 'assets'), { recursive: true });
  writeFileSync(
    join(projectDir, 'characters.yaml'),
    stringify({
      version: 1,
      characters: [
        {
          id: 'mara',
          name: 'Mara',
          description: 'A woman in a raincoat.',
          sheet: 'characters/mara/sheet.png',
          states: [{ id: 'rain', description: 'Rain-soaked.', ref: 'characters/mara/states/rain.png' }],
        },
      ],
    }),
  );
  writeFileSync(
    join(projectDir, 'sets.yaml'),
    stringify({
      version: 1,
      sets: [
        {
          id: 'yard',
          name: 'Yard',
          description: 'A yard.',
          prompt: 'Yard.',
          plates: [{ id: 'wide', angle: 'wide', ref: 'sets/yard/plates/wide.png' }],
        },
      ],
      props: [{ id: 'lantern', name: 'Lantern', description: 'A brass lantern.', refs: ['props/lantern/lantern.png'] }],
    }),
  );
  writeFileSync(
    join(projectDir, 'storyboard.yaml'),
    stringify({
      version: 1,
      shots: [
        shot('shot-001', 0, 5, { section: 'intro' }),
        shot('shot-004', 5, 11, shot004),
        shot('shot-006', 11, 12, { section: 'outro' }),
      ],
    }),
  );
  return loadProject(projectDir);
}

/** `queue add --kind <kind> --shots <shot>`, then the queued items by id. */
async function addShot(project: LoadedProject, kind: 'keyframe' | 'clip', id: string) {
  const { items } = await buildShotItems(project, { kind, shots: [id] });
  addToQueue(project, items);
  const queued = loadQueue(project.paths.assets).items;
  return { ids: queued.map((entry) => entry.id), get: (entryId: string) => queued.find((entry) => entry.id === entryId)! };
}

describe('guide frames in the queue', () => {
  it("ST-235: A guide frame becomes an edit of the shot's keyframe", async () => {
    const project = await guideProject({
      refs: { characters: ['mara'], states: { mara: 'rain' } },
      guideFrames: [guideFrame(7), guideFrame(9)],
    });

    const queue = await addShot(project, 'keyframe', 'shot-004');

    expect(queue.ids).toEqual(['keyframe:shot-004', 'keyframe:shot-004:guide-1', 'keyframe:shot-004:guide-2']);
    const guide = queue.get('keyframe:shot-004:guide-1');
    expect(guide.item).toMatchObject({
      operation: 'editImage',
      prompt: 'Mara at 7 s',
      references: ['assets/keyframes/shot-004.png', 'characters/mara/states/rain.png'],
    });
    expect(guide.out).toBe('assets/keyframes/shot-004.guide-1.png');
    expect(guide.after).toEqual(['keyframe:shot-004']);
    // Judged and filed like a keyframe.
    expect(guide.kind).toBe('image');
    expect(guide.review).toEqual({ shot: 'shot-004' });
    expect(queue.get('keyframe:shot-004:guide-2').item).toMatchObject({ prompt: 'Mara at 9 s' });
  });

  it('ST-235: The clip item carries its guide frames', async () => {
    const project = await guideProject({ guideFrames: [guideFrame(7), guideFrame(9)] });

    const queue = await addShot(project, 'clip', 'shot-004');

    const clip = queue.get('clip:shot-004');
    expect(clip.item).toMatchObject({ operation: 'imageToVideo', references: ['assets/keyframes/shot-004.png'] });
    expect(clip.item.guideFrames).toEqual([
      { image: 'assets/keyframes/shot-004.guide-1.png', atSeconds: 2 },
      { image: 'assets/keyframes/shot-004.guide-2.png', atSeconds: 4 },
    ]);
    expect(clip.after).toEqual(['keyframe:shot-004', 'keyframe:shot-004:guide-1', 'keyframe:shot-004:guide-2']);
    // The queue run hands the guide frames on to the generation.
    expect(queueBatchItem(clip).guideFrames).toEqual(clip.item.guideFrames);
  });

  it('ST-235: A clip in-point shifts the guide frames', async () => {
    const project = await guideProject({ clipIn: 0.5, guideFrames: [guideFrame(7)] });

    const queue = await addShot(project, 'clip', 'shot-004');

    expect(queue.get('clip:shot-004').item.guideFrames).toEqual([
      { image: 'assets/keyframes/shot-004.guide-1.png', atSeconds: 2.5 },
    ]);
  });

  it('ST-235: A shot without guide frames is built as before', async () => {
    const project = await guideProject({ guideFrames: [guideFrame(7)] });

    await addShot(project, 'keyframe', 'shot-006');
    const queue = await addShot(project, 'clip', 'shot-006');

    expect(queue.ids).toEqual(['keyframe:shot-006', 'clip:shot-006']);
    const clip = queue.get('clip:shot-006');
    expect(clip.item).not.toHaveProperty('guideFrames');
    expect(clip.after).toEqual(['keyframe:shot-006']);
  });

  it('gives a guide frame the prop references after the characters’ and no plate', async () => {
    const project = await guideProject({
      refs: { characters: ['mara'], sets: ['yard'], plate: 'yard/wide', props: ['lantern'] },
      guideFrames: [guideFrame(7)],
    });

    const queue = await addShot(project, 'keyframe', 'shot-004');

    expect(queue.get('keyframe:shot-004:guide-1').item.references).toEqual([
      'assets/keyframes/shot-004.png',
      'characters/mara/sheet.png',
      'props/lantern/lantern.png',
    ]);
  });

  it('keeps float noise out of a guide frame’s second', async () => {
    // 7.1 - 5 is 2.0999999999999996.
    const project = await guideProject({ guideFrames: [guideFrame(7.1)] });

    const queue = await addShot(project, 'clip', 'shot-004');

    expect(queue.get('clip:shot-004').item.guideFrames).toEqual([
      { image: 'assets/keyframes/shot-004.guide-1.png', atSeconds: 2.1 },
    ]);
  });

  it('keeps the guide frame’s prompt under an override keyed by the shot, and takes one keyed by its item', async () => {
    const project = await guideProject({ guideFrames: [guideFrame(7), guideFrame(9)] });

    const { items } = await buildShotItems(project, {
      kind: 'keyframe',
      shots: ['004'],
      overrides: { 'shot-004': { prompt: 'Another keyframe.' }, 'keyframe:shot-004:guide-2': { seed: 7 } },
    });

    expect(items[0]).toMatchObject({ prompt: 'Another keyframe.' });
    expect(items[1]).toMatchObject({ prompt: 'Mara at 7 s', seed: 1004 });
    expect(items[2]).toMatchObject({ prompt: 'Mara at 9 s', seed: 7 });
  });

  it('refuses a storyboard whose guide frames do not validate', async () => {
    const project = await guideProject({ guideFrames: [guideFrame(5.2)] });

    await expect(buildShotItems(project, { kind: 'clip', shots: ['004'] })).rejects.toThrow(
      "shot-004: guide frame 1 lies 0.2 s after the shot's start",
    );
  });
});

describe('end keyframes in the queue', () => {
  const prompts = { keyframe: 'Mara in the yard.', video: 'She sits down.', endKeyframe: 'Mara now sits on the bench.' };

  it("builds the end keyframe as an edit of the shot's keyframe", async () => {
    const project = await guideProject({ prompts });

    const queue = await addShot(project, 'keyframe', 'shot-004');

    expect(queue.ids).toEqual(['keyframe:shot-004', 'keyframe:shot-004:end']);
    const end = queue.get('keyframe:shot-004:end');
    expect(end.item).toMatchObject({ operation: 'editImage', prompt: 'Mara now sits on the bench.', shot: 'shot-004' });
    expect((end.item.references as string[])[0]).toBe('assets/keyframes/shot-004.png');
    expect(end.out).toBe('assets/keyframes/shot-004.end.png');
    expect(end.after).toEqual(['keyframe:shot-004']);
    expect(end.review).toEqual({ shot: 'shot-004' });
  });

  it('builds the clip as first-and-last-frame from the keyframe to the end keyframe', async () => {
    const project = await guideProject({ prompts });

    const clip = (await addShot(project, 'clip', 'shot-004')).get('clip:shot-004');

    expect(clip.item).toMatchObject({
      operation: 'firstLastFrameToVideo',
      role: 'video.first_last_frame',
      references: ['assets/keyframes/shot-004.png', 'assets/keyframes/shot-004.end.png'],
    });
    expect(clip.after).toEqual(['keyframe:shot-004', 'keyframe:shot-004:end']);
  });
});
