import { defineMotionComponents } from '../../packages/remotion/src/motion/registry';
import { LevelChart } from './LevelChart';
import manifest from './manifest';
import { PictureCard } from './PictureCard';
import { SpinBox } from './SpinBox';
import { TitlePlate } from './TitlePlate';

export default defineMotionComponents(manifest, { TitlePlate, SpinBox, LevelChart, PictureCard });
