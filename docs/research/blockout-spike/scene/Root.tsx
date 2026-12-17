import React from 'react';
import { Composition } from 'remotion';
import { Blockout } from './Blockout';
import { FPS, FRAMES, HEIGHT, WIDTH } from './blockout.mjs';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="Blockout"
      component={Blockout as any}
      durationInFrames={FRAMES}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
      defaultProps={{ mode: 'grey' as const }}
    />
  );
};
