// The fix pass on a contact-sheet round (ST-086): `review-apply` writes each note's change into its shot in
// storyboard.yaml verbatim and plans the region repairs of its marks; the clip of the changed shot is generated again
// from the new prompt on the mock provider, and the replies answer both notes of the round.
import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { parse, parseDocument, stringify, type YAMLMap, type YAMLSeq } from 'yaml';
import { loadProject } from '../packages/core/src/index.ts';
import { BatchSchema, projectTarget, runBatch } from '../packages/cli/src/generate.ts';
import { buildShotItems, queueBatchItem } from '../packages/cli/src/queue.ts';
import { applyShotRound, markBox } from '../packages/cli/src/review-apply.ts';
import { encodePng } from '../packages/cli/src/shot-marks-image.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { patchImage } from '../packages/cli/src/patch.ts';

let ffmpeg = true;
try {
  resolveBinary('ffmpeg');
} catch {
  ffmpeg = false;
}

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** A 200×100 grey picture as PNG. */
function greyPng(): Buffer {
  const pixels = Buffer.alloc(200 * 100 * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([90, 90, 90, 255], i);
  return encodePng(pixels, 200, 100);
}

const KEYFRAME_STAMP = new Date('2026-11-29T09:00:00.000Z');
const NEW_VIDEO = 'slow push in, rain: "heavy" – then a whip pan  ';

/**
 * A workspace with a copy of projects/demo – tracked files only – whose shot-004 is an AI clip with a keyframe on disk,
 * a comment in its storyboard, and open contact-sheet round 3: note n1 changes the video prompt, note n2 has two marks.
 */
async function workspace(): Promise<{ ws: string; dir: string }> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-review-apply-'));
  temporary.push(ws);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(ws, folder), { recursive: true });
  const demo = join(root, 'projects', 'demo');
  const dir = join(ws, 'projects', 'demo');
  await cp(demo, dir, {
    recursive: true,
    filter: (source) => {
      const rel = relative(demo, source).split(sep);
      return !['renders', 'assets', 'audio', '.cache', 'review'].includes(rel[0]!) && rel[0] !== 'timing.effective.json';
    },
  });
  for (const folder of ['renders', 'assets', 'audio']) await mkdir(join(dir, folder), { recursive: true });
  const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
  Object.assign(storyboard.shots.find((candidate) => candidate.id === 'shot-004')!, { source: 'ai-clip', prompts: { keyframe: 'rain streaks in neon light', video: 'slow push in' } });
  await writeFile(join(dir, 'storyboard.yaml'), `# the agent's storyboard\n${stringify(storyboard)}`);
  const keyframe = join(dir, 'assets', 'keyframes', 'shot-004.png');
  await mkdir(join(dir, 'assets', 'keyframes'), { recursive: true });
  await writeFile(keyframe, greyPng());
  await utimes(keyframe, KEYFRAME_STAMP, KEYFRAME_STAMP);

  const rounds = join(dir, 'review', 'rounds');
  await mkdir(join(rounds, '003'), { recursive: true });
  await writeFile(join(rounds, '003', 'shot-004-n2.png'), greyPng());
  await writeFile(join(rounds, '003.json'), JSON.stringify({
    version: 1, round: 3, source: 'contact-sheet', submitted_at: '2026-11-29T10:00:00.000Z',
    notes: [
      { id: 'n1', shot: 'shot-004', section: 'intro', text: 'More rain.', change: { prompts: { video: NEW_VIDEO } } },
      {
        id: 'n2', shot: 'shot-004', section: 'intro',
        marks: [
          { n: 1, x: 0.25, y: 0.5, r: 0.1, text: 'the hand has six fingers' },
          { n: 2, x: 0.95, y: 0.1, r: 0.1, text: 'a logo on the sign' },
        ],
        image: { path: 'assets/keyframes/shot-004.png', modified: KEYFRAME_STAMP.toISOString() },
        annotated: 'review/rounds/003/shot-004-n2.png',
      },
    ],
  }));
  return { ws, dir };
}

describe('review-apply', () => {
  it('a shot round with a prompt change and two marks: the prompt goes into the storyboard verbatim and the replies answer both notes', async () => {
    const { dir } = await workspace();
    const plan = await applyShotRound(dir, 3);

    const text = await readFile(join(dir, 'storyboard.yaml'), 'utf8');
    expect(text.startsWith("# the agent's storyboard\n")).toBe(true);
    const shot = (parse(text) as { shots: Array<{ id: string; prompts?: { keyframe?: string; video?: string } }> }).shots.find((candidate) => candidate.id === 'shot-004')!;
    expect(shot.prompts).toEqual({ keyframe: 'rain streaks in neon light', video: NEW_VIDEO });

    expect(plan.changes).toEqual([{ note: 'n1', shot: 'shot-004', field: 'prompts.video' }]);
    expect(plan.repairs).toEqual([
      { note: 'n2', shot: 'shot-004', mark: 1, text: 'the hand has six fingers', image: 'assets/keyframes/shot-004.png', annotated: 'review/rounds/003/shot-004-n2.png', box: '0.15,0.3,0.2,0.4', stale: false },
      { note: 'n2', shot: 'shot-004', mark: 2, text: 'a logo on the sign', image: 'assets/keyframes/shot-004.png', annotated: 'review/rounds/003/shot-004-n2.png', box: '0.85,0,0.15,0.3', stale: false },
    ]);
    expect(plan.regenerate).toEqual([{ shot: 'shot-004', keyframe: false, clip: true }]);
    expect([plan.missing, plan.stills, plan.refused, plan.renders]).toEqual([[], [], [], []]);

    // The clip of the changed shot is built from the storyboard and generated again on the mock provider.
    const project = await loadProject(dir);
    const { items } = await buildShotItems(project, { kind: 'clip', shots: ['shot-004'] });
    expect(items[0]!.prompt).toBe(NEW_VIDEO);
    const item = items[0]!;
    const [done] = await runBatch(projectTarget(project), BatchSchema.parse([queueBatchItem({ id: item.id!, item: item as never, review: item.review as never })]), {
      log: false,
      cacheKey: { test: randomUUID() },
    });
    expect(done!.resolved.provider).toBe('mock');
    expect(done!.resolved.prompt ?? done!.resolved.item.prompt).toBe(NEW_VIDEO);
    expect(done!.result).toBeDefined();

    // The answer: one reply per note, checked as the hook checks it.
    const replies = join(dir, 'review', 'rounds', '003.replies.json');
    await writeFile(replies, JSON.stringify({
      version: 1, round: 3, answered_at: '2026-11-29T11:00:00.000Z',
      notes: [
        { id: 'n1', status: 'fixed', reply: 'Wrote the new video prompt into shot-004 and generated its clip again.' },
        { id: 'n2', status: 'fixed', reply: 'Repaired both marked regions of the keyframe.' },
      ],
    }));
    await expect(validateChangedFile(replies)).resolves.toBe('review replies');
    // An answered round is not applied twice.
    await expect(applyShotRound(dir, 3)).rejects.toThrow('round 3 is already answered.');
  });

  it.skipIf(!ffmpeg)("repairs a mark as a region of the keyframe through patch, on the mock provider", async () => {
    const { dir } = await workspace();
    const plan = await applyShotRound(dir, 3);
    const repair = plan.repairs[0]!;
    const result = await patchImage(dir, { image: join(dir, repair.image), box: repair.box, prompt: `Fix: ${repair.text}`, subject: repair.shot, provider: 'mock', edit: async (crop) => crop });
    // The circle's box in pixels of the 200×100 keyframe, filed as the shot's next attempt.
    expect(result).toMatchObject({ box: { x: 30, y: 30, width: 40, height: 40 }, out: 'assets/keyframes/attempts/shot-004-a2.png' });
    expect(existsSync(join(dir, result.out))).toBe(true);
  });

  it('writes a model choice per purpose, writes nothing for a missing shot, and marks repairs on a changed keyframe as stale', async () => {
    const { dir } = await workspace();
    const path = join(dir, 'review', 'rounds', '003.json');
    const round = JSON.parse(await readFile(path, 'utf8'));
    round.notes[0].change = { prompts: { keyframe: 'rain, wider' }, model_choice: { clip: { provider: 'fal', model: 'kling/v4/image-to-video' } } };
    round.notes.push({ id: 'n3', shot: 'shot-077', section: 'intro', change: { prompts: { video: 'gone' } } });
    await writeFile(path, JSON.stringify(round));
    const later = new Date('2026-11-29T10:30:00.000Z');
    await utimes(join(dir, 'assets', 'keyframes', 'shot-004.png'), later, later);

    const plan = await applyShotRound(dir, 3);
    const shot = (parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> }).shots.find((candidate) => candidate.id === 'shot-004')!;
    expect(shot.model_choice).toEqual({ clip: { provider: 'fal', model: 'kling/v4/image-to-video' } });
    expect(plan.changes.map((change) => change.field)).toEqual(['prompts.keyframe', 'model_choice.clip']);
    expect(plan.missing).toEqual([{ note: 'n3', shot: 'shot-077' }]);
    expect(plan.regenerate).toEqual([{ shot: 'shot-004', keyframe: true, clip: true }]);
    expect(plan.repairs.every((repair) => repair.stale)).toBe(true);
  });

  it('writes nothing when a change leaves the storyboard invalid', async () => {
    const { dir } = await workspace();
    const path = join(dir, 'review', 'rounds', '003.json');
    const round = JSON.parse(await readFile(path, 'utf8'));
    round.notes[0].change = { model_choice: { clip: { provider: 'fal', model: 'no-such-model' } } };
    await writeFile(path, JSON.stringify(round));
    const before = await readFile(join(dir, 'storyboard.yaml'), 'utf8');
    await expect(applyShotRound(dir, 3)).rejects.toThrow(/leave storyboard.yaml invalid, so nothing was written/);
    expect(await readFile(join(dir, 'storyboard.yaml'), 'utf8')).toBe(before);
  });

  it('reports a project that was invalid before the round as such and writes nothing', async () => {
    const { dir } = await workspace();
    await rm(join(dir, 'style.yaml'));
    const before = await readFile(join(dir, 'storyboard.yaml'), 'utf8');
    await expect(applyShotRound(dir, 3)).rejects.toThrow(/does not validate before round 3's changes, so nothing was written/);
    expect(await readFile(join(dir, 'storyboard.yaml'), 'utf8')).toBe(before);
  });

  it('refuses a note whose picture lies outside the project and writes nothing for it', async () => {
    const { dir } = await workspace();
    const path = join(dir, 'review', 'rounds', '003.json');
    const round = JSON.parse(await readFile(path, 'utf8'));
    round.notes[0].image = { path: '../../../etc/passwd', modified: 'x' };
    round.notes[1].annotated = '/tmp/elsewhere.png';
    await writeFile(path, JSON.stringify(round));
    const before = await readFile(join(dir, 'storyboard.yaml'), 'utf8');
    const plan = await applyShotRound(dir, 3);
    expect(plan.refused).toEqual([
      { note: 'n1', shot: 'shot-004', reason: '"../../../etc/passwd" is not a path inside the project' },
      { note: 'n2', shot: 'shot-004', reason: '"/tmp/elsewhere.png" is not a path inside the project' },
    ]);
    expect([plan.changes, plan.repairs, plan.regenerate]).toEqual([[], [], []]);
    expect(await readFile(join(dir, 'storyboard.yaml'), 'utf8')).toBe(before);
  });

  it('names the shot when its prompts are null, a value or an alias', async () => {
    for (const prompts of ['null', '"just text"', '*base']) {
      const { dir } = await workspace();
      const text = await readFile(join(dir, 'storyboard.yaml'), 'utf8');
      const document = parseDocument(text);
      const shots = document.get('shots') as YAMLSeq<YAMLMap>;
      const shot = shots.items.find((item) => item.get('id') === 'shot-004')!;
      shot.delete('prompts');
      let changed = document.toString().replace(/(- id: shot-004\n)/, `$1    prompts: ${prompts}\n`);
      if (prompts === '*base') changed = `base: &base { keyframe: k, video: v }\n${changed}`;
      await writeFile(join(dir, 'storyboard.yaml'), changed);
      await expect(applyShotRound(dir, 3), prompts).rejects.toThrow(/shot-004: prompts in storyboard.yaml is not a map/);
    }
  });

  it("refuses a render's round", async () => {
    const { dir } = await workspace();
    await writeFile(join(dir, 'review', 'rounds', '001.json'), JSON.stringify({
      version: 1, round: 1, video: '16x9.mp4', fps: 30, submitted_at: '2026-11-20T10:00:00.000Z',
      notes: [{ id: 'r1', frame: 30, seconds: 1, time: '00:01.000', shots: ['shot-001'], text: 'earlier' }],
    }));
    await expect(applyShotRound(dir, 1)).rejects.toThrow(/render's round/);
    await expect(applyShotRound(dir, 9)).rejects.toThrow(/round 9 does not exist/);
  });

  it('the bounding box of a mark keeps the circle round on a wide image and stays inside it', () => {
    expect(markBox({ x: 0.5, y: 0.5, r: 0.1 }, 1920, 1080)).toBe('0.4,0.3222,0.2,0.3556');
    expect(markBox({ x: 0, y: 1, r: 0.2 }, 100, 100)).toBe('0,0.8,0.2,0.2');
  });
});
