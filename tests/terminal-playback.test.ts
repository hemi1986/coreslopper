// The playback model of a Terminal shot (feature terminal-motion): the rows on screen at a time, as a pure function of
// the recording, the shot's props and the seconds since its start; and the data path that brings the recording from
// the CLI to the component. No render.
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TerminalPropsSchema, type TerminalRecording } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { buildVideoProps, renderInputsHash } from '../packages/cli/src/render.ts';
import { terminalCamera, terminalRows, terminalView, type TerminalRow } from '../packages/remotion/src/lib/terminal.ts';
import { editShots, inWorkspace, localMotionWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';
import { FIXTURE_FILE, FIXTURE_RECORDING, FIXTURE_SOURCE } from './helpers/terminal-recording.ts';

const entry = (at: string, kind: 'command' | 'output', text: string, tone?: 'ok' | 'error' | 'muted') => ({
  at: `2026-01-15T${at}`,
  kind,
  text,
  ...(tone ? { tone } : {}),
});

const RECORDING: TerminalRecording = {
  title: 'notes-app',
  prompt: 'dev@laptop:~$',
  entries: [
    entry('14:01:00', 'command', 'ls'),
    entry('14:01:01', 'output', 'app notes.md\n'),
    entry('14:02:20', 'command', 'npm test'),
    entry('14:02:21', 'output', 'PASS notes.test.ts', 'ok'),
    entry('14:02:30', 'command', 'git status'),
  ],
};

const props = (entries: [number, number], more: Record<string, unknown> = {}) =>
  TerminalPropsSchema.parse({ recording: 'terminal/notes-app.yaml', entries, ...more });

/** The rows as text, `_` where the cursor stands. */
const text = (rows: TerminalRow[]) => rows.map((row) => row.spans.map((span) => span.text).join('') + (row.cursor ? '_' : ''));

const landscape = { portrait: false, columns: 84 };

describe('the rows of a Terminal shot at a time', () => {
  const at = (seconds: number, range: [number, number] = [3, 5]) => text(terminalRows(RECORDING, props(range), seconds, landscape));
  const scrollback = ['[14:01:00] dev@laptop:~$ ls', 'app notes.md'];

  it('shows the scrollback and a new prompt during the lead-in', () => {
    expect(at(0)).toEqual([...scrollback, 'dev@laptop:~$ _']);
  });

  it('types a command at cps characters a second', () => {
    // 0.4 s lead-in, then 18 characters a second.
    expect(at(0.4 + 3 / 18)).toEqual([...scrollback, '[14:02:20] dev@laptop:~$ npm_']);
  });

  it('shows a bare cursor after a finished command until its output comes', () => {
    // The command is typed at 0.4 + 8/18 = 0.84 s; its output comes 1 s later.
    expect(at(1.2)).toEqual([...scrollback, '[14:02:20] dev@laptop:~$ npm test', '_']);
  });

  it('shows a new prompt after the range', () => {
    expect(at(60)).toEqual([
      ...scrollback,
      '[14:02:20] dev@laptop:~$ npm test',
      'PASS notes.test.ts',
      '[14:02:30] dev@laptop:~$ git status',
      'dev@laptop:~$ _',
    ]);
  });

  it('scrolls an output at 24 lines a second', () => {
    const long = { entries: [entry('14:00:00', 'output', 'a\nb\nc\nd')] };
    const rows = (seconds: number) => text(terminalRows(long, props([1, 1]), seconds, landscape));
    expect(rows(0.4)).toEqual(['a']);
    expect(rows(0.4 + 2 / 24)).toEqual(['a', 'b', 'c']);
    expect(rows(1)).toEqual(['a', 'b', 'c', 'd', '$ _']);
  });

  it('colours the time, the prompt and the tones apart', () => {
    const rows = terminalRows(RECORDING, props([3, 4]), 60, landscape);
    expect(rows[2]!.spans).toEqual([
      { role: 'time', text: '[14:02:20] ' },
      { role: 'prompt', text: 'dev@laptop:~$' },
      { role: 'plain', text: ' npm test' },
    ]);
    expect(rows[3]!.spans).toEqual([{ role: 'ok', text: 'PASS notes.test.ts' }]);
  });

  it('expands tabs to columns of 8 and keeps only the last 200 entries of scrollback', () => {
    const many = {
      entries: [...Array.from({ length: 300 }, (_, index) => entry('14:00:00', 'output', `${index}\tx`)), entry('14:00:01', 'output', 'end')],
    };
    const rows = text(terminalRows(many, props([301, 301]), 60, landscape));
    expect(rows[0]).toBe('100     x');
    expect(rows).toHaveLength(202);
  });
});

describe('the rows of a portrait Terminal shot', () => {
  const portrait = { portrait: true, columns: 20 };

  it('shortens the prompt to $ and takes the brackets off the time', () => {
    expect(text(terminalRows(RECORDING, props([3, 3]), 60, portrait))).toEqual([
      '14:01:00 $ ls',
      'app notes.md',
      '14:02:20 $ npm test',
      '$ _',
    ]);
  });

  it('wraps long lines after the columns, a cursor on a full row taking the next one', () => {
    const long = { entries: [entry('14:00:00', 'command', 'x'.repeat(29))] };
    const rows = (seconds: number) => text(terminalRows(long, props([1, 1]), seconds, portrait));
    // "14:00:00 $ " leaves 9 columns of 20 on the first row.
    expect(rows(60)).toEqual(['14:00:00 $ xxxxxxxxx', 'x'.repeat(20), '$ _']);
    expect(rows(0.4 + 9 / 18)).toEqual(['14:00:00 $ xxxxxxxxx', '_']);
  });
});

describe('the geometry of a Terminal layout', () => {
  it('gives a full window 84 columns in landscape and 40 in portrait', () => {
    expect(terminalView('full', 1920, 1080)).toMatchObject({ columns: 84, portrait: false, chrome: 'window' });
    expect(terminalView('full', 1080, 1920)).toMatchObject({ columns: 40, portrait: true, chrome: 'window' });
    expect(terminalView('full', 1080, 1350)).toMatchObject({ columns: 40, portrait: true });
    expect(terminalView('full', 1080, 1080)).toMatchObject({ columns: 40, portrait: true });
  });

  it('puts an inset on the left 64 % in landscape and in the lower half above the platform controls in portrait', () => {
    const landscape = terminalView('inset', 1920, 1080);
    expect(landscape).toMatchObject({ chrome: 'inset', columns: 64 });
    expect(landscape.box.left + landscape.box.width).toBeLessThanOrEqual(0.64 * 1920);
    const portrait = terminalView('inset', 1080, 1920);
    expect(portrait).toMatchObject({ chrome: 'inset', columns: 40 });
    expect(portrait.box.top).toBeGreaterThanOrEqual(0.5 * 1920);
    expect(portrait.box.top + portrait.box.height).toBeLessThanOrEqual(0.8 * 1920);
  });
});

describe('the camera of a Terminal shot', () => {
  const view = terminalView('camera', 1920, 1080);
  const camera = (rows: (frame: number) => number, frame: number) => terminalCamera(rows, { frame, fps: 30, view });

  it('is a close view of 64 columns without a window, and a full window in a portrait frame', () => {
    expect(view).toMatchObject({ chrome: 'none', columns: 64 });
    expect(terminalView('camera', 1080, 1920)).toEqual(terminalView('full', 1080, 1920));
  });

  it('rests on the cursor line at full size', () => {
    expect(camera(() => 5, 90)).toEqual({ row: 4, scale: 1 });
  });

  it('eases to a new cursor line', () => {
    const typed = (frame: number) => (frame < 60 ? 5 : 6);
    const rows = [60, 66, 72, 90].map((frame) => camera(typed, frame).row);
    expect(rows[0]).toBeGreaterThan(4);
    expect(rows[0]).toBeLessThan(4.2);
    expect(rows).toEqual([...rows].sort());
    expect(rows[3]).toBe(5);
  });

  it('pulls back to 72 % on long output, keeping its newest line on screen, and returns', () => {
    // 24 lines a second from frame 60 to frame 135.
    const output = (frame: number) => 5 + Math.min(60, Math.max(0, Math.floor(((frame - 60) / 30) * 24)));
    const during = camera(output, 120);
    expect(during.scale).toBeCloseTo(0.72, 2);
    const below = (output(120) - 1 - during.row) * view.lineHeight * during.scale;
    expect(below).toBeLessThan(0.4 * 1080 - view.lineHeight / 2);
    expect(camera(output, 240)).toEqual({ row: 64, scale: 1 });
  });
});

const workspaces: KitWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

const FILE = FIXTURE_FILE;

async function terminalWorkspace(): Promise<KitWorkspace> {
  const created = await localMotionWorkspace({ [`projects/demo/${FILE}`]: FIXTURE_SOURCE });
  workspaces.push(created);
  await editShots(created, { 'shot-001': { motion: { component: 'Terminal', props: { recording: FILE, entries: [3, 4] } } } });
  return created;
}

const videoProps = (target: KitWorkspace) =>
  inWorkspace(target, async () => (await buildVideoProps({ projectDir: target.projectDir })).props);

describe('the data path of a terminal recording', () => {
  it('hands the recording to the component as props, and an edited one makes the render stale', async () => {
    const target = await terminalWorkspace();
    const before = await videoProps(target);
    expect(before.terminalRecordings).toEqual({ [FILE]: FIXTURE_RECORDING });
    const hash = await inWorkspace(target, () => renderInputsHash(before));

    await writeFile(join(target.projectDir, FILE), stringify({ ...FIXTURE_RECORDING, title: 'other' }));

    const after = await videoProps(target);
    expect(await inWorkspace(target, () => renderInputsHash(after))).not.toBe(hash);
  });

  it('adds no key to the props of a project without a Terminal shot', async () => {
    const created = await localMotionWorkspace();
    workspaces.push(created);
    expect(await videoProps(created)).not.toHaveProperty('terminalRecordings');
  });
});
