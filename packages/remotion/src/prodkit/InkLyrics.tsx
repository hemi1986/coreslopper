/**
 * InkLyrics: the prod kit's running lyrics, one line at a time in the lower third, over the whole
 * timeline (drawn by MusicVideo above the shots when the project has `ink-lyrics.yaml`).
 *
 * Letters appear stroke by stroke as if needled on the word times; each line ends with a small ink
 * blot. The look follows the world of the shot in which the line STARTS (`motion.props.world`):
 *   real  violet stencil lettering on a stencil-paper strip ("not yet inked"), stencil bridges;
 *   skin  old-school flash lettering in ink on a drawn banner, line boil on twos.
 * Key words are in the accent red. Parenthesized backing words are never shown (dropped from text and timing).
 *
 * Gags come from the shots' `motion.props.lyrics.gags` (line, gag, word(s), at):
 *   beetle-eats-word  a drawn red beetle munches `word` away from `at` on
 *   nan-glitch        `words` glitch to `to` for `frames` frames from `at`, then `to` stays
 *   double-then-snap  two offset copies of the line overlap for ~0.6 s from `at`, then snap into one
 *   swallow-on-banner a drawn swallow sits on the banner and flies off on the dashed word
 *   dashed-word       `word` is drawn as a dashed outline
 *   lines-stack-up    the shot's earlier lines stack above the line like blocks for ~1 s from `at`
 *   eraser-half-erase the line is half rubbed out from `at` and snaps back within ~8 frames
 *   ticket-type       the line is not shown here (TicketType types it on the clipboard)
 *   stays-and-becomes-banner  the line stays until the next shot with the same gag starts (BannerText takes over)
 *
 * ink-lyrics.yaml:
 *   keyWords: [deploy, …]           red key words and phrases (case-insensitive)
 *   replace: {from: to}             spelling fixes of the shown text
 *   hide: [l12, …]                  lines never shown here
 *   raise: {shot-013: 0.08}         lift the line by a fraction of the frame height in a shot
 *   shift: {shot-021: 0.12}         move the line right (negative: left) by a fraction of the frame width in a shot (16:9 only)
 *   lead: 0.06, hold: 0.5           seconds before the first word and after the last
 *
 * Frame-driven: every reveal is a function of the frame and the word times. The cue timing is
 * `inkCues` in ../lib/inkLyrics.ts.
 */
import type { InkLyricsConfig, ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { useCurrentFrame, useVideoConfig, random } from 'remotion';
import { BeetleSprite, BoilFilter, SwallowSprite } from './common';
import { findPhrase, inkCues, keyTokens, normWord as norm, shotAt, type InkCue, type InkWord as Word } from '../lib/inkLyrics';
import {
  alpha,
  anchorSeconds,
  clamp01,
  easeOut,
  easeOutBack,
  jitter,
  numOr,
  prodFonts,
  prodPalette,
  rec,
  stripParens,
  strArr,
  strOr,
  unit,
  type Rec,
} from '../lib/prodkit';

interface Props {
  config: InkLyricsConfig;
  timing: Timing;
  shots: ResolvedShot[];
  style: StyleBible;
  width: number;
  height: number;
}

export { inkCues };

export function InkLyrics({ config, timing, shots, style, width, height, songEnd }: Props & { songEnd?: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cues = useMemo(() => inkCues(timing, shots, config, songEnd), [timing, shots, config, songEnd]);
  const t = frame / fps;
  const cue = cues.find((candidate) => t >= candidate.start && t < candidate.end);
  if (!cue) return null;
  return <InkLine cue={cue} config={config} timing={timing} shots={shots} style={style} width={width} height={height} t={t} frame={frame} fps={fps} />;
}

function InkLine({ cue, config, timing, shots, style, width, height, t, frame, fps }: Props & { cue: InkCue; t: number; frame: number; fps: number }) {
  const pal = prodPalette(style);
  const fonts = prodFonts(style);
  const u = unit(width, height);
  const portrait = height > width * 1.2;
  const square = !portrait && Math.abs(width - height) < width * 0.1;
  const skin = cue.world === 'skin';
  const current = shotAt(shots, t);
  const shot = shots.find((candidate) => candidate.id === cue.shotId) ?? current!;
  const keys = keyTokens(cue.words, config.keyWords);
  const chars = cue.words.reduce((sum, word) => sum + word.text.length + 1, 0);
  const maxW = width * (portrait ? 0.84 : square ? 0.84 : 0.8);
  let fontSize = portrait ? width * 0.062 : square ? height * 0.056 : height * 0.06;
  const perChar = 0.68;
  if (!portrait && chars * perChar * fontSize > maxW) fontSize = Math.max(fontSize * 0.72, maxW / (chars * perChar));
  const raise = numOr(config.raise[current?.id ?? ''], 0);
  const bottom = height * ((portrait ? 0.21 : square ? 0.09 : 0.085) + raise);
  // Landscape only: the 9:16 and 1:1 lines already fill the centre crop.
  const shift = portrait || square ? 0 : numOr(config.shift[current?.id ?? ''], 0);

  // Gags of this line.
  const gag = (name: string) => cue.gags.find((entry) => entry.gag === name);
  const at = (entry: Rec | undefined, fallback: number) => (entry ? anchorSeconds(entry.at, shot, timing, fallback) : fallback);
  const held = skin ? frame - (frame % 2) : frame;

  // nan-glitch: replace the phrase by `to`.
  const nan = gag('nan-glitch');
  let words = cue.words.map((word, i) => ({ ...word, key: keys.has(i), dashed: false, eat: undefined as undefined | number, index: i }));
  if (nan) {
    const idx = findPhrase(cue.words, strOr(nan.words, 'not a number'));
    const tNan = at(nan, cue.end);
    const frames = numOr(nan.frames, 10);
    const local = Math.floor((t - tNan) * fps);
    if (idx.length > 0 && local >= 0) {
      const glitching = local < frames;
      const showTo = !glitching || local % 2 === 1;
      if (showTo) {
        const first = idx[0]!;
        const opening = cue.words[first]!.text.match(/^["“]/)?.[0] ?? '';
        const closing = cue.words[idx[idx.length - 1]!]!.text.match(/["”]$/)?.[0] ?? '';
        const replacement = { ...words[first]!, text: `${opening}${strOr(nan.to, 'NaN')}${closing}`, key: true };
        words = [...words.slice(0, first), replacement, ...words.slice(idx[idx.length - 1]! + 1)];
      }
    }
  }
  const glitchFrame = (() => {
    if (!nan) return -1;
    const local = Math.floor((t - at(nan, cue.end)) * fps);
    return local >= 0 && local < numOr(nan.frames, 10) ? local : -1;
  })();

  const dashed = gag('dashed-word');
  if (dashed) for (const word of words) if (norm(word.text).startsWith(norm(strOr(dashed.word, '')))) word.dashed = true;

  const eats = gag('beetle-eats-word');
  const eatStart = eats ? at(eats, cue.end) : Infinity;
  const eatProgress = eats ? clamp01((t - eatStart) / 0.7) : 0;
  if (eats) for (const word of words) if (norm(word.text) === norm(strOr(eats.word, ''))) word.eat = eatProgress;

  // Reveal of one character: needled in over two frames on its time.
  const revealOf = (word: Word, i: number, n: number) => {
    const dur = Math.max(0.1, Math.min(0.45, word.end - word.start));
    const tc = word.start + (dur * i) / Math.max(1, n);
    return clamp01((t - tc) * fps / 2 + 0.5);
  };

  const ink = skin ? pal.ink : pal.violetInk;
  const stencilMask = 'linear-gradient(to bottom, #000 0 47%, transparent 47% 53%, #000 53%)';
  const renderLine = (opts: { ghost?: boolean; key?: string; style?: CSSProperties; reveal?: boolean }) => {
    const reveal = opts.reveal !== false;
    return (
      <div
        key={opts.key}
        style={{
          ...fonts.lyric,
          fontSize,
          lineHeight: 1.12,
          textTransform: 'uppercase',
          color: ink,
          whiteSpace: portrait || square ? 'normal' : 'nowrap',
          textAlign: 'center',
          textWrap: 'balance',
          textShadow: skin ? `0 ${1.5 * u}px ${4 * u}px ${alpha(pal.gloss, 0.5)}` : `0 ${1 * u}px ${2 * u}px ${alpha(pal.white, 0.6)}`,
          ...opts.style,
        }}
      >
        {words.map((word, wi) => {
          const letters = [...word.text];
          const wordStyle: CSSProperties = {
            display: 'inline-block',
            position: 'relative',
            color: word.key ? pal.red : ink,
            WebkitTextStroke: word.dashed ? `${2.2 * u}px ${ink}` : skin ? undefined : `${0.6 * u}px ${alpha(pal.ink, 0.5)}`,
            ...(word.dashed ? { color: 'transparent', WebkitMaskImage: `repeating-linear-gradient(90deg, #000 0 ${0.16 * fontSize}px, transparent ${0.16 * fontSize}px ${0.26 * fontSize}px)` } : {}),
            ...(!skin && !word.dashed ? { WebkitMaskImage: stencilMask, maskImage: stencilMask } : {}),
          };
          return (
            <span key={wi} style={{ display: 'inline-block', position: 'relative', marginRight: wi < words.length - 1 ? '0.28em' : 0 }}>
              <span style={wordStyle}>
                {letters.map((letter, li) => {
                  const r = reveal && !opts.ghost ? revealOf(word, li, letters.length) : 1;
                  const eaten = word.eat !== undefined && (li + 0.5) / letters.length < word.eat;
                  const hidden = r <= 0 || eaten;
                  return (
                    <span
                      key={li}
                      style={{
                        display: 'inline-block',
                        opacity: hidden ? 0 : 1,
                        clipPath: r > 0 && r < 1 ? `inset(0 ${((1 - r) * 100).toFixed(1)}% 0 0)` : undefined,
                        transform: skin ? `translate(${(random(`${cue.line}:${wi}:${li}:${Math.floor(held / 2) % 4}`) - 0.5) * 1.6 * u}px, ${(random(`${cue.line}:${wi}:${li}:y:${Math.floor(held / 2) % 4}`) - 0.5) * 1.6 * u}px)` : undefined,
                      }}
                    >
                      {letter}
                    </span>
                  );
                })}
              </span>
              {word.eat !== undefined && t >= eatStart && !opts.ghost ? (
                <span style={{ position: 'absolute', left: `${(Math.min(1, word.eat) * 100 - 20).toFixed(1)}%`, top: '-0.1em', pointerEvents: 'none' }}>
                  <BeetleSprite size={fontSize * 0.95} ink={pal.ink} red={pal.red} frame={held} chew={word.eat >= 1} />
                </span>
              ) : null}
            </span>
          );
        })}
        {/* Ink blot at the line end, after the last word is sung. */}
        {!opts.ghost ? <InkBlot t={t} at={cue.words[cue.words.length - 1]!.end} fps={fps} size={fontSize * 0.34} color={skin ? pal.ink : pal.violetInk} seed={cue.line} /> : null}
      </div>
    );
  };

  // double-then-snap: two offset ghost copies converge, then the line pulses once.
  const doubled = gag('double-then-snap');
  const tDouble = doubled ? at(doubled, Infinity) : Infinity;
  const dk = (t - tDouble) / 0.6;
  const doubling = dk >= 0 && dk < 1;
  const snapPulse = dk >= 1 && dk < 1 + 4 / fps / 0.6 ? 1.06 : 1;

  // eraser-half-erase: the right half is rubbed out and snaps back.
  const erase = gag('eraser-half-erase');
  const eraseLocal = erase ? Math.floor((t - at(erase, Infinity)) * fps) : -1;
  const erasing = eraseLocal >= 0 && eraseLocal < 8;
  const erased = erasing ? (eraseLocal < 4 ? 0.5 * ((eraseLocal + 1) / 4) : eraseLocal < 6 ? 0.5 : 0) : 0;
  const eraseMask = erased > 0 ? `linear-gradient(to right, #000 0 ${(100 - erased * 100).toFixed(1)}%, rgba(0,0,0,0.12) ${(100 - erased * 100).toFixed(1)}%)` : undefined;

  // lines-stack-up: the shot's earlier lines drop on top like blocks, then collapse.
  const stack = gag('lines-stack-up');
  const tStack = stack ? at(stack, Infinity) : Infinity;
  const sk = t - tStack;
  const stackLines = stack && sk >= 0 && sk < 1.15
    ? strArr(rec(rec(shot.motion?.props).lyrics).lines).filter((id) => id !== cue.line).reverse()
    : [];

  // swallow-on-banner: the swallow sits on the banner and leaves on the dashed word.
  const swallow = gag('swallow-on-banner');
  const dashedWord = dashed ? cue.words.find((word) => norm(word.text).startsWith(norm(strOr(dashed.word, '')))) : undefined;
  const tFly = dashedWord ? dashedWord.start : cue.end;

  const j = skin ? jitter(cue.line, held, 1.2 * u) : { x: 0, y: 0, r: 0 };
  const boilId = `ink-boil-${cue.line}`;
  const glitchShift = glitchFrame >= 0 ? (random(`nan:${glitchFrame}`) - 0.5) * 18 * u : 0;

  const plate: CSSProperties = skin
    ? {
        position: 'relative',
        padding: `${0.2 * fontSize}px ${0.7 * fontSize}px ${0.24 * fontSize}px`,
        background: alpha(pal.gloss, 0.93),
        borderTop: `${3 * u}px solid ${pal.ink}`,
        borderBottom: `${3 * u}px solid ${pal.ink}`,
        boxShadow: `0 ${4 * u}px ${14 * u}px ${alpha('#000000', 0.28)}`,
        borderRadius: `${0.08 * fontSize}px`,
      }
    : {
        position: 'relative',
        padding: `${0.16 * fontSize}px ${0.5 * fontSize}px ${0.2 * fontSize}px`,
        background: alpha(pal.paper, 0.88),
        border: `${1.5 * u}px solid ${alpha(pal.ink, 0.55)}`,
        boxShadow: `0 ${5 * u}px ${18 * u}px ${alpha('#000000', 0.42)}`,
        transform: 'rotate(-0.6deg)',
      };

  const tails = skin ? <BannerTails height={fontSize * 1.45} ink={pal.ink} fill={pal.gloss} line={3 * u} /> : null;

  const lineEl: ReactNode = (
    <div style={{ position: 'relative' }}>
      {doubling
        ? [-1, 1].map((side) => {
            const d = (1 - easeOutBack(dk)) * width * 0.03 * side;
            return (
              <div key={side} style={{ position: 'absolute', inset: 0, transform: `translate(${d}px, ${side * d * 0.35}px)`, opacity: 0.55 }}>
                {renderLine({ ghost: true, key: `ghost-${side}` })}
              </div>
            );
          })
        : null}
      {renderLine({ style: { transform: `scale(${snapPulse}) translateX(${glitchShift}px)`, WebkitMaskImage: eraseMask, maskImage: eraseMask, ...(glitchFrame >= 0 ? { textShadow: `${4 * u}px 0 ${pal.red}, ${-4 * u}px 0 ${pal.violet}` } : {}) } })}
    </div>
  );

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom,
        transform: shift ? `translateX(${shift * width}px)` : undefined,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        pointerEvents: 'none',
      }}
    >
      {skin ? <BoilFilter id={boilId} frame={held} strength={2.2 * u} seed={cue.line.length} /> : null}
      {stackLines.map((id, k) => {
        const line = timing.lines.find((entry) => entry.id === id);
        if (!line) return null;
        const drop = easeOutBack((sk - k * 0.12) / 0.25);
        const collapse = clamp01((sk - 0.85) / 0.3);
        return (
          <div
            key={id}
            style={{
              ...plate,
              ...fonts.lyric,
              fontSize: fontSize * 0.82,
              textTransform: 'uppercase',
              color: ink,
              marginBottom: 6 * u,
              opacity: sk - k * 0.12 < 0 ? 0 : 1 - collapse,
              transform: `translate(${(k % 2 ? -1 : 1) * 0.04 * fontSize * (k + 1)}px, ${(-(1 - drop) * height * 0.12 + collapse * height * 0.08).toFixed(1)}px) rotate(${(k % 2 ? -1.5 : 1.2) + collapse * 6}deg)`,
              filter: skin ? `url(#${boilId})` : undefined,
              whiteSpace: 'nowrap',
            }}
          >
            {stripParens(line.text)}
          </div>
        );
      })}
      <div style={{ maxWidth: maxW, transform: `translate(${j.x}px, ${j.y}px) rotate(${j.r}deg)`, filter: skin ? `url(#${boilId})` : undefined }}>
        <div style={plate}>
          {tails}
          {lineEl}
          {swallow && skin ? <FlyingSwallow t={t} at={tFly} fontSize={fontSize} ink={pal.ink} paper={pal.gloss} held={held} width={width} height={height} /> : null}
        </div>
      </div>
      {erasing && erased > 0 ? <Crumbs local={eraseLocal} width={width} fontSize={fontSize} color={pal.pencil} /> : null}
    </div>
  );
}

function BannerTails({ height, ink, fill, line }: { height: number; ink: string; fill: string; line: number }) {
  const w = height * 0.7;
  const tail = (side: 'left' | 'right') => (
    <svg
      width={w}
      height={height}
      viewBox={`0 0 ${w} ${height}`}
      style={{ position: 'absolute', top: height * 0.18, [side]: -w + line, transform: side === 'left' ? undefined : 'scaleX(-1)', overflow: 'visible' }}
    >
      <path d={`M ${w} ${line} L ${line} ${line} L ${w * 0.4} ${height * 0.5} L ${line} ${height - line} L ${w} ${height - line} Z`} fill={fill} stroke={ink} strokeWidth={line} strokeLinejoin="round" />
      <path d={`M ${w} ${height - line} L ${w * 0.78} ${height * 0.82} L ${w} ${height * 0.82}`} fill={ink} opacity={0.5} />
    </svg>
  );
  return (
    <>
      {tail('left')}
      {tail('right')}
    </>
  );
}

function InkBlot({ t, at, fps, size, color, seed }: { t: number; at: number; fps: number; size: number; color: string; seed: string }) {
  const k = (t - at) * fps;
  if (k < 0) return null;
  const s = easeOutBack(k / 5);
  const dots = [0, 1, 2].map((i) => ({
    x: 0.9 + random(`${seed}:blot:${i}:x`) * 0.9,
    y: -0.5 + random(`${seed}:blot:${i}:y`) * 1.0,
    r: 0.12 + random(`${seed}:blot:${i}:r`) * 0.16,
  }));
  return (
    <span style={{ display: 'inline-block', width: size * 1.4, height: size, marginLeft: size * 0.25, position: 'relative', verticalAlign: 'baseline' }}>
      <svg width={size * 2.2} height={size * 2} viewBox="-1 -1 2.2 2" style={{ position: 'absolute', left: 0, bottom: 0, overflow: 'visible', transform: `scale(${s})`, transformOrigin: '0% 100%' }}>
        <path d="M -0.6 0 C -0.62 -0.5 -0.1 -0.7 0.25 -0.48 C 0.7 -0.6 0.75 -0.1 0.55 0.15 C 0.7 0.55 0.1 0.7 -0.15 0.5 C -0.6 0.6 -0.75 0.25 -0.6 0 Z" fill={color} />
        {dots.map((dot, i) => (
          <circle key={i} cx={dot.x} cy={dot.y} r={dot.r * clamp01((k - 2) / 4)} fill={color} />
        ))}
      </svg>
    </span>
  );
}

function FlyingSwallow({ t, at, fontSize, ink, paper, held, width, height }: { t: number; at: number; fontSize: number; ink: string; paper: string; held: number; width: number; height: number }) {
  const k = easeOut((t - at) / 0.55);
  if (t - at > 0.6) return null;
  const flap = t >= at ? (Math.floor(held / 2) % 2 ? 1 : 0) : 0;
  return (
    <div style={{ position: 'absolute', right: fontSize * 0.2, top: -fontSize * 0.62, transform: `translate(${(k * width * 0.18).toFixed(1)}px, ${(-k * height * 0.22).toFixed(1)}px) rotate(${-k * 18}deg)` }}>
      <SwallowSprite size={fontSize * 1.1} ink={ink} paper={paper} flap={flap} />
    </div>
  );
}

function Crumbs({ local, width, fontSize, color }: { local: number; width: number; fontSize: number; color: string }) {
  return (
    <div style={{ position: 'absolute', left: width * 0.5, top: '100%', width: width * 0.3, height: fontSize }}>
      {Array.from({ length: 7 }, (_, i) => {
        const x = random(`crumb:${i}:x`) * width * 0.22;
        const fall = local * (2 + random(`crumb:${i}:v`) * 4) * (fontSize / 30);
        return <div key={i} style={{ position: 'absolute', left: x, top: fall, width: fontSize * 0.14, height: fontSize * 0.07, borderRadius: fontSize, background: color, opacity: 0.85, transform: `rotate(${random(`crumb:${i}:r`) * 180}deg)` }} />;
      })}
    </div>
  );
}
