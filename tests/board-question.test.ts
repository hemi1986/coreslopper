import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { ask, type AskDeps } from '../packages/cli/src/ask.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const NOW = new Date('2026-12-13T10:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

/** The workspace of the current test, whose projects/ ask resolves against. */
let workspace = '';

/** A workspace with the project demo-song and its three stills of shot 12. */
function demoSong(): { root: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-ask-'));
  temporary.push(root);
  workspace = root;
  const project = join(root, 'projects', 'demo-song');
  mkdirSync(join(project, 'assets', 'shots', 's012'), { recursive: true });
  writeFileSync(join(project, 'project.yaml'), 'slug: demo-song\n');
  for (const still of ['a', 'b', 'c']) writeFileSync(join(project, 'assets', 'shots', 's012', `${still}.png`), still);
  return { root, project };
}

type Component = Record<string, unknown>;
/** A surface with a candidate picker over the given stills of shot 12 and the action "use". */
function stillPicker(stills: string[], extra: Component[] = []): unknown[] {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's012-still',
        catalogId: SURFACE_CATALOG_ID,
        components: [
          { id: 'root', component: 'Column', children: ['picker', ...extra.map((component) => component.id as string), 'use'] },
          {
            id: 'picker',
            component: 'CandidatePicker',
            candidates: stills.map((still) => ({ id: still, label: `Still ${still}`, file: `assets/shots/s012/${still}.png` })),
            value: { '@path': '/candidate' },
          },
          ...extra,
          { id: 'use', component: 'Button', child: 'use-label', action: { event: { name: 'use', context: { candidate: { '@path': '/candidate' } } } } },
          { id: 'use-label', component: 'Text', text: 'Use this still' },
        ],
        dataModel: { candidate: '' },
      },
    },
  ];
}

/** Write a surface file beside the workspace and return its path. */
function surfaceFile(root: string, surface: unknown, name = 'surface.json'): string {
  const path = join(root, name);
  writeFileSync(path, typeof surface === 'string' ? surface : JSON.stringify(surface));
  return path;
}

/**
 * A clock that moves only while ask sleeps, starting at NOW. `at(seconds, run)` runs `run` once the clock has reached
 * NOW plus that many seconds – the user's click on the board while ask waits.
 */
function virtualClock() {
  let time = NOW.getTime();
  const events: { at: number; run: () => void }[] = [];
  const sleeps: number[] = [];
  return {
    now: () => new Date(time),
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time += ms;
      for (const event of events.filter((candidate) => candidate.at <= time)) {
        events.splice(events.indexOf(event), 1);
        event.run();
      }
    },
    at: (seconds: number, run: () => void) => events.push({ at: NOW.getTime() + seconds * 1000, run }),
    /** Seconds since NOW. */
    seconds: () => (time - NOW.getTime()) / 1000,
    sleeps,
  };
}

/** Run ask on a virtual clock, with no board, and collected output; `printedAt` holds the clock's seconds of each line. */
async function runAsk(options: Parameters<typeof ask>[0], deps: Partial<AskDeps> = {}, clock = virtualClock()) {
  const out: string[] = [];
  const printedAt: number[] = [];
  const err: string[] = [];
  const code = await ask(options, {
    now: clock.now,
    sleep: clock.sleep,
    env: {},
    root: workspace,
    boardRunning: async () => false,
    out: (line) => {
      out.push(line);
      printedAt.push(clock.seconds());
    },
    err: (line) => err.push(line),
    ...deps,
  });
  return { code, out, err, printedAt };
}

const questionFile = (project: string, key = 's012-still') => join(project, 'review', 'questions', `${key}.json`);
const readQuestion = (project: string, key = 's012-still') => JSON.parse(readFileSync(questionFile(project, key), 'utf8')) as Record<string, any>;
const questionKeys = (project: string) =>
  existsSync(join(project, 'review', 'questions'))
    ? readdirSync(join(project, 'review', 'questions')).filter((name) => name.endsWith('.json'))
    : [];

describe('ask (CMD-AskBoardQuestion)', () => {
  it('ST-160: An agent asks which of three stills to keep', async () => {
    const { root, project } = demoSong();
    const surface = stillPicker(['a', 'b', 'c']);
    const { code, out, err } = await runAsk({
      dir: project,
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: surfaceFile(root, surface),
      wait: '0',
    });

    expect(err).toEqual([]);
    expect(code).toBe(0);
    const question = readQuestion(project);
    expect(question).toMatchObject({
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface,
      asked_at: NOW.toISOString(),
      asked_by: 'terminal',
      status: 'open',
    });
    expect(out).toHaveLength(1);
    expect(JSON.parse(out[0]!)).toEqual({
      status: 'open',
      key: 's012-still',
      waited_seconds: 0,
      address: 'http://127.0.0.1:4848/#/p/demo-song',
      board: 'not running – start it with npm run cli -- board',
    });
  });

  it('ST-160: A surface with two faults is refused and both are named', async () => {
    const { root, project } = demoSong();
    const surface = stillPicker(['a', 'b', 'c'], [
      { id: 'tabs', component: 'Tabs', tabs: [] },
      { id: 'image', component: 'Image', url: 'state.json' },
    ]);
    const { code, out, err } = await runAsk({
      dir: project,
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: surfaceFile(root, surface),
      wait: '0',
    });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err.filter((line) => line.startsWith('/0/createSurface/components/2/component: '))).toHaveLength(1);
    expect(err.filter((line) => line.startsWith('/0/createSurface/components/3/url: '))).toHaveLength(1);
    expect(err.every((line) => /^(\/[^ ]*)?: \S/.test(line))).toBe(true);
    expect(questionKeys(project)).toEqual([]);
  });

  it('ST-160: Asking an open question with another surface replaces it', async () => {
    const { root, project } = demoSong();
    mkdirSync(join(project, 'review', 'questions'), { recursive: true });
    writeFileSync(
      questionFile(project),
      JSON.stringify({
        key: 's012-still',
        title: 'Shot 12: which still?',
        surface: stillPicker(['a', 'b', 'c']),
        asked_at: minutesAgo(20),
        asked_by: 'terminal',
        status: 'open',
      }),
    );
    const two = stillPicker(['a', 'c']);
    const { code, out } = await runAsk({
      dir: project,
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: surfaceFile(root, two),
      wait: '0',
    });

    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toMatchObject({ status: 'open', key: 's012-still' });
    const question = readQuestion(project);
    expect(question.status).toBe('open');
    expect(question.surface).toEqual(two);
    expect(question.surface[0].createSurface.components[1].candidates.map((candidate: { id: string }) => candidate.id)).toEqual(['a', 'c']);
    expect(question.asked_at).toBe(NOW.toISOString());
    expect(questionKeys(project)).toEqual(['s012-still.json']);
  });

  it('ST-160: Asking an answered question returns its answer and asks nothing', async () => {
    const { root, project } = demoSong();
    mkdirSync(join(project, 'review', 'questions'), { recursive: true });
    const answered = {
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: stillPicker(['a', 'b', 'c']),
      asked_at: minutesAgo(20),
      asked_by: 'terminal',
      status: 'answered',
      answer: { action: 'use', context: { candidate: 'b' }, data: { candidate: 'b' } },
      answered_at: minutesAgo(5),
    };
    writeFileSync(questionFile(project), JSON.stringify(answered));
    const { code, out } = await runAsk({
      dir: project,
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: surfaceFile(root, stillPicker(['a', 'c'])),
      wait: '0',
    });

    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toMatchObject({ status: 'answered', action: 'use', context: { candidate: 'b' } });
    // Unchanged but for its delivery (ST-161).
    expect(readQuestion(project)).toEqual({ ...answered, delivered_at: NOW.toISOString(), delivered_to: 'ask' });
  });
});

describe('ask – input and asking again', () => {
  const asked = (project: string, surface: string, extra: Partial<Parameters<typeof ask>[0]> = {}) =>
    runAsk({ dir: project, key: 's012-still', title: 'Shot 12: which still?', surface, wait: '0', ...extra });

  it.each([
    [{ key: 'S012' }, '--key takes lowercase letters, digits and hyphens, at most 64 characters.'],
    [{ key: '-s012' }, '--key takes lowercase letters, digits and hyphens, at most 64 characters.'],
    [{ key: 'a'.repeat(65) }, '--key takes lowercase letters, digits and hyphens, at most 64 characters.'],
    [{ title: '   ' }, '--title takes 1 to 120 characters.'],
    [{ title: 'x'.repeat(121) }, '--title takes 1 to 120 characters.'],
    [{ wait: '541' }, '--wait takes whole seconds from 0 to 540.'],
    [{ wait: '1.5' }, '--wait takes whole seconds from 0 to 540.'],
    [{ wait: '-1' }, '--wait takes whole seconds from 0 to 540.'],
  ])('refuses %j and writes nothing', async (extra, message) => {
    const { root, project } = demoSong();
    const { code, out, err } = await asked(project, surfaceFile(root, stillPicker(['a', 'b'])), extra);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([message]);
    expect(questionKeys(project)).toEqual([]);
  });

  it('takes a key of 64 characters and a title of 120 after trimming', async () => {
    const { root, project } = demoSong();
    const key = `a${'-'.repeat(62)}z`;
    const { code } = await asked(project, surfaceFile(root, stillPicker(['a', 'b'])), { key, title: `  ${'x'.repeat(120)}  ` });
    expect(code).toBe(0);
    expect(readQuestion(project, key).title).toBe('x'.repeat(120));
  });

  it('refuses a folder that is no project or series, a missing surface file and one that is not JSON', async () => {
    const { root, project } = demoSong();
    const nowhere = await asked(join(root, 'nowhere'), surfaceFile(root, stillPicker(['a', 'b'])));
    expect(nowhere).toMatchObject({ code: 1, out: [], err: [`No project at ${join(root, 'nowhere')}.`] });
    const missing = await asked(project, join(root, 'missing.json'));
    expect(missing).toMatchObject({ code: 1, out: [], err: [`Surface file not found: ${join(root, 'missing.json')}.`] });
    expect(questionKeys(project)).toEqual([]);
    const notJson = await asked(project, surfaceFile(root, '[{', 'broken.json'));
    expect(notJson.code).toBe(1);
    expect(notJson.err).toHaveLength(1);
    expect(notJson.err[0]).toMatch(/^Surface is not JSON: .+\.$/);
    expect(questionKeys(project)).toEqual([]);
  });

  it('asks a question of a series canon, with its address on the board', async () => {
    const { root } = demoSong();
    const series = join(root, 'projects', 'night-shift');
    mkdirSync(join(series, 'characters'), { recursive: true });
    writeFileSync(join(series, 'series.yaml'), 'slug: night-shift\n');
    writeFileSync(join(series, 'characters', 'a.png'), 'a');
    writeFileSync(join(series, 'characters', 'b.png'), 'b');
    const surface = JSON.parse(JSON.stringify(stillPicker(['a', 'b'])).replaceAll('assets/shots/s012/', 'characters/'));
    const { code, out } = await asked(series, surfaceFile(root, surface));
    expect(code).toBe(0);
    expect(JSON.parse(out[0]!).address).toBe('http://127.0.0.1:4848/#/s/night-shift');
    expect(readQuestion(series).status).toBe('open');
  });

  it('changes nothing when an open question is asked again with the same title and surface', async () => {
    const { root, project } = demoSong();
    const surface = surfaceFile(root, stillPicker(['a', 'b', 'c']));
    await asked(project, surface);
    const before = readFileSync(questionFile(project), 'utf8');
    const again = await runAsk(
      { dir: project, key: 's012-still', title: ' Shot 12: which still? ', surface, wait: '0' },
      { now: () => new Date(NOW.getTime() + 60_000) },
    );
    expect(again.code).toBe(0);
    expect(JSON.parse(again.out[0]!).status).toBe('open');
    expect(readFileSync(questionFile(project), 'utf8')).toBe(before);
  });

  it('replaces the title of an open question', async () => {
    const { root, project } = demoSong();
    const surface = surfaceFile(root, stillPicker(['a', 'b', 'c']));
    await asked(project, surface);
    await runAsk({ dir: project, key: 's012-still', title: 'Shot 12: which still now?', surface, wait: '0' }, { now: () => new Date(NOW.getTime() + 60_000) });
    expect(readQuestion(project)).toMatchObject({ title: 'Shot 12: which still now?', asked_at: new Date(NOW.getTime() + 60_000).toISOString() });
  });

  it('returns a dismissed question as dismissed and changes nothing but its delivery', async () => {
    const { root, project } = demoSong();
    mkdirSync(join(project, 'review', 'questions'), { recursive: true });
    const dismissed = { key: 's012-still', title: 'Shot 12: which still?', surface: stillPicker(['a', 'b']), asked_at: minutesAgo(9), asked_by: 'terminal', status: 'dismissed', dismissed_at: minutesAgo(1) };
    writeFileSync(questionFile(project), JSON.stringify(dismissed));
    const { code, out } = await asked(project, surfaceFile(root, stillPicker(['a', 'c'])));
    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toMatchObject({ status: 'dismissed', key: 's012-still' });
    expect(readQuestion(project)).toEqual({ ...dismissed, delivered_at: NOW.toISOString(), delivered_to: 'ask' });
  });

  it('refuses to replace a question file that does not read', async () => {
    const { root, project } = demoSong();
    mkdirSync(join(project, 'review', 'questions'), { recursive: true });
    writeFileSync(questionFile(project), '{ not json');
    const { code, err } = await asked(project, surfaceFile(root, stillPicker(['a', 'b'])));
    expect(code).toBe(1);
    expect(err[0]).toMatch(/cannot be read/);
    expect(readFileSync(questionFile(project), 'utf8')).toBe('{ not json');
  });

  it('names a hosted session and the session id when the environment tells them', async () => {
    const { root, project } = demoSong();
    const { code, out } = await runAsk(
      { dir: project, key: 's012-still', title: 'Shot 12: which still?', surface: surfaceFile(root, stillPicker(['a', 'b'])), wait: '0' },
      { env: { CORESLOPPER_HOSTED_SESSION: '1', CLAUDE_CODE_SESSION_ID: 'session-1' }, boardRunning: async () => true },
    );
    expect(code).toBe(0);
    expect(JSON.parse(out[0]!).board).toBe('running');
    expect(readQuestion(project)).toMatchObject({ asked_by: 'board', session: 'session-1' });
  });

  it('refuses a project folder the board does not list, and takes a project by its slug', async () => {
    const { root } = demoSong();
    const surface = surfaceFile(root, stillPicker(['a', 'b']));
    for (const outside of [join(root, 'elsewhere', 'demo-song'), join(root, 'projects', 'Demo_Song')]) {
      mkdirSync(join(outside, 'assets', 'shots', 's012'), { recursive: true });
      writeFileSync(join(outside, 'project.yaml'), 'slug: demo-song\n');
      for (const still of ['a', 'b']) writeFileSync(join(outside, 'assets', 'shots', 's012', `${still}.png`), still);
      const refused = await asked(outside, surface);
      expect(refused).toMatchObject({ code: 1, out: [], err: [`No project at ${outside}.`] });
      expect(questionKeys(outside)).toEqual([]);
    }
    const bySlug = await asked('demo-song', surface);
    expect(bySlug.code).toBe(0);
    expect(readQuestion(join(root, 'projects', 'demo-song')).status).toBe('open');
  });

  it('refuses a surface file over 256 KB with the size fault and writes nothing', async () => {
    const { root, project } = demoSong();
    const big = surfaceFile(root, `[${' '.repeat(256 * 1024)}]`, 'big.json');
    const { code, out, err } = await asked(project, big);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([`: The document has ${256 * 1024 + 2} bytes; a surface holds at most 256 KB.`]);
    expect(questionKeys(project)).toEqual([]);
  });

  it.each([
    ['holds another key', { key: 'other-still', status: 'open' }],
    ['is answered without its answer', { status: 'answered', answered_at: minutesAgo(1) }],
    ['is dismissed without dismissed_at', { status: 'dismissed' }],
  ])('refuses to replace a question file that %s', async (_, fields) => {
    const { root, project } = demoSong();
    mkdirSync(join(project, 'review', 'questions'), { recursive: true });
    const stored = JSON.stringify({ key: 's012-still', title: 'Shot 12: which still?', surface: stillPicker(['a', 'b']), asked_at: minutesAgo(9), asked_by: 'terminal', ...fields });
    writeFileSync(questionFile(project), stored);
    const { code, out, err } = await asked(project, surfaceFile(root, stillPicker(['a', 'c'])));
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([`${questionFile(project)} is not a board question. Dismiss it on the board or remove it, then ask again.`]);
    expect(readFileSync(questionFile(project), 'utf8')).toBe(stored);
  });
});


/** Store a board question of demo-song's key s012-still as the file the board and ask share. */
function storeQuestion(project: string, fields: Record<string, unknown>): string {
  mkdirSync(join(project, 'review', 'questions'), { recursive: true });
  const text = JSON.stringify({
    key: 's012-still',
    title: 'Shot 12: which still?',
    surface: stillPicker(['a', 'b', 'c']),
    asked_at: NOW.toISOString(),
    asked_by: 'terminal',
    status: 'open',
    ...fields,
  });
  writeFileSync(questionFile(project), text);
  return text;
}

describe('ask waits for the answer (RM-BoardAnswer)', () => {
  const waitFor = (root: string, project: string, wait?: string) => ({
    dir: project,
    key: 's012-still',
    title: 'Shot 12: which still?',
    surface: surfaceFile(root, stillPicker(['a', 'b', 'c'])),
    ...(wait === undefined ? {} : { wait }),
  });

  it('ST-161: The answer arrives while ask waits', async () => {
    const { root, project } = demoSong();
    storeQuestion(project, {});
    const clock = virtualClock();
    clock.at(10, () =>
      storeQuestion(project, {
        status: 'answered',
        answer: { action: 'use', context: { candidate: 'b' }, data: { candidate: 'b' } },
        answered_at: clock.now().toISOString(),
      }),
    );
    const { code, out, printedAt, err } = await runAsk(waitFor(root, project, '60'), {}, clock);

    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(JSON.parse(out[0]!)).toEqual({
      status: 'answered',
      key: 's012-still',
      action: 'use',
      context: { candidate: 'b' },
      data: { candidate: 'b' },
      address: 'http://127.0.0.1:4848/#/p/demo-song',
      board: 'not running – start it with npm run cli -- board',
    });
    expect(printedAt[0]).toBeGreaterThanOrEqual(10);
    expect(printedAt[0]).toBeLessThanOrEqual(12);
    expect(clock.sleeps.every((ms) => ms <= 1000)).toBe(true);
    expect(readQuestion(project)).toMatchObject({
      status: 'answered',
      answer: { action: 'use', context: { candidate: 'b' } },
      delivered_at: new Date(NOW.getTime() + printedAt[0]! * 1000).toISOString(),
      delivered_to: 'ask',
    });
  });

  it('ST-161: A question without an answer stays open for the next call', async () => {
    const { root, project } = demoSong();
    const stored = storeQuestion(project, {});
    const clock = virtualClock();
    const { code, out, printedAt } = await runAsk(waitFor(root, project, '5'), {}, clock);

    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(JSON.parse(out[0]!)).toEqual({
      status: 'open',
      key: 's012-still',
      waited_seconds: 5,
      address: 'http://127.0.0.1:4848/#/p/demo-song',
      board: 'not running – start it with npm run cli -- board',
    });
    expect(printedAt).toEqual([5]);
    expect(clock.sleeps.every((ms) => ms <= 1000)).toBe(true);
    expect(readFileSync(questionFile(project), 'utf8')).toBe(stored);
    expect(readQuestion(project).status).toBe('open');
    expect(readQuestion(project).delivered_at).toBeUndefined();
  });

  it('ST-161: After 30 minutes the question is left open', async () => {
    const { root, project } = demoSong();
    const stored = storeQuestion(project, { asked_at: minutesAgo(31) });
    const clock = virtualClock();
    const { code, out, printedAt } = await runAsk(waitFor(root, project, '540'), {}, clock);

    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toEqual({
      status: 'left-open',
      key: 's012-still',
      address: 'http://127.0.0.1:4848/#/p/demo-song',
      board: 'not running – start it with npm run cli -- board',
    });
    expect(printedAt).toEqual([0]);
    expect(clock.sleeps).toEqual([]);
    expect(readFileSync(questionFile(project), 'utf8')).toBe(stored);
    expect(readQuestion(project)).toMatchObject({ status: 'open', asked_at: minutesAgo(31) });
  });

  it('ST-161: A dismissed question tells the agent not to ask again', async () => {
    const { root, project } = demoSong();
    storeQuestion(project, { asked_at: minutesAgo(9), status: 'dismissed', dismissed_at: minutesAgo(1) });
    const clock = virtualClock();
    const { code, out, printedAt } = await runAsk(waitFor(root, project), {}, clock);

    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toEqual({
      status: 'dismissed',
      key: 's012-still',
      address: 'http://127.0.0.1:4848/#/p/demo-song',
      board: 'not running – start it with npm run cli -- board',
    });
    expect(printedAt).toEqual([0]);
    expect(clock.sleeps).toEqual([]);
    expect(readQuestion(project)).toMatchObject({ status: 'dismissed', delivered_at: NOW.toISOString(), delivered_to: 'ask' });
  });

  it('delivers an answer once: a later ask prints the same result and records nothing new', async () => {
    const { root, project } = demoSong();
    storeQuestion(project, {
      status: 'answered',
      answer: { action: 'use', context: { candidate: 'b' }, data: { candidate: 'b' } },
      answered_at: NOW.toISOString(),
    });
    const first = await runAsk(waitFor(root, project, '0'));
    const delivered = readFileSync(questionFile(project), 'utf8');
    const clock = virtualClock();
    await clock.sleep(60_000);
    const second = await runAsk(waitFor(root, project, '0'), {}, clock);

    expect(second.out).toEqual(first.out);
    expect(readFileSync(questionFile(project), 'utf8')).toBe(delivered);
    expect(readQuestion(project)).toMatchObject({ delivered_at: NOW.toISOString(), delivered_to: 'ask' });
  });

  it('stops waiting with left-open once 30 minutes have passed since the question was asked', async () => {
    const { root, project } = demoSong();
    storeQuestion(project, { asked_at: minutesAgo(25) });
    const { out, printedAt } = await runAsk(waitFor(root, project, '540'));
    expect(JSON.parse(out[0]!).status).toBe('left-open');
    expect(printedAt).toEqual([300]);
  });

  it('ends with exit code 1 when the question is removed while ask waits', async () => {
    const { root, project } = demoSong();
    storeQuestion(project, {});
    const clock = virtualClock();
    clock.at(3, () => rmSync(questionFile(project)));
    const { code, out, err } = await runAsk(waitFor(root, project, '60'), {}, clock);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([`${questionFile(project)} was removed while ask waited for its answer. Ask again.`]);
  });

  it.each([
    ['an open question that is delivered', { delivered_at: NOW.toISOString(), delivered_to: 'ask' }],
    ['a delivery without delivered_to', { status: 'dismissed', dismissed_at: NOW.toISOString(), delivered_at: NOW.toISOString() }],
  ])('refuses %s as no board question', async (_, fields) => {
    const { root, project } = demoSong();
    const stored = storeQuestion(project, fields);
    const { code, err } = await runAsk(waitFor(root, project, '0'));
    expect(code).toBe(1);
    expect(err).toEqual([`${questionFile(project)} is not a board question. Dismiss it on the board or remove it, then ask again.`]);
    expect(readFileSync(questionFile(project), 'utf8')).toBe(stored);
  });

  it('probes the board before it records the delivery, so the print follows the delivery directly', async () => {
    const { root, project } = demoSong();
    storeQuestion(project, { status: 'dismissed', dismissed_at: NOW.toISOString() });
    const deliveredAtProbe: unknown[] = [];
    const { code } = await runAsk(waitFor(root, project, '0'), {
      boardRunning: async () => {
        deliveredAtProbe.push(readQuestion(project).delivered_at);
        return false;
      },
    });
    expect(code).toBe(0);
    expect(deliveredAtProbe).toEqual([undefined]);
    expect(readQuestion(project).delivered_at).toBe(NOW.toISOString());
  });
});
