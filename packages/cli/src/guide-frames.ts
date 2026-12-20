import { basename } from 'node:path';
import type { ResolvedGuideFrame, Shot } from '@coreslopper/core';

/** What the queue and the art director's review agree on about a shot's guide frames (ST-235, ST-239). */

/** The image of a shot's guide frame `n` (from 1), as its keyframe item files it. */
export function guideFrameImage(shot: string, n: number): string {
  return `assets/keyframes/${shot}.guide-${n}.png`;
}

/** A guide frame's second inside its shot's clip, to the millisecond so that float noise (7.1 - 5) does not show. */
export function guideFrameSecond(shot: Pick<Shot, 'clipIn'>, frame: Pick<ResolvedGuideFrame, 'afterStartSeconds'>): number {
  return Math.round(((shot.clipIn ?? 0) + frame.afterStartSeconds) * 1000) / 1000;
}

/** The number (from 1) of the guide frame of `shot` that an image file holds, filed or as an attempt. */
export function guideFrameOf(shot: string, image: string): number | undefined {
  const match = /^(.+)\.guide-([1-3])(?:-a\d+)?\.[a-z0-9]+$/i.exec(basename(image));
  return match?.[1] === shot ? Number(match[2]) : undefined;
}

/** The image of a shot's end keyframe, as its keyframe item files it. */
export function endKeyframeImage(shot: string): string {
  return `assets/keyframes/${shot}.end.png`;
}

/** Whether an image file holds the end keyframe of `shot`, filed or as an attempt. */
export function isEndKeyframeOf(shot: string, image: string): boolean {
  const match = /^(.+)\.end(?:-a\d+)?\.[a-z0-9]+$/i.exec(basename(image));
  return match?.[1] === shot;
}
