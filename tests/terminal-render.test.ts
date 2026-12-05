// A Terminal shot in real stills (ST-123): the window, its rows and colours, per format and layout. Needs the Remotion
// browser (`npx remotion browser ensure`).
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { TerminalPropsSchema, type TerminalRecording } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { renderProject } from '../packages/cli/src/render.ts';
import { terminalRows, terminalView, type TerminalRow } from '../packages/remotion/src/lib/terminal.ts';
import type { FormatId } from '../packages/remotion/src/types.ts';
import { inWorkspace, localMotionWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const FILE = 'terminal/notes-app.yaml';

const entry = (at: string, kind: 'command' | 'output', text: string, tone?: 'ok' | 'error' | 'muted') => ({
  at: `2026-01-15T${at}`,
  kind,
  text,
  ...(tone ? { tone } : {}),
});

/** The output `package.json` names a file of the workspace's root: the render must not stage it, or it fails. */
const RECORDING: TerminalRecording = {
  title: 'notes-app',
  prompt: 'dev@laptop:~$',
  entries: [
    entry('14:01:00', 'command', 'ls'),
    entry('14:01:01', 'output', 'package.json'),
    entry('14:02:20', 'command', 'npm test'),
    entry('14:02:21', 'output', 'RUN notes.test.ts', 'muted'),
    entry('14:02:21', 'output', 'PASS saves a note', 'ok'),
    entry('14:02:22', 'output', 'FAIL deletes a note', 'error'),
    entry('14:02:23', 'output', 'Tests 1 failed'),
  ],
};

/** The frame 5 s into the shot: the range [3, 7] has played, and the cursor of the new prompt is on. */
const FRAME = 150;

const workspaces: KitWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

/** The demo project with one shot over the whole song, and the recording. */
async function project(shot: Record<string, unknown>, recording: TerminalRecording = RECORDING): Promise<KitWorkspace> {
  const created = await localMotionWorkspace({ [`projects/demo/${FILE}`]: stringify(recording) });
  workspaces.push(created);
  const file = join(created.projectDir, 'storyboard.yaml');
  const storyboard = parse(await readFile(file, 'utf8')) as { shots: Record<string, unknown>[] };
  storyboard.shots = [
    {
      id: 'shot-001',
      section: 'intro',
      start: { type: 'section', id: 'intro', edge: 'start' },
      end: { type: 'section', id: 'outro', edge: 'end' },
      description: 'The recorded session.',
      camera: 'static',
      transition: { type: 'cut', duration: 0 },
      refs: { style: [], characters: [] },
      ...shot,
    },
  ];
  await writeFile(file, stringify(storyboard));
  return created;
}

const terminalShot = (props: Record<string, unknown>) => ({
  source: 'motion',
  motion: { component: 'Terminal', props: { recording: FILE, ...props } },
});

interface Still {
  raw: Buffer;
  width: number;
  height: number;
  at(x: number, y: number): [number, number, number];
}

async function still(target: KitWorkspace, format: FormatId = '16x9', frame = FRAME): Promise<Still> {
  const output = await inWorkspace(target, () => renderProject({ projectDir: target.projectDir, format, stillFrame: frame }));
  const [width, height] = format === '16x9' ? [1920, 1080] : [1080, 1920];
  const raw = execFileSync(resolveBinary('ffmpeg'), ['-v', 'error', '-i', output, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {
    maxBuffer: 64 * 1024 * 1024,
  });
  expect(raw.length).toBe(width * height * 3);
  return {
    raw,
    width,
    height,
    at: (x, y) => [...raw.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)] as [number, number, number],
  };
}

type View = ReturnType<typeof terminalView>;

/** The colours of the drawn characters of a screen row, from column `from` to before column `to`. */
function ink(image: Still, view: View, row: number, from = 0, to = view.columns): { colour: [number, number, number]; column: number }[] {
  const left = view.box.left + view.pad;
  const advance = view.fontSize * 0.6;
  const top = view.box.top + view.titleBar + view.pad + row * view.lineHeight;
  const found: { colour: [number, number, number]; column: number }[] = [];
  for (let y = top + 2; y < top + view.lineHeight - 2; y += 1) {
    for (let x = Math.round(left + from * advance); x < Math.round(left + to * advance); x += 1) {
      const colour = image.at(x, y);
      if (Math.max(...colour) > 75) found.push({ colour, column: (x - left) / advance });
    }
  }
  return found;
}

/** The number of columns up to the last drawn character of a screen row. */
const inkColumns = (image: Still, view: View, row: number) =>
  Math.ceil(Math.max(0, ...ink(image, view, row).map((pixel) => pixel.column)));

const reddish = ([r, g, b]: number[]) => r! > 170 && g! < 130 && r! - b! > 50;
const pink = ([r, g, b]: number[]) => r! > 170 && g! < 110 && b! > 70;
const green = ([r, g, b]: number[]) => g! > 120 && g! - r! > 50 && g! - b! > 40;
const white = ([r, g, b]: number[]) => r! > 180 && g! > 180 && b! > 180;

const redDot = ([r, g, b]: number[]) => r! > 200 && g! > 60 && g! < 130 && b! > 60 && b! < 120;

const blue = ([r, g, b]: number[]) => b! - Math.max(r!, g!) > 100;
const dark = (colour: number[]) => Math.max(...colour) < 60;

const count = (pixels: { colour: [number, number, number] }[], matches: (colour: number[]) => boolean) =>
  pixels.filter((pixel) => matches(pixel.colour)).length;

const text = (row: TerminalRow) => row.spans.map((span) => span.text).join('');

/** Every row of `expected` is drawn at its place with its length: a cursor takes one more column. */
function expectRows(image: Still, view: View, expected: string[]) {
  expected.forEach((line, row) => {
    const drawn = inkColumns(image, view, row);
    // The last glyph's ink may end up to one column short of its cell.
    expect(drawn, `row ${row}: "${line}"`).toBeGreaterThanOrEqual(line.length - 1);
    expect(drawn, `row ${row}: "${line}"`).toBeLessThanOrEqual(line.length);
  });
}

const rowsOf = (props: Record<string, unknown>, view: View) =>
  terminalRows(RECORDING, TerminalPropsSchema.parse({ recording: FILE, ...props }), FRAME / 30, view).map(text);

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('renders of a Terminal shot', () => {
  it('ST-123: A full Terminal shot types commands and shows their output with the recorded time', async () => {
    const view = terminalView('full', 1920, 1080);
    const expected = [
      '[14:01:00] dev@laptop:~$ ls',
      'package.json',
      '[14:02:20] dev@laptop:~$ npm test',
      'RUN notes.test.ts',
      'PASS saves a note',
      'FAIL deletes a note',
      'Tests 1 failed',
    ];
    expect(view.columns).toBe(84);
    expect(rowsOf({ entries: [3, 7] }, view)).toEqual([...expected, 'dev@laptop:~$ ']);

    const image = await still(await project(terminalShot({ entries: [3, 7] })));

    expectRows(image, view, expected);
    // The command's row: the dimmed time, the prompt in the primary colour, the command in the text colour.
    expect(count(ink(image, view, 2, 0, 10), white)).toBe(0);
    expect(count(ink(image, view, 2, 0, 10), pink)).toBe(0);
    expect(count(ink(image, view, 2, 11, 24), pink)).toBeGreaterThan(100);
    expect(count(ink(image, view, 2, 25, 33), white)).toBeGreaterThan(50);
    expect(count(ink(image, view, 4), green)).toBeGreaterThan(100);
    expect(count(ink(image, view, 5), reddish)).toBeGreaterThan(100);
    // A new prompt with its cursor after the range.
    expect(count(ink(image, view, 7, 0, 13), pink)).toBeGreaterThan(100);
    expect(count(ink(image, view, 7, 14, 15), white)).toBeGreaterThan(100);
  }, 480_000);

  it('ST-123: Portrait shortens the prompt and wraps long lines', async () => {
    const long = 'abcdefghij'.repeat(6);
    const recording = { ...RECORDING, entries: [RECORDING.entries[2]!, entry('14:02:21', 'output', long)] };
    const view = terminalView('full', 1080, 1920);
    const expected = ['14:02:20 $ npm test', long.slice(0, 40), long.slice(40)];
    const props = TerminalPropsSchema.parse({ recording: FILE, entries: [1, 2] });
    expect(view.columns).toBe(40);
    expect(terminalRows(recording, props, FRAME / 30, view).map(text)).toEqual([...expected, '$ ']);
    const target = await project(terminalShot({ entries: [1, 2] }), recording);

    const image = await still(target, '9x16');

    expectRows(image, view, expected);
    // The window is narrower than the frame and one type size: 40 columns fill it, the rest of the line wraps to 20.
    expect(inkColumns(image, view, 1)).toBeGreaterThanOrEqual(39);
    expect(inkColumns(image, view, 2)).toBeLessThanOrEqual(20);
    expect(count(ink(image, view, 0, 9, 10), pink)).toBeGreaterThan(50);
    expect(count(ink(image, view, 0, 0, 8), pink)).toBe(0);
  }, 480_000);

  it('ST-123: A camera shot is drawn as a full window in portrait', async () => {
    const camera = await project(terminalShot({ entries: [3, 7], layout: 'camera' }));
    const full = await project(terminalShot({ entries: [3, 7] }));

    // A second later than the others, so that the camera has come to rest on the new prompt.
    const landscape = await still(camera, '16x9', FRAME + 30);

    // No window: nothing has the red of its first dot, and the text starts at the frame's left edge.
    for (let y = 0; y < 200; y += 2) {
      for (let x = 0; x < 400; x += 2) expect(redDot(landscape.at(x, y))).toBe(false);
    }
    // Close up: 64 columns across the frame, the cursor line six tenths down it.
    const view = terminalView('camera', 1920, 1080);
    expect(view.fontSize).toBeGreaterThan(terminalView('full', 1920, 1080).fontSize * 1.4);
    const cursorLine = { ...view, box: { ...view.box, top: Math.round(0.6 * 1080 - view.lineHeight / 2) - view.pad } };
    expect(count(ink(landscape, cursorLine, 0, 0, 13), pink)).toBeGreaterThan(100);
    expect(count(ink(landscape, cursorLine, 0, 14, 15), white)).toBeGreaterThan(200);
    expect(inkColumns(landscape, cursorLine, 0)).toBe(15);
    expect(ink(landscape, cursorLine, 1)).toEqual([]);
    expect(inkColumns(landscape, cursorLine, -1)).toBeGreaterThanOrEqual('Tests 1 failed'.length - 1);

    const portrait = await still(camera, '9x16');

    expect(portrait.raw.equals((await still(full, '9x16')).raw)).toBe(true);
  }, 480_000);

  it('ST-123: An inset leaves the media below it visible', async () => {
    const asset = 'assets/footage/speaker.png';
    const layers = [
      { type: 'footage', asset, zIndex: 0 },
      { type: 'motion', component: 'Terminal', zIndex: 1 },
    ];
    const target = await project({ ...terminalShot({ entries: [3, 7], layout: 'inset' }), source: 'mixed', layers });
    const footage = join(target.projectDir, asset);
    await mkdir(dirname(footage), { recursive: true });
    execFileSync(resolveBinary('ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=1920x1080', '-frames:v', '1', footage]);

    const landscape = await still(target);

    const wide = terminalView('inset', 1920, 1080);
    expectRows(landscape, wide, rowsOf({ entries: [3, 7] }, wide).slice(0, 7));
    // The footage fills the right third; the window's dark surface covers the left.
    for (const y of [0.15, 0.5, 0.85]) {
      for (const x of [0.67, 0.8, 0.95]) expect(blue(landscape.at(Math.round(x * 1920), Math.round(y * 1080))), `${x} ${y}`).toBe(true);
      expect(dark(landscape.at(Math.round(0.5 * 1920), Math.round(y * 1080))), `window ${y}`).toBe(true);
    }

    const portrait = await still(target, '9x16');

    const tall = terminalView('inset', 1080, 1920);
    expectRows(portrait, tall, rowsOf({ entries: [3, 7] }, tall).slice(0, 7));
    // The footage fills the upper half and shows again below the window, above which it lies in the lower half.
    for (const y of [0.1, 0.3, 0.48, 0.9]) {
      for (const x of [0.1, 0.5, 0.9]) expect(blue(portrait.at(Math.round(x * 1080), Math.round(y * 1920))), `${x} ${y}`).toBe(true);
    }
    for (const y of [0.52, 0.78]) expect(dark(portrait.at(Math.round(0.9 * 1080), Math.round(y * 1920))), `window ${y}`).toBe(true);
  }, 480_000);
});
