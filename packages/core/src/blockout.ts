/**
 * The pure parts of CMD-RenderBlockout (ST-224): the frame size and length a blockout is rendered at, and the render
 * record written beside it. The CLI reads and renders; the workspace hook checks a blockout with the same rules
 * without rendering.
 */
import { z } from 'zod';
import { MANNEQUIN_MOVES, mannequinMove } from './mannequin-moves.js';
import type { Blockout, Format } from './schema.js';

/** Blockouts render at MiniMax H3's 24 fps. */
export const BLOCKOUT_FPS = 24;
/** The blockout frame size targets 0.4 megapixels. */
export const BLOCKOUT_TARGET_PIXELS = 400_000;
/** Both sides of the blockout frame are multiples of 32, as MiniMax H3 sizes ask. */
export const BLOCKOUT_SIZE_MULTIPLE = 32;

/** The H3 frame count: round shot seconds to 24 fps, then up to the next 17n+5, at least 5. */
export function blockoutFramesForShot(seconds: number): number {
  const target = Math.max(5, Math.round(seconds * BLOCKOUT_FPS));
  return target + ((5 - (target % 17) + 17) % 17);
}

/** Width and height at the aspect of `format`, near 0.4 MP, both sides multiples of 32. */
export function blockoutSize(format: Pick<Format, 'width' | 'height'>): { width: number; height: number } {
  const scale = Math.sqrt(BLOCKOUT_TARGET_PIXELS / (format.width * format.height));
  const side = (value: number): number =>
    Math.max(BLOCKOUT_SIZE_MULTIPLE, Math.ceil((value * scale) / BLOCKOUT_SIZE_MULTIPLE) * BLOCKOUT_SIZE_MULTIPLE);
  return { width: side(format.width), height: side(format.height) };
}

/** The render record written beside a rendered blockout, `<shot>.render.json`. */
export const BlockoutRenderRecordSchema = z.object({
  version: z.literal(1).default(1),
  shot: z.string().regex(/^shot-[0-9]{3}$/),
  /** SHA-256 of the blockout file the run rendered. */
  blockoutHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The shot's characters on screen at the render. */
  characters: z.array(z.string().min(1)),
  preview: z.string().min(1),
  depth: z.string().min(1),
  frames: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type BlockoutRenderRecord = z.infer<typeof BlockoutRenderRecordSchema>;

/** What the blockout checks read: the shot, its characters on screen and the blockout's length. */
export interface BlockoutCheckInput {
  shotId: string;
  /** Characters on screen in the shot, in the storyboard's order. */
  charactersOnScreen: readonly string[];
  blockout: Blockout;
  /** Effective blockout length in seconds (the shot length rounded up to 17n+5 frames at 24 fps). */
  lengthSeconds: number;
}

/**
 * Every broken invariant of AGG-Blockout for one blockout, each naming the shot and its numbers. Empty when the
 * blockout is valid for rendering.
 */
export function blockoutProblems(input: BlockoutCheckInput): string[] {
  const problems: string[] = [];
  const { shotId, charactersOnScreen, blockout } = input;
  const named = new Set(
    blockout.mannequins
      .map((mannequin) => mannequin.character)
      .filter((character): character is string => character !== undefined),
  );
  for (const character of charactersOnScreen) {
    if (!named.has(character)) {
      problems.push(`${shotId}: the character ${character} is on screen but has no mannequin`);
    }
  }
  const knownMoves = MANNEQUIN_MOVES.map((move) => move.name).join(', ');
  for (const mannequin of blockout.mannequins) {
    for (const move of mannequin.moves) {
      if (!mannequinMove(move.move)) {
        problems.push(`${shotId}: unknown mannequin move ${move.move} (known mannequin moves: ${knownMoves})`);
      }
    }
  }
  return problems;
}
