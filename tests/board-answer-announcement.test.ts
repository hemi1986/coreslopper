// An answer nobody waited for reaches the session on the project (CMD-AnnounceBoardAnswer, POL-AnnounceUnawaitedAnswer,
// ST-175): an answer or dismissal that no ask call was waiting for is sent by the board as one message into the project's
// live hosted session – here a fake Claude Code behind the host seam – and the question is recorded as delivered. The board
// waits a few seconds before it announces (the `announceTimer` seam runs that wait when the test says), so an ask that is
// still waiting delivers the answer itself. The terminal side, the session hook, is in tests/session-claim-hook.test.ts.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { ask } from '../packages/cli/src/ask.ts';
import { NOW, board, cleanup, type Fixture } from './helpers/agent-board.ts';

afterEach(cleanup);

/** Asked 40 minutes before NOW: its ask call returned `left-open` long ago. */
const ASKED = new Date(NOW.getTime() - 40 * 60_000).toISOString();
const ANSWER = '/api/agent/projects/demo-song/questions/s012-still/answer';
const LINE = 'The user answered the board question "s012-still" (Shot 12: which still?): use {"candidate":"b"}';

/** The surface of "s012-still": a required candidate picker over a, b and c, and the action "use". */
function stillSurface(): unknown[] {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's012-still',
        catalogId: SURFACE_CATALOG_ID,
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
            '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/candidate' } } }, message: 'Still' }],
            action: { event: { name: 'use', context: { candidate: { '@path': '/candidate' } } } },
          },
          { id: 'use-label', component: 'Text', text: 'Use this still' },
        ],
        dataModel: { candidate: '' },
      },
    },
  ];
}

const projectDir = (fixture: Fixture) => join(fixture.root, 'projects', 'demo-song');
const questionFile = (fixture: Fixture) => join(projectDir(fixture), 'review', 'questions', 's012-still.json');
const readQuestion = async (fixture: Fixture) => JSON.parse(await readFile(questionFile(fixture), 'utf8')) as Record<string, any>;
const written = (child: { written: string[] }) => child.written.map((line) => JSON.parse(line));

/** The stills of shot 12 and, unless told otherwise, the open question "s012-still". */
async function stills(fixture: Fixture, question = true): Promise<void> {
  await mkdir(join(projectDir(fixture), 'assets', 'shots', 's012'), { recursive: true });
  for (const still of ['a', 'b', 'c']) await writeFile(join(projectDir(fixture), 'assets', 'shots', 's012', `${still}.png`), still);
  if (!question) return;
  await mkdir(join(projectDir(fixture), 'review', 'questions'), { recursive: true });
  await writeFile(
    questionFile(fixture),
    JSON.stringify({ key: 's012-still', title: 'Shot 12: which still?', surface: stillSurface(), asked_at: ASKED, asked_by: 'board', session: 's-1', status: 'open' }),
  );
}

/** A board whose waits before sending an answer are collected: `due()` runs the ones scheduled so far, as if their seconds had passed. */
async function announcingBoard() {
  const scheduled: { work: () => Promise<void>; ms: number }[] = [];
  const fixture = await board(['demo-song'], {
    announceTimer: (work, ms) => {
      const entry = { work, ms };
      scheduled.push(entry);
      return () => scheduled.splice(scheduled.indexOf(entry), 1);
    },
  });
  const due = async () => {
    for (const entry of scheduled.splice(0)) await entry.work();
  };
  return { ...fixture, scheduled, due };
}

/** A live hosted session on "demo-song" that has reported its session and has no running turn. */
async function idleSession(fixture: Fixture) {
  await fixture.start('projects', 'demo-song');
  const child = fixture.spawned[0]!.child;
  child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
  child.written.length = 0;
  return child;
}

describe('announcing an answer nobody waited for (CMD-AnnounceBoardAnswer)', () => {
  it('ST-175: A hosted session is told an answer that came after it stopped waiting', async () => {
    const fixture = await announcingBoard();
    await stills(fixture);
    const child = await idleSession(fixture);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('idle');

    const answered = await fixture.call('POST', ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED });
    expect(answered.status).toBe(200);
    // Nothing goes to the session before the wait a waiting ask would need has passed.
    expect(child.written).toEqual([]);
    expect(fixture.scheduled.map((entry) => entry.ms)).toEqual([5000]);
    await fixture.due();

    // One message from the board, shown in the conversation as the board's, not the user's.
    expect(written(child)).toEqual([{ type: 'user', message: { role: 'user', content: LINE }, parent_tool_use_id: null }]);
    const { session } = (await fixture.get('/api/agent/projects/demo-song')).body;
    expect(session.conversation).toMatchObject([{ kind: 'user', board: true, text: LINE }]);
    expect(session.state).toBe('running');
    expect(await readQuestion(fixture)).toMatchObject({ status: 'answered', delivered_at: NOW.toISOString(), delivered_to: 'board' });
  });

  it('ST-175: An answer that an ask call is waiting for is not announced', async () => {
    const fixture = await announcingBoard();
    await stills(fixture, false);
    const child = await idleSession(fixture);
    const surface = join(fixture.root, 'surface.json');
    await writeFile(surface, JSON.stringify(stillSurface()));
    // The agent runs ask in a tool call of its turn: the question is asked, and ask waits for it.
    const command = `npm run cli -- ask demo-song --key s012-still --title "Shot 12: which still?" --surface ${surface}`;
    child.says({ type: 'assistant', message: { id: 'm-1', role: 'assistant', content: [{ type: 'tool_use', id: 't-1', name: 'Bash', input: { command } }] }, parent_tool_use_id: null });
    const out: string[] = [];
    const err: string[] = [];
    let asked!: () => void;
    const waiting = new Promise<void>((done) => (asked = done));
    const asking = ask(
      { dir: 'demo-song', key: 's012-still', title: 'Shot 12: which still?', surface },
      {
        now: () => NOW,
        sleep: (ms) => {
          asked();
          return new Promise((done) => setTimeout(done, Math.min(ms, 5)));
        },
        env: { CORESLOPPER_HOSTED_SESSION: '1', CLAUDE_CODE_SESSION_ID: 's-1' },
        root: fixture.root,
        boardRunning: async () => true,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
      },
    );
    await waiting;

    const answered = await fixture.call('POST', ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: NOW.toISOString() });
    expect(answered.status).toBe(200);
    expect(await asking).toBe(0);
    // The board's seconds pass after ask has taken the answer.
    await fixture.due();

    expect(err).toEqual([]);
    expect(JSON.parse(out[0]!)).toMatchObject({ status: 'answered', key: 's012-still', action: 'use', context: { candidate: 'b' } });
    expect(child.written).toEqual([]);
    const { session } = (await fixture.get('/api/agent/projects/demo-song')).body;
    expect(session.conversation.filter((entry: { board?: boolean }) => entry.board)).toEqual([]);
    expect(await readQuestion(fixture)).toMatchObject({ status: 'answered', delivered_to: 'ask' });
  });

  it('ST-175: Without a session nothing is announced and nothing starts', async () => {
    const fixture = await announcingBoard();
    await stills(fixture);
    expect(await fixture.claim('demo-song')).toBeUndefined();

    const answered = await fixture.call('POST', ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED });
    expect(answered.status).toBe(200);
    await fixture.due();

    expect(fixture.spawned).toEqual([]);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session).toBeNull();
    const question = await readQuestion(fixture);
    expect(question).toMatchObject({ status: 'answered', answer: { action: 'use', context: { candidate: 'b' } } });
    expect(question).not.toHaveProperty('delivered_at');
    expect(question).not.toHaveProperty('delivered_to');
  });

  it('tells a hosted session a dismissal, once, and queues it during a running turn', async () => {
    const fixture = await announcingBoard();
    await stills(fixture);
    const child = await idleSession(fixture);
    child.says({ type: 'assistant', message: { id: 'm-1', role: 'assistant', content: [{ type: 'tool_use', id: 't-1', name: 'Bash', input: { command: 'ls' } }] }, parent_tool_use_id: null });

    const dismissed = await fixture.call('POST', '/api/agent/projects/demo-song/questions/s012-still/dismiss', { askedAt: ASKED });
    expect(dismissed.status).toBe(200);
    await fixture.due();

    const line = 'The user dismissed the board question "s012-still" (Shot 12: which still?).';
    expect(written(child)).toEqual([{ type: 'user', message: { role: 'user', content: line }, parent_tool_use_id: null }]);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session.conversation.at(-1)).toMatchObject({ kind: 'user', board: true, queued: true, text: line });
    expect(await readQuestion(fixture)).toMatchObject({ status: 'dismissed', delivered_at: NOW.toISOString(), delivered_to: 'board' });
  });

  it('announces nothing once the session has ended', async () => {
    const fixture = await announcingBoard();
    await stills(fixture);
    const child = await idleSession(fixture);
    await fixture.call('POST', ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED });
    child.ends(0);
    await fixture.due();
    expect(child.written).toEqual([]);
    expect(await readQuestion(fixture)).not.toHaveProperty('delivered_at');

  });

  it('sends an answer from another computer into no session: it waits for the next ask', async () => {
    const fixture = await announcingBoard();
    await stills(fixture);
    const child = await idleSession(fixture);

    const answered = await fixture.call('POST', ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED }, { remote: '192.168.1.20' });
    expect(answered.status).toBe(200);
    await fixture.due();

    expect(fixture.scheduled).toEqual([]);
    expect(child.written).toEqual([]);
    const question = await readQuestion(fixture);
    expect(question).toMatchObject({ status: 'answered' });
    expect(question).not.toHaveProperty('delivered_at');
  });

  it('cancels the answers that wait to be sent when the board closes', async () => {
    const fixture = await announcingBoard();
    await stills(fixture);
    await idleSession(fixture);
    await fixture.call('POST', ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED });
    expect(fixture.scheduled).toHaveLength(1);
    await fixture.handler.close();
    expect(fixture.scheduled).toHaveLength(0);
  });
});
