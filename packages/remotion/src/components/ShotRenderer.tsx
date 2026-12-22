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
import { BUILTIN_REGISTRY, ChatContext, TerminalContext } from '../motion/builtins';
import { manifestEntry, motionComponent, overlayComponent, type MotionComponentProps, type MotionRegistry } from '../motion/registry';
import type { VideoProps } from '../types';

interface ShotRendererProps {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  width: number;
  height: number;
  chat?: VideoProps['chat'];
  terminalRecordings?: VideoProps['terminalRecordings'];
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
  children?: ReactNode;
  frame: ShotFrame;
  registry: MotionRegistry;
  localProps: ShotRendererProps['localProps'];
}

/** One motion component of the registry; a name it does not have draws TitleCard. */
function MotionLayer({ name, layer, children, frame, registry, localProps }: MotionLayerProps) {
  const Component = motionComponent(registry, name) ?? registry.components.TitleCard!;
  // `motion.props` belongs to the built-ins: a local component gets the props the render made for it.
  const local = !Object.hasOwn(BUILTIN_MOTION, name) && manifestEntry(registry, name);
  const props = local ? (localProps?.[name] ?? {}) : motionPropsFor(frame.shot, name);
  return (
    <Component {...frame} props={props} layer={layer}>
      {children}
    </Component>
  );
}

/** One drawn layer of a mixed shot; `media` marks one that a wrapper above it may still take. */
interface DrawnLayer {
  node: ReactNode;
  media: boolean;
}

/**
 * Takes the media layers drawn so far out of `drawn` and returns them as a wrapper's children: stacked as one, or each
 * as its own child, in drawing order. Without any, the wrapper gets no children.
 */
function takeMedia(drawn: DrawnLayer[], wraps: 'one' | 'each'): ReactNode {
  const media = drawn.filter((layer) => layer.media).map((layer) => layer.node);
  drawn.splice(0, drawn.length, ...drawn.filter((layer) => !layer.media));
  if (media.length === 0) return undefined;
  return wraps === 'one' ? <AbsoluteFill>{media}</AbsoluteFill> : media;
}

export function ShotRenderer({
  shot,
  timing,
  style,
  width,
  height,
  chat,
  terminalRecordings,
  registry = BUILTIN_REGISTRY,
  localData = {},
  localProps,
}: ShotRendererProps) {
  const energy = useEnergy(timing, shot.startSeconds);
  const beat = useBeat(timing, shot.startSeconds);
  const isTitleSection = ['intro', 'outro'].some((name) => shot.section.includes(name));
  const variant = shot.source === 'motion' && isTitleSection ? 'title' : 'lyric';
  const overlays = shotOverlays(shot, registry);
  // A component or overlay that shows the shot's text itself (`drawsText`): the text overlay would show it a second time.
  const drawsText = [...renderedMotionComponents(shot), ...overlays.map((overlay) => overlay.component)].some(
    (name) => manifestEntry(registry, name)?.drawsText,
  );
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
    const drawn: DrawnLayer[] = [];
    for (const [index, layer] of ordered.entries()) {
      if (layer.type === 'motion') {
        const name = layer.component ?? 'Grid';
        // A wrapper takes the media below it (`wrapsMedia`), which is then not drawn a second time.
        const wraps = manifestEntry(registry, name)?.wrapsMedia;
        const children = wraps ? takeMedia(drawn, wraps) : undefined;
        const node = (
          <MotionLayer key={`layer-${index}`} name={name} layer {...motion}>
            {children}
          </MotionLayer>
        );
        drawn.push({ node, media: false });
      } else {
        const node = (
          <MediaLayer
            key={`layer-${index}`}
            // An AI-clip layer without its own file plays the shot's `asset` (storyboards before the layer field).
            asset={layer.asset ?? (layer.type === 'ai-clip' ? shot.asset : undefined)}
            style={style}
            width={width}
            height={height}
            description={shot.description}
            focus={shot.focus}
            hold={hold}
          />
        );
        drawn.push({ node, media: true });
      }
    }
    layers.push(...drawn.map((layer) => layer.node));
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
        clipIn={shot.clipIn}
        asRendered={shot.source === 'world'}
      />,
    );
  }

  return (
    <ChatContext.Provider value={chat}>
      <TerminalContext.Provider value={terminalRecordings}>
        <Transition shot={shot}>
          <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
            {layers}
            {overlays.map((overlay, index) => {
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
      </TerminalContext.Provider>
    </ChatContext.Provider>
  );
}
