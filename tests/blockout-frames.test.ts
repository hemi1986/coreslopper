import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Blockout } from '@coreslopper/core';
import {
  BLOCKOUT_HEIGHT,
  BLOCKOUT_WIDTH,
  blockoutDurationInFrames,
  cameraAt,
  cameraFov,
  depthBrightness,
  depthRange,
  mannequinMoveAt,
  mannequinPositionAt,
  mannequinRotationY,
  projectPoint,
} from '../packages/remotion/src/lib/blockout.ts';

const base: Blockout = {
  seconds: 2,
  mannequins: [],
  props: [],
  camera: [{ at: 0, position: [0, 1, 4], target: [0, 1, 0], focalLength: 35 }],
  control: { type: 'depth', strength: 1 },
};

describe('blockout frame maths', () => {
  it('rounds the blockout length to whole frames at 24 fps', () => {
    expect(blockoutDurationInFrames({ ...base, seconds: 3 })).toBe(72);
    expect(blockoutDurationInFrames({ ...base, seconds: 124 / 24 })).toBe(124);
    expect(blockoutDurationInFrames({ ...base, seconds: 0.001 })).toBe(1);
  });

  it('interpolates a path linearly between keys and clamps before the first and after the last', () => {
    const mannequin = {
      character: 'mara',
      body: 'male' as const,
      moves: [{ move: 'walk', at: 0 }],
      path: [
        { at: 2, x: 2, z: -1 },
        { at: 0, x: -2, z: 1 },
      ],
      facing: 0,
    };
    expect(mannequinPositionAt(mannequin, -1)).toEqual([-2, 1]);
    expect(mannequinPositionAt(mannequin, 0)).toEqual([-2, 1]);
    expect(mannequinPositionAt(mannequin, 1)).toEqual([0, 0]);
    expect(mannequinPositionAt(mannequin, 2)).toEqual([2, -1]);
    expect(mannequinPositionAt(mannequin, 5)).toEqual([2, -1]);
  });

  it('interpolates camera position, target and focal length between keys', () => {
    const keys = [
      { at: 0, position: [0, 1, 6] as [number, number, number], target: [0, 1, 0] as [number, number, number], focalLength: 30 },
      { at: 4, position: [2, 3, 2] as [number, number, number], target: [1, 0, 0] as [number, number, number], focalLength: 50 },
    ];
    expect(cameraAt(keys, -1)).toEqual({ position: [0, 1, 6], target: [0, 1, 0], focalLength: 30 });
    expect(cameraAt(keys, 2)).toEqual({ position: [1, 2, 4], target: [0.5, 0.5, 0], focalLength: 40 });
    expect(cameraAt(keys, 9)).toEqual({ position: [2, 3, 2], target: [1, 0, 0], focalLength: 50 });
  });

  it('turns facing degrees around Y, 0 facing +Z', () => {
    expect(mannequinRotationY(0)).toBeCloseTo(0);
    expect(mannequinRotationY(90)).toBeCloseTo(Math.PI / 2);
    expect(mannequinRotationY(-90)).toBeCloseTo(-Math.PI / 2);
    expect(mannequinRotationY(180)).toBeCloseTo(Math.PI);
  });

  it('uses the catalog move active at the time, loops looping clips and clamps one-shot clips', () => {
    const mannequin = {
      character: 'mara',
      body: 'male' as const,
      moves: [
        { move: 'walk', at: 0 },
        { move: 'idle', at: 2 },
      ],
      path: [{ at: 0, x: 0, z: 0 }],
      facing: 0,
    };
    expect(mannequinMoveAt(mannequin, 0)).toMatchObject({ name: 'walk', clip: 'Walk_Loop', elapsed: 0 });
    expect(mannequinMoveAt(mannequin, 1).elapsed).toBeCloseTo(1);
    expect(mannequinMoveAt(mannequin, 1.333 + 0.25).elapsed).toBeCloseTo(0.25, 3);
    expect(mannequinMoveAt(mannequin, 2)).toMatchObject({ name: 'idle', clip: 'Idle_Loop', elapsed: 0 });
    expect(mannequinMoveAt(mannequin, 3.5).elapsed).toBeCloseTo(1.5);
    const oneShot = { ...mannequin, moves: [{ move: 'point', at: 0 }] };
    expect(mannequinMoveAt(oneShot, 5).elapsed).toBeCloseTo(2);
    expect(() => mannequinMoveAt({ ...mannequin, moves: [{ move: 'moonwalk', at: 0 }] }, 0)).toThrow(
      /unknown mannequin move moonwalk/,
    );
  });

  it('derives the same vertical field of view as three.js setFocalLength on the 35 mm film gauge', () => {
    const aspect = BLOCKOUT_WIDTH / BLOCKOUT_HEIGHT;
    for (const focalLength of [24, 35, 50, 85]) {
      const camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 100);
      camera.setFocalLength(focalLength);
      expect(cameraFov(focalLength, aspect)).toBeCloseTo(camera.fov, 6);
    }
  });

  it('projects a point to its pinhole pixel within 2 px', () => {
    const camera = { position: [0, 1, 4] as [number, number, number], target: [0, 1, 0] as [number, number, number], focalLength: 35 };
    const point: [number, number, number] = [0.5, 1.5, 2];
    const projected = projectPoint(camera, point, BLOCKOUT_WIDTH, BLOCKOUT_HEIGHT);

    // Camera looks along -Z; the 35 mm film gauge gives fx = width * focalLength / 35 = 864 px.
    const fx = (BLOCKOUT_WIDTH * 35) / 35;
    const depth = 4 - point[2];
    const expectedX = BLOCKOUT_WIDTH / 2 + (point[0] / depth) * fx;
    const expectedY = BLOCKOUT_HEIGHT / 2 - ((point[1] - 1) / depth) * fx;
    expect(Math.hypot(projected.x - expectedX, projected.y - expectedY)).toBeLessThanOrEqual(2);
  });

  it('projects a fixture mannequin wrist to its expected pixel within 2 px', async () => {
    const file = join(process.cwd(), 'packages/remotion/public/mannequin/UAL1_Standard.glb');
    const buffer = readFileSync(file);
    const array = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    const gltf = await new Promise<Awaited<ReturnType<GLTFLoader['parseAsync']>>>((resolve, reject) =>
      new GLTFLoader().parse(array, '', resolve, reject),
    );
    const object = gltf.scene;
    const clip = gltf.animations.find((candidate) => candidate.name === 'Idle_Loop');
    expect(clip).toBeDefined();
    const mixer = new THREE.AnimationMixer(object);
    mixer.clipAction(clip!).play();
    mixer.setTime(0.5);
    const mannequin = {
      character: 'mara',
      body: 'male' as const,
      moves: [{ move: 'idle', at: 0 }],
      path: [{ at: 0, x: 0, z: 0 }],
      facing: 0,
    };
    const [x, z] = mannequinPositionAt(mannequin, 0.5);
    object.position.set(x, 0, z);
    object.rotation.set(0, mannequinRotationY(mannequin.facing), 0);
    object.updateMatrixWorld(true);
    const wrist = object.getObjectByName('hand_r');
    expect(wrist).toBeDefined();
    const world = new THREE.Vector3();
    wrist!.getWorldPosition(world);

    const camera = cameraAt(base.camera, 0.5);
    const projected = projectPoint(camera, [world.x, world.y, world.z], BLOCKOUT_WIDTH, BLOCKOUT_HEIGHT);
    const fx = BLOCKOUT_WIDTH; // 35 mm lens on 35 mm film gauge at 864x480 -> 864 px focal length.
    const depth = camera.position[2] - world.z;
    const expectedX = BLOCKOUT_WIDTH / 2 + (world.x / depth) * fx;
    const expectedY = BLOCKOUT_HEIGHT / 2 - ((world.y - camera.position[1]) / depth) * fx;
    expect(Math.hypot(projected.x - expectedX, projected.y - expectedY)).toBeLessThanOrEqual(2);
    expect(projected.x).toBeGreaterThan(0);
    expect(projected.x).toBeLessThan(BLOCKOUT_WIDTH);
  });

  it('plays a catalog clip on the female mesh through the shared 65-joint rig', async () => {
    const load = async (file: string) => {
      const buffer = readFileSync(join(process.cwd(), file));
      const array = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      return new Promise<Awaited<ReturnType<GLTFLoader['parseAsync']>>>((resolve, reject) =>
        new GLTFLoader().parse(array, '', resolve, reject),
      );
    };
    const ual1 = await load('packages/remotion/public/mannequin/UAL1_Standard.glb');
    const female = await load('packages/remotion/public/mannequin/Female Mannequin/Unreal-Godot/Mannequin_F.glb');
    const object = female.scene;
    const wrist = object.getObjectByName('hand_r')!;
    const clip = ual1.animations.find((candidate) => candidate.name === 'Walk_Loop')!;
    const mixer = new THREE.AnimationMixer(object);
    const action = mixer.clipAction(clip);
    action.play();
    mixer.setTime(0);
    object.updateMatrixWorld(true);
    const atStart = new THREE.Vector3();
    wrist.getWorldPosition(atStart);
    mixer.stopAllAction();
    const next = mixer.clipAction(clip);
    next.reset();
    next.play();
    mixer.setTime(0.5);
    object.updateMatrixWorld(true);
    const later = new THREE.Vector3();
    wrist.getWorldPosition(later);
    expect(atStart.distanceTo(later)).toBeGreaterThan(0.05);
  });

  it('takes near and far depth from the floor edge and a visible wall, not from off-frame corners', () => {
    const horizontal: Blockout = {
      ...base,
      seconds: 1 / 24,
      mannequins: [],
      props: [],
      camera: [{ at: 0, position: [0, 1.2, 6], target: [0, 1.2, 0], focalLength: 35 }],
    };
    const floorRange = depthRange(horizontal);
    // Bottom-centre ray: forward depth = eye height / tan(half vertical fov) = 1.2 / (35 / 1.8 / 70).
    expect(floorRange.near).toBeCloseTo(4.32, 2);
    // The floor ends at z = -15, 21 m in front of the camera.
    expect(floorRange.far).toBeCloseTo(21, 2);

    const wallRange = depthRange({
      ...horizontal,
      props: [{ kind: 'plane', position: [0, 5, -5], size: [20, 10, 0], rotation: [0, 0, 0] }],
    });
    expect(wallRange.near).toBeCloseTo(4.32, 2);
    // The wall covers the frame at view depth 11 and occludes the far floor, so it is the far end.
    expect(wallRange.far).toBeCloseTo(11, 2);
    expect(depthBrightness(11, wallRange)).toBeCloseTo(0, 2);
  });

  it('includes a close mannequin surface in the depth range instead of clipping it to white', () => {
    const blockout: Blockout = {
      ...base,
      seconds: 1 / 24,
      mannequins: [
        {
          character: 'mara',
          body: 'male',
          moves: [{ move: 'idle', at: 0 }],
          path: [{ at: 0, x: 0, z: 0 }],
          facing: 0,
        },
      ],
      props: [],
      camera: [{ at: 0, position: [0, 0.6, 1.2], target: [0, 1.2, 0], focalLength: 50 }],
    };
    const range = depthRange(blockout);
    expect(range.near).toBeGreaterThan(0.5);
    expect(range.near).toBeLessThan(1.5);
    expect(range.far).toBeGreaterThan(1.5);
    expect(depthBrightness(range.near, range)).toBeCloseTo(1);
    expect(depthBrightness(range.far, range)).toBeCloseTo(0);
  });

  it('extends the depth range to a fallen mannequin limb outside a standing box', () => {
    const camera = [{ at: 0, position: [0, 0.5, -3] as [number, number, number], target: [0, 0.5, 0] as [number, number, number], focalLength: 35 }];
    const withMove = (move: string): Blockout => ({
      ...base,
      seconds: 2.4,
      mannequins: [
        {
          character: 'mara',
          body: 'male',
          moves: [{ move, at: 0 }],
          path: [{ at: 0, x: 0, z: 0 }],
          facing: 0,
        },
      ],
      props: [],
      camera,
    });
    const idle = depthRange(withMove('idle'));
    const fallen = depthRange(withMove('fall'));
    // The idle near surface is the floor at 1.8 m; the fallen figure reaches towards the camera (z = -1.81).
    expect(idle.near).toBeCloseTo(1.8, 2);
    expect(fallen.near).toBeLessThan(1.5);
    expect(fallen.near).toBeLessThan(idle.near);
  });

  it('normalises depth once for the whole blockout, near bright and linear', () => {
    const blockout: Blockout = {
      ...base,
      seconds: 1,
      props: [{ kind: 'box', position: [0, 0.5, 0], size: [1, 1, 1], rotation: [0, 0, 0] }],
      camera: [
        { at: 0, position: [0, 1.5, 6], target: [0, 0.5, 0], focalLength: 35 },
        { at: 1, position: [0, 1.5, 2.5], target: [0, 0.5, 0], focalLength: 35 },
      ],
    };
    const range = depthRange(blockout);
    expect(range.near).toBeGreaterThan(0);
    expect(range.far).toBeGreaterThan(range.near);
    expect(depthBrightness(range.near, range)).toBeCloseTo(1);
    expect(depthBrightness(range.far, range)).toBeCloseTo(0);
    expect(depthBrightness((range.near + range.far) / 2, range)).toBeCloseTo(0.5);
    expect(depthBrightness(range.near - 1, range)).toBe(1);
    expect(depthBrightness(range.far + 1, range)).toBe(0);
    // The range covers both the near and the far end of the whole camera move, not one frame's box.
    expect(range.near).toBeLessThan(2.5);
    expect(range.far).toBeGreaterThan(6);
    expect(depthRange(blockout)).toEqual(range);
  });
});
