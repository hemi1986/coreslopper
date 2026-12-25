// The agent panel and the Agent chip on the page (ST-162, G13, G15): packages/cli/src/board/agent.js and the surface
// renderer packages/cli/src/board/surface.js. No DOM library is installed, so a small fake document stands in.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';


interface Waiting { total: number; owners: { scope: string; slug: string; count: number }[] }
interface Agent {
  AGENT_PANEL_KEY: string;
  agentOwner(active: string): { scope: string; slug: string } | null;
  agentChip(waiting: Waiting | null): FakeElement | null;
  renderAgentPanel(container: FakeElement, panel: unknown, now: number): void;
  showAgentPanel(container: FakeElement, active: string, reload: boolean): Promise<void>;
  loadAgentSummary(): Promise<Waiting | null>;
  agentSummary(): Waiting | null;
}
interface Surface {
  renderSurface(messages: unknown[], options: unknown): FakeElement;
  failingChecks(model: unknown): { id: string; name: string }[];
  surfaceModel(messages: unknown[]): unknown;
}
let agent: Agent;
let surface: Surface;
let local: (iso: string) => string;
let setLang: (code: string) => void;
const storage = new Map<string, string>();
const fetched: string[] = [];
let answers: Record<string, unknown> = {};

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  vi.stubGlobal('fetch', async (url: string, options?: unknown) => {
    fetched.push(url);
    const body = answers[url];
    if (typeof body === 'function') return body(url, options);
    return { ok: body !== undefined, statusText: 'not found', json: async () => body ?? { error: 'not found' } };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  agent = (await import('../packages/cli/src/board/agent.js')) as Agent;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  surface = (await import('../packages/cli/src/board/surface.js')) as Surface;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  ({ local, setLang } = await import('../packages/cli/src/board/lib.js'));
});

beforeEach(() => {
  storage.clear();
  fetched.length = 0;
  answers = {};
});

const NOW = Date.parse('2026-12-13T10:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

/** The surface of the scenario: a candidate picker over three stills and "Use this still", disabled until one is chosen. */
function stillSurface(): unknown[] {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's012-still',
        catalogId: 'urn:coreslopper:surface-catalog:1',
        components: [
          { id: 'root', component: 'Column', children: ['picker', 'use'] },
          {
            id: 'picker',
            component: 'CandidatePicker',
            candidates: ['a', 'b', 'c'].map((still) => ({ id: still, label: `Still ${still}`, file: `assets/shots/s012/${still}.png` })),
            value: { '@path': '/candidate' },
          },
          {
            id: 'use',
            component: 'Button',
            child: 'use-label',
            '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/candidate' } } } }],
            action: { event: { name: 'use', context: { candidate: { '@path': '/candidate' } } } },
          },
          { id: 'use-label', component: 'Text', text: 'Use this still' },
        ],
        dataModel: { candidate: '' },
      },
    },
  ];
}

const openQuestion = (key: string, minutes: number, by = 'terminal') => ({
  key, title: 'Shot 12: which still?', askedAt: minutesAgo(minutes), askedBy: by, surface: stillSurface(),
});

function panel(questions: unknown[], scope = 'project', slug = 'demo-song') {
  const container = new FakeElement('aside');
  agent.renderAgentPanel(container, { scope, slug, questions }, NOW);
  return container;
}

/** The page's requests go to the board's handler over the workspace, as from the board's own page. */
function board(root: string, url: string) {
  answers[url] = (path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise((done) => {
      const handler = boardHandler({ root, now: () => new Date(NOW), refresh: async () => undefined });
      const req = Object.assign(Readable.from(options.body ? [Buffer.from(options.body)] : []), {
        method: options.method ?? 'GET',
        url: path,
        headers: { host: '127.0.0.1:4848', origin: 'http://127.0.0.1:4848', ...options.headers },
      });
      const chunks: Buffer[] = [];
      const res = {
        statusCode: 200,
        setHeader() {},
        writeHead(status: number) { this.statusCode = status; return this; },
        write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
        end(chunk?: Buffer | string) {
          if (chunk) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          done({ ok: this.statusCode < 400, statusText: String(this.statusCode), json: async () => body });
        },
      };
      void handler(req as never, res as never);
    });
}

const buttons = (node: FakeElement) => node.all().filter((e) => e.tagName === 'BUTTON');
const cards = (node: FakeElement) => node.all().filter((e) => e.has('question-card'));

describe('the agent panel (G13, G15)', () => {
  it('shows an open question as a card: title, when and by whom, the stills, the action disabled until a still is chosen, and Dismiss', () => {
    const view = panel([openQuestion('s012-still', 2)]);
    expect(view.text()).toContain('Waiting for you');
    const [card] = cards(view);
    expect(card!.elements()[0]!.text()).toBe('Shot 12: which still?');
    expect(card!.text()).toContain('asked 2 min ago · terminal session');
    const images = card!.all().filter((e) => e.tagName === 'IMG');
    expect(images.map((image) => image.getAttribute('src'))).toEqual([
      '/files/demo-song/assets/shots/s012/a.png', '/files/demo-song/assets/shots/s012/b.png', '/files/demo-song/assets/shots/s012/c.png',
    ]);
    expect(card!.all().filter((e) => e.tagName === 'LABEL').map((label) => label.text().trim())).toEqual(['Still a', 'Still b', 'Still c']);
    const [use, dismiss] = buttons(card!).filter((b) => !b.has('agent-toggle'));
    expect(use!.text()).toBe('Use this still');
    expect(dismiss!.text()).toBe('Dismiss');
    expect(use!.disabled).toBe(true);
    // The disabled action names the input it waits for.
    expect(card!.text()).toContain('Missing: candidate');

    const radios = card!.all().filter((e) => e.getAttribute('type') === 'radio');
    expect(radios).toHaveLength(3);
    expect(new Set(radios.map((radio) => radio.getAttribute('name'))).size).toBe(1);
    radios[1]!.checked = true;
    radios[1]!.fire('change');
    expect(use!.disabled).toBe(false);
    expect(card!.text()).not.toContain('Missing');
  });

  it('says a board session asked, and links a shot to the contact sheet', () => {
    const question = openQuestion('s012-still', 125, 'board');
    (question.surface[0] as any).createSurface.components.push({ id: 'shot', component: 'ShotRef', shot: 's012' });
    (question.surface[0] as any).createSurface.components[0].children.unshift('shot');
    const view = panel([question]);
    expect(view.text()).toContain('asked 2 h ago · board session');
    const link = view.all().find((e) => e.has('surface-shot'))!;
    expect(link.getAttribute('href')).toBe('#/p/demo-song/contact-sheet/s012');
    expect(link.text()).toBe('Shot s012');
  });

  it('says so when nothing waits', () => {
    const view = panel([]);
    expect(view.text()).toContain('Nothing is waiting for you. An agent asks here when you need to look or listen.');
    expect(cards(view)).toEqual([]);
  });

  it('names a terminal session that works on the project, and offers no message, start or stop', () => {
    const view = new FakeElement('aside');
    agent.renderAgentPanel(view, { scope: 'project', slug: 'demo-song', questions: [], claim: { since: minutesAgo(40), lastActivity: minutesAgo(3) } }, NOW);
    expect(view.all().find((e) => e.has('session-claim'))!.text()).toMatch(/^A session is active in the terminal \(last active .* ago\)\.$/);
    expect(view.all().filter((e) => e.tagName === 'TEXTAREA')).toEqual([]);
    expect(buttons(view).map((e) => e.className)).toEqual(['small agent-toggle']);
    expect(panel([]).all().some((e) => e.has('session-claim'))).toBe(false);
  });

  it('shows a question it cannot show with its reason and only Dismiss', () => {
    const view = panel([{ key: 's013-still', unreadable: 'review/questions/s013-still.json is not valid JSON: Unexpected end of JSON input.' }]);
    const [card] = cards(view);
    expect(card!.text()).toMatch(/^This question cannot be shown: review\/questions\/s013-still\.json is not valid JSON/);
    expect(buttons(card!).map((b) => b.text())).toEqual(['Dismiss']);
  });

  it('shows the oldest five of more questions and "Show all (<n>)" for the rest', () => {
    const view = panel([1, 2, 3, 4, 5, 6, 7].map((n) => openQuestion(`q${n}`, 10 - n)));
    expect(cards(view).map((card) => card.getAttribute('data-key'))).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    const more = buttons(view).find((b) => b.text() === 'Show all (7)')!;
    more.fire('click');
    expect(cards(view)).toHaveLength(7);
    expect(buttons(view).some((b) => b.text().startsWith('Show all'))).toBe(false);
  });

  it('collapses and expands in place, keeps that in the browser, and keeps what the user picked', () => {
    const view = panel([openQuestion('s012-still', 2)]);
    const toggle = () => buttons(view).find((b) => b.has('agent-toggle'))!;
    const content = () => view.all().find((e) => e.has('agent-waiting'))!;
    const radio = view.all().filter((e) => e.getAttribute('type') === 'radio')[1]!;
    radio.checked = true;
    radio.fire('change');
    const card = cards(view)[0];
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    toggle().fire('click');
    expect(storage.get(agent.AGENT_PANEL_KEY)).toBe('closed');
    expect(view.has('collapsed')).toBe(true);
    expect(content().hidden).toBe(true);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().text()).toBe('‹ Agent · 1');
    // A new panel opens as the browser last left it.
    expect(panel([openQuestion('s012-still', 2)]).has('collapsed')).toBe(true);
    toggle().fire('click');
    expect(storage.get(agent.AGENT_PANEL_KEY)).toBe('open');
    expect(view.has('collapsed')).toBe(false);
    expect(content().hidden).toBe(false);
    // Nothing was drawn again: the same card, with the still the user chose.
    expect(cards(view)[0]).toBe(card);
    expect(radio.checked).toBe(true);
    expect(buttons(card!).find((b) => b.text() === 'Use this still')!.disabled).toBe(false);
  });

  it('uses the series files for a series and links no shot', () => {
    const question = openQuestion('s012-still', 2);
    (question.surface[0] as any).createSurface.components.push({ id: 'shot', component: 'ShotRef', shot: 's012' });
    (question.surface[0] as any).createSurface.components[0].children.unshift('shot');
    const view = panel([question], 'series', 'night-shift');
    expect(view.all().find((e) => e.tagName === 'IMG')!.getAttribute('src')).toBe('/series-files/night-shift/assets/shots/s012/a.png');
    expect(view.all().find((e) => e.has('surface-shot'))!.tagName).toBe('SPAN');
  });

  it('belongs to a project\'s views and a series, and loads once per project unless reloaded', async () => {
    expect(agent.agentOwner('project:demo-song')).toEqual({ scope: 'projects', slug: 'demo-song' });
    expect(agent.agentOwner('release:demo-song')).toEqual({ scope: 'projects', slug: 'demo-song' });
    expect(agent.agentOwner('review:demo-song')).toEqual({ scope: 'projects', slug: 'demo-song' });
    expect(agent.agentOwner('series:night-shift')).toEqual({ scope: 'series', slug: 'night-shift' });
    expect(agent.agentOwner('overview')).toBeNull();
    expect(agent.agentOwner('characters')).toBeNull();

    answers['/api/agent/projects/demo-song'] = { scope: 'project', slug: 'demo-song', questions: [] };
    const container = new FakeElement('aside');
    await agent.showAgentPanel(container, 'project:demo-song', true);
    expect(container.hidden).toBe(false);
    expect(container.text()).toContain('Nothing is waiting for you.');
    await agent.showAgentPanel(container, 'review:demo-song', false);
    expect(fetched).toEqual(['/api/agent/projects/demo-song']);
    await agent.showAgentPanel(container, 'review:demo-song', true);
    expect(fetched).toHaveLength(2);
    await agent.showAgentPanel(container, 'overview', false);
    expect(container.hidden).toBe(true);
    expect(container.children).toEqual([]);
  });
});

describe('the Agent chip (G11 amended)', () => {
  it('counts what waits and lists each project with its count, linking to its agent panel', () => {
    const chip = agent.agentChip({ total: 3, owners: [{ scope: 'project', slug: 'demo-meme', count: 1 }, { scope: 'project', slug: 'demo-song', count: 2 }] })!;
    const button = chip.all().find((e) => e.tagName === 'BUTTON')!;
    expect(button.text()).toBe('Agent: 3 waiting');
    const list = chip.all().find((e) => e.has('agent-list'))!;
    expect(list.hidden).toBe(true);
    button.fire('click');
    expect(list.hidden).toBe(false);
    const links = list.all().filter((e) => e.tagName === 'A');
    expect(links.map((link) => [link.text(), link.getAttribute('href'), link.parent!.text()])).toEqual([
      ['demo-meme', '#/p/demo-meme', 'demo-meme1'],
      ['demo-song', '#/p/demo-song', 'demo-song2'],
    ]);
    // A link opens that project's panel, even one the user collapsed – also the panel on screen, without a new address.
    storage.set(agent.AGENT_PANEL_KEY, 'closed');
    const onScreen = panel([openQuestion('s012-still', 2)]);
    expect(onScreen.has('collapsed')).toBe(true);
    links[1]!.fire('click');
    expect(storage.get(agent.AGENT_PANEL_KEY)).toBe('open');
    expect(onScreen.has('collapsed')).toBe(false);
    expect(onScreen.all().find((e) => e.has('agent-waiting'))!.hidden).toBe(false);
    expect(list.hidden).toBe(true);
  });

  it('links a series to its page', () => {
    const chip = agent.agentChip({ total: 1, owners: [{ scope: 'series', slug: 'night-shift', count: 1 }] })!;
    expect(chip.all().find((e) => e.tagName === 'A')!.getAttribute('href')).toBe('#/s/night-shift');
  });

  it('is not shown while nothing waits', () => {
    expect(agent.agentChip({ total: 0, owners: [] })).toBeNull();
    expect(agent.agentChip(null)).toBeNull();
  });

  it('sits in the top bar beside the GPU chip, and the panel beside main on the page', async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const nav = await import('../packages/cli/src/board/nav.js');
    const bar = new FakeElement('header');
    nav.renderNav(bar, 'overview', false, () => undefined, null, { total: 3, owners: [{ scope: 'project', slug: 'demo-song', count: 3 }] });
    expect(bar.all().filter((e) => e.tagName === 'BUTTON').map((b) => b.text()).slice(-2)).toEqual(['↻ Refresh', 'Agent: 3 waiting']);
    const empty = new FakeElement('header');
    nav.renderNav(empty, 'overview', false, () => undefined, null, { total: 0, owners: [] });
    expect(empty.text()).not.toContain('Agent');
    const page = await readFile(new URL('../packages/cli/src/board/index.html', import.meta.url), 'utf8');
    expect(page).toMatch(/<main id="main"><\/main>\s*<aside class="agent-panel" id="agent"/);
  });
});

describe('the surface renderer', () => {
  const render = (components: unknown[], dataModel: unknown = {}, more: unknown[] = []) =>
    surface.renderSurface(
      [{ version: '1.0', createSurface: { surfaceId: 'x', catalogId: 'urn:coreslopper:surface-catalog:1', components, dataModel } }, ...more],
      { file: (path: string) => `/files/p/${path}`, name: 'q' },
    );
  const button = (id: string, checks: unknown[] = []) => [
    { id, component: 'Button', child: `${id}-label`, ...(checks.length ? { '@checks': checks } : {}), action: { event: { name: id } } },
    { id: `${id}-label`, component: 'Text', text: id },
  ];
  const required = (path: string, message?: string) => ({ condition: { '@call': 'required', args: { value: { '@path': path } } }, ...(message ? { message } : {}) });

  it('binds a text field to the data and disables every Button while a required input is empty, naming it by its label', () => {
    const view = render([
      { id: 'root', component: 'Column', children: ['note', 'go', 'skip'] },
      { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' }, '@checks': [required('/note')] },
      ...button('go'),
      ...button('skip'),
    ], { note: '' });
    const actions = buttons(view);
    expect(actions.map((b) => [b.text(), b.disabled])).toEqual([['go', true], ['skip', true]]);
    expect(view.text()).toContain('Missing: Note');
    const input = view.all().find((e) => e.tagName === 'INPUT')!;
    input.value = 'warmer light';
    input.fire('input');
    expect(actions.map((b) => b.disabled)).toEqual([false, false]);
  });

  it('names the input by the check\'s message, or by the label of the input bound to the checked value', () => {
    const model = surface.surfaceModel([{ version: '1.0', createSurface: { surfaceId: 'x', components: [
      { id: 'root', component: 'Column', children: ['pick', 'go', 'other'] },
      { id: 'pick', component: 'ChoicePicker', label: 'Voice', options: [{ label: 'A', value: 'a' }], value: { '@path': '/voice' } },
      ...button('go', [required('/voice')]),
      ...button('other', [required('/mood', 'Pick a mood')]),
    ], dataModel: {} } }]);
    expect(surface.failingChecks(model)).toEqual([{ id: 'go', name: 'Voice' }, { id: 'other', name: 'Pick a mood' }]);
  });

  it('applies updateComponents and updateDataModel in order, and shows bound texts as written', () => {
    const view = render(
      [{ id: 'root', component: 'Column', children: ['a'] }, { id: 'a', component: 'Text', text: 'old' }],
      { mood: 'calm' },
      [
        { version: '1.0', updateComponents: { surfaceId: 'x', components: [{ id: 'a', component: 'Text', text: { '@path': '/mood' } }] } },
        { version: '1.0', updateDataModel: { surfaceId: 'x', path: '/mood', value: '<b>dark</b>' } },
      ],
    );
    expect(view.text()).toBe('<b>dark</b>');
    expect(view.all().some((e) => e.tagName === 'B')).toBe(false);
  });

  it('draws the media in the board\'s players: an image that opens large, a video, an audio player', () => {
    const large: string[] = [];
    const view = surface.renderSurface([{ version: '1.0', createSurface: { surfaceId: 'x', components: [
      { id: 'root', component: 'Row', children: ['img', 'vid', 'aud'] },
      { id: 'img', component: 'Image', url: 'assets/a.png', description: 'A still' },
      { id: 'vid', component: 'Video', url: 'renders/cut.mp4', posterUrl: 'assets/a.png' },
      { id: 'aud', component: 'AudioPlayer', url: 'assets/take.wav', description: 'Take 2' },
    ] } }], { file: (path: string) => `/files/p/${path}`, openLarge: (src: string) => large.push(src) });
    const image = view.all().find((e) => e.tagName === 'IMG')!;
    expect(image.getAttribute('alt')).toBe('A still');
    image.fire('click');
    expect(large).toEqual(['/files/p/assets/a.png']);
    expect(view.all().find((e) => e.tagName === 'VIDEO')!.getAttribute('poster')).toBe('/files/p/assets/a.png');
    expect(view.all().find((e) => e.tagName === 'AUDIO')!.getAttribute('src')).toBe('/files/p/assets/take.wav');
    expect(view.text()).toContain('Take 2');
  });

  it('writes a multiple choice and a multiple candidate pick as lists', () => {
    const view = render([
      { id: 'root', component: 'Column', children: ['moods', 'takes', 'go'] },
      { id: 'moods', component: 'ChoicePicker', variant: 'multipleSelection', options: [{ label: 'Calm', value: 'calm' }, { label: 'Dark', value: 'dark' }], value: { '@path': '/moods' } },
      { id: 'takes', component: 'CandidatePicker', multiple: true, candidates: [{ id: 't1', label: 'Take 1', file: 'assets/t1.wav' }, { id: 't2', label: 'Take 2', file: 'assets/t2.wav' }], value: { '@path': '/takes' } },
      ...button('go', [required('/moods', 'Moods'), required('/takes', 'Takes')]),
    ], { moods: [], takes: [] });
    const boxes = view.all().filter((e) => e.getAttribute('type') === 'checkbox');
    expect(view.text()).toContain('Missing: Moods, Takes');
    for (const index of [1, 3]) { boxes[index]!.checked = true; boxes[index]!.fire('change'); }
    expect(buttons(view)[0]!.disabled).toBe(false);
    boxes[1]!.checked = false;
    boxes[1]!.fire('change');
    expect(view.text()).toContain('Missing: Moods');
  });

  it('never writes through __proto__, constructor or prototype: not by a data update, not by an input', () => {
    const view = render(
      [
        { id: 'root', component: 'Column', children: ['a', 'b', 'c'] },
        { id: 'a', component: 'TextField', label: 'A', value: { '@path': '/__proto__/typed' } },
        { id: 'b', component: 'CheckBox', label: 'B', value: { '@path': '/constructor/prototype/ticked' } },
        { id: 'c', component: 'TextField', label: 'C', value: { '@path': '/note' } },
      ],
      {},
      [
        { version: '1.0', updateDataModel: { surfaceId: 'x', path: '/__proto__/polluted', value: 'yes' } },
        { version: '1.0', updateDataModel: { surfaceId: 'x', path: '/constructor/prototype/polluted', value: 'yes' } },
        { version: '1.0', updateDataModel: { surfaceId: 'x', path: '/a/__proto__/polluted', value: 'yes' } },
      ],
    );
    const [typed, note] = view.all().filter((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'text');
    typed!.value = 'yes';
    typed!.fire('input');
    const box = view.all().find((e) => e.getAttribute('type') === 'checkbox')!;
    box.checked = true;
    box.fire('change');
    note!.value = 'fine';
    note!.fire('input');
    const plain: Record<string, unknown> = {};
    expect(plain.polluted).toBeUndefined();
    expect(plain.typed).toBeUndefined();
    expect(plain.ticked).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('takes a component id such as "constructor" as an id only', () => {
    const view = render([{ id: 'root', component: 'Column', children: ['constructor'] }, { id: 'constructor', component: 'Text', text: 'shown' }]);
    expect(view.text()).toBe('shown');
    expect(render([{ id: 'root', component: 'Column', children: ['toString'] }]).text()).toBe('');
  });

  it('builds DOM nodes and never HTML', async () => {
    const source = await readFile(new URL('../packages/cli/src/board/surface.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
  });
});

describe('answering a board question on the page (CMD-AnswerBoardQuestion)', () => {
  const temporary: string[] = [];
  afterEach(() => {
    for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** "demo-song" with the stills of shot 12 and the open question "s012-still": a required still, a note, "Use this still". */
  function demoSong(): { root: string; dir: string; question: Record<string, unknown> } {
    const root = mkdtempSync(join(tmpdir(), 'coreslopper-answer-page-'));
    temporary.push(root);
    const dir = join(root, 'projects', 'demo-song');
    mkdirSync(join(dir, 'assets', 'shots', 's012'), { recursive: true });
    mkdirSync(join(dir, 'review', 'questions'), { recursive: true });
    writeFileSync(join(dir, 'project.yaml'), 'slug: demo-song\n');
    for (const still of ['a', 'b', 'c']) writeFileSync(join(dir, 'assets', 'shots', 's012', `${still}.png`), still);
    const surface = stillSurface() as { createSurface: { components: Record<string, any>[]; dataModel: Record<string, unknown> } }[];
    const { components } = surface[0]!.createSurface;
    components[0]!.children = ['picker', 'note', 'use'];
    components.splice(2, 0, { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' } });
    components[3]!['@checks'][0].message = 'Still';
    components[3]!.action.event.context.note = { '@path': '/note' };
    surface[0]!.createSurface.dataModel = { candidate: '', note: '' };
    const question = { key: 's012-still', title: 'Shot 12: which still?', surface, asked_at: minutesAgo(2), asked_by: 'terminal', status: 'open' };
    writeFileSync(join(dir, 'review', 'questions', 's012-still.json'), JSON.stringify(question));
    return { root, dir, question };
  }

  it('ST-163: The user chooses a still and adds a note', async () => {
    const { root, dir, question } = demoSong();
    board(root, '/api/agent/projects/demo-song/questions/s012-still/answer');
    answers['/api/agent'] = { total: 0, owners: [] };
    const view = panel([{ key: 's012-still', title: question.title, askedAt: question.asked_at, askedBy: 'terminal', surface: question.surface }]);
    const [card] = cards(view);
    const radios = card!.all().filter((e) => e.getAttribute('type') === 'radio');
    radios[1]!.checked = true;
    radios[1]!.fire('change');
    const note = card!.all().find((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'text')!;
    note.value = 'warmer light';
    note.fire('input');
    const use = buttons(card!).find((b) => b.text() === 'Use this still')!;
    expect(use.disabled).toBe(false);
    use.fire('click');
    await vi.waitFor(() => expect(card!.has('answered')).toBe(true));

    const stored = JSON.parse(readFileSync(join(dir, 'review', 'questions', 's012-still.json'), 'utf8'));
    expect(stored).toMatchObject({
      status: 'answered',
      answer: { action: 'use', context: { candidate: 'b', note: 'warmer light' }, data: { candidate: 'b', note: 'warmer light' } },
      answered_at: new Date(NOW).toISOString(),
    });
    expect(stored.surface).toEqual(question.surface);
    // The card reads what was answered, and when, and offers nothing more.
    expect(card!.text()).toContain(`Answered ${local(new Date(NOW).toISOString())}: Use this still`);
    expect(buttons(card!)).toEqual([]);
    // The question no longer waits: the Agent chip reads what waits again.
    await vi.waitFor(() => expect(fetched).toContain('/api/agent'));
  });

  it('says why an answer was refused and keeps what the user chose and typed', async () => {
    answers['/api/agent/series/night-shift/questions/s012-still/answer'] = async (_url: string, options: { body: string }) => {
      expect(JSON.parse(options.body)).toEqual({ action: 'use', data: { candidate: 'c' }, askedAt: minutesAgo(2) });
      return { ok: false, statusText: '400', json: async () => ({ error: 'This question was dismissed.' }) };
    };
    const view = panel([openQuestion('s012-still', 2)], 'series', 'night-shift');
    const [card] = cards(view);
    const radios = card!.all().filter((e) => e.getAttribute('type') === 'radio');
    radios[2]!.checked = true;
    radios[2]!.fire('change');
    const use = buttons(card!).find((b) => b.text() === 'Use this still')!;
    use.fire('click');
    await vi.waitFor(() => expect(card!.text()).toContain('This question was dismissed.'));
    expect(card!.has('answered')).toBe(false);
    expect(radios[2]!.checked).toBe(true);
    expect(cards(view)[0]).toBe(card);
    expect(buttons(card!).map((b) => b.text())).toEqual(['Use this still', 'Dismiss']);
    await vi.waitFor(() => expect(use.disabled).toBe(false));
  });

  it('says a refusal in the board\'s language by its reason, and the board\'s own text for any other', async () => {
    const url = '/api/agent/projects/demo-song/questions/s012-still/answer';
    const refuse = (body: unknown) => {
      answers[url] = async () => ({ ok: false, statusText: '400', json: async () => body });
    };
    const refusal = async () => {
      const [card] = cards(panel([openQuestion('s012-still', 2)]));
      const radio = card!.all().filter((e) => e.getAttribute('type') === 'radio')[0]!;
      radio.checked = true;
      radio.fire('change');
      buttons(card!).find((b) => b.text() === 'Use this still')!.fire('click');
      await vi.waitFor(() => expect(card!.all().find((e) => e.getAttribute('role') === 'alert')!.hidden).toBe(false));
      return card!.all().find((e) => e.getAttribute('role') === 'alert')!.text();
    };
    try {
      refuse({ error: 'Still is required. Note is required.', reason: 'required', names: ['Still', 'Note'] });
      expect(await refusal()).toBe('Still is required. Note is required.');
      setLang('de');
      expect(await refusal()).toBe('Still ist erforderlich. Note ist erforderlich.');
      refuse({ error: 'This question was already answered.', reason: 'answered', names: [] });
      expect(await refusal()).toBe('Diese Frage wurde schon beantwortet.');
      refuse({ error: 'The question changed since it was shown. Refresh and answer again.', reason: 'changed', names: [] });
      expect(await refusal()).toBe('Die Frage hat sich geändert, seit sie angezeigt wurde. Aktualisieren und erneut antworten.');
      refuse({ error: 'No question "s012-still" in this project.', reason: 'no-question', names: ['s012-still'] });
      expect(await refusal()).toBe('Keine Frage „s012-still“ in diesem Projekt.');
      // No reason the page knows: the board's own text.
      refuse({ error: 'review/questions/s012-still.json: its surface is no longer valid: …' });
      expect(await refusal()).toBe('review/questions/s012-still.json: its surface is no longer valid: …');
    } finally {
      setLang('en');
    }
  });

  it('keeps the action disabled after a refusal when a required input was emptied meanwhile', async () => {
    let refuse: () => void = () => undefined;
    answers['/api/agent/projects/demo-song/questions/note/answer'] = () =>
      new Promise((done) => { refuse = () => done({ ok: false, statusText: '400', json: async () => ({ error: 'This question was dismissed.', reason: 'dismissed', names: [] }) }); });
    const question = openQuestion('note', 2);
    question.surface = [{ version: '1.0', createSurface: { surfaceId: 'note', catalogId: 'urn:coreslopper:surface-catalog:1', components: [
      { id: 'root', component: 'Column', children: ['note', 'go'] },
      { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' }, '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/note' } } } }] },
      { id: 'go', component: 'Button', child: 'go-label', action: { event: { name: 'go' } } },
      { id: 'go-label', component: 'Text', text: 'Go' },
    ], dataModel: { note: '' } } }];
    const [card] = cards(panel([question]));
    const input = card!.all().find((e) => e.tagName === 'INPUT')!;
    const go = buttons(card!).find((b) => b.text() === 'Go')!;
    input.value = 'warm';
    input.fire('input');
    go.fire('click');
    expect(go.disabled).toBe(true);
    input.value = '';
    input.fire('input');
    refuse();
    await vi.waitFor(() => expect(card!.text()).toContain('This question was dismissed.'));
    await new Promise((done) => setTimeout(done, 0));
    expect(go.disabled).toBe(true);
    expect(card!.text()).toContain('Missing: Note');
  });
});

describe('dismissing a board question on the page (CMD-DismissBoardQuestion)', () => {
  const temporary: string[] = [];
  afterEach(() => {
    for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** "demo-song" with the stills of shot 12; the page's reads and Dismiss go to the board over it. */
  function demoSong(): { root: string; questions: string } {
    const root = mkdtempSync(join(tmpdir(), 'coreslopper-dismiss-page-'));
    temporary.push(root);
    const dir = join(root, 'projects', 'demo-song');
    const questions = join(dir, 'review', 'questions');
    mkdirSync(join(dir, 'assets', 'shots', 's012'), { recursive: true });
    mkdirSync(questions, { recursive: true });
    writeFileSync(join(dir, 'project.yaml'), 'slug: demo-song\n');
    for (const still of ['a', 'b', 'c']) writeFileSync(join(dir, 'assets', 'shots', 's012', `${still}.png`), still);
    for (const url of ['/api/agent', '/api/agent/projects/demo-song', '/api/agent/projects/demo-song/questions/s012-still/dismiss', '/api/agent/projects/demo-song/questions/s013-still/dismiss']) board(root, url);
    return { root, questions };
  }

  /** The panel of "demo-song" as the board serves it, and the top bar with the Agent chip as last read. */
  async function page() {
    await agent.loadAgentSummary();
    const container = new FakeElement('aside');
    await agent.showAgentPanel(container, 'project:demo-song', true);
    return container;
  }
  const topBar = async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const nav = await import('../packages/cli/src/board/nav.js');
    const bar = new FakeElement('header');
    nav.renderNav(bar, 'overview', false, () => undefined, null, agent.agentSummary());
    return bar.text();
  };
  const dismissOf = (card: FakeElement) => buttons(card).find((b) => b.text() === 'Dismiss')!;
  const EMPTY = 'Nothing is waiting for you. An agent asks here when you need to look or listen.';

  it('ST-164: The user dismisses an open question', async () => {
    const { questions } = demoSong();
    const file = join(questions, 's012-still.json');
    writeFileSync(file, JSON.stringify({ key: 's012-still', title: 'Shot 12: which still?', surface: stillSurface(), asked_at: minutesAgo(2), asked_by: 'terminal', status: 'open' }));
    const view = await page();
    expect(await topBar()).toContain('Agent: 1 waiting');
    const [card] = cards(view);

    dismissOf(card!).fire('click');

    await vi.waitFor(() => expect(cards(view)).toEqual([]));
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ status: 'dismissed', dismissed_at: new Date(NOW).toISOString() });
    expect(view.text()).toContain(EMPTY);
    await vi.waitFor(() => expect(agent.agentSummary()).toMatchObject({ total: 0, owners: [] }));
    expect(await topBar()).not.toContain('Agent');
  });

  it('ST-164: A question file the board cannot read is moved aside', async () => {
    const { questions } = demoSong();
    writeFileSync(join(questions, 's013-still.json'), '{"key": "s013-still", ');
    const view = await page();
    const [card] = cards(view);
    expect(card!.has('unreadable')).toBe(true);

    dismissOf(card!).fire('click');

    await vi.waitFor(() => expect(cards(view)).toEqual([]));
    expect(existsSync(join(questions, 's013-still.json'))).toBe(false);
    expect(readFileSync(join(questions, 'unreadable', 's013-still.json'), 'utf8')).toBe('{"key": "s013-still", ');
    // The project has no open board question: the board's panel reads empty, and nothing waits for the chip.
    expect((await page()).text()).toContain(EMPTY);
    expect(agent.agentSummary()).toMatchObject({ total: 0, owners: [] });
  });

  it('says why a dismissal was refused, in the board\'s language, and keeps the card', async () => {
    const url = '/api/agent/series/night-shift/questions/s012-still/dismiss';
    answers[url] = async (_url: string, options: { method: string; body: string }) => {
      expect(options.method).toBe('POST');
      // The card names the question it shows.
      expect(JSON.parse(options.body)).toEqual({ askedAt: minutesAgo(2) });
      return { ok: false, statusText: '400', json: async () => ({ error: 'This question was already answered.', reason: 'answered', names: [] }) };
    };
    setLang('de');
    try {
      const view = panel([openQuestion('s012-still', 2)], 'series', 'night-shift');
      const [card] = cards(view);
      buttons(card!).find((b) => b.text() === 'Verwerfen')!.fire('click');
      await vi.waitFor(() => expect(card!.text()).toContain('Diese Frage wurde schon beantwortet.'));
      expect(cards(view)).toEqual([card]);
    } finally {
      setLang('en');
    }
    expect(fetched).not.toContain('/api/agent');
  });

  it('moves the next question up when a shown one is dismissed, and counts what is left', async () => {
    answers['/api/agent'] = { total: 5, owners: [{ scope: 'project', slug: 'demo-song', count: 5 }] };
    const keys = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'];
    for (const key of keys) answers[`/api/agent/projects/demo-song/questions/${key}/dismiss`] = { key, status: 'dismissed', dismissedAt: new Date(NOW).toISOString() };
    const view = panel(keys.map((key, i) => openQuestion(key, 10 - i)));
    const shownKeys = () => cards(view).map((card) => card.getAttribute('data-key'));
    const more = () => buttons(view).find((b) => b.has('agent-more'));
    expect(shownKeys()).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    expect(more()!.text()).toBe('Show all (7)');
    dismissOf(cards(view)[1]!).fire('click');
    await vi.waitFor(() => expect(shownKeys()).toEqual(['q1', 'q3', 'q4', 'q5', 'q6']));
    expect(more()!.text()).toBe('Show all (6)');
    dismissOf(cards(view)[0]!).fire('click');
    await vi.waitFor(() => expect(shownKeys()).toEqual(['q3', 'q4', 'q5', 'q6', 'q7']));
    expect(more()).toBeUndefined();
    // Collapsed, the switch counts the questions left.
    view.all().find((e) => e.has('agent-toggle'))!.fire('click');
    expect(view.all().find((e) => e.has('agent-toggle'))!.text()).toBe('‹ Agent · 5');
  });
});
