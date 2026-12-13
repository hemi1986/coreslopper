// The project's last hosted sessions (ST-174, "Earlier sessions"): `keep`, `list` and `open` of packages/cli/src/session-history.ts over a
// cache folder – the limit of ten, the newest end first, an id that is no file name, a session kept again.
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nameableSession, sessionHistory, type HistoryView } from '../packages/cli/src/session-history.ts';

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'coreslopper-history-'));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const history = () => sessionHistory(folder, (reason) => `ended: ${reason}`);
const id = (n: number) => `a${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const minute = (n: number) => new Date(Date.UTC(2026, 11, 13, 14, n)).toISOString();
const ended = (n: number, extra: Partial<HistoryView> = {}, text = `Session ${n}`): HistoryView & { conversation: unknown[] } => ({
  state: 'ended',
  since: minute(0),
  session: id(n),
  endedAt: minute(n),
  endReason: 'user',
  conversation: [{ kind: 'user', text }],
  ...extra,
});

describe('the last hosted sessions of a project', () => {
  it('keeps an ended session with its conversation, lists it newest end first and opens it', async () => {
    const store = history();
    await store.keep('demo-song', ended(1, { firstMessage: 'Render', endText: 'Ended by you.' }));
    await store.keep('demo-song', ended(3, { endReason: 'Claude Code exited', endCode: 1 }));
    await store.keep('demo-song', ended(2));

    expect((await store.list('demo-song')).map((entry) => entry.session)).toEqual([id(3), id(2), id(1)]);
    expect((await store.list('demo-song'))[2]).toEqual({ session: id(1), since: minute(0), endedAt: minute(1), endReason: 'user', endText: 'Ended by you.', firstMessage: 'Render' });
    expect((await store.list('demo-song'))[0]).toMatchObject({ endReason: 'Claude Code exited', endCode: 1, endText: 'ended: Claude Code exited' });
    expect(await store.open('demo-song', id(2))).toMatchObject({ conversation: [{ text: 'Session 2' }] });
    // Another project has none.
    expect(await store.list('demo-meme')).toEqual([]);
    expect(await store.open('demo-meme', id(2))).toBeNull();
  });

  it('keeps the last ten: the eleventh pushes the oldest out, its conversation with it', async () => {
    const store = history();
    for (let n = 1; n <= 11; n++) await store.keep('demo-song', ended(n));

    expect((await store.list('demo-song')).map((entry) => entry.session)).toEqual(Array.from({ length: 10 }, (_, i) => id(11 - i)));
    expect(await store.open('demo-song', id(1))).toBeNull();
    expect((await readdir(join(folder, 'history', 'demo-song'))).sort()).toEqual(Array.from({ length: 10 }, (_, i) => `${id(i + 2)}.json`).sort());
    // One that ended before all ten is not kept at all.
    await store.keep('demo-song', ended(0));
    expect(await store.open('demo-song', id(0))).toBeNull();
    expect(await store.list('demo-song')).toHaveLength(10);
  });

  it('replaces a session kept again, as it ended the second time', async () => {
    const store = history();
    await store.keep('demo-song', ended(1));
    await store.keep('demo-song', ended(2));
    await store.keep('demo-song', ended(1, { endedAt: minute(30), endReason: 'idle 60 min' }, 'Resumed'));

    expect((await store.list('demo-song')).map((entry) => [entry.session, entry.endReason])).toEqual([[id(1), 'idle 60 min'], [id(2), 'user']]);
    expect(await store.open('demo-song', id(1))).toMatchObject({ conversation: [{ text: 'Resumed' }] });
  });

  it('keeps nothing that did not end, or that Claude Code gave no id a file may be named with', async () => {
    const store = history();
    await store.keep('demo-song', ended(1, { state: 'idle' }));
    await store.keep('demo-song', ended(2, { session: null }));
    await store.keep('demo-song', ended(3, { session: '../../x' }));
    await store.keep('demo-song', ended(4, { endedAt: undefined as unknown as string }));
    expect(await store.list('demo-song')).toEqual([]);
    expect(await readdir(folder)).toEqual([]);
    expect(await store.open('demo-song', '../../x')).toBeNull();
    expect([nameableSession(id(1)), nameableSession('-rf'), nameableSession('a/b'), nameableSession(null), nameableSession('short')]).toEqual([true, false, false, false, false]);
  });

  it('reads an index that was damaged or edited as far as it holds: entries without a usable id are dropped', async () => {
    const store = history();
    await store.keep('demo-song', ended(1));
    const { writeFile } = await import('node:fs/promises');
    await writeFile(join(folder, 'history', 'demo-song.json'), JSON.stringify({ sessions: [{ session: '../x', endedAt: minute(1) }, null, { session: id(1), endedAt: minute(1), since: minute(0), endReason: 'user', endText: 'x' }] }));
    expect((await store.list('demo-song')).map((entry) => entry.session)).toEqual([id(1)]);
    await writeFile(join(folder, 'history', 'demo-song.json'), '{ not json');
    expect(await store.list('demo-song')).toEqual([]);
  });
});
