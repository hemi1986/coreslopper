import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { agentReport, type AgentReportDeps } from '../packages/cli/src/agent-report.ts';

interface AgentTabPage {
  renderAgentTab(container: FakeElement, tab: unknown): void;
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
  // @ts-expect-error the board's page modules are plain JS without type declarations
  page = (await import('../packages/cli/src/board/agent-tab.js')) as AgentTabPage;
});

/** One GET to the board's handler over the workspace, as from the board's own page. */
function boardGet(root: string, url: string): Promise<{ status: number; body: any }> {
  return new Promise((done) => {
    const handler = boardHandler({ root, now: () => NOW, refresh: async () => undefined, agent: { claudeBin: () => undefined } });
    const req = Object.assign(Readable.from([]), { method: 'GET', url, headers: { host: '127.0.0.1:4848' } });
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
});
