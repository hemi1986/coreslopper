import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import { motionPropsFor, renderedMotionComponents } from '@coreslopper/core/browser';
import type { ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';
import { MediaLayer } from './MediaLayer';
import { ShotChimes } from './ShotChimes';
import { TextOverlay } from './TextOverlay';
import { Transition } from './Transition';
import { useBeat, useEnergy } from '../hooks/useTiming';
import { frameHoldOf } from '../lib/prodkit';
import { BUILTIN_REGISTRY, ChatContext } from '../motion/builtins';
import { manifestEntry, motionComponent, overlayComponent, type MotionComponentProps } from '../motion/registry';
import type { VideoProps } from '../types';

interface ShotRendererProps {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  width: number;
  height: number;
  chat?: VideoProps['chat'];
}

/** What the motion layers and the overlays of one shot share. */
type ShotFrame = Omit<MotionComponentProps, 'props' | 'layer' | 'children'>;

/** The overlays of a shot (`motion.props.overlay`, checked by validateProdkit), in drawing order. */
function shotOverlays(shot: ResolvedShot): { component: string; props: Record<string, unknown> }[] {
  const list = shot.motion?.props.overlay;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const component = (entry as { component?: unknown } | null)?.component;
    if (typeof component !== 'string' || !overlayComponent(BUILTIN_REGISTRY, component)) return [];
    const props = (entry as { props?: unknown }).props;
    return [{ component, props: props && typeof props === 'object' && !Array.isArray(props) ? (props as Record<string, unknown>) : {} }];
  });
}

/** One motion component of the registry; a name it does not have draws TitleCard. */
function MotionLayer({ name, layer, frame }: { name: string; layer: boolean; frame: ShotFrame }) {
  const Component = motionComponent(BUILTIN_REGISTRY, name) ?? BUILTIN_REGISTRY.components.TitleCard!;
  return <Component {...frame} props={motionPropsFor(frame.shot, name)} layer={layer} />;
}

export function ShotRenderer({ shot, timing, style, width, height, chat }: ShotRendererProps) {
  const energy = useEnergy(timing, shot.startSeconds);
  const beat = useBeat(timing, shot.startSeconds);
  const isTitleSection = ['intro', 'outro'].some((name) => shot.section.includes(name));
  const variant = shot.source === 'motion' && isTitleSection ? 'title' : 'lyric';
  // A component that shows the shot's text itself (`drawsText`): the text overlay would show it a second time.
  const drawsText = renderedMotionComponents(shot).some((name) => manifestEntry(BUILTIN_REGISTRY, name)?.drawsText);
  // `motion.props.onTwos`: the shot's media holds every frame for `frameHold` frames (default 2).
  const hold = frameHoldOf(shot);
  const frame: ShotFrame = {
    shot,
    timing,
    style,
    localData: {},
    energy,
    beatProgress: beat.progress,
    downbeat: beat.downbeat,
    width,
    height,
  };

  const layers: ReactNode[] = [];
  if (shot.source === 'motion') {
    layers.push(<MotionLayer key="motion" name={shot.motion?.component ?? 'TitleCard'} layer={false} frame={frame} />);
  } else if (shot.source === 'mixed' && shot.layers) {
    const ordered = [...shot.layers].sort((a, b) => a.zIndex - b.zIndex);
    for (const [index, layer] of ordered.entries()) {
      if (layer.type === 'motion') {
        layers.push(<MotionLayer key={`layer-${index}`} name={layer.component ?? 'Grid'} layer frame={frame} />);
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
    <ChatContext.Provider value={chat}>
      <Transition shot={shot}>
        <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
          {layers}
          {shotOverlays(shot).map((overlay, index) => {
            const Overlay = overlayComponent(BUILTIN_REGISTRY, overlay.component)!;
            return <Overlay key={`overlay-${index}`} {...frame} props={overlay.props} layer />;
          })}
          {shot.text && !drawsText ? (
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
    </ChatContext.Provider>
  );
}
