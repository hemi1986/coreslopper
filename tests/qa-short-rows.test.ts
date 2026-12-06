import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { checkReleaseAssets } from '../packages/cli/src/qa.ts';
import { shortPaths, shortRecordPath } from '../packages/cli/src/release-files.ts';
import { renderShortLearnings } from '../packages/core/src/short-learnings.ts';
import { shortLearningsPath } from '../packages/cli/src/short-learnings.ts';
import { cleanupFixtures, jpeg, uploadYaml } from './helpers/release-fixture.ts';

// ST-130: QA fails a Short whose opening is SWIPE or whose hook is missing (CMD-CheckRelease, ADR 0066).

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  await cleanupFixtures();
});

const MASTER = { width: 1920, height: 1080 };
const probe = () => ({ width: 1080, height: 1920, duration: 40 });
const NAMES = ['Z1-intro', 'Z2-chorus', 'Z3-outro'];
const hook = (line: string) => ({ line, frame0: 'A laptop burns', why_stop: 'Fire and a known sentence' });
const opening = (verdict: 'STAY' | 'SWIPE', reason = 'something happens at once') => ({
  verdict,
  sees: 'a laptop',
  stopper: 'fire',
  without_sound: true,
  first_line: 'hook',
  text_readable: 'no text',
  subject_height: 60,
  empty_or_dark: 30,
  bottom_15: 'floor',
  reason,
  near_black: [0.9, 0.4, 0.1, 0],
  frames: ['a', 'b', 'c', 'd'],
  judged_at: '2026-12-06T10:00:00.000Z',
});

interface ShortSpec {
  name: string;
  opening?: ReturnType<typeof opening>;
  startLine?: string;
  duration?: number;
  hook?: ReturnType<typeof hook>;
  lengthReason?: string;
}

/** A project folder with the given Shorts: videos, records and upload data. */
async function project(shorts: ShortSpec[], extra: { note?: string; status?: object; upload?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-qa-rows-'));
  temporary.push(root);
  const renders = join(root, 'renders');
  await mkdir(join(renders, 'shorts'), { recursive: true });
  await mkdir(join(root, 'review'), { recursive: true });
  await mkdir(join(renders, 'thumbnails'), { recursive: true });
  for (const short of shorts) {
    await writeFile(shortPaths(renders, short.name).video, '');
    await writeFile(
      shortRecordPath(renders, short.name),
      JSON.stringify({
        version: 1,
        name: short.name,
        from: 'l1',
        to: 'l2',
        start: 0,
        end: short.duration ?? 15,
        duration: short.duration ?? 15,
        fps: 30,
        ...(short.startLine ? { start_line: short.startLine } : {}),
        source: { file: 'renders/9x16.mp4', sha256: 'a'.repeat(64) },
        cut_at: '2026-12-06T09:00:00.000Z',
        loop: false,
        ...(short.opening ? { opening: short.opening } : {}),
      }),
    );
  }
  if (extra.upload !== false) {
    const base = uploadYaml();
    const entries = shorts.map((short, index) => ({
      ...base.shorts[index % base.shorts.length]!,
      name: short.name,
      ...(short.hook ? { hook: short.hook } : {}),
      ...(short.lengthReason ? { length_reason: short.lengthReason } : {}),
    }));
    await writeFile(join(root, 'review', 'upload.yaml'), stringify({ ...base, shorts: entries, ...(extra.note ? { shorts_note: extra.note } : {}) }));
  }
  if (extra.status) await writeFile(join(root, 'review', 'release-status.json'), JSON.stringify(extra.status));
  return { root, renders };
}

const good = (name: string, line: string): ShortSpec => ({ name, opening: opening('STAY'), startLine: line, hook: hook(line) });
const rows = async (paths: { root: string; renders: string; workspace?: string }) => {
  const { checks } = await checkReleaseAssets(paths, { shape: 'music-video', master: MASTER }, probe);
  const row = (name: string) => checks.find((check) => check.name === name);
  return { checks, openings: row('Short openings'), hooks: row('Short hooks'), shorts: row('Shorts') };
};

describe('QA of the Short openings and hooks', () => {
  it('Three Shorts with STAY and three different hooks pass', async () => {
    const { openings, hooks, checks } = await rows(await project([good(NAMES[0]!, 'l1'), good(NAMES[1]!, 'l2'), good(NAMES[2]!, 'l3')]));
    expect(openings).toEqual({ name: 'Short openings', result: 'PASS', evidence: '3 Shorts, all STAY' });
    expect(hooks).toEqual({ name: 'Short hooks', result: 'PASS', evidence: '3 Shorts on 3 hook lines' });
    expect(checks.map((check) => check.name).slice(0, 4)).toEqual(['Thumbnails', 'Shorts', 'Short openings', 'Short hooks']);
  });

  it('A SWIPE and a Short without an opening check fail with their texts', async () => {
    const { openings } = await rows(
      await project([
        { ...good('Z1-intro', 'l1'), opening: opening('SWIPE', 'a calm room') },
        { ...good('Z2-chorus', 'l2'), opening: undefined },
        good('Z3-outro', 'l3'),
      ]),
    );
    expect(openings).toMatchObject({ result: 'FAIL' });
    expect(openings!.evidence).toBe('Z1-intro: SWIPE – a calm room; Z2-chorus: no opening check; run short-opening');
  });

  it('A missing hook, a foreign line, a long Short and a shared line fail, each named', async () => {
    const { hooks } = await rows(
      await project([
        { ...good('A-nohook', 'l1'), hook: undefined },
        { ...good('B-foreign', 'l2'), hook: hook('l5') },
        { ...good('C-long', 'l3'), duration: 25 },
        good('D-same', 'l4'),
        good('E-same', 'l4'),
      ]),
    );
    expect(hooks).toMatchObject({ result: 'FAIL' });
    expect(hooks!.evidence).toBe(
      [
        'A-nohook: no hook in upload.yaml',
        'B-foreign: hook line l5, but the Short starts on l2',
        'C-long: 25 s is over the 20 s target; give length_reason',
        'D-same and E-same open on the same hook line l4',
      ].join('; '),
    );
  });

  it('A length_reason lets a long Short pass; no upload data warns', async () => {
    const long = { ...good('C-long', 'l3'), duration: 25, lengthReason: 'the verse needs it' };
    expect((await rows(await project([long]))).hooks).toMatchObject({ result: 'PASS' });
    const none = await rows(await project([good('Z1-intro', 'l1')], { upload: false }));
    expect(none.hooks).toEqual({ name: 'Short hooks', result: 'WARN', evidence: 'write review/upload.yaml' });
  });

  it('A release that has started makes both rows N/A', async () => {
    const status = { version: 1, items: { 'youtube-premiere': { done: true, at: '2026-12-01T18:00:00.000Z' } } };
    const { openings, hooks } = await rows(await project([{ name: 'Z1-intro' }], { status }));
    const text = 'the release has started; the Shorts stay as posted';
    expect(openings).toEqual({ name: 'Short openings', result: 'N/A', evidence: text });
    expect(hooks).toEqual({ name: 'Short hooks', result: 'N/A', evidence: text });
  });

  it('Without Shorts both rows are N/A', async () => {
    const { openings, hooks } = await rows(await project([]));
    expect(openings).toMatchObject({ result: 'N/A', evidence: 'no Shorts yet' });
    expect(hooks).toMatchObject({ result: 'N/A', evidence: 'no Shorts yet' });
  });

  it('A shorts_note joins the warning for fewer than three Shorts', async () => {
    const note = 'no third opener in the storyboard';
    const { shorts } = await rows(await project([good('Z1-intro', 'l1'), good('Z2-chorus', 'l2')], { note }));
    expect(shorts).toEqual({ name: 'Shorts', result: 'WARN', evidence: `2 of 3 in renders/shorts/: ${note}` });
    const plain = await rows(await project([good('Z1-intro', 'l1'), good('Z2-chorus', 'l2')]));
    expect(plain.shorts!.evidence).toBe('2 of 3 in renders/shorts/; run short');
  });

  it('A short episode and a vertical version keep N/A in every Short row', async () => {
    const paths = await project([]);
    await writeFile(join(paths.root, 'renders', 'cover-1080x1920.jpg'), jpeg(1080, 1920));
    const names = ['Shorts', 'Short openings', 'Short hooks', 'Short thumbnails'];
    for (const release of [
      { shape: 'short-episode', master: { width: 1080, height: 1920 } },
      { shape: 'episode', master: MASTER, shorts: 'vertical-version' },
    ] as const) {
      const { checks } = await checkReleaseAssets(paths, release, probe);
      expect(names.map((name) => checks.find((check) => check.name === name)?.result)).toEqual(['N/A', 'N/A', 'N/A', 'N/A']);
    }
  });

  describe('with the Short learnings', () => {
    const measured = {
      projectSlug: 'older',
      projectTitle: 'Older',
      name: 'Z1-old',
      measurements: [{ platform: 'youtube' as const, point: '7d' as const, hours: 168, numbers: { views: 400, viewed: 38.9 } }],
    };
    /** A workspace folder whose `learnings/shorts.md` lists the given Shorts. */
    async function workspace(shorts: (typeof measured)[]) {
      const dir = await mkdtemp(join(tmpdir(), 'coreslopper-qa-learnings-'));
      temporary.push(dir);
      await mkdir(join(dir, 'learnings'), { recursive: true });
      await writeFile(shortLearningsPath(dir), renderShortLearnings(shorts));
      return dir;
    }
    const withApplies = (line: string) => ({ ...hook(line), applies: 'older/Z1-old: viewed 38.9 % at 7 d' });

    it('A hook without applies warns when the learnings list a measured Short', async () => {
      const paths = await project([good('Z1-intro', 'l1'), { ...good('Z2-chorus', 'l2'), hook: withApplies('l2') }, good('Z3-outro', 'l3')]);
      const { hooks } = await rows({ ...paths, workspace: await workspace([measured]) });
      expect(hooks).toEqual({
        name: 'Short hooks',
        result: 'WARN',
        evidence: 'Z1-intro: name the past result it applies (hook.applies); Z3-outro: name the past result it applies (hook.applies)',
      });
    });

    it('Every hook with applies passes, and a FAIL for another reason stays a FAIL', async () => {
      const applied = await project([1, 2, 3].map((n) => ({ ...good(NAMES[n - 1]!, `l${n}`), hook: withApplies(`l${n}`) })));
      const learnings = await workspace([measured]);
      expect((await rows({ ...applied, workspace: learnings })).hooks).toMatchObject({ result: 'PASS' });
      const failing = await project([{ ...good('Z1-intro', 'l1'), hook: undefined }, good('Z2-chorus', 'l2')]);
      const { hooks } = await rows({ ...failing, workspace: learnings });
      expect(hooks).toEqual({ name: 'Short hooks', result: 'FAIL', evidence: 'Z1-intro: no hook in upload.yaml' });
    });

    it('Without a measured Short, an empty file or no file nothing is asked', async () => {
      const paths = await project([good('Z1-intro', 'l1'), good('Z2-chorus', 'l2'), good('Z3-outro', 'l3')]);
      const empty = await workspace([]);
      const missing = await mkdtemp(join(tmpdir(), 'coreslopper-qa-nolearnings-'));
      temporary.push(missing);
      for (const dir of [empty, missing, undefined]) {
        expect((await rows({ ...paths, workspace: dir })).hooks).toMatchObject({ result: 'PASS', evidence: '3 Shorts on 3 hook lines' });
      }
    });
  });
});
