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
});
