// `import-run` turns the shell calls of a `kataster.run` file (version 2) into a terminal recording of the project
// (feature kataster-run-import). The product knows the file format only.
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ValidationError, parseTerminalRecording } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { importRun } from '../packages/cli/src/import-run.ts';
import { editShots, inWorkspace, localMotionWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';
import { validateProject } from '../packages/cli/src/validate.ts';

const workspaces: KitWorkspace[] = [];

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

type Event = Record<string, unknown>;

/** A shell call of a run file. */
function shell(seq: number, at: string, command: string, output: string | undefined, extra: Event = {}): Event {
  return {
    seq,
    stream: 'main',
    at,
    durationMs: 0,
    type: 'tool',
    tool: 'Bash',
    kind: 'shell',
    command,
    status: 'ok',
    ...(output === undefined
      ? {}
      : {
          output: {
            text: output,
            truncated: false,
            lines: output.split('\n').length,
            chars: output.length,
          },
        }),
    ...extra,
  };
}

const run = (events: Event[], head: Event = {}) => JSON.stringify({ format: 'kataster.run', version: 2, events, ...head });

/** A copy of the demo project in a temp workspace, and a run file beside it. */
async function setup(content: string): Promise<{ project: string; file: string; workspace: KitWorkspace }> {
  const workspace = await localMotionWorkspace();
  workspaces.push(workspace);
  const file = join(workspace.root, 'session.json');
  await writeFile(file, content);
  return { project: workspace.projectDir, file, workspace };
}

const recordingOf = async (project: string, name: string) =>
  parseTerminalRecording(parse(await readFile(join(project, 'terminal', `${name}.yaml`), 'utf8')), `terminal/${name}.yaml`);

const refusal = async (content: string, options: Parameters<typeof importRun>[2] = { name: 'x' }) => {
  const { project, file } = await setup(content);
  const result = await importRun(project, file, options).then(
    () => undefined,
    (error: unknown) => error as Error,
  );
  expect(existsSync(join(project, 'terminal'))).toBe(false);
  return { message: result?.message, file };
};

describe('import-run', () => {
  it('ST-146: Shell calls become command and output entries', async () => {
    const { project, file, workspace } = await setup(
      run([
        shell(0, '2026-12-06T10:00:00.000Z', 'npm test', '12 passed', {
          durationMs: 4000,
        }),
        {
          seq: 1,
          stream: 'main',
          at: '2026-12-06T10:00:05.000Z',
          durationMs: 0,
          type: 'tool',
          tool: 'Read',
          kind: 'read',
          input: { file_path: 'a.ts' },
          status: 'ok',
        },
        {
          seq: 2,
          stream: 'main',
          at: '2026-12-06T10:00:06.000Z',
          durationMs: 0,
          type: 'thinking',
        },
        shell(3, '2026-12-06T10:00:10.000Z', 'git status', 'clean', {
          durationMs: 1000,
          status: 'error',
        }),
      ]),
    );

    const result = await importRun(project, file, { name: 'notes-app' });

    expect(result).toEqual({
      file: 'terminal/notes-app.yaml',
      entries: 4,
      cut: 0,
    });
    const recording = await recordingOf(project, 'notes-app');
    expect(recording.title).toBe('notes-app');
    expect(recording.prompt).toBeUndefined();
    expect(recording.entries).toEqual([
      { at: '2026-12-06T10:00:00.000Z', kind: 'command', text: 'npm test' },
      { at: '2026-12-06T10:00:04.000Z', kind: 'output', text: '12 passed' },
      { at: '2026-12-06T10:00:10.000Z', kind: 'command', text: 'git status' },
      {
        at: '2026-12-06T10:00:11.000Z',
        kind: 'output',
        text: 'clean',
        tone: 'error',
      },
    ]);

    // Validation accepts it, as it does a hand-written one.
    const target = workspace;
    await editShots(target, {
      'shot-004': {
        source: 'motion',
        motion: {
          component: 'Terminal',
          props: { recording: 'terminal/notes-app.yaml', entries: [1, 4] },
        },
      },
    });
    const { terminalRecordings } = await inWorkspace(target, () => validateProject(target.projectDir, { write: false }));
    expect(terminalRecordings['terminal/notes-app.yaml']).toEqual(recording);
  });

  it('ST-146: A long output and a cut command are shown as cut', async () => {
    const lines = Array.from({ length: 60 }, (_, index) => `line ${index + 1}`);
    const { project, file } = await setup(
      run([
        shell(0, '2026-12-06T10:00:00.000Z', 'seq 60', lines.join('\n'), {
          durationMs: 2000,
        }),
        shell(1, '2026-12-06T10:01:00.000Z', 'cat <<EOF …', undefined, {
          commandTruncated: true,
          commandChars: 3200,
        }),
      ]),
    );

    const result = await importRun(project, file, {
      name: 'long',
      maxLines: 10,
    });

    expect(result.cut).toBe(1);
    const { entries } = await recordingOf(project, 'long');
    expect(entries[1]!.text.split('\n')).toEqual(['line 1', 'line 2', 'line 3', 'line 4', 'line 5', '…', 'line 56', 'line 57', 'line 58', 'line 59', 'line 60']);
    expect(entries.slice(2)).toEqual([
      { at: '2026-12-06T10:01:00.000Z', kind: 'command', text: 'cat <<EOF …' },
      {
        at: '2026-12-06T10:01:00.000Z',
        kind: 'output',
        text: '# command cut, 3200 characters',
        tone: 'muted',
      },
    ]);
  });

  it('ST-146: Another version is refused', async () => {
    const { project, file } = await setup(
      JSON.stringify({
        format: 'kataster.run',
        version: 3,
        events: [shell(0, '2026-12-06T10:00:00.000Z', 'ls', 'a')],
      }),
    );

    const refused = importRun(project, file, { name: 'notes-app' });

    await expect(refused).rejects.toThrow(/version 3.*reads version 2/);
    await expect(refused).rejects.toThrow(file);
    expect(existsSync(join(project, 'terminal'))).toBe(false);
  });

  it('ST-146: An existing recording is kept, and a range picks the events', async () => {
    const { project, file } = await setup(
      run(Array.from({ length: 30 }, (_, index) => shell(index, `2026-12-06T10:${String(index).padStart(2, '0')}:00.000Z`, `echo ${index}`, `${index}`))),
    );
    await mkdir(join(project, 'terminal'));
    await writeFile(join(project, 'terminal', 'notes-app.yaml'), 'keep: me\n');

    const refused = importRun(project, file, { name: 'notes-app' });

    await expect(refused).rejects.toThrow('terminal/notes-app.yaml');
    await expect(refused).rejects.toThrow('--force');
    expect(await readFile(join(project, 'terminal', 'notes-app.yaml'), 'utf8')).toBe('keep: me\n');

    await importRun(project, file, {
      name: 'notes-app',
      force: true,
      from: 12,
      to: 20,
    });

    const { entries } = await recordingOf(project, 'notes-app');
    expect(entries.filter((entry) => entry.kind === 'command').map((entry) => entry.text)).toEqual(Array.from({ length: 9 }, (_, index) => `echo ${index + 12}`));
  });
});

describe('import-run refusals', () => {
  it('names the file for input that is not a version 2 run with a shell call', async () => {
    for (const content of [
      'not json',
      JSON.stringify({ format: 'other', version: 2, events: [] }),
      run([
        {
          seq: 0,
          at: '2026-12-06T10:00:00.000Z',
          durationMs: 0,
          type: 'thinking',
        },
      ]),
    ]) {
      const { message, file } = await refusal(content);
      expect(message).toContain(file);
    }
  });

  it('refuses a range that is reversed or holds no shell call, and bad names and limits', async () => {
    const content = run([shell(5, '2026-12-06T10:00:00.000Z', 'ls', 'a')]);
    expect((await refusal(content, { name: 'x', from: 9, to: 2 })).message).toContain('--from');
    expect((await refusal(content, { name: 'x', from: 6 })).message).toContain('no shell call');
    expect((await refusal(content, { name: '../x' })).message).toContain('--name');
    expect((await refusal(content, { name: 'x', maxLines: 0 })).message).toContain('--max-lines');
  });

  it('refuses a duration that leaves the range of dates, naming the call', async () => {
    const { message, file } = await refusal(run([shell(7, '2026-12-06T10:00:00.000Z', 'ls', 'a', { durationMs: 1e16 })]));
    expect(message).toContain(file);
    expect(message).toContain('shell call 7');
  });

  it('refuses a project that does not exist and writes nothing', async () => {
    const { workspace, file } = await setup(run([shell(0, '2026-12-06T10:00:00.000Z', 'ls', 'a')]));
    const typo = join(workspace.root, 'projects', 'typo');
    const refused = importRun(typo, file, { name: 'x' });
    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('project.yaml');
    expect(existsSync(typo)).toBe(false);
  });

  it('refuses a shell call it cannot read, naming its seq', async () => {
    const { message } = await refusal(run([{ ...shell(4, '2026-12-06T10:00:00.000Z', 'ls', 'a'), status: 'weird' }]));
    expect(message).toContain('shell call 4');
    expect(message).toContain('status');
  });

  it('names the field of a shell call it cannot read', async () => {
    const call = shell(6, '2026-12-06T10:00:00.000Z', 'ls', 'a');
    const output = await refusal(run([{ ...call, output: { text: 5 } }]));
    expect(output.message).toContain('shell call 6 output.text');
    const chars = await refusal(run([{ ...call, commandTruncated: true, commandChars: -3 }]));
    expect(chars.message).toContain('shell call 6 commandChars');
  });
});

describe('import-run input details', () => {
  it('needs at and durationMs only on shell calls', async () => {
    const { project, file } = await setup(run([{ seq: 0, type: 'thinking' }, { seq: 1, type: 'prompt', text: 'hi' }, shell(2, '2026-12-06T10:00:00.000Z', 'ls', 'a')]));
    expect((await importRun(project, file, { name: 'x' })).entries).toBe(2);
  });

  it('adds the duration in the form of the call time, whatever the time zone', async () => {
    const { project, file } = await setup(
      run([shell(0, '2026-12-06T10:00:00+02:00', 'a', 'x', { durationMs: 4000 }), shell(1, '2026-12-06T10:01:00', 'b', 'y', { durationMs: 4000 })]),
    );
    await importRun(project, file, { name: 'x' });
    const { entries } = await recordingOf(project, 'x');
    expect(entries.map((entry) => entry.at)).toEqual(['2026-12-06T10:00:00+02:00', '2026-12-06T10:00:04.000+02:00', '2026-12-06T10:01:00', '2026-12-06T10:01:04.000']);
  });

  it('normalises line ends and trailing newlines, cut or not', async () => {
    const { project, file } = await setup(run([shell(0, '2026-12-06T10:00:00.000Z', 'a', 'one\r\ntwo\n'), shell(1, '2026-12-06T10:00:01.000Z', 'b', '1\r\n2\r\n3\r\n4\n\n')]));
    await importRun(project, file, { name: 'x', maxLines: 2 });
    const { entries } = await recordingOf(project, 'x');
    expect(entries.filter((entry) => entry.kind === 'output').map((entry) => entry.text)).toEqual(['one\ntwo', '1\n…\n4']);
  });

  it('names no range in the refusal of an empty file', async () => {
    const { message } = await refusal(run([]));
    expect(message).toContain('no shell call');
    expect(message).not.toContain('no event lies');
  });

  const commit = (seq: number, at: string, extra: Event = {}): Event => ({ seq, stream: 'main', at, durationMs: 0, type: 'commit', match: 'hash', ...extra });
  const fileOf = (path: string, status: string, diff: string, extra: Event = {}): Event => ({ path, status, additions: 1, deletions: 0, diff, truncated: false, ...extra });

  it('ST-147: A commit shows subject, file list and diff', async () => {
    const { project, file } = await setup(
      run([
        shell(0, '2026-12-06T10:00:00.000Z', 'git commit -m "feat: add notes"', '[main 1a2b3c4] feat: add notes', { durationMs: 1000 }),
        commit(1, '2026-12-06T10:00:01.000Z', {
          hash: '1a2b3c4',
          subject: 'feat: add notes',
          stats: { files: 2, additions: 2, deletions: 1 },
          files: [
            fileOf('src/a.ts', 'added', '--- /dev/null\n+++ b/src/a.ts\n@@ -0,0 +1 @@\n+a\n'),
            fileOf('src/b.ts', 'modified', '--- a/src/b.ts\n+++ b/src/b.ts\n@@ -1 +1 @@\n-x\n+y\n', { deletions: 1 }),
          ],
        }),
      ]),
    );

    await importRun(project, file, { name: 'c' });

    const { entries } = await recordingOf(project, 'c');
    expect(entries.slice(2)).toEqual([
      { at: '2026-12-06T10:00:01.000Z', kind: 'command', text: 'git show 1a2b3c4' },
      {
        at: '2026-12-06T10:00:01.000Z',
        kind: 'output',
        text: [
          'feat: add notes',
          '',
          '2 files changed, 2 insertions(+), 1 deletions(-)',
          'A src/a.ts',
          'M src/b.ts',
          '--- /dev/null',
          '+++ b/src/a.ts',
          '@@ -0,0 +1 @@',
          '+a',
          '--- a/src/b.ts',
          '+++ b/src/b.ts',
          '@@ -1 +1 @@',
          '-x',
          '+y',
        ].join('\n'),
      },
    ]);
  });

  it('ST-147: A commit without diff shows only subject and stats', async () => {
    const { project, file } = await setup(
      run([commit(0, '2026-12-06T10:00:00.000Z', { match: 'no-repo', subject: 'fix: typo', hash: '9f8e7d6' })]),
    );

    await importRun(project, file, { name: 'c' });

    const { entries } = await recordingOf(project, 'c');
    expect(entries).toEqual([
      { at: '2026-12-06T10:00:00.000Z', kind: 'command', text: 'git show 9f8e7d6' },
      { at: '2026-12-06T10:00:00.000Z', kind: 'output', text: 'fix: typo' },
    ]);
  });

  it('ST-147: A long diff is cut like any output', async () => {
    const diff = ['--- a/x', '+++ b/x', '@@ -1 +1 @@', ...Array.from({ length: 294 }, (_, i) => `+line ${i}`)].join('\n');
    const { project, file } = await setup(
      run([commit(0, '2026-12-06T10:00:00.000Z', { hash: 'abc1234', subject: 'big', files: [fileOf('x', 'modified', diff)] })]),
    );

    const result = await importRun(project, file, { name: 'c', maxLines: 20 });

    expect(result.cut).toBe(1);
    const lines = (await recordingOf(project, 'c')).entries[1]!.text.split('\n');
    expect(lines).toEqual([
      'big',
      '',
      'M x',
      '--- a/x',
      '+++ b/x',
      '@@ -1 +1 @@',
      '+line 0',
      '+line 1',
      '+line 2',
      '+line 3',
      '…',
      ...Array.from({ length: 10 }, (_, i) => `+line ${284 + i}`),
    ]);
  });

  it('ST-147: A commit without a hash', async () => {
    const { project, file } = await setup(
      run([
        commit(0, '2026-12-06T10:00:00.000Z', { match: 'no-repo', subject: 'wip' }),
        commit(1, '2026-12-06T10:00:01.000Z', { match: 'no-repo' }),
        shell(2, '2026-12-06T10:00:02.000Z', 'ls', 'a'),
      ]),
    );

    await importRun(project, file, { name: 'c' });

    const { entries } = await recordingOf(project, 'c');
    expect(entries.slice(0, 2)).toEqual([
      { at: '2026-12-06T10:00:00.000Z', kind: 'command', text: 'git show' },
      { at: '2026-12-06T10:00:00.000Z', kind: 'output', text: 'wip' },
    ]);
    expect(entries).toHaveLength(4);
  });

  it('keeps a renamed and a binary file, and takes a commit by its seq in the range', async () => {
    const { project, file } = await setup(
      run([
        commit(0, '2026-12-06T10:00:00.000Z', { hash: 'aaaaaaa', subject: 'skipped' }),
        commit(1, '2026-12-06T10:00:01.000Z', {
          hash: 'bbbbbbb',
          subject: 'move',
          files: [fileOf('new.ts', 'renamed', '', { previousPath: 'old.ts' }), fileOf('img.png', 'added', '', { binary: true })],
        }),
      ]),
    );

    await importRun(project, file, { name: 'c', from: 1 });

    const { entries } = await recordingOf(project, 'c');
    expect(entries.map((entry) => entry.text)).toEqual(['git show bbbbbbb', 'move\n\nR old.ts -> new.ts\nA img.png\nBinary file img.png']);
  });

  it('shows the stats line of a commit without files', async () => {
    const { project, file } = await setup(
      run([commit(0, '2026-12-06T10:00:00.000Z', { match: 'no-repo', hash: '9f8e7d6', subject: 'fix: typo', stats: { files: 1, additions: 1, deletions: 0 } })]),
    );

    await importRun(project, file, { name: 'c' });

    expect((await recordingOf(project, 'c')).entries[1]!.text).toBe('fix: typo\n\n1 files changed, 1 insertions(+), 0 deletions(-)');
  });

  it('treats a blank subject as none, and refuses stats, hashes and paths that break the layout', async () => {
    const at = '2026-12-06T10:00:00.000Z';
    const { project, file } = await setup(run([commit(0, at, { match: 'no-repo', subject: '   ' }), shell(1, at, 'ls', 'a')]));
    await importRun(project, file, { name: 'c' });
    expect((await recordingOf(project, 'c')).entries.map((entry) => entry.text)).toEqual(['ls', 'a']);

    const bad: [Event, string][] = [
      [{ stats: { files: -3, additions: 1, deletions: 0 } }, 'commit 0 stats.files'],
      [{ stats: { files: 1, additions: 0.5, deletions: 0 } }, 'commit 0 stats.additions'],
      [{ hash: 'abc\nrm' }, 'commit 0 hash'],
      [{ hash: 'abc1234', files: [fileOf('x\r\ny', 'added', '')] }, 'commit 0 files.0.path'],
      [{ hash: 'abc1234', files: [fileOf('b', 'renamed', '', { previousPath: 'a\nb' })] }, 'commit 0 files.0.previousPath'],
    ];
    for (const [extra, field] of bad) {
      const { message } = await refusal(run([commit(0, at, extra)]));
      expect(message).toContain(field);
    }
    expect((await refusal(run([commit(0, at, { match: 'no-repo' })]))).message).toContain('no shell call or commit');
  });

  it('refuses a commit whose files are not a list, naming the field', async () => {
    const { message } = await refusal(run([commit(4, '2026-12-06T10:00:00.000Z', { hash: 'aaaaaaa', files: 'x' })]));
    expect(message).toContain('commit 4 files');
  });
});
