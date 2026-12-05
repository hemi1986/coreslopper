import type { z } from 'zod';
import { ValidationError, asErrorMessage } from './errors.js';
import { renderedMotionComponents } from './motion-props.js';
import { BUILTIN_MOTION, type MotionManifest } from './motion-registry.js';
import type { Shot } from './schema.js';

/**
 * The values a workspace's local motion components get (ADR 0065): their props in `motion.local` and in the entry of a
 * local overlay in `motion.props.overlay`, and their project data files. Only the manifest's own schemas check them.
 */

/**
 * A value parsed by a schema of the local manifest. The schema is the workspace's own code: one that throws, or checks
 * asynchronously, refuses the value as well (`failed` names it). `refusal` words the first issue and its path.
 */
function parseByLocalSchema(schema: z.ZodType, value: unknown, failed: string, refusal: (path: string[], message: string) => string): unknown {
  let result;
  try {
    result = schema.safeParse(value);
  } catch (error) {
    throw new ValidationError(`${failed}: ${asErrorMessage(error)}.`);
  }
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  throw new ValidationError(refusal(issue.path.map(String), issue.message));
}

/**
 * Checks a value against a local component's props schema; the refusal names `owner` and the field below `field`.
 * A component without a schema takes any value.
 */
export function checkLocalProps(schema: z.ZodType | undefined, value: unknown, owner: string, field: string): void {
  if (!schema) return;
  parseByLocalSchema(schema, value, `${owner} ${field}: its props schema failed`, (path, message) => `${owner} ${[field, ...path].join('.')}: ${message}.`);
}

/** A project data file's content parsed by its schema; the refusal names the file and the field. */
export function parseLocalData(schema: z.ZodType, value: unknown, file: string): unknown {
  return parseByLocalSchema(schema, value, `${file}: its schema failed`, (path, message) =>
    `${path.length ? `${file} ${path.join('.')}` : file}: ${message}.`,
  );
}

/** `motion.local` of a shot against the schema of every local component it renders. */
export function validateLocalProps(shot: Pick<Shot, 'id' | 'source' | 'motion' | 'layers'>, registry: MotionManifest): void {
  for (const component of new Set(renderedMotionComponents(shot))) {
    // A local component never takes a built-in name, so every other name of the registry is a local one.
    if (Object.hasOwn(BUILTIN_MOTION, component)) continue;
    checkLocalProps(registry[component]!.props, shot.motion?.local ?? {}, `Shot "${shot.id}" ${component}`, 'motion.local');
  }
}
