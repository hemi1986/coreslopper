import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { ScriptSchema, readYamlFile } from '@coreslopper/core';
import { migrateSpokenText, renameSpokenText, renameSubtitleSetting } from '../packages/cli/src/migrate-spoken-text.ts';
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
      { file: 'projects/office-prank/script.yaml', count: 2 },
      { file: 'projects/office-prank/project.yaml', count: 1 },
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
