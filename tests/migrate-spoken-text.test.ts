import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { parse } from 'yaml';
import {
  MIGRATE_SPOKEN_TEXT_COMMAND,
  POST_CREDITS_SCENE_ARTIFACT,
  ScriptSchema,
  carryPostCreditsScene,
  hashObject,
  loadProject,
  postCreditsSceneHash,
  readYamlFile,
  type State,
} from '@coreslopper/core';
import {
  migrateSpokenText,
  printSpokenTextMigration,
  refusedSpokenTextLine,
  renameSpokenText,
  renameSubtitleSetting,
  spokenTextMigrationLines,
} from '../packages/cli/src/migrate-spoken-text.ts';
import { createProject } from '../packages/cli/src/new-project.ts';
import { initWorkspace } from '../packages/cli/src/init.ts';
import { updateWorkspace } from '../packages/cli/src/update.ts';
import { assertRecordedScene } from '../packages/cli/src/post-credits.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { voiceTrack } from '../packages/cli/src/voice-track.ts';

// ST-102 (ADR 0064): the migration renames text_de to text and subtitles: de to spoken in every project.

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function temporaryDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  temporary.push(directory);
  return directory;
}

function hasFfmpeg(): boolean {
  try {
    resolveBinary('ffmpeg');
    resolveBinary('ffprobe');
    return true;
  } catch {
    return false;
  }
}

/** The demo episode's script as a workspace from before ADR 0064 wrote it. */
async function legacyScript(): Promise<string> {
  const current = await readFile(join(root, 'projects/demo-episode/script.yaml'), 'utf8');
  return current.replace(/^(\s*)text:/gm, '$1text_de:');
}

const MEME_SCRIPT = `version: 1
# the punchline lands on the boom
scenes:
  - id: s1
    set: office
    description: Kim at the printer.
    lines:
      - { id: setup, kind: dialogue, speaker: kim, text_de: Pass mal auf., text_en: Watch this. }
      - id: punch
        kind: dialogue
        speaker: kim
        "text_de": Ich drucke nicht mehr.   # spoken slowly
        text_en: I am not printing anymore.
      - { id: boom, kind: sfx, prompt: a boom, duration: 1, text_en: "text_de: stays inside a value" }
`;

describe('renaming the spoken text', () => {
  it('renames every text_de key and keeps comments, order, and formatting', () => {
    const result = renameSpokenText(MEME_SCRIPT);

    expect(result).toEqual({ text: MEME_SCRIPT.replace('text_de: Pass', 'text: Pass').replace('"text_de": Ich', '"text": Ich'), count: 2 });
  });

  it('leaves a script that has text already as it is', () => {
    const migrated = renameSpokenText(MEME_SCRIPT);
    expect('text' in migrated && renameSpokenText(migrated.text)).toEqual({ text: 'text' in migrated && migrated.text, count: 0 });
  });

  it('refuses a line that has both text and text_de instead of guessing which one is spoken', () => {
    const both = 'version: 1\nscenes:\n  - lines:\n      - text: Hallo.\n        text_de: Hallo?\n';

    expect(renameSpokenText(both)).toEqual({ reason: expect.stringMatching(/both text and text_de/) });
  });

  it('renames subtitles: de to spoken and keeps the line comment', () => {
    expect(renameSubtitleSetting('version: 1\nsubtitles: de   # burned in\nkind: meme\n')).toEqual({
      text: 'version: 1\nsubtitles: spoken   # burned in\nkind: meme\n',
      count: 1,
    });
    expect(renameSubtitleSetting("subtitles: 'de'\n")).toEqual({ text: 'subtitles: spoken\n', count: 1 });
    expect(renameSubtitleSetting('subtitles: en\nrelease:\n  language: de\n')).toEqual({ text: 'subtitles: en\nrelease:\n  language: de\n', count: 0 });
  });
});

describe('the spoken-text migration of a workspace', () => {
  async function legacyWorkspace(): Promise<string> {
    const workspace = await temporaryDir('coreslopper-migrate-spoken-');
    await mkdir(join(workspace, 'projects/office-prank'), { recursive: true });
    await writeFile(join(workspace, 'projects/office-prank/script.yaml'), MEME_SCRIPT);
    await writeFile(join(workspace, 'projects/office-prank/project.yaml'), 'version: 1\nslug: office-prank\nkind: meme\nsubtitles: de\n');
    await mkdir(join(workspace, 'projects/neon-rain'), { recursive: true });
    await writeFile(join(workspace, 'projects/neon-rain/project.yaml'), 'version: 1\nslug: neon-rain\n');
    return workspace;
  }

  it('turns text_de scripts and subtitles: de settings into text and spoken; a second run changes nothing', async () => {
    const workspace = await legacyWorkspace();

    const first = await migrateSpokenText(workspace);
    expect(first.rewrites).toEqual([
      { file: 'projects/office-prank/project.yaml', count: 1 },
      { file: 'projects/office-prank/script.yaml', count: 2 },
    ]);
    expect(first.refused).toEqual([]);
    const script = await readFile(join(workspace, 'projects/office-prank/script.yaml'), 'utf8');
    // The value that only mentions text_de stays as it is.
    expect(script).toContain('text_en: "text_de: stays inside a value"');
    expect(script).toContain('# the punchline lands on the boom');
    expect(script).toContain('# spoken slowly');
    expect((await readYamlFile(join(workspace, 'projects/office-prank/script.yaml'), ScriptSchema)).scenes[0]!.lines.map((line) => ('text' in line ? line.text : line.kind))).toEqual([
      'Pass mal auf.',
      'Ich drucke nicht mehr.',
      'sfx',
    ]);
    expect(await readFile(join(workspace, 'projects/office-prank/project.yaml'), 'utf8')).toContain('subtitles: spoken\n');

    const second = await migrateSpokenText(workspace);
    expect(second).toMatchObject({ rewrites: [], refused: [] });
    expect(await readFile(join(workspace, 'projects/office-prank/script.yaml'), 'utf8')).toBe(script);
  });

  it('writes nothing in a dry run', async () => {
    const workspace = await legacyWorkspace();

    const plan = await migrateSpokenText(workspace, { dryRun: true });
    expect(plan.rewrites).toHaveLength(2);
    expect(await readFile(join(workspace, 'projects/office-prank/script.yaml'), 'utf8')).toBe(MEME_SCRIPT);
  });

  it('migrates the demo episode of an old workspace into the script that ships now', async () => {
    const workspace = await temporaryDir('coreslopper-migrate-demo-');
    await mkdir(join(workspace, 'projects/demo-episode'), { recursive: true });
    await writeFile(join(workspace, 'projects/demo-episode/script.yaml'), await legacyScript());

    await migrateSpokenText(workspace);
    expect(await readFile(join(workspace, 'projects/demo-episode/script.yaml'), 'utf8')).toBe(await readFile(join(root, 'projects/demo-episode/script.yaml'), 'utf8'));
  });

  it.skipIf(!hasFfmpeg())('keeps every take current: voice-track --dry-run estimates no take to generate', async () => {
    const workspace = await temporaryDir('coreslopper-migrate-takes-');
    await cp(join(root, 'projects/demo-series'), join(workspace, 'projects/demo-series'), { recursive: true, filter: (source) => !source.endsWith('.wav') });
    execFileSync('node', [join(root, 'scripts/fixtures/generate-voice-refs.mjs'), join(workspace, 'projects/demo-series')]);
    const project = join(workspace, 'projects/demo-episode');
    await cp(join(root, 'projects/demo-episode'), project, {
      recursive: true,
      filter: (source) => !source.includes(`${sep}audio${sep}`) && !source.endsWith('takes.json'),
    });
    // Takes generated before the rename: their text hashes come from the words, under the key `text`.
    await voiceTrack(project);
    const takes = await readFile(join(project, 'takes.json'), 'utf8');
    await writeFile(join(project, 'script.yaml'), await legacyScript());

    await migrateSpokenText(workspace);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await voiceTrack(project, { dryRun: true });

    expect(log.mock.calls.map((call) => String(call[0]))).toContain('Takes: 6 current, 0 to copy from the sound library, 0 to generate.');
    expect(await readFile(join(project, 'takes.json'), 'utf8')).toBe(takes);
  });

  it('leaves a project without a script or a subtitle setting alone', async () => {
    const workspace = await legacyWorkspace();
    const before = await readFile(join(workspace, 'projects/neon-rain/project.yaml'), 'utf8');

    await migrateSpokenText(workspace);
    expect(await readFile(join(workspace, 'projects/neon-rain/project.yaml'), 'utf8')).toBe(before);
  });
});

describe('files the migration does not rewrite in place', () => {
  it('refuses a script.yaml that is not UTF-8 and never writes it', async () => {
    const workspace = await temporaryDir('coreslopper-migrate-latin1-');
    await mkdir(join(workspace, 'projects/prank'), { recursive: true });
    const latin1 = Buffer.from('version: 1\nscenes:\n  - lines:\n      - text_de: Grüße aus München\n', 'latin1');
    await writeFile(join(workspace, 'projects/prank/script.yaml'), latin1);
    // A Latin-1 project.yaml without an old name is no concern of the migration.
    await writeFile(join(workspace, 'projects/prank/project.yaml'), Buffer.from('version: 1\ntitle: Grüße\n', 'latin1'));

    const result = await migrateSpokenText(workspace);
    expect(result.rewrites).toEqual([]);
    expect(result.refused).toEqual([{ file: 'projects/prank/script.yaml', reason: 'it is not UTF-8 text' }]);
    expect(await readFile(join(workspace, 'projects/prank/script.yaml'))).toEqual(latin1);
  });

  it('does not enter a linked project folder but names it, and refuses a linked script.yaml, writing nothing outside projects/', async () => {
    const workspace = await temporaryDir('coreslopper-migrate-links-');
    const outside = await temporaryDir('coreslopper-migrate-outside-');
    const legacy = 'version: 1\nscenes:\n  - lines:\n      - text_de: Hallo.\n';
    await mkdir(join(outside, 'q'), { recursive: true });
    await writeFile(join(outside, 'q/script.yaml'), legacy);
    await writeFile(join(outside, 'r.yaml'), legacy);
    await mkdir(join(outside, 'current'), { recursive: true });
    await writeFile(join(outside, 'current/script.yaml'), legacy.replace('text_de', 'text'));
    await mkdir(join(workspace, 'projects/own'), { recursive: true });
    await symlink(join(outside, 'q'), join(workspace, 'projects/linked'));
    // A linked folder with nothing to rename is no concern of the migration.
    await symlink(join(outside, 'current'), join(workspace, 'projects/linked-current'));
    await symlink(join(outside, 'r.yaml'), join(workspace, 'projects/own/script.yaml'));

    const result = await migrateSpokenText(workspace);
    expect(result.rewrites).toEqual([]);
    expect(result.refused).toEqual([
      {
        file: 'projects/linked/script.yaml',
        reason: 'its project folder is a link',
        remedy: 'move the folder itself into projects/ in place of the link',
      },
      { file: 'projects/own/script.yaml', reason: 'a link' },
    ]);
    expect(result.refused.map(refusedSpokenTextLine)).toEqual([
      `projects/linked/script.yaml was left as it is (its project folder is a link); move the folder itself into projects/ in place of the link, then run \`${MIGRATE_SPOKEN_TEXT_COMMAND}\` again.`,
      `projects/own/script.yaml was left as it is (a link); rename text_de to text and subtitles: de to spoken by hand, then run \`${MIGRATE_SPOKEN_TEXT_COMMAND}\` again.`,
    ]);
    expect(await readFile(join(outside, 'q/script.yaml'), 'utf8')).toBe(legacy);
    expect(await readFile(join(outside, 'r.yaml'), 'utf8')).toBe(legacy);
  });

  it('refuses a subtitles: de it cannot rewrite as spoken, and the command exits 1', async () => {
    const workspace = await temporaryDir('coreslopper-migrate-flow-');
    await mkdir(join(workspace, 'projects/prank'), { recursive: true });
    const project = 'version: 1\n"subtitles": de\n';
    await writeFile(join(workspace, 'projects/prank/project.yaml'), project);
    expect(renameSubtitleSetting('{ version: 1, subtitles: de }\n')).toEqual({ reason: expect.stringMatching(/subtitles: de/) });

    const result = await migrateSpokenText(workspace);
    expect(result.refused).toEqual([{ file: 'projects/prank/project.yaml', reason: 'a subtitles: de the migration cannot rewrite as spoken' }]);
    expect(await readFile(join(workspace, 'projects/prank/project.yaml'), 'utf8')).toBe(project);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitCode = process.exitCode;
    try {
      printSpokenTextMigration(result);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = exitCode;
    }
  });
});

describe('a recorded post-credits scene', () => {
  const BEFORE_STORYBOARD = ['setup', 'brief', 'treatment', 'audio-analysis', 'style-character'];
  const LATER = ['voice-track', 'post-credits-track', 'storyboard', 'assets', 'assembly', 'qa-export'];
  const SCENE = 'version: 1\nscenes:\n  - id: after\n    set: hallway\n    description: The singer comes back for her keys.\n    lines:\n      - id: hello\n        kind: dialogue\n        speaker: mila\n        text: Hallo? Ist da wer?\n      - id: wait\n        kind: pause\n        duration: 1\n';
  /** The scene as the schema before ADR 0064 parsed it: what the recorded hash was taken from. */
  const LEGACY_PARSED = {
    version: 1,
    scenes: [
      {
        id: 'after',
        set: 'hallway',
        description: 'The singer comes back for her keys.',
        lines: [
          { id: 'hello', kind: 'dialogue', speaker: 'mila', text_de: 'Hallo? Ist da wer?', pause_after: 0 },
          { id: 'wait', kind: 'pause', duration: 1 },
        ],
      },
    ],
  };
  const timing = (duration: number, sections: unknown[], lines: unknown[], meta: Record<string, unknown> = {}) => ({
    version: 1,
    audio: { path: 'audio/song.wav', duration, sampleRate: 48_000 },
    beats: [],
    downbeats: [],
    onsets: [],
    energy: { hop: 512, fps: 93.75, values: [0] },
    sections,
    lines,
    meta,
  });

  /** "neon-rain" with a recorded, built scene from before the rename, every stage done, and a release that has started. */
  async function releasedScene(): Promise<{ workspace: string; projectDir: string }> {
    const workspace = await temporaryDir('coreslopper-migrate-scene-');
    await cp(join(root, 'config'), join(workspace, 'config'), { recursive: true });
    await cp(join(root, 'templates'), join(workspace, 'templates'), { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const projectDir = await createProject({ root: workspace, slug: 'neon-rain', budget: 10 });
    vi.restoreAllMocks();
    await writeFile(join(projectDir, 'lyrics.txt'), '[Verse 1]\nCity lights are calling\n\n[Chorus]\nWe are electric\n');
    const legacyHash = hashObject(LEGACY_PARSED);
    const state = JSON.parse(await readFile(join(projectDir, 'state.json'), 'utf8'));
    state.artifacts[POST_CREDITS_SCENE_ARTIFACT] = legacyHash;
    for (const id of [...BEFORE_STORYBOARD, ...LATER]) state.stages[id] = { status: 'done', outputs: [], attempts: 1, finishedAt: '2026-11-30T10:00:00.000Z' };
    state.stage = 'qa-export';
    await writeFile(join(projectDir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
    await writeFile(
      join(projectDir, 'timing.json'),
      JSON.stringify(timing(180, [{ id: 'verse_1', label: 'Verse 1', start: 0, end: 180 }], [])),
    );
    await writeFile(
      join(projectDir, 'timing.post-credits.json'),
      JSON.stringify(
        timing(
          4,
          [{ id: 'after', label: 'after', start: 0, end: 4, confidence: 1, sources: ['script'] }],
          [
            { id: 'hello', section: 'after', start: 0, end: 3, text: 'Hallo? Ist da wer?', words: [] },
            { id: 'wait', section: 'after', start: 3, end: 4, text: '', words: [] },
          ],
          { generator: 'post-credits-track', scene: legacyHash },
        ),
      ),
    );
    await writeFile(join(projectDir, 'script.yaml'), SCENE.replace('text:', 'text_de:'));
    await mkdir(join(projectDir, 'review'), { recursive: true });
    await writeFile(join(projectDir, 'review', 'release-status.json'), JSON.stringify({ version: 1, items: { 'youtube-premiere': { done: true, at: '2026-12-01T18:00:00.000Z' } } }));
    return { workspace, projectDir };
  }

  it('stays recorded and its track current after the migration, with no stage reset, while its release has started', async () => {
    const { workspace, projectDir } = await releasedScene();
    const stagesBefore = JSON.parse(await readFile(join(projectDir, 'state.json'), 'utf8')).stages;
    // Before the rename the loader refuses text_de, so the scene is no part of the video.
    expect((await loadProject(projectDir)).script).toBeUndefined();

    const result = await migrateSpokenText(workspace);

    expect(result.rewrites).toEqual([
      { file: 'projects/neon-rain/script.yaml', count: 1, carried: ['projects/neon-rain/timing.post-credits.json', 'projects/neon-rain/state.json'] },
    ]);
    const renamed = ScriptSchema.parse(parse(SCENE));
    const state = JSON.parse(await readFile(join(projectDir, 'state.json'), 'utf8'));
    expect(state.artifacts[POST_CREDITS_SCENE_ARTIFACT]).toBe(postCreditsSceneHash(renamed));
    expect(state.stages).toEqual(stagesBefore);
    const loaded = await loadProject(projectDir);
    expect(loaded.script).toEqual(renamed);
    expect(loaded.postCreditsTiming?.meta.scene).toBe(postCreditsSceneHash(renamed));
    await expect(assertRecordedScene(loaded)).resolves.toBeUndefined();
    // The hook sees the scene it recorded: nothing changes, nothing is refused for the started release.
    const before = await readFile(join(projectDir, 'state.json'), 'utf8');
    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).resolves.toBe('script');
    expect(await readFile(join(projectDir, 'state.json'), 'utf8')).toBe(before);
    expect(await migrateSpokenText(workspace)).toMatchObject({ rewrites: [], refused: [] });
  });

  it('stays recorded when the migration refused its script and the user renamed it by hand', async () => {
    const { workspace, projectDir } = await releasedScene();
    const stagesBefore = JSON.parse(await readFile(join(projectDir, 'state.json'), 'utf8')).stages;
    // A stray text next to text_de: the rename would give a line two text keys.
    const stray = SCENE.replace('text:', 'text_de:').replace('        text_de:', '        text: Hallo?\n        text_de:');
    await writeFile(join(projectDir, 'script.yaml'), stray);

    const refused = await migrateSpokenText(workspace);
    expect(refused.rewrites).toEqual([]);
    expect(refused.refused).toEqual([{ file: 'projects/neon-rain/script.yaml', reason: expect.stringMatching(/both text and text_de/) }]);
    expect(refusedSpokenTextLine(refused.refused[0]!)).toMatch(new RegExp(`by hand, then run \`${MIGRATE_SPOKEN_TEXT_COMMAND}\` again\\.$`));
    expect(await readFile(join(projectDir, 'script.yaml'), 'utf8')).toBe(stray);

    // The user renames it by hand, as the refusal says, and runs the migration again.
    await writeFile(join(projectDir, 'script.yaml'), SCENE);
    const again = await migrateSpokenText(workspace);

    expect(again).toMatchObject({ refused: [] });
    expect(again.rewrites).toEqual([
      { file: 'projects/neon-rain/script.yaml', count: 0, carried: ['projects/neon-rain/timing.post-credits.json', 'projects/neon-rain/state.json'] },
    ]);
    expect(spokenTextMigrationLines(again)).toEqual([
      'projects/neon-rain/script.yaml: already text; the post-credits scene stays recorded (projects/neon-rain/timing.post-credits.json, projects/neon-rain/state.json)',
    ]);
    const renamed = ScriptSchema.parse(parse(SCENE));
    const loaded = await loadProject(projectDir);
    expect(loaded.script).toEqual(renamed);
    expect(loaded.postCreditsTiming?.meta.scene).toBe(postCreditsSceneHash(renamed));
    expect(loaded.state.stages).toEqual(stagesBefore);
    await expect(assertRecordedScene(loaded)).resolves.toBeUndefined();
    await expect(validateChangedFile(join(projectDir, 'script.yaml'))).resolves.toBe('script');
    expect(await migrateSpokenText(workspace)).toMatchObject({ rewrites: [], refused: [] });
  });

  it('refuses the script while a record of its scene is a link, and writes neither', async () => {
    const { workspace, projectDir } = await releasedScene();
    await rename(join(projectDir, 'state.json'), join(projectDir, 'state.real.json'));
    await symlink('state.real.json', join(projectDir, 'state.json'));
    const script = await readFile(join(projectDir, 'script.yaml'), 'utf8');
    const state = await readFile(join(projectDir, 'state.real.json'), 'utf8');

    const result = await migrateSpokenText(workspace);
    expect(result.rewrites).toEqual([]);
    expect(result.refused).toEqual([
      {
        file: 'projects/neon-rain/script.yaml',
        reason: 'its record state.json is a link',
        remedy: 'replace projects/neon-rain/state.json with the file it links to',
      },
    ]);
    expect(await readFile(join(projectDir, 'script.yaml'), 'utf8')).toBe(script);
    expect(await readFile(join(projectDir, 'state.real.json'), 'utf8')).toBe(state);
    expect((await lstat(join(projectDir, 'state.json'))).isSymbolicLink()).toBe(true);
  });

  it('refuses the script while its project does not load, and writes nothing', async () => {
    const { workspace, projectDir } = await releasedScene();
    await writeFile(join(projectDir, 'project.yaml'), 'version: 1\nslug: [\n');
    const script = await readFile(join(projectDir, 'script.yaml'), 'utf8');
    const state = await readFile(join(projectDir, 'state.json'), 'utf8');
    const track = await readFile(join(projectDir, 'timing.post-credits.json'), 'utf8');

    const result = await migrateSpokenText(workspace);
    expect(result.rewrites).toEqual([]);
    expect(result.refused).toEqual([
      { file: 'projects/neon-rain/script.yaml', reason: expect.stringMatching(/^its project does not load: Invalid YAML in projects\/neon-rain\/project\.yaml: /), remedy: 'fix what that names' },
    ]);
    expect(result.refused[0]!.reason).not.toContain(workspace);
    expect(await readFile(join(projectDir, 'script.yaml'), 'utf8')).toBe(script);
    expect(await readFile(join(projectDir, 'state.json'), 'utf8')).toBe(state);
    expect(await readFile(join(projectDir, 'timing.post-credits.json'), 'utf8')).toBe(track);
  });

  it('migrates a recorded music video with subtitles: de in one run', async () => {
    const { workspace, projectDir } = await releasedScene();
    const config = await readFile(join(projectDir, 'project.yaml'), 'utf8');
    await writeFile(join(projectDir, 'project.yaml'), `${config.trimEnd()}\nsubtitles: de\n`);

    const result = await migrateSpokenText(workspace);
    expect(result.refused).toEqual([]);
    expect(result.rewrites).toEqual([
      { file: 'projects/neon-rain/project.yaml', count: 1 },
      { file: 'projects/neon-rain/script.yaml', count: 1, carried: ['projects/neon-rain/timing.post-credits.json', 'projects/neon-rain/state.json'] },
    ]);
    const renamed = ScriptSchema.parse(parse(SCENE));
    const loaded = await loadProject(projectDir);
    expect(loaded.config.subtitles).toBe('spoken');
    expect(loaded.script).toEqual(renamed);
    expect(loaded.postCreditsTiming?.meta.scene).toBe(postCreditsSceneHash(renamed));
    expect(await migrateSpokenText(workspace)).toMatchObject({ rewrites: [], refused: [] });
  });

  it('plans the same one run for a recorded music video with subtitles: de in a dry run, writes nothing, and exits 0', async () => {
    const { workspace, projectDir } = await releasedScene();
    const config = await readFile(join(projectDir, 'project.yaml'), 'utf8');
    await writeFile(join(projectDir, 'project.yaml'), `${config.trimEnd()}\nsubtitles: de\n`);
    const files = ['project.yaml', 'script.yaml', 'state.json', 'timing.post-credits.json'];
    const before = await Promise.all(files.map((file) => readFile(join(projectDir, file), 'utf8')));

    const plan = await migrateSpokenText(workspace, { dryRun: true });
    expect(plan.refused).toEqual([]);
    expect(plan.rewrites).toEqual([
      { file: 'projects/neon-rain/project.yaml', count: 1 },
      { file: 'projects/neon-rain/script.yaml', count: 1, carried: ['projects/neon-rain/timing.post-credits.json', 'projects/neon-rain/state.json'] },
    ]);
    expect(await Promise.all(files.map((file) => readFile(join(projectDir, file), 'utf8')))).toEqual(before);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const exitCode = process.exitCode;
    try {
      printSpokenTextMigration(plan);
      expect(process.exitCode).toBe(exitCode);
    } finally {
      process.exitCode = exitCode;
    }

    // update --dry-run plans it the same way, without a warning.
    const runtime = await temporaryDir('coreslopper-migrate-runtime-');
    await cp(join(root, 'config', 'defaults.yaml'), join(runtime, 'config', 'defaults.yaml'));
    await cp(join(root, 'templates', 'project'), join(runtime, 'templates', 'project'), { recursive: true });
    await writeFile(join(runtime, 'package.json'), `${JSON.stringify({ name: 'coreslopper', version: '9.9.0', private: true })}\n`);
    await writeFile(join(runtime, '.mcp.json'), '{"mcpServers":{}}\n');
    const target = await temporaryDir('coreslopper-migrate-update-');
    await initWorkspace({ targetDir: target, runtimeDir: runtime, install: false, git: false });
    await cp(join(workspace, 'config'), join(target, 'config'), { recursive: true });
    await cp(projectDir, join(target, 'projects/neon-rain'), { recursive: true });
    const update = await updateWorkspace({ targetDir: target, runtimeDir: runtime, install: false, dryRun: true });
    expect(update.warnings).toEqual([]);
    expect(update.migrated).toEqual([
      'projects/neon-rain/project.yaml: would rename subtitles: de → spoken',
      'projects/neon-rain/script.yaml: would rename text_de → text (1 line); the post-credits scene stays recorded (projects/neon-rain/timing.post-credits.json, projects/neon-rain/state.json)',
    ]);
  });

  it('carries a non-UTF-8 scene renamed by hand whose comment still says text_de', async () => {
    const { workspace, projectDir } = await releasedScene();
    const latin1Scene = `# was text_de: Grüße\n${SCENE}`;
    const asRead = (text: string) => Buffer.from(text, 'latin1').toString('utf8');
    const legacyHash = hashObject(LEGACY_PARSED);
    const state = JSON.parse(await readFile(join(projectDir, 'state.json'), 'utf8'));
    expect(state.artifacts[POST_CREDITS_SCENE_ARTIFACT]).toBe(legacyHash);
    const byHand = Buffer.from(latin1Scene, 'latin1');
    await writeFile(join(projectDir, 'script.yaml'), byHand);

    const result = await migrateSpokenText(workspace);
    expect(result).toMatchObject({ refused: [] });
    expect(result.rewrites).toEqual([
      { file: 'projects/neon-rain/script.yaml', count: 0, carried: ['projects/neon-rain/timing.post-credits.json', 'projects/neon-rain/state.json'] },
    ]);
    expect(await readFile(join(projectDir, 'script.yaml'))).toEqual(byHand);
    const loaded = await loadProject(projectDir);
    expect(loaded.script).toEqual(ScriptSchema.parse(parse(asRead(latin1Scene))));
    await expect(assertRecordedScene(loaded)).resolves.toBeUndefined();
  });

  it('stays recorded when its script is not UTF-8, was refused, and the user renamed it by hand keeping the encoding', async () => {
    const { workspace, projectDir } = await releasedScene();
    const latin1Scene = SCENE.replace('Hallo? Ist da wer?', 'Grüße? Ist da wer?');
    // The hook read the Latin-1 file as the loader reads it (UTF-8 with replacement characters) and recorded that scene.
    const asRead = (text: string) => Buffer.from(text, 'latin1').toString('utf8');
    const legacy = { ...LEGACY_PARSED, scenes: [{ ...LEGACY_PARSED.scenes[0]!, lines: [{ ...LEGACY_PARSED.scenes[0]!.lines[0]!, text_de: asRead('Grüße? Ist da wer?') }, LEGACY_PARSED.scenes[0]!.lines[1]!] }] };
    const legacyHash = hashObject(legacy);
    const state = JSON.parse(await readFile(join(projectDir, 'state.json'), 'utf8'));
    state.artifacts[POST_CREDITS_SCENE_ARTIFACT] = legacyHash;
    await writeFile(join(projectDir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
    const track = JSON.parse(await readFile(join(projectDir, 'timing.post-credits.json'), 'utf8'));
    await writeFile(join(projectDir, 'timing.post-credits.json'), JSON.stringify({ ...track, meta: { ...track.meta, scene: legacyHash } }));
    await writeFile(join(projectDir, 'script.yaml'), Buffer.from(latin1Scene.replace('text:', 'text_de:'), 'latin1'));

    expect((await migrateSpokenText(workspace)).refused).toEqual([{ file: 'projects/neon-rain/script.yaml', reason: 'it is not UTF-8 text' }]);
    // Renamed by hand, still Latin-1.
    const byHand = Buffer.from(latin1Scene, 'latin1');
    await writeFile(join(projectDir, 'script.yaml'), byHand);
    const again = await migrateSpokenText(workspace);

    expect(again).toMatchObject({ refused: [] });
    expect(again.rewrites).toEqual([
      { file: 'projects/neon-rain/script.yaml', count: 0, carried: ['projects/neon-rain/timing.post-credits.json', 'projects/neon-rain/state.json'] },
    ]);
    // The script itself is never written.
    expect(await readFile(join(projectDir, 'script.yaml'))).toEqual(byHand);
    const loaded = await loadProject(projectDir);
    const scene = ScriptSchema.parse(parse(asRead(latin1Scene)));
    expect(loaded.script).toEqual(scene);
    expect(loaded.postCreditsTiming?.meta.scene).toBe(postCreditsSceneHash(scene));
    await expect(assertRecordedScene(loaded)).resolves.toBeUndefined();
    expect(await migrateSpokenText(workspace)).toMatchObject({ rewrites: [], refused: [] });
  });

  it('moves the scene record only from the old hash, with no stage reset', () => {
    const state = { kind: 'music-video', artifacts: { [POST_CREDITS_SCENE_ARTIFACT]: 'old' }, stages: { storyboard: { status: 'done' } } } as unknown as State;

    expect(carryPostCreditsScene(state, 'other', 'new')).toBe(false);
    expect(state.artifacts[POST_CREDITS_SCENE_ARTIFACT]).toBe('old');
    expect(carryPostCreditsScene(state, 'old', 'new')).toBe(true);
    expect(state.artifacts[POST_CREDITS_SCENE_ARTIFACT]).toBe('new');
    expect(state.stages).toEqual({ storyboard: { status: 'done' } });
  });

  it('leaves the records of another scene alone: an edit the hook never accepted stays unaccepted', async () => {
    const { workspace, projectDir } = await releasedScene();
    await writeFile(join(projectDir, 'script.yaml'), SCENE.replace('text:', 'text_de:').replace('Ist da wer?', 'Wer ist da?'));
    const state = await readFile(join(projectDir, 'state.json'), 'utf8');

    const result = await migrateSpokenText(workspace);
    expect(result.rewrites).toEqual([{ file: 'projects/neon-rain/script.yaml', count: 1 }]);
    expect(await readFile(join(projectDir, 'state.json'), 'utf8')).toBe(state);
    expect((await loadProject(projectDir)).script).toBeUndefined();
  });
});
