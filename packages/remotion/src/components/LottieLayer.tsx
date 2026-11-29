import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import { lottieProps, resolveColorToken } from '@coreslopper/core/browser';
import { Lottie, type LottieAnimationData } from '@remotion/lottie';
import { useEffect, useMemo, useState } from 'react';
import { AbsoluteFill, Freeze, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { lottieBox, lottieFrameAt, tintLottie } from '../lib/lottie';

/**
 * A Lottie animation (ST-090), played through Remotion's `Lottie` component. The JSON is loaded under `delayRender`;
 * the frame shown is `lottieFrameAt` of the shot's frame, held with `Freeze`, so a still and a full render of a frame
 * are the same picture. `tint` recolours a single-colour animation with a style role.
 */
export function LottieLayer({
  shot,
  timing,
  style,
  width,
  height,
}: {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  width: number;
  height: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const props = lottieProps(shot);
  const src = props?.src;
  const [data, setData] = useState<LottieAnimationData | null>(null);
  const [handle] = useState(() => delayRender(`Loading the Lottie animation of ${shot.id}`));

  useEffect(() => {
    if (!src) {
      continueRender(handle);
      return;
    }
    let live = true;
    fetch(staticFile(src))
      .then((response) => {
        if (!response.ok) throw new Error(`Lottie file ${src}: HTTP ${response.status}`);
        return response.json() as Promise<LottieAnimationData>;
      })
      .then((json) => {
        if (!live) return;
        setData(json);
        continueRender(handle);
      })
      .catch((error: unknown) => cancelRender(error));
    return () => {
      live = false;
    };
  }, [handle, src]);

  const tint = props?.tint ? resolveColorToken(style, props.tint, '') : '';
  const animation = useMemo(() => (data && tint ? tintLottie(data, tint) : data), [data, tint]);
  if (!props || !animation) return null;

  const box = lottieBox(animation, props, width, height);
  const lottieFrame = lottieFrameAt({
    frame,
    fps,
    data: animation,
    loop: props.loop,
    playbackRate: props.playbackRate,
    sync: props.sync,
    bpm: timing.bpm,
  });
  return (
    <AbsoluteFill style={{ overflow: 'hidden', pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: box.left, top: box.top, width: box.width, height: box.height }}>
        <Freeze frame={lottieFrame}>
          <Lottie animationData={animation} loop={false} style={{ width: '100%', height: '100%' }} />
        </Freeze>
      </div>
    </AbsoluteFill>
  );
}
