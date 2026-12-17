// Shared timing and camera of the ST-220 hand-built blockout scene.
// Imported by both the Remotion composition and the Node pose extractor, so
// the pose video projects the same bones through the same camera.

export const FPS = 24;
export const FRAMES = 124;
export const DURATION = FRAMES / FPS;
export const WIDTH = 864;
export const HEIGHT = 480;

export const STOP_SECONDS = 2.75;
export const CAMERA_FOV = 40;
export const CAMERA_NEAR = 0.2;
export const CAMERA_FAR = 30;
export const CAMERA_FROM_Z = 8.0;
export const CAMERA_TO_Z = 4.6;
export const CAMERA_TARGET = [0, 0.95, 0];

export const MANNEQUIN_START_X = 3.4;
export const MANNEQUIN_STOP_X = 1.05;

// Box as a table between the two mannequins.
export const TABLE = {
  position: [0, 0.36, 0],
  size: [1.0, 0.72, 0.55],
};

export function smooth(u) {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
}

export function cameraPositionAt(t) {
  const u = smooth(t / DURATION);
  return [0, 1.15, CAMERA_FROM_Z + (CAMERA_TO_Z - CAMERA_FROM_Z) * u];
}

export function mannequinXAt(side, t) {
  const u = Math.min(1, Math.max(0, t / STOP_SECONDS));
  const distance = MANNEQUIN_START_X + (MANNEQUIN_STOP_X - MANNEQUIN_START_X) * u;
  return side * distance;
}

// The Quaternius rig faces +Z. The left mannequin (-X) turns to +X, the right to -X.
export function mannequinRotationY(side) {
  return side < 0 ? Math.PI / 2 : -Math.PI / 2;
}

export function actionAt(t) {
  if (t < STOP_SECONDS) return { clip: 'Walk_Loop', elapsed: t };
  return { clip: 'Idle_Loop', elapsed: t - STOP_SECONDS };
}
