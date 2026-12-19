import { copyFile, mkdir, readFile, writeFile, appendFile, stat } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { hashFile, hashObject } from '@coreslopper/core';
import type {
  GenerationRequest,
  GenerationResult,
  GenerationRunnerOptions,
  ProviderOutput,
} from './types.js';

interface CacheRecord {
  result: Omit<GenerationResult, 'cached'>;
}

function defaultSeed(request: GenerationRequest): number {
  const digest = hashObject({
    model: request.model,
    prompt: request.prompt,
    operation: request.operation,
  });
  return Number.parseInt(digest.slice(0, 8), 16) % 2_147_483_647;
}

function outputName(hash: string, index: number, extension: string): string {
  return `${hash.slice(0, 16)}-${index}${extension}`;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function copyOutputs(files: string[], outputDir: string, hash: string): Promise<string[]> {
  await mkdir(outputDir, { recursive: true });
  const copied: string[] = [];
  for (const [index, file] of files.entries()) {
    const extension = extname(file) || '.bin';
    const destination = join(outputDir, outputName(hash, index, extension));
    await copyFile(file, destination);
    copied.push(destination);
  }
  return copied;
}

export class GenerationRunner {
  constructor(private readonly options: GenerationRunnerOptions) {}

  async run(request: GenerationRequest): Promise<GenerationResult> {
    const references = request.references ?? [];
    const referenceHashes = await Promise.all(
      references.map(async (path) => ({
        path,
        sha256: await hashFile(path),
      })),
    );
    if (request.operation === 'lipSync' && !request.audio) {
      throw new Error('lipSync requires an audio file.');
    }
    const audioHash = request.audio ? await hashFile(request.audio) : undefined;
    const controlHash = request.control ? await hashFile(request.control.video) : undefined;
    const extendHash = request.extendVideo !== undefined ? await hashFile(request.extendVideo) : undefined;
    const rippleHash = request.rippleVideo !== undefined ? await hashFile(request.rippleVideo) : undefined;
    // A guide frame is its picture and its second; where the image lies does not matter.
    const guideFrameHashes = request.guideFrames
      ? await Promise.all(request.guideFrames.map(async ({ image, atSeconds }) => ({ sha256: await hashFile(image), atSeconds })))
      : undefined;
    const seed = request.seed ?? defaultSeed(request);
    const params = request.params ?? {};
    const fingerprint = await this.options.provider.fingerprint?.(request.operation, request.model);
    const hash = hashObject({
      operation: request.operation,
      provider: this.options.provider.name,
      model: request.model,
      prompt: request.prompt,
      negativePrompt: request.negativePrompt,
      seed,
      width: request.width,
      height: request.height,
      durationSeconds: request.durationSeconds,
      ...(request.cameraShot ? { cameraShot: request.cameraShot } : {}),
      ...(request.postProcessKey ? { postProcessKey: request.postProcessKey } : {}),
      params,
      references: referenceHashes,
      ...(controlHash && request.control
        ? { control: { video: controlHash, type: request.control.type, strength: request.control.strength } }
        : {}),
      ...(guideFrameHashes ? { guideFrames: guideFrameHashes } : {}),
      ...(extendHash ? { extendVideo: extendHash } : {}),
      ...(rippleHash ? { rippleVideo: rippleHash, rippleAtSeconds: request.rippleAtSeconds } : {}),
      ...(audioHash ? { audio: audioHash } : {}),
      ...(request.audioStartSeconds !== undefined ? { audioStartSeconds: request.audioStartSeconds } : {}),
      ...(fingerprint ? { fingerprint } : {}),
      ...(this.options.cacheKey ? { cacheKey: this.options.cacheKey } : {}),
    });

    const cacheDir = join(this.options.cacheDir, hash);
    const cacheRecordPath = join(cacheDir, 'result.json');
    const cached = await this.readCache(cacheRecordPath);
    if (cached) {
      const copied = await copyOutputs(cached.result.files, request.outputDir, hash);
      const result: GenerationResult = {
        ...cached.result,
        files: copied,
        cached: true,
        costUsd: 0,
      };
      await this.appendManifest(request, result, 'ok');
      return result;
    }

    await this.options.beforeGenerate?.(request.estimatedCostUsd);
    await mkdir(cacheDir, { recursive: true });

    let output: ProviderOutput;
    try {
      const input = {
        model: request.model,
        prompt: request.prompt,
        negativePrompt: request.negativePrompt,
        references,
        ...(request.control ? { control: request.control } : {}),
        ...(request.guideFrames ? { guideFrames: request.guideFrames } : {}),
        ...(request.extendVideo !== undefined ? { extendVideo: request.extendVideo } : {}),
        ...(request.rippleVideo !== undefined
          ? { rippleVideo: request.rippleVideo, rippleAtSeconds: request.rippleAtSeconds }
          : {}),
        audio: request.audio,
        audioStartSeconds: request.audioStartSeconds,
        seed,
        width: request.width,
        height: request.height,
        durationSeconds: request.durationSeconds,
        params,
        outputDir: cacheDir,
        idempotencyKey: hash,
      };
      const provider = this.options.provider;
      if (request.operation === 'generateImage') output = await provider.generateImage(input);
      else if (request.operation === 'editImage') output = await provider.editImage(input);
      else if (request.operation === 'textToVideo') output = await provider.textToVideo(input);
      else if (request.operation === 'firstLastFrameToVideo') output = await provider.firstLastFrameToVideo(input);
      else if (request.operation === 'lipSync') output = await provider.lipSync(input);
      else if (request.operation === 'referenceToVideo') {
        if (!provider.referenceToVideo) {
          throw new Error(`The ${provider.name} provider has no reference-to-video; run the item on comfyui.`);
        }
        output = await provider.referenceToVideo(input);
      }
      else if (request.operation === 'generateAudio') {
        if (!provider.generateAudio) throw new Error(`The ${provider.name} provider cannot generate audio.`);
        output = await provider.generateAudio(input);
      } else if (request.operation === 'rippleVideo') {
        if (!provider.rippleVideo) throw new Error(`The ${provider.name} provider cannot ripple a clip.`);
        output = await provider.rippleVideo(input);
      } else if (request.operation === 'upscaleVideo') {
        if (!provider.upscaleVideo) throw new Error(`The ${provider.name} provider cannot restore or upscale video.`);
        output = await provider.upscaleVideo(input);
      }
      else output = await provider.imageToVideo(input);
    } catch (error) {
      const failed: GenerationResult = {
        id: `gen_${hash.slice(0, 12)}`,
        hash,
        operation: request.operation,
        role: request.role,
        ...(request.cameraShot ? { cameraShot: request.cameraShot } : {}),
        provider: this.options.provider.name,
        model: request.model,
        prompt: request.prompt,
        seed,
        references,
        params,
        costUsd: 0,
        cached: false,
        files: [],
        createdAt: new Date().toISOString(),
      };
      await this.appendManifest(request, failed, 'failed', error instanceof Error ? error.message : String(error));
      throw error;
    }

    if (output.files.length === 0) throw new Error(`${this.options.provider.name} returned no files.`);
    for (const file of output.files) {
      if (!(await fileExists(file))) throw new Error(`Provider reported a missing file: ${file}`);
    }

    let files = output.files;
    let zoomWindow: [number, number] | undefined;
    let zoomFactor: number | undefined;
    if (request.postProcess) {
      const processed = await request.postProcess(files);
      if (processed) {
        files = processed.files;
        zoomWindow = processed.zoomWindow;
        zoomFactor = processed.zoomFactor;
      }
    }

    const cachedResult: Omit<GenerationResult, 'cached'> = {
      id: `gen_${hash.slice(0, 12)}`,
      hash,
      operation: request.operation,
      role: request.role,
      ...(request.cameraShot ? { cameraShot: request.cameraShot } : {}),
      provider: this.options.provider.name,
      model: request.model,
      prompt: request.prompt,
      seed,
      references,
      ...(request.audio ? { audio: request.audio } : {}),
      params,
      costUsd: request.estimatedCostUsd,
      files,
      createdAt: new Date().toISOString(),
      ...(zoomWindow ? { zoomWindow } : {}),
      ...(zoomFactor !== undefined ? { zoomFactor } : {}),
    };
    await writeFile(cacheRecordPath, `${JSON.stringify({ result: cachedResult }, null, 2)}\n`, 'utf8');

    const copied = await copyOutputs(files, request.outputDir, hash);
    const result: GenerationResult = {
      ...cachedResult,
      files: copied,
      cached: false,
    };
    await this.appendManifest(request, result, 'ok');
    return result;
  }

  private async readCache(path: string): Promise<CacheRecord | undefined> {
    if (!(await fileExists(path))) return undefined;
    try {
      const parsed = JSON.parse(await readFile(path, 'utf8')) as CacheRecord;
      if (!parsed.result?.files?.length) return undefined;
      for (const file of parsed.result.files) {
        if (!(await fileExists(file))) return undefined;
      }
      return parsed;
    } catch {
      return undefined;
    }
  }

  private async appendManifest(
    request: GenerationRequest,
    result: GenerationResult,
    status: 'ok' | 'failed',
    error?: string,
  ): Promise<void> {
    const baseDir = request.projectDir ?? process.cwd();
    const record = {
      ...result,
      status,
      ...(error ? { error } : {}),
      files: result.files.map((file) => relative(baseDir, file)),
      references: result.references.map((file) => relative(baseDir, file)),
      ...(result.audio ? { audio: relative(baseDir, result.audio) } : {}),
    };
    await mkdir(dirname(this.options.manifestPath), { recursive: true });
    await appendFile(this.options.manifestPath, `${JSON.stringify(record)}\n`, 'utf8');
  }
}

export function newGenerationId(): string {
  return `gen_${createHash('sha256').update(String(Date.now())).digest('hex').slice(0, 12)}`;
}
