// Pairs the manifest with its React components for the render bundle and Remotion Studio. Both files name the same
// components, or the render refuses the kit.
import { defineMotionComponents } from '../../packages/remotion/src/motion/registry';
import { ExampleCard } from './ExampleCard';
import manifest from './manifest';

export default defineMotionComponents(manifest, { ExampleCard });
