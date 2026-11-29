import { shotPostFx } from '@coreslopper/core/browser';
import type { PostFxEffect, ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import { useThree } from '@react-three/fiber';
import { EffectComposer } from '@react-three/postprocessing';
import {
  BlendFunction,
  BloomEffect,
  ChromaticAberrationEffect,
  Effect,
  EffectPass,
  ScanlineEffect,
  VignetteEffect,
  type EffectComposer as EffectComposerImpl,
} from 'postprocessing';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useCurrentFrame, useDelayRender, useVideoConfig } from 'remotion';
import { Uniform, Vector2 } from 'three';
import { useDownbeat, useOnset } from '../hooks/useTiming';
import { glitchAmount, postFxSeed } from '../lib/postfx';

const HASH = /* glsl */ `
float fxHash(vec2 p, float seed) {
  return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed * 91.3458) * 43758.5453);
}`;

/**
 * Glitch with its strength and seed as uniforms set from the frame: horizontal bands shift and tint. The library's
 * GlitchEffect schedules itself with Math.random and the render clock, so it is not used.
 */
class FrameGlitchEffect extends Effect {
  constructor() {
    super(
      'FrameGlitchEffect',
      `${HASH}
uniform float amount;
uniform float seed;
void mainUv(inout vec2 uv) {
  if (amount <= 0.0) return;
  float band = floor(uv.y * 24.0);
  if (fxHash(vec2(band, 1.0), seed) < 0.15 + 0.35 * amount) {
    uv.x = fract(uv.x + (fxHash(vec2(band, 2.0), seed) - 0.5) * 0.12 * amount);
  }
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  float band = floor(uv.y * 24.0);
  float hit = step(fxHash(vec2(band, 1.0), seed), 0.15 + 0.35 * amount);
  float tint = hit * amount * 0.15 * fxHash(vec2(band, 3.0), seed);
  outputColor = vec4(inputColor.r + tint, inputColor.g, inputColor.b + tint * 0.6, inputColor.a);
}`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, Uniform>([
          ['amount', new Uniform(0)],
          ['seed', new Uniform(0)],
        ]),
      },
    );
  }
}

/** Film noise whose pattern comes from the frame's seed, not from the render clock. */
class FrameNoiseEffect extends Effect {
  constructor(opacity: number) {
    super(
      'FrameNoiseEffect',
      `${HASH}
uniform float amount;
uniform float seed;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  float n = fxHash(floor(gl_FragCoord.xy), seed);
  outputColor = vec4(inputColor.rgb + (n - 0.5) * amount, inputColor.a);
}`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, Uniform>([
          ['amount', new Uniform(opacity)],
          ['seed', new Uniform(0)],
        ]),
      },
    );
  }
}

function createEffect(effect: PostFxEffect): Effect {
  switch (effect.effect) {
    case 'bloom':
      return new BloomEffect({ intensity: effect.intensity, luminanceThreshold: effect.threshold, mipmapBlur: true });
    case 'chromatic-aberration':
      return new ChromaticAberrationEffect({ offset: new Vector2(effect.offset, effect.offset), radialModulation: false,
        modulationOffset: 0,
      });
    case 'glitch':
      return new FrameGlitchEffect();
    case 'noise':
      return new FrameNoiseEffect(effect.opacity);
    case 'vignette':
      return new VignetteEffect({ darkness: effect.darkness, offset: 0.5 });
    case 'scanline':
      // scrollSpeed stays at its default 0: a scrolling scanline would read the render clock.
      return new ScanlineEffect({ density: effect.density });
  }
}

/**
 * The postprocessing stack of a 3D layer, placed inside its <ThreeCanvas>. The effect list stays fixed for a shot;
 * per frame only the uniforms change: the glitch's strength (`glitch`, from the beat) and the seed of glitch and
 * noise (from the shot id and the frame). The composer builds its passes after mounting, so the first frame is held
 * until they exist and is then drawn again.
 */
export function PostFx({ effects, glitch, seed }: { effects: PostFxEffect[]; glitch: number; seed: number }) {
  const key = JSON.stringify(effects);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the list is compared by value
  const instances = useMemo(() => effects.map(createEffect), [key]);
  const composer = useRef<EffectComposerImpl>(null);
  const advance = useThree((state) => state.advance);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seconds = useRef(frame / fps);
  seconds.current = frame / fps;
  const { delayRender, continueRender } = useDelayRender();

  useLayoutEffect(() => {
    for (const instance of instances) {
      if (instance instanceof FrameGlitchEffect) {
        instance.uniforms.get('amount')!.value = glitch;
        instance.uniforms.get('seed')!.value = seed;
      } else if (instance instanceof FrameNoiseEffect) {
        instance.uniforms.get('seed')!.value = seed;
      }
    }
  }, [instances, glitch, seed]);

  useLayoutEffect(() => {
    if (instances.length === 0) return;
    const handle = delayRender('Waiting for the postprocessing passes');
    let open = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (!open) return;
      open = false;
      continueRender(handle);
    };
    const check = () => {
      if (composer.current?.passes.some((pass) => pass instanceof EffectPass)) {
        // A frame-derived timestamp: the effects never see the wall clock through the render delta.
        advance(seconds.current);
        release();
      } else {
        timer = setTimeout(check, 5);
      }
    };
    check();
    return () => {
      if (timer) clearTimeout(timer);
      release();
    };
  }, [instances, advance, delayRender, continueRender]);

  useLayoutEffect(() => () => instances.forEach((instance) => instance.dispose()), [instances]);

  if (instances.length === 0) return null;
  return (
    <EffectComposer ref={composer} multisampling={0}>
      {instances.map((instance, index) => (
        <primitive key={index} object={instance} />
      ))}
    </EffectComposer>
  );
}

/**
 * What <PostFx> needs on this frame: the shot's effects (its own `motion.props.postfx` or style.yaml's), the glitch
 * strength from the downbeat or onset `useDownbeat`/`useOnset` report, and the seed from the shot id and the frame.
 */
export function usePostFx(shot: Pick<ResolvedShot, 'id' | 'motion' | 'startSeconds'>, style: StyleBible, timing: Timing) {
  const frame = useCurrentFrame();
  const downbeat = useDownbeat(timing, shot.startSeconds);
  const onset = useOnset(timing, shot.startSeconds);
  const effects = useMemo(() => shotPostFx(shot, style), [shot, style]);
  const glitchEffect = effects.find((effect) => effect.effect === 'glitch');
  return {
    effects,
    glitch: glitchEffect ? glitchAmount(glitchEffect, downbeat, onset) : 0,
    seed: postFxSeed(shot.id, frame),
  };
}
