import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ProjectConfigSchema, renderShortLearnings } from '../packages/core/src/index.ts';
import { buildShortLearnings, shortLearningsPath, writeShortLearnings } from '../packages/cli/src/short-learnings.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const entry = (numbers: Record<string, number>, hours = 49) => ({ numbers, entered_at: '2027-01-10T18:10:00.000Z', by: 'user', hours_after_post: hours });

interface ShortSpec {
  name: string;
  /** The calendar time of its YouTube post. */
  at: string;
  measurements?: Record<string, Record<string, unknown>>;
  note?: string;
  /** The upload entry; absent writes none. */
  upload?: Record<string, unknown>;
  /** The Short record's cut fields; absent writes no record. */
  record?: { duration: number; loop: boolean; opener?: string };
  opening?: boolean;
}

const sha = 'a'.repeat(64);
const shortRecord = (spec: ShortSpec) => ({
  version: 1,
  name: spec.name,
  from: 'line:l1',
  to: 'line:l3',
  start: 1,
  end: 1 + spec.record!.duration,
  duration: spec.record!.duration,
  fps: 30,
  start_line: 'l1',
  ...(spec.record!.opener ? { opener: spec.record!.opener } : {}),
  source: { file: 'renders/9x16.mp4', sha256: sha },
  cut_at: '2027-01-01T10:00:00.000Z',
  loop: spec.record!.loop,
  ...(spec.record!.loop ? { bars: 4 } : {}),
  ...(spec.opening
    ? {
        opening: {
          verdict: 'STAY',
          sees: 'A laptop on fire',
          stopper: 'Fire on a desk',
          without_sound: true,
          first_line: 'hook',
          text_readable: 'yes',
          subject_height: 60,
          empty_or_dark: 5,
          bottom_15: 'clear',
          reason: 'A stranger stops for fire',
          near_black: [0, 0, 0, 0],
          frames: ['f0.jpg', 'f1.jpg', 'f2.jpg', 'f3.jpg'],
          judged_at: '2027-01-01T10:05:00.000Z',
        },
      }
    : {}),
});

/** A workspace with one project per entry: `projects/<slug>/` with the records a measured Short has. */
async function workspace(projects: { slug: string; title: string; shorts: ShortSpec[]; upload?: boolean }[]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-learnings-'));
  temporary.push(root);
  for (const project of projects) {
    const dir = join(root, 'projects', project.slug);
    await mkdir(join(dir, 'review'), { recursive: true });
    await mkdir(join(dir, 'renders', 'shorts'), { recursive: true });
    const config = ProjectConfigSchema.parse({
      version: 1,
      slug: project.slug,
      title: project.title,
      created: '2026-11-22T00:00:00Z',
      workflow: { version: '0.1.0' },
      budget_usd: 10,
      formats: { master: { aspect: '16:9', width: 1920, height: 1080, fps: 30 } },
    });
    await writeFile(join(dir, 'project.yaml'), stringify(config));
    await writeFile(
      join(dir, 'timing.json'),
      await readFile(join(process.cwd(), 'projects', 'demo', 'timing.json')),
    );
    await writeFile(
      join(dir, 'review', 'calendar.yaml'),
      stringify({
        version: 1,
        project: project.slug,
        title: project.title,
        release_date: '2027-01-08',
        proposed: false,
        timezone: 'Europe/Berlin',
        events: project.shorts.map((short) => ({ id: `short:${short.name}:youtube`, at: short.at, platform: 'shorts', step: 'short', item: short.name })),
      }),
    );
    const measurements = Object.fromEntries(project.shorts.flatMap((short) => (short.measurements ? Object.entries(short.measurements) : [])));
    const notes = Object.fromEntries(project.shorts.flatMap((short) => (short.note ? [[short.name, short.note]] : [])));
    await writeFile(join(dir, 'review', 'short-measurements.json'), JSON.stringify({ version: 1, measurements, notes }));
    const uploads = project.shorts.filter((short) => short.upload).map((short) => ({ name: short.name, file: `renders/shorts/${short.name}-9x16.mp4`, title: 't', description: 'd', ...short.upload }));
    if (uploads.length > 0) await writeFile(join(dir, 'review', 'upload.yaml'), stringify({ version: 1, language: 'en', main: { file: 'renders/16x9.mp4', title: 'm', description: 'd' }, shorts: uploads }));
    for (const short of project.shorts) {
      if (short.record) await writeFile(join(dir, 'renders', 'shorts', `${short.name}.short.json`), JSON.stringify(shortRecord(short)));
    }
  }
  return root;
}

const hook = { line: 'l2', frame0: 'A laptop burns on a desk, the title line in white capitals', why_stop: 'Fire and a sentence every developer has said', applies: 'neon/Z1: viewed 38.9 % at 7 d' };

const NEON = {
  slug: 'neon-rain',
  title: 'Neon Rain',
  shorts: [
    {
      name: 'Z1-works',
      at: '2027-01-08T18:00:00+01:00',
      measurements: {
        'short:Z1-works:youtube': {
          '48h': entry({ views: 748, viewed: 38.9, average_viewed: 26.5, engaged_views: 512, steepest_drop: 4 }),
          '7d': entry({ views: 1204, viewed: 41.2, average_viewed: 30 }, 170),
        },
        'short:Z1-works:tiktok': { '48h': entry({ views: 2500, average_watch_time: 6.5, watched_full: 12 }, 50) },
        'short:Z1-works:instagram': { '48h': entry({ views: 300, skip_rate: 61 }, 48) },
      },
      note: 'The fire frame holds.\nThe calm frame does not.',
      upload: { hook, variant_of: 'Z0-works' },
      record: { duration: 14.2, loop: true, opener: 'shot-007' },
      opening: true,
    },
    { name: 'Z2-unmeasured', at: '2027-01-09T18:00:00+01:00', record: { duration: 12, loop: false } },
  ] satisfies ShortSpec[],
};
const OLDER = {
  slug: 'city-lights',
  title: 'City Lights',
  shorts: [{ name: 'Z1-intro', at: '2026-12-20T18:00:00+01:00', measurements: { 'short:Z1-intro:youtube': { '48h': entry({ views: 90, viewed: 20, average_viewed: 15 }) } } }] satisfies ShortSpec[],
};

describe('the Short learnings file', () => {
  it('ST-140: A Short is listed with its hook line, frame-0 sentence, length and numbers', async () => {
    const root = await workspace([NEON]);
    const { text } = await buildShortLearnings(root);
    const section = text.slice(text.indexOf('## Neon Rain – Z1-works'));
    expect(section).toContain('- Project: neon-rain');
    expect(section).toContain('- Posted: 2027-01-08');
    expect(section).toContain('- Length: 14.2 s');
    expect(section).toContain('- Loop cut: yes');
    expect(section).toContain('- Variant of: Z0-works');
    expect(section).toContain('- Short opener: shot-007');
    expect(section).toContain('- Hook line: City lights are calling');
    expect(section).toContain('- Frame 0: A laptop burns on a desk, the title line in white capitals');
    expect(section).toContain('- Why a stranger stops: Fire and a sentence every developer has said');
    expect(section).toContain('- Applied result: neon/Z1: viewed 38.9 % at 7 d');
    expect(section).toContain('- Opening stopper: Fire on a desk');
    expect(section).toContain('- Opening first line: hook');
    // YouTube shows the swiped-away share and the engaged views beside the views
    expect(section).toContain('| YouTube | 48h | 49 | 748 views (512 engaged), swiped away 61.1 %, viewed 38.9 %, average viewed 26.5 %, steepest drop at 4 s |');
    expect(section).toContain('| YouTube | 7d | 170 | 1204 views, swiped away 58.8 %, viewed 41.2 %, average viewed 30 % |');
    expect(section).toContain('| TikTok | 48h | 50 | 2500 views, average watch time 6.5 s, watched full 12 % |');
    expect(section).toContain('| Instagram | 48h | 48 | 300 views, skip rate 61 % |');
    expect(section).toContain('> The fire frame holds.\n> The calm frame does not.');
    // the paragraph at the top
    expect(text.startsWith('# Short learnings\n\nThis file is generated')).toBe(true);
    expect(text).toContain('A single result is a hint, not a rule');
    expect(text).toContain('compare by engaged views');
  });

  it('ST-140: Two projects are listed newest post first and a Short without a measurement is left out', async () => {
    const root = await workspace([OLDER, NEON]);
    const { text, shorts } = await buildShortLearnings(root);
    expect(shorts).toBe(2);
    const headings = text.split('\n').filter((line) => line.startsWith('## '));
    expect(headings).toEqual(['## Neon Rain – Z1-works', '## City Lights – Z1-intro']);
    expect(text).not.toContain('Z2-unmeasured');
  });

  it('ST-140: short-learnings on unchanged records writes the same bytes', async () => {
    const root = await workspace([OLDER, NEON]);
    const first = await writeShortLearnings(root);
    const bytes = await readFile(first.path, 'utf8');
    const second = await writeShortLearnings(root);
    expect(second).toEqual(first);
    expect(await readFile(shortLearningsPath(root), 'utf8')).toBe(bytes);
    expect(bytes).toBe((await buildShortLearnings(root)).text);
  });

  it('ST-140: A Short without upload data or without a Short record is listed with – in the missing places', async () => {
    const root = await workspace([OLDER]);
    const { text } = await buildShortLearnings(root);
    const section = text.slice(text.indexOf('## City Lights – Z1-intro'));
    for (const line of ['- Length: –', '- Loop cut: –', '- Variant of: –', '- Short opener: –', '- Hook line: –', '- Frame 0: –', '- Why a stranger stops: –', '- Applied result: –', '- Opening stopper: –', '- Opening first line: –', 'Note: –']) {
      expect(section, line).toContain(line);
    }
    expect(section).toContain('- Posted: 2026-12-20');
    expect(section).toContain('| YouTube | 48h | 49 | 90 views, swiped away 80 %, viewed 20 %, average viewed 15 % |');
  });

  it('ST-140: A Short that starts on no Short opener says none, and a hook line the timing lacks reads –', async () => {
    const root = await workspace([
      { slug: 'plain', title: 'Plain', shorts: [{ name: 'Z1-x', at: '2027-02-01T18:00:00+01:00', measurements: { 'short:Z1-x:youtube': { '7d': entry({ views: 5, viewed: 50, average_viewed: 40 }, 170) } }, upload: { hook: { ...hook, line: 'l99' } }, record: { duration: 10, loop: false } }] },
    ]);
    const { text } = await buildShortLearnings(root);
    expect(text).toContain('- Short opener: none');
    expect(text).toContain('- Loop cut: no');
    expect(text).toContain('- Variant of: none');
    expect(text).toContain('- Hook line: –');
    expect(text).toContain('- Frame 0: A laptop burns');
  });

  it('ST-140: With no measured Short the file says so', async () => {
    const root = await workspace([{ slug: 'quiet', title: 'Quiet', shorts: [{ name: 'Z1-a', at: '2027-02-01T18:00:00+01:00' }] }]);
    const result = await writeShortLearnings(root);
    expect(result.shorts).toBe(0);
    expect(await readFile(result.path, 'utf8')).toContain('No measured Short yet.');
    // a workspace with no projects folder at all
    const empty = await mkdtemp(join(tmpdir(), 'coreslopper-learnings-empty-'));
    temporary.push(empty);
    expect(await readFile((await writeShortLearnings(empty)).path, 'utf8')).toContain('No measured Short yet.');
  });

  it('ST-140: A project whose numbers file does not read is named and left out, the others are written', async () => {
    const root = await workspace([OLDER, NEON]);
    await writeFile(join(root, 'projects', 'city-lights', 'review', 'short-measurements.json'), '{ not json');
    const { text, shorts, skipped } = await buildShortLearnings(root);
    expect(shorts).toBe(1);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toContain('city-lights');
    expect(text).toContain('## Neon Rain – Z1-works');
  });

  it('ST-140: The order does not depend on the order the Shorts come in', () => {
    const short = (name: string, at: string | undefined) => ({ projectSlug: 'p', projectTitle: 'P', name, ...(at ? { postedAt: at } : {}), measurements: [{ platform: 'tiktok' as const, point: '48h' as const, hours: 48, numbers: { views: 1 } }] });
    const shorts = [short('c-no-post', undefined), short('a', '2027-01-01T10:00:00+01:00'), short('b', '2027-03-01T10:00:00+01:00')];
    const names = (text: string) => text.split('\n').filter((line) => line.startsWith('## '));
    expect(names(renderShortLearnings(shorts))).toEqual(['## P – b', '## P – a', '## P – c-no-post']);
    expect(renderShortLearnings([...shorts].reverse())).toBe(renderShortLearnings(shorts));
  });
});
