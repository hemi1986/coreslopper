/**
 * Prod kit drawings shared by InkLyrics and the overlays: the line boil of the `skin` look and the two small sprites
 * of the lyric gags. The pure helpers live in `../lib/prodkit.ts`.
 *
 * `real`: violet stencil lettering on stencil paper, neon tubes.
 * `skin`: old-school flash lettering in ink on drawn banners, the accent red the only colour, every drawing redrawn on
 *         twos with a slight jitter (line boil).
 *
 * Every animation is a pure function of the frame (useCurrentFrame, random(seed)).
 */
import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';

/** The props every overlay component gets: its own props from `motion.props.overlay[].props`. */
export interface OverlayProps {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  props: Record<string, unknown>;
  width: number;
  height: number;
}

/**
 * SVG filter that makes linework boil: a turbulence displacement whose seed changes on twos and
 * cycles through four drawings (cel-boil signature). `strength` in px.
 */
export function BoilFilter({ id, frame, strength, seed = 0 }: { id: string; frame: number; strength: number; seed?: number }) {
  const drawing = Math.floor(frame / 2) % 4;
  return (
    <svg width={0} height={0} style={{ position: 'absolute' }} aria-hidden>
      <defs>
        <filter id={id} x="-10%" y="-30%" width="120%" height="160%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={seed * 7 + drawing + 1} result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={strength} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}

/** The red beetle as a tiny drawn sprite (lyric gags): ink legs and head, red shell, white eyes. */
export function BeetleSprite({ size, ink, red, frame, chew = false }: { size: number; ink: string; red: string; frame: number; chew?: boolean }) {
  const step = Math.floor(frame / 2) % 2;
  const leg = (side: number, i: number) => {
    const y = 0.42 + i * 0.16;
    const swing = (step === (i % 2) ? 1 : -1) * 0.05;
    return <line key={`${side}-${i}`} x1={0.5 + side * 0.26} y1={y} x2={0.5 + side * 0.44} y2={y + 0.06 + swing} stroke={ink} strokeWidth={0.05} strokeLinecap="round" />;
  };
  const bob = chew ? (step ? 0.02 : -0.02) : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 1 1" style={{ overflow: 'visible' }}>
      {[0, 1, 2].map((i) => leg(-1, i))}
      {[0, 1, 2].map((i) => leg(1, i))}
      <ellipse cx={0.5} cy={0.6} rx={0.3} ry={0.3} fill={red} stroke={ink} strokeWidth={0.05} />
      <line x1={0.5} y1={0.32} x2={0.5} y2={0.9} stroke={ink} strokeWidth={0.035} />
      <ellipse cx={0.5} cy={0.3 + bob} rx={0.2} ry={0.14} fill={ink} />
      <path d={`M 0.44 0.2 Q 0.36 0.02 0.28 0.08`} stroke={ink} strokeWidth={0.035} fill="none" />
      <path d={`M 0.56 0.2 Q 0.64 0.02 0.72 0.08`} stroke={ink} strokeWidth={0.035} fill="none" />
      <circle cx={0.42} cy={0.28 + bob} r={0.075} fill="#ffffff" stroke={ink} strokeWidth={0.02} />
      <circle cx={0.58} cy={0.28 + bob} r={0.075} fill="#ffffff" stroke={ink} strokeWidth={0.02} />
      <circle cx={0.43} cy={0.29 + bob} r={0.035} fill={ink} />
      <circle cx={0.59} cy={0.29 + bob} r={0.035} fill={ink} />
    </svg>
  );
}

/** A drawn swallow sprite (ink only) for the swallow-on-banner gag. */
export function SwallowSprite({ size, ink, paper, flap }: { size: number; ink: string; paper: string; flap: number }) {
  const w = 0.18 + 0.22 * flap;
  return (
    <svg width={size} height={size * 0.7} viewBox="0 0 1 0.7" style={{ overflow: 'visible' }}>
      <path d={`M 0.1 0.42 Q 0.35 0.3 0.6 0.38 L 0.95 0.2 L 0.78 0.42 L 0.98 0.52 L 0.62 0.48 Q 0.35 0.56 0.1 0.42 Z`} fill={paper} stroke={ink} strokeWidth={0.03} strokeLinejoin="round" />
      <path d={`M 0.35 0.38 L ${0.55} ${0.38 - w} L 0.6 0.4 Z`} fill={ink} stroke={ink} strokeWidth={0.02} />
      <path d={`M 0.32 0.44 L ${0.45} ${0.44 + w * 0.6} L 0.52 0.45 Z`} fill={ink} stroke={ink} strokeWidth={0.02} />
      <circle cx={0.18} cy={0.4} r={0.02} fill={ink} />
      <path d="M 0.1 0.42 L 0.03 0.43 L 0.1 0.45" stroke={ink} strokeWidth={0.02} fill="none" />
    </svg>
  );
}
