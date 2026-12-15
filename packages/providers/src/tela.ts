import { mkdir, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { extname, join } from 'node:path';
import { ConfigError, TELA_CONTROLNET_FILE, TELA_MASK_FEATHER, telaFrames, telaSize, telaStartOf, type TelaStartModel } from '@coreslopper/core';
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, fileToDataUri, type FetchLike } from './http.js';
import type { Operation, Provider, ProviderInput, ProviderOutput } from './types.js';

/**
 * The **Provider Adapter** of `tela` (ST-185, ADR 0071 a, b, h): HTTP to `tela serve` at `TELA_URL`, every input inside
 * the request (the server refuses paths), one job at a time. What the server cannot do runs the `tela` binary on this
 * machine through `runLocal`: baking a **Reference Module** (`tela refmod`, ST-187) and the upscale of an existing clip
 * while the server runs with a LoRA (ST-191). Starting the right server is the batch's (`prepare`), so the adapter
 * stays free of processes and records.
 */

/** Params of the catalog that are no request field: start settings, sizes, and the adapter's own switches. */
const NOT_SENT = new Set(['mask', 'strength', 'face_fix', 'lora', 'text_encoder', 'megapixels', 'size_multiple', 'scale', 'width', 'height', 'snapback', 'refmods', 'upscaler', 'audio', 'restore', 'quality', 'subject', 'description', 'retention', 'vae', 'keyframes_checkpoint', 'edit', 'pins', 'remake', 'source_seconds', 'extend_seconds', 'extend_frames', 'control']);
/** Params Tela takes as top-level request fields. */
const FIELDS = new Set(['steps', 'knots', 'sampler', 'cfg', 'shift']);

export interface TelaJob {
  operation: Operation;
  /** What the job needs from the server's start: checkpoint, text encoder, LoRA. */
  start: TelaStartModel;
}

export interface TelaProviderOptions {
  url: string;
  apiKey?: string;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Before every job: a server runs that serves its start settings (the batch starts or restarts the managed one). */
  prepare?: (job: TelaJob) => Promise<void>;
  /** Runs the `tela` binary on this machine; absent with a remote `TELA_URL`. */
  runLocal?: (args: string[]) => Promise<void>;
  /** Cuts `seconds` of an audio file from `start` into a new WAV in `dir` (a lip-sync segment of a stem). */
  cutAudio?: (source: string, start: number, seconds: number, dir: string) => Promise<string>;
  /** A copy of a clip with exactly `frames` frames (the last one held): the server wants a canvas as long as the request. */
  fitClip?: (source: string, frames: number, dir: string) => Promise<string>;
  log?: (line: string) => void;
  /** Ends the wait for a job: the job is deleted on the server and the adapter waits for an idle server (ST-197). */
  signal?: AbortSignal;
  /** How long a job may take, loading included: a change of checkpoint took six to eight minutes (spike). */
  jobTimeoutMs?: number;
  /** How long a still may take, loading included. */
  imageTimeoutMs?: number;
  pollMs?: number;
}

export const TELA_JOB_TIMEOUT_MS = 90 * 60_000;
export const TELA_IMAGE_TIMEOUT_MS = 30 * 60_000;
const IDLE_WAIT_MS = 30 * 60_000;
const PROGRESS_LOG_MS = 30_000;

/** What Tela said about a request or a job, from its `{"error": {...}}` body. */
export class TelaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TelaError';
  }
}

interface VideoJob {
  id?: string;
  status?: string;
  progress?: number;
  error?: unknown;
}

function errorText(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return typeof body === 'string' && body.trim() ? body.trim() : undefined;
  const error = (body as { error?: unknown }).error;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const { message, code } = error as { message?: unknown; code?: unknown };
    if (typeof message === 'string') return typeof code === 'string' ? `${message} (${code})` : message;
  }
  return undefined;
}

function kindOf(path: string): 'image' | 'video' | 'audio' {
  const extension = extname(path).toLowerCase();
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (AUDIO_EXTENSIONS.has(extension)) return 'audio';
  if (IMAGE_EXTENSIONS.has(extension)) return 'image';
  throw new ConfigError(`Tela takes images, clips and audio files as references; ${path} is none of them.`);
}

export class TelaProvider implements Provider {
  readonly name = 'tela';
  private readonly url: string;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly pollMs: number;

  constructor(private readonly options: TelaProviderOptions) {
    this.url = options.url.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? patientFetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
    this.now = options.now ?? (() => Date.now());
    this.log = options.log ?? (() => undefined);
    this.pollMs = options.pollMs ?? 2_000;
  }

  private headers(json: boolean): Record<string, string> {
    return {
      ...(this.options.apiKey ? { authorization: `Bearer ${this.options.apiKey}` } : {}),
      ...(json ? { 'content-type': 'application/json' } : {}),
    };
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
    timeoutMs = 120_000,
    giveUp?: AbortSignal,
  ): Promise<{ status: number; body: unknown; response: Response }> {
    const response = await this.fetchImpl(`${this.url}${path}`, {
      method,
      headers: this.headers(body !== undefined),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: giveUp ? AbortSignal.any([AbortSignal.timeout(timeoutMs), giveUp]) : AbortSignal.timeout(timeoutMs),
    });
    if (path.endsWith('/content') && response.ok) return { status: response.status, body: undefined, response };
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      // not JSON: keep the text for the message
    }
    if (!response.ok) {
      throw new TelaError(`Tela refused ${method} ${path}: ${errorText(parsed) ?? `HTTP ${response.status}`}`, response.status);
    }
    return { status: response.status, body: parsed, response };
  }

  /** The request fields of the catalog params: sampling settings as fields, anything else Tela knows as `key=value` options. */
  private settings(input: ProviderInput): { fields: Record<string, unknown>; options: string[] } {
    const fields: Record<string, unknown> = {};
    const options: string[] = [];
    for (const [key, value] of Object.entries(input.params ?? {})) {
      if (value === undefined || value === null || NOT_SENT.has(key)) continue;
      if (FIELDS.has(key)) fields[key] = value;
      else if (['string', 'number', 'boolean'].includes(typeof value)) options.push(`${key}=${String(value)}`);
    }
    return { fields, options };
  }

  /** The render size: explicit `params.width`/`height`, else the request's aspect at the catalog's megapixels. */
  private size(input: ProviderInput): string | undefined {
    const params = input.params ?? {};
    if (typeof params.width === 'number' && typeof params.height === 'number') return `${params.width}x${params.height}`;
    if (!input.width || !input.height) return undefined;
    const megapixels = Number(params.megapixels ?? 0.92);
    const size = telaSize(input.width, input.height, megapixels);
    return `${size.width}x${size.height}`;
  }

  private start(input: ProviderInput): TelaStartModel {
    return telaStartOf(input.model, input.params ?? {});
  }

  private async prepare(operation: Operation, input: ProviderInput): Promise<void> {
    await this.options.prepare?.({ operation, start: this.start(input) });
  }

  private videoBody(input: ProviderInput): Record<string, unknown> {
    if (input.durationSeconds === undefined) throw new ConfigError('A tela clip needs its length (durationSeconds).');
    const { fields, options } = this.settings(input);
    const audio = input.params?.audio;
    return {
      model: input.model,
      prompt: input.prompt,
      frames: telaFrames(input.durationSeconds),
      ...(this.size(input) ? { size: this.size(input) } : {}),
      seed: input.seed,
      ...fields,
      ...(typeof audio === 'string' ? { audio } : {}),
      ...(options.length ? { options } : {}),
    };
  }

  async textToVideo(input: ProviderInput): Promise<ProviderOutput> {
    await this.prepare('textToVideo', input);
    return this.runVideo(input, this.videoBody(input));
  }

  async imageToVideo(input: ProviderInput): Promise<ProviderOutput> {
    const [first] = input.references ?? [];
    if (!first) throw new ConfigError('imageToVideo on tela needs the keyframe as the first reference.');
    await this.prepare('imageToVideo', input);
    return this.runVideo(input, { ...this.videoBody(input), first_frame: await fileToDataUri(first) });
  }

  async firstLastFrameToVideo(input: ProviderInput): Promise<ProviderOutput> {
    const [first, last] = input.references ?? [];
    if (!first || !last) throw new ConfigError('firstLastFrameToVideo on tela needs the first and the last frame.');
    await this.prepare('firstLastFrameToVideo', input);
    return this.runVideo(input, { ...this.videoBody(input), first_frame: await fileToDataUri(first), last_frame: await fileToDataUri(last) });
  }

  /** A **Control Video** (ST-196) is the last reference; the patch is named in `controlnet=` and the clip travels as `control`. */
  private async withControl(input: ProviderInput, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const control = input.params?.control as { strength?: unknown } | undefined;
    const clip = input.references?.at(-1);
    if (!control || !clip) return body;
    const strength = typeof control.strength === 'number' ? control.strength : 1;
    return { ...body, control: await fileToDataUri(clip), options: [...((body.options as string[] | undefined) ?? []), `controlnet=${TELA_CONTROLNET_FILE}:${strength}`] };
  }

  async referenceToVideo(input: ProviderInput): Promise<ProviderOutput> {
    const own = input.params?.control ? (input.references ?? []).slice(0, -1) : (input.references ?? []);
    const refs = await Promise.all(own.map((path) => (kindOf(path), fileToDataUri(path))));
    const modules = Array.isArray(input.params?.refmods) ? (input.params.refmods as unknown[]).filter((name): name is string => typeof name === 'string') : [];
    await this.prepare('referenceToVideo', input);
    const body = this.videoBody(input);
    // By bare name, the form the spike ran: Tela's default strength is 1.
    const options = [...((body.options as string[] | undefined) ?? []), ...modules.map((name) => `refmod=${name}`)];
    return this.runVideo(input, { ...body, ...(refs.length ? { refs } : {}), ...(options.length ? { options } : {}) });
  }

  /** The body of a clip operation on a clip that exists: no size (Tela keeps the source's), the length, the settings. */
  private sourceBody(input: ProviderInput, model = input.model): Record<string, unknown> {
    if (input.durationSeconds === undefined) throw new ConfigError(`${input.params?.edit ? 'editVideo' : 'A clip operation'} on tela needs the clip's length (durationSeconds).`);
    const { fields, options } = this.settings(input);
    return {
      model,
      prompt: input.prompt,
      frames: telaFrames(input.durationSeconds),
      seed: input.seed,
      ...fields,
      ...(options.length ? { options } : {}),
    };
  }

  /**
   * A **Clip Edit** (ST-192, ST-193): the source is the first reference. By prompt, inside a mask or as a face fix the
   * source is the canvas (`canvas`, `mask`, `denoise`, `facefix`: the spike); a swap and edited keyframes send the
   * source and the images as `refs` on the Viggle Remake checkpoints with the remake switch (and the frames' `pins`).
   */
  async editVideo(input: ProviderInput): Promise<ProviderOutput> {
    const [source, ...rest] = input.references ?? [];
    const edit = input.params?.edit;
    if (!source || typeof edit !== 'string') throw new ConfigError('editVideo on tela needs the clip to edit and its form (params.edit).');
    await this.prepare('editVideo', input);
    const strength = Number(input.params?.strength ?? 0.85);
    const withOptions = (body: Record<string, unknown>, extra: string[]) => ({ ...body, options: [...((body.options as string[] | undefined) ?? []), ...extra] });
    if (edit === 'swap' || edit === 'keyframes') {
      const model = edit === 'keyframes' ? String(input.params?.keyframes_checkpoint ?? input.model) : input.model;
      const pins = input.params?.pins;
      const body = withOptions(this.sourceBody(input, model), ['remake=on']);
      return this.runVideo(input, {
        ...body,
        refs: await Promise.all([source, ...rest].map(fileToDataUri)),
        ...(edit === 'keyframes' && Array.isArray(pins) ? { pins } : {}),
      });
    }
    const sized = this.sourceBody(input);
    const canvas = this.options.fitClip ? await this.options.fitClip(source, sized.frames as number, input.outputDir) : source;
    const body = withOptions({ ...sized, canvas: await fileToDataUri(canvas) }, [`denoise=${strength}`, ...(input.params?.face_fix ? ['facefix=on'] : [])]);
    const [mask] = rest;
    return this.runVideo(input, mask ? { ...body, mask: await fileToDataUri(mask), mask_feather: TELA_MASK_FEATHER } : body);
  }

  /** A server that does not know the field of a clip operation says so; this is that answer. */
  private refusedOverHttp(error: unknown): boolean {
    return error instanceof TelaError && ((error.status !== undefined && [400, 404, 405, 422].includes(error.status)) || /unknown_parameter|not supported|not allowed|invalid|unknown/i.test(error.message));
  }

  /**
   * An operation Tela's server documents no field for (HS-288): asked over HTTP first, and on a server that refuses it
   * the Tela of this machine renders it after the server freed its GPU memory. A remote server's refusal fails the item.
   */
  private async serverOrLocal(input: ProviderInput, operation: 'extendVideo' | 'dubVideo', body: Record<string, unknown>, flags: string[]): Promise<ProviderOutput> {
    try {
      return await this.runVideo(input, body);
    } catch (error) {
      if (!this.refusedOverHttp(error)) throw error;
      const what = operation === 'extendVideo' ? 'extension' : 'dub';
      if (!this.options.runLocal) {
        throw new ConfigError(`This Tela server takes no clip ${what} over HTTP; ${operation} needs the Tela of this machine (a loopback TELA_URL)`);
      }
      this.log(`Tela's server refused the clip ${what} (${(error as Error).message}); it frees its GPU memory and tela render does it on this machine.`);
      await this.request('POST', '/free', undefined, 60_000).catch(() => undefined);
      await mkdir(input.outputDir, { recursive: true });
      const out = join(input.outputDir, `tela-${operation === 'extendVideo' ? 'extended' : 'dubbed'}.mp4`);
      await this.options.runLocal(this.renderArgs(input, flags, out));
      return { files: [out], raw: { local: true } };
    }
  }

  /** `tela render` for a clip operation: the model's start settings and sampling as flags, then the operation's own. */
  private renderArgs(input: ProviderInput, flags: string[], out: string): string[] {
    const start = this.start(input);
    const { fields } = this.settings(input);
    const knots = input.params?.knots;
    return [
      'render',
      '--checkpoint', start.checkpoint,
      ...(start.textEncoder ? ['--text-encoder', start.textEncoder] : []),
      ...(start.lora ? ['--lora', start.lora] : []),
      ...Object.entries(fields).flatMap(([key, value]) => [`--${key}`, String(value)]),
      ...(typeof knots === 'string' ? ['--knots', knots] : []),
      '--prompt', input.prompt,
      '--frames', String(telaFrames(input.durationSeconds ?? 0)),
      '--seed', String(input.seed),
      ...flags,
      '-o', out,
    ];
  }

  /** A **Clip Extension** (ST-194): the clip continues from its last frames; its length is the whole clip's. */
  async extendVideo(input: ProviderInput): Promise<ProviderOutput> {
    const [source] = input.references ?? [];
    if (!source) throw new ConfigError('extendVideo on tela needs the clip to continue.');
    const bridge = Number(input.params?.extend_frames ?? 39);
    await this.prepare('extendVideo', input);
    const body: Record<string, unknown> = { ...this.sourceBody(input), extend: await fileToDataUri(source) };
    const options = [...((body.options as string[] | undefined) ?? []), `extend_frames=${bridge}`];
    return this.serverOrLocal(input, 'extendVideo', { ...body, options }, ['--extend', `${source}:${bridge}`]);
  }

  /** A **Clip Dub** (ST-195): new sound for the picture of the clip; every frame stays. */
  async dubVideo(input: ProviderInput): Promise<ProviderOutput> {
    const [source] = input.references ?? [];
    if (!source) throw new ConfigError('dubVideo on tela needs the clip to dub.');
    await this.prepare('dubVideo', input);
    const body = this.sourceBody(input);
    const picture = this.options.fitClip ? await this.options.fitClip(source, body.frames as number, input.outputDir) : source;
    return this.serverOrLocal(input, 'dubVideo', { ...body, dub: await fileToDataUri(picture) }, ['--dub', picture]);
  }

  /** Lip-sync (ST-189): reference-to-video with the keyframe and the vocal segment as references and the audio forced. */
  async lipSync(input: ProviderInput): Promise<ProviderOutput> {
    const [keyframe] = input.references ?? [];
    if (!keyframe || !input.audio) throw new ConfigError('lipSync on tela needs a keyframe and its audio.');
    let audio = input.audio;
    if (input.audioStartSeconds !== undefined) {
      if (!this.options.cutAudio || input.durationSeconds === undefined) {
        throw new ConfigError('lipSync on tela cuts the stem at audioStartSeconds; this adapter cannot cut audio.');
      }
      audio = await this.options.cutAudio(input.audio, input.audioStartSeconds, input.durationSeconds, input.outputDir);
    }
    await this.prepare('lipSync', input);
    return this.runVideo(input, {
      ...this.videoBody(input),
      refs: [await fileToDataUri(keyframe), await fileToDataUri(audio)],
      audio: 'forced',
    });
  }

  private imageBody(input: ProviderInput, references: string[]): Promise<Record<string, unknown>> {
    const { fields, options } = this.settings(input);
    const snapback = input.params?.snapback;
    const allOptions = [...options, ...(typeof snapback === 'string' ? [`snapback=${snapback}`] : [])];
    return Promise.all(references.map(fileToDataUri)).then((refs) => ({
      model: input.model,
      prompt: input.prompt,
      ...(this.size(input) ? { size: this.size(input) } : {}),
      seed: input.seed,
      ...fields,
      ...(refs.length ? { refs } : {}),
      ...(allOptions.length ? { options: allOptions } : {}),
      response_format: 'b64_json',
      output_format: 'png',
    }));
  }

  /** A still (ST-190): one request that answers with the image; loading a checkpoint first can take minutes. */
  async generateImage(input: ProviderInput): Promise<ProviderOutput> {
    await this.prepare('generateImage', input);
    return this.runImage(input, await this.imageBody(input, []));
  }

  async editImage(input: ProviderInput): Promise<ProviderOutput> {
    if (!input.references?.length) throw new ConfigError('editImage on tela needs the image to edit as the first reference.');
    await this.prepare('editImage', input);
    const mask = input.params?.mask;
    if (typeof mask === 'string') return this.runImage(input, await this.maskedBody(input, mask), '/v1/images/edits');
    return this.runImage(input, await this.imageBody(input, input.references));
  }

  /**
   * A masked edit (ST-198): the whole image as the canvas and a mask that is white where the model regenerates, at
   * `params.strength` (denoise); `params.face_fix` asks for Tela's face fix of the masked region. Further references
   * travel as `ref`.
   */
  private async maskedBody(input: ProviderInput, mask: string): Promise<Record<string, unknown>> {
    const { fields, options } = this.settings(input);
    const [image, ...extra] = input.references ?? [];
    const strength = Number(input.params?.strength ?? 0.85);
    return {
      model: input.model,
      prompt: input.prompt,
      ...(this.size(input) ? { size: this.size(input) } : {}),
      seed: input.seed,
      ...fields,
      image: await fileToDataUri(image!),
      mask: await fileToDataUri(mask),
      ...(extra.length ? { ref: await Promise.all(extra.map(fileToDataUri)) } : {}),
      options: [...options, `denoise=${strength}`, ...(input.params?.face_fix ? ['facefix=on'] : [])],
      response_format: 'b64_json',
      output_format: 'png',
    };
  }

  private async runImage(input: ProviderInput, body: Record<string, unknown>, path = '/v1/images/generations'): Promise<ProviderOutput> {
    this.checkAborted();
    // A still has no job to delete: giving up only ends the wait, and the server finishes the picture.
    const { body: answer } = await this.request('POST', path, body, this.options.imageTimeoutMs ?? TELA_IMAGE_TIMEOUT_MS, this.options.signal);
    const data = (answer as { data?: { b64_json?: unknown }[] } | undefined)?.data?.[0]?.b64_json;
    if (typeof data !== 'string') throw new TelaError('Tela answered the still without an image (data[0].b64_json).');
    await mkdir(input.outputDir, { recursive: true });
    const file = join(input.outputDir, 'tela-image.png');
    await writeFile(file, Buffer.from(data, 'base64'));
    return { files: [file], raw: { model: input.model } };
  }

  /**
   * The restore pass (ST-191): the clip upscaled by `params.scale` on `params.upscaler`. Over HTTP where the server
   * takes it; a server started with a LoRA refuses it (spike), so on this machine the server frees its GPU memory and
   * `tela render` upscales; a remote server's refusal fails the pass.
   */
  async upscaleVideo(input: ProviderInput): Promise<ProviderOutput> {
    const [clip] = input.references ?? [];
    if (!clip) throw new ConfigError('upscaleVideo on tela needs the clip.');
    const upscaler = String(input.params?.upscaler ?? 'relayvsr');
    const scale = Number(input.params?.scale ?? 2);
    const spec = `${upscaler}:x${scale}`;
    try {
      return await this.runVideo(input, { refs: [await fileToDataUri(clip)], upscaler: spec, seed: input.seed });
    } catch (error) {
      const refused = error instanceof TelaError && /not supported|not allowed|unknown_parameter|invalid/i.test(error.message);
      if (!refused || !this.options.runLocal) throw error;
      this.log(`Tela's server refused the upscale (${error.message}); it frees its GPU memory and tela render upscales on this machine.`);
      await this.request('POST', '/free', undefined, 60_000).catch(() => undefined);
      await mkdir(input.outputDir, { recursive: true });
      const out = join(input.outputDir, 'tela-upscaled.mp4');
      await this.options.runLocal(['render', '-i', clip, '--upscaler', spec, '--seed', String(input.seed), '-o', out]);
      return { files: [out], raw: { local: true } };
    }
  }

  /**
   * Bakes a **Reference Module** (ST-187) with `tela refmod` on this machine: the server offers no bake over HTTP. The
   * file lands in the generation's folder; the batch puts it into `refmods/` of the Tela model folder.
   */
  async bakeReference(input: ProviderInput): Promise<ProviderOutput> {
    if (!this.options.runLocal) {
      throw new ConfigError('A reference module is baked by the Tela of this computer; TELA_URL names another one.');
    }
    const params = input.params ?? {};
    await mkdir(input.outputDir, { recursive: true });
    const out = join(input.outputDir, 'refmod.safetensors');
    const concept = typeof params.concept === 'string' ? params.concept : undefined;
    // The bake loads Tela's VAEs onto the GPU: a running server frees its memory first (on Tela 0.5.21 the bake ran out
    // of memory next to a loaded server). No server is fine.
    await this.request('POST', '/free', undefined, 60_000).catch(() => undefined);
    await this.options.runLocal([
      'refmod',
      ...(input.references ?? []).flatMap((path) => ['--ref', path]),
      ...(concept ? ['--concept', concept] : []),
      '--retention', String(params.retention ?? 'fully_preserved'),
      ...(typeof params.description === 'string' && params.description ? ['--description', params.description] : []),
      '-o', out,
    ]);
    return { files: [out], raw: { refmod: true } };
  }

  /** Sends one job, waits for it, fetches the clip and deletes the server's copy. A job given up on is deleted and waited out. */
  private async runVideo(input: ProviderInput, requested: Record<string, unknown>): Promise<ProviderOutput> {
    this.checkAborted();
    const body = await this.withControl(input, requested);
    const { body: submitted } = await this.request('POST', '/v1/videos', body);
    const id = (submitted as VideoJob | undefined)?.id;
    if (typeof id !== 'string' || !id) throw new TelaError('Tela accepted the clip without a job id.');
    const started = this.now();
    const deadline = started + (this.options.jobTimeoutMs ?? TELA_JOB_TIMEOUT_MS);
    let nextLog = started + PROGRESS_LOG_MS;
    try {
      for (;;) {
        this.checkAborted();
        const { body: state } = await this.request('GET', `/v1/videos/${encodeURIComponent(id)}`);
        const job = (state ?? {}) as VideoJob;
        if (job.status === 'completed') break;
        if (job.status === 'failed') {
          throw new TelaError(`Tela failed the clip: ${errorText({ error: job.error }) ?? (typeof job.error === 'string' ? job.error : 'no reason given')}`);
        }
        if (this.now() >= deadline) {
          throw new TelaError(`Tela did not finish the clip within ${Math.round((deadline - started) / 60_000)} min.`);
        }
        if (this.now() >= nextLog) {
          this.log(`Tela ${job.status ?? 'working'}${typeof job.progress === 'number' ? ` ${Math.round(job.progress)} %` : ''} (${Math.round((this.now() - started) / 1000)} s)`);
          nextLog += PROGRESS_LOG_MS;
        }
        await this.sleep(this.pollMs);
      }
    } catch (error) {
      await this.giveUp(id);
      throw error;
    }
    const { response } = await this.request('GET', `/v1/videos/${encodeURIComponent(id)}/content`, undefined, 10 * 60_000);
    await mkdir(input.outputDir, { recursive: true });
    const file = join(input.outputDir, 'tela-clip.mp4');
    await writeFile(file, Buffer.from(await response.arrayBuffer()));
    await this.request('DELETE', `/v1/videos/${encodeURIComponent(id)}`).catch(() => undefined);
    return { files: [file], raw: { job: id } };
  }

  /** The caller gave up (a queue run that timed out or stops): no new request, and a running job is given up on. */
  private checkAborted(): void {
    if (this.options.signal?.aborted) throw new TelaError('The generation was given up on before Tela finished it.');
  }

  /**
   * A job the adapter gives up on is deleted, then the adapter waits until the server shows no job in progress: on
   * 0.5.20 a job deleted while it started was still rendered later (spike, HS-299).
   */
  private async giveUp(id: string): Promise<void> {
    await this.request('DELETE', `/v1/videos/${encodeURIComponent(id)}`).catch(() => undefined);
    const until = this.now() + IDLE_WAIT_MS;
    while (this.now() < until) {
      try {
        const { body } = await this.request('GET', '/health', undefined, 10_000);
        const health = (body ?? {}) as { jobs_in_progress?: unknown; jobs_queued?: unknown };
        const count = (value: unknown) => (typeof value === 'number' ? value : Array.isArray(value) ? value.length : 0);
        if (count(health.jobs_in_progress) + count(health.jobs_queued) === 0) return;
      } catch {
        return;
      }
      await this.sleep(this.pollMs);
    }
  }
}

/**
 * `fetch` without a headers deadline of its own. Node's `fetch` gives up on a response whose headers take more than
 * 300 s, and a still on Tela answers only when the picture exists: the first one after a model change took longer on
 * Tela 0.5.21 (checked 2026-12-15). The request's own `signal` is the only deadline here.
 */
export const patientFetch: FetchLike = (input, init) =>
  new Promise<Response>((resolve, reject) => {
    const url = new URL(String(input));
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const outgoing = send(url, { method: init?.method ?? 'GET', headers, signal: init?.signal ?? undefined }, (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('error', reject);
      incoming.on('end', () => {
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value !== undefined) responseHeaders.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
        const status = incoming.statusCode ?? 0;
        const body = status === 204 || status === 304 ? null : Buffer.concat(chunks);
        resolve(new Response(body, { status, statusText: incoming.statusMessage, headers: responseHeaders }));
      });
    });
    outgoing.on('error', reject);
    outgoing.end(init?.body === undefined || init.body === null ? undefined : (init.body as string | Buffer));
  });
