// An example 2D component: a title card with an optional subtitle. A component is a pure function of its props and
// the frame: no clock, no random numbers without a seed, no file access.
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import type { z } from 'zod';
import type { MotionComponentProps } from '../../packages/remotion/src/motion/registry';
import type { exampleCardProps } from './manifest';

export function ExampleCard({ props, style, width, height, layer }: MotionComponentProps) {
  // `validate` has checked the shot's `motion.local` against the schema; Remotion Studio may pass no props.
  const { title, subtitle } = props as Partial<z.infer<typeof exampleCardProps>>;
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const entrance = interpolate(frame, [0, fps * 0.6], [0, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const unit = Math.min(width, height);

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        // As a layer of a mixed shot, the media below stays visible.
        backgroundColor: layer ? 'transparent' : style.palette.background,
        color: style.palette.text,
        fontFamily: style.typography.display?.family ?? 'Space Grotesk',
        textAlign: 'center',
        opacity: entrance,
        transform: `translateY(${(1 - entrance) * unit * 0.04}px)`,
      }}
    >
      <div style={{ fontSize: unit * 0.1, fontWeight: 700, maxWidth: width * 0.84 }}>{title}</div>
      <div style={{ width: entrance * unit * 0.3, height: unit * 0.008, margin: unit * 0.03, backgroundColor: style.palette.accent }} />
      {subtitle ? <div style={{ fontSize: unit * 0.045, maxWidth: width * 0.76 }}>{subtitle}</div> : null}
    </AbsoluteFill>
  );
}
