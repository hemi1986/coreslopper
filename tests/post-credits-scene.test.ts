import { afterEach, describe, expect, it, vi } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { StateSchema, ValidationError, loadProject, stageTable, type State } from '@coreslopper/core';
import { createProject } from '../packages/cli/src/new-project.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { removePostCreditsScene } from '../packages/cli/src/post-credits.ts';

// ST-097: a music video's script.yaml is its post-credits scene (ADR 0063).

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const BEFORE_STORYBOARD = ['setup', 'brief', 'treatment', 'audio-analysis', 'style-character'];
const FROM_STORYBOARD = ['storyboard', 'assets', 'assembly', 'qa-export'];

/** The music video "neon-rain" in a temp workspace whose sound library holds "door-slam", 1 second long. */
async function musicVideo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-post-credits-'));
  temporary.push(dir);
  await cp(join(root, 'config'), join(dir, 'config'), { recursive: true });
  await cp(join(root, 'templates'), join(dir, 'templates'), { recursive: true });
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const projectDir = await createProject({ root: dir, slug: 'neon-rain', budget: 10 });
  vi.restoreAllMocks();
  await writeFile(join(projectDir, 'lyrics.txt'), '[Verse 1]\nCity lights are calling\n\n[Chorus]\nWe are electric\n');
  await mkdir(join(dir, 'library', 'sounds', 'door-slam'), { recursive: true });
  await writeFile(
    join(dir, 'library', 'sounds', 'door-slam', 'sound.yaml'),
    stringify({
      version: 1,
      id: 'door-slam',
      title: 'Door slam',
      use_when: 'a door shuts hard',
      length: 1,
      loudness: -14,
      hash: 'b'.repeat(64),
      added: '2026-11-30T00:00:00Z',
    }),
  );
  return projectDir;
}

async function readState(projectDir: string): Promise<State> {
  return StateSchema.parse(JSON.parse(await readFile(join(projectDir, 'state.json'), 'utf8')));
}

/** Mark the given stages done in state.json. */
async function markDone(projectDir: string, stages: string[]): Promise<void> {
  const state = await readState(projectDir);
  for (const id of stages) {
    state.stages[id] = { status: 'done', outputs: [], attempts: 1, finishedAt: '2026-11-30T10:00:00.000Z' };
  }
  state.stage = 'storyboard';
  await writeFile(join(projectDir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
}

/** The stage ids `status` lists, in order. */
async function statusStages(projectDir: string): Promise<string[]> {
  const { state } = await loadProject(projectDir);
  return stageTable(state).slice(1).map((row) => row.split(/\s+/)[0]!);
}

/** A post-credits scene in the set "hallway": the given lines. */
async function writeScene(projectDir: string, lines: Record<string, unknown>[], id = 'after'): Promise<void> {
  await writeFile(
    join(projectDir, 'script.yaml'),
    stringify({ version: 1, scenes: [{ id, set: 'hallway', description: 'The singer comes back for her keys.', lines }] }),
  );
}

/** Pauses and sounds of 12 seconds: a 1-second door slam, a 2-second pause, a 9-second generated effect. */
const TWELVE_SECONDS = [
  { id: 'slam', kind: 'sfx', sound: 'door-slam' },
  { id: 'wait', kind: 'pause', duration: 2 },
  { id: 'steps', kind: 'sfx', prompt: 'footsteps coming back down a hallway', duration: 9 },
];

describe('a music video\'s post-credits scene', () => {
  it('ST-097: A post-credits scene adds its two stages', async () => {
    const projectDir = await musicVideo();
    await markDone(projectDir, [...BEFORE_STORYBOARD, ...FROM_STORYBOARD]);
    await writeScene(projectDir, TWELVE_SECONDS);

    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).resolves.toBe('script');

    expect(await statusStages(projectDir)).toEqual([
      ...BEFORE_STORYBOARD,
      'voice-track',
      'post-credits-track',
      ...FROM_STORYBOARD,
    ]);
    const state = await readState(projectDir);
    for (const id of FROM_STORYBOARD) expect(state.stages[id]?.status, id).toBe('pending');
    for (const id of BEFORE_STORYBOARD) expect(state.stages[id]?.status, id).toBe('done');
    expect(state.stage).toBe('voice-track');
  });

  it('ST-097: A scene over 30 seconds is refused', async () => {
    const projectDir = await musicVideo();
    await markDone(projectDir, BEFORE_STORYBOARD);
    const before = await readFile(join(projectDir, 'state.json'), 'utf8');
    // A 1-second door slam and a 30-second pause: 31 seconds before any speech.
    await writeScene(projectDir, [
      { id: 'slam', kind: 'sfx', sound: 'door-slam' },
      { id: 'silence', kind: 'pause', duration: 30 },
    ]);

    const error = await validateChangedFile(join(projectDir, 'script.yaml')).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).details).toEqual([expect.stringMatching(/at most 30 seconds.*add up to 31 s/)]);
    expect(await readFile(join(projectDir, 'state.json'), 'utf8')).toBe(before);
    expect(await statusStages(projectDir)).toEqual([...BEFORE_STORYBOARD, ...FROM_STORYBOARD]);
  });

  it('ST-097: The scene is locked once the release has started', async () => {
    const projectDir = await musicVideo();
    await markDone(projectDir, BEFORE_STORYBOARD);
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    // The calendar event "youtube-premiere" is ticked off.
    await mkdir(join(projectDir, 'review'), { recursive: true });
    await writeFile(
      join(projectDir, 'review', 'release-status.json'),
      JSON.stringify({ version: 1, items: { 'youtube-premiere': { done: true, at: '2026-12-01T18:00:00.000Z' } } }),
    );
    const before = await readFile(join(projectDir, 'state.json'), 'utf8');
    await writeScene(projectDir, [...TWELVE_SECONDS.slice(0, 2), { id: 'steps', kind: 'sfx', prompt: 'high heels coming back', duration: 9 }]);

    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).rejects.toThrow(/the release has started/);
    expect(await readFile(join(projectDir, 'state.json'), 'utf8')).toBe(before);
  });

  it('ST-097: Removing the scene removes its stages', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    await markDone(projectDir, [...BEFORE_STORYBOARD, 'voice-track', 'post-credits-track', ...FROM_STORYBOARD]);

    await expect(removePostCreditsScene(projectDir)).resolves.toEqual({ removed: true });

    const stages = await statusStages(projectDir);
    expect(stages).not.toContain('voice-track');
    expect(stages).not.toContain('post-credits-track');
    const state = await readState(projectDir);
    for (const id of FROM_STORYBOARD) expect(state.stages[id]?.status, id).toBe('pending');
    for (const id of BEFORE_STORYBOARD) expect(state.stages[id]?.status, id).toBe('done');
    expect(Object.keys(state.stages)).not.toContain('voice-track');
    expect(existsSync(join(projectDir, 'script.yaml'))).toBe(false);
  });
});
