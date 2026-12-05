// A 2D component: a red plate with the shot's title below it.
import { AbsoluteFill } from 'remotion';
import type { z } from 'zod';
import type { MotionComponentProps } from '../../packages/remotion/src/motion/registry';
import type { titlePlateProps } from './manifest';

export function TitlePlate({ props, style, height }: MotionComponentProps) {
  const { title } = props as Partial<z.infer<typeof titlePlateProps>>;
  return (
    <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
      <div style={{ position: 'absolute', left: '30%', top: '30%', width: '40%', height: '40%', backgroundColor: '#ff0000' }} />
      <div style={{ position: 'absolute', top: '78%', width: '100%', textAlign: 'center', color: style.palette.text, fontSize: height * 0.08 }}>
        {title}
      </div>
    </AbsoluteFill>
  );
}
