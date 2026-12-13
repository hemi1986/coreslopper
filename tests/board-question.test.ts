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

/** A workspace with the project demo-song and its three stills of shot 12. */
function demoSong(): { root: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-ask-'));
  temporary.push(root);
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

/** Run ask with a fixed clock, no board, and collected output. */
async function runAsk(options: Parameters<typeof ask>[0], deps: Partial<AskDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await ask(options, {
    now: () => NOW,
    env: {},
    boardRunning: async () => false,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    ...deps,
  });
  return { code, out, err };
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
    const before = readFileSync(questionFile(project), 'utf8');
    const { code, out } = await runAsk({
      dir: project,
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: surfaceFile(root, stillPicker(['a', 'c'])),
      wait: '0',
    });

    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toMatchObject({ status: 'answered', action: 'use', context: { candidate: 'b' } });
    expect(readFileSync(questionFile(project), 'utf8')).toBe(before);
  });
});
