import React from 'react';
import { Composition } from 'remotion';
import { DURATION_FRAMES, FPS, HEIGHT, WIDTH } from './cueSheet.mjs';
import { ShowcaseVideo } from './ShowcaseVideo';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="EdSimzShowcase"
      component={ShowcaseVideo}
      durationInFrames={DURATION_FRAMES}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  );
};
