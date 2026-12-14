// A hosted agent session over a fake Claude Code (ST-168, ST-169): the board's handler with `options.agent.spawn` returning a
// process the test speaks for, and a way to call its routes. Shared by the tests of the session routes.
import { EventEmitter } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createProject } from '../../packages/cli/src/new-project.ts';
import type { HostChild } from '../../packages/cli/src/agent-host.ts';
import { boardHandler } from '../../packages/cli/src/release-board.ts';

export const repo = process.cwd();
const temporary: string[] = [];
const handlers: { close(): unknown }[] = [];
/** Closes the boards and removes the workspaces of the test that ran: `afterEach(cleanup)`. */
export async function cleanup(): Promise<void> {
  await Promise.all(handlers.splice(0).map((handler) => handler.close()));
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
}

export const NOW = new Date('2026-12-13T14:02:00.000Z');

/** A Claude Code that runs: what the board wrote to its stdin, and a way to make it speak and exit. */
export class FakeClaude extends EventEmitter implements HostChild {
  written: string[] = [];
  killed: string[] = [];
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdinEvents = new EventEmitter();
  stdin = { write: (chunk: string) => this.written.push(chunk), end: () => undefined, on: (event: 'error', listener: (error: Error) => void) => this.stdinEvents.on(event, listener) };
  constructor(public pid: number | undefined = 4242) {
    super();
  }
  /** Claude Code ends: its process exits and its streams close. */
  ends(code: number | null = 0, signal: NodeJS.Signals | null = null) {
    this.emit('exit', code, signal);
    this.emit('close', code, signal);
  }
  kill(signal: NodeJS.Signals = 'SIGTERM') {
    this.killed.push(signal);
    queueMicrotask(() => this.ends(null, signal));
    return true;
  }
  says(event: unknown) {
    this.stdout.emit('data', Buffer.from(JSON.stringify(event) + '\n'));
  }
  complains(text: string) {
    this.stderr.emit('data', Buffer.from(text));
  }
}

/** What a request may differ in: the peer's address (`null`: none), headers, and a body sent as it is. */
interface CallExtra {
  remote?: string | null;
  headers?: Record<string, string>;
  raw?: string;
}

export interface Fixture {
  root: string;
  spawned: { bin: string; args: readonly string[]; cwd: string; env: NodeJS.ProcessEnv; child: FakeClaude }[];
  handler: ReturnType<typeof boardHandler>;
  /** The board with Claude Code installed, unless `found` is false. */
  start(scope: 'projects' | 'series', slug: string, message?: unknown): Promise<{ status: number; body: any }>;
  get(url: string, extra?: CallExtra): Promise<{ status: number; body: any }>;
  /** Any request, with its own peer address, headers or raw body. */
  call(method: string, url: string, payload?: unknown, extra?: CallExtra): Promise<{ status: number; body: any }>;
  claim(slug: string): Promise<any>;
}

/** A workspace with the given projects, each at its first stage, and a board over it. */
export async function board(
  slugs: string[],
  options: { now?: () => Date; found?: boolean; defaults?: string; container?: boolean; env?: NodeJS.ProcessEnv; boardPid?: number; processRuns?: (pid: number) => boolean; processStart?: (pid: number) => string | undefined; resumeWaitMs?: number; announceTimer?: (work: () => Promise<void>, ms: number) => () => void } = {},
): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-agent-'));
  temporary.push(root);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(repo, folder), join(root, folder), { recursive: true });
  for (const slug of slugs) await createProject({ root, slug, budget: 25 });
  // Written after the projects: creating one reads the defaults, and a defaults file the board cannot read is a case here.
  if (options.defaults !== undefined) await writeFile(join(root, 'config', 'defaults.yaml'), options.defaults);
  const spawned: Fixture['spawned'] = [];
  const handler = boardHandler({
    root,
    now: options.now ?? (() => NOW),
    refresh: async () => undefined,
    agent: {
      env: { PATH: '/usr/bin', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', ANTHROPIC_API_KEY: 'sk-test', ...options.env },
      claudeBin: () => (options.found === false ? undefined : '/usr/local/bin/claude'),
      container: options.container ?? false,
      ...(options.boardPid === undefined ? {} : { boardPid: options.boardPid }),
      ...(options.processRuns === undefined ? {} : { processRuns: options.processRuns }),
      ...(options.resumeWaitMs === undefined ? {} : { resumeWaitMs: options.resumeWaitMs }),
      ...(options.announceTimer === undefined ? {} : { announceTimer: options.announceTimer }),
      // The fake processes have no /proc entry worth reading: a machine that runs a process under their pid must not change the claim.
      processStart: options.processStart ?? (() => undefined),
      spawn: (bin, args, spawnOptions) => {
        const child = new FakeClaude(4200 + spawned.length);
        spawned.push({ bin, args, cwd: spawnOptions.cwd, env: spawnOptions.env, child });
        return child;
      },
    },
  });
  handlers.push(handler);
  const call = (method: string, url: string, payload?: unknown, extra: CallExtra = {}) => {
    const text = extra.raw ?? (payload === undefined ? undefined : JSON.stringify(payload));
    const req = Object.assign(Readable.from(text === undefined ? [] : [Buffer.from(text)]), {
      method,
      url,
      headers: { host: '127.0.0.1:4848', origin: 'http://127.0.0.1:4848', 'content-type': 'application/json', ...extra.headers },
      // The address of the connection: the board's own page comes from the loopback.
      socket: extra.remote === null ? {} : { remoteAddress: extra.remote ?? '127.0.0.1' },
    });
    return new Promise<{ status: number; body: any }>((done) => {
      const chunks: Buffer[] = [];
      const res = {
        statusCode: 200,
        setHeader() {},
        writeHead(status: number) { this.statusCode = status; return this; },
        write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
        end(chunk?: Buffer | string) {
          if (chunk) chunks.push(Buffer.from(chunk));
          done({ status: this.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        },
      };
      void handler(req as never, res as never);
    });
  };
  return {
    root,
    spawned,
    handler,
    start: (scope, slug, message) => call('POST', `/api/agent/${scope}/${slug}/sessions`, message === undefined ? {} : { message }),
    get: (url, extra) => call('GET', url, undefined, extra),
    call,
    claim: async (slug) => {
      const file = join(root, '.cache', 'agent-sessions', `${slug}.json`);
      return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : undefined;
    },
  };
}

