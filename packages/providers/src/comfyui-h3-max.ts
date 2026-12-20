/**
 * The MiniMax H3 Ultimate Max graph (the_frizzy1, MIT; ST-232): one graph for every MiniMax H3 mode. Its Mode combo
 * picks the mode, and a mode runs only with the input loaders it reads, so the adapter sets the mode for the
 * request (a control video, guide frames or a clip to continue, else the operation) and removes every loader the
 * mode does not use. Speed, upscale, size and the sound pass come from the
 * catalog params and are checked against the graph's own choices.
 */
import { ConfigError, REF2VA_LIMITS, ValidationError, h3FrameAt } from '@coreslopper/core';
import type { ComfyUploads, ComfyWorkflow } from './comfyui.js';
import type { Operation, ProviderGuideFrame, ProviderInput } from './types.js';
import { applyH3Weights, parseH3Weights } from './h3-max-files.js';

/** The tags of the Max graph, as titled in `comfyui/workflows/h3-max.json`. */
const H3_MAX_TAGS = {
  mode: 'cs_mode',
  prompt: 'cs_prompt',
  duration: 'cs_duration',
  seed: 'cs_seed',
  aspect: 'cs_aspect',
  megapixels: 'cs_megapixels',
  speed: 'cs_speed',
  upscale: 'cs_upscale',
  betterSound: 'cs_better_sound',
  controlStrength: 'cs_control_strength',
  startImage: 'cs_start_image',
  endImage: 'cs_end_image',
  firstReference: 'cs_ref_0',
  controlVideo: 'cs_control_video',
  extendVideo: 'cs_extend_video',
  extendSound: 'cs_extend_sound',
  rippleIn: 'cs_ripple_in',
  rippleFrames: 'cs_ripple_frames',
  rippleSound: 'cs_ripple_sound',
  rippleApply: 'cs_ripple_apply',
  /** The two nodes the adapter adds for a Ripple: the Ripple Clip and the edited frame's loader. */
  rippleClip: 'cs_ripple_clip',
  rippleEdit: 'cs_ripple_edit',
  /** The guider of the picture pass; a lip-sync clip's vocal is anchored on its conditioning. */
  guider: 'cs_guider',
  /** The two nodes the adapter adds for a lip-sync clip: the vocal's loader and its cut. */
  audio: 'cs_audio',
  audioStart: 'cs_audio_start',
  output: 'cs_output',
} as const;

/**
 * The operations the Max graph runs, each in its mode; a pose control video runs ControlNet (pose). A lip-sync clip
 * runs R2V with the keyframe as <Picture 1> and the vocal anchored as the soundtrack from frame 0.
 */
const H3_MAX_MODES: Partial<Record<Operation, string>> = {
  textToVideo: 'T2V',
  imageToVideo: 'I2V (first frame)',
  firstLastFrameToVideo: 'First + last frame',
  referenceToVideo: 'R2V (references)',
  rippleVideo: 'Ripple (edit a clip)',
  lipSync: 'R2V (references)',
};
const H3_MAX_CONTROL_MODE = 'ControlNet (pose)';
/** The mode of a clip with guide frames; the graph has this many Guide frame loaders. */
const H3_MAX_GUIDES_MODE = 'Multiframe';
const H3_MAX_GUIDE_FRAMES = 3;
/** The mode of a continued clip. */
const H3_MAX_EXTEND_MODE = 'Extend (continue a clip)';
export const H3_MAX_OPERATIONS = Object.keys(H3_MAX_MODES) as Operation[];

/** Catalog params the Max graph takes. */
const H3_MAX_PARAMS = new Set(['megapixels', 'speed', 'upscale', 'better_sound', 'weights', 'max_references', 'node_inputs']);

/** Params the generation path sets for other H3 graphs; the Max graph takes their meaning from `speed`. */
const FOREIGN_H3_PARAMS = new Set(['turbo', 'steps', 'ref_image_size', 'fps']);

function tagsOf(title: string | undefined): string[] {
  return (title ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((token) => token.replace(/^cs:/, 'cs_'));
}

function tagged(workflow: ComfyWorkflow, tag: string): string[] {
  return Object.entries(workflow)
    .filter(([, node]) => tagsOf(node._meta?.title).includes(tag))
    .map(([id]) => id);
}

function onlyTagged(workflow: ComfyWorkflow, tag: string, label: string): string {
  const [id, ...more] = tagged(workflow, tag);
  if (!id || more.length > 0) {
    throw new ConfigError(`ComfyUI workflow ${label} needs exactly one node titled ${tag.replace(/^cs_/, 'cs:')}.`);
  }
  return id;
}

/** A Max graph is recognised by its Mode combo. */
export function isH3Max(workflow: ComfyWorkflow): boolean {
  return tagged(workflow, H3_MAX_TAGS.mode).length > 0;
}

/** The tags of the modes a Max graph without them cannot run; `doctor` names the missing ones. */
export function h3MaxWarnings(workflow: ComfyWorkflow): string[] {
  const guides = Array.from({ length: H3_MAX_GUIDE_FRAMES }, (_, index) => index);
  const modes = [
    ['Multiframe', [...guides.map((index) => `cs_guide_${index}`), ...guides.map((index) => `cs_guide_at_${index}`)]],
    ['Extend', [H3_MAX_TAGS.extendVideo, H3_MAX_TAGS.extendSound]],
    ['Ripple', [H3_MAX_TAGS.rippleIn, H3_MAX_TAGS.rippleFrames, H3_MAX_TAGS.rippleSound, H3_MAX_TAGS.rippleApply]],
    ['lip-sync', [H3_MAX_TAGS.guider]],
  ] as const;
  const warnings = modes.flatMap(([mode, tags]) => {
    const missing = tags.filter((tag) => tagged(workflow, tag).length === 0).map((tag) => tag.replace(/^cs_/, 'cs:'));
    return missing.length > 0 ? [`no node titled ${missing.join(', ')}; the ${mode} mode cannot run`] : [];
  });
  const turbo = turboOnConvrot(workflow);
  if (turbo) warnings.push(turbo);
  return warnings;
}

/**
 * The MiniMax turbo LoRAs come as bf16 files for the bf16 base; on the graph's int8_convrot base ComfyUI skips their
 * adaln_proj patches ("shape '[96768, 8]' is invalid"), so speed "MiniMax turbo" applies only partly. pi-H3 ships
 * int8_convrot adapters that match the base, and Pika Flex loads without that error.
 */
function turboOnConvrot(workflow: ComfyWorkflow): string | undefined {
  const files = Object.values(workflow).flatMap((node) =>
    Object.values(node.inputs).filter((value): value is string => typeof value === 'string' && value.endsWith('.safetensors')),
  );
  const turbo = files.filter((file) => /^minimax_h3_.*turbo.*_bf16\.safetensors$/.test(file));
  const convrot = files.some((file) => /^minimax_h3_(fl2va|ref2va)_.*int8_convrot\.safetensors$/.test(file));
  if (turbo.length === 0 || !convrot) return undefined;
  return (
    `speed "MiniMax turbo" applies only partly: its bf16 LoRAs (${turbo.join(', ')}) do not match the int8_convrot ` +
    'base, and ComfyUI skips their adaln_proj patches; pick speed "Pika Flex" or "pi-H3" (int8_convrot adapters)'
  );
}

function isLink(value: unknown): value is [string, number] {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'number';
}

function consumers(workflow: ComfyWorkflow, source: string): [string, string][] {
  const found: [string, string][] = [];
  for (const [id, node] of Object.entries(workflow)) {
    for (const [name, value] of Object.entries(node.inputs)) {
      if (isLink(value) && value[0] === source) found.push([id, name]);
    }
  }
  return found;
}

function removeLoader(workflow: ComfyWorkflow, id: string): void {
  for (const [user, name] of consumers(workflow, id)) delete workflow[user]!.inputs[name];
  delete workflow[id];
}

/** The options of a CustomCombo node, in order (`option1`, `option2`, …), without the trailing empty one. */
function comboOptions(workflow: ComfyWorkflow, id: string): string[] {
  const inputs = workflow[id]!.inputs;
  const options: string[] = [];
  for (let index = 1; typeof inputs[`option${index}`] === 'string'; index += 1) {
    const option = inputs[`option${index}`] as string;
    if (option !== '') options.push(option);
  }
  return options;
}

/**
 * Pick a combo option by its label, its name without the note in brackets ("Steppe 2x" picks "Steppe 2x (more
 * detail: …)", not "Steppe 2x on top (…)"), or the start of it ("MiniMax turbo" picks "MiniMax turbo LoRA (8
 * steps)"). The graph reads the index, so choice and index are set together.
 */
function setCombo(workflow: ComfyWorkflow, tag: string, wanted: string, label: string, param: string): void {
  const id = onlyTagged(workflow, tag, label);
  const options = comboOptions(workflow, id);
  const needle = wanted.trim().toLowerCase();
  const exact = options.findIndex((option) => option.toLowerCase() === needle);
  const named = options.findIndex((option) => option.replace(/\s*\(.*\)\s*$/, '').toLowerCase() === needle);
  const starts = options.flatMap((option, index) => (option.toLowerCase().startsWith(needle) ? [index] : []));
  const index = exact >= 0 ? exact : named >= 0 ? named : starts.length === 1 ? starts[0]! : -1;
  if (needle === '' || index < 0) {
    throw new ConfigError(
      `ComfyUI workflow ${label}: ${param} "${wanted}" ${starts.length > 1 ? 'is ambiguous' : 'is not a choice'}. ` +
        `Choices: ${options.join(' | ')}.`,
    );
  }
  workflow[id]!.inputs.choice = options[index];
  workflow[id]!.inputs.index = index;
}

function setInput(workflow: ComfyWorkflow, tag: string, input: string, value: unknown, label: string): void {
  const id = onlyTagged(workflow, tag, label);
  if (!(input in workflow[id]!.inputs)) {
    throw new ConfigError(`ComfyUI workflow ${label}: the node titled ${tag} has no input "${input}".`);
  }
  workflow[id]!.inputs[input] = value;
}

/** What the caller works out with the shared helpers: the ResolutionSelector aspect for the output size. */
interface H3MaxContext {
  label: string;
  /** ResolutionSelector aspect for the output size, when the item has one. */
  aspect?: string;
}

/**
 * Fill the Max graph for one request: the mode of the operation, the loaders it reads (all others removed), the
 * prompt, length, seed, size and the catalog's speed, upscale and sound pass.
 */
export function buildH3MaxPrompt(
  workflow: ComfyWorkflow,
  input: ProviderInput,
  operation: Operation,
  uploads: ComfyUploads,
  { label, aspect }: H3MaxContext,
): ComfyWorkflow {
  const params = input.params ?? {};
  const unknown = Object.keys(params).filter((key) => !H3_MAX_PARAMS.has(key));
  if (unknown.length > 0) {
    const foreign = unknown.filter((key) => FOREIGN_H3_PARAMS.has(key));
    throw new ConfigError(
      `Unknown ComfyUI params for ${input.model}: ${unknown.join(', ')}. Allowed: ${[...H3_MAX_PARAMS].join(', ')}.` +
        (foreign.length > 0 ? ' The Max graph sets steps and LoRA through params.speed.' : ''),
    );
  }
  const guideFrames = input.guideFrames;
  const extend = input.extendVideo !== undefined;
  const ripple = operation === 'rippleVideo';
  const lipSync = operation === 'lipSync';
  if (ripple && (guideFrames || extend || input.control)) {
    throw new ConfigError(`ComfyUI workflow ${label}: a Ripple takes no guide frames, clip to continue or control video.`);
  }
  if (lipSync && (guideFrames || extend || input.control)) {
    throw new ConfigError(`ComfyUI workflow ${label}: a lip-sync clip takes no guide frames, clip to continue or control video.`);
  }
  if (guideFrames) {
    checkGuideFrames(guideFrames);
    if (extend) throw new ConfigError(`ComfyUI workflow ${label}: guide frames take no clip to continue.`);
    if (input.control) throw new ConfigError(`ComfyUI workflow ${label}: guide frames take no control video.`);
    // The start frame of an image-to-video item is <Picture 1>; other operations have inputs Multiframe would drop.
    if (operation !== 'imageToVideo') {
      throw new ConfigError(`ComfyUI workflow ${label} takes guide frames only with imageToVideo.`);
    }
  }
  if (extend) {
    if (input.control) throw new ConfigError(`ComfyUI workflow ${label}: a clip to continue takes no control video.`);
    // Extend reads neither an end frame nor references; the continued clip replaces a start frame.
    if (operation !== 'textToVideo' && operation !== 'imageToVideo') {
      throw new ConfigError(`ComfyUI workflow ${label} continues a clip only with textToVideo or imageToVideo.`);
    }
  }
  const mode = input.control
    ? H3_MAX_CONTROL_MODE
    : guideFrames
      ? H3_MAX_GUIDES_MODE
      : extend
        ? H3_MAX_EXTEND_MODE
        : H3_MAX_MODES[operation];
  if (!mode) {
    throw new ConfigError(
      `ComfyUI workflow ${label} runs ${H3_MAX_OPERATIONS.join(', ')}, but the batch item asks for ${operation}.`,
    );
  }
  if (input.control) {
    if (operation !== 'textToVideo' && operation !== 'referenceToVideo') {
      throw new ConfigError(`ComfyUI workflow ${label} takes a control video only with textToVideo or referenceToVideo.`);
    }
    if (input.control.type !== 'pose') feedControlVideo(workflow, label);
    const strength = input.control.strength;
    if (typeof strength !== 'number' || !Number.isFinite(strength) || strength < 0 || strength > 1.5) {
      throw new ConfigError('The control strength must be a number from 0 to 1.5.');
    }
    setInput(workflow, H3_MAX_TAGS.controlStrength, 'strength', strength, label);
  }
  setCombo(workflow, H3_MAX_TAGS.mode, mode, label, 'mode');

  // Ripple runs the graph's own edit prompt; the change is in the edited frame.
  if (!ripple && (!input.prompt || input.prompt.trim() === '')) throw new ConfigError(`ComfyUI workflow ${label} needs a prompt.`);
  if (input.prompt) setInput(workflow, H3_MAX_TAGS.prompt, 'value', input.prompt, label);
  if (input.durationSeconds === undefined) {
    throw new ConfigError(`ComfyUI workflow ${label} needs durationSeconds; it would fall back to the template's length.`);
  }
  if (!Number.isFinite(input.durationSeconds) || input.durationSeconds <= 0) {
    throw new ValidationError(`A MiniMax H3 clip needs a positive duration, got ${input.durationSeconds}.`);
  }
  // The graph rounds the length up to 17n+5 frames at 24 fps itself.
  setInput(workflow, H3_MAX_TAGS.duration, 'value', input.durationSeconds, label);
  setInput(workflow, H3_MAX_TAGS.seed, 'noise_seed', input.seed, label);
  if (aspect) setInput(workflow, H3_MAX_TAGS.aspect, 'aspect_ratio', aspect, label);
  if (params.megapixels !== undefined) {
    const megapixels = Number(params.megapixels);
    if (!Number.isFinite(megapixels) || megapixels <= 0) {
      throw new ConfigError(`ComfyUI param megapixels must be a positive number, got ${String(params.megapixels)}.`);
    }
    setInput(workflow, H3_MAX_TAGS.aspect, 'megapixels', megapixels, label);
    setInput(workflow, H3_MAX_TAGS.megapixels, 'megapixels', megapixels, label);
  }
  for (const [param, tag] of [
    ['speed', H3_MAX_TAGS.speed],
    ['upscale', H3_MAX_TAGS.upscale],
  ] as const) {
    if (params[param] === undefined) continue;
    if (typeof params[param] !== 'string') throw new ConfigError(`ComfyUI param ${param} must be a choice of the graph.`);
    setCombo(workflow, tag, params[param], label, param);
  }
  const upscaleId = tagged(workflow, H3_MAX_TAGS.upscale)[0];
  const upscale = upscaleId === undefined ? undefined : workflow[upscaleId]!.inputs.choice;
  if (typeof upscale === 'string' && /^steppe 2x on top\b/i.test(upscale)) {
    // v1.3.1 scales the 2x frames back to the Megapixels size (node "2x frames -> your Megapixels size"): a bench gave
    // 1920x1088 at 2.0 MP, the size Off gives, at the cost of the upscale.
    throw new ConfigError(
      `ComfyUI workflow ${label}: upscale "Steppe 2x on top" gives no more resolution than "Off" in this graph ` +
        '(its 2x frames are scaled back to the Megapixels size) and only costs time. Pick "Off" at the size you want.',
    );
  }
  if (params.better_sound !== undefined) {
    if (typeof params.better_sound !== 'boolean') throw new ConfigError('ComfyUI param better_sound must be true or false.');
    setInput(workflow, H3_MAX_TAGS.betterSound, 'value', params.better_sound, label);
  }
  const weights = parseH3Weights(params.weights, 'ComfyUI param weights');
  if (weights) applyH3Weights(workflow, weights, label);

  // The loaders the mode reads; every other loader goes, so no example file is checked or read.
  const startId = onlyTagged(workflow, H3_MAX_TAGS.startImage, label);
  const endId = onlyTagged(workflow, H3_MAX_TAGS.endImage, label);
  // One Video loader serves ControlNet and Extend.
  const videoId = onlyTagged(workflow, extend ? H3_MAX_TAGS.extendVideo : H3_MAX_TAGS.controlVideo, label);
  const takesStart =
    !input.control && !guideFrames && !extend && (operation === 'imageToVideo' || operation === 'firstLastFrameToVideo');
  const takesEnd = !input.control && operation === 'firstLastFrameToVideo';
  let references = operation === 'referenceToVideo' || lipSync ? (uploads.indexedReferences ?? []) : [];
  if (lipSync && references.length === 0) throw new ConfigError(`ComfyUI workflow ${label} needs the keyframe as the first reference of a lip-sync clip.`);
  if (guideFrames) {
    // Multiframe runs the reference model: the start frame is <Picture 1>, guide frame n <Picture n+1>.
    if (!uploads.start) throw new ConfigError(`ComfyUI workflow ${label} needs a start frame for guide frames.`);
    references = [uploads.start, ...(uploads.guides ?? [])];
  }
  if (takesStart) {
    if (!uploads.start) throw new ConfigError(`ComfyUI workflow ${label} needs a start frame for ${operation}.`);
    workflow[startId]!.inputs.image = uploads.start;
  } else removeLoader(workflow, startId);
  if (takesEnd) {
    if (!uploads.end) throw new ConfigError(`ComfyUI workflow ${label} needs an end frame for ${operation}.`);
    workflow[endId]!.inputs.image = uploads.end;
  } else removeLoader(workflow, endId);
  if (input.control) {
    if (!uploads.control) throw new ConfigError(`ComfyUI workflow ${label} needs the control video.`);
    workflow[videoId]!.inputs.file = uploads.control;
  } else if (extend) {
    if (!uploads.extend) throw new ConfigError(`ComfyUI workflow ${label} needs the clip to continue.`);
    workflow[videoId]!.inputs.file = uploads.extend;
    setInput(workflow, H3_MAX_TAGS.extendSound, 'value', true, label);
  } else removeLoader(workflow, videoId);
  setReferences(workflow, references, params, input, label, lipSync);
  if (lipSync) addVocal(workflow, input, uploads, label);
  if (guideFrames) setGuides(workflow, guideFrames, uploads.guides ?? [], label);
  else for (const id of guideLoaders(workflow).values()) removeLoader(workflow, id);
  if (ripple) addRipple(workflow, input, uploads, label);

  // The nodes the control video, the guide frames or the clip to continue fill; node_inputs cannot change them.
  const filled = new Set<string>();
  const fill = (tag: string) => tagged(workflow, tag).forEach((id) => filled.add(id));
  if (input.control) [H3_MAX_TAGS.controlStrength, H3_MAX_TAGS.controlVideo].forEach(fill);
  if (extend) [H3_MAX_TAGS.extendVideo, H3_MAX_TAGS.extendSound].forEach(fill);
  if (lipSync) [H3_MAX_TAGS.guider, H3_MAX_TAGS.audio, H3_MAX_TAGS.audioStart].forEach(fill);
  if (ripple) {
    for (const tag of [
      H3_MAX_TAGS.rippleIn,
      H3_MAX_TAGS.rippleFrames,
      H3_MAX_TAGS.rippleSound,
      H3_MAX_TAGS.rippleApply,
      H3_MAX_TAGS.rippleClip,
      H3_MAX_TAGS.rippleEdit,
    ]) fill(tag);
  }
  if (guideFrames) {
    for (let index = 0; index < references.length; index += 1) fill(`cs_ref_${index}`);
    for (let index = 0; index < guideFrames.length; index += 1) [`cs_guide_${index}`, `cs_guide_at_${index}`].forEach(fill);
  }

  const nodeInputs = params.node_inputs;
  if (nodeInputs !== undefined) {
    if (!nodeInputs || typeof nodeInputs !== 'object' || Array.isArray(nodeInputs)) {
      throw new ConfigError('ComfyUI param node_inputs must map "<cs: tag>.<input>" to a value.');
    }
    for (const [key, value] of Object.entries(nodeInputs)) {
      const match = /^(cs[:_][a-z0-9_]+)\.(.+)$/i.exec(key);
      if (!match) {
        throw new ConfigError(
          `ComfyUI workflow ${label}: node_inputs "${key}" must address a cs: tag. Models, sampler and LoRAs of the ` +
            'Max graph follow params.speed and params.upscale.',
        );
      }
      const tag = match[1]!.replace(/^cs:/, 'cs_');
      if (tagged(workflow, tag).some((id) => filled.has(id))) {
        throw new ConfigError(
          `ComfyUI workflow ${label}: node_inputs "${key}" cannot change the control video, the guide frames, the ` +
            'clip to continue, the Ripple or the vocal.',
        );
      }
      if (tag === H3_MAX_TAGS.mode) {
        throw new ConfigError(`ComfyUI workflow ${label}: node_inputs "${key}" cannot change the mode; the operation sets it.`);
      }
      // The graph reads a combo's index, not its choice: speed and upscale go through their checked params.
      if (tag === H3_MAX_TAGS.speed || tag === H3_MAX_TAGS.upscale) {
        const param = tag === H3_MAX_TAGS.speed ? 'speed' : 'upscale';
        throw new ConfigError(`ComfyUI workflow ${label}: node_inputs "${key}" cannot set the ${param}; set params.${param}.`);
      }
      setInput(workflow, tag, match[2]!, value, label);
    }
  }
  return workflow;
}

/**
 * A control video that is the control itself (a depth video): the graph's ControlNet mode draws a pose from its
 * video (RT-DETR, SDPose), so the Fun ControlNet reads the video's frames instead and the pose nodes go, with their
 * model loaders. The Fun ControlNet Union patch takes depth as it takes a drawn pose.
 */
function feedControlVideo(workflow: ComfyWorkflow, label: string): void {
  const apply = onlyTagged(workflow, H3_MAX_TAGS.controlStrength, label);
  const drawn = workflow[apply]!.inputs.control_video;
  const draw = isLink(drawn) ? drawn[0] : undefined;
  const keypoints = draw === undefined ? undefined : workflow[draw]?.inputs.keypoints;
  const extractor = isLink(keypoints) ? keypoints[0] : undefined;
  const frames = extractor === undefined ? undefined : workflow[extractor]?.inputs.image;
  if (draw === undefined || extractor === undefined || !isLink(frames)) {
    throw new ConfigError(
      `ComfyUI workflow ${label}: cs:control_strength must read its control video from the pose the graph draws ` +
        '(SDPose Draw Keypoints of an SDPose Keypoint Extractor over the video frames).',
    );
  }
  workflow[apply]!.inputs.control_video = frames;
  // The pose nodes and what only they read: the detector, the two models and their file names.
  const unused = [draw];
  while (unused.length > 0) {
    const id = unused.pop()!;
    const node = workflow[id];
    if (!node || consumers(workflow, id).length > 0) continue;
    delete workflow[id];
    for (const value of Object.values(node.inputs)) {
      if (isLink(value) && value[0] !== frames[0]) unused.push(value[0]);
    }
  }
}

/**
 * Anchor the vocal of a lip-sync clip as the soundtrack from frame 0 (ADR 0027): a `MiniMaxH3AddGuide` with the cut
 * vocal between the R2V conditioning and the picture pass's guider (`cs:guider`), so the face is generated to the
 * given voice. The vocal never goes to `ref_audios`: as a reference it only steers the voice's sound.
 */
function addVocal(workflow: ComfyWorkflow, input: ProviderInput, uploads: ComfyUploads, label: string): void {
  if (!uploads.audio) throw new ConfigError(`ComfyUI workflow ${label} needs "audio": the vocal that drives the lip-sync.`);
  const start = input.audioStartSeconds ?? 0;
  if (!Number.isFinite(start) || start < 0) throw new ConfigError('audioStartSeconds must be 0 or more.');
  const guider = onlyTagged(workflow, H3_MAX_TAGS.guider, label);
  const conditioning = workflow[guider]!.inputs.conditioning;
  const sampler = consumers(workflow, guider).find(([, name]) => name === 'guider')?.[0];
  const latent = sampler === undefined ? undefined : workflow[sampler]!.inputs.latent_image;
  const pass = consumers(workflow, onlyTagged(workflow, H3_MAX_TAGS.firstReference, label)).find(([, name]) =>
    /^ref_images\.ref_image_0$/.test(name),
  )?.[0];
  const audioVae = pass === undefined ? undefined : workflow[pass]!.inputs.audio_vae;
  if (!isLink(conditioning) || !isLink(latent) || !isLink(audioVae)) {
    throw new ConfigError(
      `ComfyUI workflow ${label}: cs:guider must be the BasicGuider of the picture pass, with a sampler that reads ` +
        'its latent, and the Ref2VA pass must load the audio VAE.',
    );
  }
  workflow.lipsync_audio = {
    class_type: 'LoadAudio',
    inputs: { audio: uploads.audio },
    _meta: { title: 'Vocal cs:audio' },
  };
  workflow.lipsync_trim = {
    class_type: 'TrimAudioDuration',
    inputs: { audio: ['lipsync_audio', 0], start_index: start, duration: input.durationSeconds },
    _meta: { title: 'The line of the vocal cs:audio_start' },
  };
  workflow.lipsync_guide = {
    class_type: 'MiniMaxH3AddGuide',
    inputs: {
      positive: conditioning,
      latent,
      frame_idx: 0,
      audio_vae: audioVae,
      audio: ['lipsync_trim', 0],
    },
    _meta: { title: 'Anchor vocal (frame 0)' },
  };
  workflow[guider]!.inputs.conditioning = ['lipsync_guide', 0];
}

/**
 * Add the Ripple Clip (ComfyUI-WepeNerd's `WN_RippleClip`) for the uploaded clip, with one marker at the edited
 * frame, load the edited frame on `WN_RippleApply`'s first anchor, and feed the Ripple Clip's `ripple`,
 * `frames_to_edit` and `audio` outputs to the graph's Ripple switches (the ST-240 spike's wiring). The window is the
 * whole clip; its length is `durationSeconds`, which the graph snaps to 17n+5 frames.
 */
function addRipple(workflow: ComfyWorkflow, input: ProviderInput, uploads: ComfyUploads, label: string): void {
  const at = input.rippleAtSeconds;
  if (at === undefined || !Number.isFinite(at) || at < 0) {
    throw new ValidationError(`A Ripple needs the edited frame's second, 0 or more, got ${String(at)}.`);
  }
  if (!uploads.ripple || !uploads.edited) throw new ConfigError(`ComfyUI workflow ${label} needs the clip and the edited frame.`);
  // The catalog's video_ripple entry sets the size; the Ripple Clip node sizes the frames itself.
  const megapixels = Number(input.params?.megapixels);
  if (!Number.isFinite(megapixels) || megapixels <= 0) {
    throw new ConfigError(`ComfyUI workflow ${label}: a Ripple needs params.megapixels, the size it edits at.`);
  }
  workflow.ripple_clip = {
    class_type: 'WN_RippleClip',
    inputs: {
      video: uploads.ripple,
      duration: input.durationSeconds,
      megapixels,
      window_start: 0,
      markers: JSON.stringify([{ id: 1, frame: h3FrameAt(at), edited: '', edited_at: null }]),
      crop: '',
      allow_upscale: false,
      resize_method: 'lanczos',
      output_width: 0,
      output_height: 0,
    },
    _meta: { title: 'Ripple Clip cs:ripple_clip' },
  };
  workflow.ripple_edit = {
    class_type: 'LoadImage',
    inputs: { image: uploads.edited },
    _meta: { title: 'Edited frame cs:ripple_edit' },
  };
  workflow[onlyTagged(workflow, H3_MAX_TAGS.rippleIn, label)]!.inputs.on_true = ['ripple_clip', 1];
  workflow[onlyTagged(workflow, H3_MAX_TAGS.rippleFrames, label)]!.inputs.on_true = ['ripple_clip', 0];
  workflow[onlyTagged(workflow, H3_MAX_TAGS.rippleSound, label)]!.inputs.on_true = ['ripple_clip', 3];
  workflow[onlyTagged(workflow, H3_MAX_TAGS.rippleApply, label)]!.inputs.edited_anchor_1 = ['ripple_edit', 0];
}

/** The loaders of an indexed tag, `cs:<name>_0`, `cs:<name>_1`, …, by their index. */
function indexedLoaders(workflow: ComfyWorkflow, name: string): Map<number, string> {
  const pattern = new RegExp(`^cs_${name}_(\\d+)$`);
  const found = new Map<number, string>();
  for (const [id, node] of Object.entries(workflow)) {
    for (const tag of tagsOf(node._meta?.title)) {
      const match = pattern.exec(tag);
      if (match) found.set(Number(match[1]), id);
    }
  }
  return found;
}

/** The Guide frame loaders `cs:guide_0` … of the graph. */
function guideLoaders(workflow: ComfyWorkflow): Map<number, string> {
  return indexedLoaders(workflow, 'guide');
}

function checkGuideFrames(guideFrames: ProviderGuideFrame[]): void {
  if (guideFrames.length < 1 || guideFrames.length > H3_MAX_GUIDE_FRAMES) {
    throw new ValidationError(`A MiniMax H3 clip takes one to ${H3_MAX_GUIDE_FRAMES} guide frames, got ${guideFrames.length}.`);
  }
  for (const { atSeconds } of guideFrames) {
    // A negative frame index would anchor the picture from the clip's end.
    if (!Number.isFinite(atSeconds) || atSeconds < 0) {
      throw new ValidationError(`A guide frame needs a second of 0 or more, got ${atSeconds}.`);
    }
  }
}

/**
 * Wire Multiframe's guides. Guide frame loader `cs:guide_<n>` feeds one `MiniMaxH3AddGuide` per pass, chained in
 * order; its second is `cs:guide_at_<n>`. Guides beyond the clip's guide frames leave the chain with their loader,
 * and each chain gets one more guide in front that anchors the start frame (`cs:ref_0`) at frame 0.
 */
function setGuides(
  workflow: ComfyWorkflow,
  guideFrames: ProviderGuideFrame[],
  images: string[],
  label: string,
): void {
  const startId = onlyTagged(workflow, 'cs_ref_0', label);
  let heads: string[] = [];
  for (let index = 0; index < H3_MAX_GUIDE_FRAMES; index += 1) {
    const loader = onlyTagged(workflow, `cs_guide_${index}`, label);
    const time = `cs_guide_at_${index}`;
    onlyTagged(workflow, time, label);
    const guides = consumers(workflow, loader)
      .filter(([id, name]) => name === 'image' && workflow[id]!.class_type === 'MiniMaxH3AddGuide')
      .map(([id]) => id);
    if (guides.length === 0) {
      throw new ConfigError(`ComfyUI workflow ${label}: cs:guide_${index} must feed the image of its MiniMaxH3AddGuide nodes.`);
    }
    if (index === 0) heads = guides;
    const frame = guideFrames[index];
    if (frame) {
      workflow[loader]!.inputs.image = images[index];
      setInput(workflow, time, 'value', frame.atSeconds, label);
      continue;
    }
    for (const guide of guides) {
      const previous = workflow[guide]!.inputs.positive;
      for (const [user, name] of consumers(workflow, guide)) workflow[user]!.inputs[name] = previous;
      delete workflow[guide];
    }
    removeLoader(workflow, loader);
  }
  for (const head of heads) {
    const node = workflow[head]!;
    const id = `${head}_start`;
    workflow[id] = {
      class_type: node.class_type,
      inputs: { ...node.inputs, frame_idx: 0, image: [startId, 0] },
      _meta: { title: 'Start frame at frame 0' },
    };
    node.inputs.positive = [id, 0];
  }
}

/**
 * Wire the uploaded references into `cs:ref_0`, `cs:ref_1`, …: the graph feeds Reference 1 and 2 into both of its
 * Ref2VA passes, so every further reference is a copy linked to the next `ref_images.ref_image_<n>` of each pass.
 * With no references (every mode but R2V and Multiframe) the reference loaders go.
 */
function setReferences(
  workflow: ComfyWorkflow,
  images: string[],
  params: Record<string, unknown>,
  input: ProviderInput,
  label: string,
  lipSync = false,
): void {
  const slots = indexedLoaders(workflow, 'ref');
  const first = slots.get(0);
  if (first === undefined) throw new ConfigError(`ComfyUI workflow ${label} has no node titled cs:ref_0.`);
  if (images.length > 0) {
    if (input.audio && !lipSync) {
      throw new ConfigError(
        `ComfyUI workflow ${label} takes audio only for lip-sync, where the vocal is anchored from frame 0: as a ` +
          "reference a voice steers only the sound and the subject's identity drifts (ADR 0027). Describe the sound " +
          'in the soundscape, or make the item a lipSync item.',
      );
    }
    const max = params.max_references === undefined ? REF2VA_LIMITS.defaultImages : Number(params.max_references);
    if (!Number.isInteger(max) || max < 1 || max > REF2VA_LIMITS.images) {
      throw new ConfigError(`ComfyUI param max_references must be an integer from 1 to ${REF2VA_LIMITS.images}.`);
    }
    if (images.length > max) {
      throw new ConfigError(
        `The item has ${images.length} reference images; ${label} takes ${max} by default. ` +
          `Merge references, or raise params.max_references (hard limit ${REF2VA_LIMITS.images}).`,
      );
    }
  }
  const passes = consumers(workflow, first).filter(([, name]) => /^ref_images\.ref_image_0$/.test(name));
  if (passes.length === 0) {
    throw new ConfigError(`ComfyUI workflow ${label}: cs:ref_0 must feed ref_images.ref_image_0 of its Ref2VA passes.`);
  }
  for (const [index, id] of slots) {
    if (index < images.length) workflow[id]!.inputs.image = images[index];
    else removeLoader(workflow, id);
  }
  const template = workflow[first];
  for (let index = slots.size; index < images.length; index += 1) {
    let id = `ref_${index}`;
    while (workflow[id]) id = `${id}_`;
    workflow[id] = {
      class_type: template?.class_type ?? 'LoadImage',
      inputs: { image: images[index] },
      _meta: { title: `cs:ref_${index}` },
    };
    for (const [pass] of passes) workflow[pass]!.inputs[`ref_images.ref_image_${index}`] = [id, 0];
  }
}
