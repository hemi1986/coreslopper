import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { format } from 'node:util';

/** How many lines of the log a failed run prints. */
export const LOG_TAIL_LINES = 40;

/** A line that reads as a warning reaches the terminal even in a quiet run. */
const WARNING = /^\s*(?:⚠|warn(?:ing)?\b)/i;

export interface CommandLog {
  /** True unless `--verbose`: the renderer's and the bundler's output go to `path`, not to the terminal. */
  quiet: boolean;
  /** The log file of a quiet run; undefined with `--verbose`. */
  path?: string;
  /** A line for the terminal (one per output file, a summary); a quiet run also writes it to the log. */
  print(line: string): void;
}

export interface CommandLogOptions {
  /** The folder the log goes to: a project's `renders/logs/`. */
  dir: string;
  /** The command, the log's name: `<command>-<timestamp>.log`. */
  command: string;
  verbose?: boolean;
  now?: Date;
  /** The terminal; defaults to the process's own stdout and stderr as they were before the run. */
  terminal?: { out(line: string): void; err(line: string): void };
}

/** `2026-12-12T09:30:00.000Z` -> `2026-12-12T09-30-00Z`: sortable and safe in a file name. */
export function logStamp(now: Date): string {
  return now.toISOString().replace(/\.\d+Z$/, 'Z').replaceAll(':', '-');
}

/** The last `count` lines of a log, trailing blank lines left out. */
export function logTail(text: string, count = LOG_TAIL_LINES): string[] {
  const lines = text.split('\n');
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  return lines.slice(-count);
}

/**
 * Run a render or bundling command with its noise in a log file (ST-158). Quiet (the default): everything the run
 * writes to stdout and stderr – the renderer's progress, the bundler, ffmpeg – goes to `<dir>/<command>-<timestamp>.log`;
 * the terminal gets the lines the command `print`s, warnings, and the log's path. When the run fails, the terminal
 * also gets the log's last 40 lines and the error is thrown on. `verbose` changes nothing: today's full output.
 */
export async function withCommandLog<T>(options: CommandLogOptions, action: (log: CommandLog) => Promise<T>): Promise<T> {
  if (options.verbose) {
    return action({ quiet: false, print: (line) => console.log(line) });
  }
  const stdoutWrite = process.stdout.write;
  const stderrWrite = process.stderr.write;
  const consoleMethods = { log: console.log, info: console.info, debug: console.debug, error: console.error, warn: console.warn };
  const terminal = options.terminal ?? {
    out: (line: string) => void stdoutWrite.call(process.stdout, `${line}\n`),
    err: (line: string) => void stderrWrite.call(process.stderr, `${line}\n`),
  };
  mkdirSync(options.dir, { recursive: true });
  const path = join(options.dir, `${options.command}-${logStamp(options.now ?? new Date())}.log`);
  appendFileSync(path, '');
  const shown = relative(process.cwd(), path) || path;
  const append = (text: string) => appendFileSync(path, text);
  let pending = '';
  const capture = (chunk: unknown, encoding?: unknown, callback?: unknown): boolean => {
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString(typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
    append(text);
    pending += text;
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) if (WARNING.test(line)) terminal.err(line);
    const done = typeof encoding === 'function' ? encoding : callback;
    if (typeof done === 'function') done();
    return true;
  };
  process.stdout.write = capture as typeof process.stdout.write;
  process.stderr.write = capture as typeof process.stderr.write;
  // The console too: a host (a test runner) may route it around process.stdout.
  for (const method of ['log', 'info', 'debug', 'error'] as const) {
    console[method] = (...parts: unknown[]) => void capture(`${format(...parts)}\n`);
  }
  console.warn = (...parts: unknown[]) => {
    const line = format(...parts);
    append(`${line}\n`);
    terminal.err(line);
  };
  const restore = () => {
    process.stdout.write = stdoutWrite;
    process.stderr.write = stderrWrite;
    Object.assign(console, consoleMethods);
  };
  const log: CommandLog = {
    quiet: true,
    path,
    print: (line) => {
      append(`${line}\n`);
      terminal.out(line);
    },
  };
  try {
    const result = await action(log);
    restore();
    terminal.out(`Log: ${shown}`);
    return result;
  } catch (error) {
    restore();
    append(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    const tail = logTail(readFileSync(path, 'utf8'));
    terminal.err(`Last ${tail.length} line(s) of ${shown}:`);
    for (const line of tail) terminal.err(`  ${line}`);
    terminal.err(`Log: ${shown}`);
    throw error;
  }
}
