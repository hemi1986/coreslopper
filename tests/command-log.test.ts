// ST-158: render and the bundling commands write their noise to renders/logs/ and print a summary.
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOG_TAIL_LINES, logStamp, logTail, withCommandLog } from '../packages/cli/src/command-log.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function setup() {
  const dir = join(await mkdtemp(join(tmpdir(), 'coreslopper-log-')), 'renders', 'logs');
  temporary.push(join(dir, '..', '..'));
  const lines: string[] = [];
  const terminal = { out: (line: string) => void lines.push(line), err: (line: string) => void lines.push(line) };
  return { dir, lines, terminal, now: new Date('2026-12-12T09:30:00.123Z') };
}

/** What a still render writes today: the bundler, Remotion's progress, a browser log line. */
function noisyStill(): void {
  console.log('Bundling Remotion composition for demo (12 public files)...');
  for (let index = 0; index < 60; index += 1) process.stdout.write(`webpack chunk ${index}\n`);
  process.stderr.write('Browser log: [three] context created\n');
  console.log('Still written to /tmp/renders/still-120.png');
}

describe('withCommandLog', () => {
  it('a successful still render prints at most 5 lines and logs the rest', async () => {
    const { dir, lines, terminal, now } = await setup();
    const output = await withCommandLog({ dir, command: 'render', now, terminal }, async (log) => {
      noisyStill();
      log.print('✔ Written renders/still-120.png');
      return 'renders/still-120.png';
    });
    expect(output).toBe('renders/still-120.png');
    expect(lines.length).toBeLessThanOrEqual(5);
    expect(lines[0]).toBe('✔ Written renders/still-120.png');
    const path = join(dir, `render-${logStamp(now)}.log`);
    expect(lines.at(-1)).toContain(`render-2026-12-12T09-30-00Z.log`);
    const text = await readFile(path, 'utf8');
    expect(text).toContain('webpack chunk 59');
    expect(text).toContain('Browser log');
    expect(text).toContain('✔ Written renders/still-120.png');
  });

  it('warnings reach the terminal in a quiet run', async () => {
    const { dir, lines, terminal, now } = await setup();
    await withCommandLog({ dir, command: 'render', now, terminal }, async () => {
      console.warn('Brand font Inter is missing: /x/inter.woff2');
      process.stderr.write('Warning: the composition has no audio\nnot a warning\n');
    });
    expect(lines).toContain('Brand font Inter is missing: /x/inter.woff2');
    expect(lines).toContain('Warning: the composition has no audio');
    expect(lines).not.toContain('not a warning');
  });

  it('a failing render prints the last 40 log lines and the log path, and throws on', async () => {
    const { dir, lines, terminal, now } = await setup();
    const failing = withCommandLog({ dir, command: 'render', now, terminal }, async () => {
      for (let index = 0; index < 100; index += 1) console.log(`frame ${index}`);
      throw new Error('Chromium crashed');
    });
    await expect(failing).rejects.toThrow('Chromium crashed');
    const path = join(dir, `render-${logStamp(now)}.log`);
    const tail = logTail(await readFile(path, 'utf8'));
    expect(tail).toHaveLength(LOG_TAIL_LINES);
    expect(lines.slice(1, -1)).toEqual(tail.map((line) => `  ${line}`));
    expect(tail.join('\n')).toContain('Chromium crashed');
    expect(lines.at(-1)).toContain(`render-2026-12-12T09-30-00Z.log`);
  });

  it('--verbose prints the full output as today and writes no log', async () => {
    const { dir, lines, terminal, now } = await setup();
    const written: string[] = [];
    const write = process.stdout.write;
    process.stdout.write = ((chunk: string) => (written.push(String(chunk)), true)) as typeof process.stdout.write;
    try {
      await withCommandLog({ dir, command: 'render', verbose: true, now, terminal }, async (log) => {
        expect(log.quiet).toBe(false);
        process.stdout.write('webpack chunk 1\n');
      });
    } finally {
      process.stdout.write = write;
    }
    expect(written).toEqual(['webpack chunk 1\n']);
    expect(lines).toEqual([]);
    expect(existsSync(dir) ? await readdir(dir) : []).toEqual([]);
  });

  it('restores stdout, stderr and console.warn after the run', async () => {
    const { dir, terminal, now } = await setup();
    const before = [process.stdout.write, process.stderr.write, console.log, console.error, console.warn];
    await withCommandLog({ dir, command: 'contact-sheet', now, terminal }, async () => undefined);
    await withCommandLog({ dir, command: 'contact-sheet', now, terminal }, async () => {
      throw new Error('x');
    }).catch(() => undefined);
    expect([process.stdout.write, process.stderr.write, console.log, console.error, console.warn]).toEqual(before);
  });
});
