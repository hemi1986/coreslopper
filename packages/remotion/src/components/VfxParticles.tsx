import { VfxPropsSchema, resolveColorToken } from '@coreslopper/core/browser';
import type { ResolvedShot, StyleBible, Timing, VfxPreset, VfxReaction } from '@coreslopper/core';
import { useThree } from '@react-three/fiber';
import { ThreeCanvas } from '@remotion/three';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import {
  AdditiveBlending,
  Color,
  DataTexture,
  Group,
  MeshBasicMaterial,
  NormalBlending,
  RGBAFormat,
  type Blending,
  type Scene,
} from 'three';
import {
  ApplyForce,
  BatchedRenderer,
  ColorOverLife,
  ConeEmitter,
  ConstantValue,
  Gradient,
  IntervalValue,
  ParticleSystem,
  RandomColor,
  RenderMode,
  RotationOverLife,
  SphereEmitter,
  Vector3,
  Vector4,
  type EmitterShape,
} from 'three.quarks';
import { particleRate, seededRandom, withSeededRandom } from '../lib/particles';
import { beatAt, energyAt, seedFromString } from '../lib/timing';
import { PostFx, usePostFx } from './PostFx';

interface Preset {
  /** Particles per second when `motion.props.rate` is absent. */
  rate: number;
  shape: () => EmitterShape;
  /** Where the emitter sits and where it points (Euler x rotation; the cone emits along +z). */
  position: [number, number, number];
  rotationX: number;
  life: [number, number];
  speed: [number, number];
  size: [number, number];
  /** Constant force along y (negative pulls down). */
  force: number;
  spin?: [number, number];
  soft: boolean;
  blending: Blending;
  opacity: number;
}

const PRESETS: Record<VfxPreset, Preset> = {
  sparks: {
    rate: 120,
    shape: () => new ConeEmitter({ radius: 0.3, angle: 0.45 }),
    position: [0, -3.5, 0],
    rotationX: -Math.PI / 2,
    life: [0.6, 1.3],
    speed: [4, 9],
    size: [0.08, 0.2],
    force: -9,
    soft: true,
    blending: AdditiveBlending,
    opacity: 1,
  },
  embers: {
    rate: 40,
    shape: () => new SphereEmitter({ radius: 3 }),
    position: [0, -4, 0],
    rotationX: 0,
    life: [2.5, 4.5],
    speed: [0.2, 0.8],
    size: [0.06, 0.14],
    force: 1.2,
    soft: true,
    blending: AdditiveBlending,
    opacity: 0.9,
  },
  smoke: {
    rate: 12,
    shape: () => new SphereEmitter({ radius: 1.5 }),
    position: [0, -3.5, 0],
    rotationX: 0,
    life: [3, 6],
    speed: [0.3, 0.8],
    size: [1.5, 3],
    force: 0.15,
    soft: true,
    blending: NormalBlending,
    opacity: 0.25,
  },
  dust: {
    rate: 30,
    shape: () => new SphereEmitter({ radius: 5 }),
    position: [0, 0, 0],
    rotationX: 0,
    life: [4, 8],
    speed: [0.05, 0.2],
    size: [0.04, 0.1],
    force: 0,
    soft: true,
    blending: AdditiveBlending,
    opacity: 0.7,
  },
  confetti: {
    rate: 60,
    shape: () => new SphereEmitter({ radius: 3 }),
    position: [0, 5, 0],
    rotationX: 0,
    life: [3, 5],
    speed: [0.5, 2],
    size: [0.08, 0.16],
    force: -2,
    spin: [-4, 4],
    soft: false,
    blending: NormalBlending,
    opacity: 1,
  },
  snow: {
    rate: 50,
    shape: () => new SphereEmitter({ radius: 6 }),
    position: [0, 6, 0],
    rotationX: 0,
    life: [8, 12],
    speed: [0.1, 0.4],
    size: [0.07, 0.15],
    force: -0.6,
    soft: true,
    blending: NormalBlending,
    opacity: 0.9,
  },
};

/** A 32x32 sprite: a soft round dot, or a solid square for confetti. */
function sprite(soft: boolean): DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const alpha = soft ? Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 2) ** 2 : 1;
      data.set([255, 255, 255, Math.round(alpha * 255)], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

function vector4(hex: string, alpha: number): Vector4 {
  const color = new Color(hex);
  return new Vector4(color.r, color.g, color.b, alpha);
}

interface SimulationInput {
  preset: VfxPreset;
  rate: number;
  react: VfxReaction;
  colors: string[];
  seed: number;
  timing: Timing;
  startSeconds: number;
  fps: number;
}

/**
 * One particle system, stepped in fixed steps of 1/fps from the shot's first frame. Every step runs with the
 * system's own seeded random, so frame n always shows the result of the same n steps.
 */
class Simulation {
  readonly root = new Group();
  step = 0;
  private readonly random: () => number;
  private readonly batch: BatchedRenderer;
  private readonly system: ParticleSystem;
  private readonly emission = new ConstantValue(0);
  private readonly texture: DataTexture;
  private readonly material: MeshBasicMaterial;

  constructor(private readonly input: SimulationInput) {
    this.random = seededRandom(input.seed);
    const preset = PRESETS[input.preset];
    this.texture = sprite(preset.soft);
    this.material = new MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      blending: preset.blending,
    });
    const first = input.colors[0]!;
    const last = input.colors.at(-1)!;
    const [batch, system] = withSeededRandom(this.random, () => {
      const batch = new BatchedRenderer();
      const system = new ParticleSystem({
        looping: true,
        duration: 1,
        worldSpace: true,
        shape: preset.shape(),
        startLife: new IntervalValue(...preset.life),
        startSpeed: new IntervalValue(...preset.speed),
        startSize: new IntervalValue(...preset.size),
        startColor: new RandomColor(vector4(first, preset.opacity), vector4(last, preset.opacity)),
        emissionOverTime: this.emission,
        material: this.material,
        renderMode: RenderMode.BillBoard,
        behaviors: [
          new ColorOverLife(
            new Gradient(
              [
                [new Vector3(1, 1, 1), 0],
                [new Vector3(1, 1, 1), 1],
              ],
              [
                [1, 0],
                [1, 0.7],
                [0, 1],
              ],
            ),
          ),
          ...(preset.force !== 0 ? [new ApplyForce(new Vector3(0, 1, 0), new ConstantValue(preset.force))] : []),
          ...(preset.spin ? [new RotationOverLife(new IntervalValue(...preset.spin))] : []),
        ],
      });
      system.emitter.position.set(...preset.position);
      system.emitter.rotation.x = preset.rotationX;
      batch.addSystem(system);
      return [batch, system] as const;
    });
    this.batch = batch;
    this.system = system;
    this.root.add(batch, system.emitter);
  }

  advanceTo(frame: number): void {
    const { rate, react, timing, startSeconds, fps } = this.input;
    while (this.step < frame) {
      const seconds = startSeconds + this.step / fps;
      this.emission.value = particleRate(rate, react, {
        energy: energyAt(timing, seconds),
        beatProgress: beatAt(timing, seconds).progress,
      });
      withSeededRandom(this.random, () => this.batch.update(1 / fps));
      this.step += 1;
    }
  }

  dispose(scene: Scene): void {
    scene.remove(this.root);
    this.system.dispose();
    // The batches hold the particles' geometry and material in the GL context.
    for (const batch of this.batch.batches) batch.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

function ParticleScene({ input, frame }: { input: SimulationInput; frame: number }) {
  const scene = useThree((state) => state.scene);
  const simulation = useRef<Simulation | null>(null);
  const key = JSON.stringify({ ...input, timing: undefined });

  // A layout effect, so the particles are in place before <ThreeCanvas> draws the frame.
  useLayoutEffect(() => {
    let current = simulation.current;
    if (!current || current.step > frame) {
      current?.dispose(scene);
      current = new Simulation(input);
      scene.add(current.root);
      simulation.current = current;
    }
    current.advanceTo(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the input is compared by value
  }, [frame, key, scene]);

  useLayoutEffect(
    () => () => {
      simulation.current?.dispose(scene);
      simulation.current = null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, scene],
  );
  return null;
}

/**
 * Particles and VFX on three.quarks (ST-088): `motion.props.preset`, `rate`, `react` and `colors`, seeded from the
 * shot id and simulated from the shot's first frame. Transparent, so it also works as a mixed layer.
 */
export function VfxParticles({
  shot,
  timing,
  style,
  width,
  height,
}: {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  width: number;
  height: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const postfx = usePostFx(shot, style, timing);
  const input = useMemo<SimulationInput>(() => {
    // Validation has checked the props; a ChatWindow layer's `lines` in a shared mixed shot is not one of them.
    const { lines: _lines, ...own } = shot.motion?.props ?? {};
    const props = VfxPropsSchema.parse(own);
    const fallback = style.palette.accent ?? '#ffffff';
    return {
      preset: props.preset,
      rate: props.rate ?? PRESETS[props.preset].rate,
      react: props.react,
      colors: props.colors.map((token) => resolveColorToken(style, token, fallback)),
      seed: seedFromString(shot.id),
      timing,
      startSeconds: shot.startSeconds,
      fps,
    };
  }, [shot, style, timing, fps]);

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      <ThreeCanvas
        width={width}
        height={height}
        camera={{ position: [0, 0, 10], fov: 50 }}
        gl={{ antialias: true, alpha: true }}
        style={{ position: 'absolute', inset: 0, background: 'transparent' }}
      >
        <ParticleScene input={input} frame={frame} />
        <PostFx {...postfx} />
      </ThreeCanvas>
    </div>
  );
}
