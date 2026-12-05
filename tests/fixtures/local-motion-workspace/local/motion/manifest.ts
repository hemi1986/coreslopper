// The local motion kit of the fixture workspace (tests/local-motion.test.ts): a 2D component, a 3D component, one that
// draws a project data file and one that draws a project file named in its props.
import { defineMotionManifest } from '@coreslopper/core/browser';
import { z } from 'zod';

export const titlePlateProps = z.object({ title: z.string().min(1) });

export const spinBoxProps = z.object({ colour: z.string().optional() });

export const levels = z.strictObject({ colour: z.string(), levels: z.array(z.number().min(0).max(1)).min(1) });

export const pictureCardProps = z.object({ image: z.string().min(1) });

export default defineMotionManifest({
  TitlePlate: { props: titlePlateProps },
  SpinBox: { props: spinBoxProps, threeD: true, staticProps: { colour: '#00ff00' } },
  LevelChart: { dataFiles: { levels: { file: 'levels.yaml', schema: levels } } },
  PictureCard: { props: pictureCardProps, assets: ['image'] },
});
