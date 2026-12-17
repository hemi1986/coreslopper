// Evaluate the Quaternius mannequins' bones per frame and project them in the
// OpenPose COCO-18 body order (the order SDPoseDrawKeypoints draws) to pixels.
//
// Usage: node extract-pose.mjs <path-to-UAL1_Standard.glb> [out.json]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  CAMERA_FAR,
  CAMERA_FOV,
  CAMERA_NEAR,
  CAMERA_TARGET,
  FPS,
  FRAMES,
  HEIGHT,
  WIDTH,
  actionAt,
  cameraPositionAt,
  mannequinRotationY,
  mannequinXAt,
} from './blockout.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const glbPath = process.argv[2] ?? join(here, '..', 'public', 'UAL1_Standard.glb');
const outPath = process.argv[3] ?? join(here, 'pose-frames.json');

const data = readFileSync(glbPath);
const arrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
const gltf = await new Promise((resolve, reject) =>
  new GLTFLoader().parse(arrayBuffer, '', resolve, reject),
);

const clips = new Map(gltf.animations.map((clip) => [clip.name, clip]));
const instances = [-1, 1].map((side) => {
  const object = cloneSkeleton(gltf.scene);
  const mixer = new THREE.AnimationMixer(object);
  return { side, object, mixer };
});

function worldPosition(object, boneName, out = new THREE.Vector3()) {
  return object.getObjectByName(boneName).getWorldPosition(out);
}

/** COCO-18 OpenPose order with the 18 DWPose limb colours. */
function bodyKeypoints(instance, camera) {
  const o = instance.object;
  const p = (name) => worldPosition(o, name, new THREE.Vector3());
  const head = o.getObjectByName('Head');
  const headPos = new THREE.Vector3();
  head.getWorldPosition(headPos);
  const q = new THREE.Quaternion();
  head.getWorldQuaternion(q);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const atHead = (r, u, f) =>
    headPos.clone().addScaledVector(right, r).addScaledVector(up, u).addScaledVector(forward, f);

  const points = [
    atHead(0, 0.12, 0.16), // 0 Nose
    p('neck_01'), // 1 Neck
    p('upperarm_r'), // 2 RShoulder
    p('lowerarm_r'), // 3 RElbow
    p('hand_r'), // 4 RWrist
    p('upperarm_l'), // 5 LShoulder
    p('lowerarm_l'), // 6 LElbow
    p('hand_l'), // 7 LWrist
    p('thigh_r'), // 8 RHip
    p('calf_r'), // 9 RKnee
    p('foot_r'), // 10 RAnkle
    p('thigh_l'), // 11 LHip
    p('calf_l'), // 12 LKnee
    p('foot_l'), // 13 LAnkle
    atHead(-0.045, 0.19, 0.13), // 14 REye (character right is local -X)
    atHead(0.045, 0.19, 0.13), // 15 LEye
    atHead(-0.10, 0.16, 0.02), // 16 REar
    atHead(0.10, 0.16, 0.02), // 17 LEar
  ];
  const kp = new Array(18);
  for (let i = 0; i < 18; i += 1) {
    const v = points[i].clone().project(camera);
    kp[i] = [(v.x * 0.5 + 0.5) * WIDTH, (1 - (v.y * 0.5 + 0.5)) * HEIGHT, 1];
  }
  return kp;
}

const camera = new THREE.PerspectiveCamera(CAMERA_FOV, WIDTH / HEIGHT, CAMERA_NEAR, CAMERA_FAR);
const frames = [];
for (let frame = 0; frame < FRAMES; frame += 1) {
  const t = frame / FPS;
  const camPos = cameraPositionAt(t);
  camera.position.set(camPos[0], camPos[1], camPos[2]);
  camera.lookAt(CAMERA_TARGET[0], CAMERA_TARGET[1], CAMERA_TARGET[2]);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const people = instances.map((instance) => {
    const { object, mixer, side } = instance;
    object.position.set(mannequinXAt(side, t), 0, 0);
    object.rotation.set(0, mannequinRotationY(side), 0);
    const { clip: clipName, elapsed } = actionAt(t);
    const clip = clips.get(clipName);
    mixer.stopAllAction();
    const action = mixer.clipAction(clip);
    action.reset();
    action.play();
    mixer.setTime(elapsed % clip.duration);
    object.updateMatrixWorld(true);
    return { keypoints: bodyKeypoints(instance, camera).flat() };
  });

  frames.push({ frame, canvas_width: WIDTH, canvas_height: HEIGHT, people });
}

writeFileSync(outPath, `${JSON.stringify({ frames }, null, 0)}\n`);
console.log(`wrote ${frames.length} pose frames to ${outPath}`);
