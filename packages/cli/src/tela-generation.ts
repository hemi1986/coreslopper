import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  checkTelaLength,
  controlCovers,
  controlPromptViolation,
  TELA_CONTROLNET_FILE,
  TELA_CONTROL_SET,
  TELA_EDIT_STRENGTH,
  TELA_STRENGTH_RANGE,
  TELA_EXTEND_BRIDGE_FRAMES,
  TELA_MAX_SECONDS,
  telaPinFrame,
  ConfigError,
  refmodConcept,
  telaFrames,
  telaSize,
  telaStartOf,
  ValidationError,
  type RefmodRetention,
  type RefmodSubject,
  type ResolvedModel,
  isLoopbackHost,
  loadTelaModels,
  modelSetState,
  refmodName,
  telaServerPaths,
  telaSettings,
  telaStartFlags,
  telaStartKey,
  telaStartServes,
  type TelaSettings,
  type TelaStartModel,
  providersOfHosting,
} from '@coreslopper/core';
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  TelaError,
  TelaProvider,
  VIDEO_EXTENSIONS,
  findTelaBinary,
  redactSecrets,
  type Provider,
  type TelaJob,
} from '@coreslopper/providers';
import { imageSize } from './clip-options.js';
import { fitClipFrames, mediaInfo, type Box } from './image-ops.js';
import type { BatchItem, ReferenceModule, ResolvedItem } from './generate.js';
import { convertAudio, probeDuration } from './media.js';
import { readRecord, startTela, stopTela, TelaStartRefused, telaProcessEnvironment, waitForTelaIdle, waitForTelaReady, type TelaStartDeps } from './tela-server.js';

/**
 * The batch side of the `tela` provider (ST-185, ADR 0071): the checks before the first call, the managed server with
 * the start settings each item needs, the order of the items, the local `tela` binary for what the server does not
 * offer, and the reference modules in the Tela model folder (ST-187).
 */

/** What a tela item needs before it runs: its model sets and the server's start settings. */
export interface TelaNeeds {
  /** `tela/minimax-h3`, for messages. */
  model: string;
  requires: string[];
  start: TelaStartModel;
  /** The item runs on the server (a clip or a still); a bake and an upscale run the local binary. */
  server: boolean;
}

export interface TelaBatchDeps {
  /** The workspace whose managed server is recorded in `.cache/tela/`; default the workspace root. */
  root?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  /** The processes behind starting and stopping the managed server. */
  startDeps?: TelaStartDeps;
  /** Runs the `tela` binary on this machine; default the installed one with Tela's own environment. */
  runLocal?: (args: string[]) => Promise<void>;
  cutAudio?: (source: string, start: number, seconds: number, dir: string) => Promise<string>;
  fitClip?: (source: string, frames: number, dir: string) => Promise<string>;
  /** The adapter's poll interval; tests make it 0. */
  pollMs?: number;
  /** Before a server is started or reused: the other local provider frees the GPU (ST-184's handover). */
  beforeStart?: () => Promise<void>;
  /** The caller gives up on the batch (a queue run's timeout): a running job is deleted on the server (ST-197). */
  signal?: AbortSignal;
  log?: (line: string) => void;
}

/**
 * The order a batch runs its items in: every tela item joins the group of its start settings (checkpoint, text
 * encoder, LoRA), the group placed where its first item stands, items in their order within a group (HS-299). Other
 * items keep their place. Returns indexes into `keys`; `undefined` marks an item that is not on tela.
 */
export function telaRunOrder(keys: (string | undefined)[]): number[] {
  const groups = new Map<string, number[]>();
  for (const [index, key] of keys.entries()) if (key !== undefined) (groups.get(key) ?? groups.set(key, []).get(key)!).push(index);
  const order: number[] = [];
  const placed = new Set<string>();
  for (const [index, key] of keys.entries()) {
    if (key === undefined) order.push(index);
    else if (!placed.has(key)) {
      placed.add(key);
      order.push(...groups.get(key)!);
    }
  }
  return order;
}

export { telaStartKey };

/**
 * Why no Tela can be used, as the configuration error that stops a queue run with the item back to pending (ST-197): a
 * server below the minimum version keeps its update hint, anything else – no answer from a remote `TELA_URL`, no
 * binary, a start that failed or timed out – says to start Tela, followed by the reason.
 */
export function telaNotUsable(url: string, error: unknown): ConfigError {
  const reason = error instanceof Error ? error.message : String(error);
  if (error instanceof TelaStartRefused && error.reason === 'version') return new ConfigError(reason, { cause: error });
  return new ConfigError(`Tela does not answer at ${url}. Run: npm run cli -- tela start\n${reason}`, { cause: error });
}

/** One batch's work with Tela. */
export class TelaBatch {
  readonly settings: TelaSettings;
  /** The server runs on this computer: its files are checked and its binary bakes and upscales. */
  readonly loopback: boolean;
  private readonly env: NodeJS.ProcessEnv;
  private readonly log: (line: string) => void;
  private ready = false;
  /** The server showed no job of anyone else before this batch's first one. */
  private idle = false;
  /** The server is the one this workspace started (its record), so it may be restarted with other start settings. */
  private managed = false;

  constructor(
    private readonly root: string,
    private readonly deps: TelaBatchDeps = {},
  ) {
    this.env = deps.env ?? process.env;
    this.settings = telaSettings(this.env);
    this.loopback = isLoopbackHost(new URL(this.settings.url).hostname);
    const mask = (line: string) => redactSecrets(line, [this.settings.apiKey]);
    this.log = (line) => (deps.log ?? console.log)(mask(line));
  }

  /**
   * The checks before the first call (ST-185): every file of the model sets the items need is installed (loopback only:
   * a remote server is trusted to hold its files), then a server answers – a loopback `TELA_URL` without one gets a
   * managed server with the first item's start settings – and its version is at least the minimum. A failure is a
   * configuration error before anything is generated.
   */
  async preflight(items: TelaNeeds[]): Promise<void> {
    if (items.length === 0) return;
    if (this.loopback) await this.checkModelSets(items);
    const first = items.find((item) => item.server);
    if (first) await this.ensureServer(first.start);
    if (first && !this.managed) this.checkUserServer(items.filter((item) => item.server));
  }

  /**
   * A server the user started is never restarted, and Tela names neither its LoRA nor its text encoder (`/health` on
   * 0.5.21), so they cannot be compared: a batch that needs more than one of them is refused, a batch that needs one
   * names it (ST-185, review B #2). The checkpoint travels with every request and is no start setting.
   */
  private checkUserServer(items: TelaNeeds[]): void {
    const starts = new Map<string, TelaStartModel>();
    for (const item of items) starts.set(`${item.start.textEncoder ?? ''}\n${item.start.lora ?? ''}`, item.start);
    const flags = [...starts.values()].map((start) => telaStartFlags(start));
    if (starts.size > 1) {
      throw new ConfigError(
        `The Tela server at ${this.settings.url} was not started by coreslopper, so it is not restarted, and this batch needs ${starts.size} different starts: ` +
          `${flags.join('; ')}. Run the items of each start in their own batch with the server started that way, or stop it and let coreslopper start its own.`,
      );
    }
    this.log(`The Tela server at ${this.settings.url} was not started by coreslopper; its LoRA and text encoder cannot be checked. This batch needs it started with ${flags[0]}.`);
  }

  private async checkModelSets(items: TelaNeeds[]): Promise<void> {
    const sets = new Set(items.flatMap((item) => item.requires));
    if (sets.size === 0) return;
    const config = await loadTelaModels();
    for (const name of sets) {
      const set = config.sets[name];
      if (!set) throw new ConfigError(`config/tela-models.yaml lists no model set "${name}".`);
      const state = await modelSetState(name, set, this.settings.models);
      if (state.installed) continue;
      const files = state.files.filter((entry) => entry.state !== 'present').map((entry) => basename(entry.target));
      throw new ConfigError(
        `The model set "${name}" is not installed: ${files.join(', ')} ${files.length === 1 ? 'is' : 'are'} missing. Run: npm run cli -- tela install ${name}`,
      );
    }
  }

  private startDeps(): TelaStartDeps {
    return { ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}), ...this.deps.startDeps };
  }

  private async ensureServer(start: TelaStartModel): Promise<void> {
    // A start loads the models into GPU memory: ComfyUI frees its own first, or the start's memory check fails.
    await this.deps.beforeStart?.();
    let result: Awaited<ReturnType<typeof startTela>>;
    try {
      result = await startTela({ root: this.root, env: this.env, start, startedFor: 'generation', deps: this.startDeps(), log: this.log });
    } catch (error) {
      throw telaNotUsable(this.settings.url, error);
    }
    // A server that answers while it still loads refuses every generation until it is ready.
    if (!result.ready) await waitForTelaReady({ env: this.env, deps: this.startDeps(), log: this.log });
    const record = await readRecord(telaServerPaths(this.root).record);
    this.managed = result.state === 'started' || (record !== undefined && record.url === this.settings.url);
    this.ready = true;
  }

  /**
   * Before each job: the server serves the job's start settings. The managed server is restarted with them when it
   * runs with another text encoder or LoRA; a server the user started is never restarted (ADR 0071 c).
   */
  async prepare(job: TelaJob): Promise<void> {
    if (!this.ready) await this.ensureServer(job.start);
    if (!this.idle) {
      // A job left by a stopped or killed run renders first: the batch's first job waits for it (HS-299, ST-197).
      await waitForTelaIdle({ env: this.env, deps: this.startDeps(), log: this.log });
      this.idle = true;
    }
    if (!this.managed) return;
    const record = await readRecord(telaServerPaths(this.root).record);
    if (!record || telaStartServes(record.start, job.start)) return;
    this.log(
      `The Tela server runs with ${telaStartFlags({ ...record.start })}; this item needs ${telaStartFlags(job.start)}. Restarting it (this takes minutes).`,
    );
    await stopTela({ root: this.root, env: this.env, deps: this.startDeps(), log: this.log });
    this.ready = false;
    await this.ensureServer(job.start);
  }

  /** Runs the installed `tela` with Tela's own environment (never the workspace's other keys). */
  private async runLocal(args: string[]): Promise<void> {
    if (this.deps.runLocal) return this.deps.runLocal(args);
    const bin = findTelaBinary(this.env, this.settings.bin);
    if (!bin) throw new ConfigError(`Tela is not installed: no "${this.settings.bin}" found. Install it as docs/providers.md describes, or set TELA_BIN.`);
    const env = telaProcessEnvironment(this.env, this.settings) as NodeJS.ProcessEnv;
    this.log(`tela ${args[0]} on this computer …`);
    await new Promise<void>((resolve, reject) => {
      execFile(bin, args, { env, maxBuffer: 64 * 1024 * 1024, timeout: 60 * 60_000 }, (error, _stdout, stderr) => {
        if (!error) return resolve();
        const tail = String(stderr).trim().split('\n').slice(-5).join('\n');
        reject(new ConfigError(redactSecrets(`tela ${args[0]} failed: ${tail || error.message}`, [this.settings.apiKey])));
      });
    });
  }

  private async cutAudio(source: string, start: number, seconds: number, dir: string): Promise<string> {
    if (this.deps.cutAudio) return this.deps.cutAudio(source, start, seconds, dir);
    await mkdir(dir, { recursive: true });
    const out = join(dir, 'lipsync-audio.wav');
    convertAudio(source, out, 2, { start, end: start + seconds });
    return out;
  }

  private async fitClip(source: string, frames: number, dir: string): Promise<string> {
    if (this.deps.fitClip) return this.deps.fitClip(source, frames, dir);
    if (mediaInfo(source).frames === frames) return source;
    await mkdir(dir, { recursive: true });
    const out = join(dir, 'tela-canvas.mp4');
    fitClipFrames(source, frames, out);
    return out;
  }

  /** The adapter with this batch's server, local binary and audio cutter; a refusal of a server the user started names the start it needs. */
  provider(): Provider {
    const adapter = new TelaProvider({
      url: this.settings.url,
      ...(this.settings.apiKey ? { apiKey: this.settings.apiKey } : {}),
      ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}),
      ...(this.deps.pollMs !== undefined ? { pollMs: this.deps.pollMs, ...(this.deps.pollMs === 0 ? { sleep: async () => undefined } : {}) } : {}),
      ...(this.deps.signal ? { signal: this.deps.signal } : {}),
      prepare: (job) => this.prepare(job),
      ...(this.loopback ? { runLocal: (args: string[]) => this.runLocal(args) } : {}),
      cutAudio: (source, start, seconds, dir) => this.cutAudio(source, start, seconds, dir),
      fitClip: (source, frames, dir) => this.fitClip(source, frames, dir),
      log: this.log,
    });
    return new Proxy(adapter, {
      get: (target, property, receiver) => {
        const value = Reflect.get(target, property, receiver) as unknown;
        if (typeof value !== 'function' || property === 'fingerprint') return value;
        return async (...args: unknown[]) => {
          try {
            return await (value as (...a: unknown[]) => unknown).apply(target, args);
          } catch (error) {
            const input = args[0] as { model?: string; params?: Record<string, unknown> } | undefined;
            if (error instanceof Error) error.message = redactSecrets(error.message, [this.settings.apiKey]);
            const refused = error instanceof TelaError && error.status !== undefined && error.status >= 400 && error.status < 500;
            if (refused && this.ready && !this.managed && input?.model) {
              const lora = input.params?.lora;
              const encoder = input.params?.text_encoder;
              error.message +=
                ` This Tela server was not started by coreslopper, so it is not restarted: start it with ${telaStartFlags({
                  checkpoint: input.model,
                  ...(typeof encoder === 'string' ? { textEncoder: encoder } : {}),
                  ...(typeof lora === 'string' ? { lora } : {}),
                })} for this item.`;
            }
            throw error;
          }
        };
      },
    });
  }

  /** Where the server reads a reference module of this cache key: `refmods/<name>.safetensors` of the Tela model folder. */
  refmodPath(cacheKey: string): string {
    return join(this.settings.models, 'refmods', `${refmodName(cacheKey)}.safetensors`);
  }

  /**
   * Puts a baked module into `refmods/` of the Tela model folder under the name made of its cache key, also after a
   * reuse when the file was deleted there (ST-187). Returns the bare name a request passes.
   */
  async placeRefmod(file: string, cacheKey: string): Promise<string> {
    const target = this.refmodPath(cacheKey);
    const present = await stat(target).then((info) => info.isFile(), () => false);
    if (!present) {
      await mkdir(join(this.settings.models, 'refmods'), { recursive: true });
      await copyFile(file, target);
    }
    return refmodName(cacheKey);
  }
}

// ------------------------------------------------------------ resolving an item on tela

/** The prompt line of a bake: it names the subject and the description, both of which the cache key covers. */
export function bakePrompt(subject: RefmodSubject, description?: string): string {
  return `reference module of a ${subject}${description ? `: ${description}` : ''}`;
}

/** The params of a bake (ST-187): the subject, Tela's concept for it, the retention and the description. */
export function bakeParams(subject: RefmodSubject, retention: RefmodRetention, description?: string): Record<string, unknown> {
  const concept = refmodConcept(subject);
  return { subject, ...(concept ? { concept } : {}), retention, ...(description ? { description } : {}) };
}

const SOURCE_OPERATIONS = new Set(['editVideo', 'extendVideo', 'dubVideo']);
const CLIP_OPERATIONS = new Set(['textToVideo', 'imageToVideo', 'firstLastFrameToVideo', 'referenceToVideo', 'lipSync']);
const SPEAKER_ID = /\(S\d+(?:\s*,\s*S\d+)*\)/;

/** The references of an item per kind, as the H3 labels count them (F19). */
export function referenceKinds(paths: readonly string[]): { images: number; videos: number; audios: number } {
  const counts = { images: 0, videos: 0, audios: 0 };
  for (const path of paths) {
    const extension = extname(path).toLowerCase();
    if (VIDEO_EXTENSIONS.has(extension)) counts.videos += 1;
    else if (AUDIO_EXTENSIONS.has(extension)) counts.audios += 1;
    else counts.images += 1;
  }
  return counts;
}

const isImage = (path: string) => IMAGE_EXTENSIONS.has(extname(path).toLowerCase());

/** Reference limits of MiniMax H3 reference-to-video (F2 in h3-ideogram-prompting.md). */
export const TELA_REFERENCE_LIMITS = { images: 9, videos: 3, audios: 3, files: 12, videoSeconds: [2, 15], videoTotalSeconds: 15 } as const;

export interface TelaItemInput {
  item: BatchItem;
  resolved: ResolvedModel;
  /** `tela/minimax-h3`. */
  modelName: string;
  /** The item's params after the clip options were taken out. */
  params: Record<string, unknown>;
  /** Absolute paths, checked to exist. */
  references: string[];
  /** The length of the item's audio (the cut window, else the file). */
  exactAudioSeconds?: number;
  master: { width: number; height: number };
  projectRoot: string;
  /** The Tela of this computer runs the server: modules are baked and files checked. */
  local: boolean;
  /** The project's `video_upscale` model, for the restore pass. */
  upscale: () => ResolvedModel;
  /** The shot the item belongs to is a lip-sync shot (a dub does not move mouths, ST-195). */
  lipSyncShot?: boolean;
}

export interface TelaItemResolution {
  params: Record<string, unknown>;
  references: string[];
  restore?: ResolvedItem['restore'];
  notes: string[];
  tela: TelaNeeds;
  modules?: ReferenceModule[];
  /** The length the request asks for, when the item's own is not it: the whole clip of an extension, the source's of an edit. */
  durationSeconds?: number;
  /** A box mask that is drawn into the project before the item runs; its file becomes the second reference. */
  editMask?: { box: Box; size: { width: number; height: number } };
}

/**
 * The tela rules of one item before any call (ST-185 to ST-191): its length (24 fps, `17k+5` frames, at most 27 s), its
 * size, the lip-sync prompt, the reference limits and modules, Ideogram's limits, a bake's images, and the restore
 * pass on request. A violation is a `ValidationError`; nothing is sent.
 */
export function resolveTelaItem(input: TelaItemInput): TelaItemResolution {
  const { item, resolved, modelName, master } = input;
  const operation = item.operation;
  const notes: string[] = [];
  let params: Record<string, unknown> = { ...input.params };
  let references = input.references;
  let restore: ResolvedItem['restore'];
  let modules: ReferenceModule[] | undefined;
  const needs = (server: boolean): TelaNeeds => ({
    model: modelName,
    requires: resolved.requires ?? [],
    start: telaStartOf(resolved.model, params),
    server,
  });

  if (item.params.seedvr2 !== undefined) {
    throw new ValidationError('params.seedvr2 is the ComfyUI switch of the restore pass; on tela use params.restore "upscale".');
  }
  const restoreAsked = item.params.restore;
  delete params.restore;
  if (restoreAsked !== undefined && restoreAsked !== 'upscale') {
    throw new ValidationError(
      restoreAsked === 'restore' ? 'tela upscales by 2 only: use params.restore "upscale"' : `params.restore takes "upscale", not ${JSON.stringify(restoreAsked)}.`,
    );
  }
  if (restoreAsked && !CLIP_OPERATIONS.has(operation)) throw new ValidationError('params.restore "upscale" is for clips; stills are not upscaled.');

  if (SOURCE_OPERATIONS.has(operation)) return resolveSourceItem(input, needs);

  if (operation === 'bakeReference') {
    if (!input.local) throw new ConfigError('A reference module is baked by the Tela of this computer; TELA_URL names another one.');
    const wrong = references.findIndex((path) => !isImage(path));
    if (references.length < 1 || references.length > 9 || wrong >= 0) {
      throw new ValidationError(
        `bakeReference takes 1 to 9 images; ${wrong >= 0 ? `reference ${wrong + 1} is not an image` : `it has ${references.length}`}`,
      );
    }
    const subject = item.subject!;
    params = bakeParams(subject, item.retention ?? 'fully_preserved', item.description);
    notes.push(`${modelName} · reference module of a ${subject} from ${references.length} image(s) · tela refmod on this computer`);
    return { params, references, notes, tela: needs(false) };
  }

  if (CLIP_OPERATIONS.has(operation)) {
    const seconds = operation === 'lipSync' ? (item.durationSeconds ?? input.exactAudioSeconds) : item.durationSeconds;
    if (seconds === undefined) throw new ValidationError(`${modelName} needs durationSeconds: the clip's length in seconds.`);
    checkTelaLength(modelName, seconds, resolved.maxDuration);

    if (operation === 'lipSync') {
      const text = item.prompt ?? '';
      if (/<d>/.test(text) || SPEAKER_ID.test(text) || !text.includes('<Audio 1>')) {
        throw new ValidationError('A lip-sync prompt on tela names <Audio 1> and carries no <d> block or speaker id: the words come from the audio');
      }
      references = references.slice(0, 1);
    }

    if (operation === 'referenceToVideo') {
      if (item.modules) {
        modules = item.modules.map((module) => ({
          ...module,
          images: module.images.map((image) => {
            const path = resolve(image.startsWith('/') ? image : join(input.projectRoot, image));
            if (!existsSync(path)) throw new ValidationError(`Missing module image: ${path}`);
            if (!isImage(path)) throw new ValidationError(`A module is baked from images; ${image} is not an image.`);
            return path;
          }),
        }));
      }
      if (modules && !input.local) {
        references = [...references, ...modules.flatMap((module) => module.images)];
        notes.push('no Tela on this computer: the modules are not baked, their images go as image references after the item\'s own');
        modules = undefined;
      }
      const kinds = referenceKinds(references);
      const limits = TELA_REFERENCE_LIMITS;
      if (kinds.images > limits.images || kinds.videos > limits.videos || kinds.audios > limits.audios || references.length > limits.files) {
        const has = [
          kinds.images ? `${kinds.images} image${kinds.images === 1 ? '' : 's'}` : '',
          kinds.videos ? `${kinds.videos} video${kinds.videos === 1 ? '' : 's'}` : '',
          kinds.audios ? `${kinds.audios} audio file${kinds.audios === 1 ? '' : 's'}` : '',
        ].filter(Boolean);
        throw new ValidationError(
          `${modelName} takes at most ${limits.images} images, ${limits.videos} videos, ${limits.audios} audio files and ${limits.files} files in all; this item has ${has.join(', ')}`,
        );
      }
      let videoTotal = 0;
      for (const path of references.filter((path) => VIDEO_EXTENSIONS.has(extname(path).toLowerCase()))) {
        const length = probeDuration(path);
        videoTotal += length;
        if (length < limits.videoSeconds[0] - 0.05 || length > limits.videoSeconds[1] + 0.05) {
          throw new ValidationError(`${modelName} takes video references of 2 to 15 s; ${basename(path)} is ${length.toFixed(1)} s.`);
        }
      }
      if (videoTotal > limits.videoTotalSeconds + 0.05) {
        throw new ValidationError(`${modelName} takes video references of 15 s together; these are ${videoTotal.toFixed(1)} s.`);
      }
    }

    let size = telaSize(item.width ?? master.width, item.height ?? master.height, Number(params.megapixels ?? 0.92));
    if (restoreAsked) {
      // Rendered at half the master's size, both sides multiples of 32, and upscaled by 2 to it (ST-191).
      size = { width: Math.max(32, Math.round(master.width / 2 / 32) * 32), height: Math.max(32, Math.round(master.height / 2 / 32) * 32) };
      params = { ...params, width: size.width, height: size.height };
      const upscale = input.upscale();
      if (!(providersOfHosting('local', 'mock') as string[]).includes(upscale.provider)) {
        throw new ConfigError(`The restore pass runs locally; video_upscale resolved to ${upscale.provider}/${upscale.catalogId}.`);
      }
      const upscaleName = `${upscale.provider}/${upscale.catalogId}`;
      restore = {
        mode: 'upscale',
        scale: 2,
        colorCorrection: String(upscale.params.color_correction ?? 'lab'),
        model: upscale.model,
        params: { ...upscale.params, scale: 2 },
        provider: upscale.provider as ResolvedItem['provider'],
        ...(upscale.provider === 'tela'
          ? { tela: { model: upscaleName, requires: upscale.requires ?? [], start: telaStartOf(upscale.model, upscale.params), server: false } }
          : {}),
      };
      notes.push(`restore pass on request: upscale x2 on ${upscaleName}`);
    }
    notes.push(
      `${modelName} · ${telaFrames(seconds)} frames at 24 fps (${seconds} s) · ${size.width}x${size.height} · ` +
        `${operation === 'lipSync' ? 'the audio as the clip sound' : params.audio === 'none' ? 'no sound' : 'the sound MiniMax H3 generates'}`,
    );
    return { params, references, notes, tela: needs(true), ...(restore ? { restore } : {}), ...(modules ? { modules } : {}) };
  }

  // Stills and image edits (ST-190).
  const ideogram = resolved.catalogId.startsWith('ideogram');
  if (ideogram && item.negativePrompt) throw new ValidationError('Ideogram 4.6 takes no negative prompt: describe what should be in the picture');
  if (ideogram && Number(params.cfg ?? 1) > 1) {
    throw new ValidationError('Ideogram 4.6 takes no guidance scale above 1: describe what should be in the picture instead of raising cfg.');
  }
  if (params.mask !== undefined || params.face_fix !== undefined) {
    // A masked edit or a face fix (ST-198): MiniMax H3 Image regenerates the white of the mask; Ideogram takes none.
    if (operation !== 'editImage' || ideogram) {
      throw new ValidationError(`${modelName} takes no mask: a masked edit or a face fix runs as editImage on tela/minimax-h3-image.`);
    }
    if (typeof params.mask !== 'string' || !existsSync(params.mask)) throw new ValidationError(`The mask of this edit is missing: ${String(params.mask ?? '(none)')}`);
    const strength = Number(params.strength ?? 0.85);
    if (!(strength >= 0.05 && strength <= 0.95)) throw new ValidationError(`The strength of a masked edit is 0.05 to 0.95; this item has ${String(params.strength)}.`);
  }
  let size: { width: number; height: number };
  if (operation === 'editImage') {
    if (references.length === 0) throw new ValidationError('editImage on tela needs the image to edit as the first reference.');
    const snapback = String(params.snapback ?? 'on');
    if (snapback === 'off') {
      if (!item.width || !item.height) {
        throw new ValidationError('An image edit with params.snapback "off" (a restyle or a fusion of references) needs an explicit width and height.');
      }
      size = { width: item.width, height: item.height };
    } else {
      // The first reference is the image to edit and sets the size; Ideogram keeps the pixels it does not change.
      size = imageSize(references[0]!);
      // H3 Image renders sides in multiples of 32: the nearest ones, a few pixels off the image's own.
      if (!ideogram) size = { width: Math.max(32, Math.round(size.width / 32) * 32), height: Math.max(32, Math.round(size.height / 32) * 32) };
    }
  } else {
    size = item.width && item.height ? { width: item.width, height: item.height } : telaSize(master.width, master.height, Number(params.megapixels ?? 1));
  }
  if (ideogram) {
    const aspect = Math.max(size.width, size.height) / Math.min(size.width, size.height);
    const side = (value: number) => value % 32 === 0 && value >= 256 && value <= 4096;
    if (!side(size.width) || !side(size.height) || aspect > 6) {
      throw new ValidationError(
        `Ideogram 4.6 takes sides that are multiples of 32 from 256 to 4096 and an aspect of at most 6:1; this item asks for ${size.width}x${size.height}.`,
      );
    }
  }
  params = { ...params, width: size.width, height: size.height };
  notes.push(`${modelName} · ${operation === 'editImage' ? `edit of ${basename(references[0]!)}, ` : ''}${size.width}x${size.height}`);
  return { params, references, notes, tela: needs(true) };
}

// ------------------------------------------------------------ clips that exist (ST-192 to ST-195)

const VERB: Record<string, string> = { editVideo: 'edits', extendVideo: 'extends', dubVideo: 'dubs' };

/** The path of `file` inside the project, or a refusal: the source of a clip operation is a clip or footage of this project (Q11). */
function projectFile(operation: string, file: string, projectRoot: string): string {
  const path = resolve(isAbsolute(file) ? file : join(projectRoot, file));
  const real = (value: string) => {
    try {
      return realpathSync(value);
    } catch {
      return value;
    }
  };
  const inside = relative(real(projectRoot), real(path));
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    throw new ValidationError(`${operation} ${VERB[operation] ?? 'takes'} a clip or footage of this project; the source is outside it`);
  }
  return path;
}

function strengthOf(item: BatchItem, fallback: number): number {
  const strength = item.strength ?? fallback;
  if (!(strength >= TELA_STRENGTH_RANGE.min && strength <= TELA_STRENGTH_RANGE.max)) {
    throw new ValidationError(`The strength of an editVideo is ${TELA_STRENGTH_RANGE.min} to ${TELA_STRENGTH_RANGE.max}; this item has ${String(item.strength)}.`);
  }
  return strength;
}

/**
 * The rules of `editVideo`, `extendVideo` and `dubVideo` on tela before any call: a source of this project that is a
 * clip of at most 27 s, and the fields of the form of the edit. The source is the first reference; a mask file, the
 * character images or the edited frames follow it.
 */
function resolveSourceItem(input: TelaItemInput, needs: (server: boolean) => TelaNeeds): TelaItemResolution {
  const { item, resolved, modelName } = input;
  const operation = item.operation;
  let params: Record<string, unknown> = { ...input.params };
  const notes: string[] = [];
  const source = projectFile(operation, item.source!, input.projectRoot);
  if (!existsSync(source)) throw new ValidationError(`Missing source clip: ${source}`);
  const info = mediaInfo(source);
  if (info.kind !== 'video' || info.seconds === undefined) throw new ValidationError(`${operation} needs a clip as its source`);
  const seconds = info.seconds;
  const rounded = (value: number) => Number(value.toFixed(3));
  const viggle = typeof resolved.params.keyframes_checkpoint === 'string';

  if (operation === 'dubVideo') {
    if (input.lipSyncShot) throw new ValidationError('dubVideo does not move mouths: generate the lip-sync clip again with the new audio');
    checkTelaLength(modelName, seconds, resolved.maxDuration);
    params = { ...params, source_seconds: rounded(seconds) };
    notes.push(`${modelName} · a new soundtrack for ${basename(source)} (${rounded(seconds)} s), every frame stays`);
    return { params, references: [source], notes, tela: needs(true), durationSeconds: rounded(seconds) };
  }

  if (operation === 'extendVideo') {
    const added = item.durationSeconds!;
    if (!(added >= 1 && added <= TELA_MAX_SECONDS)) {
      throw new ValidationError(`extendVideo adds 1 to ${TELA_MAX_SECONDS} s; this item asks for ${rounded(added)} s`);
    }
    const total = seconds + added;
    checkTelaLength(modelName, total, resolved.maxDuration);
    params = { ...params, source_seconds: rounded(seconds), extend_seconds: added, extend_frames: TELA_EXTEND_BRIDGE_FRAMES };
    notes.push(`${modelName} · ${basename(source)} (${rounded(seconds)} s) continued by ${added} s from its last ${TELA_EXTEND_BRIDGE_FRAMES} frames`);
    return { params, references: [source], notes, tela: needs(true), durationSeconds: rounded(total) };
  }

  // editVideo
  const edit = item.edit!;
  checkTelaLength(modelName, seconds, resolved.maxDuration);
  const needsViggle = edit === 'swap' || edit === 'keyframes';
  if (needsViggle && !viggle) {
    throw new ValidationError(`editVideo ${edit} runs on tela/viggle-remake; this item resolves to ${modelName}. Pick it in model_choice.video_edit.`);
  }
  if (!needsViggle && viggle) {
    throw new ValidationError(`editVideo ${edit} runs on tela/minimax-h3; this item resolves to ${modelName}. Pick it in model_choice.video_edit.`);
  }
  const maskForms = edit === 'mask' || edit === 'face_fix';
  if (!maskForms && (item.box || item.mask)) throw new ValidationError(`editVideo ${edit} takes no box and no mask file.`);
  if (edit !== 'keyframes' && item.frames) throw new ValidationError(`editVideo ${edit} takes no frames; "frames" are for edit "keyframes".`);
  if (needsViggle && item.strength !== undefined) throw new ValidationError(`editVideo ${edit} takes no strength.`);
  if (edit !== 'swap' && item.references.length > 0) throw new ValidationError(`editVideo ${edit} takes no references; "references" are the character images of edit "swap".`);
  let references = [source];
  let editMask: TelaItemResolution['editMask'];
  params = { ...params, edit, source_seconds: rounded(seconds) };

  if (maskForms) {
    if (!item.box && !item.mask) {
      throw new ValidationError(edit === 'face_fix' ? 'editVideo face_fix needs a box or a mask around the face' : 'editVideo mask needs a box or a mask file');
    }
    if (item.box && item.mask) throw new ValidationError(`editVideo ${edit} takes a box or a mask file, not both.`);
    params = { ...params, strength: strengthOf(item, TELA_EDIT_STRENGTH[edit]), ...(edit === 'face_fix' ? { face_fix: true } : {}) };
    if (item.mask) {
      const mask = projectFile(operation, item.mask, input.projectRoot);
      if (!existsSync(mask)) throw new ValidationError(`Missing mask: ${mask}`);
      if (mediaInfo(mask).kind === 'audio') throw new ValidationError('The mask of an editVideo is an image or a clip; white is edited.');
      references = [source, mask];
    } else {
      const { x, y, width, height } = item.box!;
      const frame = { width: info.width!, height: info.height! };
      const box = {
        x: Math.min(Math.round(x * frame.width), frame.width - 2),
        y: Math.min(Math.round(y * frame.height), frame.height - 2),
        width: Math.max(2, Math.round(width * frame.width)),
        height: Math.max(2, Math.round(height * frame.height)),
      };
      box.width = Math.min(box.width, frame.width - box.x);
      box.height = Math.min(box.height, frame.height - box.y);
      editMask = { box, size: frame };
    }
  } else if (edit === 'prompt') {
    params = { ...params, strength: strengthOf(item, TELA_EDIT_STRENGTH.prompt) };
  } else if (edit === 'swap') {
    const images = item.references.map((reference) => resolve(reference.startsWith('/') ? reference : join(input.projectRoot, reference)));
    if (images.length < 1 || images.length > 4 || images.some((path) => !isImage(path))) {
      throw new ValidationError('editVideo swap needs 1 to 4 reference images of the character');
    }
    references = [source, ...images];
    params = { ...params, remake: 'on' };
  } else {
    const frames = item.frames;
    if (!frames) throw new ValidationError('editVideo keyframes needs "frames": 1 to 4 edited stills of the source, each with the second it belongs to.');
    const pins: number[] = [];
    const images: string[] = [];
    for (const frame of frames) {
      if (frame.seconds > seconds + 1e-6) {
        throw new ValidationError(`editVideo keyframes: ${rounded(frame.seconds)} s is outside the ${rounded(seconds)} s source clip`);
      }
      const path = resolve(frame.image.startsWith('/') ? frame.image : join(input.projectRoot, frame.image));
      if (!existsSync(path)) throw new ValidationError(`Missing keyframe: ${path}`);
      if (!isImage(path)) throw new ValidationError(`A keyframe of an editVideo is an image; ${frame.image} is not.`);
      pins.push(telaPinFrame(frame.seconds));
      images.push(path);
    }
    references = [source, ...images];
    params = { ...params, remake: 'on', pins };
  }
  notes.push(
    `${modelName} · edit ${edit} of ${basename(source)} (${rounded(seconds)} s)` +
      `${params.strength !== undefined ? ` · strength ${String(params.strength)}` : ''}${editMask ? ' · mask from the box' : item.mask ? ' · mask file' : ''}`,
  );
  return { params, references, notes, tela: needs(true), durationSeconds: rounded(seconds), ...(editMask ? { editMask } : {}) };
}

/** What a control video adds to an item (ST-196): the checks, the model set of the patch, and the params. */
export interface ControlInput {
  item: BatchItem;
  modelName: string;
  /** Whether the item's catalog operation says `control: true`. */
  supported: boolean;
  projectRoot: string;
  seconds: number | undefined;
}

export function resolveControl(input: ControlInput): { path: string; params: { type: string; strength: number }; note: string } {
  const { item, modelName } = input;
  const control = item.control!;
  if (!input.supported) {
    throw new ValidationError(`${modelName} takes no control video; pick a tela MiniMax H3 video model for this item in model_choice.`);
  }
  const path = projectFile(item.operation, control.video, input.projectRoot);
  if (!existsSync(path)) throw new ValidationError(`Missing control video: ${path}`);
  const info = mediaInfo(path);
  if (info.kind !== 'video' || info.seconds === undefined) throw new ValidationError('The control video of an item is a clip.');
  if (input.seconds !== undefined && !controlCovers(info.seconds, input.seconds)) {
    const clip = Number(input.seconds.toFixed(3));
    throw new ValidationError(
      `The control video is ${Number(info.seconds.toFixed(3))} s for ${/^(8|11|18)(\D|$)/.test(String(clip)) ? 'an' : 'a'} ${clip} s clip; it must cover at least half of it`,
    );
  }
  const word = controlPromptViolation(item.prompt ?? '');
  if (word) throw new ValidationError('With a control video the prompt describes the scene and never names the skeleton or the guide');
  const strength = control.strength ?? 1;
  return { path, params: { type: control.type, strength }, note: `control video ${basename(path)} (${control.type}, strength ${strength})` };
}
