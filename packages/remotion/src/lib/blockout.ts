/**
 * Pure frame maths of the Blockout composition (ST-223): key interpolation for paths and the camera, catalog move
 * evaluation at an absolute time, camera projection with the 35 mm film gauge, and the whole-blockout depth range.
 * Everything is a function of the frame's time only, so a frame rendered alone equals the same frame of a full render.
 */
import * as THREE from 'three';
import {
  mannequinMove,
  type Blockout,
  type BlockoutCameraKey,
  type BlockoutMannequin,
  type BlockoutProp,
  type MannequinMove,
} from '@coreslopper/core/browser';

export const BLOCKOUT_FPS = 24;
/** Default width and height: 16:9 near 0.4 MP, both sides multiples of 32, as the ST-220 spike used. */
export const BLOCKOUT_WIDTH = 864;
export const BLOCKOUT_HEIGHT = 480;
export const BLOCKOUT_CAMERA_NEAR = 0.05;
export const BLOCKOUT_CAMERA_FAR = 500;
/** Side of the neutral floor plane in metres. */
export const BLOCKOUT_FLOOR_SIZE = 30;
/** three.js' default film gauge in millimetres (`PerspectiveCamera.filmGauge`). */
export const BLOCKOUT_FILM_GAUGE = 35;

export type Vec3 = [number, number, number];

export interface CameraFrameState {
  position: Vec3;
  target: Vec3;
  focalLength: number;
}

export interface MannequinActionState extends MannequinMove {
  /** Seconds into the clip, wrapped for a looping clip and clamped to its end for a one-shot clip. */
  elapsed: number;
}

export interface DepthRange {
  /** View distance of the nearest visible surface of the whole blockout. */
  near: number;
  /** View distance of the farthest visible surface of the whole blockout. */
  far: number;
}

/** Frames of a blockout at `fps`: its `seconds` rounded to whole frames, at least one. */
export function blockoutDurationInFrames(blockout: Pick<Blockout, 'seconds'>, fps = BLOCKOUT_FPS): number {
  return Math.max(1, Math.round(blockout.seconds * fps));
}

const DEG_TO_RAD = Math.PI / 180;

export function mannequinRotationY(facingDegrees: number): number {
  return facingDegrees * DEG_TO_RAD;
}

export function propRotationEuler(rotation: readonly [number, number, number]): THREE.Euler {
  return new THREE.Euler(rotation[0] * DEG_TO_RAD, rotation[1] * DEG_TO_RAD, rotation[2] * DEG_TO_RAD, 'XYZ');
}

/** The mannequin's floor position at `t` seconds: linear between path keys, clamped outside them. */
export function mannequinPositionAt(
  mannequin: Pick<BlockoutMannequin, 'path'>,
  t: number,
): [number, number] {
  const keys = [...mannequin.path].sort((a, b) => a.at - b.at);
  const first = keys[0];
  if (!first) return [0, 0];
  if (t <= first.at) return [first.x, first.z];
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i]!;
    const b = keys[i + 1]!;
    if (t <= b.at) {
      const span = b.at - a.at;
      const u = span <= 0 ? 1 : (t - a.at) / span;
      return [a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u];
    }
  }
  const last = keys.at(-1)!;
  return [last.x, last.z];
}

/** Camera position, target and focal length at `t` seconds: linear between keys, clamped outside them. */
export function cameraAt(keys: readonly BlockoutCameraKey[], t: number): CameraFrameState {
  const sorted = [...keys].sort((a, b) => a.at - b.at);
  const first = sorted[0];
  if (!first) throw new Error('A blockout needs at least one camera key');
  const mix = (a: BlockoutCameraKey, b: BlockoutCameraKey, u: number): CameraFrameState => ({
    position: [
      a.position[0] + (b.position[0] - a.position[0]) * u,
      a.position[1] + (b.position[1] - a.position[1]) * u,
      a.position[2] + (b.position[2] - a.position[2]) * u,
    ],
    target: [
      a.target[0] + (b.target[0] - a.target[0]) * u,
      a.target[1] + (b.target[1] - a.target[1]) * u,
      a.target[2] + (b.target[2] - a.target[2]) * u,
    ],
    focalLength: a.focalLength + (b.focalLength - a.focalLength) * u,
  });
  if (t <= first.at) return { position: [...first.position], target: [...first.target], focalLength: first.focalLength };
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (t <= b.at) {
      const span = b.at - a.at;
      const u = span <= 0 ? 1 : (t - a.at) / span;
      return mix(a, b, u);
    }
  }
  const last = sorted.at(-1)!;
  return { position: [...last.position], target: [...last.target], focalLength: last.focalLength };
}

/** Vertical field of view in degrees of a focal length on three.js' 35 mm film gauge for an aspect ratio. */
export function cameraFov(focalLength: number, aspect: number): number {
  const filmHeight = BLOCKOUT_FILM_GAUGE / Math.max(aspect, 1);
  return THREE.MathUtils.radToDeg(2 * Math.atan((0.5 * filmHeight) / focalLength));
}

/** Build the three.js camera for a blockout camera state and frame size. */
export function blockoutCamera(
  state: CameraFrameState,
  width: number,
  height: number,
): THREE.PerspectiveCamera {
  const aspect = width / height;
  const camera = new THREE.PerspectiveCamera(
    cameraFov(state.focalLength, aspect),
    aspect,
    BLOCKOUT_CAMERA_NEAR,
    BLOCKOUT_CAMERA_FAR,
  );
  camera.position.set(state.position[0], state.position[1], state.position[2]);
  camera.lookAt(state.target[0], state.target[1], state.target[2]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

/** Project a world point into pixel coordinates (x right, y down) of a width x height frame. */
export function projectPoint(
  state: CameraFrameState,
  point: readonly [number, number, number],
  width: number,
  height: number,
): { x: number; y: number } {
  const camera = blockoutCamera(state, width, height);
  const projected = new THREE.Vector3(point[0], point[1], point[2]).project(camera);
  return {
    x: (projected.x * 0.5 + 0.5) * width,
    y: (1 - (projected.y * 0.5 + 0.5)) * height,
  };
}

/** The catalog move active at `t` seconds and the seconds into its clip. */
export function mannequinActionAt(
  mannequin: Pick<BlockoutMannequin, 'moves'>,
  t: number,
): MannequinActionState {
  const moves = [...mannequin.moves].sort((a, b) => a.at - b.at);
  const first = moves[0];
  if (!first) throw new Error('A mannequin needs at least one move');
  let current = first;
  for (const entry of moves) {
    if (entry.at <= t) current = entry;
    else break;
  }
  const move = mannequinMove(current.move);
  if (!move) throw new Error(`unknown mannequin move ${current.move}`);
  const since = Math.max(0, t - current.at);
  const elapsed = move.loops ? since % move.seconds : Math.min(since, move.seconds);
  return { ...move, elapsed };
}

/** The elements of one prop: its bounding box corners for depth extents and its unit geometry for the scene. */
function propCorners(prop: Pick<BlockoutProp, 'position' | 'size' | 'rotation'>): Vec3[] {
  const half: Vec3 = [prop.size[0] / 2, prop.size[1] / 2, prop.size[2] / 2];
  const euler = propRotationEuler(prop.rotation);
  const corners: Vec3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const v = new THREE.Vector3(sx * half[0], sy * half[1], sz * half[2]).applyEuler(euler);
        corners.push([prop.position[0] + v.x, prop.position[1] + v.y, prop.position[2] + v.z]);
      }
    }
  }
  return corners;
}

function floorCorners(): Vec3[] {
  const half = BLOCKOUT_FLOOR_SIZE / 2;
  const points: Vec3[] = [];
  const steps = 12;
  for (let ix = 0; ix <= steps; ix += 1) {
    for (let iz = 0; iz <= steps; iz += 1) {
      points.push([-half + (ix / steps) * half * 2, 0, -half + (iz / steps) * half * 2]);
    }
  }
  return points;
}

function mannequinCorners(mannequin: Pick<BlockoutMannequin, 'path'>, t: number): Vec3[] {
  const [x, z] = mannequinPositionAt(mannequin, t);
  // A generous, axis-aligned body box: 1.83 m tall, 0.6 m around the body so raised limbs stay inside.
  const points: Vec3[] = [];
  for (const dx of [-0.6, 0.6]) {
    for (const y of [0, 1.9]) {
      for (const dz of [-0.6, 0.6]) points.push([x + dx, y, z + dz]);
    }
  }
  return points;
}

function visibleDepthRange(
  blockout: Blockout,
  fps: number,
  width: number,
  height: number,
): DepthRange {
  const frames = blockoutDurationInFrames(blockout, fps);
  const staticPoints: Vec3[] = [...floorCorners(), ...blockout.props.flatMap(propCorners)];
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const view = new THREE.Vector3();
  const clip = new THREE.Vector3();
  for (let frame = 0; frame < frames; frame += 1) {
    const t = frame / fps;
    const camera = blockoutCamera(cameraAt(blockout.camera, t), width, height);
    const points: Vec3[] = [...staticPoints];
    for (const mannequin of blockout.mannequins) points.push(...mannequinCorners(mannequin, t));
    for (const point of points) {
      view.set(point[0], point[1], point[2]).applyMatrix4(camera.matrixWorldInverse);
      if (!(view.z < -BLOCKOUT_CAMERA_NEAR && view.z > -BLOCKOUT_CAMERA_FAR)) continue;
      clip.set(view.x, view.y, view.z).applyMatrix4(camera.projectionMatrix);
      if (Math.abs(clip.x) > 1 || Math.abs(clip.y) > 1) continue;
      const depth = -view.z;
      if (depth < min) min = depth;
      if (depth > max) max = depth;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { near: BLOCKOUT_CAMERA_NEAR, far: BLOCKOUT_CAMERA_FAR };
  }
  if (max <= min) max = min + 1;
  return { near: min, far: max };
}

const depthRangeCache = new Map<string, DepthRange>();

/**
 * Nearest and farthest view distance of a visible surface over the whole blockout (all frames), so the depth pass
 * keeps one linear near-bright scale instead of normalising each frame on its own.
 */
export function depthRange(
  blockout: Blockout,
  options: { fps?: number; width?: number; height?: number } = {},
): DepthRange {
  const fps = options.fps ?? BLOCKOUT_FPS;
  const width = options.width ?? BLOCKOUT_WIDTH;
  const height = options.height ?? BLOCKOUT_HEIGHT;
  const key = `${fps}:${width}:${height}:${JSON.stringify(blockout)}`;
  const cached = depthRangeCache.get(key);
  if (cached) return cached;
  const range = visibleDepthRange(blockout, fps, width, height);
  depthRangeCache.set(key, range);
  return range;
}

/** Linear near-bright brightness (0..1) of a view distance in the blockout's depth range. */
export function depthBrightness(depth: number, range: DepthRange): number {
  const span = range.far - range.near;
  if (span <= 0) return depth <= range.near ? 1 : 0;
  const t = Math.min(1, Math.max(0, (depth - range.near) / span));
  return 1 - t;
}
