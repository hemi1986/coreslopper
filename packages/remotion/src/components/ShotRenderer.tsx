import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import { renderedMotionComponents, type OverlayComponent } from '@coreslopper/core/browser';
import type { ComponentType, ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';
import { GlitchBackdrop, Grid, LyricCard, ParticleField, Scanlines, TitleCard } from './Backdrops';
import { ChatWindow } from './ChatWindow';
import { KineticLyrics } from './KineticLyrics';
import { LottieLayer } from './LottieLayer';
import { MediaLayer } from './MediaLayer';
import { NeonTorus } from './NeonTorus';
import { ShotChimes } from './ShotChimes';
import { TextOverlay } from './TextOverlay';
import { VfxParticles } from './VfxParticles';
import { Transition } from './Transition';
import { useBeat, useEnergy } from '../hooks/useTiming';
import { frameHoldOf } from '../lib/prodkit';
import {
  BannerText,
  ConflictMarkers,
  DashedNumber,
  EndCard,
  InkStamp,
  NeonSign,
  SpeechBubble,
  TicketType,
  type OverlayProps,
} from '../prodkit';
import type { VideoProps } from '../types';

interface ShotRendererProps {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  width: number;
  height: number;
  chat?: VideoProps['chat'];
}

/** The prod kit's overlay components, drawn above any shot source from `motion.props.overlay`. */
const OVERLAYS: Record<OverlayComponent, ComponentType<OverlayProps>> = {
  NeonSign,
  BannerText,
  ConflictMarkers,
  DashedNumber,
  SpeechBubble,
  TicketType,
  InkStamp,
  EndCard,
};

/** The overlays of a shot (`motion.props.overlay`, checked by validateProdkit), in drawing order. */
function shotOverlays(shot: ResolvedShot): { component: OverlayComponent; props: Record<string, unknown> }[] {
  const list = shot.motion?.props.overlay;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const component = (entry as { component?: unknown } | null)?.component;
    if (typeof component !== 'string' || !(component in OVERLAYS)) return [];
    const props = (entry as { props?: unknown }).props;
    return [{ component: component as OverlayComponent, props: props && typeof props === 'object' && !Array.isArray(props) ? (props as Record<string, unknown>) : {} }];
  });
}

function MotionLayer({
  name,
  shot,
  timing,
  style,
  energy,
  beatProgress,
  downbeat,
  width,
  height,
  chat,
}: {
  name: string;
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  energy: number;
  beatProgress: number;
  downbeat: boolean;
  width: number;
  height: number;
  chat?: VideoProps['chat'];
}) {
  const props = {
    shotId: shot.id,
    style,
    energy,
    beatProgress,
    downbeat,
    width,
    height,
  };
  switch (name) {
    case 'LyricCard':
      return <LyricCard {...props} />;
    case 'GlitchBackdrop':
      return <GlitchBackdrop {...props} />;
    case 'ParticleField':
      return <ParticleField {...props} />;
    case 'Grid':
      return <Grid {...props} />;
    case 'Scanlines':
      return <Scanlines width={width} height={height} />;
    case 'ChatWindow':
      return <ChatWindow shot={shot} chat={chat} style={style} width={width} height={height} />;
    case 'NeonTorus':
      return <NeonTorus shot={shot} timing={timing} style={style} energy={energy} width={width} height={height} />;
    case 'VfxParticles':
      return <VfxParticles shot={shot} timing={timing} style={style} width={width} height={height} />;
    case 'LottieLayer':
      return <LottieLayer shot={shot} timing={timing} style={style} width={width} height={height} />;
    case 'KineticLyrics':
      return <KineticLyrics shot={shot} timing={timing} style={style} width={width} height={height} />;
    case 'TitleCard':
    default:
      return <TitleCard {...props} />;
  }
}

export function ShotRenderer({ shot, timing, style, width, height, chat }: ShotRendererProps) {
  const energy = useEnergy(timing, shot.startSeconds);
  const beat = useBeat(timing, shot.startSeconds);
  const isTitleSection = ['intro', 'outro'].some((name) => shot.section.includes(name));
  const variant = shot.source === 'motion' && isTitleSection ? 'title' : 'lyric';
  // KineticLyrics animates the shot's text itself; the overlay would show it a second time.
  const kinetic = renderedMotionComponents(shot).includes('KineticLyrics');
  // `motion.props.onTwos`: the shot's media holds every frame for `frameHold` frames (default 2).
  const hold = frameHoldOf(shot);

  const layers: ReactNode[] = [];
  if (shot.source === 'motion') {
    layers.push(
      <MotionLayer
        key="motion"
        name={shot.motion?.component ?? 'TitleCard'}
        shot={shot}
        timing={timing}
        style={style}
        energy={energy}
        beatProgress={beat.progress}
        downbeat={beat.downbeat}
        width={width}
        height={height}
        chat={chat}
      />,
    );
  } else if (shot.source === 'mixed' && shot.layers) {
    const ordered = [...shot.layers].sort((a, b) => a.zIndex - b.zIndex);
    for (const [index, layer] of ordered.entries()) {
      if (layer.type === 'motion') {
        layers.push(
          <MotionLayer
            key={`layer-${index}`}
            name={layer.component ?? 'Grid'}
            shot={shot}
            timing={timing}
            style={style}
            energy={energy}
            beatProgress={beat.progress}
            downbeat={beat.downbeat}
            width={width}
            height={height}
            chat={chat}
          />,
        );
      } else {
        layers.push(
          <MediaLayer
            key={`layer-${index}`}
            asset={layer.asset}
            style={style}
            width={width}
            height={height}
            description={shot.description}
            focus={shot.focus}
            hold={hold}
          />,
        );
      }
    }
  } else {
    layers.push(
      <MediaLayer
        key="media"
        asset={shot.asset}
        style={style}
        width={width}
        height={height}
        description={shot.description}
        focus={shot.focus}
        hold={hold}
      />,
    );
  }

  return (
    <Transition shot={shot}>
      <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
        {layers}
        {shotOverlays(shot).map((overlay, index) => {
          const Overlay = OVERLAYS[overlay.component];
          return <Overlay key={`overlay-${index}`} shot={shot} timing={timing} style={style} props={overlay.props} width={width} height={height} />;
        })}
        {shot.text && !kinetic ? (
          <TextOverlay
            text={shot.text}
            highlights={shot.highlights}
            section={shot.section}
            timing={timing}
            shotStartSeconds={shot.startSeconds}
            shotEndSeconds={shot.endSeconds}
            style={style}
            width={width}
            height={height}
            variant={variant}
          />
        ) : null}
        <ShotChimes shot={shot} />
      </AbsoluteFill>
    </Transition>
  );
}
