import { ValidationError } from './errors.js';
import { MOTION_PROP_KEYS } from './motion-registry.js';

/**
 * Which `motion.props` keys belong to which motion component. A mixed shot's motion layers share one `motion.props`,
 * so every check and every renderer takes its component's props through `motionPropsFor`, the one place that decides
 * the ownership of a key.
 */

/**
 * `motion.props` keys of the prod kit that belong to the shot, not to a motion component: the overlays, the look, the
 * frame hold and the lyric gags (`validateProdkit` checks them). `motionPropsFor` leaves them out of every component's
 * props.
 */
export const PRODKIT_SHOT_KEYS = ['overlay', 'world', 'onTwos', 'frameHold', 'lyrics'] as const;

/** The preset a component plays when a mixed shot's `preset` belongs to another of its layers. */
export const PRESET_FALLBACK: Readonly<Record<string, string>> = { VfxParticles: 'sparks', KineticLyrics: 'rise' };

interface ShotComponents {
  source?: string | undefined;
  motion?: { component?: string | undefined; props?: Record<string, unknown> | undefined } | undefined;
  layers?: ReadonlyArray<{ type?: string | undefined; component?: string | undefined }> | undefined;
}

/**
 * The motion components a shot renders, as `MotionLayer` in ShotRenderer.tsx picks them: `motion.component`
 * (default TitleCard) of a `source: motion` shot, and the component (default Grid) of each `type: motion` layer of a
 * mixed shot. A component named on another source or layer type is not rendered.
 */
export function renderedMotionComponents(shot: ShotComponents): string[] {
  if (shot.source === 'motion') return [shot.motion?.component ?? 'TitleCard'];
  if (shot.source === 'mixed' && shot.layers) {
    return shot.layers.filter((layer) => layer.type === 'motion').map((layer) => layer.component ?? 'Grid');
  }
  return [];
}

/**
 * The names of every component a shot draws: its motion components, and the entries of `motion.props.overlay`, which
 * stand above whatever the shot's source is. What an entry names is checked by `validateProdkit`.
 */
export function drawnComponents(shot: ShotComponents): string[] {
  const overlay = shot.motion?.props?.overlay;
  const overlays = Array.isArray(overlay) ? overlay.map((entry) => (entry as { component?: unknown } | null)?.component) : [];
  return [...renderedMotionComponents(shot), ...overlays.filter((name): name is string => typeof name === 'string')];
}

/** The keys a component owns; a name without props (also `constructor` and the like) owns none. */
function ownedKeys(component: string): readonly string[] {
  return Object.hasOwn(MOTION_PROP_KEYS, component) ? MOTION_PROP_KEYS[component]! : [];
}

/** The rendered components that own `preset`, when more than one of them does. */
function presetContenders(shot: ShotComponents): string[] {
  const contenders = [...new Set(renderedMotionComponents(shot))].filter((name) => ownedKeys(name).includes('preset'));
  return contenders.length > 1 ? contenders : [];
}

/**
 * The component a contested `preset` belongs to: the shot's `motion.component` when it is one of the contenders.
 * Undefined when the preset is not contested or has no owner.
 */
function presetOwner(shot: ShotComponents): string | undefined {
  const contenders = presetContenders(shot);
  const named = shot.motion?.component;
  return named && contenders.includes(named) ? named : undefined;
}

/**
 * The `motion.props` of one component of a shot: the keys it owns, the shot's keys (`chimes`, `postfx`) and any key
 * no rendered component owns, without the prod kit's shot keys (so a strict schema names a misspelt key). A key only another rendered component owns is
 * left out. A contested `preset` goes to its owner; the other layer gets its fallback preset, and without any `preset`
 * every contender gets its fallback.
 */
export function motionPropsFor(shot: ShotComponents, component: string): Record<string, unknown> {
  const props = shot.motion?.props ?? {};
  const own = ownedKeys(component);
  const others = new Set<string>();
  for (const name of new Set(renderedMotionComponents(shot))) {
    if (name !== component) for (const key of ownedKeys(name)) others.add(key);
  }
  const shotKeys: readonly string[] = PRODKIT_SHOT_KEYS;
  const result = Object.fromEntries(
    Object.entries(props).filter(([key]) => !shotKeys.includes(key) && (own.includes(key) || !others.has(key))),
  );
  if (!presetContenders(shot).includes(component)) return result;
  const owner = presetOwner(shot);
  // No preset at all: nothing is contested, each layer plays its default. A preset that is another layer's: the fallback.
  if (!('preset' in props) || (owner && owner !== component)) result.preset = PRESET_FALLBACK[component];
  return result;
}

/**
 * A mixed shot whose layers both take `preset` (VfxParticles and KineticLyrics) and sets it must say whose it is: the
 * shot's `motion.component` names that layer, and the other plays its fallback preset (a warning says which). Without
 * that, the shot is refused. Without a `preset`, nothing is contested and both layers play their defaults.
 */
export function checkMotionPropsOwnership(shot: ShotComponents & { id: string }, warnings: string[]): void {
  const contenders = presetContenders(shot);
  if (contenders.length === 0 || !('preset' in (shot.motion?.props ?? {}))) return;
  const owner = presetOwner(shot);
  if (!owner) {
    throw new ValidationError(
      `Shot "${shot.id}" renders ${contenders.join(' and ')}: both layers read motion.props.preset, and the layers of a mixed shot share their props. Set motion.component to the layer the preset is for; the other layer then plays its default preset.`,
    );
  }
  for (const name of contenders.filter((candidate) => candidate !== owner)) {
    warnings.push(`Shot "${shot.id}": motion.props.preset belongs to ${owner}; the ${name} layer plays its default preset "${PRESET_FALLBACK[name]}".`);
  }
}
