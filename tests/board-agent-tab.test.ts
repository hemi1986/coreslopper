// The Agent tab (RM-AgentTab, ST-176): packages/cli/src/board-agent-tab.ts, the route `/api/agent/(projects|series)/<slug>/tab`
// and the page packages/cli/src/board/agent-tab.js. No DOM library is installed, so a small fake document stands in.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { agentTab } from '../packages/cli/src/board-agent-tab.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

interface Page {
  renderAgentTab(container: FakeElement, tab: unknown, options?: { older?: () => void }): void;
}
interface Live {
  liveReloads(events: { kind: string; project: string }[] | null, active: string): { nav: boolean; panel: boolean; main: boolean };
}
interface Lib {
  viewTabs(slug: string, active: string, hasRelease: boolean, series?: boolean): FakeElement;
}
interface Nav {
  activeEntry(active: string): string;
}
let page: Page;
let live: Live;
let lib: Lib;
let nav: Nav;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  /* eslint-disable @typescript-eslint/ban-ts-comment */
  // @ts-expect-error the board's page modules are plain JS without type declarations
  page = (await import('../packages/cli/src/board/agent-tab.js')) as Page;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  live = (await import('../packages/cli/src/board/live.js')) as Live;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  lib = (await import('../packages/cli/src/board/lib.js')) as Lib;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  nav = (await import('../packages/cli/src/board/nav.js')) as Nav;
});

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const NOW = new Date('2026-12-13T10:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

function workspace(): { root: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-tab-'));
  temporary.push(root);
  const project = join(root, 'projects', 'demo-song');
  mkdirSync(join(project, 'review', 'reports'), { recursive: true });
  mkdirSync(join(project, 'review', 'questions'), { recursive: true });
  writeFileSync(join(project, 'project.yaml'), 'slug: demo-song\n');
  return { root, project };
}

const textSurface = (text: string): unknown[] => [
  {
    version: '1.0',
    createSurface: {
      surfaceId: 'report',
      catalogId: SURFACE_CATALOG_ID,
      components: [{ id: 'root', component: 'Text', text }],
      dataModel: {},
    },
  },
];

function writeReport(project: string, key: string, minutes: number, surface: unknown = textSurface(`Text of ${key}`)) {
  writeFileSync(join(project, 'review', 'reports', `${key}.json`), JSON.stringify({ key, title: `Title ${key}`, surface, shown_at: minutesAgo(minutes) }));
}

function writeQuestion(project: string, key: string, minutes: number, status: 'answered' | 'dismissed' | 'open') {
  const question = {
    key,
    title: `Question ${key}`,
    surface: textSurface('Which one?'),
    asked_at: minutesAgo(minutes + 5),
    asked_by: 'terminal',
    status,
    ...(status === 'answered' ? { answer: { action: 'use', context: { candidate: 'b' } }, answered_at: minutesAgo(minutes) } : {}),
    ...(status === 'dismissed' ? { dismissed_at: minutesAgo(minutes) } : {}),
  };
  writeFileSync(join(project, 'review', 'questions', `${key}.json`), JSON.stringify(question));
}

function boardGet(root: string, url: string, host = '127.0.0.1:4848'): Promise<{ status: number; body: any }> {
  return new Promise((done) => {
    const handler = boardHandler({ root, now: () => NOW, refresh: async () => undefined, agent: { claudeBin: () => undefined } });
    const req = Object.assign(Readable.from([]), { method: 'GET', url, headers: { host } });
    const chunks: Buffer[] = [];
    const res = {
      statusCode: 200,
      setHeader() {},
      writeHead(status: number) { this.statusCode = status; return this; },
      write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
      end(chunk?: Buffer | string) {
        if (chunk) chunks.push(Buffer.from(chunk));
        done({ status: this.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      },
    };
    void handler(req as never, res as never);
  });
}

const draw = (tab: unknown, options?: { older?: () => void }) => {
  const view = new FakeElement('main');
  page.renderAgentTab(view, tab, options);
  return view;
};

describe('the Agent tab (RM-AgentTab)', () => {
  it('lists the reports newest first, with the reason for one it cannot show', async () => {
    const { project } = workspace();
    writeReport(project, 'old', 30);
    writeReport(project, 'new', 2);
    writeReport(project, 'broken', 10, [{ version: '1.0' }]);
    writeFileSync(join(project, 'review', 'reports', 'garbage.json'), '{ nope');
    const tab = await agentTab(project, 'project', []);
    expect(tab.reports.map((report) => report.key)).toEqual(['new', 'broken', 'old', 'garbage']);
    expect(tab.reports.filter((report) => 'unreadable' in report).map((report) => 'unreadable' in report && report.unreadable.split(':')[0])).toEqual([
      'review/reports/broken.json',
      'review/reports/garbage.json cannot be read',
    ]);
  });

  it('draws each report in a card with its title and "shown <time>", and says so when there is none', () => {
    const empty = draw({ scope: 'project', slug: 'demo-song', reports: [], questions: [], questionsTotal: 0, sessions: [] });
    expect(empty.text()).toContain('No reports yet. An agent puts a summary here when it has one.');
    expect(empty.text()).not.toContain('Questions');
    expect(empty.text()).not.toContain('Sessions');

    const view = draw({
      scope: 'project', slug: 'demo-song', questionsTotal: 0, questions: [], sessions: [],
      reports: [
        { key: 'qa', title: 'QA summary', shownAt: minutesAgo(2), surface: textSurface('All good.') },
        { key: 'bad', unreadable: 'review/reports/bad.json cannot be read: nope.' },
      ],
    });
    const [card, bad] = view.all().filter((e) => e.has('report-card'));
    expect(card!.all().map((e) => e.text())).toEqual(expect.arrayContaining(['QA summary']));
    expect(card!.text()).toMatch(/^QA summaryshown /);
    expect(card!.text()).toContain('All good.');
    // A report the board cannot show can still be removed by its key (ST-177): its card ends in Remove.
    expect(bad!.text()).toBe('This report cannot be shown: review/reports/bad.json cannot be read: nope.Remove');
  });

  it('lists the answered and dismissed questions newest first, the newest 20 and "Show older"', async () => {
    const { root, project } = workspace();
    for (let n = 1; n <= 25; n += 1) writeQuestion(project, `q${String(n).padStart(2, '0')}`, n, n % 2 ? 'answered' : 'dismissed');
    writeQuestion(project, 'still-open', 1, 'open');

    const first = (await boardGet(root, '/api/agent/projects/demo-song/tab')).body;
    expect(first.questionsTotal).toBe(25);
    expect(first.questions).toHaveLength(20);
    expect(first.questions[0]).toMatchObject({ key: 'q01', status: 'answered', answer: { action: 'use', context: { candidate: 'b' } } });
    expect(first.questions[1]).toMatchObject({ key: 'q02', status: 'dismissed' });
    expect(first.questions.map((question: { key: string }) => question.key)).not.toContain('still-open');

    let older = 0;
    const view = draw(first, { older: () => { older += 1; } });
    const items = view.all().filter((e) => e.tagName === 'LI');
    expect(items).toHaveLength(20);
    expect(items[0]!.text()).toMatch(/^Question q01 · Answered .*: use \(candidate: b\)$/);
    expect(items[1]!.text()).toMatch(/^Question q02 · Dismissed /);
    const button = view.all().find((e) => e.tagName === 'BUTTON')!;
    expect(button.text()).toBe('Show older');
    button.fire('click');
    expect(older).toBe(1);

    const all = (await boardGet(root, '/api/agent/projects/demo-song/tab?questions=40')).body;
    expect(all.questions).toHaveLength(25);
    const rest = draw(all, { older: () => undefined });
    expect(rest.all().some((e) => e.tagName === 'BUTTON')).toBe(false);
  });

  it('lists the last hosted sessions that ended, and only to the computer the board runs on', async () => {
    const { project } = workspace();
    const sessions = [{ session: 'a'.repeat(8) + '-0000-4000-8000-' + 'b'.repeat(12), since: minutesAgo(60), endedAt: minutesAgo(30), endReason: 'user', endText: 'Ended by you.', firstMessage: 'Check the QA' }];
    const tab = await agentTab(project, 'project', sessions as never);
    const view = draw(tab);
    expect(view.text()).toContain('Sessions');
    expect(view.all().find((e) => e.tagName === 'LI')!.text()).toMatch(/^ended .* · Ended by you\. · Check the QA$/);
  });

  it('serves the tab of a series and of a project, and refuses a Host that is no loopback', async () => {
    const { root } = workspace();
    mkdirSync(join(root, 'projects', 'show'), { recursive: true });
    writeFileSync(join(root, 'projects', 'show', 'series.yaml'), 'slug: show\n');
    expect((await boardGet(root, '/api/agent/series/show/tab')).body).toMatchObject({ scope: 'series', slug: 'show', reports: [] });
    expect((await boardGet(root, '/api/agent/projects/demo-song/tab', 'evil.example')).status).toBe(403);
  });

  it('is a tab of the project and of the series, and the live channel redraws it for its own project', () => {
    const tabs = (series: boolean) => lib.viewTabs('demo-song', 'agent', false, series).all().filter((e) => e.tagName === 'BUTTON').map((e) => e.text());
    expect(tabs(false)).toEqual(['Production', 'Contact sheet', 'Review', 'Agent']);
    expect(tabs(true)).toEqual(['Production', 'Agent']);
    expect(nav.activeEntry('agent:demo-song')).toBe('projects');
    expect(nav.activeEntry('series-agent:show')).toBe('projects');

    const reports = [{ kind: 'review', project: 'demo-song' }];
    expect(live.liveReloads(reports, 'agent:demo-song').main).toBe(true);
    expect(live.liveReloads([{ kind: 'review', project: 'other' }], 'agent:demo-song').main).toBe(false);
    expect(live.liveReloads([{ kind: 'session', project: 'show' }], 'series-agent:show')).toMatchObject({ main: true, panel: true });
    expect(live.liveReloads([{ kind: 'review', project: 'other' }], 'series-agent:show').main).toBe(false);
  });
});
