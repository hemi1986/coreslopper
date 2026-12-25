// The vast GPU chip, panel and notice on the board page (ST-077, G9 amended, G11): packages/cli/src/board/gpu.js.
// No DOM library is installed, so a small fake document stands in for the page.
import { readFile } from 'node:fs/promises';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  className = '';
  textContent = '';
  disabled = false;
  listeners = new Map<string, ((event: unknown) => unknown)[]>();
  parent: FakeElement | null = null;
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  get hidden() { return this.attributes.has('hidden'); }
  set hidden(value: boolean) { if (value) this.attributes.set('hidden', ''); else this.attributes.delete('hidden'); }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(type: string, fn: (event: unknown) => unknown) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) { this.children.push(child); child.parent = this; }
    else this.textContent += child.data;
    return child;
  }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  text(): string { return this.textContent + this.children.map((c) => c.text()).join(''); }
  has(name: string) { return this.className.split(' ').includes(name); }
  /** Click: every listener with this element as the event's target; resolves what they return. */
  click() { return Promise.all((this.listeners.get('click') ?? []).map((fn) => fn({ currentTarget: this }))); }
}

type Status = Record<string, unknown>;
interface Gpu {
  gpuChip(status: Status | null): FakeElement | null;
  gpuNotice(project: Status, status: Status | null): FakeElement | null;
  loadGpu(): Promise<Status>;
  gpuStatus(): Status | null;
}
let gpu: Gpu;
const requests: { url: string; method: string }[] = [];
let answer: () => Response = () => new Response('{}');
const confirms: string[] = [];
let confirmAnswer = true;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => ({ data }),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('window', { confirm: (text: string) => { confirms.push(text); return confirmAnswer; } });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    requests.push({ url, method: init.method ?? 'GET' });
    return answer();
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  gpu = (await import('../packages/cli/src/board/gpu.js')) as Gpu;
});

beforeEach(() => {
  requests.length = 0;
  confirms.length = 0;
  confirmAnswer = true;
});

const ndjson = (lines: object[]) => () =>
  new Response(new ReadableStream({
    start(controller) {
      // Split mid-line, as a network stream may.
      const text = lines.map((line) => JSON.stringify(line) + '\n').join('');
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode(text.slice(0, 17)));
      controller.enqueue(encoder.encode(text.slice(17)));
      controller.close();
    },
  }), { headers: { 'content-type': 'application/x-ndjson' } });

const ready = { shown: true, state: 'ready', chip: 'vast GPU: ready · $1.23/h · 0:42 · $0.86', gpu: 'RTX PRO 6000 S', hourlyPrice: 1.23, running: '0:42', costSoFar: 0.86, idleLeft: '18 min', waiting: 0 };
const buttons = (node: FakeElement) => node.all().filter((e) => e.tagName === 'BUTTON');
const panelOf = (chip: FakeElement) => chip.all().find((e) => e.has('gpu-panel'))!;
const log = (node: FakeElement) => node.all().filter((e) => e.tagName === 'LI').map((e) => [e.text(), e.className]);

describe('the vast GPU chip', () => {
  it('shows each of the four states with its G11 text', () => {
    const states: [string, string][] = [
      ['off', 'vast GPU: off'],
      ['starting', 'vast GPU: starting…'],
      ['ready', 'vast GPU: ready · $1.23/h · 0:42 · $0.86'],
      ['stopping', 'vast GPU: stopping…'],
    ];
    for (const [state, chip] of states) {
      const node = gpu.gpuChip({ shown: true, state, chip, waiting: 0 })!;
      const button = buttons(node)[0]!;
      expect(button.text()).toBe(chip);
      expect(button.has(state)).toBe(true);
    }
  });

  it('is not shown without a key and without a vast project', () => {
    expect(gpu.gpuChip({ shown: false, state: 'off', chip: 'vast GPU: off' })).toBeNull();
    expect(gpu.gpuChip(null)).toBeNull();
  });

  it('opens a panel with the GPU, price, running time, cost so far and idle time left, and Shut down', async () => {
    const node = gpu.gpuChip(ready)!;
    const panel = panelOf(node);
    expect(panel.hidden).toBe(true);
    await buttons(node)[0]!.click();
    expect(panel.hidden).toBe(false);
    expect(panel.text()).toContain('GPURTX PRO 6000 S');
    expect(panel.text()).toContain('Price$1.23/h');
    expect(panel.text()).toContain('Running0:42');
    expect(panel.text()).toContain('Cost so far$0.86');
    expect(panel.text()).toContain('Idle time left18 min');
    expect(buttons(panel).map((b) => b.text())).toEqual(['Shut down']);
  });

  it('offers Rent GPU only while no rental is active', () => {
    const offered = (state: string) => buttons(panelOf(gpu.gpuChip({ shown: true, state, chip: '', waiting: 0 })!)).map((b) => b.text());
    expect(offered('off')).toEqual(['Rent GPU']);
    expect(offered('starting')).toEqual([]);
    expect(offered('stopping')).toEqual([]);
    expect(offered('ready')).toEqual(['Shut down']);
  });

  it('offers Shut down for a rental left behind mid-boot', () => {
    const panel = panelOf(gpu.gpuChip({ shown: true, state: 'starting', chip: 'vast GPU: starting…', bootOverdue: true, waiting: 0 })!);
    expect(panel.text()).toContain('Not ready after 20 minutes, and no gpu up is waiting for it: shut it down.');
    expect(buttons(panel).map((b) => b.text())).toEqual(['Shut down']);
  });

  it('has German strings for the panel', async () => {
    const source = await readFile('packages/cli/src/board/gpu.js', 'utf8');
    expect(source).toMatch(/de: \{[\s\S]*gpuRent: 'GPU mieten'[\s\S]*gpuShutDown: 'Herunterfahren'/);
  });

  it('says that the key is missing, without an action', () => {
    const panel = panelOf(gpu.gpuChip({ shown: true, state: 'off', chip: 'vast GPU: off', missingKey: 'VAST_API_KEY is missing in .env.', waiting: 0 })!);
    expect(panel.text()).toContain('VAST_API_KEY is missing in .env.');
    expect(buttons(panel)).toEqual([]);
  });
});

describe('Rent GPU', () => {
  it('streams rented → booting → ready as the answer to the click', async () => {
    answer = ndjson([
      { step: 'rented', text: 'GPU rented: RTX PRO 6000 S at $1.23/h (rental 4242, coreslopper:demo-workspace).' },
      { step: 'booting', text: 'Booting – vast.ai downloads the MiniMax H3 models, about 12 minutes.' },
      { step: 'ready', text: 'GPU ready at https://quiet-words.trycloudflare.com after 10:00.' },
    ]);
    const node = gpu.gpuChip({ shown: true, state: 'off', chip: 'vast GPU: off', waiting: 0 })!;
    await buttons(panelOf(node))[0]!.click();
    expect(requests).toEqual([{ url: '/api/gpu/up', method: 'POST' }]);
    expect(log(node).map(([text]) => text)).toEqual([
      'GPU rented: RTX PRO 6000 S at $1.23/h (rental 4242, coreslopper:demo-workspace).',
      'Booting – vast.ai downloads the MiniMax H3 models, about 12 minutes.',
      'GPU ready at https://quiet-words.trycloudflare.com after 10:00.',
      'Refresh to update the chip.',
    ]);
    // The chip changes only on Refresh.
    expect(buttons(node)[0]!.text()).toBe('vast GPU: off');
  });

  it('shows a refusal with its G11 text', async () => {
    answer = ndjson([{ error: 'No RTX PRO 6000 S under $1.50/h. Cheapest now: $2.40/h. Raise VAST_MAX_PRICE_PER_HOUR or try later.' }]);
    const node = gpu.gpuChip({ shown: true, state: 'off', chip: 'vast GPU: off', waiting: 0 })!;
    await buttons(panelOf(node))[0]!.click();
    expect(log(node)).toEqual([['No RTX PRO 6000 S under $1.50/h. Cheapest now: $2.40/h. Raise VAST_MAX_PRICE_PER_HOUR or try later.', 'error']]);
  });
});

describe('Shut down', () => {
  it('with two pending vast items asks before it calls gpu down', async () => {
    answer = () => new Response(JSON.stringify({ shutDown: [{ instanceId: '4242', recorded: true }] }));
    confirmAnswer = false;
    const node = gpu.gpuChip({ ...ready, waiting: 2 })!;
    await buttons(panelOf(node))[0]!.click();
    expect(confirms).toEqual(['2 vast items are waiting. Shut down anyway?']);
    expect(requests).toEqual([]);

    confirmAnswer = true;
    await buttons(panelOf(node))[0]!.click();
    expect(requests).toEqual([{ url: '/api/gpu/down', method: 'POST' }]);
    expect(log(node).map(([text]) => text)).toEqual(['The GPU is shut down. Refresh to update the chip.']);
  });

  it('names what was shut down when another rental could not be', async () => {
    answer = () => new Response(JSON.stringify({ shutDown: [{ instanceId: '77', recorded: true }], error: 'rental 78: Shutting the rental down failed.' }));
    const node = gpu.gpuChip(ready)!;
    await buttons(panelOf(node))[0]!.click();
    expect(log(node)).toEqual([['rental 78: Shutting the rental down failed.', 'error'], ['The GPU is shut down. Refresh to update the chip.', '']]);
  });

  it('asks nothing when no vast item is waiting', async () => {
    answer = () => new Response(JSON.stringify({ shutDown: [{ instanceId: '4242', recorded: true }] }));
    await buttons(panelOf(gpu.gpuChip(ready)!))[0]!.click();
    expect(confirms).toEqual([]);
    expect(requests).toEqual([{ url: '/api/gpu/down', method: 'POST' }]);
  });
});

describe('the notice on the production page', () => {
  it('a vast project shows "No vast GPU is ready" with Rent GPU while no rental is ready, and not once one is', () => {
    const notice = gpu.gpuNotice({ slug: 'vast-video', vast: true }, { shown: true, state: 'off', chip: 'vast GPU: off', waiting: 0 })!;
    expect(notice.text()).toContain('No vast GPU is ready');
    expect(buttons(notice).map((b) => b.text())).toEqual(['Rent GPU']);
    expect(gpu.gpuNotice({ slug: 'vast-video', vast: true }, ready)).toBeNull();
    expect(gpu.gpuNotice({ slug: 'local-video' }, { shown: true, state: 'off', chip: '', waiting: 0 })).toBeNull();
  });

  it('offers no Rent GPU while a rental starts or stops, the state is unknown or the key is missing', () => {
    const cases: [Status, string][] = [
      [{ shown: true, state: 'starting', chip: 'vast GPU: starting…', waiting: 0 }, 'vast GPU: starting…'],
      [{ shown: true, state: 'stopping', chip: 'vast GPU: stopping…', waiting: 0 }, 'vast GPU: stopping…'],
      [{ shown: true, state: 'off', chip: 'vast GPU: unknown', error: 'fetch failed', waiting: 0 }, 'vast.ai could not be asked: fetch failed'],
      [{ shown: true, state: 'off', chip: 'vast GPU: off', missingKey: 'VAST_API_KEY is missing in .env.', waiting: 0 }, 'VAST_API_KEY is missing in .env.'],
    ];
    for (const [status, text] of cases) {
      const notice = gpu.gpuNotice({ slug: 'vast-video', vast: true }, status)!;
      expect(notice.text()).toContain('No vast GPU is ready');
      expect(notice.text()).toContain(text);
      expect(buttons(notice)).toEqual([]);
    }
  });

  it('its Rent GPU streams into the notice', async () => {
    answer = ndjson([{ step: 'rented', text: 'GPU rented.' }, { error: 'The GPU did not become ready within 20 min and was shut down; cost so far $0.40.' }]);
    const notice = gpu.gpuNotice({ slug: 'vast-video', vast: true }, { shown: true, state: 'off', chip: '', waiting: 0 })!;
    await buttons(notice)[0]!.click();
    expect(log(notice)).toEqual([['GPU rented.', ''], ['The GPU did not become ready within 20 min and was shut down; cost so far $0.40.', 'error']]);
  });

  it('the production page places the notice from the status the last load read', async () => {
    const source = await readFile('packages/cli/src/board/production.js', 'utf8');
    expect(source).toMatch(/gpuNotice\(p, gpuStatus\(\)\)/);
  });
});

describe('no polling (G9)', () => {
  it('the status is loaded on the first load and on Refresh only, and nothing redraws on a timer', async () => {
    const page = await readFile('packages/cli/src/board/gpu.js', 'utf8');
    expect(page).not.toMatch(/setInterval|setTimeout|EventSource|WebSocket/);
    const app = await readFile('packages/cli/src/board/app.js', 'utf8');
    expect(app.match(/loadGpu\(/g)).toHaveLength(1);
    // The first load and both Refresh paths read the status; a route change and a release change redraw from the last one.
    expect(app.match(/loadNav\(true\)/g)).toHaveLength(3);
    expect(app).toMatch(/onReleaseChange\(loadNav\)/);
    expect(app).toMatch(/\n  loadNav\(\);\n  return view;\n\}/);
  });

  it('loadGpu keeps the status for the views until the next load', async () => {
    answer = () => new Response(JSON.stringify(ready));
    await gpu.loadGpu();
    expect(gpu.gpuStatus()).toMatchObject({ state: 'ready' });
    answer = () => new Response(JSON.stringify({ error: 'vast.ai is down' }), { status: 500 });
    expect(await gpu.loadGpu()).toMatchObject({ state: 'off', chip: 'vast GPU: unknown', error: 'vast.ai is down' });
  });
});
