// A Terminal shot plays a range of a terminal recording, `terminal/<name>.yaml` (feature terminal-motion).
// Validation reads the recording, checks it and the shot's range, and keeps it for the render.
import { rm } from 'node:fs/promises';
import { ValidationError } from '@coreslopper/core';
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
