// A component with an asset prop: it fills the frame with the project file `motion.local.image` names.
import { AbsoluteFill, Img, staticFile } from 'remotion';
import type { z } from 'zod';
import type { MotionComponentProps } from '../../packages/remotion/src/motion/registry';
import type { pictureCardProps } from './manifest';

export function PictureCard({ props, style }: MotionComponentProps) {
  // The render has turned the project path into a public path; Remotion Studio may pass no props.
  const { image } = props as Partial<z.infer<typeof pictureCardProps>>;
  return (
    <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
      {image ? <Img src={staticFile(image)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
    </AbsoluteFill>
  );
}
