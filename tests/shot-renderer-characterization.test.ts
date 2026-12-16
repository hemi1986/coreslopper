// Characterization of ShotRenderer: which component a motion name draws and with which props, the fallback for a name
// it does not know, the overlays of `motion.props.overlay` and when the text overlay is left out. Every component is
// replaced by a stand-in that records its props; the static server render walks the tree in drawing order.
import { Children, createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedShot } from '@coreslopper/core';
import { ShotRenderer } from '../packages/remotion/src/components/ShotRenderer.tsx';
import { BUILTIN_REGISTRY } from '../packages/remotion/src/motion/builtins.tsx';
import type { MotionComponentProps } from '../packages/remotion/src/motion/registry.ts';
import { defaultVideoProps } from '../packages/remotion/src/types.ts';

const { drawn, standIns } = vi.hoisted(() => {
  const drawn: { name: string; props: Record<string, unknown> }[] = [];
  const standIns = (...names: string[]) =>
    Object.fromEntries(
      names.map((name) => [
        name,
        (props: Record<string, unknown>) => {
          drawn.push({ name, props });
          return null;
        },
      ]),
    );
  return { drawn, standIns };
});

vi.mock('../packages/remotion/src/components/Backdrops.tsx', () =>
  standIns('GlitchBackdrop', 'Grid', 'LyricCard', 'ParticleField', 'Scanlines', 'TitleCard'),
);
vi.mock('../packages/remotion/src/components/ChatWindow.tsx', () => standIns('ChatWindow'));
vi.mock('../packages/remotion/src/components/KineticLyrics.tsx', () => standIns('KineticLyrics'));
vi.mock('../packages/remotion/src/components/LottieLayer.tsx', () => standIns('LottieLayer'));
vi.mock('../packages/remotion/src/components/NeonTorus.tsx', () => standIns('NeonTorus'));
vi.mock('../packages/remotion/src/components/VfxParticles.tsx', () => standIns('VfxParticles'));
vi.mock('../packages/remotion/src/components/MediaLayer.tsx', () => standIns('MediaLayer'));
vi.mock('../packages/remotion/src/components/TextOverlay.tsx', () => standIns('TextOverlay'));
vi.mock('../packages/remotion/src/components/ShotChimes.tsx', () => standIns('ShotChimes'));
vi.mock('../packages/remotion/src/components/Transition.tsx', () => ({
  Transition: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../packages/remotion/src/prodkit/index.ts', () =>
  standIns('BannerText', 'ConflictMarkers', 'DashedNumber', 'EndCard', 'InkStamp', 'NeonSign', 'SpeechBubble', 'TicketType'),
);
vi.mock('../packages/remotion/src/hooks/useTiming.ts', () => ({
  useEnergy: () => 0.7,
  useBeat: () => ({ progress: 0.25, downbeat: true, index: 1 }),
}));

const { style, timing } = defaultVideoProps;
const chat = { cps: 12, hold: 1, messages: [{ id: 'm1', sender: 'Ada', text: 'hi', start: 0, end: 1 }] };

function shot(over: Partial<ResolvedShot>): ResolvedShot {
  return { ...defaultVideoProps.shots[0]!, id: 'shot-007', text: undefined, highlights: [], motion: { props: {} }, ...over };
}

function draw(over: Partial<ResolvedShot>) {
  drawn.length = 0;
  renderToStaticMarkup(createElement(ShotRenderer, { shot: shot(over), timing, style, width: 640, height: 360, chat }));
  return drawn.filter((entry) => entry.name !== 'ShotChimes');
}

const names = (over: Partial<ResolvedShot>) => draw(over).map((entry) => entry.name);
const motion = (component: string, props: Record<string, unknown> = {}): Partial<ResolvedShot> => ({
  source: 'motion',
  motion: { component, props },
});
const mixed = (...components: (string | undefined)[]): Partial<ResolvedShot> => ({
  source: 'mixed',
  layers: components.map((component, zIndex) => ({ type: 'motion', component, zIndex, blend: 'normal' })),
});

beforeEach(() => {
  drawn.length = 0;
});

describe('motion layers', () => {
  const size = { width: 640, height: 360 };
  const frameData = { energy: 0.7, beatProgress: 0.25, downbeat: true };

  it.each(['TitleCard', 'LyricCard', 'GlitchBackdrop', 'ParticleField', 'Grid'])('%s gets the shot id and the beat', (name) => {
    const [first, ...rest] = draw(motion(name));
    expect(rest).toEqual([]);
    expect(first!.name).toBe(name);
    expect(first!.props).toMatchObject({ shotId: 'shot-007', style, ...frameData, ...size });
  });

  it('Scanlines gets the size', () => {
    const [first] = draw(motion('Scanlines'));
    expect(first!.name).toBe('Scanlines');
    expect(first!.props).toMatchObject(size);
  });

  it('ChatWindow gets the shot and the chat', () => {
    const [first] = draw(motion('ChatWindow', { lines: ['m1'] }));
    expect(first!.name).toBe('ChatWindow');
    expect(first!.props).toMatchObject({ shot: { id: 'shot-007' }, chat, style, ...size });
  });

  it('NeonTorus gets the shot, the timing and the energy', () => {
    const [first] = draw(motion('NeonTorus'));
    expect(first!.name).toBe('NeonTorus');
    expect(first!.props).toMatchObject({ shot: { id: 'shot-007' }, timing, style, energy: 0.7, ...size });
  });

  it.each(['VfxParticles', 'LottieLayer', 'KineticLyrics'])('%s gets the shot and the timing', (name) => {
    const [first] = draw(motion(name));
    expect(first!.name).toBe(name);
    expect(first!.props).toMatchObject({ shot: { id: 'shot-007' }, timing, style, ...size });
  });

  it('a motion shot without a component draws TitleCard, a motion layer without one draws Grid', () => {
    expect(names({ source: 'motion', motion: { props: {} } })).toEqual(['TitleCard']);
    expect(names(mixed(undefined, 'Scanlines'))).toEqual(['Grid', 'Scanlines']);
  });

  it.each(['NoSuchThing', 'NeonSign', 'constructor'])('the unknown motion name %s draws TitleCard', (name) => {
    expect(names(motion(name))).toEqual(['TitleCard']);
    expect(names(mixed(name, 'Scanlines'))).toEqual(['TitleCard', 'Scanlines']);
  });

  it('draws the layers of a mixed shot by zIndex', () => {
    expect(
      names({
        source: 'mixed',
        layers: [
          { type: 'motion', component: 'Scanlines', zIndex: 2, blend: 'normal' },
          { type: 'footage', asset: 'a.mp4', zIndex: 1, blend: 'normal' },
          { type: 'motion', component: 'Grid', zIndex: 0, blend: 'normal' },
        ],
      }),
    ).toEqual(['Grid', 'MediaLayer', 'Scanlines']);
  });

  it("gives a shot's media its clip in-point, and none to a mixed shot's layers", () => {
    const single = draw({ source: 'footage', asset: 'a.mp4', clipIn: 2 });
    expect(single.find((entry) => entry.name === 'MediaLayer')!.props.clipIn).toBe(2);

    const mixed = draw({
      source: 'mixed',
      layers: [{ type: 'footage', asset: 'a.mp4', zIndex: 0, blend: 'normal' }],
    });
    expect(mixed.find((entry) => entry.name === 'MediaLayer')!.props.clipIn).toBeUndefined();
  });
});

describe('overlays', () => {
  const all = ['NeonSign', 'BannerText', 'ConflictMarkers', 'DashedNumber', 'SpeechBubble', 'TicketType', 'InkStamp', 'EndCard'];

  it('draws each overlay above the picture in list order with its own props', () => {
    const overlay = all.map((component, index) => ({ component, props: { text: `t${index}` } }));
    const result = draw({ source: 'footage', asset: 'a.mp4', motion: { props: { overlay } } });
    expect(result.map((entry) => entry.name)).toEqual(['MediaLayer', ...all]);
    for (const [index, entry] of result.slice(1).entries()) {
      expect(entry.props).toMatchObject({ shot: { id: 'shot-007' }, timing, style, props: { text: `t${index}` }, width: 640, height: 360 });
    }
  });

  it('gives an overlay without props an empty object', () => {
    const result = draw({ source: 'footage', motion: { props: { overlay: [{ component: 'EndCard' }, { component: 'InkStamp', props: [1] }] } } });
    expect(result.slice(1).map((entry) => entry.props.props)).toEqual([{}, {}]);
  });

  it('leaves out what is no overlay', () => {
    const overlay = [null, { component: 'TitleCard' }, { component: 'Billboard' }, 'EndCard'];
    expect(names({ source: 'footage', motion: { props: { overlay } } })).toEqual(['MediaLayer']);
  });
});

describe('the text overlay', () => {
  it('shows the shot text above the overlays', () => {
    expect(names({ ...motion('Grid', { overlay: [{ component: 'EndCard', props: {} }] }), text: 'Hello' })).toEqual([
      'Grid',
      'EndCard',
      'TextOverlay',
    ]);
  });

  it('is left out for KineticLyrics, which shows the text itself', () => {
    expect(names({ ...motion('KineticLyrics'), text: 'Hello' })).toEqual(['KineticLyrics']);
    expect(names({ ...mixed('Grid', 'KineticLyrics'), text: 'Hello' })).toEqual(['Grid', 'KineticLyrics']);
  });
});

// A workspace's local components in the same renderer (ADR 0065): the manifest's flags place them (ST-112).
describe('media wrappers of a local kit', () => {
  const received: { name: string; children: ReactNode; layer: boolean }[] = [];
  const wrapper = (name: string) => (props: MotionComponentProps) => {
    received.push({ name, children: props.children, layer: props.layer });
    drawn.push({ name, props: {} });
    return createElement('section', { 'data-wrapper': name }, props.children);
  };
  const registry = {
    manifest: { ...BUILTIN_REGISTRY.manifest, One: { wrapsMedia: 'one' as const }, Each: { wrapsMedia: 'each' as const } },
    components: { ...BUILTIN_REGISTRY.components, One: wrapper('One'), Each: wrapper('Each') },
  };

  /** Draws a mixed shot of the layers, each a media asset or a motion component, by zIndex. */
  function compose(...layers: string[]) {
    drawn.length = 0;
    received.length = 0;
    const mixedShot = shot({
      source: 'mixed',
      layers: layers.map((name, zIndex) =>
        name.endsWith('.mp4')
          ? { type: 'footage' as const, asset: name, zIndex, blend: 'normal' }
          : { type: 'motion' as const, component: name, zIndex, blend: 'normal' },
      ),
    });
    renderToStaticMarkup(createElement(ShotRenderer, { shot: mixedShot, timing, style, width: 640, height: 360, registry }));
    return drawn.filter((entry) => entry.name !== 'ShotChimes').map((entry) => (entry.props.asset as string | undefined) ?? entry.name);
  }

  const children = () => received.map((entry) => Children.count(entry.children));

  it('gives a wrapper of one the media below it as one child, and draws each once', () => {
    expect(compose('a.mp4', 'Grid', 'b.mp4', 'One', 'c.mp4')).toEqual(['Grid', 'One', 'a.mp4', 'b.mp4', 'c.mp4']);
    expect(children()).toEqual([1]);
    expect(received[0]!.layer).toBe(true);
  });

  it('gives a wrapper of each every media layer below it as its own child, in order', () => {
    expect(compose('a.mp4', 'b.mp4', 'Each', 'c.mp4')).toEqual(['Each', 'a.mp4', 'b.mp4', 'c.mp4']);
    expect(children()).toEqual([2]);
  });

  it('gives a medium to the lowest wrapper above it only', () => {
    expect(compose('a.mp4', 'Each', 'b.mp4', 'One')).toEqual(['Each', 'a.mp4', 'One', 'b.mp4']);
    expect(children()).toEqual([1, 1]);
  });

  it('gives a wrapper without media below it no children', () => {
    expect(compose('One', 'a.mp4')).toEqual(['One', 'a.mp4']);
    expect(received[0]!.children).toBeUndefined();
  });
});

describe('a local component that draws the text', () => {
  const Words = () => {
    drawn.push({ name: 'Words', props: {} });
    return null;
  };
  const registry = {
    manifest: {
      ...BUILTIN_REGISTRY.manifest,
      Words: { drawsText: true },
      Ticker: { drawsText: true, overlay: true },
    },
    components: { ...BUILTIN_REGISTRY.components, Words, Ticker: Words },
  };

  function textShot(over: Partial<ResolvedShot>) {
    drawn.length = 0;
    const withText = shot({ ...over, text: 'Hello' });
    renderToStaticMarkup(createElement(ShotRenderer, { shot: withText, timing, style, width: 640, height: 360, registry }));
    return drawn.map((entry) => entry.name).filter((name) => name !== 'ShotChimes');
  }

  it('leaves out the text overlay, as a motion shot and as a motion layer', () => {
    expect(textShot(motion('Words'))).toEqual(['Words']);
    expect(textShot(mixed('Grid', 'Words'))).toEqual(['Grid', 'Words']);
  });

  it('leaves out the text overlay when it is a shot overlay', () => {
    expect(textShot(motion('Grid', { overlay: [{ component: 'Ticker' }] }))).toEqual(['Grid', 'Words']);
  });
});
