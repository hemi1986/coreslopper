// Runs with the workspace's `npm test`. Change or delete it together with ExampleCard.
import { BUILTIN_MOTION } from '@coreslopper/core/browser';
import { describe, expect, it } from 'vitest';
import { withLocalMotion } from '../../packages/remotion/src/motion/registry';
import kit from './index';
import manifest, { exampleCardProps } from './manifest';

describe('the local motion kit', () => {
  it('loads into the motion registry: no built-in name taken, and a component for every name', () => {
    const registry = withLocalMotion({ manifest: BUILTIN_MOTION, components: {} }, manifest, kit);

    expect(registry.manifest.ExampleCard?.props).toBe(exampleCardProps);
    expect(registry.components.ExampleCard).toBeTypeOf('function');
  });

  it('refuses a wrong prop of ExampleCard', () => {
    expect(exampleCardProps.safeParse({ title: 'Hello', subtitle: 'World' }).success).toBe(true);
    expect(exampleCardProps.safeParse({ title: 42 }).success).toBe(false);
  });
});
