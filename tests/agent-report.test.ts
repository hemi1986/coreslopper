import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { agentReport, type AgentReportDeps } from '../packages/cli/src/agent-report.ts';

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
