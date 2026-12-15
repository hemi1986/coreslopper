export type Operation =
  | 'generateImage'
  | 'editImage'
  | 'textToVideo'
  | 'imageToVideo'
  | 'firstLastFrameToVideo'
  | 'referenceToVideo'
  | 'lipSync'
  | 'generateAudio'
  | 'upscaleVideo'
  /** Edit a clip that exists (tela, ST-192, ST-193). */
  | 'editVideo'
  /** Continue a clip from its last frames (tela, ST-194). */
  | 'extendVideo'
  /** Give a clip a new soundtrack (tela, ST-195). */
  | 'dubVideo'
  /** Bake a **Reference Module** from reference images (tela, ST-187). */
  | 'bakeReference';

export interface ProviderInput {
  model: string;
  prompt: string;
  negativePrompt?: string;
  references?: string[];
  /** Audio file that drives a lipSync generation (vocal stem or a cut vocal segment). */
  audio?: string;
  /** Where the driving audio starts in `audio`, in seconds (local lip-sync cuts the stem itself). */
  audioStartSeconds?: number;
  seed: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
  params?: Record<string, unknown>;
  outputDir: string;
  /** Stable request key for providers that support idempotent submissions. */
  idempotencyKey?: string;
}

export interface ProviderOutput {
  files: string[];
  raw?: unknown;
}

export interface Provider {
  name: string;
  generateImage(input: ProviderInput): Promise<ProviderOutput>;
  editImage(input: ProviderInput): Promise<ProviderOutput>;
  /** Generate a clip from the prompt alone. */
  textToVideo(input: ProviderInput): Promise<ProviderOutput>;
  /** Animate a start frame (`references[0]`). */
  imageToVideo(input: ProviderInput): Promise<ProviderOutput>;
  /** Animate between a start frame (`references[0]`) and an end frame (`references[1]`). */
  firstLastFrameToVideo(input: ProviderInput): Promise<ProviderOutput>;
  /** Animate a still face image so it sings or speaks the given audio. */
  lipSync(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Generate music, a stinger, or a sound effect from the prompt. Optional: only
   * local backends implement it. It never replaces the song a video is made for.
   */
  generateAudio?(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Restore or upscale a clip (`references[0]`), e.g. with SeedVR2. Optional:
   * only local backends implement it.
   */
  upscaleVideo?(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Edit the clip `references[0]` by prompt, inside a mask (`references[1]`), as a face fix, as a character swap or
   * through edited keyframes (`params.edit`). Optional: only the tela provider implements the clip operations.
   */
  editVideo?(input: ProviderInput): Promise<ProviderOutput>;
  /** Continue the clip `references[0]` by `durationSeconds`. */
  extendVideo?(input: ProviderInput): Promise<ProviderOutput>;
  /** Generate a new soundtrack for the clip `references[0]`; every frame stays. */
  dubVideo?(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Generate a clip, with sound, from 1–n reference images (`references[k]` is
   * `<Picture k+1>` in the prompt): identity anchors, not a start frame.
   * Optional: the Pika H3 Flex workflow (ComfyUI, vast) and Higgsfield implement it.
   */
  referenceToVideo?(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Bake the reference images (`references`) of one subject into a **Reference Module** (ST-187). Optional: only the
   * tela provider implements it.
   */
  bakeReference?(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Extra cache-key material that is not in the request, such as the content of
   * a local workflow file. Return undefined when the model name is enough.
   */
  fingerprint?(operation: Operation, model: string): Promise<string | undefined>;
}

export interface GenerationRequest extends Omit<ProviderInput, 'seed'> {
  operation: Operation;
  role: string;
  seed?: number;
  estimatedCostUsd: number;
  projectDir?: string;
}

export interface GenerationResult {
  id: string;
  hash: string;
  operation: Operation;
  role: string;
  provider: string;
  model: string;
  prompt: string;
  seed: number;
  references: string[];
  audio?: string;
  params: Record<string, unknown>;
  costUsd: number;
  cached: boolean;
  files: string[];
  createdAt: string;
}

export interface GenerationRunnerOptions {
  provider: Provider;
  cacheDir: string;
  manifestPath: string;
  /**
   * Extra cache-key material for runs that must not share results with the
   * plain request, e.g. a different ComfyUI server or a determinism repeat.
   */
  cacheKey?: Record<string, unknown>;
  beforeGenerate?: (estimatedCostUsd: number) => Promise<void> | void;
}
