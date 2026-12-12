// review-image --component (ST-155): a motion component is judged from one labelled sheet of rendered stills, with a
// fake still renderer, a fake sheet maker and a fake art director on a temp copy of projects/demo.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import {
  buildComponentReviewPrompt,
  componentSheetLayout,
  labelPgm,
  makeComponentSheet,
  reviewComponent,
  sheetShots,
  shotsNaming,
  tileLabel,
  type ComponentReviewDeps,
  type SheetTile,
} from '../packages/cli/src/component-review.ts';
import { mediaInfo } from '../packages/cli/src/image-ops.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { summarizeVerdicts } from '../packages/cli/src/verdicts.ts';

let ffmpeg: string | undefined;
try {
  ffmpeg = resolveBinary('ffmpeg');
  resolveBinary('ffprobe');
} catch {
  ffmpeg = undefined;
}

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** A copy of projects/demo (tracked files only): LyricCard is drawn by shot-002 and shot-004, in 16:9, 9:16 and 1:1. */
async function demo(): Promise<string> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-component-'));
  temporary.push(ws);
  const source = join(root, 'projects', 'demo');
  const dir = join(ws, 'demo');
  await cp(source, dir, {
    recursive: true,
    filter: (path) => {
      const rel = relative(source, path).split(sep);
      return !['renders', 'assets', 'audio', '.cache', 'review'].includes(rel[0]!) && !rel[0]!.startsWith('timing.effective.json');
    },
  });
  return dir;
}

const PASS = JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: ['note: the glow is soft -> fine'], fix_prompt: 'none' } });

/** Fakes that write a small file per still and remember every call. */
function fakes(answer = PASS) {
  const stills: string[] = [];
  const sheets: { tiles: SheetTile[]; output: string }[] = [];
  const prompts: string[] = [];
  let opened = 0;
  const deps: ComponentReviewDeps = {
    async stills() {
      opened += 1;
      return {
        async still(format, frame, output) {
          stills.push(`${format}@${frame}`);
          await writeFile(output, 'png');
        },
        async close() {},
      };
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
  return { deps, stills, sheets, prompts, opened: () => opened };
}

describe('review-image --component', () => {
  it('A component named by two shots renders 6 stills per format into one sheet with a label per tile', async () => {
    const dir = await demo();
    const fake = fakes();
    await reviewComponent(dir, { component: 'LyricCard', deps: fake.deps });

    expect(fake.sheets).toHaveLength(1);
    const { tiles, output } = fake.sheets[0]!;
    expect(output).toBe(join(dir, 'assets', 'review', 'sheets', 'component-LyricCard.png'));
    for (const format of ['16x9', '9x16', '1x1'] as const) {
      const ofFormat = tiles.filter((tile) => tile.format === format);
      expect(ofFormat.map((tile) => `${tile.shot} ${tile.position}`)).toEqual([
        'shot-002 first', 'shot-002 middle', 'shot-002 last', 'shot-004 first', 'shot-004 middle', 'shot-004 last',
      ]);
    }
    expect(fake.stills).toHaveLength(18);
    const labels = tiles.map((tile) => tileLabel(tile).join(' '));
    expect(new Set(labels).size).toBe(18);
    expect(labels[0]).toMatch(/^shot-002 16x9 first f\d+$/);
    // The frames of a shot are its first, middle and last.
    const [first, middle, last] = tiles.slice(0, 3).map((tile) => tile.frame);
    expect(first! < middle! && middle! < last!).toBe(true);
    expect(fake.prompts[0]).toContain('motion component LyricCard');
    expect(fake.prompts[0]).toContain('component-LyricCard.png');
  });

  it('The verdict is appended with subject component:<Name> and the attempt number, and verdicts lists it', async () => {
    const dir = await demo();
    const fail = JSON.stringify({ structured_output: { verdict: 'fail', score: 3, issues: ['clipped text in 9x16 shot-004 last -> wrap the line'], fix_prompt: 'wrap the line' } });
    const verdict = await reviewComponent(dir, { component: 'LyricCard', attempt: 2, focus: 'clipped text', deps: fakes(fail).deps });

    expect(verdict).toMatchObject({ subject: 'component:LyricCard', attempt: 2, verdict: 'fail', image: expect.stringContaining('component-LyricCard.png') });
    const log = readFileSync(join(dir, 'assets', 'review', 'verdicts.jsonl'), 'utf8').trim().split('\n');
    expect(JSON.parse(log.at(-1)!)).toMatchObject({ subject: 'component:LyricCard', attempt: 2, verdict: 'fail' });
    const rows = await summarizeVerdicts(dir);
    expect(rows).toEqual([expect.objectContaining({ subject: 'component:LyricCard', verdict: 'fail', attempt: 2 })]);
    expect(await summarizeVerdicts(dir, { failed: true })).toHaveLength(1);
  });

  it('A component no shot names is refused and renders nothing', async () => {
    const dir = await demo();
    const fake = fakes();
    await expect(reviewComponent(dir, { component: 'NeonSign', deps: fake.deps })).rejects.toThrow('No shot names motion component "NeonSign".');
    expect(fake.opened()).toBe(0);
    expect(fake.stills).toEqual([]);
    expect(existsSync(join(dir, 'assets', 'review', 'sheets'))).toBe(false);
  });

  it('A component that is not in the registry is refused', async () => {
    const dir = await demo();
    const fake = fakes();
    await expect(reviewComponent(dir, { component: 'NoSuchCard', deps: fake.deps })).rejects.toThrow('"NoSuchCard" is not in the motion registry.');
    expect(fake.opened()).toBe(0);
  });

  it('renders only the formats the project has, and passes a fail with notes only', async () => {
    const dir = await demo();
    const config = parse(await readFile(join(dir, 'project.yaml'), 'utf8')) as { formats: { derivatives: { aspect: string }[] } };
    config.formats.derivatives = config.formats.derivatives.filter((format) => format.aspect !== '1:1');
    await writeFile(join(dir, 'project.yaml'), stringify(config));
    const notesOnly = JSON.stringify({ structured_output: { verdict: 'fail', score: 6, issues: ['note: a soft edge -> none'], fix_prompt: 'x' } });
    const fake = fakes(notesOnly);
    const verdict = await reviewComponent(dir, { component: 'LyricCard', deps: fake.deps });
    expect([...new Set(fake.sheets[0]!.tiles.map((tile) => tile.format))]).toEqual(['16x9', '9x16']);
    expect(verdict.verdict).toBe('pass');
  });
});

describe('component sheet pieces', () => {
  it('finds a component as motion.component, a layer, or an overlay entry', () => {
    const shots = [
      { id: 'a', source: 'motion' as const, motion: { component: 'Card', props: {} } },
      { id: 'b', source: 'mixed' as const, layers: [{ type: 'motion' as const, component: 'Card', zIndex: 0 }] },
      { id: 'c', source: 'ai-clip' as const, motion: { props: { overlay: [{ component: 'Card', props: {} }] } } },
      { id: 'd', source: 'motion' as const, motion: { component: 'Other', props: {} } },
    ];
    expect(shotsNaming(shots, 'Card').map((shot) => shot.id)).toEqual(['a', 'b', 'c']);
  });

  it('takes the first, the last and two evenly spaced shots of more than four', () => {
    expect(sheetShots([1, 2, 3])).toEqual([1, 2, 3]);
    expect(sheetShots([1, 2, 3, 4, 5])).toEqual([1, 2, 4, 5]);
    expect(sheetShots([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([1, 4, 7, 10]);
  });

  it("names the component's purpose from the storyboard's components list and the style bible", () => {
    const prompt = buildComponentReviewPrompt({
      projectDir: 'projects/x', component: 'TowerCollapse', sheet: 's.png', style: 'projects/x/style.yaml', purpose: 'The tower falls apart beat by beat.',
      tiles: [{ shot: 'shot-001', position: 'first', frame: 0, format: '9x16' }],
    });
    expect(prompt).toContain('The tower falls apart beat by beat.');
    expect(prompt).toContain('style bible projects/x/style.yaml');
    expect(prompt).toContain('shot-001, in 9:16');
    expect(prompt).toContain('clipped or cut-off text');
  });

  it('asks for attempt 2 to check the focus and raise no new notes', () => {
    const prompt = buildComponentReviewPrompt({
      projectDir: 'projects/x', component: 'Card', sheet: 's.png', style: 'projects/x/style.yaml', tiles: [], attempt: 2, focus: 'clipped text',
    });
    expect(prompt).toContain('attempt 2');
    expect(prompt).toContain('clipped text');
    expect(prompt).toContain('raise no new notes');
  });

  it('draws a label strip as a PGM of the tile width', () => {
    const pgm = labelPgm(['shot-001 16x9', 'first f0'], 100);
    const header = 'P5\n100 40\n255\n';
    expect(pgm.subarray(0, header.length).toString('ascii')).toBe(header);
    expect(pgm.length).toBe(header.length + 100 * 40);
    expect([...pgm.subarray(header.length)].some((value) => value === 255)).toBe(true);
  });
});

describe.skipIf(!ffmpeg)('component sheet with ffmpeg', () => {
  it('lays the tiles and their labels out on one sheet', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'coreslopper-sheet-'));
    temporary.push(dir);
    const tiles: SheetTile[] = [];
    for (const [format, size] of [['16x9', '192x108'], ['9x16', '108x192']] as const) {
      for (const position of ['first', 'middle', 'last'] as const) {
        const image = join(dir, `${format}-${position}.png`);
        execFileSync(ffmpeg!, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=red:s=${size}`, '-frames:v', '1', image]);
        const [width, height] = size.split('x').map(Number);
        tiles.push({ image, shot: 'shot-001', position, frame: 0, format, size: { width: width!, height: height! } });
      }
    }
    const output = join(dir, 'sheet.png');
    await makeComponentSheet(tiles, output);
    const layout = componentSheetLayout(tiles);
    expect(mediaInfo(output)).toMatchObject({ width: layout.width, height: layout.height });
  });
});
