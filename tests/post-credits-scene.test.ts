import { afterEach, describe, expect, it, vi } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { StateSchema, ValidationError, loadProject, lyricsSectionIds, stageTable, type State } from '@coreslopper/core';
import { createProject } from '../packages/cli/src/new-project.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { assertRecordedScene, removePostCreditsScene } from '../packages/cli/src/post-credits.ts';
import { updateStatus } from '../packages/cli/src/release-records.ts';
import { buildVideoProps } from '../packages/cli/src/render.ts';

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

describe('the post-credits scene of the new-video skill', () => {
  /** The script.yaml example of `new-video`'s post-credits.md, its placeholders filled in. */
  async function skillExample(): Promise<string> {
    // The payload's root: workspace/ upstream, the workspace itself where the tests ship.
    const payload = existsSync(join(root, 'workspace', '.claude')) ? join(root, 'workspace') : root;
    const doc = await readFile(join(payload, '.claude', 'skills', 'new-video', 'post-credits.md'), 'utf8');
    const example = /```yaml\n([\s\S]*?)```/.exec(doc)![1]!;
    const values: Record<string, string> = {
      'scene title': 'The keys',
      set: 'hallway',
      'set id': 'hallway',
      'what is seen': 'The singer comes back for her keys.',
      'ambience prompt': 'an empty stairwell, a distant hum',
      'character id': 'singer',
      'the spoken words': 'Wait, where are my keys?',
      how: 'out of breath',
      'library sound id': 'door-slam',
      effect: 'footsteps on stairs',
    };
    return example.replace(/<([^>]+)>/g, (_, name: string) => {
      if (!(name in values)) throw new Error(`the skill's example has a new placeholder <${name}>`);
      return values[name]!;
    });
  }

  it('ends the treatment with a script.yaml the hook accepts, in English and without subtitles', async () => {
    const projectDir = await musicVideo();
    await markDone(projectDir, ['setup', 'brief']);
    await writeFile(join(projectDir, 'script.yaml'), await skillExample());

    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).resolves.toBe('script');

    expect(await statusStages(projectDir)).toEqual([...BEFORE_STORYBOARD, 'voice-track', 'post-credits-track', ...FROM_STORYBOARD]);
  });
});

describe('the post-credits scene around its scenarios', () => {
  async function startRelease(projectDir: string): Promise<void> {
    await mkdir(join(projectDir, 'review'), { recursive: true });
    await writeFile(join(projectDir, 'review', 'release-status.json'), JSON.stringify({ version: 1, items: { tiktok: { done: false, url: 'https://example.com/v/1' } } }));
  }

  it('gives lyrics tags the section ids of the song analysis', async () => {
    const demo = JSON.parse(await readFile(join(root, 'projects', 'demo', 'timing.json'), 'utf8')) as { sections: Array<{ id: string }> };
    expect(lyricsSectionIds(await readFile(join(root, 'projects', 'demo', 'lyrics.txt'), 'utf8'))).toEqual(demo.sections.map((section) => section.id));
    expect(lyricsSectionIds('Hello\n[Chorus]\na\n[Chorus]\nb\n[Verse 2]\nc\n[Bridge]\nd')).toEqual(['unlabeled', 'chorus_1', 'chorus_2', 'verse_2', 'bridge']);
  });

  it('refuses a scene that takes a section id of the lyrics', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, TWELVE_SECONDS, 'verse_1');
    const error = await validateChangedFile(join(projectDir, 'script.yaml')).catch((caught: unknown) => caught);
    expect((error as ValidationError).details).toEqual([expect.stringMatching(/scene "verse_1" has the id of a section of the song's lyrics/)]);
    expect(await statusStages(projectDir)).not.toContain('voice-track');
  });

  it('changes nothing for the same scene again, and returns the scene\'s own stages to pending for a changed one', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    await markDone(projectDir, [...BEFORE_STORYBOARD, 'voice-track', 'post-credits-track', ...FROM_STORYBOARD]);
    const done = await readFile(join(projectDir, 'state.json'), 'utf8');

    await validateChangedFile(join(projectDir, 'script.yaml'));
    expect(await readFile(join(projectDir, 'state.json'), 'utf8')).toBe(done);

    await writeScene(projectDir, [...TWELVE_SECONDS.slice(0, 2), { id: 'steps', kind: 'sfx', prompt: 'high heels coming back', duration: 9 }]);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    const state = await readState(projectDir);
    for (const id of ['voice-track', 'post-credits-track', ...FROM_STORYBOARD]) expect(state.stages[id]?.status, id).toBe('pending');
    expect(state.stages['style-character']?.status).toBe('done');
  });

  it('keeps the stages the user skipped skipped and resets running ones when the scene is added, changed or removed', async () => {
    const projectDir = await musicVideo();
    const skipAndRun = async () => {
      const state = await readState(projectDir);
      for (const id of BEFORE_STORYBOARD) state.stages[id] = { status: 'done', outputs: [], attempts: 1 };
      state.stages.storyboard = { status: 'done', outputs: [], attempts: 1 };
      state.stages.assets = { status: 'running', outputs: [], attempts: 1, startedAt: '2026-11-30T10:00:00.000Z' };
      state.stages.assembly = { status: 'skipped', outputs: [], attempts: 0, lastError: 'the user skipped it' };
      state.stages['qa-export'] = { status: 'skipped', outputs: [], attempts: 0 };
      if (state.stages['voice-track']) state.stages['voice-track'] = { status: 'skipped', outputs: [], attempts: 0 };
      await writeFile(join(projectDir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
    };
    const expectReset = async (voiceTrack?: string) => {
      const state = await readState(projectDir);
      expect(state.stages.storyboard?.status).toBe('pending');
      expect(state.stages.assets).toMatchObject({ status: 'pending', attempts: 0 });
      expect(state.stages.assets?.startedAt).toBeUndefined();
      expect(state.stages.assembly).toMatchObject({ status: 'skipped', lastError: 'the user skipped it' });
      expect(state.stages['qa-export']?.status).toBe('skipped');
      expect(state.stages['voice-track']?.status).toBe(voiceTrack);
    };

    // Added.
    await skipAndRun();
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    await expectReset('pending');

    // Changed: the user had skipped the scene's takes too.
    await skipAndRun();
    await writeScene(projectDir, [...TWELVE_SECONDS.slice(0, 2), { id: 'steps', kind: 'sfx', prompt: 'high heels coming back', duration: 9 }]);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    await expectReset('skipped');

    // Removed.
    await skipAndRun();
    await removePostCreditsScene(projectDir);
    await expectReset(undefined);
  });

  it('notices a script.yaml deleted by hand on the next load, and saves the removal before the release starts', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    await markDone(projectDir, [...BEFORE_STORYBOARD, 'voice-track', 'post-credits-track', ...FROM_STORYBOARD]);
    await rm(join(projectDir, 'script.yaml'));

    const loaded = await loadProject(projectDir);
    expect(Object.keys(loaded.state.stages)).not.toContain('post-credits-track');
    expect(loaded.state.stages.storyboard?.status).toBe('pending');
    expect(Object.keys((await readState(projectDir)).stages)).toContain('post-credits-track');

    // The first done mark: the status write saves the removal before the release has started.
    await updateStatus(projectDir, 'youtube-premiere', { done: true, by: 'user' }, new Date('2026-12-01T18:00:00Z'));
    expect(Object.keys((await readState(projectDir)).stages)).not.toContain('post-credits-track');
    const started = await loadProject(projectDir);
    expect(await statusStages(projectDir)).toEqual([...BEFORE_STORYBOARD, ...FROM_STORYBOARD]);
    await expect(assertRecordedScene(started)).resolves.toBeUndefined();
  });

  it('keeps a scene whose script.yaml is deleted by hand after the release started', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    await markDone(projectDir, [...BEFORE_STORYBOARD, 'voice-track', 'post-credits-track', ...FROM_STORYBOARD]);
    await startRelease(projectDir);
    await rm(join(projectDir, 'script.yaml'));

    const started = await loadProject(projectDir);
    expect(started.state.stages['post-credits-track']?.status).toBe('done');
    await expect(assertRecordedScene(started)).rejects.toThrow(/script.yaml is missing.*release has started/);
    await expect(removePostCreditsScene(projectDir)).rejects.toThrow(/the release has started/);
  });

  it('refuses to remove the scene once the release has started, and leaves the file and the stages', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    await startRelease(projectDir);

    await expect(removePostCreditsScene(projectDir)).rejects.toThrow(/the live URL of tiktok.*can no longer be removed/);
    expect(existsSync(join(projectDir, 'script.yaml'))).toBe(true);
    expect(await statusStages(projectDir)).toContain('post-credits-track');
  });

  it('hands a changed script.yaml the hook refused to no consumer, and validate names it', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, TWELVE_SECONDS);
    await validateChangedFile(join(projectDir, 'script.yaml'));
    expect((await loadProject(projectDir)).script?.scenes[0]?.id).toBe('after');
    await writeScene(projectDir, [{ id: 'silence', kind: 'pause', duration: 31 }]);
    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).rejects.toThrow(ValidationError);

    const project = await loadProject(projectDir);
    expect(project.script).toBeUndefined();
    await expect(assertRecordedScene(project)).rejects.toThrow(/script.yaml .* is not accepted as the post-credits scene/);
  });

  it('hands a refused script.yaml without a recorded scene to no consumer, and validate names it', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, [{ id: 'silence', kind: 'pause', duration: 31 }]);
    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).rejects.toThrow(ValidationError);

    const project = await loadProject(projectDir);
    expect(project.script).toBeUndefined();
    await expect(assertRecordedScene(project)).rejects.toThrow(/is not accepted as the post-credits scene/);
  });

  it('removes a script.yaml that fails the schema', async () => {
    const projectDir = await musicVideo();
    await writeFile(join(projectDir, 'script.yaml'), 'version: 1\nscenes: nope\n');
    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).rejects.toThrow(/Invalid/);

    await expect(removePostCreditsScene(projectDir)).resolves.toEqual({ removed: true });
    expect(existsSync(join(projectDir, 'script.yaml'))).toBe(false);
    await expect(assertRecordedScene(await loadProject(projectDir))).resolves.toBeUndefined();
  });

  it('accepts a spoken line without text_en: the scene has no subtitles', async () => {
    const projectDir = await musicVideo();
    await writeScene(projectDir, [
      { id: 'keys', kind: 'dialogue', speaker: 'mila', text_de: 'Meine Schlüssel.' },
      ...TWELVE_SECONDS,
    ]);

    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).resolves.toBe('script');
    expect(await statusStages(projectDir)).toContain('post-credits-track');
  });

  it('burns no subtitles into a music video', async () => {
    await expect(buildVideoProps({ projectDir: join(root, 'projects', 'demo'), subtitles: 'en' })).rejects.toThrow(/A music video has no burned-in subtitles/);
  });

  it('has no post-credits scene for a meme', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'coreslopper-post-credits-meme-'));
    temporary.push(dir);
    await cp(join(root, 'config'), join(dir, 'config'), { recursive: true });
    await cp(join(root, 'templates'), join(dir, 'templates'), { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const projectDir = await createProject({ root: dir, slug: 'office-prank', budget: 10, kind: 'meme' });
    await expect(removePostCreditsScene(projectDir)).rejects.toThrow(/Only a music video has a post-credits scene/);
  });
});
