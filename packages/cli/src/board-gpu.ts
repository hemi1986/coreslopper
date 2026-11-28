import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConfigError, ValidationError, asErrorMessage, readVastConfig } from '@coreslopper/core';
import type { FetchLike } from '@coreslopper/providers';
import { json } from './board-http.js';
import { GPU_RENT_IN_PROGRESS, GpuDownFailed, gpuDown, gpuUp, type GpuUpStep, type SignalSource } from './gpu.js';
import { gpuChipText, gpuClock, gpuStatus, idleLeftText } from './gpu-status.js';

/**
 * The board's vast GPU routes (ST-077, G9 amended, G11): the chip's status, Rent GPU – whose progress streams as the
 * answer to the click, one JSON object per line – and Shut down. The shell guards the writes (`trustedWrite`).
 *
 *   GET  /api/gpu       RM-GpuStatus with the chip's text
 *   POST /api/gpu/up    CMD-RentGpu: {"step":"rented"|"booting"|"ready","text"} lines, or a last {"error"} line
 *   POST /api/gpu/down  CMD-ShutDownGpu: {shutDown}, with an `error` when some rental could not be shut down
 *
 * A missing key or an invalid setting is a 400 refusal with its text on every route.
 */

export interface GpuRoutesOptions {
  root: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  portalFetchImpl?: FetchLike;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  signals?: SignalSource;
}

export interface GpuRoutes {
  matches(path: string): boolean;
  handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean>;
}

/** A refusal the user can act on (a missing key, an invalid setting): a 400 with its text, never the shell's 500. */
function refusal(error: unknown): error is ConfigError | ValidationError {
  return error instanceof ConfigError || error instanceof ValidationError;
}

/** The refusal as the browser sees it: the rent lock's absolute path stays in the terminal. */
function boardText(error: unknown): string {
  const text = asErrorMessage(error);
  return text.startsWith(GPU_RENT_IN_PROGRESS) ? GPU_RENT_IN_PROGRESS : text;
}

export function gpuRoutes(options: GpuRoutesOptions): GpuRoutes {
  const shared = {
    root: options.root,
    ...(options.env ? { env: options.env } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  };
  const status = async () => {
    const value = await gpuStatus(shared);
    return {
      ...value,
      chip: value.error ? 'vast GPU: unknown' : gpuChipText(value),
      ...(value.runningSeconds !== undefined ? { running: gpuClock(value.runningSeconds) } : {}),
      ...(value.state === 'ready' ? { idleLeft: idleLeftText(value) } : {}),
    };
  };
  return {
    matches: (path) => path === '/api/gpu' || path.startsWith('/api/gpu/'),
    async handle(req, res, path) {
      if (req.method === 'GET' && path === '/api/gpu') {
        try {
          json(res, await status());
        } catch (error) {
          if (!refusal(error)) throw error;
          json(res, { error: asErrorMessage(error) }, 400);
        }
        return true;
      }
      if (req.method === 'POST' && path === '/api/gpu/up') {
        // A missing key or an invalid setting is refused before the stream starts.
        try {
          readVastConfig(options.env ?? process.env);
        } catch (error) {
          if (!refusal(error)) throw error;
          json(res, { error: asErrorMessage(error) }, 400);
          return true;
        }
        res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
        const line = (value: object) => res.write(`${JSON.stringify(value)}\n`);
        try {
          await gpuUp({
            ...shared,
            ...(options.portalFetchImpl ? { portalFetchImpl: options.portalFetchImpl } : {}),
            ...(options.signals ? { signals: options.signals } : {}),
            log: (text) => console.log(`board: ${text}`),
            progress: (step: GpuUpStep, text: string) => line({ step, text }),
          });
        } catch (error) {
          line({ error: boardText(error) });
        }
        res.end();
        return true;
      }
      if (req.method === 'POST' && path === '/api/gpu/down') {
        try {
          json(res, await gpuDown({ ...shared, log: (text) => console.log(`board: ${text}`) }));
        } catch (error) {
          if (refusal(error)) json(res, { error: asErrorMessage(error) }, 400);
          // Some rentals could not be shut down: the answer still lists the ones that were.
          else if (error instanceof GpuDownFailed) json(res, { shutDown: error.shutDown, error: error.message });
          else json(res, { error: asErrorMessage(error) }, 500);
        }
        return true;
      }
      return false;
    },
  };
}
