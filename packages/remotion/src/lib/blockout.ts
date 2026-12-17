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

export interface MannequinMoveState extends MannequinMove {
  /** Seconds into the move, wrapped for a looping move and clamped to its end for a one-shot move. */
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

/** The Blockout composition's metadata: the command's explicit frame size and length win over the ST-223 defaults. */
export function blockoutCompositionMetadata(props: {
  blockout: Blockout;
  width?: number;
  height?: number;
  durationInFrames?: number;
}): { durationInFrames: number; fps: number; width: number; height: number } {
  return {
    durationInFrames: props.durationInFrames ?? blockoutDurationInFrames(props.blockout),
    fps: BLOCKOUT_FPS,
    width: props.width ?? BLOCKOUT_WIDTH,
    height: props.height ?? BLOCKOUT_HEIGHT,
  };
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

/** The catalog move active at `t` seconds and the seconds into its move. */
export function mannequinMoveAt(
  mannequin: Pick<BlockoutMannequin, 'moves'>,
  t: number,
): MannequinMoveState {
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

/**
 * Conservative local bounds of the male mannequin mesh over each shipped move (metres, feet at y = 0, facing +Z),
 * measured from the UAL Standard in-place GLBs (ST-221). A move whose pose raises a limb or lays the figure down
 * widens its box, so a limb outside a standing silhouette still contributes to the depth range.
 */
const MANNEQUIN_MOVE_BOUNDS: Readonly<Record<string, { min: Vec3; max: Vec3 }>> = {
  walk: { min: [-0.36, 0, -0.44], max: [0.37, 1.81, 0.53] },
  run: { min: [-0.48, 0.06, -0.83], max: [0.49, 1.73, 0.73] },
  sprint: { min: [-0.48, 0, -0.66], max: [0.48, 1.65, 0.62] },
  idle: { min: [-0.34, 0, -0.33], max: [0.39, 1.78, 0.37] },
  talk: { min: [-0.34, 0, -0.33], max: [0.32, 1.78, 0.42] },
  'sit-down': { min: [-0.34, 0, -0.40], max: [0.39, 1.78, 0.47] },
  sit: { min: [-0.31, 0, -0.40], max: [0.31, 1.44, 0.37] },
  'stand-up': { min: [-0.41, 0, -0.40], max: [0.39, 1.78, 0.43] },
  point: { min: [-0.34, 0, -0.33], max: [0.36, 1.78, 0.70] },
  fall: { min: [-0.70, 0, -1.81], max: [0.48, 1.79, 0.42] },
  punch: { min: [-0.38, 0, -0.34], max: [0.33, 1.71, 0.79] },
  dance: { min: [-0.40, 0, -0.26], max: [0.39, 1.80, 0.40] },
  carry: { min: [-0.37, 0, -0.45], max: [0.38, 1.76, 0.51] },
  'fold-arms': { min: [-0.34, 0, -0.33], max: [0.27, 1.78, 0.37] },
  phone: { min: [-0.41, 0, -0.33], max: [0.32, 1.78, 0.42] },
  'knocked-back': { min: [-0.52, 0, -1.14], max: [0.47, 1.35, 0.80] },
};
const DEFAULT_MANNEQUIN_BOUNDS = { min: [-0.6, 0, -0.6] as Vec3, max: [0.6, 1.9, 0.6] as Vec3 };
const MANNEQUIN_BOUND_PADDING = 0.03;

type RayPrimitive =
  | { kind: 'plane'; inverse: THREE.Matrix4; halfWidth: number; halfHeight: number }
  | { kind: 'box'; inverse: THREE.Matrix4; half: Vec3 }
  | { kind: 'sphere'; inverse: THREE.Matrix4; radii: Vec3 }
  | { kind: 'cylinder'; inverse: THREE.Matrix4; radiusX: number; radiusZ: number; halfHeight: number };

interface LocalRay {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

const RAY_EPSILON = 1e-6;

interface RayInterval {
  enter: number;
  exit: number;
}

function rigidInverse(position: Vec3, rotation: readonly [number, number, number]): THREE.Matrix4 {
  const quaternion = new THREE.Quaternion().setFromEuler(propRotationEuler(rotation));
  return new THREE.Matrix4()
    .compose(new THREE.Vector3(position[0], position[1], position[2]), quaternion, new THREE.Vector3(1, 1, 1))
    .invert();
}

function toLocal(inverse: THREE.Matrix4, origin: Vec3, direction: Vec3, out: LocalRay): void {
  const e = inverse.elements;
  const e0 = e[0]!;
  const e1 = e[1]!;
  const e2 = e[2]!;
  const e4 = e[4]!;
  const e5 = e[5]!;
  const e6 = e[6]!;
  const e8 = e[8]!;
  const e9 = e[9]!;
  const e10 = e[10]!;
  const e12 = e[12]!;
  const e13 = e[13]!;
  const e14 = e[14]!;
  out.ox = e0 * origin[0] + e4 * origin[1] + e8 * origin[2] + e12;
  out.oy = e1 * origin[0] + e5 * origin[1] + e9 * origin[2] + e13;
  out.oz = e2 * origin[0] + e6 * origin[1] + e10 * origin[2] + e14;
  out.dx = e0 * direction[0] + e4 * direction[1] + e8 * direction[2];
  out.dy = e1 * direction[0] + e5 * direction[1] + e9 * direction[2];
  out.dz = e2 * direction[0] + e6 * direction[1] + e10 * direction[2];
}

function propPrimitives(prop: BlockoutProp): RayPrimitive[] {
  const inverse = rigidInverse(prop.position, prop.rotation);
  const [width, height, depth] = prop.size;
  if (prop.kind === 'plane') {
    return [{ kind: 'plane', inverse, halfWidth: width / 2, halfHeight: height / 2 }];
  }
  if (prop.kind === 'box') {
    return [{ kind: 'box', inverse, half: [width / 2, height / 2, depth / 2] }];
  }
  if (prop.kind === 'sphere') {
    return [{ kind: 'sphere', inverse, radii: [width / 2, height / 2, depth / 2] }];
  }
  if (prop.kind === 'cylinder') {
    return [{ kind: 'cylinder', inverse, radiusX: width / 2, radiusZ: depth / 2, halfHeight: height / 2 }];
  }
  const stepDepth = depth / 5;
  const primitives: RayPrimitive[] = [];
  for (let index = 0; index < 5; index += 1) {
    const stepHeight = (height * (index + 1)) / 5;
    const centerY = -height / 2 + stepHeight / 2;
    const centerZ = -depth / 2 + stepDepth * (index + 0.5);
    const stepInverse = new THREE.Matrix4()
      .makeTranslation(0, -centerY, -centerZ)
      .multiply(inverse);
    primitives.push({ kind: 'box', inverse: stepInverse, half: [width / 2, stepHeight / 2, stepDepth / 2] });
  }
  return primitives;
}

function mannequinPrimitive(
  mannequin: BlockoutMannequin,
  moveName: string,
  x: number,
  z: number,
): Extract<RayPrimitive, { kind: 'box' }> {
  const bounds = MANNEQUIN_MOVE_BOUNDS[moveName] ?? DEFAULT_MANNEQUIN_BOUNDS;
  const min: Vec3 = [
    bounds.min[0] - MANNEQUIN_BOUND_PADDING,
    Math.max(0, bounds.min[1] - MANNEQUIN_BOUND_PADDING),
    bounds.min[2] - MANNEQUIN_BOUND_PADDING,
  ];
  const max: Vec3 = [
    bounds.max[0] + MANNEQUIN_BOUND_PADDING,
    bounds.max[1] + MANNEQUIN_BOUND_PADDING,
    bounds.max[2] + MANNEQUIN_BOUND_PADDING,
  ];
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const half: Vec3 = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
  const base = rigidInverse([x, 0, z], [0, mannequin.facing, 0]);
  const inverse = new THREE.Matrix4()
    .makeTranslation(-center[0], -center[1], -center[2])
    .multiply(base);
  return { kind: 'box', inverse, half };
}

function intersectBoxRange(
  primitive: Extract<RayPrimitive, { kind: 'box' }>,
  origin: Vec3,
  direction: Vec3,
  local: LocalRay,
): RayInterval | undefined {
  toLocal(primitive.inverse, origin, direction, local);
  const { ox, oy, oz, dx, dy, dz } = local;
  let tMin = Number.NEGATIVE_INFINITY;
  let tMax = Number.POSITIVE_INFINITY;
  const axes: Array<[number, number, number]> = [
    [ox, dx, primitive.half[0]],
    [oy, dy, primitive.half[1]],
    [oz, dz, primitive.half[2]],
  ];
  for (const [o, d, h] of axes) {
    if (Math.abs(d) < 1e-12) {
      if (o < -h || o > h) return undefined;
      continue;
    }
    let t1 = (-h - o) / d;
    let t2 = (h - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return undefined;
  }
  if (tMax < RAY_EPSILON) return undefined;
  return { enter: Math.max(tMin, RAY_EPSILON), exit: tMax };
}

function intersectPrimitive(
  primitive: RayPrimitive,
  origin: Vec3,
  direction: Vec3,
  local: LocalRay,
): number | undefined {
  toLocal(primitive.inverse, origin, direction, local);
  const { ox, oy, oz, dx, dy, dz } = local;
  if (primitive.kind === 'plane') {
    if (Math.abs(dz) < 1e-12) return undefined;
    const t = -oz / dz;
    if (t <= RAY_EPSILON) return undefined;
    const x = ox + t * dx;
    const y = oy + t * dy;
    if (Math.abs(x) > primitive.halfWidth || Math.abs(y) > primitive.halfHeight) return undefined;
    return t;
  }
  if (primitive.kind === 'box') {
    const interval = intersectBoxRange(primitive, origin, direction, local);
    if (!interval) return undefined;
    return interval.enter > RAY_EPSILON ? interval.enter : interval.exit;
  }
  if (primitive.kind === 'sphere') {
    const rx = primitive.radii[0];
    const ry = primitive.radii[1];
    const rz = primitive.radii[2];
    if (rx <= 1e-9 || ry <= 1e-9 || rz <= 1e-9) return undefined;
    const ax = ox / rx;
    const ay = oy / ry;
    const az = oz / rz;
    const bx = dx / rx;
    const by = dy / ry;
    const bz = dz / rz;
    const a = bx * bx + by * by + bz * bz;
    const b = 2 * (ax * bx + ay * by + az * bz);
    const c = ax * ax + ay * ay + az * az - 1;
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0 || a <= 1e-12) return undefined;
    const root = Math.sqrt(discriminant);
    const t1 = (-b - root) / (2 * a);
    const t2 = (-b + root) / (2 * a);
    if (t1 > RAY_EPSILON) return t1;
    if (t2 > RAY_EPSILON) return t2;
    return undefined;
  }
  const rx = primitive.radiusX;
  const rz = primitive.radiusZ;
  const hy = primitive.halfHeight;
  if (rx <= 1e-9 || rz <= 1e-9 || hy <= 1e-9) return undefined;
  const ax = ox / rx;
  const ay = oy / hy;
  const az = oz / rz;
  const bx = dx / rx;
  const by = dy / hy;
  const bz = dz / rz;
  let best: number | undefined;
  const a = bx * bx + bz * bz;
  if (a > 1e-12) {
    const b = 2 * (ax * bx + az * bz);
    const c = ax * ax + az * az - 1;
    const discriminant = b * b - 4 * a * c;
    if (discriminant >= 0) {
      const root = Math.sqrt(discriminant);
      for (const t of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
        if (t > RAY_EPSILON) {
          const y = ay + t * by;
          if (Math.abs(y) <= 1 + 1e-6) {
            best = best === undefined || t < best ? t : best;
            break;
          }
        }
      }
    }
  }
  if (Math.abs(by) > 1e-12) {
    for (const capY of [-1, 1]) {
      const t = (capY - ay) / by;
      if (t <= RAY_EPSILON || (best !== undefined && t >= best)) continue;
      const x = ax + t * bx;
      const z = az + t * bz;
      if (x * x + z * z <= 1 + 1e-6) best = t;
    }
  }
  return best;
}

function intersectFloor(origin: Vec3, direction: Vec3): number | undefined {
  if (Math.abs(direction[1]) < 1e-12) return undefined;
  const t = -origin[1] / direction[1];
  if (t <= RAY_EPSILON) return undefined;
  const x = origin[0] + direction[0] * t;
  const z = origin[2] + direction[2] * t;
  const half = BLOCKOUT_FLOOR_SIZE / 2;
  if (Math.abs(x) > half || Math.abs(z) > half) return undefined;
  return t;
}

const FLOOR_CORNERS: readonly Vec3[] = [
  [-BLOCKOUT_FLOOR_SIZE / 2, 0, -BLOCKOUT_FLOOR_SIZE / 2],
  [BLOCKOUT_FLOOR_SIZE / 2, 0, -BLOCKOUT_FLOOR_SIZE / 2],
  [BLOCKOUT_FLOOR_SIZE / 2, 0, BLOCKOUT_FLOOR_SIZE / 2],
  [-BLOCKOUT_FLOOR_SIZE / 2, 0, BLOCKOUT_FLOOR_SIZE / 2],
];

/**
 * The corners of the part of the floor inside the camera's frame. View depth is linear over a plane, so the nearest and
 * farthest floor point in frame are among them – a ray grid misses the far edge, which lies between two rows.
 */
function floorCornersInFrame(camera: THREE.PerspectiveCamera): THREE.Vector3[] {
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  let polygon = FLOOR_CORNERS.map((corner) => new THREE.Vector3(...corner));
  for (const plane of frustum.planes) {
    const clipped: THREE.Vector3[] = [];
    polygon.forEach((from, index) => {
      const to = polygon[(index + 1) % polygon.length]!;
      const fromDistance = plane.distanceToPoint(from);
      const toDistance = plane.distanceToPoint(to);
      if (fromDistance >= 0) clipped.push(from);
      if (fromDistance >= 0 !== toDistance >= 0) {
        clipped.push(from.clone().lerp(to, fromDistance / (fromDistance - toDistance)));
      }
    });
    polygon = clipped;
  }
  return polygon;
}

const DEPTH_SAMPLE_COLUMNS = 32;
const DEPTH_SAMPLE_ROWS = 16;

/**
 * Nearest and farthest view distance of the visible surface over every frame of the blockout: the floor's corners in
 * frame and a depth-only ray sample against the floor, the exact prop solids and each mannequin's move bounds. Taking
 * the nearest hit per ray handles occlusion, off-frame geometry and floor/prop intersections; one range is kept for the
 * whole blockout. A mannequin counts with the front and the back of its bounds: its skin lies between them, and a range
 * that ended at the front would clip the figure to black.
 */
function visibleDepthRange(
  blockout: Blockout,
  fps: number,
  width: number,
  height: number,
  durationFrames?: number,
): DepthRange {
  const frames = durationFrames ?? blockoutDurationInFrames(blockout, fps);
  const staticPrimitives = blockout.props.flatMap(propPrimitives);
  const aspect = width / height;
  const local: LocalRay = { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 0 };
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (let frame = 0; frame < frames; frame += 1) {
    const t = frame / fps;
    const cameraState = cameraAt(blockout.camera, t);
    const camera = blockoutCamera(cameraState, width, height);
    const elements = camera.matrixWorld.elements;
    const rightX = elements[0]!;
    const rightY = elements[1]!;
    const rightZ = elements[2]!;
    const upX = elements[4]!;
    const upY = elements[5]!;
    const upZ = elements[6]!;
    const forwardX = -elements[8]!;
    const forwardY = -elements[9]!;
    const forwardZ = -elements[10]!;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const halfWidth = halfHeight * aspect;
    const origin: Vec3 = cameraState.position;
    const dynamicPrimitives: Array<Extract<RayPrimitive, { kind: 'box' }>> = [];
    for (const mannequin of blockout.mannequins) {
      const [x, z] = mannequinPositionAt(mannequin, t);
      const move = mannequinMoveAt(mannequin, t);
      dynamicPrimitives.push(mannequinPrimitive(mannequin, move.name, x, z));
    }

    const addDepth = (depth: number): void => {
      if (depth <= BLOCKOUT_CAMERA_NEAR || depth >= BLOCKOUT_CAMERA_FAR) return;
      if (depth < min) min = depth;
      if (depth > max) max = depth;
    };
    for (const corner of floorCornersInFrame(camera)) {
      const dx = corner.x - origin[0];
      const dy = corner.y - origin[1];
      const dz = corner.z - origin[2];
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const direction: Vec3 = [dx / distance, dy / distance, dz / distance];
      const hidden =
        staticPrimitives.some((primitive) => (intersectPrimitive(primitive, origin, direction, local) ?? Infinity) < distance) ||
        dynamicPrimitives.some((primitive) => (intersectBoxRange(primitive, origin, direction, local)?.enter ?? Infinity) < distance);
      if (!hidden) addDepth(dx * forwardX + dy * forwardY + dz * forwardZ);
    }

    for (let row = 0; row <= DEPTH_SAMPLE_ROWS; row += 1) {
      const ndcY = -1 + (2 * row) / DEPTH_SAMPLE_ROWS;
      const offsetY = ndcY * halfHeight;
      for (let column = 0; column <= DEPTH_SAMPLE_COLUMNS; column += 1) {
        const ndcX = -1 + (2 * column) / DEPTH_SAMPLE_COLUMNS;
        const offsetX = ndcX * halfWidth;
        const dirX = forwardX + rightX * offsetX + upX * offsetY;
        const dirY = forwardY + rightY * offsetX + upY * offsetY;
        const dirZ = forwardZ + rightZ * offsetX + upZ * offsetY;
        const length = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ);
        const direction: Vec3 = [dirX / length, dirY / length, dirZ / length];

        const forwardDot =
          direction[0] * forwardX + direction[1] * forwardY + direction[2] * forwardZ;
        let nearestStatic = Number.POSITIVE_INFINITY;
        const floorHit = intersectFloor(origin, direction);
        if (floorHit !== undefined) nearestStatic = floorHit;
        for (const primitive of staticPrimitives) {
          const hit = intersectPrimitive(primitive, origin, direction, local);
          if (hit !== undefined && hit < nearestStatic) nearestStatic = hit;
        }
        let nearestMannequin: RayInterval | undefined;
        for (const primitive of dynamicPrimitives) {
          const interval = intersectBoxRange(primitive, origin, direction, local);
          if (!interval) continue;
          if (!nearestMannequin || interval.enter < nearestMannequin.enter) nearestMannequin = interval;
        }
        if (nearestMannequin && nearestMannequin.enter < nearestStatic) {
          addDepth(nearestMannequin.enter * forwardDot);
          addDepth(Math.min(nearestMannequin.exit, nearestStatic) * forwardDot);
        } else if (Number.isFinite(nearestStatic)) {
          addDepth(nearestStatic * forwardDot);
        }
      }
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
  options: { fps?: number; width?: number; height?: number; frames?: number } = {},
): DepthRange {
  const fps = options.fps ?? BLOCKOUT_FPS;
  const width = options.width ?? BLOCKOUT_WIDTH;
  const height = options.height ?? BLOCKOUT_HEIGHT;
  const frames = options.frames;
  const key = `${fps}:${width}:${height}:${frames ?? ''}:${JSON.stringify(blockout)}`;
  const cached = depthRangeCache.get(key);
  if (cached) return cached;
  const range = visibleDepthRange(blockout, fps, width, height, frames);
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
