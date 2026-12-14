import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import {
  DEFAULT_WATCH_OPTIONS,
  isStalled,
  watchEvents,
  writeTextAtomic,
  type ProjectPulse,
  type WatchEvent,
  type WatchOptions,
  type WatchSnapshot,
} from '@coreslopper/core';
import { productionProject, projectDirs, type ProductionProject } from './board-production.js';
import type { GpuWatchResult } from './gpu-watch.js';

// The watchdog's production round: read every project as the board does,
// compare with the last round, and record what changed. It writes only its own
// files in .cache/watch/; it never touches state.json and never starts a stage.

export const watchDir = (root: string) => join(root, '.cache', 'watch');
export const snapshotPath = (root: string) => join(watchDir(root), 'snapshot.json');
export const eventsPath = (root: string) => join(watchDir(root), 'events.jsonl');

/** Events kept in the log; older ones are dropped when it grows past twice this. */
const KEEP_EVENTS = 500;

export function pulseOf(project: ProductionProject, now: Date, options: WatchOptions): ProjectPulse {
  const current = project.stages.find((stage) => stage.id === project.current);
  const pulse: ProjectPulse = {
    phase: project.phase,
    ...(current ? { current: current.id, currentStatus: current.status } : {}),
    failed: project.stages.filter((stage) => stage.status === 'failed').map((stage) => stage.id),
    renders: Object.fromEntries(project.renders.map((render) => [render.name, render.modified])),
    progress: project.progress,
    ...(project.lastActivity ? { lastActivity: project.lastActivity } : {}),
    needsFix: project.queue?.['needs-fix'] ?? 0,
    spentShare: project.budget.totalUsd > 0 ? project.budget.spentUsd / project.budget.totalUsd : 0,
    stalled: false,
  };
  pulse.stalled = isStalled(pulse, now, options);
  return pulse;
}

export async function loadSnapshot(root: string): Promise<WatchSnapshot | undefined> {
  try {
    const snapshot = JSON.parse(await readFile(snapshotPath(root), 'utf8')) as WatchSnapshot;
    return snapshot.version === 1 && typeof snapshot.at === 'string' ? snapshot : undefined;
  } catch {
    return undefined;
  }
}

/** The newest events first. */
export async function loadEvents(root: string, limit = 100): Promise<WatchEvent[]> {
  const text = await readFile(eventsPath(root), 'utf8').catch(() => '');
  const events: WatchEvent[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as WatchEvent);
    } catch {
      // a torn line
    }
  }
  return events.reverse().slice(0, limit);
}

/** Appends events of the workspace or its projects to the production's event log (Activity in the board). */
export async function appendEvents(root: string, events: WatchEvent[]): Promise<void> {
  if (!events.length) return;
  await mkdir(watchDir(root), { recursive: true });
  await appendFile(eventsPath(root), events.map((event) => `${JSON.stringify(event)}\n`).join(''));
  const lines = (await readFile(eventsPath(root), 'utf8')).split('\n').filter((line) => line.trim());
  if (lines.length > 2 * KEEP_EVENTS) await writeTextAtomic(eventsPath(root), `${lines.slice(-KEEP_EVENTS).join('\n')}\n`);
}

/**
 * One production round: a snapshot of every project, and the events since the last round. A demo production is
 * left out of the snapshot, so it never produces an event or a stall warning.
 */
export async function scanProduction(options: { root: string; now?: Date; every?: number; watch?: Partial<WatchOptions> }): Promise<{ snapshot: WatchSnapshot; events: WatchEvent[] }> {
  const now = options.now ?? new Date();
  const watch = { ...DEFAULT_WATCH_OPTIONS, ...options.watch };
  const projects: Record<string, ProjectPulse> = {};
  for (const dir of await projectDirs(options.root)) {
    const project = await productionProject(dir);
    if (!('error' in project) && project.demo) continue;
    projects[project.slug] =
      'error' in project
        ? { phase: 'failed', failed: [], renders: {}, progress: [], needsFix: 0, spentShare: 0, stalled: false, error: project.error }
        : pulseOf(project, now, watch);
  }
  const snapshot: WatchSnapshot = { version: 1, at: now.toISOString(), ...(options.every ? { every: options.every } : {}), projects };
  const events = watchEvents(await loadSnapshot(options.root), snapshot, watch);
  await mkdir(watchDir(options.root), { recursive: true });
  await appendEvents(options.root, events);
  await writeTextAtomic(snapshotPath(options.root), `${JSON.stringify(snapshot, null, 2)}\n`);
  return { snapshot, events };
}

/**
 * One watchdog round: the release autopilot, the production scan, and – when
 * `COMFYUI_RESTART_COMMAND` is set – the ComfyUI check, which restarts the
 * server only when it is stuck – and, when `VAST_API_KEY` is set, the GPU
 * check, which shuts down an idle or overdue vast rental (ST-073). A failing
 * part does not stop the others.
 */
export async function watchRound(options: {
  root: string;
  every?: number;
  log?: (line: string) => void;
  autopilot?: boolean;
  /** The ComfyUI check; a test passes a fake. Defaults to `comfyRestartIfStuck`. */
  comfyCheck?: (log: (line: string) => void) => Promise<{ restarted: boolean; message: string }>;
  /** The GPU check (POL-ShutDownIdleGpu); a test passes a fake. Defaults to `gpuWatch` when VAST_API_KEY is set. */
  gpuCheck?: (log: (line: string) => void) => Promise<GpuWatchResult>;
}): Promise<{ events: WatchEvent[]; errors: string[] }> {
  const log = options.log ?? ((line: string) => console.log(line));
  const errors: string[] = [];
  let events: WatchEvent[] = [];
  const stamp = new Date().toISOString();
  if (options.autopilot !== false) {
    try {
      const { runAutopilot } = await import('./release-autopilot.js');
      const result = await runAutopilot({ root: options.root });
      const acted = result.projects.reduce((sum, project) => sum + project.acted.length, 0);
      const attention = result.projects.reduce((sum, project) => sum + project.attention.length, 0);
      log(`${stamp} release-run: ${acted} action(s), ${attention} item(s) need you${result.locked ? ' (another run was active)' : ''}`);
    } catch (error) {
      errors.push(`release-run: ${(error as Error).message}`);
    }
  }
  try {
    const scan = await scanProduction({ root: options.root, every: options.every });
    const snapshot = scan.snapshot;
    events = scan.events;
    const stalled = Object.entries(snapshot.projects).filter(([, pulse]) => pulse.stalled).map(([slug]) => slug);
    log(`${stamp} production: ${Object.keys(snapshot.projects).length} project(s), ${events.length} event(s)${stalled.length ? `, stalled: ${stalled.join(', ')}` : ''}`);
  } catch (error) {
    errors.push(`production: ${(error as Error).message}`);
  }
  const { comfyRestartCommand, comfyRestartIfStuck } = await import('./comfy.js');
  if (comfyRestartCommand()) {
    try {
      const check = options.comfyCheck ?? ((line: (text: string) => void) => comfyRestartIfStuck({ log: line }));
      const result = await check((line) => log(`${stamp} comfyui: ${line}`));
      if (result.restarted) {
        const event: WatchEvent = { at: new Date().toISOString(), project: '', kind: 'comfyui-restarted', detail: result.message };
        await mkdir(watchDir(options.root), { recursive: true });
        await appendEvents(options.root, [event]);
        events = [...events, event];
      }
    } catch (error) {
      errors.push(`comfyui: ${(error as Error).message}`);
    }
  }
  if (options.gpuCheck || process.env.VAST_API_KEY?.trim()) {
    try {
      const check =
        options.gpuCheck ??
        (async (line: (text: string) => void) => (await import('./gpu-watch.js')).gpuWatch({ root: options.root, log: line }));
      const result = await check((line) => log(`${stamp} gpu: ${line}`));
      const shutDown = result.shutDown.map((entry): WatchEvent => ({ at: entry.shutDownAt, project: '', kind: 'gpu-shut-down', detail: gpuShutDownDetail(entry) }));
      // An invalid limit is shown under Activity once, not every round: only when it differs from the last one shown.
      const invalid = result.problems.join(' ');
      if (invalid) {
        const last = (await loadEvents(options.root, KEEP_EVENTS)).find((event) => event.kind === 'gpu-config-invalid');
        if (last?.detail !== invalid) shutDown.unshift({ at: new Date().toISOString(), project: '', kind: 'gpu-config-invalid', detail: invalid });
      }
      if (shutDown.length) {
        await mkdir(watchDir(options.root), { recursive: true });
        await appendEvents(options.root, shutDown);
        events = [...events, ...shutDown];
      }
    } catch (error) {
      errors.push(`gpu: ${(error as Error).message}`);
    }
  }
  for (const error of errors) log(`${stamp} ${error}`);
  return { events, errors };
}

function runningClock(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** A GPU shutdown's event detail: which rental, why, how long it ran and what it cost. */
function gpuShutDownDetail(entry: GpuWatchResult['shutDown'][number]): string {
  const ran = entry.runningSeconds !== undefined ? `ran ${runningClock(entry.runningSeconds)}` : 'running time unknown';
  const cost = entry.cost !== undefined ? `cost $${entry.cost.toFixed(2)}` : entry.recorded ? 'cost unknown' : 'cost not recorded';
  return `rental ${entry.instanceId}, ${entry.reason}, ${ran}, ${cost}`;
}

/**
 * Read `.env` again before a round of a long-running loop: a token renewed by
 * `publish-auth` in another process (on the computer, while the board runs in
 * its container) must reach this one. Values in the file win.
 */
export async function reloadEnv(root: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const text = await readFile(join(root, '.env'), 'utf8').catch(() => undefined);
  if (text === undefined) return;
  try {
    Object.assign(env, parseEnv(text));
  } catch {
    // A malformed .env keeps the values already loaded; doctor reports it.
  }
}

/** Run a round now and then every `everyMinutes`, until the process ends. */
export function watchLoop(options: { root: string; everyMinutes: number; log?: (line: string) => void }): () => void {
  // The autopilot records how often a round is due, for the board's "last run" warning.
  process.env.CORESLOPPER_TIMER_EVERY ??= String(options.everyMinutes);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await reloadEnv(options.root);
      await watchRound({ root: options.root, every: options.everyMinutes, log: options.log });
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), options.everyMinutes * 60_000);
  return () => clearInterval(timer);
}
