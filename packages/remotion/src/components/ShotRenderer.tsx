import type { LocalShotProps, ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import { BUILTIN_MOTION, motionPropsFor, renderedMotionComponents } from '@coreslopper/core/browser';
import type { ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';
import { MediaLayer } from './MediaLayer';
import { ShotChimes } from './ShotChimes';
import { TextOverlay } from './TextOverlay';
import { Transition } from './Transition';
import { useBeat, useEnergy } from '../hooks/useTiming';
import { frameHoldOf } from '../lib/prodkit';
import { BUILTIN_REGISTRY, ChatContext } from '../motion/builtins';
import { manifestEntry, motionComponent, overlayComponent, type MotionComponentProps, type MotionRegistry } from '../motion/registry';
import type { VideoProps } from '../types';

interface ShotRendererProps {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  width: number;
  height: number;
  chat?: VideoProps['chat'];
  /** The registry the shot is drawn from: with the workspace's local components in a render (ADR 0065). */
  registry?: MotionRegistry;
  localData?: VideoProps['localData'];
  /** The props of this shot's local components, by name. */
  localProps?: LocalShotProps[string];
}

/** What the motion layers and the overlays of one shot share. */
type ShotFrame = Omit<MotionComponentProps, 'props' | 'layer' | 'children'>;

/**
 * The overlays of a shot (`motion.props.overlay`, checked by validateProdkit), built in and local, in drawing order.
 * The render has already made a local one's props: its `staticProps` and public file paths.
 */
function shotOverlays(shot: ResolvedShot, registry: MotionRegistry): { component: string; props: Record<string, unknown> }[] {
  const list = shot.motion?.props.overlay;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const component = (entry as { component?: unknown } | null)?.component;
    if (typeof component !== 'string' || !overlayComponent(registry, component)) return [];
    const props = (entry as { props?: unknown }).props;
    return [{ component, props: props && typeof props === 'object' && !Array.isArray(props) ? (props as Record<string, unknown>) : {} }];
  });
}

interface MotionLayerProps {
  name: string;
  layer: boolean;
  frame: ShotFrame;
  registry: MotionRegistry;
  localProps: ShotRendererProps['localProps'];
}

/** One motion component of the registry; a name it does not have draws TitleCard. */
function MotionLayer({ name, layer, frame, registry, localProps }: MotionLayerProps) {
  const Component = motionComponent(registry, name) ?? registry.components.TitleCard!;
  // `motion.props` belongs to the built-ins: a local component gets the props the render made for it.
  const local = !Object.hasOwn(BUILTIN_MOTION, name) && manifestEntry(registry, name);
  return <Component {...frame} props={local ? (localProps?.[name] ?? {}) : motionPropsFor(frame.shot, name)} layer={layer} />;
}

export function ShotRenderer({
  shot,
  timing,
  style,
  width,
  height,
  chat,
  registry = BUILTIN_REGISTRY,
  localData = {},
  localProps,
}: ShotRendererProps) {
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
    localData,
    energy,
    beatProgress: beat.progress,
    downbeat: beat.downbeat,
    width,
    height,
  };

  const motion = { frame, registry, localProps };

  const layers: ReactNode[] = [];
  if (shot.source === 'motion') {
    const name = shot.motion?.component ?? 'TitleCard';
    layers.push(<MotionLayer key="motion" name={name} layer={false} {...motion} />);
  } else if (shot.source === 'mixed' && shot.layers) {
    const ordered = [...shot.layers].sort((a, b) => a.zIndex - b.zIndex);
    for (const [index, layer] of ordered.entries()) {
      if (layer.type === 'motion') {
        layers.push(<MotionLayer key={`layer-${index}`} name={layer.component ?? 'Grid'} layer {...motion} />);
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
          {shotOverlays(shot, registry).map((overlay, index) => {
            const Overlay = overlayComponent(registry, overlay.component)!;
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
