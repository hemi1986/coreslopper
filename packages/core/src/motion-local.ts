import type { z } from 'zod';
import { ValidationError, asErrorMessage } from './errors.js';
import { renderedMotionComponents } from './motion-props.js';
import { BUILTIN_MOTION, type MotionManifest } from './motion-registry.js';
import type { Shot } from './schema.js';

/**
 * The props of a workspace's local motion components (ADR 0065): `motion.local`, and the entry of a local overlay in
 * `motion.props.overlay`. Only the component's own schema checks them.
 */

/**
 * Checks a value against a local component's props schema; the refusal names `owner` and the field below `field`.
 * A component without a schema takes any value. The schema is the workspace's own code: one that throws, or checks
 * asynchronously, refuses the shot as well.
 */
export function checkLocalProps(schema: z.ZodType | undefined, value: unknown, owner: string, field: string): void {
  if (!schema) return;
  let result;
  try {
    result = schema.safeParse(value);
  } catch (error) {
    throw new ValidationError(`${owner} ${field}: its props schema failed: ${asErrorMessage(error)}.`);
  }
  if (result.success) return;
  const issue = result.error.issues[0]!;
  throw new ValidationError(`${owner} ${[field, ...issue.path.map(String)].join('.')}: ${issue.message}.`);
}

/** `motion.local` of a shot against the schema of every local component it renders. */
export function validateLocalProps(shot: Pick<Shot, 'id' | 'source' | 'motion' | 'layers'>, registry: MotionManifest): void {
  for (const component of new Set(renderedMotionComponents(shot))) {
    // A local component never takes a built-in name, so every other name of the registry is a local one.
    if (Object.hasOwn(BUILTIN_MOTION, component)) continue;
    checkLocalProps(registry[component]!.props, shot.motion?.local ?? {}, `Shot "${shot.id}" ${component}`, 'motion.local');
  }
}
