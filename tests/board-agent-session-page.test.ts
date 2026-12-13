// Starting an agent session on the page (CMD-StartAgentSession, ST-168, G11 amended, G13): "Start in board" beside the
// command on the next action, the Agent chip with the hosted sessions, and the session part of the agent panel –
// packages/cli/src/board/agent.js. The board's side is in tests/board-agent-start.test.ts. No DOM library is installed,
// so a small fake document stands in.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

interface Offer { startable: boolean; claim: { origin: string; since: string; lastActivity?: string } | null }
interface Agent {
  agentChip(waiting: unknown): FakeElement | null;
  sessionControl(next: unknown, scope: string, slug: string): FakeElement | null;
  sessionPart(panel: unknown): FakeElement;
  renderAgentPanel(container: FakeElement, panel: unknown, now: number): void;
  clock(iso: string): string;
}
let agent: Agent;
let setLang: (code: string) => void;
let liveReloads: (events: unknown[] | null, active: string) => { nav: boolean; panel: boolean; main: boolean };
const posted: { url: string; body: unknown }[] = [];
let reply: (url: string) => { ok: boolean; body: unknown } = () => ({ ok: true, body: {} });

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  vi.stubGlobal('fetch', async (url: string, options?: { method?: string; body?: string }) => {
    if (options?.method === 'POST') posted.push({ url, body: JSON.parse(options.body ?? '{}') });
    const { ok, body } = reply(url);
    return { ok, statusText: ok ? 'OK' : 'refused', json: async () => body };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  agent = (await import('../packages/cli/src/board/agent.js')) as Agent;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  ({ setLang } = await import('../packages/cli/src/board/lib.js'));
  // @ts-expect-error the board's page modules are plain JS without type declarations
  ({ liveReloads } = await import('../packages/cli/src/board/live.js'));
});

beforeEach(() => {
  posted.length = 0;
  setLang('en-US');
  reply = (url) => (url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 1, sessions: [] } } } : { ok: true, body: {} });
});

const SINCE = '2026-12-13T14:02:00.000Z';
const buttons = (node: FakeElement) => node.all().filter((e) => e.tagName === 'BUTTON');
const none: Offer = { startable: false, claim: null };
/** A form's submit as the browser sends it: the event can be cancelled. */
const submit = (form: FakeElement) => {
  for (const listener of form.listeners.get('submit') ?? []) listener({ currentTarget: form, target: form, preventDefault() {} });
};

describe('the Agent chip with hosted sessions', () => {
  const hosted = (live: number, available = true) => ({ available, live, sessions: Array.from({ length: live }, (_, i) => ({ scope: 'project', slug: `demo-${i}`, since: SINCE })) });

  it('reads "Agent: 1 session" while the board hosts one, and "Agent: idle" when nothing runs or waits', () => {
    const chip = agent.agentChip({ total: 0, owners: [], hosted: hosted(1) })!;
    expect(chip.all().find((e) => e.tagName === 'BUTTON')!.text()).toBe('Agent: 1 session');
    expect(agent.agentChip({ total: 0, owners: [], hosted: hosted(3) })!.all().find((e) => e.tagName === 'BUTTON')!.text()).toBe('Agent: 3 sessions');
    expect(agent.agentChip({ total: 0, owners: [], hosted: hosted(0) })!.text()).toBe('Agent: idle');
  });

  it('counts both when sessions run and questions wait, and lists each running project', () => {
    const chip = agent.agentChip({ total: 2, owners: [{ scope: 'project', slug: 'demo-song', count: 2 }], hosted: hosted(1) })!;
    const button = chip.all().find((e) => e.tagName === 'BUTTON')!;
    expect(button.text()).toBe('Agent: 1 session · 2 waiting');
    expect(button.has('waiting')).toBe(true);
    const links = chip.all().filter((e) => e.tagName === 'A');
    expect(links.map((link) => [link.text(), link.getAttribute('href'), link.parent!.text()])).toEqual([
      ['demo-song', '#/p/demo-song', `demo-song2`],
      ['demo-0', '#/p/demo-0', `demo-0running since 15:02`],
    ]);
  });

  it('is not shown without hosted sessions while nothing waits, and keeps its old words for questions only', () => {
    expect(agent.agentChip({ total: 0, owners: [], hosted: hosted(0, false) })).toBeNull();
    expect(agent.agentChip({ total: 0, owners: [] })).toBeNull();
    expect(agent.agentChip({ total: 1, owners: [{ scope: 'project', slug: 'demo-song', count: 1 }], hosted: hosted(0) })!.all().find((e) => e.tagName === 'BUTTON')!.text()).toBe('Agent: 1 waiting');
    setLang('de');
    expect(agent.agentChip({ total: 0, owners: [], hosted: hosted(2) })!.all().find((e) => e.tagName === 'BUTTON')!.text()).toBe('Agent: 2 Sitzungen');
    expect(agent.agentChip({ total: 0, owners: [], hosted: hosted(0) })!.text()).toBe('Agent: bereit');
  });
});

describe('the next action: Start in board', () => {
  const next = (session: Offer | undefined) => ({ where: 'claude', command: '/video-next demo-song', reason: 'pipeline', ...(session ? { session } : {}) });

  it('offers Start in board where a start is offered, and starts with the next action\'s command as the first message', async () => {
    const control = agent.sessionControl(next({ startable: true, claim: null }), 'project', 'demo-song')!;
    const [start] = buttons(control);
    expect(start!.text()).toBe('Start in board');
    reply = (url) => (url.endsWith('/sessions') ? { ok: true, body: { project: 'demo-song', scope: 'project', origin: 'board', since: SINCE, firstMessage: '/video-next demo-song', state: 'running' } } : { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 1, sessions: [] } } });

    start!.fire('click');

    await vi.waitFor(() => expect(control.text()).toBe(`A session is running in the board (since 15:02).`));
    expect(posted[0]).toEqual({ url: '/api/agent/projects/demo-song/sessions', body: { message: '/video-next demo-song' } });
    expect(buttons(control)).toEqual([]);
  });

  it('says why a start was refused, in the board\'s language, and keeps the button', async () => {
    const control = agent.sessionControl(next({ startable: true, claim: null }), 'series', 'drift')!;
    reply = () => ({ ok: false, body: { error: 'Three sessions are already running. End one first.', reason: 'limit', names: [] } });
    buttons(control)[0]!.fire('click');
    await vi.waitFor(() => expect(control.all().find((e) => e.has('error'))!.hidden).toBe(false));
    expect(control.text()).toContain('Three sessions are already running. End one first.');
    expect(posted[0]!.url).toBe('/api/agent/series/drift/sessions');
    expect(buttons(control)).toHaveLength(1);

    setLang('de');
    const german = agent.sessionControl(next({ startable: true, claim: null }), 'project', 'demo-song')!;
    reply = () => ({ ok: false, body: { error: 'x', reason: 'terminal-claim', names: ['3'] } });
    expect(buttons(german)[0]!.text()).toBe('Im Board starten');
    buttons(german)[0]!.fire('click');
    await vi.waitFor(() => expect(german.text()).toContain('Im Terminal ist eine Sitzung aktiv (zuletzt aktiv vor 3 min).'));
  });

  it('shows what holds the claim instead of the start, and nothing where nothing is offered', () => {
    const board = agent.sessionControl(next({ startable: false, claim: { origin: 'board', since: SINCE } }), 'project', 'demo-song')!;
    expect(board.text()).toBe(`A session is running in the board (since 15:02).`);
    expect(buttons(board)).toEqual([]);
    const terminal = agent.sessionControl(next({ startable: false, claim: { origin: 'terminal', since: SINCE, lastActivity: new Date(Date.now() - 3 * 60_000).toISOString() } }), 'project', 'demo-song')!;
    expect(terminal.text()).toBe('A session is active in the terminal (last active 3 min ago).');
    // Hosted sessions off, no Claude Code, the container, or a next action without a command: only the command shows.
    expect(agent.sessionControl(next(none), 'project', 'demo-song')).toBeNull();
    expect(agent.sessionControl(next(undefined), 'project', 'demo-song')).toBeNull();
    expect(agent.sessionControl({ where: 'none', reason: 'running', session: { startable: true, claim: null } }, 'project', 'demo-song')).toBeNull();
  });
});

describe('the next action: why a start is refused (the new reasons)', () => {
  it('words the container and an unreadable configuration in English and German', async () => {
    const refuse = async (reason: string) => {
      const control = agent.sessionControl({ where: 'claude', command: '/video-next demo-song', reason: 'pipeline', session: { startable: true, claim: null } }, 'project', 'demo-song')!;
      reply = () => ({ ok: false, body: { error: 'x', reason, names: [] } });
      buttons(control)[0]!.fire('click');
      await vi.waitFor(() => expect(control.all().find((e) => e.has('error'))!.hidden).toBe(false));
      return control.all().find((e) => e.has('error'))!.text();
    };
    expect(await refuse('container')).toBe('The board container hosts no session; copy the command into a terminal.');
    expect(await refuse('config')).toBe('config/defaults.yaml cannot be read, so hosted sessions are not available. Fix the file, or copy the command into a terminal.');
    setLang('de');
    expect(await refuse('container')).toBe('Der Board-Container hostet keine Sitzung; kopiere den Befehl in ein Terminal.');
    expect(await refuse('config')).toContain('config/defaults.yaml kann nicht gelesen werden');
  });
});

describe('the agent panel: Session', () => {
  const conversation = [
    { kind: 'user', text: '/video-next demo-song', at: SINCE },
    { kind: 'notice', text: 'Ignoring 2 permissions.allow entries: this workspace has not been trusted.', hint: 'Open this workspace once in Claude Code.', at: SINCE },
  ];
  const panel = (extra: Record<string, unknown>) => ({ scope: 'project', slug: 'demo-song', questions: [], offer: none, session: null, ...extra });

  it('shows the hosted session\'s state, its first message and what Claude Code said', () => {
    const part = agent.sessionPart(panel({ offer: { startable: false, claim: { origin: 'board', since: SINCE } }, session: { state: 'running', since: SINCE, session: 's-1', conversation } }));
    expect(part.text()).toContain(`Working · started 15:02`);
    expect(part.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual([
      'You: /video-next demo-song',
      'Ignoring 2 permissions.allow entries: this workspace has not been trusted. Open this workspace once in Claude Code.',
    ]);
    // The claim is the session's own: its line is not said twice, and there is no input to start another.
    expect(part.all().filter((e) => e.has('session-claim'))).toEqual([]);
    expect(part.all().filter((e) => e.tagName === 'TEXTAREA')).toEqual([]);
  });

  it('starts a session with the first message the user typed, or with none', async () => {
    const part = agent.sessionPart(panel({ offer: { startable: true, claim: null } }));
    const input = part.all().find((e) => e.tagName === 'TEXTAREA')!;
    expect(input.getAttribute('placeholder')).toBe('First message (optional)');
    const form = part.all().find((e) => e.tagName === 'FORM')!;
    reply = (url) => (url.endsWith('/sessions') ? { ok: true, body: { project: 'demo-song', origin: 'board', since: SINCE, state: 'running' } } : { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 1, sessions: [] } } });
    input.value = 'Check the storyboard first.';
    submit(form);
    await vi.waitFor(() => expect(posted.map((entry) => entry.url)).toContain('/api/agent/projects/demo-song/sessions'));
    expect(posted[0]!.body).toEqual({ message: 'Check the storyboard first.' });

    await vi.waitFor(() => expect(form.hasAttribute('data-pending')).toBe(false));
    posted.length = 0;
    input.value = '';
    submit(form);
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.body).toEqual({});
  });

  it('says what holds the project when a start is not offered, and that no session runs otherwise', () => {
    const terminal = agent.sessionPart(panel({ offer: { startable: false, claim: { origin: 'terminal', since: SINCE, lastActivity: new Date(Date.now() - 3 * 60_000).toISOString() } } }));
    expect(terminal.text()).toContain('A session is active in the terminal (last active 3 min ago).');
    expect(agent.sessionPart(panel({})).text()).toContain('No session is running. Start one to let the agent work here.');
    const ended = agent.sessionPart(panel({ offer: { startable: true, claim: null }, session: { state: 'ended', since: SINCE, session: 's-1', conversation } }));
    expect(ended.text()).toContain('Ended');
    expect(ended.all().filter((e) => e.tagName === 'TEXTAREA')).toHaveLength(1);
  });

  it('is part of the panel, and folds away with it', () => {
    const container = new FakeElement('aside');
    agent.renderAgentPanel(container, panel({ offer: { startable: true, claim: null } }), Date.now());
    const session = container.all().find((e) => e.has('agent-session'))!;
    expect(session.hidden).toBe(false);
    const toggle = buttons(container)[0]!;
    toggle.fire('click');
    expect(session.hidden).toBe(true);
    expect(container.has('collapsed')).toBe(true);
  });
});

describe('the live channel: a session changed', () => {
  it('concerns the chip and the panel of the project, and a view that shows the project', () => {
    const event = { kind: 'session', project: 'demo-song' };
    expect(liveReloads([event], 'project:demo-song')).toEqual({ nav: true, panel: true, main: true });
    expect(liveReloads([event], 'project:demo-meme')).toEqual({ nav: true, panel: false, main: false });
    expect(liveReloads([event], 'overview')).toEqual({ nav: true, panel: false, main: true });
  });
});
