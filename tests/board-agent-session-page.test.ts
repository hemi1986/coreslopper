// Starting an agent session on the page (CMD-StartAgentSession, ST-168, G11 amended, G13): "Start in board" beside the
// command on the next action, the Agent chip with the hosted sessions, and the session part of the agent panel –
// packages/cli/src/board/agent.js. The board's side is in tests/board-agent-start.test.ts. No DOM library is installed,
// so a small fake document stands in.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

interface Offer { startable: boolean; claim: { origin: string; since: string; lastActivity?: string } | null }
interface Agent {
  agentChip(waiting: unknown): FakeElement | null;
  agentSummary(): unknown;
  stopTurn(scope: string, slug: string): Promise<unknown>;
  endSession(scope: string, slug: string, confirmed: boolean): Promise<unknown>;
  sessionControl(next: unknown, scope: string, slug: string): FakeElement | null;
  sessionPart(panel: unknown): FakeElement;
  renderAgentPanel(container: FakeElement, panel: unknown, now: number): void;
  showAgentPanel(container: FakeElement, active: string, reload: boolean): Promise<void>;
  refreshConversation(container: FakeElement, active: string): Promise<void>;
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
    // The claim is the session's own: its line is not said twice, and there is no input to start another – only the one to write to it.
    expect(part.all().filter((e) => e.has('session-claim'))).toEqual([]);
    expect(part.all().filter((e) => e.tagName === 'TEXTAREA').map((e) => e.getAttribute('name'))).toEqual(['agent-message']);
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

describe('the agent panel: talking to the agent (CMD-SendAgentMessage, ST-169)', () => {
  const live = { startable: false, claim: { origin: 'board', since: SINCE } };
  const view = (conversation: unknown[], extra: Record<string, unknown> = {}) => ({ state: 'idle', since: SINCE, session: 's-1', conversation, ...extra });
  const panel = (session: unknown) => ({ scope: 'project', slug: 'demo-song', questions: [], offer: live, session });
  const field = (part: FakeElement) => part.all().find((e) => e.tagName === 'TEXTAREA')!;
  const keydown = (input: FakeElement, key: string, shiftKey = false) => {
    let prevented = false;
    for (const listener of input.listeners.get('keydown') ?? []) listener({ key, shiftKey, isComposing: false, preventDefault: () => (prevented = true) });
    return prevented;
  };
  const refusal = (reason: string, error: string) => ({ ok: false, body: { error, reason, names: [] } });

  it('ST-169: A message without a session is refused and stays in the input', async () => {
    const part = agent.sessionPart(panel(view([{ kind: 'notice', text: 'Claude Code started.', at: SINCE }])));
    const input = field(part);
    input.value = 'Make shot 12 warmer';
    reply = () => refusal('no-session', 'No session is running. Start one first.');

    submit(part.all().find((e) => e.tagName === 'FORM')!);

    await vi.waitFor(() => expect(part.all().find((e) => e.has('error'))!.hidden).toBe(false));
    expect(posted).toEqual([{ url: '/api/agent/projects/demo-song/messages', body: { message: 'Make shot 12 warmer' } }]);
    expect(part.all().find((e) => e.has('error'))!.text()).toBe('No session is running. Start one first.');
    expect(input.value).toBe('Make shot 12 warmer');

    // The refusal is worded in the board's language by its reason.
    setLang('de');
    const german = agent.sessionPart(panel(view([])));
    field(german).value = 'Mach Shot 12 wärmer';
    submit(german.all().find((e) => e.tagName === 'FORM')!);
    await vi.waitFor(() => expect(german.all().find((e) => e.has('error'))!.hidden).toBe(false));
    expect(german.all().find((e) => e.has('error'))!.text()).toBe('Keine Sitzung läuft. Starte zuerst eine.');
    expect(field(german).value).toBe('Mach Shot 12 wärmer');
  });

  it('offers the message input only while the session is live, and no 20,000 limit that would cut a pasted text', () => {
    const input = field(agent.sessionPart(panel(view([]))));
    expect(input.getAttribute('placeholder')).toBe('Write to the agent, or type / for a command.');
    expect(input.getAttribute('name')).toBe('agent-message');
    expect(input.hasAttribute('maxlength')).toBe(false);
    expect(input.hasAttribute('data-live-safe')).toBe(true);
    const ended = agent.sessionPart({ ...panel(view([], { state: 'ended' })), offer: { startable: true, claim: null } });
    expect(field(ended).getAttribute('name')).toBe('agent-first-message');
  });

  it('sends on Enter, writes a new line on Shift+Enter, sends nothing empty, and clears the input once it was sent', async () => {
    const part = agent.sessionPart(panel(view([])));
    const input = field(part);
    reply = () => ({ ok: true, body: { project: 'demo-song', text: 'Make shot 12 warmer', sentAt: SINCE, queued: false } });
    input.value = 'line one\nline two';
    expect(keydown(input, 'Enter', true)).toBe(false);
    expect(posted).toEqual([]);
    input.value = '   \n ';
    expect(keydown(input, 'Enter')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(posted).toEqual([]);

    input.value = '  Make shot 12 warmer \n';
    expect(keydown(input, 'Enter')).toBe(true);
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(posted).toEqual([{ url: '/api/agent/projects/demo-song/messages', body: { message: 'Make shot 12 warmer' } }]);
  });

  it('keeps what the user went on writing while the message was on its way', async () => {
    const part = agent.sessionPart(panel(view([])));
    const input = field(part);
    reply = () => {
      input.value = 'Make shot 12 warmer, and shot 13';
      return { ok: true, body: { text: 'Make shot 12 warmer', queued: false } };
    };
    input.value = 'Make shot 12 warmer';
    submit(part.all().find((e) => e.tagName === 'FORM')!);
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(input.value).toBe('Make shot 12 warmer, and shot 13');
  });

  it('words the other refusals, and the board\'s own text for a reason it does not know', async () => {
    for (const [reason, error, shown] of [
      ['too-long', 'A message has at most 20,000 characters.', 'A message has at most 20,000 characters.'],
      ['empty', 'A message cannot be empty.', 'Write a message first.'],
      ['elsewhere', 'Something else.', 'Something else.'],
    ] as const) {
      const part = agent.sessionPart(panel(view([])));
      field(part).value = 'x';
      reply = () => refusal(reason, error);
      submit(part.all().find((e) => e.tagName === 'FORM')!);
      await vi.waitFor(() => expect(part.all().find((e) => e.has('error'))!.hidden).toBe(false));
      expect(part.all().find((e) => e.has('error'))!.text()).toBe(shown);
    }
  });

  const entries = [
    { kind: 'user', text: 'Make shot 12 warmer', at: SINCE },
    { kind: 'assistant', text: 'Warmer, as asked.', at: SINCE },
    { kind: 'tool', tool: 'Bash', text: 'npm run cli -- status projects/demo-song', at: SINCE },
    { kind: 'tool', tool: 'Agent', text: 'art-director', at: SINCE },
    { kind: 'user', text: 'Keep the old framing', queued: true, at: SINCE },
    { kind: 'user', board: true, text: 'The user dismissed the board question "s012-still" (Shot 12: which still?).', at: SINCE },
    { kind: 'error', text: 'Overloaded', at: SINCE },
    { kind: 'cost', text: 'est. $0.42', usd: 0.42, at: SINCE },
    { kind: 'cost', text: 'covered by your subscription', subscription: true, at: SINCE },
  ];

  it('shows the user\'s messages, the board\'s, the agent\'s text, a line per tool call, the queued mark and each turn\'s cost', () => {
    const part = agent.sessionPart(panel(view(entries)));
    expect(part.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual([
      'You: Make shot 12 warmer',
      'Warmer, as asked.',
      'Bash · npm run cli -- status projects/demo-song',
      'Agent · art-director',
      'You: Keep the old framing queued',
      'Board: The user dismissed the board question "s012-still" (Shot 12: which still?).',
      'Overloaded',
      'est. $0.42',
      'covered by your subscription',
    ]);
    expect(part.all().filter((e) => e.has('queued')).map((e) => e.text())).toEqual([' queued']);
    setLang('de');
    const german = agent.sessionPart(panel(view(entries)));
    expect(german.all().filter((e) => e.has('entry')).map((e) => e.text().replace(/ /g, ' ')).slice(4)).toEqual([
      'Du: Keep the old framing in der Warteschlange',
      'Board: The user dismissed the board question "s012-still" (Shot 12: which still?).',
      'Overloaded',
      'geschätzt 0,42 $',
      'von deinem Abo gedeckt',
    ]);
  });

  it('says what to do in a session without a message, and shows "Show earlier" for what the newest 200 leave out', async () => {
    expect(agent.sessionPart(panel(view([]))).text()).toContain('Session started. Write to the agent, or type / for a command.');
    expect(agent.sessionPart(panel(view([], { state: 'ended' }))).text()).not.toContain('Session started.');
    const container = new FakeElement('aside');
    container.setAttribute('data-owner', 'projects/demo-song');
    const earlier = agent.sessionPart(panel(view(entries, { earlier: 50 })));
    const more = earlier.all().find((e) => e.has('agent-earlier'))!;
    expect(more.text()).toBe('Show earlier (50)');
    expect(agent.sessionPart(panel(view(entries))).all().filter((e) => e.has('agent-earlier'))).toEqual([]);
    // Each click asks the board for 200 more; the panel reads them with the next load.
    const urls: string[] = [];
    reply = (url) => {
      urls.push(url);
      return { ok: true, body: { ...panel(view(entries)), questions: [] } };
    };
    await agent.showAgentPanel(container, 'project:demo-song', true);
    more.fire('click');
    await vi.waitFor(() => expect(urls).toHaveLength(2));
    expect(urls).toEqual(['/api/agent/projects/demo-song', '/api/agent/projects/demo-song?entries=400']);
  });

  it('draws a changed conversation in place: the message input keeps its element and its text', async () => {
    const container = new FakeElement('aside');
    reply = () => ({ ok: true, body: panel(view(entries.slice(0, 2))) });
    await agent.showAgentPanel(container, 'project:demo-song', true);
    const input = field(container);
    input.value = 'Next, make shot 13';
    input.fire('input');
    expect(input.hasAttribute('data-edited')).toBe(false);
    expect(container.all().filter((e) => e.has('entry'))).toHaveLength(2);

    reply = () => ({ ok: true, body: panel(view(entries.slice(0, 3), { state: 'running' })) });
    await agent.refreshConversation(container, 'project:demo-song');
    expect(container.all().filter((e) => e.has('entry')).map((e) => e.text()).at(-1)).toBe('Bash · npm run cli -- status projects/demo-song');
    expect(container.all().find((e) => e.has('session-state'))!.text()).toBe('Working · started 15:02');
    expect(field(container)).toBe(input);
    expect(input.value).toBe('Next, make shot 13');

    // A redraw the conversation cannot do in place (another question came) keeps the draft.
    reply = () => ({ ok: true, body: { ...panel(view(entries.slice(0, 3))), questions: [{ key: 'q1', title: 'Which take?', askedAt: SINCE, askedBy: 'board', surface: { version: '1.0', components: [] } }] } });
    await agent.showAgentPanel(container, 'project:demo-song', true);
    expect(field(container).value).toBe('Next, make shot 13');
  });

  it('does not draw a conversation into a panel that shows another project, or a session that ended', async () => {
    const container = new FakeElement('aside');
    reply = () => ({ ok: true, body: panel(view(entries.slice(0, 2))) });
    await agent.showAgentPanel(container, 'project:demo-song', true);
    reply = () => ({ ok: true, body: panel(view([], { state: 'ended' })) });
    await agent.refreshConversation(container, 'project:demo-meme');
    await agent.refreshConversation(container, 'project:demo-song');
    expect(container.all().filter((e) => e.has('entry'))).toHaveLength(2);
    // Read in full, the same answer draws the ended session.
    await agent.showAgentPanel(container, 'project:demo-song', true);
    expect(container.all().filter((e) => e.has('entry'))).toHaveLength(0);
    expect(container.all().filter((e) => e.tagName === 'TEXTAREA' && e.getAttribute('name') === 'agent-message')).toHaveLength(0);
  });
});

describe('the agent panel: the message input and the conversation under redraws and long texts (ST-169)', () => {
  const live = { startable: false, claim: { origin: 'board', since: SINCE } };
  const at = (minute: number) => `2026-12-13T14:0${minute}:00.000Z`;
  const panel = (extra: Record<string, unknown>, conversation: unknown[] = []) => ({
    scope: 'project', slug: 'demo-song', questions: [], offer: live, asked: [],
    session: { state: 'idle', since: at(0), session: 's-1', conversation }, ...extra,
  });
  const entry = (kind: string, text: string, minute: number, extra: Record<string, unknown> = {}) => ({ kind, text, at: at(minute), ...extra });
  const lines = (part: FakeElement) => part.all().filter((e) => e.has('entry')).map((e) => e.text());

  it('puts each board question the agent asked, open or answered, at its place in the conversation', () => {
    const conversation = [entry('user', 'Pick a voice', 1), entry('tool', '', 2, { tool: 'Bash', text: 'npm run cli -- ask demo-song --key voice' }), entry('assistant', 'Waiting for you.', 4)];
    const asked = [
      { key: 'old', title: 'Asked in an earlier session', askedAt: '2026-12-13T13:00:00.000Z' },
      { key: 'voice', title: 'Which voice?', askedAt: at(3) },
      { key: 'later', title: 'Which still?', askedAt: at(5) },
    ];
    expect(lines(agent.sessionPart(panel({ asked }, conversation)))).toEqual([
      'You: Pick a voice',
      'Bash · npm run cli -- ask demo-song --key voice',
      'Asked on the board: Which voice?',
      'Waiting for you.',
      'Asked on the board: Which still?',
    ]);
    setLang('de');
    expect(lines(agent.sessionPart(panel({ asked: [asked[1]] }, conversation)))[2]).toBe('Auf dem Board gefragt: Which voice?');
    // Without a conversation of entries, the questions still say where the session stands; with older entries left out, so are older questions.
    setLang('en');
    expect(lines(agent.sessionPart(panel({ asked: [asked[1]] })))).toEqual(['Asked on the board: Which voice?']);
    const cut = panel({ asked }, [entry('user', 'x', 4)]);
    (cut.session as Record<string, unknown>).earlier = 10;
    expect(lines(agent.sessionPart(cut))).toEqual(['You: x', 'Asked on the board: Which still?']);
    // An ended session keeps the questions of its own time: one a terminal session asked afterwards is not its line.
    const ended = panel({ asked }, conversation);
    (ended.session as Record<string, unknown>).state = 'ended';
    (ended.session as Record<string, unknown>).endedAt = at(4);
    expect(lines(agent.sessionPart(ended)).filter((line) => line.startsWith('Asked'))).toEqual(['Asked on the board: Which voice?']);
    // A panel from a connection without a session shows no conversation, and so no question lines.
    expect(agent.sessionPart(panel({ session: null, asked })).all().filter((e) => e.has('entry'))).toEqual([]);
  });

  it('refuses a text over 20,000 characters on the page, in the rule\'s words, even where the board would refuse the size', async () => {
    const part = agent.sessionPart(panel({}));
    const input = part.all().find((e) => e.tagName === 'TEXTAREA')!;
    input.value = 'x'.repeat(70_000);
    submit(part.all().find((e) => e.tagName === 'FORM')!);
    await vi.waitFor(() => expect(part.all().find((e) => e.has('error'))!.hidden).toBe(false));
    expect(part.all().find((e) => e.has('error'))!.text()).toBe('A message has at most 20,000 characters.');
    expect(posted).toEqual([]);
    expect(input.value).toHaveLength(70_000);
    setLang('de');
    const german = agent.sessionPart(panel({}));
    german.all().find((e) => e.tagName === 'TEXTAREA')!.value = ' ' + 'x'.repeat(20_001);
    submit(german.all().find((e) => e.tagName === 'FORM')!);
    await vi.waitFor(() => expect(german.all().find((e) => e.has('error'))!.hidden).toBe(false));
    expect(german.all().find((e) => e.has('error'))!.text()).toBe('Eine Nachricht hat höchstens 20.000 Zeichen.');
    // The limit counts after trimming: 20,000 characters between spaces go to the board.
    reply = () => ({ ok: true, body: { text: 'x', queued: false } });
    german.all().find((e) => e.tagName === 'TEXTAREA')!.value = '  ' + 'x'.repeat(20_000) + ' ';
    submit(german.all().find((e) => e.tagName === 'FORM')!);
    await vi.waitFor(() => expect(posted).toHaveLength(1));
  });

  it('draws the panel again with the unsent text, the focus and the selection the input had', () => {
    const container = new FakeElement('aside');
    const doc = document as unknown as { activeElement?: unknown };
    agent.renderAgentPanel(container, panel({}), Date.now());
    const first = container.all().find((e) => e.tagName === 'TEXTAREA')!;
    first.value = 'Make shot 12 warmer, and shot 13';
    first.fire('input');
    first.selectionStart = 5;
    first.selectionEnd = 13;
    doc.activeElement = first;

    agent.renderAgentPanel(container, panel({ questions: [{ key: 'q', unreadable: 'x' }] }), Date.now());

    const second = container.all().find((e) => e.tagName === 'TEXTAREA' && e.getAttribute('name') === 'agent-message')!;
    expect(second).not.toBe(first);
    expect(second.value).toBe('Make shot 12 warmer, and shot 13');
    expect(doc.activeElement).toBe(second);
    expect([second.selectionStart, second.selectionEnd]).toEqual([5, 13]);
    doc.activeElement = undefined;
    // The draft is forgotten once it is empty.
    second.value = '';
    second.fire('input');
  });
});

describe('the live channel: a conversation changed (ST-169)', () => {
  let live: { liveConversation(events: unknown[], active: string): boolean; liveReloader(deps: unknown): { change(events: unknown[]): void } };
  beforeAll(async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    live = await import('../packages/cli/src/board/live.js');
  });

  it('concerns the conversation of the project on screen, and nothing else', () => {
    const event = { kind: 'conversation', project: 'demo-song' };
    expect(live.liveConversation([event], 'project:demo-song')).toBe(true);
    expect(live.liveConversation([event], 'review:demo-song')).toBe(true);
    expect(live.liveConversation([event], 'project:demo-meme')).toBe(false);
    expect(live.liveConversation([event], 'overview')).toBe(false);
    expect(live.liveConversation([{ kind: 'session', project: 'demo-song' }], 'project:demo-song')).toBe(false);
  });

  it('is read even where the panel waits for the user, and reloads neither the view nor the chip', () => {
    const reloaded: string[] = [];
    const reloader = live.liveReloader({ active: () => 'project:demo-song', busy: () => true, reload: (area: string) => reloaded.push(area), notice: () => undefined });
    reloader.change([{ kind: 'conversation', project: 'demo-song' }]);
    expect(reloaded).toEqual(['conversation']);
    // With the claim announced too, the panel waits (busy) and the conversation is still read; free, the panel's reload covers it.
    reloaded.length = 0;
    reloader.change([{ kind: 'conversation', project: 'demo-song' }, { kind: 'session', project: 'demo-song' }]);
    expect(reloaded).toEqual(['nav', 'conversation']);
    const free = live.liveReloader({ active: () => 'project:demo-song', busy: () => false, reload: (area: string) => reloaded.push(area), notice: () => undefined });
    reloaded.length = 0;
    free.change([{ kind: 'conversation', project: 'demo-song' }, { kind: 'session', project: 'demo-song' }]);
    expect(reloaded).toEqual(['nav', 'panel', 'main']);
  });
});

describe('the agent panel: stopping the agent\'s turn (CMD-StopAgentTurn, ST-170)', () => {
  const live = { startable: false, claim: { origin: 'board', since: SINCE } };
  const panel = (state: string, conversation: unknown[] = []) => ({
    scope: 'project', slug: 'demo-song', questions: [], offer: live, asked: [], session: { state, since: SINCE, session: 's-1', conversation },
  });
  const stopButton = (part: FakeElement) => part.all().find((e) => e.tagName === 'BUTTON' && e.has('agent-stop'));

  it('ST-170: The user stops a running turn and the session stays', async () => {
    const part = agent.sessionPart(panel('running'));
    const stop = stopButton(part)!;
    // One click, no confirmation, beside the message input.
    expect(stop.text()).toBe('Stop');
    expect(stop.hidden).toBe(false);
    expect(stop.getAttribute('type')).toBe('button');
    const form = part.all().find((e) => e.tagName === 'FORM')!;
    expect(form.all()).toContain(stop);
    reply = (url) => (url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 1, waiting: 0, sessions: [] } } } : url.endsWith('/stop') ? { ok: true, body: { project: 'demo-song', session: 's-1', stoppedAt: SINCE } } : { ok: true, body: panel('idle') });

    stop.fire('click');
    await vi.waitFor(() => expect(posted).toEqual([{ url: '/api/agent/projects/demo-song/stop', body: {} }]));
    // The chip is read again: a request that waited no longer counts.
    await vi.waitFor(() => expect(agent.agentSummary()).toMatchObject({ hosted: { live: 1, waiting: 0 } }));
  });

  it('is shown only while a turn runs', async () => {
    expect(stopButton(agent.sessionPart(panel('idle')))!.hidden).toBe(true);
    expect(stopButton(agent.sessionPart(panel('ended')))).toBeUndefined();
    // A conversation redrawn in place shows and hides it, and the message input stays.
    const container = new FakeElement('aside');
    reply = () => ({ ok: true, body: panel('running') });
    await agent.showAgentPanel(container, 'project:demo-song', true);
    const input = container.all().find((e) => e.tagName === 'TEXTAREA')!;
    expect(stopButton(container)!.hidden).toBe(false);
    reply = () => ({ ok: true, body: panel('idle') });
    await agent.refreshConversation(container, 'project:demo-song');
    expect(stopButton(container)!.hidden).toBe(true);
    expect(container.all().find((e) => e.tagName === 'TEXTAREA')).toBe(input);
    reply = () => ({ ok: true, body: panel('running') });
    await agent.refreshConversation(container, 'project:demo-song');
    expect(stopButton(container)!.hidden).toBe(false);
  });

  it('ST-170: A stop with nothing running changes nothing', async () => {
    // An idle session: Stop is not shown, so the stop is sent without the button.
    const part = agent.sessionPart(panel('idle', [{ kind: 'user', text: 'Render', at: SINCE }, { kind: 'cost', text: 'est. $0.10', usd: 0.1, at: SINCE }]));
    expect(stopButton(part)!.hidden).toBe(true);
    reply = () => ({ ok: false, body: { error: 'Nothing is running.', reason: 'nothing-running', names: [] } });

    await expect(agent.stopTurn('project', 'demo-song')).rejects.toThrow('Nothing is running.');

    expect(posted).toEqual([{ url: '/api/agent/projects/demo-song/stop', body: {} }]);
    // The conversation and the state are as they were, and the button stays away.
    expect(part.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: Render', 'est. $0.10']);
    expect(part.all().find((e) => e.has('session-state'))!.text()).toBe('Idle · started 15:02');
    expect(stopButton(part)!.hidden).toBe(true);

    // Worded in the board's language by its reason.
    setLang('de');
    await expect(agent.stopTurn('project', 'demo-song')).rejects.toThrow('Nichts läuft.');
  });

  it('says why a click on Stop was refused (the turn ended just before), and keeps the conversation', async () => {
    const part = agent.sessionPart(panel('running', [{ kind: 'user', text: 'Render', at: SINCE }]));
    reply = () => ({ ok: false, body: { error: 'Nothing is running.', reason: 'nothing-running', names: [] } });

    stopButton(part)!.fire('click');

    await vi.waitFor(() => expect(part.all().find((e) => e.has('error') && e.text() !== '')!.hidden).toBe(false));
    expect(part.all().find((e) => e.has('error') && e.text() !== '')!.text()).toBe('Nothing is running.');
    expect(part.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: Render']);
  });

  it('words "Stopped by you" in the board\'s language, whatever text the host stored', () => {
    const view = panel('idle', [{ kind: 'notice', text: 'Stopped by you', stopped: true, at: SINCE }]);
    expect(agent.sessionPart(view).all().find((e) => e.has('stopped'))!.text()).toBe('Stopped by you');
    setLang('de');
    expect(agent.sessionPart(view).all().find((e) => e.has('stopped'))!.text()).toBe('Von dir gestoppt');
    // An ordinary notice is shown as Claude Code or the board worded it.
    expect(agent.sessionPart(panel('idle', [{ kind: 'notice', text: 'Claude Code started.', at: SINCE }])).all().find((e) => e.has('notice'))!.text()).toBe('Claude Code started.');
  });

  it('ST-170: A waiting permission request goes with its turn', async () => {
    const hosted = (waiting: number) => ({ available: true, live: 1, waiting, sessions: [{ scope: 'project', slug: 'demo-song', since: SINCE, waiting }] });
    const chipText = (summary: unknown) => agent.agentChip(summary)!.all().find((e) => e.tagName === 'BUTTON')!.text();
    // The chip shows the waiting request, the turn runs, and a click on Stop reads the summary again.
    expect(chipText({ total: 0, owners: [], hosted: hosted(1) })).toBe('Agent: 1 session · 1 waiting');
    const part = agent.sessionPart(panel('running'));
    reply = (url) => (url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: hosted(0) } } : url.endsWith('/stop') ? { ok: true, body: { project: 'demo-song', session: 's-1', stoppedAt: SINCE } } : { ok: true, body: panel('idle') });

    stopButton(part)!.fire('click');

    await vi.waitFor(() => expect(agent.agentSummary()).toMatchObject({ hosted: { waiting: 0 } }));
    expect(chipText(agent.agentSummary())).toBe('Agent: 1 session');
  });

  it('counts a waiting permission request in the Agent chip, with the session that holds it', () => {
    const hosted = (waiting: number) => ({ available: true, live: 1, waiting, sessions: [{ scope: 'project', slug: 'demo-song', since: SINCE, waiting }] });
    const chip = agent.agentChip({ total: 0, owners: [], hosted: hosted(1) })!;
    const button = chip.all().find((e) => e.tagName === 'BUTTON')!;
    expect(button.text()).toBe('Agent: 1 session · 1 waiting');
    expect(button.has('waiting')).toBe(true);
    expect(chip.all().find((e) => e.tagName === 'LI')!.text()).toContain('1 waiting');
    // With the request gone the chip reads as a session only.
    const after = agent.agentChip({ total: 0, owners: [], hosted: hosted(0) })!;
    expect(after.all().find((e) => e.tagName === 'BUTTON')!.text()).toBe('Agent: 1 session');
    expect(after.all().find((e) => e.tagName === 'BUTTON')!.has('waiting')).toBe(false);
    // Questions and requests add up.
    expect(agent.agentChip({ total: 2, owners: [{ scope: 'project', slug: 'demo-song', count: 2 }], hosted: hosted(1) })!.all().find((e) => e.tagName === 'BUTTON')!.text()).toBe('Agent: 1 session · 3 waiting');
  });
});

describe('the agent panel: ending a session (CMD-EndAgentSession, ST-171)', () => {
  const live = { startable: false, claim: { origin: 'board', since: SINCE } };
  const panel = (state: string, extra: Record<string, unknown> = {}, offer: unknown = live) => ({
    scope: 'project', slug: 'demo-song', questions: [], offer, asked: [],
    session: { state, since: SINCE, session: 's-1', conversation: [{ kind: 'user', text: 'Render', at: SINCE }], ...extra },
  });
  const endButton = (part: FakeElement) => part.all().find((e) => e.tagName === 'BUTTON' && e.has('agent-end'));
  const confirms: string[] = [];
  const confirming = (answer: boolean) => vi.stubGlobal('window', { confirm: (text: string) => (confirms.push(text), answer) });
  const endUrl = '/api/agent/projects/demo-song/end';
  const ended = { project: 'demo-song', session: 's-1', endedAt: SINCE, reason: 'user' };
  const refusedConfirm = { error: 'The agent is still working. End anyway?', reason: 'confirm', names: [] };

  beforeEach(() => {
    confirms.length = 0;
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('shows End session beside Send and Stop while the session is live, with no turn running too', () => {
    for (const state of ['idle', 'running']) {
      const part = agent.sessionPart(panel(state));
      const end = endButton(part)!;
      expect(end.text()).toBe('End session');
      expect(end.getAttribute('type')).toBe('button');
      expect(end.hidden).toBeFalsy();
      expect(part.all().find((e) => e.tagName === 'FORM')!.all()).toContain(end);
    }
    setLang('de');
    expect(endButton(agent.sessionPart(panel('idle')))!.text()).toBe('Sitzung beenden');
  });

  it('ends an idle session with one click and no question', async () => {
    const part = agent.sessionPart(panel('idle'));
    confirming(true);
    reply = (url) => (url === endUrl ? { ok: true, body: ended } : url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 0, waiting: 0, sessions: [] } } } : { ok: true, body: panel('ended', {}, { startable: true, claim: null }) });

    endButton(part)!.fire('click');

    await vi.waitFor(() => expect(posted).toEqual([{ url: endUrl, body: {} }]));
    await vi.waitFor(() => expect(agent.agentSummary()).toMatchObject({ hosted: { live: 0 } }));
    expect(confirms).toEqual([]);
  });

  it('asks "The agent is still working. End anyway?" when the board says the turn runs, and ends once the user confirms', async () => {
    const part = agent.sessionPart(panel('running'));
    confirming(true);
    reply = (url) => (url === endUrl ? (posted.length === 1 ? { ok: false, body: refusedConfirm } : { ok: true, body: ended }) : url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 0, waiting: 0, sessions: [] } } } : { ok: true, body: panel('ended', {}, { startable: true, claim: null }) });

    endButton(part)!.fire('click');

    await vi.waitFor(() => expect(posted.map((entry) => entry.body)).toEqual([{}, { confirmed: true }]));
    expect(posted.map((entry) => entry.url)).toEqual([endUrl, endUrl]);
    expect(confirms).toEqual(['The agent is still working. End anyway?']);
  });

  it('ends nothing when the user does not confirm, and says the question in German on a German board', async () => {
    confirming(false);
    reply = (url) => (url === endUrl ? { ok: false, body: refusedConfirm } : { ok: true, body: {} });
    const part = agent.sessionPart(panel('running'));
    endButton(part)!.fire('click');
    await vi.waitFor(() => expect(confirms).toEqual(['The agent is still working. End anyway?']));
    await new Promise((done) => setTimeout(done, 10));
    expect(posted).toEqual([{ url: endUrl, body: {} }]);
    expect(part.all().find((e) => e.has('error'))!.hidden).toBe(true);

    setLang('de');
    posted.length = 0;
    confirms.length = 0;
    const german = agent.sessionPart(panel('running'));
    endButton(german)!.fire('click');
    await vi.waitFor(() => expect(confirms).toEqual(['Der Agent arbeitet noch. Trotzdem beenden?']));
  });

  it('says why an end was refused, in the board\'s language: the session was gone already', async () => {
    const part = agent.sessionPart(panel('idle'));
    reply = (url) => (url === endUrl ? { ok: false, body: { error: 'No session is running.', reason: 'no-session', names: [] } } : { ok: true, body: panel('ended') });
    endButton(part)!.fire('click');
    await vi.waitFor(() => expect(part.all().find((e) => e.has('error'))!.hidden).toBe(false));
    expect(part.all().find((e) => e.has('error'))!.text()).toBe('No session is running.');
    setLang('de');
    await expect(agent.endSession('project', 'demo-song', false)).rejects.toThrow('Es läuft keine Sitzung.');
  });

  describe('an ended session', () => {
    const startable = { startable: true, claim: null };
    const note = (part: FakeElement) => part.all().find((e) => e.has('session-ended'))?.text();

    it('keeps the conversation, reads when and why it ended with the total cost estimate, has no End session and no Stop, and offers Resume and Start session', () => {
      const part = agent.sessionPart(panel('ended', { endedAt: '2026-12-13T14:40:00.000Z', endReason: 'user', endText: 'Ended by you.', totalUsd: 0.12 }, startable));
      expect(note(part)).toBe('Session ended 15:40 · Ended by you. · Total est. $0.12');
      expect(part.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: Render']);
      expect(endButton(part)).toBeUndefined();
      expect(part.all().find((e) => e.has('agent-stop'))).toBeUndefined();
      expect(part.all().find((e) => e.getAttribute('name') === 'agent-message')).toBeUndefined();
      // ST-174 adds the way to go on with it: Resume, and the terminal command to copy.
      expect(part.all().filter((e) => e.tagName === 'BUTTON').map((e) => e.text())).toEqual(['Resume', 'Copy', 'Start session']);
    });

    it('words every reason in its own text', () => {
      const text = (extra: Record<string, unknown>) => note(agent.sessionPart(panel('ended', { endedAt: SINCE, ...extra }, startable)));
      expect(text({ endReason: 'idle 60 min' })).toBe('Session ended 15:02 · Ended after 60 minutes without activity.');
      expect(text({ endReason: 'board stopped' })).toBe('Session ended 15:02 · Ended because the board stopped.');
      expect(text({ endReason: 'Claude Code exited', endCode: 1, endDetail: 'Error: the API was lost' })).toBe('Session ended 15:02 · Claude Code exited (code 1). · Error: the API was lost');
      expect(text({ endReason: 'Claude Code exited', endSignal: 'SIGKILL' })).toBe('Session ended 15:02 · Claude Code exited (signal SIGKILL).');
      expect(text({ endReason: 'Claude Code exited', endLogin: true, endDetail: 'Invalid API key' })).toBe('Session ended 15:02 · Claude Code could not log in. · Invalid API key');
      expect(text({ endReason: 'Claude Code exited', subscription: true, totalUsd: 3.4 })).toBe('Session ended 15:02 · Claude Code exited. · Total covered by your subscription');
      // A reason this page does not know is said as the board worded it; no figure, no cost part.
      expect(text({ endReason: 'something new', endText: 'Ended for a new reason.' })).toBe('Session ended 15:02 · Ended for a new reason.');
    });

    it('words the reasons in German', () => {
      setLang('de');
      // The currency format of German has a no-break space before the sign.
      const text = (extra: Record<string, unknown>) => note(agent.sessionPart(panel('ended', { endedAt: SINCE, ...extra }, startable)))?.replace(/\s/g, ' ');
      expect(text({ endReason: 'user', totalUsd: 0.5 })).toBe('Sitzung beendet 15:02 · Von dir beendet. · Gesamt geschätzt 0,50 $');
      expect(text({ endReason: 'idle 60 min' })).toBe('Sitzung beendet 15:02 · Nach 60 Minuten ohne Aktivität beendet.');
      expect(text({ endReason: 'Claude Code exited', endCode: 1 })).toBe('Sitzung beendet 15:02 · Claude Code wurde beendet (Code 1).');
    });
  });
});
