import React, { useMemo } from 'react';
import * as THREE from 'three';
import { useLoader, useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AbsoluteFill, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import {
  CAMERA_FAR,
  CAMERA_FOV,
  CAMERA_NEAR,
  CAMERA_TARGET,
  HEIGHT,
  TABLE,
  WIDTH,
  actionAt,
  cameraPositionAt,
  mannequinRotationY,
  mannequinXAt,
} from './blockout.mjs';
import poseFrames from './pose-frames.json';

export type BlockoutMode = 'grey' | 'depth' | 'pose';

// The 18 DWPose / OpenPose COCO body limb colours (comfy_extras/pose/keypoint_draw.py).
const LIMB_COLORS = [
  [255, 0, 0],
  [255, 85, 0],
  [255, 170, 0],
  [255, 255, 0],
  [170, 255, 0],
  [85, 255, 0],
  [0, 255, 0],
  [0, 255, 85],
  [0, 255, 170],
  [0, 255, 255],
  [0, 170, 255],
  [0, 85, 255],
  [0, 0, 255],
  [85, 0, 255],
  [170, 0, 255],
  [255, 0, 255],
  [255, 0, 170],
  [255, 0, 85],
].map(([r, g, b]) => `rgb(${r}, ${g}, ${b})`);

// 0-indexed body and head edges, in the order of keypoint_draw.py's body_limbSeq then head_edges.
const LIMBS: Array<[number, number]> = [
  [1, 2],
  [1, 5],
  [2, 3],
  [3, 4],
  [5, 6],
  [6, 7],
  [1, 8],
  [8, 9],
  [9, 10],
  [1, 11],
  [11, 12],
  [12, 13],
  [1, 0],
  [0, 14],
  [14, 16],
  [0, 15],
  [15, 17],
];

function makeDepthMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  material.toneMapped = false;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNear = { value: CAMERA_NEAR };
    shader.uniforms.uFar = { value: CAMERA_FAR };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvDepth = -mvPosition.z;');
    shader.fragmentShader = `
      uniform float uNear;
      uniform float uFar;
      varying float vDepth;
      void main() {
        float d = clamp((vDepth - uNear) / (uFar - uNear), 0.0, 1.0);
        gl_FragColor = vec4(vec3(1.0 - d), 1.0);
      }
    `;
  };
  material.customProgramCacheKey = () => 'blockout-linear-depth-near-bright';
  return material;
}

function greyMaterial(shade: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: shade, roughness: 0.9, metalness: 0 });
}

function Mannequin({
  gltf,
  side,
  time,
  mode,
  depthMaterial,
}: {
  gltf: any;
  side: -1 | 1;
  time: number;
  mode: 'grey' | 'depth';
  depthMaterial: THREE.Material;
}) {
  const object = useMemo(() => {
    const cloned = cloneSkeleton(gltf.scene);
    cloned.traverse((child: any) => {
      if (child.isMesh) {
        child.material = mode === 'depth' ? depthMaterial : greyMaterial(0x9a9a9a);
        child.frustumCulled = false;
      }
    });
    return cloned;
  }, [gltf, mode, depthMaterial]);
  const mixer = useMemo(() => new THREE.AnimationMixer(object), [object]);
  const clips = useMemo(
    () => new Map<string, THREE.AnimationClip>(gltf.animations.map((clip: THREE.AnimationClip) => [clip.name, clip])),
    [gltf],
  );

  const { clip: clipName, elapsed } = actionAt(time);
  const clip = clips.get(clipName) as THREE.AnimationClip;
  mixer.stopAllAction();
  const action = mixer.clipAction(clip);
  action.reset();
  action.play();
  mixer.setTime(elapsed % clip.duration);
  object.position.set(mannequinXAt(side, time), 0, 0);
  object.rotation.set(0, mannequinRotationY(side), 0);
  object.updateMatrixWorld(true);
  return <primitive object={object} />;
}

function CameraRig({ time }: { time: number }) {
  const { camera } = useThree();
  const [x, y, z] = cameraPositionAt(time);
  camera.position.set(x, y, z);
  camera.lookAt(CAMERA_TARGET[0], CAMERA_TARGET[1], CAMERA_TARGET[2]);
  camera.updateProjectionMatrix();
  return null;
}

function Scene({ mode }: { mode: 'grey' | 'depth' }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;
  const gltf = useLoader(GLTFLoader, staticFile('UAL1_Standard.glb'));
  const depthMaterial = useMemo(() => makeDepthMaterial(), []);
  const tableSize = TABLE.size;
  const tablePos = TABLE.position;
  const boxMaterial = useMemo(
    () => (mode === 'depth' ? depthMaterial : greyMaterial(0x7d7d7d)),
    [mode, depthMaterial],
  );
  const groundMaterial = useMemo(
    () => (mode === 'depth' ? depthMaterial : greyMaterial(0x5c5c5c)),
    [mode, depthMaterial],
  );

  return (
    <>
      <color attach="background" args={[mode === 'depth' ? '#000000' : '#d8d8d8']} />
      {mode === 'grey' ? (
        <>
          <ambientLight intensity={1.3} />
          <directionalLight position={[3, 6, 6]} intensity={2.0} />
          <directionalLight position={[-4, 3, 2]} intensity={0.8} />
        </>
      ) : null}
      <CameraRig time={time} />
      <Mannequin gltf={gltf} side={-1} time={time} mode={mode} depthMaterial={depthMaterial} />
      <Mannequin gltf={gltf} side={1} time={time} mode={mode} depthMaterial={depthMaterial} />
      <mesh position={tablePos as [number, number, number]} material={boxMaterial}>
        <boxGeometry args={tableSize as [number, number, number]} />
      </mesh>
      <mesh position={[0, -0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} material={groundMaterial}>
        <planeGeometry args={[30, 30]} />
      </mesh>
    </>
  );
}

function PoseVideo() {
  const frame = useCurrentFrame();
  const data = (poseFrames as any).frames[frame];

  return (
    <AbsoluteFill style={{ backgroundColor: '#000000' }}>
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        {data.people.map((person: any, personIndex: number) => {
          const kp = person.keypoints as number[];
          const pt = (i: number): [number, number] => [kp[i * 3], kp[i * 3 + 1]];
          return (
            <g key={personIndex}>
              {LIMBS.map(([a, b], limbIndex) => {
                const [x1, y1] = pt(a);
                const [x2, y2] = pt(b);
                return (
                  <line
                    key={limbIndex}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={LIMB_COLORS[limbIndex % LIMB_COLORS.length]}
                    strokeWidth={7}
                    strokeLinecap="round"
                  />
                );
              })}
              {Array.from({ length: 18 }, (_, i) => {
                const [x, y] = pt(i);
                return (
                  <circle
                    key={i}
                    cx={x}
                    cy={y}
                    r={4}
                    fill={LIMB_COLORS[i % LIMB_COLORS.length]}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
}

export function Blockout({ mode }: { mode: BlockoutMode }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (mode === 'pose') return <PoseVideo />;

  return (
    <AbsoluteFill style={{ backgroundColor: mode === 'depth' ? '#000000' : '#d8d8d8' }}>
      <ThreeCanvas
        width={WIDTH}
        height={HEIGHT}
        camera={{ position: cameraPositionAt(frame / fps), fov: CAMERA_FOV, near: CAMERA_NEAR, far: CAMERA_FAR }}
        gl={{ antialias: true }}
        style={{ position: 'absolute', inset: 0 }}
      >
        <Scene mode={mode} />
      </ThreeCanvas>
    </AbsoluteFill>
  );
}
