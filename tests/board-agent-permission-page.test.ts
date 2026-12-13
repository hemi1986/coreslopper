// The user decides a permission request on the page (CMD-DecidePermissionRequest, ST-172): the card under "Waiting for you" with
// Allow once, Always allow and Deny, and the request's line in the conversation – packages/cli/src/board/agent.js. The board's side
// is in tests/board-agent-permission.test.ts. No DOM library is installed, so a small fake document stands in.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

interface Agent {
  agentChip(waiting: unknown): FakeElement | null;
  agentSummary(): unknown;
  decidePermission(scope: string, slug: string, request: string, decision: string, note?: string): Promise<unknown>;
  renderAgentPanel(container: FakeElement, panel: unknown, now: number): void;
  showAgentPanel(container: FakeElement, active: string, reload: boolean): Promise<void>;
  refreshConversation(container: FakeElement, active: string): Promise<void>;
}
let agent: Agent;
let setLang: (code: string) => void;
const posted: { url: string; body: any }[] = [];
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
});

beforeEach(() => {
  posted.length = 0;
  setLang('en-US');
  reply = () => ({ ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 1, waiting: 0, sessions: [] } } });
});
afterEach(() => {
  (globalThis as { document: { activeElement?: unknown } }).document.activeElement = undefined;
});

const SINCE = '2026-12-13T14:02:00.000Z';
const DECIDED = '2026-12-13T14:03:00.000Z';
const FFMPEG = 'ffmpeg -i renders/master.mp4 -ss 12 -frames:v 1 /tmp/f.png';
const request = (extra: Record<string, unknown> = {}) => ({ kind: 'permission', request: 'r-1', tool: 'Bash', text: FFMPEG, rule: 'Bash(ffmpeg:*)', waiting: true, at: SINCE, ...extra });
/** A panel of a live session whose turn waits on `waiting` requests; the conversation holds their lines. */
const panel = (waiting: unknown[], conversation: unknown[] = waiting, state = 'running') => ({
  scope: 'project', slug: 'demo-song', questions: [], asked: [], offer: { startable: false, claim: { origin: 'board', since: SINCE } },
  session: { state, since: SINCE, session: 's-1', conversation, ...(waiting.length ? { waiting } : {}) },
});
const drawn = (data: unknown) => {
  const container = new FakeElement('aside');
  agent.renderAgentPanel(container, data, Date.parse(SINCE));
  return container;
};
const card = (container: FakeElement) => container.all().find((e) => e.has('permission-card'));
/** The first button that has the attribute: `data-allow` is "Allow once" ("Always allow" has it too, after it). */
const button = (node: FakeElement, name: string) => node.all().find((e) => e.tagName === 'BUTTON' && e.getAttribute(name) !== null)!;
const decidedBody = (decision: string, extra: Record<string, unknown> = {}) => ({ project: 'demo-song', session: 's-1', request: 'r-1', decision, decidedAt: DECIDED, ...extra });

describe('the permission card', () => {
  it('shows the tool and its input in full under "Waiting for you", with the three decisions, and a line in the conversation', () => {
    const container = drawn(panel([request()]));
    const shown = card(container)!;
    expect(shown.all().find((e) => e.tagName === 'H4')!.text()).toBe('The agent wants to run:');
    expect(shown.all().find((e) => e.has('permission-call'))!.text()).toBe(`Bash · ${FFMPEG}`);
    expect(shown.all().filter((e) => e.tagName === 'BUTTON').map((e) => e.text())).toEqual(['Allow once', 'Always allow · Bash(ffmpeg:*)', 'Deny']);
    // The card sits in "Waiting for you", before the session; the conversation has the line, without buttons.
    expect(container.all().find((e) => e.has('agent-waiting'))!.all()).toContain(shown);
    expect(container.all().find((e) => e.has('agent-waiting'))!.all().find((e) => e.has('empty'))).toBeUndefined();
    const line = container.all().find((e) => e.has('entry') && e.has('permission'))!;
    expect(line.text()).toBe(`The agent wants to run: Bash · ${FFMPEG}`);
    expect(line.all().filter((e) => e.tagName === 'BUTTON')).toEqual([]);
  });

  it('offers no "Always allow" where Claude Code suggests no rule, and says the call in German on a German board', () => {
    const bare = drawn(panel([request({ rule: undefined })]));
    expect(card(bare)!.all().filter((e) => e.tagName === 'BUTTON').map((e) => e.text())).toEqual(['Allow once', 'Deny']);
    setLang('de');
    const german = card(drawn(panel([request()])))!;
    expect(german.all().filter((e) => e.tagName === 'BUTTON').map((e) => e.text())).toEqual(['Einmal erlauben', 'Immer erlauben · Bash(ffmpeg:*)', 'Ablehnen']);
    expect(german.all().find((e) => e.tagName === 'H4')!.text()).toBe('Der Agent möchte ausführen:');
  });

  it('ST-172: The user allows a call once', async () => {
    const container = drawn(panel([request()]));
    reply = (url) => (url.endsWith('/decide') ? { ok: true, body: decidedBody('allow once') } : { ok: true, body: { total: 0, owners: [], hosted: { available: true, live: 1, waiting: 0, sessions: [] } } });

    button(card(container)!, 'data-allow').fire('click');
    expect(button(card(container)!, 'data-allow').text()).toBe('Allow once');

    await vi.waitFor(() => expect(card(container)!.has('decided')).toBe(true));
    expect(posted[0]).toEqual({ url: '/api/agent/projects/demo-song/permissions/r-1/decide', body: { decision: 'allow once' } });
    // The card reads the decision and its time and offers nothing more; the Agent chip is read again.
    expect(card(container)!.all().find((e) => e.has('answered-with'))!.text()).toBe('Allowed once 15:03');
    expect(card(container)!.all().filter((e) => e.tagName === 'BUTTON')).toEqual([]);
    await vi.waitFor(() => expect(agent.agentSummary()).toMatchObject({ hosted: { waiting: 0 } }));
  });

  it('ST-172: Always allow writes the rule Claude Code suggests', async () => {
    const container = drawn(panel([request()]));
    reply = (url) => (url.endsWith('/decide') ? { ok: true, body: decidedBody('always allow') } : { ok: true, body: {} });

    // "Always allow" is the button labelled with the rule Claude Code suggested.
    container.all().find((e) => e.tagName === 'BUTTON' && e.getAttribute('data-allow') === 'always')!.fire('click');

    await vi.waitFor(() => expect(card(container)!.has('decided')).toBe(true));
    expect(posted[0]).toEqual({ url: '/api/agent/projects/demo-song/permissions/r-1/decide', body: { decision: 'always allow' } });
    expect(card(container)!.all().find((e) => e.has('answered-with'))!.text()).toBe('Always allowed 15:03: Bash(ffmpeg:*)');
  });

  it("ST-172: A denial carries the user's note to the agent", async () => {
    const container = drawn(panel([request()]));
    const note = card(container)!.all().find((e) => e.tagName === 'TEXTAREA')!;
    note.value = '  use the cached still ';
    note.fire('input');
    reply = (url) => (url.endsWith('/decide') ? { ok: true, body: decidedBody('deny', { note: 'use the cached still' }) } : { ok: true, body: {} });

    button(card(container)!, 'data-deny').fire('click');

    await vi.waitFor(() => expect(card(container)!.has('decided')).toBe(true));
    expect(posted[0]!.body).toEqual({ decision: 'deny', note: 'use the cached still' });
    expect(card(container)!.all().find((e) => e.has('answered-with'))!.text()).toBe('Denied 15:03: use the cached still');
    // A denial without a note sends none.
    const quiet = drawn(panel([request()]));
    posted.length = 0;
    button(card(quiet)!, 'data-deny').fire('click');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.body).toEqual({ decision: 'deny' });
  });

  it('ST-172: A request that is no longer waiting cannot be decided', async () => {
    const container = drawn(panel([request()]));
    reply = (url) => (url.endsWith('/decide')
      ? { ok: false, body: { error: 'This request is no longer waiting.', reason: 'not-waiting', names: [] } }
      : { ok: true, body: panel([], [request({ waiting: undefined })]) });

    button(card(container)!, 'data-allow').fire('click');

    await vi.waitFor(() => expect(container.all().find((e) => e.has('error') && e.text() !== '')?.text()).toBe('This request is no longer waiting.'));
    // The card stays readable and offers its buttons until the panel is drawn again; the board answers the click once and no call ran.
    expect(posted).toHaveLength(1);
    setLang('de');
    await expect(agent.decidePermission('project', 'demo-song', 'r-1', 'allow once')).rejects.toThrow('Diese Anfrage wartet nicht mehr.');
  });

  it('says a refusal in the board\'s language and keeps the note the user wrote', async () => {
    const container = drawn(panel([request()]));
    const note = card(container)!.all().find((e) => e.tagName === 'TEXTAREA')!;
    note.value = 'x'.repeat(501);
    note.fire('input');
    button(card(container)!, 'data-deny').fire('click');
    await vi.waitFor(() => expect(card(container)!.all().find((e) => e.has('error'))!.text()).toBe('A note has at most 500 characters.'));
    // The page says it itself; the board was not asked.
    expect(posted).toEqual([]);
    expect(note.value).toBe('x'.repeat(501));
    // A rule that Claude Code does not suggest (any more) is the board's refusal.
    reply = () => ({ ok: false, body: { error: 'Claude Code suggests no rule for this call.', reason: 'no-rule', names: [] } });
    await expect(agent.decidePermission('project', 'demo-song', 'r-1', 'always allow')).rejects.toThrow('Claude Code suggests no rule for this call.');
  });

  it('keeps the note being written across a redraw of the panel, with its focus', () => {
    const first = drawn(panel([request()]));
    const note = card(first)!.all().find((e) => e.tagName === 'TEXTAREA')!;
    note.value = 'use the cac';
    note.fire('input');
    note.focus();
    note.setSelectionRange(3, 5);
    // A second request arrives: the panel is drawn again into the same container.
    const container = first;
    agent.renderAgentPanel(container, panel([request(), request({ request: 'r-2', text: 'make' })]), Date.parse(SINCE));
    const notes = container.all().filter((e) => e.tagName === 'TEXTAREA' && e.getAttribute('data-note-for'));
    expect(notes.map((e) => [e.getAttribute('data-note-for'), e.value])).toEqual([['r-1', 'use the cac'], ['r-2', '']]);
    expect((globalThis as { document: { activeElement?: unknown } }).document.activeElement).toBe(notes[0]);
    expect(notes[0]!.selectionStart).toBe(3);
  });

  it('reads the decision at the request\'s place in the conversation, also after a reload and for a request that was withdrawn', () => {
    const container = drawn(panel([], [
      request({ waiting: undefined, decision: 'deny', note: 'use the cached still', decidedAt: DECIDED }),
      request({ request: 'r-2', text: 'make', waiting: undefined, decision: 'always allow', decidedAt: DECIDED }),
      request({ request: 'r-3', text: 'rm -rf cache', waiting: undefined }),
    ]));
    const lines = container.all().filter((e) => e.has('entry') && e.has('permission')).map((e) => e.text());
    expect(lines).toEqual([
      `The agent wants to run: Bash · ${FFMPEG} · Denied 15:03: use the cached still`,
      'The agent wants to run: Bash · make · Always allowed 15:03: Bash(ffmpeg:*)',
      'The agent wants to run: Bash · rm -rf cache · This request is no longer waiting.',
    ]);
    expect(card(container)).toBeUndefined();
    // Nothing waits in the panel's question part, either: its empty text stays.
    expect(container.all().find((e) => e.has('agent-waiting'))!.all().find((e) => e.has('empty'))).toBeDefined();
    setLang('de');
    expect(drawn(panel([request()])).all().find((e) => e.has('entry') && e.has('permission'))!.text()).toBe(`Der Agent möchte ausführen: Bash · ${FFMPEG}`);
  });

  it('draws a request that arrives over the live channel as a card, and one that is decided elsewhere away, without losing the message being written', async () => {
    const container = new FakeElement('aside');
    container.setAttribute('data-owner', 'projects/demo-song');
    reply = () => ({ ok: true, body: panel([]) });
    await agent.showAgentPanel(container, 'project:demo-song', true);
    expect(card(container)).toBeUndefined();
    const input = container.all().find((e) => e.tagName === 'TEXTAREA' && e.getAttribute('data-message-input') !== null)!;
    input.value = 'half a sentence';
    input.fire('input');

    reply = () => ({ ok: true, body: panel([request()]) });
    await agent.refreshConversation(container, 'project:demo-song');
    // The set of waiting requests changed, so the panel is drawn again – with the message the user was writing.
    expect(card(container)).toBeDefined();
    expect(container.all().find((e) => e.tagName === 'TEXTAREA' && e.getAttribute('data-message-input') !== null)!.value).toBe('half a sentence');

    reply = () => ({ ok: true, body: panel([], [request({ waiting: undefined, decision: 'allow once', decidedAt: DECIDED })]) });
    await agent.refreshConversation(container, 'project:demo-song');
    expect(card(container)).toBeUndefined();
    expect(container.all().find((e) => e.has('entry') && e.has('permission'))!.text()).toContain('Allowed once 15:03');
  });
});
