// Resuming an ended agent session on the page (CMD-ResumeAgentSession, ST-174, G13): "Resume" and `claude --resume <id>` to copy under an ended
// session, the "Resumed" line in the conversation, the refusals in the board's language, and "Earlier sessions" with their conversations –
// packages/cli/src/board/agent.js. The board's side is in tests/board-agent-resume.test.ts. No DOM library is installed, so a small fake
// document stands in.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

interface Agent {
  sessionPart(panel: unknown): FakeElement;
  showAgentPanel(container: FakeElement, active: string, reload: boolean): Promise<void>;
  resumeSession(scope: string, slug: string, session?: string): Promise<unknown>;
  startSession(scope: string, slug: string, message?: string): Promise<unknown>;
  loadAgentSummary(): Promise<unknown>;
  agentSummary(): unknown;
}
let agent: Agent;
let setLang: (code: string) => void;
const posted: { url: string; body: unknown }[] = [];
const fetched: string[] = [];
let reply: (url: string, method: string) => { ok: boolean; body: unknown } = () => ({ ok: true, body: {} });

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US', clipboard: { writeText: async () => undefined } });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  vi.stubGlobal('fetch', async (url: string, options?: { method?: string; body?: string }) => {
    const method = options?.method ?? 'GET';
    if (method === 'POST') posted.push({ url, body: JSON.parse(options?.body ?? '{}') });
    else fetched.push(url);
    const { ok, body } = reply(url, method);
    return { ok, statusText: ok ? 'OK' : 'refused', json: async () => body };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  agent = (await import('../packages/cli/src/board/agent.js')) as Agent;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  ({ setLang } = await import('../packages/cli/src/board/lib.js'));
});

beforeEach(() => {
  posted.length = 0;
  fetched.length = 0;
  setLang('en-US');
  reply = () => ({ ok: true, body: {} });
});

const SINCE = '2026-12-13T14:02:00.000Z';
const ENDED = '2026-12-13T14:31:00.000Z';
const ID = '5a1c4f0e-7d1b-4f6e-9c3a-2b8e6d0f1a77';
const OTHER = 'b2b2b2b2-0000-4000-8000-000000000002';
const free = { startable: true, claim: null };
const button = (node: FakeElement, name: string) => node.all().find((e) => e.tagName === 'BUTTON' && e.has(name));
const panel = (extra: Record<string, unknown> = {}, session: Record<string, unknown> = {}) => ({
  scope: 'project',
  slug: 'demo-song',
  questions: [],
  asked: [],
  offer: free,
  earlierSessions: [],
  session: { project: 'demo-song', state: 'ended', since: SINCE, session: ID, endedAt: ENDED, endReason: 'user', endText: 'Ended by you.', conversation: [{ kind: 'user', text: 'Render', at: SINCE }], ...session },
  ...extra,
});

describe('the agent panel: an ended session offers Resume (CMD-ResumeAgentSession, ST-174)', () => {
  it('shows Resume and the command to copy under an ended session, in the board\'s language', () => {
    const part = agent.sessionPart(panel());
    const resume = button(part, 'agent-resume')!;
    expect(resume.text()).toBe('Resume');
    expect(resume.getAttribute('type')).toBe('button');
    expect(part.all().find((e) => e.has('resume-command'))!.text()).toBe(`claude --resume ${ID}`);
    expect(part.all().find((e) => e.has('session-resume'))!.text()).toContain('Continue in a terminal:');
    expect(button(part, 'copy')!.text()).toBe('Copy');
    setLang('de');
    const german = agent.sessionPart(panel());
    expect(button(german, 'agent-resume')!.text()).toBe('Fortsetzen');
    expect(german.text()).toContain('Im Terminal fortsetzen:');
  });

  it('offers nothing to resume for a live session, or for one that never had an id', () => {
    expect(button(agent.sessionPart(panel({}, { state: 'idle', endedAt: undefined })), 'agent-resume')).toBeUndefined();
    expect(button(agent.sessionPart(panel({}, { session: null })), 'agent-resume')).toBeUndefined();
  });

  it('offers the terminal command always, and Resume only where the board can host a session', async () => {
    // Hosted sessions off (or no Claude Code, or the board container) and nothing holds the project: the command to copy, no Resume.
    const off = agent.sessionPart(panel({ offer: { startable: false, claim: null } }));
    expect(button(off, 'agent-resume')).toBeUndefined();
    expect(off.all().find((e) => e.has('resume-command'))!.text()).toBe(`claude --resume ${ID}`);
    expect(button(off, 'copy')!.text()).toBe('Copy');
    // A claim holds the project but hosted sessions are off: still only the command.
    reply = (url) => (url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: { available: false, live: 0, sessions: [] } } } : { ok: true, body: {} });
    await agent.loadAgentSummary();
    const held = agent.sessionPart(panel({ offer: { startable: false, claim: { origin: 'terminal', since: SINCE, lastActivity: SINCE } } }));
    expect(button(held, 'agent-resume')).toBeUndefined();
    expect(held.all().find((e) => e.has('resume-command'))).toBeDefined();
    // Where the board can host, a claim does not hide Resume: its click is refused with what holds the project.
    reply = (url) => (url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 0, sessions: [] } } } : { ok: true, body: {} });
    await agent.loadAgentSummary();
    expect(button(agent.sessionPart(panel({ offer: { startable: false, claim: { origin: 'terminal', since: SINCE, lastActivity: SINCE } } })), 'agent-resume')).toBeDefined();
  });

  it('ST-174: The user resumes an ended session in the board', async () => {
    const container = new FakeElement('aside');
    reply = (url, method) => {
      if (method === 'POST') return { ok: true, body: { project: 'demo-song', scope: 'project', origin: 'board', session: ID, resumedAt: '2026-12-13T14:40:00.000Z', state: 'idle' } };
      if (url === '/api/agent') return { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 1, waiting: 0, sessions: [] } } };
      return {
        ok: true,
        body: panel({ offer: { startable: false, claim: { origin: 'board', since: '2026-12-13T14:40:00.000Z' } } }, {
          state: 'idle',
          endedAt: undefined,
          resumedAt: '2026-12-13T14:40:00.000Z',
          conversation: [{ kind: 'user', text: 'Render', at: SINCE }, { kind: 'notice', text: 'Resumed 15:40', resumed: true, at: '2026-12-13T14:40:00.000Z' }],
        }),
      };
    };
    container.setAttribute('data-owner', 'projects/demo-song');
    container.appendChild(agent.sessionPart(panel()));

    // One click on Resume sends the session id; the panel is read again and shows the earlier conversation followed by "Resumed" with the time.
    button(container, 'agent-resume')!.fire('click');
    await vi.waitFor(() => expect(posted).toEqual([{ url: '/api/agent/projects/demo-song/resume', body: { session: ID } }]));
    await vi.waitFor(() => expect(agent.agentSummary()).toMatchObject({ hosted: { live: 1 } }));
    await agent.showAgentPanel(container, 'project:demo-song', true);
    const lines = container.all().filter((e) => e.has('entry')).map((e) => e.text());
    expect(lines).toEqual(['You: Render', 'Resumed 15:40']);
    expect(container.text()).toContain('Idle · resumed 15:40');
    expect(button(container, 'agent-resume')).toBeUndefined();
    setLang('de');
    await agent.showAgentPanel(container, 'project:demo-song', true);
    expect(container.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['Du: Render', 'Fortgesetzt 15:40']);
  });

  it('ST-174: A session is not resumed while another one works on the project', async () => {
    reply = (url) => (url === '/api/agent' ? { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 0, sessions: [] } } } : { ok: true, body: {} });
    await agent.loadAgentSummary();
    const held = { startable: false, claim: { origin: 'terminal', since: SINCE, lastActivity: SINCE } };
    const part = agent.sessionPart(panel({ offer: held }));
    const message = 'A session is active in the terminal (last active 2 min ago). Finish it there, or wait until it has been quiet for 10 minutes.';
    reply = () => ({ ok: false, body: { error: message, reason: 'terminal-claim', names: ['2'] } });

    // Resume is there while a claim holds the project, and the click shows what holds it.
    button(part, 'agent-resume')!.fire('click');

    await vi.waitFor(() => expect(part.all().find((e) => e.getAttribute('role') === 'alert' && !e.hidden)?.text()).toBe(message));
    expect(posted).toHaveLength(1);
    setLang('de');
    const german = agent.sessionPart(panel({ offer: held }));
    button(german, 'agent-resume')!.fire('click');
    await vi.waitFor(() =>
      expect(german.all().find((e) => e.getAttribute('role') === 'alert' && !e.hidden)?.text()).toBe(
        'Im Terminal ist eine Sitzung aktiv (zuletzt aktiv vor 2 min). Beende sie dort oder warte, bis sie 10 Minuten ruhig war.',
      ),
    );
  });

  it('ST-174: A session Claude Code no longer has cannot be resumed', async () => {
    const part = agent.sessionPart(panel());
    reply = () => ({ ok: false, body: { error: 'Claude Code no longer has this session. Start a new one.', reason: 'gone', names: [] } });

    button(part, 'agent-resume')!.fire('click');

    await vi.waitFor(() => expect(part.all().find((e) => e.getAttribute('role') === 'alert' && !e.hidden)?.text()).toBe('Claude Code no longer has this session. Start a new one.'));
    // The conversation the board kept is still shown, with its resume offered again.
    expect(part.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: Render']);
    expect(button(part, 'agent-resume')).toBeDefined();
    setLang('de');
    const german = agent.sessionPart(panel());
    button(german, 'agent-resume')!.fire('click');
    await vi.waitFor(() => expect(german.all().find((e) => e.getAttribute('role') === 'alert' && !e.hidden)?.text()).toBe('Claude Code hat diese Sitzung nicht mehr. Starte eine neue.'));
  });

  it('words the other refusals of a resume, and the board\'s own text for one it does not know', async () => {
    reply = () => ({ ok: false, body: { error: 'x', reason: 'no-session', names: [] } });
    await expect(agent.resumeSession('project', 'demo-song', ID)).rejects.toThrow('There is no ended session to resume.');
    reply = () => ({ ok: false, body: { error: 'x', reason: 'not-started', names: ['Error: boom'] } });
    await expect(agent.resumeSession('project', 'demo-song', ID)).rejects.toThrow('Claude Code could not resume this session: Error: boom');
    reply = () => ({ ok: false, body: { error: 'The board speaks', reason: 'something-new', names: [] } });
    await expect(agent.resumeSession('project', 'demo-song', ID)).rejects.toThrow('The board speaks');
    reply = () => ({ ok: true, body: {} });
    await agent.resumeSession('series', 'demo-series');
    expect(posted.at(-1)).toEqual({ url: '/api/agent/series/demo-series/resume', body: {} });
  });
});

describe('the agent panel: Earlier sessions (ST-174)', () => {
  const earlier = [
    { session: OTHER, since: SINCE, endedAt: '2026-12-13T13:10:00.000Z', endReason: 'idle 60 min', endText: 'Ended after 60 minutes without activity.', firstMessage: '/video-next demo-song' },
    { session: 'c3c3c3c3-0000-4000-8000-000000000003', since: SINCE, endedAt: '2026-12-13T12:00:00.000Z', endReason: 'Claude Code exited', endCode: 1, endText: 'Claude Code exited (code 1).' },
  ];

  it('lists the last sessions with when and why they ended, and nothing without any', () => {
    expect(agent.sessionPart(panel()).all().filter((e) => e.has('agent-earlier-sessions'))).toEqual([]);
    const part = agent.sessionPart(panel({ earlierSessions: earlier }));
    const list = part.all().find((e) => e.has('agent-earlier-sessions'))!;
    expect(list.all().find((e) => e.tagName === 'H4')!.text()).toBe('Earlier sessions');
    expect(list.all().filter((e) => e.tagName === 'LI').map((e) => e.text())).toEqual([
      'ended 14:10 · Ended after 60 minutes without activity. · /video-next demo-songOpen',
      'ended 13:00 · Claude Code exited (code 1).Open',
    ]);
    setLang('de');
    const german = agent.sessionPart(panel({ earlierSessions: earlier })).all().find((e) => e.has('agent-earlier-sessions'))!;
    expect(german.all().find((e) => e.tagName === 'H4')!.text()).toBe('Frühere Sitzungen');
    expect(german.all().filter((e) => e.tagName === 'LI').map((e) => e.text())).toEqual([
      'beendet 14:10 · Nach 60 Minuten ohne Aktivität beendet. · /video-next demo-songÖffnen',
      'beendet 13:00 · Claude Code wurde beendet (Code 1).Öffnen',
    ]);
  });

  it('opens a session\'s conversation with a click, and offers the same two ways to resume it', async () => {
    const container = new FakeElement('aside');
    reply = (url) => {
      if (url.includes(`session=${OTHER}`)) {
        return { ok: true, body: panel({ earlierSessions: [] }, { session: OTHER, endedAt: '2026-12-13T13:10:00.000Z', endReason: 'idle 60 min', conversation: [{ kind: 'user', text: 'Cut the trailer', at: SINCE }] }) };
      }
      return { ok: true, body: panel({ earlierSessions: earlier }) };
    };
    await agent.showAgentPanel(container, 'project:demo-song', true);
    expect(container.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: Render']);

    button(container, 'agent-open-session')!.fire('click');

    await vi.waitFor(() => expect(fetched.at(-1)).toBe(`/api/agent/projects/demo-song?session=${OTHER}`));
    await vi.waitFor(() => expect(container.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: Cut the trailer']));
    // That session's resume names its own id and its own command.
    expect(button(container, 'agent-resume')!.getAttribute('data-resume')).toBe(OTHER);
    expect(container.all().find((e) => e.has('resume-command'))!.text()).toBe(`claude --resume ${OTHER}`);
    expect(container.text()).toContain('Ended after 60 minutes without activity.');
    // Another project's panel starts from its last session again.
    await agent.showAgentPanel(container, 'project:demo-meme', true);
    expect(fetched.at(-1)).toBe('/api/agent/projects/demo-meme');
  });

  it('goes back to the last session: a start or a resume shows the new session, and a way back is there while an earlier one is open', async () => {
    const container = new FakeElement('aside');
    const live = panel({ offer: { startable: false, claim: { origin: 'board', since: '2026-12-13T14:50:00.000Z' } }, earlierSessions: earlier }, {
      state: 'idle',
      session: 'd4d4d4d4-0000-4000-8000-000000000004',
      endedAt: undefined,
      conversation: [{ kind: 'user', text: 'The new one', at: SINCE }],
    });
    let started = false;
    reply = (url, method) => {
      if (method === 'POST') {
        started = true;
        return { ok: true, body: { project: 'demo-song', scope: 'project', origin: 'board', since: '2026-12-13T14:50:00.000Z', state: 'idle' } };
      }
      if (url === '/api/agent') return { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: started ? 1 : 0, sessions: [] } } };
      if (url.includes(`session=${OTHER}`)) {
        return { ok: true, body: panel({ earlierSessions: [], offer: started ? live.offer : free }, { session: OTHER, conversation: [{ kind: 'user', text: 'Cut the trailer', at: SINCE }] }) };
      }
      return { ok: true, body: started ? live : panel({ earlierSessions: earlier }) };
    };
    await agent.showAgentPanel(container, 'project:demo-song', true);
    // No way back while the last session is shown.
    expect(button(container, 'agent-current-session')).toBeUndefined();

    // Open an earlier session: its conversation, and a way back.
    button(container, 'agent-open-session')!.fire('click');
    await vi.waitFor(() => expect(container.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: Cut the trailer']));
    expect(button(container, 'agent-current-session')!.text()).toBe('Back to the current session');

    // Start a session from the panel (the form under the ended one): the panel shows the new session, not the earlier one.
    await agent.startSession('project', 'demo-song', '');
    await agent.showAgentPanel(container, 'project:demo-song', true);
    expect(fetched.at(-1)).toBe('/api/agent/projects/demo-song');
    expect(container.all().filter((e) => e.has('entry')).map((e) => e.text())).toEqual(['You: The new one']);
    expect(button(container, 'agent-current-session')).toBeUndefined();
    // The page offers its message input again: the live session is there.
    expect(container.all().find((e) => e.getAttribute('name') === 'agent-message')).toBeDefined();

    // The way back: open an earlier one again, then click it.
    started = false;
    await agent.showAgentPanel(container, 'project:demo-song', true);
    button(container, 'agent-open-session')!.fire('click');
    await vi.waitFor(() => expect(button(container, 'agent-current-session')).toBeDefined());
    button(container, 'agent-current-session')!.fire('click');
    await vi.waitFor(() => expect(button(container, 'agent-current-session')).toBeUndefined());
    expect(fetched.at(-1)).toBe('/api/agent/projects/demo-song');
  });
});
