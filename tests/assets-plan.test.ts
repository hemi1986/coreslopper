// assets-plan (ST-154, RM-AssetPackages): the assets stage cut into asset packages – one per planned component, then the
// AI shots in batches – with each package's status derived from the storyboard, the motion registry, the verdict log,
// the generation queue and the files the AI shots name.
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';
import { BUILTIN_MOTION, StoryboardSchema, type MotionManifest } from '@coreslopper/core';
import { assetPackages, assetsPlan, formatAssetsPlan, isAiShot, nextPackage, type AssetPlanInput } from '../packages/cli/src/assets-plan.ts';
import { createProject } from '../packages/cli/src/new-project.ts';

const id = (n: number) => `shot-${String(n).padStart(3, '0')}`;

function shot(n: number, fields: Record<string, unknown>) {
  return { id: id(n), section: 'verse', start: { type: 'time', seconds: n }, end: { type: 'time', seconds: n + 1 }, description: `shot ${n}`, ...fields };
}

const motionShot = (n: number, component: string) => shot(n, { source: 'motion', motion: { component } });
const prompts = { keyframe: 'k', video: 'v' };
/** An AI shot that names its filed clip, as the queue writes it. */
const aiShot = (n: number) => shot(n, { source: 'ai-clip', prompts, asset: `assets/clips/${id(n)}.mp4` });

/** Two planned components A and B, drawn by shot-001 and shot-002, and seven AI shots shot-003 … shot-009. */
function storyboard() {
  return StoryboardSchema.parse({
    version: 1,
    components: [
      { name: 'A', purpose: 'The first planned component.' },
      { name: 'B', purpose: 'The second planned component.' },
    ],
    shots: [motionShot(1, 'A'), motionShot(2, 'B'), ...[3, 4, 5, 6, 7, 8, 9].map(aiShot)],
  });
}

const registered = (...names: string[]): MotionManifest => ({ ...BUILTIN_MOTION, ...Object.fromEntries(names.map((name) => [name, BUILTIN_MOTION.TitleCard!])) });

type Item = AssetPlanInput['queue']['items'][number];
function item(shotId: string, kind: 'keyframe' | 'clip', status: Item['status']): Item {
  const out = kind === 'keyframe' ? `assets/keyframes/${shotId}.png` : `assets/clips/${shotId}.mp4`;
  return { id: `${kind}:${shotId}`, kind: kind === 'keyframe' ? 'image' : 'clip', item: {}, out, review: { shot: shotId }, after: [], status, attempt: 1, order: 0, attempts: [] };
}

function input(fields: Partial<AssetPlanInput> = {}): AssetPlanInput {
  return { storyboard: storyboard(), registry: BUILTIN_MOTION, verdicts: [], queue: { items: [] }, batchSize: 5, ...fields };
}

const byId = (packages: ReturnType<typeof assetPackages>, key: string) => packages.find((entry) => entry.id === key)!;

describe('assets-plan packages', () => {
  it('lists the planned components, then the AI shots in batches of asset_batch_size', () => {
    const packages = assetPackages(input());
    expect(packages.map((entry) => [entry.id, entry.shots])).toEqual([
      ['component:A', ['shot-001']],
      ['component:B', ['shot-002']],
      ['batch:1', ['shot-003', 'shot-004', 'shot-005', 'shot-006', 'shot-007']],
      ['batch:2', ['shot-008', 'shot-009']],
    ]);
  });

  it('counts the AI layers of a mixed shot, not a mixed shot without one', () => {
    expect(isAiShot({ source: 'mixed', layers: [{ type: 'ai-clip', zIndex: 0 }] })).toBe(true);
    expect(isAiShot({ source: 'mixed', layers: [{ type: 'motion', zIndex: 0 }] })).toBe(false);
    expect(isAiShot({ source: 'motion' })).toBe(false);
  });

  it('has no package without planned components and AI shots', () => {
    const packages = assetPackages(input({ storyboard: StoryboardSchema.parse({ version: 1, shots: [motionShot(1, 'TitleCard')] }) }));
    expect(packages).toEqual([]);
    expect(formatAssetsPlan(packages)).toBe('All asset packages done.');
    expect(nextPackage(packages)).toBeUndefined();
  });
});

describe('assets-plan component status', () => {
  it('is open while the registry lacks the component, or it has no verdict', () => {
    const packages = assetPackages(input({ registry: registered('B') }));
    expect(byId(packages, 'component:A')).toMatchObject({ status: 'open', reason: 'not in the registry' });
    expect(byId(packages, 'component:B')).toMatchObject({ status: 'open', reason: 'no verdict' });
  });

  it('is done on a passing latest verdict, open on one failed verdict, done after three failed ones', () => {
    const fail = (name: string) => ({ subject: `component:${name}`, verdict: 'fail' as const });
    const pass = (name: string) => ({ subject: `component:${name}`, verdict: 'pass' as const });
    const verdicts = [fail('A'), pass('A'), fail('B'), fail('C'), fail('C'), fail('C')];
    const plan = StoryboardSchema.parse({
      version: 1,
      components: ['A', 'B', 'C'].map((name) => ({ name, purpose: `Component ${name}.` })),
      shots: [motionShot(1, 'A'), motionShot(2, 'B'), motionShot(3, 'C')],
    });
    const packages = assetPackages(input({ storyboard: plan, registry: registered('A', 'B', 'C'), verdicts }));
    expect(byId(packages, 'component:A')).toMatchObject({ status: 'done', reason: '' });
    expect(byId(packages, 'component:B')).toMatchObject({ status: 'open', reason: 'last verdict failed (1 of 3)' });
    expect(byId(packages, 'component:C')).toMatchObject({ status: 'done', reason: 'accepted after 3 failed verdicts' });
  });
});

describe('assets-plan batch status', () => {
  const shots = [3, 4, 5, 6, 7].map(id);

  it('is done when every queue item of its shots has passed or was accepted', () => {
    const items = shots.flatMap((shotId) => [item(shotId, 'keyframe', 'passed'), item(shotId, 'clip', 'passed')]);
    items[1]!.note = 'accepted attempt 2';
    const packages = assetPackages(input({ registry: registered('A', 'B'), queue: { items } }));
    expect(byId(packages, 'batch:1')).toMatchObject({ status: 'done', reason: '' });
    expect(byId(packages, 'batch:2')).toMatchObject({ status: 'open', reason: '2 missing' });
  });

  it('is open with a needs-fix item, counting what is missing, failed or waiting', () => {
    const items = [
      item(id(3), 'keyframe', 'passed'),
      item(id(3), 'clip', 'needs-fix'),
      item(id(4), 'keyframe', 'passed'),
      item(id(4), 'clip', 'pending'),
      item(id(5), 'keyframe', 'reviewing'),
      item(id(6), 'clip', 'error'),
    ];
    const packages = assetPackages(input({ queue: { items } }));
    expect(byId(packages, 'batch:1')).toMatchObject({ status: 'open', reason: '1 missing, 2 failed, 2 waiting' });
  });

  it('counts an item without a review target by the shot its id names (queue add without review)', () => {
    const items = shots.flatMap((shotId) => [item(shotId, 'keyframe', 'passed'), item(shotId, 'clip', 'passed')]);
    for (const entry of items) delete entry.review;
    items.push({ ...item(id(3), 'keyframe', 'passed'), id: `guide:${id(3)}:2`, review: undefined });
    const packages = assetPackages(input({ registry: registered('A', 'B'), queue: { items } }));
    expect(byId(packages, 'batch:1')).toMatchObject({ status: 'done', reason: '' });
  });
});

describe('assets-plan batch status: what the shots play', () => {
  const passed = (...shots: number[]) => shots.flatMap((n) => [item(id(n), 'keyframe', 'passed'), item(id(n), 'clip', 'passed')]);
  const plan = (shots: unknown[], fields: Partial<AssetPlanInput> = {}) =>
    assetPackages(input({ storyboard: StoryboardSchema.parse({ version: 1, shots }), ...fields }))[0]!;
  const bare = (n: number) => shot(n, { source: 'ai-clip', prompts });

  it('is open while a shot does not name its filed clip, and names the step that writes the path', () => {
    const batch = plan([aiShot(1), bare(2), bare(3)], { queue: { items: passed(1, 2, 3) } });
    expect(batch).toMatchObject({ status: 'open', reason: 'asset path not written: shot-002, shot-003 (run queue assets <project>)' });
  });

  it('is open for a shot without an asset and without a filed clip', () => {
    // shot-002 has only its keyframe; the clip of shot-003 passed, but its file is gone.
    const items = [...passed(1), item(id(2), 'keyframe', 'passed'), ...passed(3)];
    const batch = plan([aiShot(1), bare(2), bare(3)], { queue: { items }, exists: (path) => path !== 'assets/clips/shot-003.mp4' });
    expect(batch).toMatchObject({ status: 'open', reason: 'no asset: shot-002, shot-003' });
  });

  it('is open while an asset names a file the project does not hold', () => {
    const batch = plan([aiShot(1), aiShot(2)], { queue: { items: passed(1, 2) }, exists: (path) => path !== 'assets/clips/shot-002.mp4' });
    expect(batch).toMatchObject({ status: 'open', reason: 'asset file missing: shot-002 assets/clips/shot-002.mp4' });
  });

  it('is done with a shot that plays a still, another shot\'s clip or its restored clip', () => {
    const shots = [
      aiShot(1),
      shot(2, { source: 'ai-clip', prompts, asset: 'assets/stills/horizon.png' }),
      shot(3, { source: 'ai-clip', prompts, asset: 'assets/clips/shot-001.mp4' }),
      shot(4, { source: 'ai-clip', prompts, asset: 'assets/clips/shot-004_upscaled.mp4' }),
    ];
    // The queue builds no clip for shot-002 and shot-003; shot-004's filed clip is not the one it plays.
    const items = [...passed(1, 4), item(id(2), 'keyframe', 'passed'), item(id(3), 'keyframe', 'passed')];
    expect(plan(shots, { queue: { items } })).toMatchObject({ status: 'done', reason: '' });
  });

  it('reads a mixed shot\'s clip from its AI-clip layer, where the renderer reads it', () => {
    const layers = (asset?: string) => [{ type: 'ai-clip', zIndex: 0, ...(asset ? { asset } : {}) }, { type: 'motion', component: 'TitleCard', zIndex: 1 }];
    const named = shot(1, { source: 'mixed', prompts, layers: layers('assets/clips/shot-001.mp4') });
    const unnamed = shot(2, { source: 'mixed', prompts, layers: layers() });
    expect(plan([named, unnamed], { queue: { items: passed(1, 2) } })).toMatchObject({
      status: 'open',
      reason: 'asset path not written: shot-002 (layers.0) (run queue assets <project>)',
    });
    expect(plan([named], { queue: { items: passed(1) } })).toMatchObject({ status: 'done', reason: '' });
    // A layer without its own asset plays the mixed shot's, as older storyboards wrote it.
    const onTheShot = shot(2, { source: 'mixed', prompts, asset: 'assets/clips/shot-002.mp4', layers: layers() });
    expect(plan([named, onTheShot], { queue: { items: passed(1, 2) } })).toMatchObject({ status: 'done', reason: '' });
  });

  it('counts a shot whose items are still open by its items only', () => {
    const items = [...passed(1), item(id(2), 'keyframe', 'passed'), item(id(2), 'clip', 'pending')];
    expect(plan([aiShot(1), bare(2)], { queue: { items } })).toMatchObject({ status: 'open', reason: '1 waiting' });
    const mixedReasons = [...passed(1), item(id(2), 'keyframe', 'passed'), item(id(2), 'clip', 'needs-fix')];
    expect(plan([bare(1), bare(2)], { queue: { items: mixedReasons } })).toMatchObject({
      status: 'open',
      reason: '1 failed; asset path not written: shot-001 (run queue assets <project>)',
    });
  });
});

describe('assets-plan output', () => {
  it('prints one line per package and the next open one; --next is the first open id, nothing when all are done', () => {
    const packages = assetPackages(input({ registry: registered('A') }));
    const text = formatAssetsPlan(packages).split('\n');
    expect(text[0]).toMatch(/^component:A {2}open {2}shot-001 +no verdict$/);
    expect(text.at(-1)).toBe('Next: component:A');
    expect(nextPackage(packages)?.id).toBe('component:A');
    const done = packages.map((entry) => ({ ...entry, status: 'done' as const }));
    expect(nextPackage(done)).toBeUndefined();
    expect(formatAssetsPlan(done).split('\n').at(-1)).toBe('All asset packages done.');
  });
});

// The command on a project in a temp workspace: it reads storyboard, verdicts.jsonl and assets/queue.json.
const temporary: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = `${(await stat(path)).mtimeMs}:${await readFile(path, 'utf8')}`;
  }
  return files;
}

describe('assets-plan on a project', () => {
  it('derives the packages from the files and writes nothing', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'coreslopper-assets-plan-'));
    temporary.push(workspace);
    for (const folder of ['config', 'templates']) await cp(join(process.cwd(), folder), join(workspace, folder), { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const projectDir = await createProject({ root: workspace, slug: 'plan', budget: 10, distribution: 'internal' });
    await writeFile(join(projectDir, 'storyboard.yaml'), stringify(storyboard()), 'utf8');
    await mkdir(join(projectDir, 'assets', 'review'), { recursive: true });
    await writeFile(join(projectDir, 'assets', 'review', 'verdicts.jsonl'), `${JSON.stringify({ subject: 'component:A', verdict: 'pass' })}\n{torn\n`, 'utf8');
    const items = [3, 4, 5, 6, 7].flatMap((n) => [item(id(n), 'keyframe', 'passed'), item(id(n), 'clip', 'passed')]);
    await writeFile(join(projectDir, 'assets', 'queue.json'), JSON.stringify({ version: 1, items }), 'utf8');
    // The filed clips the storyboard names; shot-007's is gone.
    await mkdir(join(projectDir, 'assets', 'clips'), { recursive: true });
    for (const n of [3, 4, 5, 6]) await writeFile(join(projectDir, 'assets', 'clips', `${id(n)}.mp4`), 'clip', 'utf8');
    const before = await snapshot(workspace);

    const packages = await assetsPlan(projectDir, { registry: registered('A'), batchSize: 5 });

    expect(packages.map((entry) => [entry.id, entry.status, entry.reason])).toEqual([
      ['component:A', 'done', ''],
      ['component:B', 'open', 'not in the registry'],
      ['batch:1', 'open', 'asset file missing: shot-007 assets/clips/shot-007.mp4'],
      ['batch:2', 'open', '2 missing'],
    ]);
    expect(await snapshot(workspace)).toEqual(before);
    await writeFile(join(projectDir, 'assets', 'clips', `${id(7)}.mp4`), 'clip', 'utf8');
    expect((await assetsPlan(projectDir, { registry: registered('A'), batchSize: 5 }))[2]).toMatchObject({ id: 'batch:1', status: 'done', reason: '' });
  });

  it('takes asset_batch_size from the workspace defaults', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'coreslopper-assets-plan-'));
    temporary.push(workspace);
    for (const folder of ['config', 'templates']) await cp(join(process.cwd(), folder), join(workspace, folder), { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const projectDir = await createProject({ root: workspace, slug: 'plan', budget: 10, distribution: 'internal' });
    await writeFile(join(projectDir, 'storyboard.yaml'), stringify(storyboard()), 'utf8');
    const packages = await assetsPlan(projectDir, { registry: registered('A', 'B') });
    expect(packages.filter((entry) => entry.kind === 'batch').map((entry) => entry.shots.length)).toEqual([5, 2]);
  });
});
