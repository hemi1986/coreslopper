import { withResolvedPalette } from '@coreslopper/core/browser';
import { useMemo } from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { ensureFonts } from './fonts';
import { Grain } from './components/Grain';
import { ShotRenderer } from './components/ShotRenderer';
import { Subtitles } from './components/Subtitles';
import { InkLyrics } from './prodkit/InkLyrics';
import { RENDER_REGISTRY } from './motion/render-registry';
import type { VideoProps } from './types';

export function MusicVideo(input: VideoProps) {
  ensureFonts(input.fonts);
  // Map style.yaml palettes without the standard role names (roles: or name hints).
  const style = useMemo(() => withResolvedPalette(input.style), [input.style]);
  const props = { ...input, style };

  return (
    <AbsoluteFill style={{ backgroundColor: props.style.palette.background }}>
      {props.audioSrc ? <Audio src={staticFile(props.audioSrc)} /> : null}
      {props.postCredits ? (
        <Sequence name="post-credits" from={props.postCredits.fromFrame}>
          <Audio src={staticFile(props.postCredits.src)} />
        </Sequence>
      ) : null}
      {props.shots.map((shot) => (
        <Sequence
          key={shot.id}
          name={shot.id}
          from={shot.startFrame}
          durationInFrames={Math.max(1, shot.durationInFrames)}
        >
          <ShotRenderer
            shot={shot}
            timing={props.timing}
            style={props.style}
            width={props.width}
            height={props.height}
            chat={props.chat}
            terminalRecordings={props.terminalRecordings}
            registry={RENDER_REGISTRY}
            localData={props.localData}
            localProps={props.localProps?.[shot.id]}
          />
        </Sequence>
      ))}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,0.38) 100%)',
          pointerEvents: 'none',
        }}
      />
      <Grain opacity={props.style.motion.grain} />
      {props.inkLyrics ? (
        <InkLyrics
          config={props.inkLyrics}
          timing={props.timing}
          shots={props.shots}
          style={props.style}
          width={props.width}
          height={props.height}
          // The post-credits scene after the song has no lyric text (ADR 0063).
          songEnd={props.postCredits ? props.postCredits.fromFrame / props.fps : undefined}
        />
      ) : null}
      {props.subtitles?.length ? (
        <Subtitles cues={props.subtitles} style={props.style} width={props.width} height={props.height} />
      ) : null}
    </AbsoluteFill>
  );
}
