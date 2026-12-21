// A filed clip is what its shot plays: the queue writes the clip's path into storyboard.yaml when it files it, and
// assets-plan, validate and QA do not pass an AI shot that would render the ASSET PENDING placeholder.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { loadProject, ValidationError, type LoadedProject } from '../packages/core/src/index.ts';
import { assetsPlan, formatAssetsPlan } from '../packages/cli/src/assets-plan.ts';
import { clipAssetProblems, clipAssetTarget, isOwnClip } from '../packages/cli/src/clip-assets.ts';
import { checkAssets } from '../packages/cli/src/qa.ts';
import {
  acceptItem,
  addToQueue,
  checkClipAssets,
  loadQueue,
  projectClipAssets,
  runQueue,
  shotClip,
  writeFiledClipAssets,
  type Generated,
  type QueueDeps,
  type QueueEntry,
  type QueueItemInput,
} from '../packages/cli/src/queue.ts';
import { writeClipAssets } from '../packages/cli/src/storyboard-edit.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { AI_STORYBOARD, aiShotsProject, writePassedQueue, type AiShotsProject } from './helpers/ai-shots-project.ts';

const projects: AiShotsProject[] = [];
afterEach(() => {
  for (const project of projects.splice(0)) rmSync(project.directory, { recursive: true, force: true });
});

function fixture(options: Parameters<typeof aiShotsProject>[0] = {}): AiShotsProject {
  const project = aiShotsProject(options);
  projects.push(project);
  return project;
}

const clip = (id: string, extra: Partial<QueueItemInput> = {}): QueueItemInput => ({
  id: `clip:${id}`,
  out: `assets/clips/${id}.mp4`,
  review: { shot: id },
  operation: 'imageToVideo',
  role: 'video.image_to_video.quality',
  prompt: `motion of ${id}`,
  references: [`assets/keyframes/${id}.png`],
  durationSeconds: 4,
  ...extra,
});

type Verdict = Awaited<ReturnType<QueueDeps['review']>>;
const pass: Verdict = { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' };
const fail: Verdict = { verdict: 'fail', score: 3, issues: ['third arm -> two arms'], fix_prompt: 'none' };

/** Deps that write a small file per generation, answer reviews from `verdict`, and keep the log. */
function fakeDeps(project: LoadedProject, verdict: (entry: QueueEntry) => Verdict = () => pass) {
  const log: string[] = [];
  let counter = 0;
  const deps: Partial<QueueDeps> = {
    async generate(_project, entry): Promise<Generated> {
      const file = join(project.paths.assets, 'raw', `gen-${(counter += 1)}.mp4`);
      mkdirSync(join(project.paths.assets, 'raw'), { recursive: true });
      writeFileSync(file, `${entry.id} a${entry.attempt}`);
      return { file, seed: 1, provider: 'mock' };
    },
    review: async (_project, entry) => verdict(entry),
    // The generated files are no videos; nothing is measured.
    clipSize: () => undefined,
    log: (line) => log.push(line),
  };
  return { deps, log };
}

/** The storyboard the fixture has once every filed clip is named: three lines added, one path replaced. */
const NAMED = AI_STORYBOARD.replace('        through the rain\n', '        through the rain\n    asset: assets/clips/shot-002.mp4\n')
  .replace('      - type: ai-clip\n        zIndex: 0\n', '      - type: ai-clip\n        zIndex: 0\n        asset: assets/clips/shot-003.mp4\n')
  .replace('    transition: { type: glitch, duration: 0.22 }\n', '    transition: { type: glitch, duration: 0.22 }\n    asset: assets/clips/shot-006.mp4\n');
const NAMED_AND_REPLACED = NAMED.replace("asset: 'assets/clips/shot-005_upscaled.mp4' # the restore pass", 'asset: assets/clips/shot-005.mp4 # the restore pass');

describe('the clip a queue item files', () => {
  it("is the shot's own clip, also of a lip-sync item, and not a clip filed elsewhere or an image", () => {
    const entry = (id: string, out: string, kind: QueueEntry['kind'] = 'clip') => ({ id, kind, item: {}, out });
    expect(shotClip(entry('clip:shot-007', 'assets/clips/shot-007.mp4'))).toEqual({ shot: 'shot-007', asset: 'assets/clips/shot-007.mp4' });
    expect(shotClip(entry('lipsync:shot-007', 'assets/clips/shot-007.mp4'))).toEqual({ shot: 'shot-007', asset: 'assets/clips/shot-007.mp4' });
    expect(shotClip({ ...entry('take-2', 'assets/clips/shot-007_upscaled.mp4'), review: { shot: 'shot-007' } })?.asset).toBe('assets/clips/shot-007_upscaled.mp4');
    expect(shotClip(entry('clip:shot-007', 'assets/clips/shot-007-alt.mp4'))).toBeUndefined();
    expect(shotClip(entry('clip:shot-007', 'assets/clips/shot-008.mp4'))).toBeUndefined();
    expect(shotClip(entry('keyframe:shot-007', 'assets/keyframes/shot-007.png', 'image'))).toBeUndefined();
    expect(isOwnClip('shot-007', './assets/clips/shot-007.webm')).toBe(true);
    expect(isOwnClip('shot-007', 'assets/clips/attempts/shot-007-a2.mp4')).toBe(false);
  });

  it('goes to the shot, or to the AI-clip layer of a mixed shot, unless that names another file', () => {
    const shots = parse(AI_STORYBOARD).shots as Parameters<typeof clipAssetTarget>[0][];
    const target = (id: string) => clipAssetTarget(shots.find((shot) => shot.id === id)!);
    expect(target('shot-001')).toBeUndefined();
    expect(target('shot-002')).toEqual({});
    expect(target('shot-003')).toEqual({ layer: 0 });
    expect(target('shot-004')).toBeUndefined();
    expect(target('shot-005')).toEqual({ asset: 'assets/clips/shot-005_upscaled.mp4' });
  });
});

describe('queue run', () => {
  it('writes the asset path of every clip it files and leaves the rest of storyboard.yaml as it is', async () => {
    const project = fixture({ assets: 'running', files: ['assets/stills/horizon.png', 'assets/clips/shot-005_upscaled.mp4'] });
    const loaded = await loadProject(project.root);
    addToQueue(loaded, [
      clip('shot-002'),
      clip('shot-003'),
      clip('shot-004'),
      clip('shot-005'),
      // A lip-sync item is written by hand; it files the shot's clip like a clip item.
      clip('shot-006', { id: 'lipsync:shot-006' }),
      // Not the shot's own clip: the storyboard names it by hand.
      clip('shot-002', { id: 'clip:shot-002:alt', out: 'assets/clips/shot-002-alt.mp4' }),
    ]);
    const { deps, log } = fakeDeps(loaded);

    const result = await runQueue(project.root, { deps });

    expect(result.passed).toHaveLength(6);
    expect(result.unwritten).toEqual([]);
    expect(project.storyboard()).toBe(NAMED_AND_REPLACED);
    const assets = log.filter((line) => line.startsWith('asset '));
    expect(assets).toEqual(
      expect.arrayContaining([
        'asset shot-002: asset assets/clips/shot-002.mp4',
        'asset shot-003: layers.0.asset assets/clips/shot-003.mp4',
        'asset shot-004: its asset is assets/stills/horizon.png; storyboard.yaml keeps it, the filed clip is assets/clips/shot-004.mp4',
        'asset shot-005: asset assets/clips/shot-005.mp4 (was assets/clips/shot-005_upscaled.mp4)',
        'asset shot-006: asset assets/clips/shot-006.mp4',
      ]),
    );
    expect(assets).toHaveLength(5);
    // The hook's check passes on what was written.
    await expect(validateProject(project.root, { write: false })).resolves.toBeDefined();
  });

  it('changes nothing on a second run', async () => {
    const project = fixture({ assets: 'running', files: ['assets/stills/horizon.png', 'assets/clips/shot-005_upscaled.mp4'] });
    const loaded = await loadProject(project.root);
    addToQueue(loaded, [clip('shot-002'), clip('shot-003'), clip('shot-005')]);
    await runQueue(project.root, { deps: fakeDeps(loaded).deps });
    const written = project.storyboard();
    const modified = statSync(project.file('storyboard.yaml')).mtimeMs;
    const { deps, log } = fakeDeps(loaded);

    const result = await runQueue(project.root, { deps });

    expect(result.unwritten).toEqual([]);
    expect(log.filter((line) => line.startsWith('asset '))).toEqual([]);
    expect(project.storyboard()).toBe(written);
    expect(statSync(project.file('storyboard.yaml')).mtimeMs).toBe(modified);
    expect((await writeFiledClipAssets(project.root)).map((entry) => entry.status)).toEqual(['unchanged', 'unchanged', 'unchanged']);
  });

  it('writes the path of an item without a review target, and none for a failed clip', async () => {
    const project = fixture({ assets: 'running' });
    const loaded = await loadProject(project.root);
    addToQueue(loaded, [clip('shot-002', { review: undefined }), clip('shot-006')]);
    const { deps } = fakeDeps(loaded, () => fail);

    await runQueue(project.root, { deps });

    const shots = parse(project.storyboard()).shots as { id: string; asset?: string }[];
    expect(shots.find((shot) => shot.id === 'shot-002')!.asset).toBe('assets/clips/shot-002.mp4');
    expect(shots.find((shot) => shot.id === 'shot-006')!.asset).toBeUndefined();
    expect(existsSync(project.file('assets/clips/shot-006.mp4'))).toBe(false);
  });

  it('keeps a clip filed and says so when storyboard.yaml cannot take its path', async () => {
    // shot-002 names a section the timing does not have: the hook would refuse any edit of this storyboard.
    const broken = AI_STORYBOARD.replace('section: verse_1', 'section: bridge');
    const project = fixture({ assets: 'running', storyboard: broken });
    const loaded = await loadProject(project.root);
    // shot-009 is not in the storyboard at all.
    addToQueue(loaded, [clip('shot-006'), clip('shot-009')]);
    const { deps, log } = fakeDeps(loaded);

    const result = await runQueue(project.root, { deps });

    expect(result.passed).toEqual(['clip:shot-006', 'clip:shot-009']);
    expect(readFileSync(project.file('assets/clips/shot-006.mp4'), 'utf8')).toBe('clip:shot-006 a1');
    expect(readFileSync(project.file('assets/clips/shot-009.mp4'), 'utf8')).toBe('clip:shot-009 a1');
    expect(project.storyboard()).toBe(broken);
    expect(result.unwritten).toHaveLength(2);
    expect(result.unwritten.find((line) => line.startsWith('shot-006'))).toMatch(
      /^shot-006: the asset path assets\/clips\/shot-006\.mp4 was not written to storyboard\.yaml \(the project does not validate, so storyboard\.yaml was not changed: .*bridge.*\); the clip stays filed$/,
    );
    expect(result.unwritten.find((line) => line.startsWith('shot-009'))).toBe(
      'shot-009: the asset path assets/clips/shot-009.mp4 was not written to storyboard.yaml (shot-009 is not in storyboard.yaml); the clip stays filed',
    );
    expect(log.some((line) => line.startsWith('asset shot-006: the asset path'))).toBe(true);

    // Once the storyboard validates again, the same mechanical step writes the path.
    project.write('storyboard.yaml', AI_STORYBOARD);
    const repaired = await writeFiledClipAssets(project.root);
    expect(repaired.map((entry) => [entry.shot, entry.status])).toEqual([
      ['shot-006', 'written'],
      ['shot-009', 'failed'],
    ]);
    expect(project.storyboard()).toBe(AI_STORYBOARD.replace('    transition: { type: glitch, duration: 0.22 }\n', '    transition: { type: glitch, duration: 0.22 }\n    asset: assets/clips/shot-006.mp4\n'));
  });
});

describe('queue accept', () => {
  it('writes the asset path of the clip it files', async () => {
    const project = fixture({ assets: 'running' });
    const loaded = await loadProject(project.root);
    addToQueue(loaded, [clip('shot-003')]);
    await runQueue(project.root, { deps: fakeDeps(loaded, () => fail).deps });
    expect(loadQueue(loaded.paths.assets).items[0]!.status).toBe('needs-fix');
    expect(project.storyboard()).toBe(AI_STORYBOARD);
    const lines: string[] = [];

    const accepted = await acceptItem(loaded, 'clip:shot-003', undefined, 'user approved', (line) => lines.push(line));

    expect(accepted.status).toBe('passed');
    expect(lines).toEqual(['shot-003: layers.0.asset assets/clips/shot-003.mp4']);
    expect(project.storyboard()).toBe(
      AI_STORYBOARD.replace('      - type: ai-clip\n        zIndex: 0\n', '      - type: ai-clip\n        zIndex: 0\n        asset: assets/clips/shot-003.mp4\n'),
    );
  });
});

describe('writing a clip path into storyboard.yaml', () => {
  it('adds the line at the end of a file without a final line break', async () => {
    const project = fixture({ storyboard: AI_STORYBOARD.trimEnd() });

    const [written] = await writeClipAssets(project.root, [{ shot: 'shot-006', asset: 'assets/clips/shot-006.mp4' }]);

    expect(written).toMatchObject({ status: 'written', field: 'asset' });
    expect(project.storyboard()).toBe(`${AI_STORYBOARD.trimEnd()}\n    asset: assets/clips/shot-006.mp4\n`);
  });

  it('writes a layer written as a flow map, keeping comments and order', async () => {
    const flow = AI_STORYBOARD.replace(
      '      - type: ai-clip\n        zIndex: 0\n      - type: motion\n        component: LyricCard\n        zIndex: 1\n',
      '      - { type: ai-clip, zIndex: 0 }\n      - { type: motion, component: LyricCard, zIndex: 1 }\n',
    );
    const project = fixture({ storyboard: flow });

    const [written] = await writeClipAssets(project.root, [{ shot: 'shot-003', asset: 'assets/clips/shot-003.mp4' }]);

    expect(written).toMatchObject({ status: 'written', field: 'layers.0.asset' });
    const text = project.storyboard();
    expect((parse(text).shots as { id: string; layers?: unknown[] }[]).find((shot) => shot.id === 'shot-003')!.layers![0]).toEqual({
      type: 'ai-clip',
      zIndex: 0,
      asset: 'assets/clips/shot-003.mp4',
    });
    expect(text).toContain('# The street, as one long take.');
    expect(text).toContain('# the look of the verse');
    expect({ ...parse(text), shots: undefined }).toEqual({ ...parse(flow), shots: undefined });
  });

  it('only fills an empty field unless the clip was filed just now', async () => {
    const project = fixture();
    const upscaled = { shot: 'shot-005', asset: 'assets/clips/shot-005.mp4' };

    expect(await writeClipAssets(project.root, [upscaled])).toEqual([
      { ...upscaled, status: 'kept', field: 'asset', reason: 'its asset is assets/clips/shot-005_upscaled.mp4' },
    ]);
    expect(project.storyboard()).toBe(AI_STORYBOARD);

    expect(await writeClipAssets(project.root, [upscaled], { replace: true })).toEqual([
      { ...upscaled, status: 'written', field: 'asset', previous: 'assets/clips/shot-005_upscaled.mp4' },
    ]);
    // A motion shot has no field for a clip; a shot that plays a still keeps it, filed just now or not.
    expect(
      (
        await writeClipAssets(
          project.root,
          [
            { shot: 'shot-001', asset: 'assets/clips/shot-001.mp4' },
            { shot: 'shot-004', asset: 'assets/clips/shot-004.mp4' },
          ],
          { replace: true },
        )
      ).map((entry) => [entry.shot, entry.status]),
    ).toEqual([
      ['shot-001', 'none'],
      ['shot-004', 'kept'],
    ]);
  });
});

describe('a project whose clips were filed without their paths', () => {
  const FILED = ['shot-002', 'shot-003', 'shot-005', 'shot-006'];
  const files = ['assets/stills/horizon.png', 'assets/clips/shot-005_upscaled.mp4', ...FILED.map((id) => `assets/clips/${id}.mp4`)];

  /** Every item passed and every clip filed, as 0.25.0 left it: no `asset` on shot-002, shot-003's layer and shot-006. */
  function affected(assets: 'done' | 'running' = 'done'): AiShotsProject {
    const project = fixture({ assets, files });
    writePassedQueue(project, ['shot-002', 'shot-003', 'shot-004', 'shot-005', 'shot-006']);
    return project;
  }

  it('assets-plan keeps the batch open and names the step that repairs it', async () => {
    const project = affected('running');

    const packages = await assetsPlan(project.root, { batchSize: 5 });

    expect(packages).toEqual([
      {
        id: 'batch:1',
        kind: 'batch',
        shots: ['shot-002', 'shot-003', 'shot-004', 'shot-005', 'shot-006'],
        status: 'open',
        reason: 'asset path not written: shot-002, shot-003 (layers.0), shot-006 (run queue assets <project>)',
      },
    ]);
    expect(formatAssetsPlan(packages).split('\n').at(-1)).toBe('Next: batch:1');
  });

  it('validate warns about the filed clips while the assets stage runs, and refuses the project once it is done', async () => {
    const running = await loadProject(affected('running').root);
    expect(checkClipAssets(running, running.paths.root)).toEqual([
      'The clip is filed, but storyboard.yaml does not name it as the asset of shot-002, shot-003 (layers.0), shot-006: the render draws a placeholder there. ' +
        'Run `npm run cli -- queue assets .`: it writes the path of every clip the queue has filed.',
    ]);

    const done = await loadProject(affected('done').root);
    let refused: unknown;
    try {
      checkClipAssets(done, done.paths.root);
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).message).toBe('The assets stage is done, but 3 AI clips have no file to play.');
    expect((refused as ValidationError).details).toEqual([expect.stringContaining('Run `npm run cli -- queue assets .`')]);
  });

  it('the hook lets the storyboard pass with a warning, so a fix pass can add a shot before its clip', async () => {
    const { resolved } = await validateProject(affected('done').root, { write: false });
    expect(resolved.warnings.filter((warning) => warning.includes('asset'))).toEqual([
      expect.stringMatching(/^AI clip without an asset: shot-002, shot-003 \(layers\.0\), shot-006\. The render draws a placeholder there\. `npm run cli -- queue assets \S+` writes the path of every clip the queue has filed/),
    ]);
    const before = await validateProject(affected('running').root, { write: false });
    expect(before.resolved.warnings.filter((warning) => warning.includes('asset'))).toEqual([]);
  });

  it('`queue assets` writes the missing paths without generating, once', async () => {
    const project = affected('done');

    const first = await writeFiledClipAssets(project.root);

    expect(first.map((entry) => [entry.shot, entry.status])).toEqual([
      ['shot-002', 'written'],
      ['shot-003', 'written'],
      ['shot-005', 'kept'],
      ['shot-006', 'written'],
    ]);
    // shot-004 plays a still and has no filed clip; shot-005 keeps the `_upscaled` clip it names.
    expect(project.storyboard()).toBe(NAMED);
    const loaded = await loadProject(project.root);
    expect(checkClipAssets(loaded, loaded.paths.root)).toEqual([]);
    expect((await assetsPlan(project.root, { batchSize: 5 }))[0]).toMatchObject({ status: 'done', reason: '' });

    const modified = statSync(project.file('storyboard.yaml')).mtimeMs;
    const second = await writeFiledClipAssets(project.root);
    expect(second.map((entry) => entry.status)).toEqual(['unchanged', 'unchanged', 'kept', 'unchanged']);
    expect(statSync(project.file('storyboard.yaml')).mtimeMs).toBe(modified);
  });

  it('QA fails the assets check until the paths are written', async () => {
    const project = affected('done');
    expect(checkAssets(await loadProject(project.root), true)).toEqual({
      name: 'Assets',
      result: 'FAIL',
      evidence: 'AI clip without an asset (renders a placeholder): shot-002, shot-003 (layers.0), shot-006; run queue assets',
    });

    await writeFiledClipAssets(project.root);

    expect(checkAssets(await loadProject(project.root), true)).toMatchObject({ result: 'PASS' });
  });

  it('running the package again repairs it too', async () => {
    const project = affected('running');
    const loaded = await loadProject(project.root);
    const { deps, log } = fakeDeps(loaded);

    const result = await runQueue(project.root, { deps, shots: ['shot-002', 'shot-003'] });

    expect(result.unwritten).toEqual([]);
    expect(log).toEqual(['asset shot-002: asset assets/clips/shot-002.mp4', 'asset shot-003: layers.0.asset assets/clips/shot-003.mp4']);
    // Only the package's shots: shot-006 belongs to another run.
    expect(project.storyboard()).toBe(NAMED.replace('    asset: assets/clips/shot-006.mp4\n', ''));
  });

  it('a shot without a filed clip, or whose asset names a missing file, is told apart', async () => {
    const project = fixture({ assets: 'done', files: ['assets/clips/shot-002.mp4'] });
    writePassedQueue(project, ['shot-002']);
    const loaded = await loadProject(project.root);

    const report = projectClipAssets(loaded);

    expect(report.unwritten).toEqual([{ shot: 'shot-002', problem: 'no-asset' }]);
    expect(report.noAsset).toEqual([
      { shot: 'shot-003', layer: 0, problem: 'no-asset' },
      { shot: 'shot-006', problem: 'no-asset' },
    ]);
    expect(report.missingFile).toEqual([
      { shot: 'shot-004', problem: 'missing-file', asset: 'assets/stills/horizon.png' },
      { shot: 'shot-005', problem: 'missing-file', asset: 'assets/clips/shot-005_upscaled.mp4' },
    ]);
    expect(() => checkClipAssets(loaded, loaded.paths.root)).toThrow('The assets stage is done, but 5 AI clips have no file to play.');
  });

  it("a mixed shot's AI-clip layer without its own asset plays the shot's asset, as older storyboards wrote it", () => {
    const mixed = (asset?: string) => ({
      id: 'shot-003',
      source: 'mixed' as const,
      ...(asset !== undefined ? { asset } : {}),
      layers: [{ type: 'ai-clip' as const, zIndex: 0 }, { type: 'motion' as const, zIndex: 1, component: 'Grid' }],
    });
    const exists = (asset: string) => asset === 'assets/video/lipsync/take.mp4';
    expect(clipAssetProblems([mixed('assets/video/lipsync/take.mp4')] as never, exists)).toEqual([]);
    expect(clipAssetProblems([mixed('assets/video/lipsync/gone.mp4')] as never, exists)).toEqual([
      { shot: 'shot-003', layer: 0, problem: 'missing-file', asset: 'assets/video/lipsync/gone.mp4' },
    ]);
    expect(clipAssetProblems([mixed()] as never, exists)).toEqual([{ shot: 'shot-003', layer: 0, problem: 'no-asset' }]);
    // Another file is the storyboard's choice: a filed clip does not replace it; the shot's own clip may be refreshed.
    expect(clipAssetTarget(mixed('assets/video/lipsync/take.mp4') as never)).toBeUndefined();
    expect(clipAssetTarget(mixed('assets/clips/shot-003.mp4') as never)).toEqual({ layer: 0, asset: 'assets/clips/shot-003.mp4' });
  });

  it('a shot that plays a still or another clip that exists stays valid', async () => {
    const project = fixture({ files: ['assets/stills/horizon.png', 'assets/clips/shot-005_upscaled.mp4'] });
    const shots = (await loadProject(project.root)).storyboard!.shots.filter((shot) => ['shot-004', 'shot-005'].includes(shot.id));
    expect(clipAssetProblems(shots, (asset) => existsSync(project.file(asset)))).toEqual([]);
  });
});
