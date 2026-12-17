import React, { useMemo } from 'react';
import * as THREE from 'three';
import { useLoader, useThree } from '@react-three/fiber';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AbsoluteFill, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import type { Blockout as BlockoutSpec, BlockoutMannequin, BlockoutProp } from '@coreslopper/core';
import {
  BLOCKOUT_CAMERA_FAR,
  BLOCKOUT_CAMERA_NEAR,
  BLOCKOUT_FLOOR_SIZE,
  cameraAt,
  cameraFov,
  depthRange,
  mannequinMoveAt,
  mannequinPositionAt,
  mannequinRotationY,
  propRotationEuler,
  type CameraFrameState,
  type DepthRange,
} from './lib/blockout';
import type { BlockoutPass, BlockoutProps } from './types';

const STEP_COUNT = 5;

function makeDepthMaterial(range: DepthRange): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  material.toneMapped = false;
  const span = Math.max(range.far - range.near, 1e-6);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNear = { value: range.near };
    shader.uniforms.uRange = { value: span };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvDepth = -mvPosition.z;');
    shader.fragmentShader = `
      uniform float uNear;
      uniform float uRange;
      varying float vDepth;
      void main() {
        float t = clamp((vDepth - uNear) / uRange, 0.0, 1.0);
        gl_FragColor = vec4(vec3(1.0 - t), 1.0);
      }
    `;
  };
  material.customProgramCacheKey = () => `blockout-linear-depth-${range.near.toFixed(6)}-${range.far.toFixed(6)}`;
  return material;
}

function greyMaterial(shade: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: shade, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
}

function CameraRig({ state, width, height }: { state: CameraFrameState; width: number; height: number }) {
  const { camera } = useThree();
  const perspective = camera as THREE.PerspectiveCamera;
  const aspect = width / height;
  perspective.position.set(state.position[0], state.position[1], state.position[2]);
  perspective.fov = cameraFov(state.focalLength, aspect);
  perspective.aspect = aspect;
  perspective.near = BLOCKOUT_CAMERA_NEAR;
  perspective.far = BLOCKOUT_CAMERA_FAR;
  perspective.lookAt(state.target[0], state.target[1], state.target[2]);
  perspective.updateProjectionMatrix();
  perspective.updateMatrixWorld(true);
  return null;
}

function MannequinView({
  mannequin,
  time,
  source,
  animations,
  material,
}: {
  mannequin: BlockoutMannequin;
  time: number;
  source: GLTF;
  animations: ReadonlyMap<string, THREE.AnimationClip>;
  material: THREE.Material;
}) {
  const object = useMemo(() => {
    const cloned = cloneSkeleton(source.scene);
    cloned.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = material;
        mesh.frustumCulled = false;
      }
    });
    return cloned;
  }, [source, material]);
  const mixer = useMemo(() => new THREE.AnimationMixer(object), [object]);

  const moveState = mannequinMoveAt(mannequin, time);
  const animation = animations.get(moveState.clip);
  if (!animation) throw new Error(`mannequin animation ${moveState.clip} is missing from the library`);
  mixer.stopAllAction();
  const running = mixer.clipAction(animation);
  running.reset();
  running.setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY);
  running.clampWhenFinished = false;
  running.play();
  // A one-shot move holds its last pose; stay a hair inside its end so a looping animation does not wrap to the start.
  const elapsed = moveState.loops ? moveState.elapsed : Math.min(moveState.elapsed, Math.max(0, moveState.seconds - 1e-4));
  mixer.setTime(elapsed);

  const [x, z] = mannequinPositionAt(mannequin, time);
  object.position.set(x, 0, z);
  object.rotation.set(0, mannequinRotationY(mannequin.facing), 0);
  object.updateMatrixWorld(true);
  return <primitive object={object} />;
}

function Mannequins({
  blockout,
  time,
  material,
}: {
  blockout: BlockoutSpec;
  time: number;
  material: THREE.Material;
}) {
  const ual1 = useLoader(GLTFLoader, staticFile('mannequin/UAL1_Standard.glb'));
  const ual2 = useLoader(GLTFLoader, staticFile('mannequin/UAL2_Standard.glb'));
  const female = useLoader(GLTFLoader, staticFile('mannequin/Female Mannequin/Unreal-Godot/Mannequin_F.glb'));
  const animations = useMemo(
    () =>
      new Map<string, THREE.AnimationClip>(
        [...ual1.animations, ...ual2.animations].map((animation) => [animation.name, animation]),
      ),
    [ual1, ual2],
  );
  return (
    <>
      {blockout.mannequins.map((mannequin, index) => (
        <MannequinView
          key={`${mannequin.character ?? 'extra'}-${index}`}
          mannequin={mannequin}
          time={time}
          source={mannequin.body === 'female' ? female : ual1}
          animations={animations}
          material={material}
        />
      ))}
    </>
  );
}

function PropView({ prop, material }: { prop: BlockoutProp; material: THREE.Material }) {
  const rotation = propRotationEuler(prop.rotation);
  const [width, height, depth] = prop.size;
  return (
    <group position={prop.position} rotation={[rotation.x, rotation.y, rotation.z]}>
      {prop.kind === 'box' ? (
        <mesh material={material}>
          <boxGeometry args={[width, height, depth]} />
        </mesh>
      ) : null}
      {prop.kind === 'cylinder' ? (
        <mesh material={material} scale={[width, height, depth]}>
          <cylinderGeometry args={[0.5, 0.5, 1, 32]} />
        </mesh>
      ) : null}
      {prop.kind === 'sphere' ? (
        <mesh material={material} scale={[width, height, depth]}>
          <sphereGeometry args={[0.5, 32, 24]} />
        </mesh>
      ) : null}
      {prop.kind === 'plane' ? (
        <mesh material={material}>
          <planeGeometry args={[width, height]} />
        </mesh>
      ) : null}
      {prop.kind === 'stairs'
        ? Array.from({ length: STEP_COUNT }, (_, index) => {
            const stepDepth = depth / STEP_COUNT;
            const stepHeight = (height * (index + 1)) / STEP_COUNT;
            return (
              <mesh
                key={index}
                material={material}
                position={[0, -height / 2 + stepHeight / 2, -depth / 2 + stepDepth * (index + 0.5)]}
              >
                <boxGeometry args={[width, stepHeight, stepDepth]} />
              </mesh>
            );
          })
        : null}
    </group>
  );
}

function Scene({
  blockout,
  pass,
  time,
  fps,
  width,
  height,
  durationInFrames,
}: {
  blockout: BlockoutSpec;
  pass: BlockoutPass;
  time: number;
  fps: number;
  width: number;
  height: number;
  durationInFrames: number;
}) {
  const range = useMemo(
    () => depthRange(blockout, { fps, width, height, frames: durationInFrames }),
    [blockout, fps, width, height, durationInFrames],
  );
  const depthMaterial = useMemo(() => makeDepthMaterial(range), [range]);
  const mannequinMaterial = useMemo(
    () => (pass === 'depth' ? depthMaterial : greyMaterial(0x9a9a9a)),
    [pass, depthMaterial],
  );
  const propMaterial = useMemo(
    () => (pass === 'depth' ? depthMaterial : greyMaterial(0x7d7d7d)),
    [pass, depthMaterial],
  );
  const floorMaterial = useMemo(
    () => (pass === 'depth' ? depthMaterial : greyMaterial(0x5c5c5c)),
    [pass, depthMaterial],
  );
  const cameraState = cameraAt(blockout.camera, time);

  return (
    <>
      <color attach="background" args={[pass === 'depth' ? '#000000' : '#d8d8d8']} />
      {pass === 'preview' ? (
        <>
          <ambientLight intensity={1.3} />
          <directionalLight position={[3, 6, 6]} intensity={2} />
          <directionalLight position={[-4, 3, 2]} intensity={0.8} />
        </>
      ) : null}
      <CameraRig state={cameraState} width={width} height={height} />
      {blockout.mannequins.length > 0 ? (
        <Mannequins blockout={blockout} time={time} material={mannequinMaterial} />
      ) : null}
      {blockout.props.map((prop, index) => (
        <PropView key={index} prop={prop} material={propMaterial} />
      ))}
      <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} material={floorMaterial}>
        <planeGeometry args={[BLOCKOUT_FLOOR_SIZE, BLOCKOUT_FLOOR_SIZE]} />
      </mesh>
    </>
  );
}

/**
 * The composition every blockout is rendered with (ADR 0073 decisions 1 and 2, ST-223): `preview` draws the grey
 * mannequins, props and neutral floor under simple light; `depth` draws the scene greyscale, near bright, linear in
 * view distance and normalised once over the whole blockout. Every frame is a pure function of `useCurrentFrame()`.
 */
export function Blockout({ blockout, pass }: BlockoutProps) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const time = frame / fps;
  const initial = cameraAt(blockout.camera, time);
  const background = pass === 'depth' ? '#000000' : '#d8d8d8';

  return (
    <AbsoluteFill style={{ backgroundColor: background }}>
      <ThreeCanvas
        width={width}
        height={height}
        camera={{
          fov: cameraFov(initial.focalLength, width / height),
          position: initial.position,
          near: BLOCKOUT_CAMERA_NEAR,
          far: BLOCKOUT_CAMERA_FAR,
        }}
        gl={{ antialias: true }}
        style={{ position: 'absolute', inset: 0 }}
      >
        <Scene
          blockout={blockout}
          pass={pass}
          time={time}
          fps={fps}
          width={width}
          height={height}
          durationInFrames={durationInFrames}
        />
      </ThreeCanvas>
    </AbsoluteFill>
  );
}
