// A 3D component: a box that turns with the frame. Its manifest entry says `threeD`, so the render uses software GL.
import { ThreeCanvas } from '@remotion/three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import type { z } from 'zod';
import type { MotionComponentProps } from '../../packages/remotion/src/motion/registry';
import type { spinBoxProps } from './manifest';

export function SpinBox({ props, style, width, height }: MotionComponentProps) {
  const { colour } = props as Partial<z.infer<typeof spinBoxProps>>;
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const turn = (frame / fps) * (Math.PI / 4);
  return (
    <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
      <ThreeCanvas width={width} height={height} camera={{ position: [0, 0, 6], fov: 42 }}>
        <mesh rotation={[turn * 0.5, turn, 0]}>
          <boxGeometry args={[2.4, 2.4, 2.4]} />
          <meshBasicMaterial color={colour} toneMapped={false} />
        </mesh>
      </ThreeCanvas>
    </AbsoluteFill>
  );
}
