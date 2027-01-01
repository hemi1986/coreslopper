// The Clip Check (ADR 0079): the art director judges a clip item before `queue run` or `generate` spends anything on it.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValidationError, loadProject, type LoadedProject } from '../packages/core/src/index.ts';
import { CLIP_CHECK_DEFECTS, checkClip, clipChecksPath, needsClipCheck, type ClipCheckOptions } from '../packages/cli/src/clip-check.ts';
import { BatchItemSchema, generateBatch, type BatchItem } from '../packages/cli/src/generate.ts';
import { addToQueue, formatQueue, loadQueue, retryItem, runQueue, type QueueDeps, type QueueItemInput } from '../packages/cli/src/queue.ts';

const temporary: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A copy of the demo project whose clips run on the local ComfyUI, or on the mock provider. */
async function demo(video: 'comfyui' | 'mock' = 'comfyui'): Promise<LoadedProject> {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-clip-check-'));
  temporary.push(dir);
  const root = join(dir, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
  });
  const config = join(root, 'project.yaml');
  writeFileSync(config, readFileSync(config, 'utf8').replace(/^(\s+video:) mock$/m, `$1 ${video}`));
  const project = await loadProject(root);
  for (const file of ['keyframes/shot-001.png', 'keyframes/shot-002.png', 'keyframes/shot-003.png', 'control.mp4']) put(project, `assets/${file}`, file);
  return project;
}

function put(project: LoadedProject, path: string, content: string): void {
  const file = join(project.paths.root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const clipInput = (shot: string, extra: Partial<QueueItemInput> = {}): QueueItemInput => ({
  id: `clip:${shot}`,
  out: `assets/clips/${shot}.mp4`,
  review: { shot },
  operation: 'referenceToVideo',
  role: 'video.reference_to_video',
  prompt: `The robot of ${shot} lifts its head.`,
  references: [`assets/keyframes/${shot}.png`],
  durationSeconds: 5,
  ...extra,
});
const batchItem = (extra: Record<string, unknown> = {}): BatchItem => {
  const { review: _review, ...item } = clipInput('shot-002');
  return BatchItemSchema.parse({ ...item, shot: 'shot-002', ...extra });
};

const answer = (verdict: 'pass' | 'fail', issues: string[] = []) => JSON.stringify({ verdict, score: 4, issues, fix_prompt: 'give the robot its sheet' });

/** Check options whose art director answers `raw` and keeps the prompts it got. */
function director(raw: string | (() => string)) {
  const prompts: string[] = [];
  const options: ClipCheckOptions = {
    async runner(prompt) {
      prompts.push(prompt);
      return typeof raw === 'string' ? raw : raw();
    },
    async frames(video, directory, count) {
      mkdirSync(directory, { recursive: true });
      return Array.from({ length: count }, (_, n) => {
        const file = join(directory, `${video.split('/').at(-1)}-${n + 1}.png`);
        writeFileSync(file, 'frame');
        return file;
      });
    },
  };
  return { prompts, options };
}

describe('the Clip Check of one item', () => {
  it('shows the art director the prompt, references, control frames, bibles and neighbouring pictures', async () => {
    const project = await demo();
    put(project, 'assets/clips/shot-003.mp4', 'clip');
    const { prompts, options } = director(answer('pass'));
    await checkClip(project, batchItem({ control: { video: 'assets/control.mp4', type: 'depth', strength: 0.8 } }), options);

    const [prompt] = prompts;
    expect(prompt).toContain('The robot of shot-002 lifts its head.');
    expect(prompt).toMatch(/picture 1 \S*assets\/keyframes\/shot-002\.png/);
    expect(prompt).toContain('strength 0.8');
    expect(prompt).toContain('control.mp4-5.png');
    expect(prompt).toContain('storyboard shot shot-002');
    expect(prompt).toContain('style.yaml');
    // The nearest shot on each side: the filed clip's middle frame before the keyframe.
    expect(prompt).toMatch(/neighbouring shots: \S*shot-001\.png, \S*shot-003\.mp4-1\.png/);
    expect(prompt).toContain(CLIP_CHECK_DEFECTS);
  });

  it('shows a motion reference by its frames, not as a picture', async () => {
    const project = await demo();
    put(project, 'assets/move.mp4', 'motion');
    const { prompts, options } = director(answer('pass'));
    await checkClip(project, batchItem({ references: ['assets/move.mp4', 'assets/keyframes/shot-002.png'] }), options);
    expect(prompts[0]).toMatch(/picture 1 \S*shot-002\.png/);
    expect(prompts[0]).not.toContain('picture 2');
    expect(prompts[0]).toMatch(/reference video steers motion and camera; .*move\.mp4-1\.png.*move\.mp4-5\.png/);
  });

  it('tells a continued clip and a clip from a keyframe from a poor prompt', async () => {
    const project = await demo();
    const { prompts, options } = director(answer('pass'));
    await checkClip(project, batchItem({ operation: 'imageToVideo', role: 'video.image_to_video' }), options);
    await checkClip(project, batchItem({ prompt: 'It goes on.', chainClip: '/x/clip.mp4', operation: 'imageToVideo', role: 'video.image_to_video' }), options);
    expect(prompts[0]).toContain('The start picture is approved');
    expect(prompts[1]).toContain('The clip continues another clip');
  });

  it('judges unchanged content once, also under another id, seed or model setting', async () => {
    const project = await demo();
    const { prompts, options } = director(answer('fail', ['white figures without a reference -> add the sheet']));
    const first = await checkClip(project, batchItem(), options);
    const again = await checkClip(project, batchItem({ id: 'another', seed: 99, params: { speed: 'x' } }), options);
    expect(first).toMatchObject({ verdict: 'fail' });
    expect(again).toMatchObject({ verdict: 'fail', cached: true, issues: first.issues });
    expect(prompts).toHaveLength(1);
  });

  it('judges again when the prompt, a file, the control strength or the shot changed', async () => {
    const project = await demo();
    const { prompts, options } = director(answer('pass'));
    const control = { video: 'assets/control.mp4', type: 'depth', strength: 1 };
    await checkClip(project, batchItem({ control }), options);
    await checkClip(project, batchItem({ control, prompt: 'Another prompt.' }), options);
    await checkClip(project, batchItem({ control: { ...control, strength: 0.7 } }), options);
    put(project, 'assets/keyframes/shot-002.png', 'a new picture');
    await checkClip(project, batchItem({ control }), options);
    project.storyboard!.shots.find((shot) => shot.id === 'shot-002')!.description = 'The lamps go out.';
    await checkClip(project, batchItem({ control }), options);
    expect(prompts).toHaveLength(5);
  });

  it('passes an answer that only holds notes', async () => {
    const project = await demo();
    expect(await checkClip(project, batchItem(), director(answer('fail', ['note: a little dark'])).options)).toMatchObject({ verdict: 'pass' });
  });

  it('records nothing when it cannot run, so it is asked again', async () => {
    const project = await demo();
    await expect(checkClip(project, batchItem(), director('I could not look at it.').options)).rejects.toThrow(/No verdict/);
    vi.stubEnv('CORESLOPPER_CLAUDE_BIN', join(project.paths.root, 'no-claude'));
    await expect(checkClip(project, batchItem())).rejects.toThrow(/Could not start/);
    expect(existsSync(clipChecksPath(project))).toBe(false);
  });

  it("records the user's skip for exactly this content", async () => {
    const project = await demo();
    const { prompts, options } = director(answer('fail', ['no reference -> add it']));
    await checkClip(project, batchItem(), options);
    expect(await checkClip(project, batchItem(), { ...options, skip: 'the statues are meant to be white' })).toMatchObject({
      verdict: 'skipped',
      note: 'the statues are meant to be white',
      issues: ['no reference -> add it'],
    });
    expect(await checkClip(project, batchItem(), options)).toMatchObject({ verdict: 'skipped', cached: true });
    expect(await checkClip(project, batchItem({ prompt: 'Changed.' }), options)).toMatchObject({ verdict: 'fail' });
    expect(prompts).toHaveLength(2);
  });

  it('covers generated clips on a real provider only', () => {
    expect(needsClipCheck({ operation: 'lipSync' }, 'fal')).toBe(true);
    expect(needsClipCheck({ operation: 'textToVideo' }, 'mock')).toBe(false);
    expect(needsClipCheck({ operation: 'editImage' }, 'comfyui')).toBe(false);
    expect(needsClipCheck({ operation: 'rippleVideo' }, 'comfyui')).toBe(false);
  });
});

describe('the Clip Check in the queue', () => {
  type Check = QueueDeps['check'];
  const ok = { verdict: 'pass' as const, issues: [], fix_prompt: 'none' };
  const bad = { verdict: 'fail' as const, issues: ['a white figure without a reference -> add the sheet', 'note: dark'], fix_prompt: 'fixed' };

  function deps(project: LoadedProject, check: Check) {
    const events: string[] = [];
    const queueDeps: Partial<QueueDeps> = {
      async check(target, entry) {
        events.push(`check ${entry.id}`);
        return check(target, entry);
      },
      async generate(_project, entry) {
        events.push(`generate ${entry.id} a${entry.attempt}`);
        const file = join(project.paths.assets, `raw-${entry.id.replace(':', '-')}.mp4`);
        writeFileSync(file, 'clip');
        return { file, provider: 'comfyui' };
      },
      review: async () => ({ verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' }),
      lastFrame: async (_clip, output) => {
        events.push('last frame');
        writeFileSync(output, 'last frame');
      },
      clipSize: () => undefined,
      log: () => undefined,
    };
    return { events, queueDeps };
  }

  it('holds a failed item back as needs-fix with its issues and generates the others', async () => {
    const project = await demo();
    addToQueue(project, [clipInput('shot-001'), clipInput('shot-002')]);
    const { events, queueDeps } = deps(project, async (_project, entry) => (entry.id === 'clip:shot-001' ? bad : ok));
    const result = await runQueue(project.paths.root, { deps: queueDeps });

    expect(result).toMatchObject({ passed: ['clip:shot-002'], needsFix: ['clip:shot-001'] });
    expect(events).not.toContain('generate clip:shot-001 a1');
    const entry = loadQueue(project.paths.assets).items.find((item) => item.id === 'clip:shot-001')!;
    expect(entry).toMatchObject({ status: 'needs-fix', attempt: 1, attempts: [] });
    expect(formatQueue(loadQueue(project.paths.assets))).toContain('a white figure without a reference -> add the sheet');
  });

  it('checks a fixed item again and keeps the number of the attempt that never ran', async () => {
    const project = await demo();
    addToQueue(project, [clipInput('shot-001')]);
    const { events, queueDeps } = deps(project, async (_project, entry) => (entry.item.prompt === 'fixed' ? ok : bad));
    await runQueue(project.paths.root, { deps: queueDeps });
    expect(retryItem(project.paths.assets, 'clip:shot-001', { prompt: 'fixed' })).toMatchObject({ status: 'pending', attempt: 1 });
    expect(await runQueue(project.paths.root, { deps: queueDeps })).toMatchObject({ passed: ['clip:shot-001'] });
    expect(events).toEqual(['check clip:shot-001', 'check clip:shot-001', 'generate clip:shot-001 a1']);
  });

  it('holds an item whose check cannot run as an error, never as a pass', async () => {
    const project = await demo();
    addToQueue(project, [clipInput('shot-001')]);
    const { events, queueDeps } = deps(project, () => Promise.reject(new ValidationError('Clip check timed out after 600 s.')));
    expect(await runQueue(project.paths.root, { deps: queueDeps })).toMatchObject({ errors: ['clip:shot-001'], passed: [] });
    expect(events).toEqual(['check clip:shot-001']);
    expect(loadQueue(project.paths.assets).items[0]!.error).toMatch(/clip check could not run.*timed out after 600 s/);
  });

  it('generates other ready items while a check runs', async () => {
    const project = await demo();
    addToQueue(project, [
      clipInput('shot-001'),
      { id: 'keyframe:shot-003', out: 'assets/keyframes/shot-003.png', operation: 'generateImage', role: 'image.keyframe', prompt: 'a gate' },
    ]);
    let imageDone = () => {};
    const image = new Promise<void>((done) => (imageDone = done));
    const { events, queueDeps } = deps(project, async () => {
      await image;
      return ok;
    });
    const generate = queueDeps.generate!;
    queueDeps.generate = async (target, entry) => {
      const result = await generate(target, entry);
      if (entry.kind === 'image') imageDone();
      return result;
    };
    // The check only ends once the image was generated: a queue that waited for it would never finish.
    expect((await runQueue(project.paths.root, { deps: queueDeps })).passed).toHaveLength(2);
    expect(events.indexOf('generate keyframe:shot-003 a1')).toBeLessThan(events.indexOf('generate clip:shot-001 a1'));
  });

  it('extracts the start frame of a chained clip before its check', async () => {
    const project = await demo();
    put(project, 'assets/clips/shot-001.mp4', 'clip');
    addToQueue(project, [clipInput('shot-002', { chainFrom: 'clip:shot-001', references: ['assets/keyframes/start.png'] })]);
    const { events, queueDeps } = deps(project, async () => ok);
    await runQueue(project.paths.root, { deps: queueDeps });
    expect(events.slice(0, 2)).toEqual(['last frame', 'check clip:shot-002']);
  });

  it("hands the user's skip to the check, and drops it when the item changes", async () => {
    const project = await demo();
    addToQueue(project, [clipInput('shot-001')]);
    // The real check: a skip is recorded without a run of the art director.
    vi.stubEnv('CORESLOPPER_CLAUDE_BIN', join(project.paths.root, 'no-claude'));
    const { events, queueDeps } = deps(project, async () => ok);
    delete queueDeps.check;
    await runQueue(project.paths.root, { deps: queueDeps });
    expect(events).toEqual([]);
    expect(retryItem(project.paths.assets, 'clip:shot-001', { skipCheck: 'meant this way' }).check).toEqual({ skip: 'meant this way' });
    expect(await runQueue(project.paths.root, { deps: queueDeps })).toMatchObject({ passed: ['clip:shot-001'] });
    expect(JSON.parse(readFileSync(clipChecksPath(project), 'utf8'))).toMatchObject({ verdict: 'skipped', note: 'meant this way', item: 'clip:shot-001' });
    expect(retryItem(project.paths.assets, 'clip:shot-001', { prompt: 'changed' }).check).toBeUndefined();
  });

  it('does not check the mock provider', async () => {
    const project = await demo('mock');
    addToQueue(project, [clipInput('shot-001')]);
    const { events, queueDeps } = deps(project, async () => bad);
    expect(await runQueue(project.paths.root, { deps: queueDeps })).toMatchObject({ passed: ['clip:shot-001'] });
    expect(events).toEqual(['generate clip:shot-001 a1']);
  });
});

describe('the Clip Check in generate', () => {
  /** Writes a batch and runs it with a faked batch run; `ran` holds the ids of every real run. */
  async function generate(project: LoadedProject, items: Record<string, unknown>[], verdicts: Record<string, 'pass' | 'fail' | 'broken'>, dryRun = false) {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const batchPath = join(project.paths.root, 'batch.json');
    writeFileSync(batchPath, JSON.stringify(items));
    const events: string[] = [];
    const error = await generateBatch({
      projectDir: project.paths.root,
      batchPath,
      dryRun,
      async check(item) {
        events.push(`check ${item.id}`);
        const verdict = verdicts[item.id!]!;
        if (verdict === 'broken') throw new ValidationError('Clip check timed out after 600 s.');
        return { hash: 'h', item: item.id!, verdict, issues: verdict === 'fail' ? ['no reference -> add it'] : [], fix_prompt: 'fixed', checkedAt: '' };
      },
      async runItems(_target, batch, options) {
        events.push(`${options?.dryRun ? 'estimate' : 'run'} ${batch.map((item) => item.id).join(',')}`);
        return [];
      },
    }).then(() => undefined, (thrown: unknown) => thrown as ValidationError);
    return { events, error };
  }
  const { review: _r, after: _a, ...one } = clipInput('shot-001');
  const { review: _r2, after: _a2, ...two } = clipInput('shot-002');
  const picture = { id: 'image', operation: 'editImage', role: 'image.edit', prompt: 'a gate', references: ['assets/keyframes/shot-001.png'], out: 'assets/keyframes/shot-002.png' };

  it('generates what passed and names what was held back, with exit through an error', async () => {
    const { events, error } = await generate(await demo(), [one, two, { ...two, id: 'three' }], { 'clip:shot-001': 'fail', 'clip:shot-002': 'pass', three: 'broken' });
    expect(events[0]).toBe('estimate clip:shot-001,clip:shot-002,three');
    expect(events.filter((event) => event.startsWith('run'))).toEqual(['run clip:shot-002']);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error!.message).toContain('2 clip item(s) not generated');
    expect(error!.details.join('\n')).toMatch(/clip:shot-001: no reference -> add it\n {2}Fix: fixed[\s\S]*three: clip check could not run: .*timed out/);
  });

  it('checks a clip made from a picture of the same batch once that picture is there', async () => {
    const { events, error } = await generate(await demo(), [picture, two], { 'clip:shot-002': 'pass' });
    expect(error).toBeUndefined();
    expect(events).toEqual(['estimate image,clip:shot-002', 'run image', 'check clip:shot-002', 'run clip:shot-002']);
  });

  it('checks nothing on a dry run or on the mock provider', async () => {
    expect((await generate(await demo(), [one], {}, true)).events).toEqual(['estimate clip:shot-001']);
    expect((await generate(await demo('mock'), [one], {})).events).toEqual(['run clip:shot-001']);
  });
});
