import { afterEach, describe, expect, it } from 'vitest';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { checkReleaseAssets } from '../packages/cli/src/qa.ts';
import { shortPaths, shortRecordPath } from '../packages/cli/src/release-files.ts';
import { calendarInput } from '../packages/cli/src/release-calendar.ts';
import { ReleaseScheduleSchema, UploadDataSchema, buildCalendar, eventDay, renderShortLearnings } from '../packages/core/src/index.ts';
import { cleanupFixtures, fixture, jpeg, uploadYaml } from './helpers/release-fixture.ts';

// ST-143: QA and the release skill handle a Short variant (ADR 0066, HS-277).
// The demo timing: l1 0.5-1.6 s, l2 2.5-4.6 s, l3 5.5-7.2 s.

afterEach(cleanupFixtures);

const MASTER = { width: 1920, height: 1080 };
const probe = () => ({ width: 1080, height: 1920, duration: 15 });
const opening = {
  verdict: 'STAY',
  sees: 'a laptop',
  stopper: 'fire',
  without_sound: true,
  first_line: 'hook',
  text_readable: 'no text',
  subject_height: 60,
  empty_or_dark: 30,
  bottom_15: 'floor',
  reason: 'something happens at once',
  near_black: [0.9, 0.4, 0.1, 0],
  frames: ['a', 'b', 'c', 'd'],
  judged_at: '2026-12-06T10:00:00.000Z',
};

/** Where a Short's cut starts and ends, and the line its start sits on. */
interface Cut {
  start: number;
  end: number;
  startLine?: string;
}

const ORIGINALS: Record<string, Cut & { hook: string }> = {
  'Z1-intro': { start: 0.5, end: 8, startLine: 'l1', hook: 'l1' },
  'Z2-chorus': { start: 2.5, end: 9, startLine: 'l2', hook: 'l2' },
  'Z3-outro': { start: 5.5, end: 10, startLine: 'l3', hook: 'l3' },
};

/** A project with three Shorts and the variant `Z4-chorus-b` of Z2; `variant` says how it is cut and which hook line it names. */
async function release(variant: (Cut & { hook: string }) | undefined, options: { without?: string; noCut?: boolean; chorusLine?: string } = {}) {
  const dir = await fixture();
  const renders = join(dir, 'renders');
  const base = uploadYaml();
  const shorts = base.shorts.map((short) => ({ ...short, hook: { line: short.name === 'Z2-chorus' && options.chorusLine ? options.chorusLine : ORIGINALS[short.name]!.hook, frame0: 'A laptop burns', why_stop: 'Fire and a known sentence' } }));
  const cuts: Record<string, Cut> = { ...ORIGINALS };
  // `chorusLine` puts the original and its variant on a line the timing does not hold.
  if (options.chorusLine) cuts['Z2-chorus'] = { ...ORIGINALS['Z2-chorus']!, startLine: options.chorusLine };
  if (variant) {
    const name = 'Z4-chorus-b';
    shorts.push({ ...base.shorts[1]!, name, file: `renders/shorts/${name}-9x16.mp4`, thumbnail: `renders/shorts/${name}-thumb.jpg`, hook: { line: variant.hook, frame0: 'A laptop burns', why_stop: 'Fire, a word later' }, variant_of: 'Z2-chorus' } as (typeof shorts)[number]);
    cuts[name] = variant;
    await writeFile(shortPaths(renders, name).video, 'short');
    await writeFile(shortPaths(renders, name).thumbnail, jpeg(1080, 1920));
  }
  if (options.without) {
    await rm(shortPaths(renders, options.without).video);
    delete cuts[options.without];
  }
  for (const [name, cut] of Object.entries(cuts)) {
    if (options.noCut && name === 'Z4-chorus-b') {
      await writeFile(shortRecordPath(renders, name), JSON.stringify({ version: 1, name, opening }));
      continue;
    }
    await writeFile(
      shortRecordPath(renders, name),
      JSON.stringify({
        version: 1,
        name,
        from: 'l1',
        to: 'l2',
        start: cut.start,
        end: cut.end,
        duration: 15,
        fps: 30,
        ...(cut.startLine ? { start_line: cut.startLine } : {}),
        source: { file: 'renders/9x16.mp4', sha256: 'a'.repeat(64) },
        cut_at: '2026-12-06T09:00:00.000Z',
        loop: false,
        opening,
      }),
    );
  }
  await writeFile(join(dir, 'review', 'upload.yaml'), stringify({ ...base, shorts }));
  const { checks } = await checkReleaseAssets({ root: dir, renders }, { shape: 'music-video', master: MASTER }, probe);
  return { hooks: checks.find((check) => check.name === 'Short hooks')!, shorts: checks.find((check) => check.name === 'Shorts')!, openings: checks.find((check) => check.name === 'Short openings')! };
}

describe('QA of a Short variant (ST-143)', () => {
  it('a variant that starts a line before its original passes; the rows name it apart', async () => {
    const { hooks, shorts, openings } = await release({ start: 0.5, end: 6, startLine: 'l1', hook: 'l2' });
    expect(hooks).toEqual({ name: 'Short hooks', result: 'PASS', evidence: '3 Shorts and 1 variant on 3 hook lines' });
    expect(shorts).toEqual({ name: 'Shorts', result: 'PASS', evidence: '3 Shorts and 1 variant, 9:16, at most 60 s' });
    expect(openings).toEqual({ name: 'Short openings', result: 'PASS', evidence: '3 Shorts and 1 variant, all STAY' });
  });

  it('a variant that starts a word into its original line passes', async () => {
    const { hooks } = await release({ start: 3.2, end: 9, startLine: 'l2', hook: 'l2' });
    expect(hooks).toMatchObject({ result: 'PASS' });
  });

  it('a variant on another hook line fails', async () => {
    const { hooks } = await release({ start: 0.5, end: 11, startLine: 'l1', hook: 'l5' });
    expect(hooks).toMatchObject({ result: 'FAIL', evidence: 'Z4-chorus-b: a variant of Z2-chorus must share its hook line' });
  });

  it('a variant whose window misses its hook line fails', async () => {
    const { hooks } = await release({ start: 5.5, end: 9, startLine: 'l3', hook: 'l2' });
    expect(hooks).toMatchObject({ result: 'FAIL', evidence: 'Z4-chorus-b: the hook line l2 is not in its window' });
  });

  it('a variant that starts where its original starts fails, also one frame off', async () => {
    for (const start of [2.5, 2.5 + 1 / 30]) {
      const { hooks } = await release({ start, end: 9, startLine: 'l2', hook: 'l2' });
      expect(hooks).toMatchObject({ result: 'FAIL', evidence: 'Z4-chorus-b starts where Z2-chorus starts' });
    }
  });

  it('a variant whose hook line the timing lacks, or whose record has no cut, warns instead of passing unseen', async () => {
    const lacking = await release({ start: 0.5, end: 6, startLine: 'l1', hook: 'l9' }, { chorusLine: 'l9' });
    expect(lacking.hooks).toEqual({ name: 'Short hooks', result: 'WARN', evidence: 'Z4-chorus-b: hook line l9 not in the timing; window not checked' });
    const cutless = await release({ start: 0.5, end: 6, startLine: 'l1', hook: 'l2' }, { noCut: true });
    expect(cutless.hooks).toEqual({ name: 'Short hooks', result: 'WARN', evidence: 'Z4-chorus-b: no cut in its Short record; window and start not checked' });
  });

  it('two Shorts on one hook line still fail when neither is a variant of the other', async () => {
    const dir = await fixture();
    const base = uploadYaml();
    const shorts = base.shorts.map((short, index) => ({ ...short, hook: { line: index === 2 ? 'l2' : ORIGINALS[short.name]!.hook, frame0: 'f', why_stop: 'w' } }));
    await writeFile(join(dir, 'review', 'upload.yaml'), stringify({ ...base, shorts }));
    for (const [name, cut] of Object.entries(ORIGINALS)) {
      await writeFile(
        shortRecordPath(join(dir, 'renders'), name),
        JSON.stringify({ version: 1, name, from: 'l1', to: 'l2', start: cut.start, end: cut.end, duration: 15, fps: 30, start_line: name === 'Z3-outro' ? 'l2' : cut.startLine, source: { file: 'renders/9x16.mp4', sha256: 'a'.repeat(64) }, cut_at: '2026-12-06T09:00:00.000Z', loop: false, opening }),
      );
    }
    const { checks } = await checkReleaseAssets({ root: dir, renders: join(dir, 'renders') }, { shape: 'music-video', master: MASTER }, probe);
    expect(checks.find((check) => check.name === 'Short hooks')).toMatchObject({ result: 'FAIL', evidence: 'Z2-chorus and Z3-outro open on the same hook line l2' });
  });

  it('two Shorts and one variant are 2 of 3', async () => {
    const { shorts } = await release({ start: 0.5, end: 6, startLine: 'l1', hook: 'l2' }, { without: 'Z3-outro' });
    expect(shorts).toEqual({ name: 'Shorts', result: 'WARN', evidence: '2 of 3 in renders/shorts/; run short' });
  });
});

describe('the calendar and the learnings of a Short variant (ST-143)', () => {
  it('a variant listed after its original gets a later slot day, whatever the names sort like', () => {
    const upload = UploadDataSchema.parse({
      ...uploadYaml(),
      shorts: [
        ...uploadYaml().shorts,
        { ...uploadYaml().shorts[1]!, name: 'A0-chorus-b', variant_of: 'Z2-chorus' },
      ],
    });
    // The file names sort the variant first; the plan puts it after the three Shorts.
    const input = calendarInput({
      slug: 'alpha',
      title: 'alpha',
      kind: 'music-video',
      shape: 'music-video',
      data: upload,
      shorts: ['A0-chorus-b', 'Z1-intro', 'Z2-chorus', 'Z3-outro'],
    });
    const calendar = buildCalendar(input, { schedule: ReleaseScheduleSchema.parse({ version: 1 }), now: new Date('2026-11-21T09:00:00Z'), others: [] });
    const day = (name: string) => eventDay(calendar.events.find((event) => event.id === `short:${name}:youtube`)!);
    expect(day('A0-chorus-b') > day('Z2-chorus')).toBe(true);
    expect(day('A0-chorus-b') > day('Z3-outro')).toBe(true);
  });

  it("the learnings name the Short a variant varies", () => {
    const text = renderShortLearnings([
      { projectSlug: 'neon', projectTitle: 'Neon', name: 'Z4-chorus-b', variantOf: 'Z2-chorus', measurements: [{ platform: 'youtube', point: '7d', hours: 168, numbers: { views: 400, viewed: 38.9 } }] },
    ]);
    expect(text).toContain('- Variant of: Z2-chorus');
  });
});
