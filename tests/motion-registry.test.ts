// The motion registry (ADR 0065): the lists validation reads are derived from the built-in manifest, the Remotion side
// pairs the same names with their components, and merging never replaces a built-in component.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  BUILTIN_MOTION,
  MOTION_COMPONENTS,
  MOTION_PROP_KEYS,
  OVERLAY_COMPONENTS,
  THREE_D_COMPONENTS,
  ValidationError,
  defineMotionManifest,
  mergeMotionRegistry,
  motionPropsFor,
} from '@coreslopper/core';
import { BUILTIN_REGISTRY } from '../packages/remotion/src/motion/builtins.tsx';
import { defineMotionComponents, motionComponent, overlayComponent } from '../packages/remotion/src/motion/registry.ts';

describe('the built-in manifest', () => {
  it('has a Remotion component for every name, and no component without a name', () => {
    expect(BUILTIN_REGISTRY.manifest).toBe(BUILTIN_MOTION);
    expect(Object.keys(BUILTIN_REGISTRY.components).sort()).toEqual(Object.keys(BUILTIN_MOTION).sort());
    for (const component of Object.values(BUILTIN_REGISTRY.components)) expect(component).toBeTypeOf('function');
  });

  it('splits its names into motion components and overlays', () => {
    expect([...MOTION_COMPONENTS, ...OVERLAY_COMPONENTS].sort()).toEqual(Object.keys(BUILTIN_MOTION).sort());
    expect([...MOTION_COMPONENTS]).toEqual(expect.arrayContaining(['TitleCard', 'Grid', 'ChatWindow', 'KineticLyrics']));
    expect(OVERLAY_COMPONENTS).toEqual(expect.arrayContaining(['NeonSign', 'EndCard']));
    for (const name of OVERLAY_COMPONENTS) expect(MOTION_COMPONENTS.has(name)).toBe(false);
  });

  it('derives the 3D set and the prop keys from the entries', () => {
    expect([...THREE_D_COMPONENTS]).toEqual(expect.arrayContaining(['NeonTorus', 'VfxParticles']));
    expect(THREE_D_COMPONENTS.has('Grid')).toBe(false);
    expect(MOTION_PROP_KEYS).toMatchObject({
      ChatWindow: ['lines'],
      VfxParticles: ['preset', 'rate', 'react', 'colors'],
      LottieLayer: ['src', 'loop', 'playbackRate', 'fit', 'position', 'scale', 'sync', 'tint'],
      KineticLyrics: ['preset', 'split', 'typography', 'position'],
    });
    for (const name of OVERLAY_COMPONENTS) expect(MOTION_PROP_KEYS).not.toHaveProperty(name);
  });

  it('knows only its own names', () => {
    for (const name of ['constructor', 'toString', 'NoSuchThing']) {
      expect(motionComponent(BUILTIN_REGISTRY, name)).toBeUndefined();
      expect(overlayComponent(BUILTIN_REGISTRY, name)).toBeUndefined();
    }
    expect(motionComponent(BUILTIN_REGISTRY, 'NeonSign')).toBeUndefined();
    expect(overlayComponent(BUILTIN_REGISTRY, 'Grid')).toBeUndefined();
    const layers = [{ type: 'motion', component: 'constructor' }, { type: 'motion', component: 'VfxParticles' }];
    const shot = { source: 'mixed', layers, motion: { props: { preset: 'snow' } } };
    expect(motionPropsFor(shot, 'VfxParticles')).toEqual({ preset: 'snow' });
    expect(motionPropsFor(shot, 'constructor')).toEqual({});
  });
});

describe('defineMotionComponents', () => {
  it('requires the same names on both sides (checked by npm run typecheck)', () => {
    const manifest = defineMotionManifest({ PulseCard: {}, ScoreBug: { overlay: true } });
    const Component = () => null;
    expect(defineMotionComponents(manifest, { PulseCard: Component, ScoreBug: Component }).manifest).toBe(manifest);
    // @ts-expect-error ScoreBug has no component
    defineMotionComponents(manifest, { PulseCard: Component });
    // @ts-expect-error Billboard is not in the manifest
    defineMotionComponents(manifest, { PulseCard: Component, ScoreBug: Component, Billboard: Component });
  });
});

describe('mergeMotionRegistry', () => {
  it('is the built-ins without a local manifest', () => {
    expect(mergeMotionRegistry(BUILTIN_MOTION)).toBe(BUILTIN_MOTION);
  });

  it('adds the local components beside the built-ins', () => {
    const local = defineMotionManifest({ PulseCard: { props: z.object({ count: z.number() }) } });
    const registry = mergeMotionRegistry(BUILTIN_MOTION, local);
    expect(Object.keys(registry)).toEqual([...Object.keys(BUILTIN_MOTION), 'PulseCard']);
    expect(registry.PulseCard).toBe(local.PulseCard);
    expect(BUILTIN_MOTION).not.toHaveProperty('PulseCard');
  });

  it('refuses a local component with a built-in name', () => {
    const local = defineMotionManifest({ TitleCard: {}, PulseCard: {} });
    expect(() => mergeMotionRegistry(BUILTIN_MOTION, local)).toThrow(ValidationError);
    expect(() => mergeMotionRegistry(BUILTIN_MOTION, local)).toThrow('Motion component "TitleCard" is built in');
  });
});
