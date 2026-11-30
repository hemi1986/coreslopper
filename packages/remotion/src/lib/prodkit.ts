import { DEFAULT_FRAME_HOLD, resolveColorToken, resolvePropAnchor } from '@coreslopper/core/browser';
import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import type { CSSProperties } from 'react';
import { random } from 'remotion';

/**
 * Pure helpers of the prod kit (`src/prodkit/`): tracked boxes on the 16:9 source and their place in a cropped
 * format, per-format overlay props, the frame hold of a shot on twos, the line boil's jitter, and the kit's palette
 * and fonts. Every value is a function of its arguments and the frame.
 */

export type Rec = Record<string, unknown>;
export const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);
export const rec = (value: unknown): Rec => (isRec(value) ? value : {});
export const numOr = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
export const strOr = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);
export const strArr = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
export const easeOut = (value: number): number => 1 - Math.pow(1 - clamp01(value), 3);
export const easeOutBack = (value: number): number => {
  const t = clamp01(value);
  const c = 1.7;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

export type World = 'real' | 'skin';
/** The look of a shot: `motion.props.world: skin` (ink on skin), else `real` (neon and stencil). */
export const worldOf = (shot: { motion?: { props?: Rec } } | undefined): World => (shot?.motion?.props?.world === 'skin' ? 'skin' : 'real');

/** Scale unit: 1 at 1080 px on the short side. */
export const unit = (width: number, height: number): number => Math.min(width, height) / 1080;

/** Hex colour with alpha (0..1). */
export function alpha(hex: string, value: number): string {
  const a = Math.round(clamp01(value) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex.slice(0, 7)}${a}`;
}

/** Mix two #rrggbb colours (k = share of b). */
export function mix(a: string, b: string, k: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i]! - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

/** A style token (role or palette key) as a colour, else the fallback role, else a hard colour. */
export function color(style: StyleBible, token: string | undefined, fallbackRole: string, hard = '#ffffff'): string {
  return resolveColorToken(style, token, style.palette[fallbackRole] ?? hard);
}

/** The frame a drawing or a source frame is held on: on twos (or `hold` frames). */
export const heldFrame = (frame: number, hold = DEFAULT_FRAME_HOLD): number => frame - (frame % Math.max(1, Math.round(hold)));

/**
 * The frame hold of a media shot: `motion.props.frameHold` (default 2) when the shot sets `onTwos: true`, else 1
 * (every frame its own).
 */
export function frameHoldOf(shot: { motion?: { props?: Rec } } | undefined): number {
  const props = shot?.motion?.props ?? {};
  if (props.onTwos !== true) return 1;
  return Math.max(2, Math.round(numOr(props.frameHold, DEFAULT_FRAME_HOLD)));
}

/** Song seconds of a prop anchor (`start`, `end`, seconds into the shot, or a timing anchor), else the fallback. */
export function anchorSeconds(value: unknown, shot: Pick<ResolvedShot, 'startSeconds' | 'endSeconds'>, timing: Timing, fallback: number): number {
  return resolvePropAnchor(value, timing, shot) ?? fallback;
}

/** A small jitter per drawing (px): four drawings cycled on twos, the hand that never draws the same line twice. */
export function jitter(seed: string, frame: number, amount: number): { x: number; y: number; r: number } {
  const drawing = Math.floor(frame / 2) % 4;
  const base = `${seed}:${drawing}`;
  return { x: (random(`${base}:x`) - 0.5) * 2 * amount, y: (random(`${base}:y`) - 0.5) * 2 * amount, r: (random(`${base}:r`) - 0.5) * 0.8 };
}

export type Box = { t: number; x: number; y: number; w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** Boxes of a tracked element: `box: {x, y, w, h}` or `boxes: [{t, x, y, w, h}]`, sorted by t; else the fallback. */
export function boxesOf(spec: Rec, fallback: Omit<Box, 't'>): Box[] {
  const list = Array.isArray(spec.boxes) ? spec.boxes.filter(isRec) : isRec(spec.box) ? [spec.box] : [];
  const boxes = list.map((b) => ({ t: numOr(b.t, 0), x: numOr(b.x, fallback.x), y: numOr(b.y, fallback.y), w: numOr(b.w, fallback.w), h: numOr(b.h, fallback.h) }));
  return (boxes.length > 0 ? boxes : [{ t: 0, ...fallback }]).sort((a, b) => a.t - b.t);
}

/** The box of a track at `t` seconds into the shot: linear between keys, held before the first and after the last. */
export function boxAt(boxes: Box[], t: number): Box {
  if (t <= boxes[0]!.t) return boxes[0]!;
  for (let i = 1; i < boxes.length; i += 1) {
    const a = boxes[i - 1]!;
    const b = boxes[i]!;
    if (t <= b.t) {
      const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
      return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k };
    }
  }
  return boxes[boxes.length - 1]!;
}

/**
 * A 16:9 source box in this format's pixels. The media is cover-cropped around the shot's focus point (MediaLayer's
 * object position), so in 9:16 and 1:1 the box follows the picture; the 16:9 master is not cropped.
 */
export function boxToFrame(box: Omit<Box, 't'>, focus: { x?: number; y?: number } | undefined, width: number, height: number): Rect {
  const src = 16 / 9;
  const out = width / height;
  let W = width;
  let H = height;
  if (out < src) W = height * src;
  else H = width / src;
  const cropped = out < 1.7;
  const ox = (width - W) * (cropped ? clamp01(numOr(focus?.x, 0.5)) : 0.5);
  const oy = (height - H) * (cropped ? clamp01(numOr(focus?.y, 0.5)) : 0.5);
  return { x: ox + box.x * W, y: oy + box.y * H, w: box.w * W, h: box.h * H };
}

/** The format id of a frame size: the closest of 16x9, 9x16, 1x1, 4x5 (a half-size preview keeps its format). */
export function formatIdOf(width: number, height: number): string {
  const ratio = width / height;
  const ids: [string, number][] = [
    ['16x9', 16 / 9],
    ['9x16', 9 / 16],
    ['1x1', 1],
    ['4x5', 4 / 5],
  ];
  return ids.reduce((best, cur) => (Math.abs(cur[1] - ratio) < Math.abs(best[1] - ratio) ? cur : best))[0];
}

/**
 * Overlay props for this format: `formats: { '9x16': {...}, '1x1': {...} }` replaces those keys (box, boxes, size,
 * ...) in that format only; every other format, the master included, keeps the plain props. A format's `box` or
 * `boxes` replaces the other one too, so the two never mix.
 */
export function forFormat(props: Rec, width: number, height: number): Rec {
  const formats = isRec(props.formats) ? props.formats : undefined;
  if (!formats) return props;
  const override = formats[formatIdOf(width, height)];
  if (!isRec(override)) return props;
  const merged: Rec = { ...props, ...override };
  if ('box' in override && !('boxes' in override)) delete merged.boxes;
  if ('boxes' in override && !('box' in override)) delete merged.box;
  return merged;
}

export interface ProdPalette {
  black: string;
  surface: string;
  magenta: string;
  cyan: string;
  warmRed: string;
  violet: string;
  violetInk: string;
  paper: string;
  ink: string;
  pencil: string;
  skin: string;
  gloss: string;
  red: string;
  white: string;
}

/**
 * The kit's colours: optional palette keys of the style bible (`studio_black`, `neon_magenta`, `stencil_violet`,
 * `ink_black`, `beetle_red`, ...), each falling back to a palette role, then to a fixed colour.
 */
export function prodPalette(style: StyleBible): ProdPalette {
  const ink = color(style, 'ink_black', 'background', '#0b0a0a');
  const violet = color(style, 'stencil_violet', 'muted', '#8f7ae6');
  return {
    black: color(style, 'studio_black', 'background', '#07060a'),
    surface: color(style, 'studio_surface', 'surface', '#16121c'),
    magenta: color(style, 'neon_magenta', 'primary', '#ff2bd6'),
    cyan: color(style, 'neon_cyan', 'secondary', '#21e6ff'),
    warmRed: color(style, 'neon_warm_red', 'primary', '#ff4a2e'),
    violet,
    violetInk: mix(violet, ink, 0.38),
    paper: color(style, 'stencil_paper', 'text', '#ece6ff'),
    ink,
    pencil: color(style, 'pencil_grey', 'muted', '#5a5654'),
    skin: color(style, 'skin_light', 'surface', '#e8b9a0'),
    gloss: color(style, 'vaseline_gloss', 'text', '#fff4ea'),
    red: color(style, 'beetle_red', 'accent', '#e3121b'),
    white: color(style, 'paper_white', 'text', '#f7f3ee'),
  };
}

/** The kit's lettering: typography keys `lyric` and `sign` (falling back to `display`), `mono`, `body`. */
export function prodFonts(style: StyleBible): { lyric: CSSProperties; sign: CSSProperties; mono: CSSProperties; body: CSSProperties } {
  const f = (role: string, fallback = 'body'): CSSProperties => {
    const entry = style.typography[role] ?? style.typography[fallback] ?? style.typography.body;
    const spacing = (entry as { letterSpacing?: number } | undefined)?.letterSpacing;
    return {
      fontFamily: `'${entry?.family ?? 'Space Grotesk'}', sans-serif`,
      fontWeight: entry?.weight ?? 500,
      letterSpacing: spacing ? `${spacing}em` : undefined,
    };
  };
  return { lyric: f('lyric', 'display'), sign: f('sign', 'display'), mono: f('mono'), body: f('body') };
}

/** Text without parenthesized backing words. */
export const stripParens = (text: string): string => text.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
