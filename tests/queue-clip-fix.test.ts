import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { loadProject } from '../packages/core/src/index.ts';
import { addToQueue, loadQueue, runQueue, type Generated, type QueueDeps } from '../packages/cli/src/queue.ts';
import { checkFixOperation, describeFixOperation, parseFixOperation } from '../packages/cli/src/fix-operation.ts';
import { parseVerdict } from '../packages/cli/src/review-image.ts';
import { readVerdicts } from '../packages/cli/src/verdicts.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };

describe('the verdict of a failed clip names a repair (ST-199, a task)', () => {
  it('accepts a clip edit or a clip dub and refuses the rest', () => {
    expect(parseFixOperation({ type: 'edit', edit: 'mask', box })).toEqual({ type: 'edit', edit: 'mask', box });
    expect(parseFixOperation({ type: 'edit', edit: 'face_fix', box })).toMatchObject({ edit: 'face_fix' });
    expect(parseFixOperation({ type: 'edit', edit: 'prompt' })).toEqual({ type: 'edit', edit: 'prompt' });
    expect(parseFixOperation({ type: 'dub' })).toEqual({ type: 'dub' });
    expect(parseFixOperation(undefined)).toBeUndefined();
    expect(() => parseFixOperation({ type: 'edit', edit: 'mask' })).toThrow(/needs a box/);
    expect(() => parseFixOperation({ type: 'edit', edit: 'face_fix' })).toThrow(/needs a box/);
    expect(() => parseFixOperation({ type: 'edit', edit: 'swap' })).toThrow(/Invalid fix_operation/);
    expect(() => parseFixOperation({ type: 'edit', edit: 'mask', box: { ...box, width: 1.5 } })).toThrow(/Invalid fix_operation/);
    expect(() => parseFixOperation({ type: 'extend' })).toThrow(/Invalid fix_operation/);
    const fix = parseFixOperation({ type: 'dub' });
    expect(() => checkFixOperation({ verdict: 'pass', fix_operation: fix }, 'clip')).toThrow(/failed verdict/);
    expect(() => checkFixOperation({ verdict: 'fail', fix_operation: fix }, 'image')).toThrow(/clip verdict/);
    expect(() => checkFixOperation({ verdict: 'fail', fix_operation: fix }, 'audio')).toThrow(/clip verdict/);
    expect(() => checkFixOperation({ verdict: 'fail', fix_operation: fix }, 'clip')).not.toThrow();
    expect(describeFixOperation({ type: 'edit', edit: 'mask', box })).toBe('Fix: clip edit, mask');
    expect(describeFixOperation({ type: 'dub' })).toBe('Fix: clip dub');
  });

  it('a verdict with a fix operation round-trips through verdicts.jsonl', () => {
    const raw = JSON.stringify({ structured_output: { verdict: 'fail', score: 3, issues: ['six fingers -> five'], fix_prompt: 'five fingers', fix_operation: { type: 'edit', edit: 'mask', box } } });
    const parsed = parseVerdict(raw);
    expect(parsed.fix_operation).toEqual({ type: 'edit', edit: 'mask', box });
    const dir = mkdtempSync(join(tmpdir(), 'cs-verdicts-'));
    temporary.push(dir);
    const path = join(dir, 'verdicts.jsonl');
    writeFileSync(path, `${JSON.stringify({ image: 'f.png', subject: 'shot-001', attempt: 1, ...parsed, reviewedAt: 'now' })}\n`);
    expect(readVerdicts(path)[0]).toMatchObject({ fix_operation: { type: 'edit', edit: 'mask', box } });
  });
});

/** A copy of the demo project whose clip edit and dub resolve to tela (or to no model). */
async function project(choice: Record<string, { provider: string; model: string }>) {
  const dir = mkdtempSync(join(tmpdir(), 'cs-clip-fix-'));
  temporary.push(dir);
  const root = join(dir, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, { recursive: true, filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source) });
  mkdirSync(join(root, 'assets'), { recursive: true });
  const file = join(root, 'project.yaml');
  const config = parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  config.model_choice = { ...((config.model_choice as object | undefined) ?? {}), ...choice };
  writeFileSync(file, stringify(config));
  return loadProject(root);
}

const tela = { provider: 'tela', model: 'minimax-h3' };
const failed = (fix_operation: Awaited<ReturnType<QueueDeps['review']>>['fix_operation'], fix_prompt = 'five fingers on her left hand') =>
  ({ verdict: 'fail', score: 3, issues: ['six fingers on her left hand -> five', 'note: dark'], fix_prompt, ...(fix_operation ? { fix_operation } : {}) }) as Awaited<ReturnType<QueueDeps['review']>>;

/** Runs a clip item whose first attempt fails with `verdict`; attempts after it pass. */
async function run(target: Awaited<ReturnType<typeof project>>, verdict: ReturnType<typeof failed>, maxAttempts = 3) {
  addToQueue(target, [{ id: 'clip:shot-001', out: 'assets/clips/shot-001.mp4', review: { shot: 'shot-001' }, operation: 'imageToVideo', role: 'video.image_to_video.quality', prompt: 'she waves', references: ['assets/keyframes/shot-001.png'], durationSeconds: 4, seed: 5 }]);
  const generated: Record<string, unknown>[] = [];
  let counter = 0;
  const deps: Partial<QueueDeps> = {
    async generate(_project, entry): Promise<Generated> {
      generated.push({ ...entry.item });
      const file = join(target.paths.assets, 'raw', `gen-${(counter += 1)}.mp4`);
      mkdirSync(join(target.paths.assets, 'raw'), { recursive: true });
      writeFileSync(file, `a${entry.attempt}`);
      return { file, seed: 5, provider: 'mock' };
    },
    async review(_project, _entry, _file, attempt) {
      return attempt === 1 ? verdict : { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' };
    },
    lastFrame: async () => undefined,
    log: () => undefined,
  };
  await runQueue(target.paths.root, { deps, maxAttempts, tries: 1 });
  return { entry: loadQueue(target.paths.assets).items[0]!, generated };
}

describe('a failed clip is repaired by the queue (ST-200)', () => {
  it('ST-200: A failed clip with a masked edit as its fix is requeued as a clip edit', async () => {
    const target = await project({ video_edit: tela });
    const { entry, generated } = await run(target, failed({ type: 'edit', edit: 'mask', box }));
    expect(generated).toHaveLength(2);
    expect(generated[1]).toMatchObject({ operation: 'editVideo', role: 'video.edit', edit: 'mask', box, prompt: 'five fingers on her left hand', source: entry.attempts[0]!.file });
    expect(entry.attempts.map((attempt) => attempt.n)).toEqual([1, 2]);
    expect(entry.attempts[0]!.fix_operation).toEqual({ type: 'edit', edit: 'mask', box });
    expect(readFileSync(join(target.paths.root, entry.attempts[0]!.file), 'utf8')).toBe('a1');
    expect(entry.focus).toBe('six fingers on her left hand -> five');
  });

  it('ST-200: A clip with good picture and bad sound is requeued as a clip dub', async () => {
    const target = await project({ video_dub: tela });
    const { entry, generated } = await run(target, failed({ type: 'dub' }, 'rain on a tin roof'));
    expect(generated[1]).toMatchObject({ operation: 'dubVideo', role: 'video.dub', prompt: 'rain on a tin roof', source: entry.attempts[0]!.file });
    expect(entry.status).toBe('passed');
  });

  it('ST-200: Without a clip-edit model the item needs a fix', async () => {
    const target = await project({});
    const { entry, generated } = await run(target, failed({ type: 'edit', edit: 'mask', box }));
    expect(entry.status).toBe('needs-fix');
    expect(generated).toHaveLength(1);
  });

  it('ST-200: The attempt limit ends the repair', async () => {
    const target = await project({ video_edit: tela });
    const { entry, generated } = await run(target, failed({ type: 'edit', edit: 'mask', box }), 1);
    expect(entry.status).toBe('needs-fix');
    expect(generated).toHaveLength(1);
  });
});
