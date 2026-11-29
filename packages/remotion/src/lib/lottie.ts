import { barSeconds, type LottieProps, type MotionPosition } from '@coreslopper/core/browser';

/** The fields of a Lottie animation the layer reads: frame rate, first and last frame, size. */
export interface LottieClock {
  fr: number;
  ip?: number;
  op: number;
  w: number;
  h: number;
}

/**
 * The Lottie frame to show at a frame of the shot: a pure function of the frame. `free` plays at the animation's own
 * frame rate times `playbackRate`; `beat` stretches one cycle to one bar at the song's tempo. A looping animation
 * wraps, any other one holds its last frame.
 */
export function lottieFrameAt(options: {
  frame: number;
  fps: number;
  data: LottieClock;
  loop: boolean;
  playbackRate: number;
  sync: LottieProps['sync'];
  bpm?: number | undefined;
}): number {
  const { frame, fps, data, loop } = options;
  const total = Math.max(1, data.op - (data.ip ?? 0));
  const rate =
    options.sync === 'beat' && options.bpm ? total / (barSeconds(options.bpm) * fps) : (options.playbackRate * data.fr) / fps;
  const raw = Math.max(0, frame) * rate;
  const at = loop ? raw % total : Math.min(raw, total - 1);
  // validate bounds the clock's inputs; a value it never saw must still not reach <Freeze> as NaN.
  return Number.isFinite(at) ? at : 0;
}

/** Where a box of `boxWidth` × `boxHeight` sits in the frame: centred, at the top or bottom edge, or centred on `[x, y]`. */
export function placeBox(
  position: MotionPosition,
  boxWidth: number,
  boxHeight: number,
  width: number,
  height: number,
): { left: number; top: number } {
  if (Array.isArray(position)) return { left: position[0] * width - boxWidth / 2, top: position[1] * height - boxHeight / 2 };
  const left = (width - boxWidth) / 2;
  if (position === 'top') return { left, top: 0 };
  if (position === 'bottom') return { left, top: height - boxHeight };
  return { left, top: (height - boxHeight) / 2 };
}

/** The box a Lottie animation fills: `contain` fits it inside the frame, `cover` fills the frame; `scale` multiplies. */
export function lottieBox(
  data: Pick<LottieClock, 'w' | 'h'>,
  props: Pick<LottieProps, 'fit' | 'scale' | 'position'>,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } {
  const w = Math.max(1, data.w);
  const h = Math.max(1, data.h);
  const fit = props.fit === 'cover' ? Math.max(width / w, height / h) : Math.min(width / w, height / h);
  const boxWidth = w * fit * props.scale;
  const boxHeight = h * fit * props.scale;
  return { ...placeBox(props.position, boxWidth, boxHeight, width, height), width: boxWidth, height: boxHeight };
}

function rgbOf(hex: string): [number, number, number] | undefined {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex.trim());
  if (!match) return undefined;
  const digits = match[1]!.length === 3 ? [...match[1]!].map((digit) => digit + digit).join('') : match[1]!;
  return [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16) / 255) as [number, number, number];
}

/** A Lottie colour value `[r, g, b, a?]` with its rgb replaced and its alpha kept. */
function recolour(value: unknown, rgb: [number, number, number]): unknown {
  if (!Array.isArray(value) || value.length < 3 || !value.slice(0, 3).every((part) => typeof part === 'number')) return value;
  return [...rgb, ...value.slice(3)];
}

/** A fill's or stroke's colour property `c`: static (`a: 0`, `k: [r, g, b, a]`) or keyframed (`k: [{ s, e }]`). */
function recolourProperty(property: unknown, rgb: [number, number, number]): unknown {
  if (!property || typeof property !== 'object') return property;
  const { k } = property as { k?: unknown };
  if (Array.isArray(k) && k.length > 0 && typeof k[0] === 'object' && k[0] !== null) {
    return {
      ...property,
      k: k.map((frame) => {
        if (!frame || typeof frame !== 'object') return frame;
        const keyframe = { ...(frame as Record<string, unknown>) };
        if ('s' in keyframe) keyframe.s = recolour(keyframe.s, rgb);
        if ('e' in keyframe) keyframe.e = recolour(keyframe.e, rgb);
        return keyframe;
      }),
    };
  }
  return { ...property, k: recolour(k, rgb) };
}

/**
 * A copy of a single-colour Lottie animation in another colour: every solid fill and stroke (`ty: fl`, `ty: st`) takes
 * the tint's rgb and keeps its own opacity. Gradients and images stay as they are; the input is not changed.
 */
export function tintLottie<T>(data: T, hex: string): T {
  const rgb = rgbOf(hex);
  if (!rgb) return data;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    const object = value as Record<string, unknown>;
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(object)) copy[key] = walk(entry);
    if ((object.ty === 'fl' || object.ty === 'st') && 'c' in object) copy.c = recolourProperty(object.c, rgb);
    return copy;
  };
  return walk(data) as T;
}
