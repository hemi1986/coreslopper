// The board page updates live (POL-AnnounceBoardChanges, ST-166, G12): packages/cli/src/board/live.js – the channel, its
// loss and return, which part of the page an announcement concerns, and the rule "never under the user's hands" – with
// the agent panel, the Agent chip and the top bar it drives. No DOM library is installed, so a small fake document stands in.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

type Event = { kind: string; project: string };
interface Reloader {
  change(events: Event[]): void;
  back(): void;
  now(area: string): void;
  retry(): void;
  forget(area?: string): void;
  stale(area: string): boolean;
}
interface ReloaderDeps {
  active(): string;
  busy(area: string): boolean;
  reload(area: string, now?: boolean): unknown;
  notice(area: string, shown: boolean): void;
}
interface Live {
  RECONNECT_FIRST: number;
  RECONNECT_MAX: number;
  GATHER: number;
  reconnectDelay(failures: number): number;
  openLive(on: { change(events: Event[]): void; lost(lost: boolean): void; back(): void }, deps: unknown): { close(): void } | null;
  liveReloads(events: Event[] | null, active: string): { nav: boolean; panel: boolean; main: boolean };
  liveReloader(deps: ReloaderDeps): Reloader;
  wireLive(options: unknown): { reloader: Reloader; channel: unknown; routed(redrawPanel: boolean): void };
}
interface Agent {
  showAgentPanel(container: FakeElement, active: string, reload: boolean): Promise<void>;
  loadAgentSummary(): Promise<unknown>;
  agentSummary(): unknown;
}
interface Nav {
  viewBusy(main: unknown): boolean;
  renderNav(container: FakeElement, active: string, kept: boolean, onRefresh: () => void, gpu?: unknown, agent?: unknown, liveLost?: boolean): void;
  liveBusy(main: unknown): boolean;
  watchEdits(container: FakeElement): void;
}
let live: Live;
let agent: Agent;
let nav: Nav;
let setLang: (code: string) => void;
let handler: ReturnType<typeof boardHandler> | undefined;
const storage = new Map<string, string>();

const NOW = Date.parse('2026-12-13T10:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const temporary: string[] = [];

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
  // The page's requests go to the board's handler over the workspace, as from the board's own page.
  vi.stubGlobal('fetch', (path: string) => new Promise((done) => {
    const req = Object.assign(Readable.from([]), { method: 'GET', url: path, headers: { host: '127.0.0.1:4848' } });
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
    void handler!(req as never, res as never);
  }));
  // @ts-expect-error the board's page modules are plain JS without type declarations
  live = (await import('../packages/cli/src/board/live.js')) as Live;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  agent = (await import('../packages/cli/src/board/agent.js')) as Agent;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  nav = (await import('../packages/cli/src/board/nav.js')) as Nav;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  ({ setLang } = await import('../packages/cli/src/board/lib.js'));
});

beforeEach(() => {
  storage.clear();
  setLang('en');
});
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** "demo-song" with the stills of shot 12; `ask` writes an open board question with a still picker and a note field. */
function demoSong() {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-live-page-'));
  temporary.push(root);
  const dir = join(root, 'projects', 'demo-song');
  mkdirSync(join(dir, 'assets', 'shots', 's012'), { recursive: true });
  mkdirSync(join(dir, 'review', 'questions'), { recursive: true });
  writeFileSync(join(dir, 'project.yaml'), 'slug: demo-song\n');
  for (const still of ['a', 'b', 'c']) writeFileSync(join(dir, 'assets', 'shots', 's012', `${still}.png`), still);
  handler = boardHandler({ root, now: () => new Date(NOW), refresh: async () => undefined, agent: { claudeBin: () => undefined } });
  const ask = (key: string, minutes: number) => {
    const surface = [{
      version: '1.0',
      createSurface: {
        surfaceId: key,
        catalogId: 'urn:coreslopper:surface-catalog:1',
        components: [
          { id: 'root', component: 'Column', children: ['picker', 'note', 'use'] },
          {
            id: 'picker',
            component: 'CandidatePicker',
            candidates: ['a', 'b', 'c'].map((still) => ({ id: still, label: `Still ${still}`, file: `assets/shots/s012/${still}.png` })),
            value: { '@path': '/candidate' },
          },
          { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' } },
          {
            id: 'use',
            component: 'Button',
            child: 'use-label',
            '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/candidate' } } }, message: 'Still' }],
            action: { event: { name: 'use', context: { candidate: { '@path': '/candidate' } } } },
          },
          { id: 'use-label', component: 'Text', text: 'Use this still' },
        ],
        dataModel: { candidate: '', note: '' },
      },
    }];
    writeFileSync(join(dir, 'review', 'questions', `${key}.json`), JSON.stringify({
      key, title: `Question ${key}`, surface, asked_at: minutesAgo(minutes), asked_by: 'terminal', status: 'open',
    }));
  };
  return { root, dir, ask };
}

/** An EventSource the test drives, and timers it advances. */
class FakeEventSource {
  static all: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  listeners = new Map<string, ((message: { data: string }) => void)[]>();
  constructor(public url: string) { FakeEventSource.all.push(this); }
  addEventListener(type: string, fn: (message: { data: string }) => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  close() { this.closed = true; }
  open() { this.onopen?.(); }
  fail() { this.onerror?.(); }
  send(event: Event) { for (const fn of this.listeners.get('change') ?? []) fn({ data: JSON.stringify(event) }); }
}

function clock() {
  let now = 0;
  const timers: { id: number; at: number; fn: () => void }[] = [];
  let next = 1;
  return {
    setTimeout: (fn: () => void, ms: number) => { timers.push({ id: next, at: now + ms, fn }); return next++; },
    clearTimeout: (id: number) => { const at = timers.findIndex((timer) => timer.id === id); if (at >= 0) timers.splice(at, 1); },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const due = timers[0];
        if (!due || due.at > end) break;
        timers.shift();
        now = due.at;
        due.fn();
      }
      now = end;
    },
    get now() { return now; },
  };
}

/** The user types into a field: its value, the input event, and the page's listener on the container. */
function type(container: FakeElement, field: FakeElement, text: string) {
  field.value = text;
  field.fire('input');
  for (const listener of container.listeners.get('input') ?? []) listener({ target: field });
}

const cards = (node: FakeElement) => node.all().filter((e) => e.has('question-card'));
const noteField = (card: FakeElement) => card.all().find((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'text')!;

/** The page's live wiring (live.js `wireLive`, as app.js calls it) over fake containers, a fake stream and a clock. */
function page(active: string) {
  FakeEventSource.all = [];
  const time = clock();
  const main = new FakeElement('main');
  const panel = new FakeElement('aside');
  const bar = new FakeElement('header');
  const mainNotice = new FakeElement('div');
  mainNotice.hidden = true;
  const reloads: string[] = [];
  const doc = { listeners: new Map<string, (() => void)[]>(), addEventListener(type: string, fn: () => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }, fire(type: string) { for (const fn of this.listeners.get(type) ?? []) fn(); } };
  class Observer { constructor(public callback: () => void) { observers.push(this); } observe() {} }
  const observers: Observer[] = [];
  let lost = false;
  let key = active;
  const drawBar = () => nav.renderNav(bar, key, false, () => undefined, undefined, agent.agentSummary(), lost);
  const wired = live.wireLive({
    active: () => key,
    main,
    panel,
    mainNotice,
    reloadMain: () => { reloads.push('main'); },
    reloadNav: () => agent.loadAgentSummary().then(drawBar),
    lost: (value: boolean) => { lost = value; drawBar(); },
    deps: { EventSource: FakeEventSource, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, document: doc, MutationObserver: Observer },
  });
  const source = () => FakeEventSource.all.at(-1)!;
  return {
    main, panel, bar, mainNotice, reloads, wired, time, doc, observers, drawBar,
    source,
    /** The board announces: the events arrive on the stream and are handled once the gathering window has passed. */
    announce(...events: Event[]) { source().open(); for (const event of events) source().send(event); time.advance(live.GATHER); },
    go(next: string) { key = next; },
    panelNotice: () => panel.elements().find((e) => e.has('live-notice')),
  };
}

describe('which part of the page an announcement concerns', () => {
  it('reloads the overview and the project list for any project, a project\'s views for that project only, and a series for any', () => {
    const state = [{ kind: 'state', project: 'demo-song' }];
    expect(live.liveReloads(state, 'overview')).toEqual({ nav: false, panel: false, main: true });
    expect(live.liveReloads(state, 'projects')).toEqual({ nav: false, panel: false, main: true });
    expect(live.liveReloads(state, 'project:demo-song')).toEqual({ nav: false, panel: false, main: true });
    expect(live.liveReloads(state, 'review:demo-song').main).toBe(true);
    expect(live.liveReloads(state, 'project:other-song').main).toBe(false);
    expect(live.liveReloads(state, 'series:night-shift').main).toBe(true);
    expect(live.liveReloads(state, 'characters').main).toBe(false);
    expect(live.liveReloads(state, 'calendar').main).toBe(false);
  });

  it('reloads the Agent chip for any question or report, and the panel for those of its own project', () => {
    const asked = [{ kind: 'review', project: 'demo-song' }];
    expect(live.liveReloads(asked, 'project:demo-song')).toEqual({ nav: true, panel: true, main: true });
    expect(live.liveReloads(asked, 'project:other-song')).toEqual({ nav: true, panel: false, main: false });
    expect(live.liveReloads(asked, 'overview')).toEqual({ nav: true, panel: false, main: true });
    expect(live.liveReloads([{ kind: 'renders', project: 'demo-song' }], 'project:demo-song').nav).toBe(false);
    expect(live.liveReloads([], 'overview')).toEqual({ nav: false, panel: false, main: false });
  });

  it('leaves the review player alone while a render only makes progress, and reloads it for a finished one', () => {
    const progress = [{ kind: 'progress', project: 'demo-song' }];
    expect(live.liveReloads(progress, 'review:demo-song').main).toBe(false);
    expect(live.liveReloads(progress, 'project:demo-song').main).toBe(true);
    expect(live.liveReloads(progress, 'overview').main).toBe(true);
    expect(live.liveReloads([...progress, { kind: 'renders', project: 'demo-song' }], 'review:demo-song').main).toBe(true);
  });

  it('reloads everything the view shows when the channel is back', () => {
    expect(live.liveReloads(null, 'project:demo-song')).toEqual({ nav: true, panel: true, main: true });
    expect(live.liveReloads(null, 'overview')).toEqual({ nav: true, panel: false, main: true });
    expect(live.liveReloads(null, 'characters')).toEqual({ nav: true, panel: false, main: false });
  });
});

describe('a new question appears without a click', () => {
  it('ST-166: A new question appears without a click', async () => {
    const { ask } = demoSong();
    const view = page('project:demo-song');
    await agent.showAgentPanel(view.panel, 'project:demo-song', true);
    await agent.loadAgentSummary().then(view.drawBar);
    expect(cards(view.panel)).toEqual([]);
    expect(view.bar.text()).not.toContain('waiting');

    // The agent asks; the board announces it on the stream; nobody clicks.
    ask('s012-still', 1);
    view.announce({ kind: 'review', project: 'demo-song' });
    await vi.waitFor(() => expect(cards(view.panel)).toHaveLength(1));
    await vi.waitFor(() => expect(view.bar.text()).toContain('Agent: 1 waiting'));
    expect(cards(view.panel)[0]!.getAttribute('data-key')).toBe('s012-still');
    expect(view.reloads).toEqual(['main']);
  });
});

describe('a view the user is typing in is not redrawn', () => {
  it('ST-166: A view the user is typing in is not redrawn', async () => {
    const { ask } = demoSong();
    ask('s012-still', 3);
    const view = page('project:demo-song');
    await agent.showAgentPanel(view.panel, 'project:demo-song', true);
    const [first] = cards(view.panel);
    type(view.panel, noteField(first!), 'warmer light');
    const radio = first!.all().filter((e) => e.getAttribute('type') === 'radio')[1]!;
    radio.checked = true;
    radio.fire('change');

    ask('s013-still', 1);
    view.announce({ kind: 'review', project: 'demo-song' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Not redrawn: the same card, one of them, and the notice.
    expect(cards(view.panel)).toEqual([first]);
    expect(view.panelNotice()!.text()).toBe('New data · Refresh');
    expect(view.wired.reloader.stale('panel')).toBe(true);

    view.panelNotice()!.fire('click');
    await vi.waitFor(() => expect(cards(view.panel)).toHaveLength(2));
    expect(cards(view.panel).map((card) => card.getAttribute('data-key'))).toEqual(['s012-still', 's013-still']);
    expect(view.panelNotice()).toBeUndefined();
    const [again, second] = cards(view.panel);
    expect(noteField(again!).getAttribute('value')).toBe('warmer light');
    // What the user chose in it is kept too, and the new question starts empty.
    expect(again!.all().filter((e) => e.getAttribute('type') === 'radio')[1]!.getAttribute('checked')).not.toBeNull();
    expect(noteField(second!).getAttribute('value') ?? '').toBe('');
    expect(view.wired.reloader.stale('panel')).toBe(false);
  });

  it('forgets what the user typed for a question the agent asked again', async () => {
    const { ask } = demoSong();
    ask('s012-still', 3);
    const view = page('project:demo-song');
    await agent.showAgentPanel(view.panel, 'project:demo-song', true);
    const old = cards(view.panel)[0]!;
    type(view.panel, noteField(old), 'warmer light');
    ask('s012-still', 1);
    view.announce({ kind: 'review', project: 'demo-song' });
    await vi.waitFor(() => expect(view.wired.reloader.stale('panel')).toBe(true));
    // The notice's click reloads at once, whatever the user is doing there; the question is a new one.
    view.panelNotice()!.fire('click');
    await vi.waitFor(() => expect(cards(view.panel)[0]).not.toBe(old));
    expect(noteField(cards(view.panel)[0]!).getAttribute('value') ?? '').toBe('');
  });

  it('keeps a view with typed text and shows the notice in the main area, which reloads on its click', () => {
    const view = page('project:demo-song');
    const field = new FakeElement('textarea');
    view.main.appendChild(field);
    type(view.main, field, 'a note not saved yet');
    view.announce({ kind: 'state', project: 'demo-song' });
    expect(view.reloads).toEqual([]);
    expect(view.mainNotice.hidden).toBe(false);
    expect(view.mainNotice.text()).toBe('New data · Refresh');
    view.mainNotice.elements()[0]!.fire('click');
    expect(view.reloads).toEqual(['main']);
    expect(view.mainNotice.hidden).toBe(true);
  });

  it('reloads on its own once the user is done, after a medium stopped or a field was saved', () => {
    const view = page('review:demo-song');
    const video = new FakeElement('video') as FakeElement & { paused: boolean; ended: boolean; currentTime: number };
    Object.assign(video, { paused: false, ended: false, currentTime: 12 });
    view.main.appendChild(video);
    view.announce({ kind: 'renders', project: 'demo-song' });
    expect(view.reloads).toEqual([]);
    // Paused mid-way is still a frame the user studies; a pause event alone changes nothing.
    video.paused = true;
    view.doc.fire('pause');
    view.time.advance(300);
    expect(view.reloads).toEqual([]);
    // The user rewinds to the start and stops: done.
    video.currentTime = 0;
    view.doc.fire('pause');
    view.time.advance(300);
    expect(view.reloads).toEqual(['main']);
    expect(view.mainNotice.hidden).toBe(true);
    // A change of the view's own nodes is a time to look as well.
    const field = new FakeElement('input');
    view.main.appendChild(field);
    type(view.main, field, 'x');
    view.announce({ kind: 'renders', project: 'demo-song' });
    field.remove();
    view.observers[0]!.callback();
    view.time.advance(300);
    expect(view.reloads).toEqual(['main', 'main']);
  });

  it('waits with the notice when a reload held back because the user became busy while the data loaded', async () => {
    const calls: [string, boolean][] = [];
    const notices: boolean[] = [];
    const reloader = live.liveReloader({
      active: () => 'review:demo-song',
      busy: () => false,
      reload: (area: string, now?: boolean) => { calls.push([area, now === true]); return Promise.resolve(now === true ? undefined : false); },
      notice: (_area: string, shown: boolean) => { notices.push(shown); },
    });
    reloader.change([{ kind: 'renders', project: 'demo-song' }]);
    await vi.waitFor(() => expect(reloader.stale('main')).toBe(true));
    expect(notices.at(-1)).toBe(true);
    // The notice's click draws anyway.
    reloader.now('main');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([['main', false], ['main', true]]);
    expect(reloader.stale('main')).toBe(false);
    expect(notices.at(-1)).toBe(false);
  });

  it('forgets the notice of a view the user left, or of a panel drawn again', async () => {
    const view = page('project:demo-song');
    const field = new FakeElement('input');
    view.main.appendChild(field);
    type(view.main, field, 'x');
    view.announce({ kind: 'state', project: 'demo-song' });
    expect(view.mainNotice.hidden).toBe(false);
    view.wired.routed(false);
    expect(view.mainNotice.hidden).toBe(true);
    expect(view.wired.reloader.stale('main')).toBe(false);

    const { ask } = demoSong();
    ask('s012-still', 1);
    await agent.showAgentPanel(view.panel, 'project:demo-song', true);
    type(view.panel, noteField(cards(view.panel)[0]!), 'x');
    view.announce({ kind: 'review', project: 'demo-song' });
    expect(view.panelNotice()).toBeDefined();
    // Same project, panel kept: the notice stays; drawn again (Refresh): it goes.
    view.wired.routed(false);
    expect(view.panelNotice()).toBeDefined();
    view.wired.routed(true);
    expect(view.panelNotice()).toBeUndefined();
  });

  it('does not reload a project document on an announcement, but still its panel and the chip', () => {
    const view = page('document:demo-song');
    view.announce({ kind: 'state', project: 'demo-song' }, { kind: 'renders', project: 'demo-song' });
    expect(view.reloads).toEqual([]);
    view.announce({ kind: 'review', project: 'demo-song' });
    expect(view.reloads).toEqual([]);
    expect(live.liveReloads([{ kind: 'review', project: 'demo-song' }], 'document:demo-song')).toEqual({ nav: true, panel: true, main: false });
    expect(live.liveReloads(null, 'document:demo-song')).toEqual({ nav: true, panel: true, main: false });
    expect(live.liveReloads([{ kind: 'state', project: 'demo-song' }], 'project:demo-song').main).toBe(true);
  });

  it('counts a field with typed text, a playing medium, an open dialog and a field in use as busy', () => {
    const view = (media: { paused: boolean; ended: boolean; currentTime?: number }[], edited: boolean) => ({
      querySelectorAll: (selector: string) => (selector === 'video, audio' ? media : []),
      querySelector: (selector: string) => (selector === '[data-edited]' && edited ? {} : null),
      contains: () => true,
    });
    expect(nav.liveBusy(view([], false))).toBe(false);
    expect(nav.liveBusy(view([], true))).toBe(true);
    expect(nav.liveBusy(view([{ paused: false, ended: false }], false))).toBe(true);
    expect(nav.liveBusy(view([{ paused: true, ended: false }], false))).toBe(false);
    // Paused mid-way is busy for a live update (a frame the user studies), a finished or unstarted medium is not;
    // the Refresh button's own check stays as it was.
    expect(nav.liveBusy(view([{ paused: true, ended: false, currentTime: 12 }], false))).toBe(true);
    expect(nav.liveBusy(view([{ paused: true, ended: true, currentTime: 90 }], false))).toBe(false);
    expect(nav.liveBusy(view([{ paused: true, ended: false, currentTime: 0 }], false))).toBe(false);
    expect(nav.viewBusy(view([{ paused: true, ended: false, currentTime: 12 }], false))).toBe(false);
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector.includes('aria-modal') ? {} : null) });
    expect(nav.liveBusy(view([], false))).toBe(true);
    vi.stubGlobal('document', { querySelector: () => null, activeElement: { tagName: 'TEXTAREA' } });
    expect(nav.liveBusy(view([], false))).toBe(true);
    vi.stubGlobal('document', { querySelector: () => null, activeElement: { tagName: 'BUTTON' } });
    expect(nav.liveBusy(view([], false))).toBe(false);
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
      createTextNode: (data: string) => new FakeText(data),
      getElementById: () => null,
      documentElement: new FakeElement('html'),
    });
  });
});

describe('a lost live channel is named and comes back by itself', () => {
  beforeEach(() => { FakeEventSource.all = []; });

  it('ST-166: A lost live channel is named and comes back by itself', () => {
    const view = page('overview');
    const source = view.source;
    const time = view.time;
    source().open();
    expect(FakeEventSource.all).toHaveLength(1);
    expect(view.bar.text()).not.toContain('paused');

    // The server stops: the bar says so, and the page tries again after 1 s, 2 s, 4 s, 8 s and then every 10 s at most.
    source().fail();
    view.drawBar();
    expect(view.bar.text()).toContain('Live updates paused · reconnecting…');
    expect(source().closed).toBe(true);
    const attempts: number[] = [];
    for (const wait of [1000, 2000, 4000, 8000, 10000, 10000]) {
      const before = FakeEventSource.all.length;
      time.advance(wait - 1);
      expect(FakeEventSource.all).toHaveLength(before);
      time.advance(1);
      expect(FakeEventSource.all).toHaveLength(before + 1);
      attempts.push(time.now);
      source().fail();
    }
    expect(view.bar.text()).toContain('Live updates paused');

    // The server is back (20 s after it stopped it is the 25 s try that finds it): the text is gone and the view reloaded once.
    time.advance(10000);
    source().open();
    expect(view.bar.text()).not.toContain('paused');
    expect(view.reloads).toEqual(['main']);
    source().open();
    expect(view.reloads).toEqual(['main']);
    expect(attempts).toEqual([1000, 3000, 7000, 15000, 25000, 35000]);
  });

  it('starts the pace again after a return', () => {
    const time = clock();
    live.openLive({ change: () => undefined, lost: () => undefined, back: () => undefined }, { EventSource: FakeEventSource, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout });
    const source = () => FakeEventSource.all.at(-1)!;
    source().fail();
    time.advance(1000);
    source().fail();
    time.advance(2000);
    source().open();
    source().fail();
    const before = FakeEventSource.all.length;
    time.advance(1000);
    expect(FakeEventSource.all).toHaveLength(before + 1);
  });

  it('paces the reconnects 1 s first and 10 s at most', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((failures) => live.reconnectDelay(failures))).toEqual([1000, 2000, 4000, 8000, 10000, 10000, 10000]);
  });

  it('says it in German in a German browser', () => {
    setLang('de');
    const bar = new FakeElement('header');
    nav.renderNav(bar, 'overview', false, () => undefined, undefined, undefined, true);
    expect(bar.text()).toContain('Live-Updates pausiert · verbindet neu …');
  });

  it('gathers what arrives together, skips a message it cannot read, and stops when closed', () => {
    const time = clock();
    const seen: Event[][] = [];
    const channel = live.openLive({ change: (events) => seen.push(events), lost: () => undefined, back: () => undefined }, { EventSource: FakeEventSource, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout })!;
    const source = FakeEventSource.all[0]!;
    expect(source.url).toBe('/api/events');
    source.send({ kind: 'state', project: 'a' });
    source.send({ kind: 'review', project: 'b' });
    for (const fn of source.listeners.get('change')!) { fn({ data: 'not json' }); fn({ data: '{"kind":1}' }); }
    time.advance(live.GATHER);
    expect(seen).toEqual([[{ kind: 'state', project: 'a' }, { kind: 'review', project: 'b' }]]);
    channel.close();
    expect(source.closed).toBe(true);
  });

  it('does nothing without server-sent events in the browser', () => {
    expect(live.openLive({ change: () => undefined, lost: () => undefined, back: () => undefined }, { EventSource: undefined })).toBeNull();
  });
});

describe('markdown under the page\'s content security policy', () => {
  it('shows an image of the board as an image and an image from elsewhere as a link with its alt text', async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const { renderMarkdown } = (await import('../packages/cli/src/board/markdown.js')) as { renderMarkdown(source: string, resolve: (href: string, image: boolean) => unknown): FakeElement[] };
    const resolve = (href: string) => (/^https?:\/\//.test(href) ? { href, external: true } : { href: '/files/demo/' + href, external: false });
    const [own, elsewhere, bare] = renderMarkdown('![cover](assets/cover.png)\n\n![a still](https://example.com/still.png)\n\n![](https://example.com/x.png)', resolve);
    expect(own!.all().find((e) => e.tagName === 'IMG')!.getAttribute('src')).toBe('/files/demo/assets/cover.png');
    expect(elsewhere!.all().some((e) => e.tagName === 'IMG')).toBe(false);
    const link = elsewhere!.all().find((e) => e.tagName === 'A')!;
    expect(link.getAttribute('href')).toBe('https://example.com/still.png');
    expect(link.text()).toBe('a still');
    expect(bare!.all().find((e) => e.tagName === 'A')!.text()).toBe('https://example.com/x.png');
  });
});

describe('a stage finished in a terminal shows on the production view', () => {
  it('ST-166: A stage finished in a terminal shows on the production view', () => {
    const view = page('project:demo-song');
    view.announce({ kind: 'state', project: 'demo-song' });
    expect(view.reloads).toEqual(['main']);
    view.announce({ kind: 'state', project: 'other-song' });
    expect(view.reloads).toEqual(['main']);
    // The channel came back: everything the view shows is read again.
    view.wired.reloader.back();
    expect(view.reloads).toEqual(['main', 'main']);
  });
});
