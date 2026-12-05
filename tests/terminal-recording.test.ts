// A Terminal shot plays a range of a terminal recording, `terminal/<name>.yaml` (feature terminal-motion).
// Validation reads the recording, checks it and the shot's range, and keeps it for the render.
import { rm } from 'node:fs/promises';
import { ValidationError, terminalPlayback } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { validateProject } from '../packages/cli/src/validate.ts';
import { editShots, inWorkspace, localMotionWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: KitWorkspace[] = [];

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

const RECORDING = 'terminal/notes-app.yaml';

type Entry = { at: string; kind: string; text: string; tone?: string };

/** A recording of 18 entries, ten seconds apart: commands and their output in turn. */
function entries(): Entry[] {
  return Array.from({ length: 18 }, (_, index) => ({
    at: `2026-01-15T14:${String(index).padStart(2, '0')}:00`,
    kind: index % 2 === 0 ? 'command' : 'output',
    text: index % 2 === 0 ? 'npm test' : 'Tests 21 passed',
  }));
}

/** The demo project with the given files beside it and the given shots changed. */
async function episode(
  shots: Record<string, Record<string, unknown>>,
  files: Record<string, string> = { [RECORDING]: stringify({ title: 'notes-app', prompt: 'dev@laptop:~$', entries: entries() }) },
): Promise<KitWorkspace> {
  const created = await localMotionWorkspace(Object.fromEntries(Object.entries(files).map(([path, content]) => [`projects/demo/${path}`, content])));
  workspaces.push(created);
  await editShots(created, shots);
  return created;
}

const validate = (target: KitWorkspace) => inWorkspace(target, () => validateProject(target.projectDir, { write: false }));

/** A motion shot of component Terminal with these props. */
const terminal = (props: Record<string, unknown>) => ({ source: 'motion', motion: { component: 'Terminal', props } });

describe('a Terminal shot and its terminal recording', () => {
  it('ST-122: A Terminal shot with a valid recording and range passes', async () => {
    const target = await episode({ 'shot-004': terminal({ recording: RECORDING, entries: [3, 7] }) });

    const { resolved, terminalRecordings } = await validate(target);

    expect(resolved.shots[3]!.motion?.component).toBe('Terminal');
    // Kept as entered for the render.
    expect(terminalRecordings[RECORDING]).toEqual({ title: 'notes-app', prompt: 'dev@laptop:~$', entries: entries() });
  });

  it('ST-122: A range outside the recording is refused', async () => {
    const target = await episode({ 'shot-004': terminal({ recording: RECORDING, entries: [12, 20] }) });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Terminal shot "shot-004": entries [12, 20] lie outside terminal/notes-app.yaml, which has 18 entries.');
  });

  it('ST-122: A malformed recording is refused', async () => {
    const malformed = entries().map((entry, index) => (index === 4 ? { ...entry, kind: 'input' } : entry));
    const target = await episode({ 'shot-004': terminal({ recording: RECORDING, entries: [3, 7] }) }, { [RECORDING]: stringify({ entries: malformed }) });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Terminal shot "shot-004": terminal/notes-app.yaml entry 5 kind: must be command or output; got "input".');
  });

  it('ST-122: An inset without media below and a range longer than its shot', async () => {
    // By hand, from entry 1: 0.4 s lead-in, 18 characters at 18 a second (1.0 s), a recorded 10 s gap kept to 1.5 s,
    // 48 output lines at 24 a second (2.0 s), a time that runs backwards as 0.3 s, 9 characters (0.5 s): 5.7 s.
    const recording = [
      { at: '2026-01-15T14:00:00', kind: 'command', text: 'npm run test:watch' },
      { at: '2026-01-15T14:00:10', kind: 'output', text: Array.from({ length: 48 }, (_, index) => `line ${index}`).join('\n') },
      { at: '2026-01-15T14:00:05', kind: 'command', text: 'git fetch' },
    ];
    // Both shots last 1.5 s; shot-005 plays entry 3 alone (0.4 s + 0.5 s) and fits.
    const inset = terminal({ recording: RECORDING, entries: [3, 3], layout: 'inset' });
    const mixed = {
      source: 'mixed',
      layers: [
        { type: 'footage', asset: 'assets/footage/host.mp4' },
        { type: 'motion', component: 'Terminal' },
      ],
      motion: { props: { recording: RECORDING, entries: [1, 3], layout: 'inset' } },
    };
    const target = await episode({ 'shot-005': inset, 'shot-006': mixed }, { [RECORDING]: stringify({ entries: recording }) });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Terminal shot "shot-005": layout inset needs a mixed shot with a media layer below the Terminal layer.');

    await editShots(target, { 'shot-005': terminal({ recording: RECORDING, entries: [3, 3] }) });
    const { resolved } = await validate(target);

    expect(resolved.warnings.filter((warning) => warning.includes('Terminal'))).toEqual([
      'Terminal shot "shot-006" plays 4.2 s past its end; the shot cuts it off.',
    ]);
  });
});

describe('a recording that cannot be read', () => {
  const shot = { 'shot-004': terminal({ recording: RECORDING, entries: [1, 1] }) };
  const entry = '{ at: "2026-01-15T14:00:00", kind: command, text: ls }';

  it.each([
    ['is missing', {}, 'terminal/notes-app.yaml does not exist.'],
    ['is no YAML', { [RECORDING]: 'entries: [' }, 'Invalid YAML in terminal/notes-app.yaml: '],
    ['is empty', { [RECORDING]: '' }, 'terminal/notes-app.yaml: must be a mapping with a list of entries.'],
    ['has no entries', { [RECORDING]: 'entries: []' }, 'terminal/notes-app.yaml entries: must hold at least one entry.'],
    ['has a misspelt key', { [RECORDING]: `promt: x\nentries: [${entry}]` }, 'terminal/notes-app.yaml: Unrecognized key: "promt".'],
    ['has an entry that is no mapping', { [RECORDING]: `entries: [${entry}, null]` }, 'terminal/notes-app.yaml entry 2: '],
    ['has a time that is no date-time', { [RECORDING]: 'entries: [{ at: "14:00", kind: command, text: ls }]' }, 'terminal/notes-app.yaml entry 1 at: must be an ISO 8601 date-time; got "14:00".'],
    ['has an entry without text', { [RECORDING]: 'entries: [{ at: "2026-01-15T14:00:00", kind: command }]' }, 'terminal/notes-app.yaml entry 1 text: must be a string.'],
    ['has an unknown tone', { [RECORDING]: 'entries: [{ at: "2026-01-15T14:00:00Z", kind: output, text: ls, tone: warn }]' }, 'terminal/notes-app.yaml entry 1 tone: must be ok, error or muted; got "warn".'],
  ] as [string, Record<string, string>, string][])('refuses a recording that %s', async (_, files, message) => {
    const refused = validate(await episode(shot, files));

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow(`Terminal shot "shot-004": ${message}`);
  });

  it('refuses a folder in the place of the recording', async () => {
    const refused = validate(await episode(shot, { [`${RECORDING}/part.yaml`]: '' }));

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Terminal shot "shot-004": terminal/notes-app.yaml cannot be read: ');
  });

  it('accepts unquoted times, an offset, a text of several lines and every tone', async () => {
    const recording = [
      'entries:',
      '  - { at: 2026-01-15T14:00:00, kind: command, text: npm test }',
      '  - at: 2026-01-15T14:00:01.250+01:00',
      '    kind: output',
      '    tone: error',
      '    text: |',
      '      one',
      '      two',
      '  - { at: "2026-01-15T14:00:02Z", kind: output, text: "", tone: muted }',
      '  - { at: "2026-01-15T14:00:03Z", kind: output, text: done, tone: ok }',
    ].join('\n');

    const { terminalRecordings } = await validate(await episode(shot, { [RECORDING]: recording }));

    expect(terminalRecordings[RECORDING]?.entries.map((item) => item.at)).toEqual([
      '2026-01-15T14:00:00',
      '2026-01-15T14:00:01.250+01:00',
      '2026-01-15T14:00:02Z',
      '2026-01-15T14:00:03Z',
    ]);
    expect(terminalRecordings[RECORDING]?.entries[1]?.text).toBe('one\ntwo\n');
  });
});

const RECORDED = { recording: RECORDING, entries: [1, 1] };

describe('the props of a Terminal shot', () => {
  it.each([
    ['no recording', { entries: [1, 1] }, 'motion.props.recording: recording must name the terminal recording, terminal/<name>.yaml.'],
    ['a recording outside terminal/', { ...RECORDED, recording: 'terminal/../project.yaml' }, 'motion.props.recording: recording must be a file terminal/<name>.yaml; got "terminal/../project.yaml".'],
    ['a recording with a NUL character', { ...RECORDED, recording: 'terminal/a\0.yaml' }, 'motion.props.recording: recording must be a file terminal/<name>.yaml'],
    ['no range', { recording: RECORDING }, 'motion.props.entries: entries must be [first, last], two entry numbers'],
    ['a range from 0', { ...RECORDED, entries: [0, 1] }, 'motion.props.entries.0: entries are counted from 1.'],
    ['a range of half entries', { ...RECORDED, entries: [1, 1.5] }, 'motion.props.entries.1: entries are whole entry numbers.'],
    ['a range that starts after its end', { ...RECORDED, entries: [7, 3] }, 'motion.props.entries: entries must not start after their end; got [7,3].'],
    ['an unknown layout', { ...RECORDED, layout: 'split' }, 'motion.props.layout: layout must be one of full, camera, inset; got "split".'],
    ['a typing speed of 0', { ...RECORDED, cps: 0 }, 'motion.props.cps: cps must be above 0.'],
    ['a negative longest pause', { ...RECORDED, maxPause: -1 }, 'motion.props.maxPause: maxPause must be above 0.'],
    ['an unknown key', { ...RECORDED, speed: 2 }, 'motion.props: unknown key "speed"'],
  ] as [string, Record<string, unknown>, string][])('refuses %s', async (_, props, message) => {
    const refused = validate(await episode({ 'shot-004': terminal(props) }));

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow(`Terminal shot "shot-004" ${message}`);
  });

  const media = { type: 'ai-clip', asset: 'assets/clips/host.mp4' };
  const layer = { type: 'motion', component: 'Terminal' };
  const mixedInset = (layers: Record<string, unknown>[]) => ({
    'shot-004': { source: 'mixed', layers, motion: { props: { ...RECORDED, layout: 'inset' } } },
  });

  it.each([
    ['above the Terminal layer', [layer, media]],
    ['absent, with only motion layers', [{ type: 'motion', component: 'Grid' }, layer]],
    ['moved above by zIndex', [{ ...media, zIndex: 2 }, { ...layer, zIndex: 1 }]],
  ])('refuses an inset whose media layer is %s', async (_, layers) => {
    await expect(validate(await episode(mixedInset(layers)))).rejects.toThrow(
      'Terminal shot "shot-004": layout inset needs a mixed shot with a media layer below the Terminal layer.',
    );
  });

  it('draws the layers by zIndex: media listed after the Terminal layer may lie below it', async () => {
    await expect(validate(await episode(mixedInset([{ ...layer, zIndex: 1 }, media])))).resolves.toBeDefined();
  });
});

describe('terminalPlayback', () => {
  const entry = (at: string, kind: 'command' | 'output', text: string) => ({ at: `2026-01-15T14:00:${at}`, kind, text });
  const recording = [entry('00', 'command', 'before'), entry('00', 'command', 'abcd'), entry('01', 'output', 'one\ntwo\nthree'), entry('09', 'command', 'ef')];

  it('times the entries of the range, from the lead-in, with the typing speed and the longest pause', () => {
    const { steps, seconds } = terminalPlayback(recording, { entries: [2, 4], cps: 4, maxPause: 2 });

    const rounded = (value: number) => Number(value.toFixed(6));
    expect(steps.map(({ number, start, end }) => [number, rounded(start), rounded(end)])).toEqual([
      [2, 0.4, 1.4],
      [3, 2.4, 2.525],
      [4, 4.525, 5.025],
    ]);
    expect(seconds).toBeCloseTo(5.025, 10);
  });

  it('keeps no pause longer than maxPause, also below the shortest pause', () => {
    const { steps } = terminalPlayback(recording, { entries: [2, 3], cps: 4, maxPause: 0.1 });

    expect(steps[1]!.start).toBeCloseTo(1.5, 10);
  });
});
