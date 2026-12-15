import { z } from 'zod';
import { ValidationError, type loadModelsConfig } from '@coreslopper/core';
import { itemProvider } from './generate.js';

/**
 * How a failed clip can be repaired instead of generated again (ST-199): by a clip edit of the part that failed, or by
 * a clip dub when the picture is good and the sound is not. `mask` and `face_fix` name the part by a box in fractions
 * of the frame, as a Region Patch does.
 */
export const FixBoxSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().gt(0).max(1), height: z.number().gt(0).max(1) }).strict();

export const FixOperationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('edit'), edit: z.enum(['prompt', 'mask', 'face_fix']), box: FixBoxSchema.optional() }).strict(),
  z.object({ type: z.literal('dub') }).strict(),
]).superRefine((value, context) => {
  if (value.type !== 'edit') return;
  const needsBox = value.edit === 'mask' || value.edit === 'face_fix';
  if (needsBox && !value.box) context.addIssue({ code: 'custom', message: `A fix operation "edit ${value.edit}" needs a box.` });
  if (!needsBox && value.box) context.addIssue({ code: 'custom', message: 'A prompt-only edit takes no box.' });
});

export type FixOperation = z.infer<typeof FixOperationSchema>;

/** The `fix_operation` of an art-director answer; absent for null, an empty object or nothing. */
export function parseFixOperation(value: unknown): FixOperation | undefined {
  if (value === undefined || value === null) return undefined;
  const parsed = FixOperationSchema.safeParse(value);
  if (!parsed.success) throw new ValidationError(`Invalid fix_operation: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`);
  return parsed.data;
}

/** A fix operation belongs to a failed clip only: on a pass, an image or an audio verdict it is an error. */
export function checkFixOperation(verdict: { verdict: 'pass' | 'fail'; fix_operation?: FixOperation | undefined }, kind: 'image' | 'clip' | 'audio'): void {
  if (!verdict.fix_operation) return;
  if (verdict.verdict !== 'fail') throw new ValidationError('A fix_operation belongs to a failed verdict; this one passes.');
  if (kind !== 'clip') throw new ValidationError(`A fix_operation belongs to a clip verdict, not to ${kind === 'audio' ? 'an audio' : 'an image'} verdict.`);
}

/** "Fix: clip edit, mask" / "Fix: clip dub": the line under a verdict's fix prompt. */
export function describeFixOperation(fix: FixOperation): string {
  return fix.type === 'dub' ? 'Fix: clip dub' : `Fix: clip edit, ${fix.edit === 'face_fix' ? 'face fix' : fix.edit === 'mask' ? 'mask' : 'prompt'}`;
}

export interface FixOperationModels {
  edit: boolean;
  dub: boolean;
}

/** Whether the project's `video_edit` and `video_dub` resolve to a model: only then a fix operation is named or run. */
export function fixOperationModels(
  models: Awaited<ReturnType<typeof loadModelsConfig>>,
  config: Parameters<typeof itemProvider>[1],
): FixOperationModels {
  const resolves = (operation: 'editVideo' | 'dubVideo', role: string): boolean => {
    try {
      itemProvider(models, config, { operation, role });
      return true;
    } catch {
      return false;
    }
  };
  return { edit: resolves('editVideo', 'video.edit'), dub: resolves('dubVideo', 'video.dub') };
}

/**
 * The batch item that repairs a failed attempt: the clip operation on the attempt's file (never changed), the verdict's
 * fix prompt as its prompt, the box as its mask.
 */
export function fixItem(fix: FixOperation, input: { source: string; prompt: string; seed?: number }): Record<string, unknown> {
  const common = { source: input.source, prompt: input.prompt, ...(input.seed !== undefined ? { seed: input.seed } : {}) };
  if (fix.type === 'dub') return { operation: 'dubVideo', role: 'video.dub', ...common };
  return { operation: 'editVideo', role: 'video.edit', edit: fix.edit, ...(fix.box ? { box: fix.box } : {}), ...common };
}

