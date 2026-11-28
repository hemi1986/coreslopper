import type { IncomingMessage, ServerResponse } from 'node:http';
import { asErrorMessage } from '@coreslopper/core';
import type { FetchLike } from '@coreslopper/providers';
import { json } from './board-http.js';
import { gpuDown, gpuUp, type GpuUpStep, type SignalSource } from './gpu.js';
import { gpuChipText, gpuClock, gpuStatus, idleLeftText } from './gpu-status.js';

/**
 * The board's vast GPU routes (ST-077, G9 amended, G11): the chip's status, Rent GPU – whose progress streams as the
 * answer to the click, one JSON object per line – and Shut down. The shell guards the writes (`trustedWrite`).
 *
 *   GET  /api/gpu       RM-GpuStatus with the chip's text
 *   POST /api/gpu/up    CMD-RentGpu: {"step":"rented"|"booting"|"ready","text"} lines, or a last {"error"} line
 *   POST /api/gpu/down  CMD-ShutDownGpu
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
        json(res, await status());
        return true;
      }
      if (req.method === 'POST' && path === '/api/gpu/up') {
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
          line({ error: asErrorMessage(error) });
        }
        res.end();
        return true;
      }
      if (req.method === 'POST' && path === '/api/gpu/down') {
        const result = await gpuDown({ ...shared, log: (text) => console.log(`board: ${text}`) });
        json(res, result);
        return true;
      }
      return false;
    },
  };
}
