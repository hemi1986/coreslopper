// A board over a temporary workspace, and a way to call its routes from the computer it runs on.
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createProject } from '../../packages/cli/src/new-project.ts';
import { boardHandler } from '../../packages/cli/src/release-board.ts';

export const repo = process.cwd();
const temporary: string[] = [];
const handlers: { close(): unknown }[] = [];
/** Closes the boards and removes the workspaces of the test that ran: `afterEach(cleanup)`. */
export async function cleanup(): Promise<void> {
  // Take both lists before the first await: a test that timed out goes on running, and the next test's boards and workspaces
  // must not be closed and removed under it.
  const closing = handlers.splice(0);
  const removing = temporary.splice(0);
  await Promise.all(closing.map((handler) => handler.close()));
  await Promise.all(removing.map((directory) => rm(directory, { recursive: true, force: true })));
}

export const NOW = new Date('2026-12-13T14:02:00.000Z');

/** What a request may differ in: the peer's address (`null`: none), headers, and a body sent as it is. */
interface CallExtra {
  remote?: string | null;
  headers?: Record<string, string>;
  raw?: string;
}

export interface Fixture {
  root: string;
  get(url: string, extra?: CallExtra): Promise<{ status: number; body: any }>;
  /** Any request, with its own peer address, headers or raw body. */
  call(method: string, url: string, payload?: unknown, extra?: CallExtra): Promise<{ status: number; body: any }>;
}

/** A workspace with the given projects, each at its first stage, and a board over it. */
export async function board(slugs: string[]): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-agent-'));
  temporary.push(root);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(repo, folder), join(root, folder), { recursive: true });
  for (const slug of slugs) await createProject({ root, slug, budget: 25 });
  const handler = boardHandler({ root, now: () => NOW, refresh: async () => undefined });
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
  return { root, get: (url, extra) => call('GET', url, undefined, extra), call };
}
