// A component with a project data file: one bar per level of the project's levels.yaml.
import { AbsoluteFill } from 'remotion';
import type { z } from 'zod';
import type { MotionComponentProps } from '../../packages/remotion/src/motion/registry';
import type { levels } from './manifest';

export function LevelChart({ localData, style }: MotionComponentProps) {
  // A project without levels.yaml has no value for the key.
  const data = localData.levels as z.infer<typeof levels> | undefined;
  return (
    <AbsoluteFill
      style={{ backgroundColor: style.palette.background, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', padding: '5% 0' }}
    >
      {data?.levels.map((level, index) => (
        <div key={index} style={{ width: '20%', height: `${level * 100}%`, margin: '0 2%', backgroundColor: data.colour }} />
      ))}
    </AbsoluteFill>
  );
}
