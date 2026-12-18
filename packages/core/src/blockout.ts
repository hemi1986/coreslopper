/**
 * The pure parts of CMD-RenderBlockout (ST-224): the frame size and length a blockout is rendered at, and the render
 * record written beside it. The CLI reads and renders; the workspace hook checks a blockout with the same rules
 * without rendering.
 */
import { z } from 'zod';
import { h3Frames } from './h3.js';
import { MANNEQUIN_MOVES, mannequinMove } from './mannequin-moves.js';
import type { Blockout, Format } from './schema.js';

/** Blockouts render at MiniMax H3's 24 fps. */
export const BLOCKOUT_FPS = 24;
/** The blockout frame size targets 0.4 megapixels. */
export const BLOCKOUT_TARGET_PIXELS = 400_000;
/** Both sides of the blockout frame are multiples of 32, as MiniMax H3 sizes ask. */
export const BLOCKOUT_SIZE_MULTIPLE = 32;

/** The H3 frame count of a shot, shared with the generated clip so both always have the same length. */
export function blockoutFramesForShot(seconds: number): number {
  return h3Frames(seconds);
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

export const BLOCKOUT_MAX_NAMED_MANNEQUINS = 3;
export const BLOCKOUT_MAX_MANNEQUINS = 6;
export const BLOCKOUT_MAX_PROPS = 20;
export const BLOCKOUT_MIN_STRENGTH = 0;
export const BLOCKOUT_MAX_STRENGTH = 1.5;

/**
 * Every broken invariant of AGG-Blockout for one blockout, each naming the shot and its numbers. Empty when the
 * blockout is valid for rendering.
 */
export function blockoutProblems(input: BlockoutCheckInput): string[] {
  const problems: string[] = [];
  const { shotId, charactersOnScreen, blockout, lengthSeconds } = input;
  const length = `${lengthSeconds.toFixed(2)} s`;
  const outside = (at: number): boolean => !Number.isFinite(at) || at < 0 || at > lengthSeconds + 1e-9;
  const onScreen = new Set(charactersOnScreen);

  // The file's seconds states the length to the frame: seconds × 24 rounds to the frame count (ST-231).
  const frames = Math.round(lengthSeconds * BLOCKOUT_FPS);
  if (!Number.isFinite(blockout.seconds) || Math.round(blockout.seconds * BLOCKOUT_FPS) !== frames) {
    problems.push(
      `${shotId}: seconds is ${blockout.seconds} but the blockout lasts ${(frames / BLOCKOUT_FPS).toFixed(4)} s ` +
        `(${frames} frames at ${BLOCKOUT_FPS} fps)`,
    );
  }

  const namedMannequins = blockout.mannequins.filter((mannequin) => mannequin.character !== undefined);
  const named = new Set(namedMannequins.map((mannequin) => mannequin.character));
  for (const character of onScreen) {
    if (!named.has(character)) {
      problems.push(`${shotId}: the character ${character} is on screen but has no mannequin`);
    }
  }
  const mannequinsPerCharacter = new Map<string, number>();
  for (const mannequin of namedMannequins) {
    mannequinsPerCharacter.set(mannequin.character!, (mannequinsPerCharacter.get(mannequin.character!) ?? 0) + 1);
  }
  for (const [character, count] of mannequinsPerCharacter) {
    if (count > 1 && onScreen.has(character)) {
      problems.push(`${shotId}: the character ${character} has ${count} mannequins, a character on screen has exactly one`);
    }
  }
  for (const mannequin of namedMannequins) {
    if (!onScreen.has(mannequin.character!)) {
      problems.push(`${shotId}: the mannequin ${mannequin.character} is not a character on screen in the shot`);
    }
  }
  if (namedMannequins.length > BLOCKOUT_MAX_NAMED_MANNEQUINS) {
    problems.push(
      `${shotId}: a blockout has at most ${BLOCKOUT_MAX_NAMED_MANNEQUINS} named mannequins, this one has ${namedMannequins.length}`,
    );
  }
  if (blockout.mannequins.length > BLOCKOUT_MAX_MANNEQUINS) {
    problems.push(
      `${shotId}: a blockout has at most ${BLOCKOUT_MAX_MANNEQUINS} mannequins, this one has ${blockout.mannequins.length}`,
    );
  }
  if (blockout.props.length > BLOCKOUT_MAX_PROPS) {
    problems.push(`${shotId}: a blockout has at most ${BLOCKOUT_MAX_PROPS} props, this one has ${blockout.props.length}`);
  }

  const knownMoves = MANNEQUIN_MOVES.map((move) => move.name).join(', ');
  blockout.mannequins.forEach((mannequin, index) => {
    const label = mannequin.character !== undefined ? `mannequin ${mannequin.character}` : `extra mannequin ${index + 1}`;
    for (const move of mannequin.moves) {
      if (!mannequinMove(move.move)) {
        problems.push(`${shotId}: unknown mannequin move ${move.move} (known mannequin moves: ${knownMoves})`);
      }
      if (outside(move.at)) {
        problems.push(`${shotId}: the move ${move.move} at ${move.at} s of ${label} is outside the blockout length ${length}`);
      }
    }
    const moves = [...mannequin.moves].sort((a, b) => a.at - b.at);
    for (let position = 1; position < moves.length; position += 1) {
      const previous = moves[position - 1]!;
      const next = moves[position]!;
      const definition = mannequinMove(previous.move);
      if (!definition) continue;
      if (next.at < previous.at + definition.seconds - 1e-9) {
        problems.push(
          `${shotId}: the moves ${previous.move} at ${previous.at} s and ${next.move} at ${next.at} s of ${label} overlap ` +
            `(${previous.move} lasts ${definition.seconds} s)`,
        );
      }
    }
    for (const key of mannequin.path) {
      if (outside(key.at)) {
        problems.push(`${shotId}: the path point at ${key.at} s of ${label} is outside the blockout length ${length}`);
      }
    }
  });
  for (const key of blockout.camera) {
    if (outside(key.at)) {
      problems.push(`${shotId}: the camera key at ${key.at} s is outside the blockout length ${length}`);
    }
  }

  const strength = blockout.control.strength;
  if (!Number.isFinite(strength) || strength < BLOCKOUT_MIN_STRENGTH || strength > BLOCKOUT_MAX_STRENGTH) {
    problems.push(
      `${shotId}: the control strength ${strength} is outside ${BLOCKOUT_MIN_STRENGTH} to ${BLOCKOUT_MAX_STRENGTH}`,
    );
  }
  return problems;
}
