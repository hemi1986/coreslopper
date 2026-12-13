import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { agentReport, type AgentReportDeps } from '../packages/cli/src/agent-report.ts';

interface AgentTabPage {
  renderAgentTab(container: FakeElement, tab: unknown, options?: { reload?: () => unknown }): void;
}
let page: AgentTabPage;
beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  // The page's requests go to the board's handler over the current test's workspace.
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const answer = await boardRequest(workspace, init?.method === 'POST' ? 'POST' : 'GET', url, init?.body === undefined ? undefined : JSON.parse(init.body));
    return { ok: answer.status < 400, statusText: String(answer.status), json: async () => answer.body };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  page = (await import('../packages/cli/src/board/agent-tab.js')) as AgentTabPage;
});

/** One request to the board's handler over the workspace, as from the board's own page. */
function boardRequest(root: string, method: 'GET' | 'POST', url: string, sent?: unknown): Promise<{ status: number; body: any }> {
  return new Promise((done) => {
    const handler = boardHandler({ root, now: () => NOW, refresh: async () => undefined, agent: { claudeBin: () => undefined } });
    const headers = method === 'POST' ? { host: '127.0.0.1:4848', 'content-type': 'application/json' } : { host: '127.0.0.1:4848' };
    const req = Object.assign(Readable.from(method === 'POST' ? [Buffer.from(JSON.stringify(sent ?? {}))] : []), { method, url, headers });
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
const boardGet = (root: string, url: string) => boardRequest(root, 'GET', url);

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const NOW = new Date('2026-12-13T10:00:00.000Z');

/** The workspace of the current test, whose projects/ agent-report resolves against. */
let workspace = '';

/** A workspace with the project demo-song and its two QA stills. */
function demoSong(): { root: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-report-'));
  temporary.push(root);
  workspace = root;
  const project = join(root, 'projects', 'demo-song');
  mkdirSync(join(project, 'review', 'qa'), { recursive: true });
  writeFileSync(join(project, 'project.yaml'), 'slug: demo-song\n');
  for (const still of ['s004', 's019']) writeFileSync(join(project, 'review', 'qa', `${still}.png`), still);
  return { root, project };
}

type Component = Record<string, unknown>;
/** A surface with a text and the given QA stills. */
function qaSurface(stills: string[], extra: Component[] = [], shown: string[] = extra.map((component) => component.id as string)): unknown[] {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'qa-summary',
        catalogId: SURFACE_CATALOG_ID,
        components: [
          { id: 'root', component: 'Column', children: ['summary', ...stills.map((still) => `still-${still}`), ...shown] },
          { id: 'summary', component: 'Text', text: '2 shots need a second look.' },
          ...stills.map((still) => ({ id: `still-${still}`, component: 'Image', url: `review/qa/${still}.png`, description: `Still ${still}` })),
          ...extra,
        ],
        dataModel: {},
      },
    },
  ];
}

/** A Button with an event action: it goes to the agent. */
const askingButton = (): Component[] => [
  { id: 'go', component: 'Button', child: 'go-label', action: { event: { name: 'go', context: {} } } },
  { id: 'go-label', component: 'Text', text: 'Go' },
];

function surfaceFile(root: string, surface: unknown, name = 'surface.json'): string {
  const path = join(root, name);
  writeFileSync(path, JSON.stringify(surface));
  return path;
}

async function run(options: Parameters<typeof agentReport>[0], deps: Partial<AgentReportDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await agentReport(options, { now: () => NOW, root: workspace, out: (line) => out.push(line), err: (line) => err.push(line), ...deps });
  return { code, out, err };
}

const reportFile = (project: string, key: string) => join(project, 'review', 'reports', `${key}.json`);
const readReport = (project: string, key: string) => JSON.parse(readFileSync(reportFile(project, key), 'utf8')) as Record<string, any>;
const reportKeys = (project: string) =>
  existsSync(join(project, 'review', 'reports')) ? readdirSync(join(project, 'review', 'reports')).filter((name) => name.endsWith('.json')) : [];

describe('agent-report (CMD-ShowAgentReport)', () => {
  it('ST-176: An agent shows a QA summary with its stills', async () => {
    const { root, project } = demoSong();
    const surface = qaSurface(['s004', 's019']);
    const { code, out, err } = await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, surface) });

    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(readReport(project, 'qa-summary')).toEqual({ key: 'qa-summary', title: 'QA summary', surface, shown_at: NOW.toISOString() });
    expect(JSON.parse(out[0]!)).toMatchObject({ status: 'shown', key: 'qa-summary' });

    // The project's Agent tab shows it: the board's answer, and the page drawn from it.
    const { status, body } = await boardGet(root, '/api/agent/projects/demo-song/tab');
    expect(status).toBe(200);
    expect(body.reports).toEqual([{ key: 'qa-summary', title: 'QA summary', shownAt: NOW.toISOString(), surface }]);
    const view = new FakeElement('main');
    page.renderAgentTab(view, body);
    expect(view.text()).toContain('QA summary');
    expect(view.text()).toContain('2 shots need a second look.');
    expect(view.all().filter((e) => e.tagName === 'IMG').map((image) => image.getAttribute('src'))).toEqual([
      '/files/demo-song/review/qa/s004.png',
      '/files/demo-song/review/qa/s019.png',
    ]);
  });

  it('ST-176: A report with an action that goes to the agent is refused', async () => {
    const { root, project } = demoSong();
    const surface = qaSurface(['s004'], askingButton(), ['go']);
    const { code, out, err } = await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, surface) });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['A report cannot ask: remove the action at /0/createSurface/components/3/action/event, or use ask.']);
    expect(reportKeys(project)).toEqual([]);
  });

  it('ST-176: Showing a report again under its key replaces it', async () => {
    const { root, project } = demoSong();
    await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, qaSurface(['s004', 's019'])) });
    const later = new Date(NOW.getTime() + 60_000);
    const one = qaSurface(['s019']);
    const { code } = await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, one, 'one.json') }, { now: () => later });

    expect(code).toBe(0);
    expect(reportKeys(project)).toEqual(['qa-summary.json']);
    expect(readReport(project, 'qa-summary')).toMatchObject({ surface: one, shown_at: later.toISOString() });

    // The Agent tab shows one report with one still.
    const { body } = await boardGet(root, '/api/agent/projects/demo-song/tab');
    expect(body.reports.map((report: { key: string }) => report.key)).toEqual(['qa-summary']);
    const view = new FakeElement('main');
    page.renderAgentTab(view, body);
    expect(view.all().filter((e) => e.tagName === 'IMG').map((image) => image.getAttribute('src'))).toEqual(['/files/demo-song/review/qa/s019.png']);
  });

  it('ST-176: A 21st report is refused', async () => {
    const { root, project } = demoSong();
    const surface = surfaceFile(root, qaSurface(['s004']));
    for (let n = 1; n <= 20; n += 1) expect((await run({ dir: project, key: `report-${n}`, title: `Report ${n}`, surface })).code).toBe(0);

    const { code, out, err } = await run({ dir: project, key: 'report-21', title: 'Report 21', surface });
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['This project already has 20 reports. Remove one first.']);
    expect(reportKeys(project)).toHaveLength(20);
    expect(reportKeys(project)).not.toContain('report-21.json');
  });

  it('ST-177: The user removes a report on the Agent tab', async () => {
    const { root, project } = demoSong();
    const qa = qaSurface(['s004', 's019']);
    const comparison = qaSurface(['s019']);
    await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, qa) });
    await run({ dir: project, key: 'clip-comparison', title: 'Clip comparison', surface: surfaceFile(root, comparison, 'comparison.json') }, { now: () => new Date(NOW.getTime() + 60_000) });

    const confirms: string[] = [];
    let answer = false;
    vi.stubGlobal('window', { confirm: (text: string) => (confirms.push(text), answer) });
    const view = new FakeElement('main');
    const draw = async (): Promise<void> => {
      view.children = [];
      page.renderAgentTab(view, (await boardGet(root, '/api/agent/projects/demo-song/tab')).body, { reload: draw });
    };
    await draw();
    const removeOn = (key: string) => view.all().find((e) => e.getAttribute('data-key') === key)!.all().find((e) => e.tagName === 'BUTTON' && e.text() === 'Remove')!;

    // A click the user does not confirm removes nothing.
    removeOn('qa-summary').fire('click');
    await new Promise((done) => setTimeout(done, 20));
    expect(confirms).toEqual(['Remove the report "QA summary"?']);
    expect(reportKeys(project).sort()).toEqual(['clip-comparison.json', 'qa-summary.json']);

    answer = true;
    removeOn('qa-summary').fire('click');
    await vi.waitFor(() => expect(reportKeys(project)).toEqual(['clip-comparison.json']));
    expect(confirms).toEqual(['Remove the report "QA summary"?', 'Remove the report "QA summary"?']);

    // The tab lists the one report, and the stills the removed one showed are untouched.
    await vi.waitFor(() => expect(view.all().filter((e) => e.tagName === 'SECTION' && e.has('report-card')).map((card) => card.getAttribute('data-key'))).toEqual(['clip-comparison']));
    expect(view.text()).not.toContain('QA summary');
    expect(existsSync(join(project, 'review', 'qa', 's004.png'))).toBe(true);
    expect(existsSync(join(project, 'review', 'qa', 's019.png'))).toBe(true);
    expect((await boardGet(root, '/api/agent/projects/demo-song/tab')).body.reports.map((report: { key: string }) => report.key)).toEqual(['clip-comparison']);
  });

  it('ST-177: The agent removes its report', async () => {
    const { root, project } = demoSong();
    await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, qaSurface(['s004'])) });

    const { code, out, err } = await run({ dir: project, key: 'qa-summary', remove: true });

    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(JSON.parse(out[0]!)).toEqual({ status: 'removed', key: 'qa-summary' });
    expect(reportKeys(project)).toEqual([]);
    expect(existsSync(join(project, 'review', 'qa', 's004.png'))).toBe(true);

    // The Agent tab reads that there is none.
    const { body } = await boardGet(root, '/api/agent/projects/demo-song/tab');
    expect(body.reports).toEqual([]);
    const view = new FakeElement('main');
    page.renderAgentTab(view, body);
    expect(view.text()).toContain('No reports yet. An agent puts a summary here when it has one.');
  });

  it('ST-177: Removing a report that does not exist is refused', async () => {
    const { root, project } = demoSong();
    const { code, out, err } = await run({ dir: project, key: 'qa-summary', remove: true });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['No report "qa-summary" in this project.']);

    // The board refuses the click the same way: 404, and the reason the page says in its own language.
    const refused = await boardRequest(root, 'POST', '/api/agent/projects/demo-song/reports/qa-summary/remove');
    expect(refused.status).toBe(404);
    expect(refused.body).toEqual({ error: 'No report "qa-summary" in this project.', reason: 'no-report', names: ['qa-summary'] });
    expect(reportKeys(project)).toEqual([]);

    // --remove names a key and nothing else: a title or a surface with it is refused, and so is a missing one without it.
    const withTitle = await run({ dir: project, key: 'qa-summary', remove: true, title: 'QA summary' });
    expect(withTitle.code).toBe(1);
    expect(withTitle.err).toEqual(['--remove takes no --title or --surface.']);
    const without = await run({ dir: project, key: 'qa-summary' });
    expect(without.code).toBe(1);
    expect(without.err).toEqual(['agent-report needs --title and --surface, or --remove.']);
  });

  it('removes a report file the board cannot read by its key, and leaves a folder under a report name alone', async () => {
    const { root, project } = demoSong();
    mkdirSync(join(project, 'review', 'reports', 'folder.json'), { recursive: true });
    writeFileSync(reportFile(project, 'broken'), 'not json');

    const removed = await boardRequest(root, 'POST', '/api/agent/projects/demo-song/reports/broken/remove');
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ status: 'removed', key: 'broken', removedAt: NOW.toISOString() });
    expect(existsSync(reportFile(project, 'broken'))).toBe(false);

    const folder = await run({ dir: project, key: 'folder', remove: true });
    expect(folder.code).toBe(1);
    expect(folder.err).toEqual(['review/reports/folder.json is a folder, not a report file; move it away.']);
    expect(existsSync(reportFile(project, 'folder'))).toBe(true);

    // A key that cannot name a report is no report, and nothing is removed.
    const odd = await boardRequest(root, 'POST', '/api/agent/projects/demo-song/reports/Not-A-Key/remove');
    expect(odd.status).toBe(404);
    expect(existsSync(join(project, 'project.yaml'))).toBe(true);
  });

  it('says so on the card when the agent removed the report first, in place of Remove, and not twice', async () => {
    const { root, project } = demoSong();
    const series = join(root, 'projects', 'demo-series');
    mkdirSync(series, { recursive: true });
    writeFileSync(join(series, 'series.yaml'), 'slug: demo-series\n');
    vi.stubGlobal('window', { confirm: () => true });
    await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, qaSurface(['s004'])) });
    await run({ dir: series, key: 'canon-check', title: 'Canon check', surface: surfaceFile(root, qaSurface([]), 'canon.json') });

    for (const [scope, path, dir, key, said] of [
      ['projects', 'projects/demo-song', project, 'qa-summary', 'No report "qa-summary" in this project.'],
      ['series', 'series/demo-series', series, 'canon-check', 'No report "canon-check" in this series.'],
    ] as const) {
      const view = new FakeElement('main');
      page.renderAgentTab(view, (await boardGet(root, `/api/agent/${scope}/${path.split('/')[1]}/tab`)).body);
      // The agent removes the report after the page drew it; the click is refused with a 404.
      expect((await run({ dir, key, remove: true })).code).toBe(0);
      const card = view.all().find((e) => e.getAttribute('data-key') === key)!;
      const remove = card.all().find((e) => e.tagName === 'BUTTON')!;
      remove.fire('click');
      await vi.waitFor(() => expect(card.all().filter((e) => e.has('error')).map((e) => e.text())).toEqual([said]));
      expect(card.all().some((e) => e.tagName === 'BUTTON' && e.text() === 'Remove')).toBe(false);
    }
  });

  it('leaves out a report that is gone when the tab reads it', async () => {
    const { root, project } = demoSong();
    await run({ dir: project, key: 'qa-summary', title: 'QA summary', surface: surfaceFile(root, qaSurface(['s004'])) });
    // A name that lists but no longer opens, as a file removed between the listing and the read: no card, not a "cannot be shown".
    symlinkSync(join(project, 'review', 'reports', 'gone.json'), reportFile(project, 'ghost'));

    const { body } = await boardGet(root, '/api/agent/projects/demo-song/tab');
    expect(body.reports.map((report: { key: string }) => report.key)).toEqual(['qa-summary']);
  });
});
