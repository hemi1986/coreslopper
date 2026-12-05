// The registry of the render bundle and Remotion Studio (ADR 0065). The two aliases of webpack-override.ts reach the
// workspace's local motion kit; loading this module refuses a kit that cannot be merged, before anything renders.
import localKit from '@coreslopper/local-motion';
import localManifest from '@coreslopper/local-motion-manifest';
import { BUILTIN_REGISTRY } from './builtins';
import { withLocalMotion } from './registry';

export const RENDER_REGISTRY = withLocalMotion(BUILTIN_REGISTRY, localManifest, localKit);
