import { afterEach, describe, expect, it } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { parse, stringify } from 'yaml';
import { ProjectConfigSchema, ValidationError, buildSrt, isEnglish, loadProject, subtitleCues, validateScript, type Script } from '@coreslopper/core';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { validateProject } from '../packages/cli/src/validate.ts';

// ST-102 (ADR 0064): a script line's spoken words are `text`, in the project's language (`release.language`).

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** A workspace with the demo canon and episode, without audio or takes. */
async function demoEpisode(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-spoken-text-'));
  temporary.push(dir);
  await cp(join(root, 'projects/demo-series'), join(dir, 'projects/demo-series'), { recursive: true, filter: (source) => !source.endsWith('.wav') });
  const project = join(dir, 'projects/demo-episode');
  await cp(join(root, 'projects/demo-episode'), project, { recursive: true, filter: (source) => !source.includes(`${sep}audio${sep}`) });
  return project;
}

async function editYaml(file: string, change: (data: Record<string, any>) => void): Promise<void> {
  const data = parse(await readFile(file, 'utf8'));
  change(data);
  await writeFile(file, stringify(data));
}

/** The message and details of the ValidationError a promise rejects with. */
async function refusal(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return [(error as ValidationError).message, ...(error as ValidationError).details].join('\n');
}

/** The project's language, and the dialogue line l01 without its English translation. */
async function episodeIn(language: string | undefined, options: { dropTextEn?: boolean } = {}): Promise<string> {
  const project = await demoEpisode();
  await editYaml(join(project, 'project.yaml'), (config) => {
    if (language) config.release = { ...(config.release ?? {}), language };
  });
  if (options.dropTextEn) {
    await editYaml(join(project, 'script.yaml'), (script) => {
      delete script.scenes[0].lines[0].text_en;
    });
  }
  return project;
}

describe('the spoken text field', () => {
  it('refuses a leftover text_de in the hook and in validate, naming the migration command', async () => {
    const project = await demoEpisode();
    const file = join(project, 'script.yaml');
    await writeFile(file, (await readFile(file, 'utf8')).replace('        text: Schon wieder', '        text_de: Schon wieder'));

    expect(await refusal(validateChangedFile(file))).toMatch(/text_de was renamed to text \(ADR 0064\); run `npm run cli -- migrate-spoken-text`/);
    expect(await refusal(validateProject(project, { write: false }))).toMatch(/text_de was renamed to text.*migrate-spoken-text/);
  });

  it('refuses a leftover subtitles: de in the hook and in validate, naming the migration command', async () => {
    const project = await demoEpisode();
    const file = join(project, 'project.yaml');
    await writeFile(file, `${await readFile(file, 'utf8')}subtitles: de\n`);

    expect(await refusal(validateChangedFile(file))).toMatch(/subtitles: de was renamed to spoken \(ADR 0064\); run `npm run cli -- migrate-spoken-text`/);
    expect(await refusal(validateProject(project, { write: false }))).toMatch(/renamed to spoken.*migrate-spoken-text/);
  });

  it('accepts a dialogue line without text_en in an English project, whose English subtitles show text', async () => {
    const project = await episodeIn('en-US', { dropTextEn: true });

    await expect(validateChangedFile(join(project, 'script.yaml'))).resolves.toBe('script');
    const loaded = await loadProject(project);
    const cues = subtitleCues(loaded.script!, loaded.effectiveTiming!, 'en', loaded.config.release?.language);
    expect(cues.find((cue) => cue.id === 'l01')!.text).toBe('Schon wieder nach Mitternacht.\nNiemand ruft mehr an.');
    // Even where text_en is given, an English project's English subtitles are what is spoken.
    expect(cues.find((cue) => cue.id === 'l02')!.text).toBe('Bist du noch da?');
    expect(buildSrt(loaded.script!, loaded.effectiveTiming!, 'en')).toContain('Bist du noch da?');
  });

  it('still refuses a dialogue line without text_en in a German project', async () => {
    const project = await episodeIn('de', { dropTextEn: true });

    expect(await refusal(validateChangedFile(join(project, 'script.yaml')))).toMatch(/line "l01" \(scene "s01_office"\) needs text_en for the English subtitles/);
  });

  it('keeps today\'s rule for a project without a language: every subtitled line needs text_en', async () => {
    const project = await episodeIn(undefined, { dropTextEn: true });

    expect(await refusal(validateChangedFile(join(project, 'script.yaml')))).toMatch(/line "l01".*needs text_en/);
  });

  it('applies the TTS rule to text whatever the language', async () => {
    const script: Script = {
      version: 1,
      scenes: [{ id: 's1', set: 'office', description: 'x', lines: [{ id: 'l1', kind: 'dialogue', speaker: 'mara', text: 'It is 11:15 now.', pause_after: 0 }] }],
    };
    const canon = { characters: { version: 1 as const, characters: [] }, sets: { version: 1 as const, sets: [], props: [] } };
    expect(await refusal((async () => validateScript(script, { ...canon, language: 'en' }))())).toMatch(/line "l1".*contains 11, 15/);
  });

  it('reads English from a BCP-47 tag', () => {
    expect(['en', 'EN', 'en-US', 'en_GB'].map(isEnglish)).toEqual([true, true, true, true]);
    expect(['de', 'de-DE', 'eng', 'es', undefined].map(isEnglish)).toEqual([false, false, false, false, false]);
  });

  it('names the subtitle setting spoken, not de', () => {
    const base = {
      version: 1,
      slug: 'office-prank',
      kind: 'meme',
      title: 'Office prank',
      created: '2026-11-30T00:00:00Z',
      workflow: { version: '0.1.0' },
      budget_usd: 10,
      formats: { master: { aspect: '9:16', width: 1080, height: 1920, fps: 30 }, derivatives: [] },
    };
    expect(ProjectConfigSchema.parse({ ...base, subtitles: 'spoken' }).subtitles).toBe('spoken');
    expect(ProjectConfigSchema.safeParse({ ...base, subtitles: 'de' }).error?.issues[0]?.message).toMatch(/renamed to spoken/);
    // Any other wrong value keeps zod's own message.
    expect(ProjectConfigSchema.safeParse({ ...base, subtitles: 'fr' }).error?.issues[0]?.message).not.toMatch(/renamed/);
  });
});
