import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root';
// Loads the motion registry with the workspace's local motion kit; a refused kit stops the bundle here (ADR 0065).
import './motion/render-registry';

registerRoot(RemotionRoot);
