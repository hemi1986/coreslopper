// ST-252: `meridian run -- <args…>` passes Meridian's command line through, tested with a stand-in for Meridian.
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError, meridianPythonPath } from '../packages/core/src/index.ts';
import {
  MERIDIAN_ADAPTER_COMMANDS,
  runMeridianCommand,
  type ProcessOptions,
  type ProcessResult,
  type RunProcess,
} from '../packages/cli/src/meridian.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'meridian-run-'));
  roots.push(root);
  return root;
}

function put(path: string, text = '# fake'): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** An installation (studio.py and its Python) in `dir`; `python` is the stand-in's text when given. */
function install(dir: string, python?: string): string {
  put(join(dir, 'studio.py'));
  const file = join(dir, ...meridianPythonPath('linux').split('/'));
  put(file, python ?? '# fake');
  if (python) chmodSync(file, 0o755);
  return file;
}

interface Call {
  command: string;
  args: string[];
  options: ProcessOptions;
}

/** Meridian as a stand-in: writes `out` and `err` the way the real process does and ends with `status`. */
function stand(out: string, err: string, status: number | null): { run: RunProcess; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    run: async (command, args, options = {}) => {
      calls.push({ command, args, options });
      if (err) options.onOutput?.('stderr', Buffer.from(err));
      if (out) options.onOutput?.('stdout', Buffer.from(out));
      return { status, stdout: '', stderr: '' } satisfies ProcessResult;
    },
  };
}

function sink(): { stdout: (chunk: Buffer) => void; stderr: (chunk: Buffer) => void; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, stdout: (chunk) => void out.push(chunk.toString('utf8')), stderr: (chunk) => void err.push(chunk.toString('utf8')) };
}

const linux = { platform: 'linux' as const, env: {} };

describe('meridian run', () => {
  it.each([0, 2, 3, 130])('catalog --json prints what Meridian printed and exits with its exit code %i', async (status) => {
    const root = workspace();
    const python = install(join(root, '.tools', 'meridian'));
    const answer = '{"ok": true,\n  "generators": ["a", "b"]}\n';
    const meridian = stand(answer, 'baking 12/40\r\n', status);
    const io = sink();
    const exit = await runMeridianCommand(root, ['catalog', '--json'], { ...linux, run: meridian.run, cwd: root, ...io });
    expect(exit).toBe(status);
    expect(io.out.join('')).toBe(answer);
    expect(io.err.join('')).toBe('baking 12/40\r\n');
    expect(meridian.calls).toHaveLength(1);
    // The arguments as given: no second --json, Meridian's own Python and studio.py, the folder the user is in.
    expect(meridian.calls[0]).toMatchObject({
      command: python,
      args: [join(root, '.tools', 'meridian', 'studio.py'), 'catalog', '--json'],
      options: { cwd: root },
    });
  });

  it('adds no --json of its own', async () => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const meridian = stand('{}', '', 0);
    await runMeridianCommand(root, ['plan', 'venue.yaml'], { ...linux, run: meridian.run, ...sink() });
    expect(meridian.calls[0]!.args.slice(1)).toEqual(['plan', 'venue.yaml']);
  });

  it('an argument with spaces, quotes or ; stays one argument, through a real process without a shell', async () => {
    if (process.platform === 'win32') return;
    const root = workspace();
    const tricky = ['a b', `it's "quoted"`, 'x; echo injected', '$(whoami)', '*', '--json=1', ''];
    const standIn = `#!${process.execPath}\nprocess.stdout.write(JSON.stringify(process.argv.slice(3)));\nprocess.stderr.write('progress\\n');\nprocess.exit(3);\n`;
    install(join(root, '.tools', 'meridian'), standIn);
    const io = sink();
    const exit = await runMeridianCommand(root, ['describe', ...tricky], { ...linux, cwd: root, ...io });
    expect(exit).toBe(3);
    expect(JSON.parse(io.out.join(''))).toEqual(['describe', ...tricky]);
    expect(io.err.join('')).toBe('progress\n');
  });

  it('runs Meridian in the folder the user is in, so relative paths mean what they typed', async () => {
    if (process.platform === 'win32') return;
    const root = workspace();
    const here = join(root, 'projects', 'demo');
    mkdirSync(here, { recursive: true });
    install(join(root, '.tools', 'meridian'), `#!${process.execPath}\nprocess.stdout.write(process.cwd());\n`);
    const io = sink();
    expect(await runMeridianCommand(root, ['validate', 'venue.yaml'], { ...linux, cwd: here, ...io })).toBe(0);
    expect(io.out.join('')).toBe(here);
  });

  it('without an installation it names meridian install and runs nothing', async () => {
    const root = workspace();
    const meridian = stand('{}', '', 0);
    const error = await runMeridianCommand(root, ['catalog', '--json'], { ...linux, run: meridian.run, ...sink() }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe('Meridian is not installed – run meridian install');
    expect(meridian.calls).toEqual([]);
  });

  it.each(MERIDIAN_ADAPTER_COMMANDS)("Meridian's adapter command %s is refused and runs nothing", async (command) => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const meridian = stand('{}', '', 0);
    for (const args of [[command], [command, 'storyboard.json'], ['--json', command]]) {
      const error = await runMeridianCommand(root, args, { ...linux, run: meridian.run, ...sink() }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as Error).message).toBe("coreslopper does not use Meridian's CoreSlopper adapter (ADR 0075)");
    }
    expect(meridian.calls).toEqual([]);
  });

  it('the five adapter commands are the only ones refused: an argument that merely names one is passed on', async () => {
    expect(MERIDIAN_ADAPTER_COMMANDS).toEqual(['slots', 'board', 'suggest', 'publish', 'handoff']);
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const meridian = stand('{}', '', 0);
    await runMeridianCommand(root, ['describe', 'slots'], { ...linux, run: meridian.run, ...sink() });
    expect(meridian.calls).toHaveLength(1);
  });

  it('no command after -- is an error, and a Meridian that does not start is one too', async () => {
    const root = workspace();
    install(join(root, '.tools', 'meridian'));
    const meridian = stand('{}', '', 0);
    await expect(runMeridianCommand(root, [], { ...linux, run: meridian.run, ...sink() })).rejects.toThrow('meridian run needs a Meridian command');
    await expect(runMeridianCommand(root, ['--json'], { ...linux, run: meridian.run, ...sink() })).rejects.toThrow('meridian run needs a Meridian command');
    expect(meridian.calls).toEqual([]);
    const missing: RunProcess = async () => ({ status: null, stdout: '', stderr: '', error: 'spawn ENOENT' });
    await expect(runMeridianCommand(root, ['catalog'], { ...linux, run: missing, ...sink() })).rejects.toThrow('Meridian did not start: spawn ENOENT');
  });
});
