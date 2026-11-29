// ST-078: a new production chooses MiniMax H3 on vast.ai – the board wizard's clip choice, `new` and `new-series`
// with `--video-provider vast`, and an episode of a vast series. Lip-sync is written explicitly and stays on the
// local ComfyUI (ADR 0053, ADR 0059).
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SeriesSchema, boardCatalog, loadModelsConfig, loadProject, modelCatalog, readYamlFile } from '@coreslopper/core';
import { createEpisode, createSeriesCanon, createVideoProject, wizardOptions } from '../packages/cli/src/board-wizard.ts';

const repo = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-vast-new-'));
  temporary.push(dir);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(repo, folder), join(dir, folder), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
  return dir;
}

async function providersOf(projectDir: string) {
  return (await loadProject(projectDir)).config.providers;
}

function cli(root: string, args: string[]) {
  const run = spawnSync(join(repo, 'node_modules', '.bin', 'tsx'), [join(repo, 'packages', 'cli', 'src', 'index.ts'), ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
}

describe('a new production on vast', () => {
  it('the wizard creates a vast project with lip-sync on the local ComfyUI', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, {
      slug: 'rented-clips', title: 'Rented Clips', artist: 'Test Artist', budget: 40, imageProvider: 'mock', videoProvider: 'vast',
      language: 'en', rights: 'own song', license: 'all rights reserved',
    });
    expect(await providersOf(dir)).toMatchObject({ video: 'vast', lipsync: 'comfyui' });
    expect((await wizardOptions(ws, { VAST_API_KEY: 'key-123' })).providers.vast).toBe(true);
    expect((await wizardOptions(ws, {})).providers.vast).toBe(false);
  });

  it('new and new-series accept --video-provider vast', async () => {
    const ws = await workspace();
    cli(ws, ['new', 'rented-clips', '--budget', '20', '--video-provider', 'vast']);
    expect(await providersOf(join(ws, 'projects', 'rented-clips'))).toMatchObject({ video: 'vast', lipsync: 'comfyui' });
    cli(ws, ['new-series', 'rented-series', '--budget', '80', '--video-provider', 'vast']);
    const series = await readYamlFile(join(ws, 'projects', 'rented-series', 'series.yaml'), SeriesSchema);
    expect(series.providers).toMatchObject({ video: 'vast', lipsync: 'comfyui' });
  }, 60_000);

  it('an episode of a vast series gets providers.video: vast', async () => {
    const ws = await workspace();
    await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', imageProvider: 'mock', videoProvider: 'vast', audioProvider: 'mock' });
    const episode = await createEpisode(ws, { series: 'night-ferry', episode: 1, slug: 'night-ferry-01', budget: 10 });
    expect(await providersOf(episode)).toMatchObject({ video: 'vast', lipsync: 'comfyui' });
  });
});

// The wizard page: a small fake document, as in the other board wizard tests.
class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  className = '';
  textContent = '';
  value = '';
  style = {};
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  addEventListener() {}
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) this.children.push(child);
    else this.textContent += child.data;
    return child;
  }
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
}

describe('the wizard page', () => {
  let main: FakeElement;
  let wizard: { showWizard(kind?: string, slug?: string): Promise<void> };
  beforeAll(async () => {
    // The rows offer only providers with a catalog model of their purpose.
    const models = boardCatalog(modelCatalog(await loadModelsConfig(process.cwd())));
    vi.stubGlobal('navigator', { language: 'en-US' });
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
      createTextNode: (data: string) => ({ data }),
      getElementById: (id: string) => (id === 'main' ? main : null),
      documentElement: new FakeElement('html'),
    });
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      json: async () => ({
        providers: { fal: true, higgsfield: false, topview: false, comfyui: false, vast: false },
        minimumBudgetUsd: 5, formats: ['16x9', '9x16'], series: [], slugs: [], library: [], memeDefaultBudgetUsd: 10,
        models, lipsyncDefaults: { fal: 'fal' },
      }),
    }));
    // @ts-expect-error the board's page modules are plain JS without type declarations
    wizard = await import('../packages/cli/src/board/wizard.js');
  });

  it('offers MiniMax H3 on vast.ai for video only, never preselected', async () => {
    main = new FakeElement('main');
    await wizard.showWizard('video');
    // The "Models" rows (ADR 0062): a provider and a model per group, each model select marked with its group.
    const selects = main.all().filter((e) => e.tagName === 'SELECT');
    const providerOf = (group: string) => selects[selects.findIndex((select) => select.attributes.get('data-group') === group) - 1]!;
    const [image, video] = [providerOf('image'), providerOf('video')];
    const options = (select: FakeElement) => select.children.map((o) => [o.attributes.get('value'), o.textContent]);
    expect(options(video)).toContainEqual(['vast', 'vast – MiniMax H3 on vast.ai (no access in .env)']);
    expect(options(image).map(([value]) => value)).not.toContain('vast');
    expect(video.children.find((o) => o.attributes.has('selected'))?.attributes.get('value')).toBe('fal');
  });
});
