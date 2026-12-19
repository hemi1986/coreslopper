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
  | 'rippleVideo';

/** A control video and how strongly it steers a clip (ADR 0073). */
export interface ProviderControl {
  /** Absolute path of the control video file. */
  video: string;
  type: 'depth' | 'pose';
  strength: number;
}

/** A picture a clip passes through at this second of the clip (MiniMax H3 Max, mode Multiframe). */
export interface ProviderGuideFrame {
  /** Absolute path of the image file. */
  image: string;
  atSeconds: number;
}

export interface ProviderInput {
  model: string;
  prompt: string;
  negativePrompt?: string;
  references?: string[];
  /** A control video that steers the clip's layout and motion (ADR 0073). */
  control?: ProviderControl;
  /** One to three guide frames; the start frame is `references[0]` (MiniMax H3 Max only). */
  guideFrames?: ProviderGuideFrame[];
  /** A clip the generation continues from its last frames and sound, instead of a start frame (MiniMax H3 Max only). */
  extendVideo?: string;
  /** The clip a Ripple edits; the edited frame is `references[0]` (MiniMax H3 Max only, ST-244). */
  rippleVideo?: string;
  /** The edited frame's second in `rippleVideo`. */
  rippleAtSeconds?: number;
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
   * Edit a clip (`rippleVideo`) so it changes as one edited frame (`references[0]`) at `rippleAtSeconds` shows, keeping
   * its motion, timing and sound. Optional: only the MiniMax H3 Max workflow implements it.
   */
  rippleVideo?(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Generate a clip, with sound, from 1–n reference images (`references[k]` is
   * `<Picture k+1>` in the prompt): identity anchors, not a start frame.
   * Optional: the Pika H3 Flex workflow (ComfyUI, vast) and Higgsfield implement it.
   */
  referenceToVideo?(input: ProviderInput): Promise<ProviderOutput>;
  /**
   * Extra cache-key material that is not in the request, such as the content of
   * a local workflow file. Return undefined when the model name is enough.
   */
  fingerprint?(operation: Operation, model: string): Promise<string | undefined>;
}

/** The files after a local post-process of a generation, with what the manifest records about it. */
export interface PostProcessedOutput {
  files: string[];
  /** A crash zoom's ramp after the render: the zoom window as [start, end) frames and the speed factor. */
  zoomWindow?: [number, number];
  zoomFactor?: number;
}

export interface GenerationRequest extends Omit<ProviderInput, 'seed'> {
  operation: Operation;
  role: string;
  /** The camera shot of the shot library an item renders (ADR 0072); part of the cache key and the manifest. */
  cameraShot?: string;
  seed?: number;
  estimatedCostUsd: number;
  projectDir?: string;
  /**
   * Identifies a local post-process in the cache key (e.g. the crash-zoom ramp version), so a cached clip from an
   * older post-process or from before it is not reused.
   */
  postProcessKey?: string;
  /**
   * A local edit of the provider's files before they are cached and recorded, e.g. the crash-zoom ramp after the
   * render (ADR 0072). Undefined leaves the files as generated.
   */
  postProcess?: (files: string[]) => PostProcessedOutput | undefined | Promise<PostProcessedOutput | undefined>;
}

export interface GenerationResult {
  id: string;
  hash: string;
  operation: Operation;
  role: string;
  cameraShot?: string;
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
  /** A crash zoom's ramp after the render: the zoom window as [start, end) frames and the speed factor. */
  zoomWindow?: [number, number];
  zoomFactor?: number;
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
