/**
 * Prod kit overlays: the words that live inside the picture. Generated images carry no text; these
 * components put it on empty sign tubes, drawn banners, a clipboard, or skin. ShotRenderer draws them
 * above any shot source from `motion.props.overlay`; core's `validateProdkit` checks their props.
 *
 * Shared overlay props (motion.props.overlay[].props):
 *   box: {x, y, w, h} | boxes: [{t, x, y, w, h}]   where the element sits, normalized to the 16:9
 *       source frame, t in seconds into the shot (linear in between: a hand-measured track on the
 *       clip). In 9:16 and 1:1 the box follows the media's cover crop around the shot's focus.
 *   from / at: prop anchors (timing anchor object, `start`, or seconds into the shot).
 *   formats: {'9x16': {...}, '1x1': {...}}   per-format replacements of these props (box, boxes,
 *       size, ...) where the cover crop would cut the element off; the master keeps the plain props.
 *
 * NeonSign        lines: [line 1, line 2]; flickerOn; secondLineAt; noRefundsOut: {at, flicker}
 * BannerText      text | sequence: [{text, from, until, color}]; fill: {from, to} (progress bar,
 *                 "NN %" counts up); inkIn: {seconds}; font: mono; color
 * ConflictMarkers markers: ["<<<<<<<", "=======", ">>>>>>>"]; from
 * DashedNumber    text: "404"; from
 * SpeechBubble    text; from; tip: {x, y} (where the tail points, 16:9 normalized)
 * TicketType      lines: [l12, …] (typed word by word on the word times); size (font, share of the box
 *                 height); pin: bottom (newest row at the bottom, older rows scroll up); previous: [ids] (already
 *                 typed); header
 * InkStamp        text; color (style token); at; slam
 * EndCard         lines: [...]; disclosure; from; compact
 *
 * SKIN overlays boil on twos (BoilFilter + held frame); REAL overlays run at the full frame rate.
 */
import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import type { CSSProperties } from 'react';
import { AbsoluteFill, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { BoilFilter, type OverlayProps } from './common';
import {
  alpha,
  anchorSeconds,
  boxAt,
  boxesOf,
  boxToFrame,
  clamp01,
  color,
  easeOut,
  easeOutBack,
  forFormat,
  heldFrame,
  isRec,
  jitter,
  mix,
  numOr,
  prodFonts,
  prodPalette,
  stripParens,
  strArr,
  strOr,
  unit,
  worldOf,
  type Rec,
} from '../lib/prodkit';

function useShotClock(shot: ResolvedShot) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const skin = worldOf(shot) === 'skin';
  const held = skin ? heldFrame(frame) : frame;
  return { frame, fps, held, skin, t: held / fps, song: shot.startSeconds + held / fps };
}

function placed(props: Rec, shot: ResolvedShot, width: number, height: number, t: number, fallback: { x: number; y: number; w: number; h: number }) {
  return boxToFrame(boxAt(boxesOf(props, fallback), t), shot.focus, width, height);
}

/** Characters needled in from `start` over `seconds` (left to right). */
function needled(text: string, song: number, start: number, seconds: number): { letter: string; r: number }[] {
  const letters = [...text];
  return letters.map((letter, i) => {
    const tc = start + (seconds * i) / Math.max(1, letters.length);
    return { letter, r: clamp01((song - tc) / 0.07) };
  });
}

function Letters({ items, style }: { items: { letter: string; r: number }[]; style?: CSSProperties }) {
  return (
    <span style={style}>
      {items.map((item, i) => (
        <span key={i} style={{ display: 'inline-block', whiteSpace: 'pre', opacity: item.r > 0 ? 1 : 0, clipPath: item.r > 0 && item.r < 1 ? `inset(0 ${((1 - item.r) * 100).toFixed(1)}% 0 0)` : undefined }}>
          {item.letter}
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// NeonSign
// ---------------------------------------------------------------------------------------------

const FLICKER_ON = [0, 1, 0, 0, 1, 1, 0, 1, 0.4, 1, 1, 0, 1];

export function NeonSign({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { frame, fps } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const t = frame / fps;
  const song = shot.startSeconds + t;
  const r = placed(props, shot, width, height, t, { x: 0.33, y: 0.12, w: 0.34, h: 0.16 });
  const lines = strArr(props.lines);
  const line1 = lines[0] ?? '';
  const line2 = lines[1];
  const flickerAt = (start: number) => {
    const k = Math.floor((song - start) * fps);
    if (k < 0) return 0;
    return k < FLICKER_ON.length ? FLICKER_ON[k]! : 1;
  };
  const on1 = props.flickerOn === true ? flickerAt(shot.startSeconds + 0.1) : 1;
  const second = anchorSeconds(props.secondLineAt, shot, timing, shot.startSeconds);
  const on2 = line2 ? (props.flickerOn === true || props.secondLineAt !== undefined ? flickerAt(second) : 1) : 0;
  // NO REFUNDS goes out: a few hard flickers, then the tube stays dark.
  const outSpec = isRec(props.noRefundsOut) ? props.noRefundsOut : undefined;
  let onNo = on1;
  if (outSpec) {
    const tOut = anchorSeconds(outSpec.at, shot, timing, Infinity);
    const k = Math.floor((song - tOut) * fps);
    const flickers = numOr(outSpec.flicker, 3);
    if (k >= 0) onNo = k < flickers * 4 ? (Math.floor(k / 2) % 2 === 0 ? 0 : 0.7) : 0;
  }
  // A faint hum in the brightness, steps of three frames.
  const hum = 0.93 + random(`hum:${shot.id}:${Math.floor(frame / 3)}`) * 0.07;
  const [prodInk, noRefunds] = line1.includes('–') ? [line1.split('–')[0]!.trim() + ' –', line1.split('–').slice(1).join('–').trim()] : [line1, ''];
  const fs1 = Math.min(r.h * 0.34, r.w / (line1.length * 0.78));
  const fs2 = line2 ? Math.min(r.h * 0.3, r.w / (line2.length * 0.74)) : 0;
  const tube = (tone: string, on: number, size: number): CSSProperties => {
    const lit = on * hum;
    return {
      ...fonts.sign,
      fontSize: size,
      color: lit > 0.05 ? mix(tone, '#ffffff', 0.55 * lit) : alpha(mix(tone, pal.black, 0.55), 0.55),
      textShadow:
        lit > 0.05
          ? `0 0 ${2 * u}px ${alpha(tone, lit)}, 0 0 ${8 * u}px ${alpha(tone, 0.9 * lit)}, 0 0 ${22 * u}px ${alpha(tone, 0.7 * lit)}, 0 0 ${48 * u}px ${alpha(tone, 0.45 * lit)}`
          : 'none',
      whiteSpace: 'nowrap',
    };
  };
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: r.h * 0.06 }}>
        <div style={{ display: 'flex', gap: fs1 * 0.35 }}>
          <span style={tube(pal.magenta, on1, fs1)}>{prodInk}</span>
          {noRefunds ? <span style={tube(pal.warmRed, onNo, fs1)}>{noRefunds}</span> : null}
        </div>
        {line2 ? <span style={tube(pal.magenta, on2 * (on1 > 0 ? 1 : 0.6), fs2)}>{line2}</span> : null}
      </div>
    </AbsoluteFill>
  );
}

// ---------------------------------------------------------------------------------------------
// BannerText (SKIN banners and the DEPLOYING bar)
// ---------------------------------------------------------------------------------------------

export function BannerText({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { held, t, song } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const r = placed(props, shot, width, height, t, { x: 0.36, y: 0.42, w: 0.28, h: 0.1 });
  const mono = props.font === 'mono';
  const baseFont = mono ? fonts.mono : fonts.lyric;
  const tint = (token: unknown) => (typeof token === 'string' ? color(style, token, 'accent', pal.red) : pal.ink);
  const boilId = `banner-boil-${shot.id}`;
  const j = jitter(`banner:${shot.id}`, held, 0.8 * u);

  // The progress bar: a hatched fill grows in the box, the label counts up above it.
  if (isRec(props.fill)) {
    const a = anchorSeconds(props.fill.from, shot, timing, shot.startSeconds);
    const b = anchorSeconds(props.fill.to, shot, timing, shot.endSeconds);
    const p = clamp01((song - a) / Math.max(0.1, b - a));
    const pct = Math.round(easeOut(p) * 100);
    const text = strOr(props.text, '100 %').replace(/\d+\s*%/, `${pct} %`);
    const fs = Math.min(r.h * 0.75, (r.w * 1.1) / (text.length * 0.62));
    const hatch = `repeating-linear-gradient(-55deg, ${pal.ink} 0 ${2.2 * u}px, transparent ${2.2 * u}px ${7 * u}px)`;
    return (
      <AbsoluteFill style={{ pointerEvents: 'none' }}>
        <BoilFilter id={boilId} frame={held} strength={2 * u} seed={3} />
        <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, filter: `url(#${boilId})`, transform: `translate(${j.x}px, ${j.y}px)` }}>
          {/* `fill.draw: false`: the clip fills its drawn bar itself; only the label counts. */}
          {props.fill.draw === false ? null : <div style={{ position: 'absolute', left: r.w * 0.02, top: r.h * 0.12, bottom: r.h * 0.12, width: `${(easeOut(p) * 96).toFixed(1)}%`, background: hatch, borderRight: p > 0 && p < 1 ? `${3 * u}px solid ${pal.ink}` : undefined }} />}
          <div
            style={{
              ...baseFont,
              position: 'absolute',
              left: -r.w * 0.05,
              right: -r.w * 0.05,
              bottom: r.h * 1.08,
              textAlign: 'center',
              fontSize: fs,
              fontWeight: 700,
              color: pct >= 100 ? pal.red : pal.ink,
              whiteSpace: 'nowrap',
              textShadow: `0 0 ${5 * u}px ${alpha(pal.gloss, 0.9)}, 0 0 ${10 * u}px ${alpha(pal.gloss, 0.6)}`,
            }}
          >
            {text}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // A sequence of words on one banner (MOM → NaN): the old word is struck through, the new one inks in.
  type Item = { text: string; from: number; until: number; color: string };
  const items: Item[] = Array.isArray(props.sequence)
    ? props.sequence.filter(isRec).map((item) => ({
        text: strOr(item.text, ''),
        from: item.from === undefined ? -Infinity : anchorSeconds(item.from, shot, timing, -Infinity),
        until: item.until === undefined ? Infinity : anchorSeconds(item.until, shot, timing, Infinity),
        color: tint(item.color),
      }))
    : [
        {
          text: strOr(props.text, ''),
          from: props.from === undefined ? shot.startSeconds : anchorSeconds(props.from, shot, timing, shot.startSeconds),
          until: Infinity,
          color: tint(props.color),
        },
      ];
  const active = items.find((item) => song >= item.from && song < item.until);
  const previous = items.filter((item) => item.until <= song).at(-1);
  const inkSeconds = isRec(props.inkIn) ? numOr(props.inkIn.seconds, 0.4) : 0.35;
  const strike = previous ? clamp01((song - previous.until) / 0.16) : 0;
  const showPrevious = previous && song - previous.until < 0.2;
  const fsOf = (text: string) => Math.min(r.h * 0.72, r.w / (Math.max(3, text.length) * 0.66));
  const textStyle = (item: Item): CSSProperties => ({
    ...baseFont,
    fontSize: fsOf(item.text),
    textTransform: mono ? undefined : 'uppercase',
    color: item.color,
    whiteSpace: 'nowrap',
    lineHeight: 1,
  });
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <BoilFilter id={boilId} frame={held} strength={1.8 * u} seed={5} />
      <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, display: 'flex', alignItems: 'center', justifyContent: 'center', filter: `url(#${boilId})`, transform: `translate(${j.x}px, ${j.y}px) rotate(${j.r}deg)` }}>
        {showPrevious && previous ? (
          <div style={{ position: 'absolute', display: 'flex', alignItems: 'center', justifyContent: 'center', inset: 0 }}>
            <span style={{ ...textStyle(previous), position: 'relative' }}>
              {previous.text}
              <span style={{ position: 'absolute', left: '-6%', top: '48%', height: 4 * u, width: `${(strike * 112).toFixed(1)}%`, background: pal.ink, transform: 'rotate(-4deg)' }} />
            </span>
          </div>
        ) : null}
        {active && !showPrevious ? <Letters items={needled(active.text, song, Math.max(active.from, shot.startSeconds), inkSeconds)} style={textStyle(active)} /> : null}
      </div>
    </AbsoluteFill>
  );
}

// ---------------------------------------------------------------------------------------------
// ConflictMarkers, DashedNumber, SpeechBubble (SKIN gags)
// ---------------------------------------------------------------------------------------------

export function ConflictMarkers({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { held, t, song } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const r = placed(props, shot, width, height, t, { x: 0.38, y: 0.22, w: 0.24, h: 0.46 });
  const from = anchorSeconds(props.from, shot, timing, shot.startSeconds);
  const markers = strArr(props.markers).length ? strArr(props.markers) : ['<<<<<<<', '=======', '>>>>>>>'];
  const fs = Math.min(r.h * 0.2, r.w / 4.8);
  const boilId = `conflict-boil-${shot.id}`;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <BoilFilter id={boilId} frame={held} strength={2 * u} seed={7} />
      <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', filter: `url(#${boilId})` }}>
        {markers.map((marker, i) => {
          const start = from + i * 0.18;
          const pop = easeOutBack((song - start) / 0.2);
          const j = jitter(`marker:${shot.id}:${i}`, held, 1.5 * u);
          return (
            <Letters
              key={i}
              items={needled(marker, song, start, 0.22)}
              style={{
                ...fonts.mono,
                fontWeight: 800,
                fontSize: fs,
                color: i === 1 ? pal.ink : pal.red,
                letterSpacing: '0.02em',
                transform: `translate(${j.x}px, ${j.y}px) scale(${song < start ? 0 : 0.85 + 0.15 * pop}) rotate(${(i - 1) * 2}deg)`,
                textShadow: `0 0 ${5 * u}px ${alpha(pal.gloss, 0.95)}, 0 0 ${12 * u}px ${alpha(pal.gloss, 0.7)}`,
              }}
            />
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

export function DashedNumber({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { held, t, song } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const r = placed(props, shot, width, height, t, { x: 0.52, y: 0.28, w: 0.16, h: 0.2 });
  const from = anchorSeconds(props.from, shot, timing, shot.startSeconds);
  const text = strOr(props.text, '404');
  const fs = Math.min(r.h * 0.9, r.w / (text.length * 0.62));
  const draw = clamp01((song - from) / 0.35);
  const boilId = `dashed-boil-${shot.id}`;
  const j = jitter(`dashed:${shot.id}`, held, 1.2 * u);
  if (song < from) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <BoilFilter id={boilId} frame={held} strength={2 * u} seed={9} />
      <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, display: 'flex', alignItems: 'center', justifyContent: 'center', filter: `url(#${boilId})`, transform: `translate(${j.x}px, ${j.y}px)` }}>
        <svg width={r.w} height={r.h} viewBox={`0 0 ${r.w} ${r.h}`} style={{ overflow: 'visible' }}>
          <text
            x={r.w / 2}
            y={r.h / 2}
            textAnchor="middle"
            dominantBaseline="central"
            style={{ ...fonts.lyric, fontSize: fs, fontWeight: 800 }}
            fill="none"
            stroke={pal.ink}
            strokeWidth={3.2 * u}
            strokeDasharray={`${10 * u} ${7 * u}`}
            strokeDashoffset={(1 - draw) * 400 * u}
            opacity={draw > 0 ? 1 : 0}
          >
            {text}
          </text>
        </svg>
      </div>
    </AbsoluteFill>
  );
}

export function SpeechBubble({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { held, t, song } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const r = placed(props, shot, width, height, t, { x: 0.56, y: 0.1, w: 0.3, h: 0.2 });
  const from = anchorSeconds(props.from, shot, timing, shot.startSeconds);
  if (song < from) return null;
  const tipSrc = isRec(props.tip) ? { x: numOr(props.tip.x, 0.5), y: numOr(props.tip.y, 0.5) } : undefined;
  const tip = tipSrc ? boxToFrame({ ...tipSrc, w: 0, h: 0 }, shot.focus, width, height) : { x: r.x + r.w * 0.15, y: r.y + r.h * 1.5 };
  const pop = easeOutBack((song - from) / 0.22);
  const text = strOr(props.text, '');
  const fs = Math.min(r.h * 0.3, (r.w * 0.82) / (text.length * 0.6));
  const boilId = `bubble-boil-${shot.id}`;
  const j = jitter(`bubble:${shot.id}`, held, 1.2 * u);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  // Tail: a wedge from the bubble edge toward the tip, stopping short of it.
  const ang = Math.atan2(tip.y - cy, tip.x - cx);
  const ex = cx + Math.cos(ang) * r.w * 0.4;
  const ey = cy + Math.sin(ang) * r.h * 0.4;
  const tx = ex + (tip.x - ex) * 0.75;
  const ty = ey + (tip.y - ey) * 0.75;
  const nx = -Math.sin(ang) * r.h * 0.12;
  const ny = Math.cos(ang) * r.h * 0.12;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <BoilFilter id={boilId} frame={held} strength={2.2 * u} seed={11} />
      <div style={{ position: 'absolute', inset: 0, filter: `url(#${boilId})`, transform: `translate(${j.x}px, ${j.y}px)`, transformOrigin: `${tx}px ${ty}px` }}>
        <svg width={width} height={height} style={{ position: 'absolute', inset: 0, transform: `scale(${pop})`, transformOrigin: `${ex}px ${ey}px` }}>
          <path d={`M ${ex + nx} ${ey + ny} L ${tx} ${ty} L ${ex - nx} ${ey - ny} Z`} fill={pal.gloss} stroke={pal.ink} strokeWidth={3.5 * u} strokeLinejoin="round" />
          <ellipse cx={cx} cy={cy} rx={r.w / 2} ry={r.h / 2} fill={pal.gloss} stroke={pal.ink} strokeWidth={3.5 * u} />
          <path d={`M ${ex + nx * 0.7} ${ey + ny * 0.7} L ${ex - nx * 0.7} ${ey - ny * 0.7}`} stroke={pal.gloss} strokeWidth={5 * u} />
        </svg>
        <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `scale(${pop})`, transformOrigin: `${ex - r.x}px ${ey - r.y}px` }}>
          <span style={{ ...fonts.lyric, fontSize: fs, textTransform: 'uppercase', color: pal.ink, whiteSpace: 'nowrap' }}>{text}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
}

// ---------------------------------------------------------------------------------------------
// TicketType (REAL: typed on the blank clipboard sheet)
// ---------------------------------------------------------------------------------------------

export function TicketType({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { frame, fps } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const t = frame / fps;
  const song = shot.startSeconds + t;
  const r = placed(props, shot, width, height, t, { x: 0.3, y: 0.5, w: 0.3, h: 0.36 });
  const fs = r.h * numOr(props.size, 0.075);
  const lineOf = (id: string) => timing.lines.find((line) => line.id === id);
  type Typed = { text: string; start: number };
  const rows: Typed[][] = [];
  for (const id of strArr(props.previous)) {
    const line = lineOf(id);
    if (line) rows.push(stripParens(line.text).split(/\s+/).map((text) => ({ text, start: -Infinity })));
  }
  for (const id of strArr(props.lines)) {
    const line = lineOf(id);
    if (!line) continue;
    const tokens = stripParens(line.text).split(/\s+/).filter(Boolean);
    const words = (line.words ?? []).filter((word) => !word.text.startsWith('('));
    rows.push(tokens.map((text, i) => ({ text, start: words.length === tokens.length ? words[i]!.start : line.start + ((line.end - line.start) * i) / tokens.length })));
  }
  const header = typeof props.header === 'string' ? props.header : undefined;
  const typed = rows.flat().filter((word) => word.start <= song);
  const lastStart = typed.length ? Math.max(...typed.map((word) => (Number.isFinite(word.start) ? word.start : -1))) : -1;
  const cursorOn = Math.floor(frame / 12) % 2 === 0;
  // `color` (style token): light lettering where the sheet sits in shadow; dark ink multiplies onto the paper otherwise.
  const light = typeof props.color === 'string';
  const ink = light ? color(style, props.color as string, 'text', pal.white) : mix(pal.ink, pal.violet, 0.12);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, ...fonts.mono, fontSize: fs, lineHeight: 1.35, color: ink, mixBlendMode: light ? 'normal' : 'multiply', textShadow: light ? `0 0 ${fs * 0.25}px ${alpha(pal.black, 0.9)}` : undefined, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: props.pin === 'bottom' ? 'flex-end' : 'flex-start' }}>
        {header ? <div style={{ fontWeight: 700, fontSize: fs * 0.82, marginBottom: fs * 0.5, borderBottom: `${Math.max(1, fs * 0.06)}px solid ${alpha(ink, 0.6)}` }}>{header}</div> : null}
        {rows.map((row, ri) => (
          <div key={ri} style={{ marginBottom: fs * 0.35 }}>
            {row.map((word, wi) => {
              const shown = word.start <= song;
              const chars = shown ? Math.min(word.text.length, Math.max(1, Math.ceil(((song - word.start) * fps) / 1.2))) : 0;
              const text = Number.isFinite(word.start) ? word.text.slice(0, chars) : word.text;
              return (
                <span key={wi} style={{ opacity: shown ? 1 : 0 }}>
                  {text}
                  {wi < row.length - 1 && shown ? ' ' : ''}
                </span>
              );
            })}
            {row.some((word) => word.start === lastStart) && cursorOn ? <span style={{ background: ink, color: 'transparent' }}>_</span> : null}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
}

// ---------------------------------------------------------------------------------------------
// InkStamp and EndCard
// ---------------------------------------------------------------------------------------------

export function InkStamp({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { frame, fps } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const t = frame / fps;
  const song = shot.startSeconds + t;
  const at = anchorSeconds(props.at, shot, timing, shot.startSeconds + 0.3);
  const k = (song - at) * fps;
  if (k < 0) return null;
  const r = placed(props, shot, width, height, t, { x: 0.58, y: 0.14, w: 0.34, h: 0.2 });
  const ink = typeof props.color === 'string' ? color(style, props.color, 'accent', pal.red) : pal.red;
  const text = strOr(props.text, '');
  const fs = Math.min(r.h * 0.46, (r.w * 0.86) / (text.length * 0.6));
  const slam = props.slam !== false;
  const scale = slam ? (k < 4 ? 2.4 - 1.4 * easeOut(k / 4) : k < 6 ? 0.96 : 1) : 1;
  const shake = slam && k >= 4 && k < 7 ? (random(`stamp:${k}`) - 0.5) * 10 * u : 0;
  const grungeId = `stamp-grunge-${shot.id}`;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', transform: `translate(${shake}px, ${shake * 0.6}px)` }}>
      <svg width={0} height={0} style={{ position: 'absolute' }} aria-hidden>
        <defs>
          <filter id={grungeId}>
            <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves={3} seed={17} result="noise" />
            <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.4 1.75" result="holes" />
            <feComposite in="SourceGraphic" in2="holes" operator="in" />
          </filter>
        </defs>
      </svg>
      <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `rotate(-8deg) scale(${scale})`, opacity: k < 1 ? 0.6 : 0.92, filter: `url(#${grungeId})` }}>
        <div style={{ border: `${6 * u}px double ${ink}`, padding: `${fs * 0.18}px ${fs * 0.4}px`, borderRadius: 6 * u }}>
          <span style={{ ...fonts.lyric, fontSize: fs, fontWeight: 800, color: ink, whiteSpace: 'nowrap', letterSpacing: '0.02em' }}>{text}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
}

export function EndCard({ shot, timing, style, props: rawProps, width, height }: OverlayProps) {
  const props = forFormat(rawProps, width, height);
  const { frame, fps } = useShotClock(shot);
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const song = shot.startSeconds + frame / fps;
  const from = anchorSeconds(props.from, shot, timing, shot.startSeconds);
  const k = clamp01((song - from) / 0.25);
  if (k <= 0) return null;
  const portrait = height > width * 1.2;
  const lines = strArr(props.lines);
  const disclosure = strOr(props.disclosure, '');
  const compact = props.compact !== false;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', justifyContent: 'flex-end' }}>
      <div
        style={{
          background: `linear-gradient(to top, ${alpha(pal.black, 0.92)} 0%, ${alpha(pal.black, 0.75)} 60%, transparent 100%)`,
          padding: `${(compact ? 60 : 160) * u}px ${70 * u}px ${(portrait ? 300 : 60) * u}px`,
          opacity: k,
          transform: `translateY(${(1 - easeOut(k)) * 30 * u}px)`,
          textAlign: 'center',
        }}
      >
        {lines.map((line, i) => (
          <div key={i} style={{ ...fonts.sign, fontSize: 46 * u, color: mix(pal.magenta, '#ffffff', 0.5), textShadow: `0 0 ${10 * u}px ${alpha(pal.magenta, 0.8)}, 0 0 ${26 * u}px ${alpha(pal.magenta, 0.5)}` }}>
            {line}
          </div>
        ))}
        <div style={{ ...fonts.body, fontSize: 26 * u, color: alpha(pal.white, 0.86), marginTop: 14 * u }}>{disclosure}</div>
      </div>
    </AbsoluteFill>
  );
}

