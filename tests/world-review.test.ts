// review-image --world (ST-266): the art director judges a world shot from one sheet of the first, middle and last
// frame of each of its filed clips. The fixture's world render comes from a stand-in for Meridian, whose clips are
// text files, so the frame extraction and the sheet are fakes; one test runs them on real clips with ffmpeg.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../packages/core/src/index.ts';
import type { SheetTile } from '../packages/cli/src/component-review.ts';
import { mediaInfo } from '../packages/cli/src/image-ops.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { BLOCKING_DEFECTS, type ImageVerdict } from '../packages/cli/src/review-image.ts';
import { readWorldRenderRecord, renderWorldShots } from '../packages/cli/src/world-render.ts';
import { reviewWorldShot, type WorldReviewDeps } from '../packages/cli/src/world-review.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { worldRenderWorkspace, type WorldRenderOptions, type WorldRenderWorkspace } from './helpers/world-render-project.ts';

let ffmpeg: string | undefined;
try {
  ffmpeg = resolveBinary('ffmpeg');
  resolveBinary('ffprobe');
} catch {
  ffmpeg = undefined;
}

const workspaces: WorldRenderWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const created = await worldRenderWorkspace(options);
  workspaces.push(created);
  return created;
}

const render = (target: WorldRenderWorkspace, options: Parameters<typeof renderWorldShots>[3] = {}) =>
  renderWorldShots(
    target.root,
    target.projectDir,
    { run: meridianStand().run, log: () => undefined, progress: () => undefined, platform: 'linux', env: {} },
    options,
  );

const PASS = JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });

/** Fakes that write a small file per frame and sheet and remember every call. */
function fakes(answer = PASS) {
  const frames: string[] = [];
  const sheets: { tiles: SheetTile[]; output: string }[] = [];
  const prompts: string[] = [];
  const deps: WorldReviewDeps = {
    async frame(clip, position, output) {
      frames.push(`${clip} ${position}`);
      await writeFile(output, 'png');
      return output;
    },
    async sheet(tiles, output) {
      sheets.push({ tiles, output });
      await writeFile(output, 'sheet');
    },
    async runner(prompt) {
      prompts.push(prompt);
      return answer;
    },
  };
  return { deps, frames, sheets, prompts };
}

const review = (target: WorldRenderWorkspace, shot: string, fake = fakes(), extra: { attempt?: number; focus?: string } = {}) =>
  reviewWorldShot(target.projectDir, { shot, deps: fake.deps, ...extra });

describe('review-image --world', () => {
  it('builds one sheet of the first, middle and last frame of each filed clip of the shot', async () => {
    const target = await workspace();
    await render(target);
    const fake = fakes();

    await review(target, 'shot-003', fake);

    expect(fake.frames).toEqual(
      ['16x9', '9x16'].flatMap((orientation) =>
        ['first', 'middle', 'last'].map((position) => `${target.file(`assets/worlds/shot-003.${orientation}.mp4`)} ${position}`),
      ),
    );
    expect(fake.sheets).toHaveLength(1);
    const { tiles, output } = fake.sheets[0]!;
    expect(output).toBe(target.file('assets/review/sheets/world-shot-003.png'));
    expect(tiles.map((tile) => `${tile.shot} ${tile.format} ${tile.position} ${tile.frame}`)).toEqual([
      'shot-003 16x9 first 0',
      'shot-003 16x9 middle 60',
      'shot-003 16x9 last 119',
      'shot-003 9x16 first 0',
      'shot-003 9x16 middle 60',
      'shot-003 9x16 last 119',
    ]);
  });

  it('hands the art director the shot, its set, the world direction and the style bible, and no keyframe', async () => {
    const target = await workspace({ directions: { 'shot-003': { target: 'door', note: 'The door rises slowly.' }, 'shot-007': { target: 'door' } } });
    await render(target);
    const fake = fakes();

    const verdict = await review(target, 'shot-003', fake);

    const prompt = fake.prompts[0]!;
    expect(prompt).toContain('world shot shot-003');
    expect(prompt).toContain('world-shot-003.png');
    expect(prompt).toContain('The hangar door rises in shot-003.');
    expect(prompt).toContain('A hangar.');
    expect(prompt).toContain('note: The door rises slowly.');
    expect(prompt).toContain('style.yaml');
    expect(prompt).not.toMatch(/keyframe|start frame|PSNR/i);
    expect(verdict).toMatchObject({ subject: 'world:shot-003', attempt: 1, verdict: 'pass', image: expect.stringContaining('world-shot-003.png') });
    expect(verdict.clip).toBeUndefined();
    expect(verdict.startFramePsnr).toBeUndefined();
  });

  it('records the input hash and quality of the world render it judged, so an earlier or draft one can be told apart', async () => {
    const target = await workspace();
    const rendered = () => readWorldRenderRecord(target.projectDir)!;
    const log = () =>
      readFileSync(target.file('assets/review/verdicts.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as ImageVerdict);

    await render(target, { draft: true });
    const draft = rendered().inputHash;
    await review(target, 'shot-003');
    await render(target);
    const final = rendered().inputHash;
    await review(target, 'shot-003');
    await target.direction('shot-003', { target: 'door', note: 'The door rises slowly.' });
    await render(target);
    const changed = rendered().inputHash;
    await review(target, 'shot-003');

    expect(new Set([draft, final, changed]).size).toBe(3);
    expect(log().map((verdict) => verdict.worldRender)).toEqual([
      { inputHash: draft, quality: 'draft' },
      { inputHash: final, quality: 'final' },
      { inputHash: changed, quality: 'final' },
    ]);
  });

  const DEFECTS =
    "an empty or broken frame, the camera inside or through an object, the shot's subject out of frame or hidden, a move or effect the description names that does not happen, a break with the style bible, a thing that glows or switches on without the shot asking for it, a decorative effect the shot's description gives no cause";

  it('names the world-shot defects in BLOCKING_DEFECTS and the review prompt', async () => {
    const target = await workspace();
    await render(target);
    const fake = fakes();

    await review(target, 'shot-003', fake);

    expect(BLOCKING_DEFECTS).toContain(`in a world shot, ${DEFECTS}`);
    expect(fake.prompts[0]).toContain(`Fail only for a blocking defect: ${DEFECTS}.`);
    expect(fake.prompts[0]).not.toContain('draft');
    const agent = readFileSync(join(process.cwd(), 'workspace/.claude/agents/art-director.md'), 'utf8');
    expect(agent).toContain(`Blocking defects: ${DEFECTS}.`);
    expect(agent).toContain('A draft (640x360) is judged for all of them except picture quality.');
  });

  it('judges a draft for every world-shot defect but not for its picture quality', async () => {
    const target = await workspace();
    await render(target, { draft: true });
    const fake = fakes();

    await review(target, 'shot-003', fake);

    expect(fake.prompts[0]).toContain(`Fail only for a blocking defect: ${DEFECTS}.`);
    expect(fake.prompts[0]).toContain('This is a draft at 640x360: judge it for all of these defects, but not for its picture quality');
  });

  /** The reason a review is refused with; nothing was judged or recorded. */
  async function refusal(target: WorldRenderWorkspace, shot: string): Promise<string> {
    const fake = fakes();
    const error = await review(target, shot, fake).then(() => undefined, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ValidationError);
    expect(fake.prompts).toEqual([]);
    expect(existsSync(target.file('assets/review/verdicts.jsonl'))).toBe(false);
    return (error as ValidationError).message;
  }

  it('refuses a shot that is no world shot, with the reason', async () => {
    const target = await workspace();
    await render(target);

    expect(await refusal(target, 'shot-001')).toBe('shot-001: no world shot (its source is ai-clip)');
    expect(await refusal(target, 'shot-999')).toBe('Shot shot-999 is not in storyboard.yaml.');
  });

  it('refuses a world shot without a clip, with the reason', async () => {
    const target = await workspace();

    expect(await refusal(target, 'shot-003')).toBe('shot-003: no clip; render the world shots first (world render <project>)');
    await render(target);
    await rm(target.file('assets/worlds/shot-003.9x16.mp4'));
    expect(await refusal(target, 'shot-003')).toBe(
      'shot-003: the clip assets/worlds/shot-003.9x16.mp4 is missing; render the world shots again (world render <project>)',
    );
  });

  it('refuses a world shot whose world direction is gone, and a series canon', async () => {
    const target = await workspace();
    await render(target);
    await rm(target.file('assets/worlds/shot-003.yaml'));

    expect(await refusal(target, 'shot-003')).toBe('shot-003: no world direction (assets/worlds/shot-003.yaml)');
    await writeFile(target.file('series.yaml'), 'version: 1\n');
    expect(await refusal(target, 'shot-003')).toBe('A series canon has no shots; pass a project.');
  });

  it('takes --world alone on the command line and prints the reason of a refusal', async () => {
    const target = await workspace();
    const cli = (...args: string[]) =>
      spawnSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [join(target.root, 'packages', 'cli', 'src', 'index.ts'), 'review-image', 'projects/demo', ...args], {
        cwd: target.root,
        encoding: 'utf8',
      });

    const combined = cli('--world', 'shot-003', '--shot', 'shot-003');
    expect(combined.status).not.toBe(0);
    expect(combined.stderr + combined.stdout).toContain('Pass --world alone');
    const other = cli('--world', 'shot-001');
    expect(other.status).not.toBe(0);
    expect(other.stderr + other.stdout).toContain('shot-001: no world shot (its source is ai-clip)');
  });

  it.skipIf(!ffmpeg)('reads the frames of the filed clips and puts them on a sheet with ffmpeg', async () => {
    const target = await workspace();
    await render(target);
    for (const [orientation, size] of [['16x9', '320x180'], ['9x16', '180x320']]) {
      execFileSync(ffmpeg!, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=${size}:rate=30:duration=4`, '-pix_fmt', 'yuv420p', target.file(`assets/worlds/shot-003.${orientation}.mp4`)]);
    }
    const fake = fakes();

    await reviewWorldShot(target.projectDir, { shot: 'shot-003', deps: { runner: fake.deps.runner! } });

    const sheet = mediaInfo(target.file('assets/review/sheets/world-shot-003.png'));
    expect(sheet.kind).toBe('image');
    // Three 384 px wide 16:9 tiles side by side, the 9:16 row under them.
    expect(sheet.width).toBe(3 * 384 + 4 * 8);
    expect(sheet.height!).toBeGreaterThan(216 + 384);
  });
});
