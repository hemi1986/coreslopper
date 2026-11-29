import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { deflateSync } from 'node:zlib';
import { ValidationError, ensureDir, type ShotMark } from '@coreslopper/core';
import { imageSize } from './clip-options.js';
import { resolveBinary } from './media.js';

// The annotated copy of a shot note's picture (ST-085): the keyframe or still with each mark drawn in as a circle and
// its number in a badge on the circle's upper left, so the agent can look at what the user marked. The picture is
// decoded through the workspace ffmpeg; the circles, the digits (a 5×7 pixel font) and the PNG are drawn here, so no
// font and no ffmpeg text filter is needed.

/** The ring and the badge: a red the agent cannot mistake for the picture, the digit in white. */
const MARK_COLOUR: readonly [number, number, number] = [255, 45, 85];
const DIGIT_COLOUR: readonly [number, number, number] = [255, 255, 255];

/** The digits 1–9 as 5×7 pixel rows, the most significant bit on the left. */
const DIGITS: Record<number, number[]> = {
  1: [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  2: [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
  3: [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  4: [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  5: [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  6: [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  7: [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  8: [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  9: [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
};

/** Whether the digit's glyph has ink at column `gx` (0–4), row `gy` (0–6). */
function digitInk(digit: number, gx: number, gy: number): boolean {
  const rows = DIGITS[digit];
  if (!rows || gx < 0 || gx > 4 || gy < 0 || gy > 6) return false;
  return ((rows[gy]! >> (4 - gx)) & 1) === 1;
}

/** Where a mark lands in pixels: centre, radius, ring width, and the badge with its digit cell size. */
function markGeometry(mark: Pick<ShotMark, 'x' | 'y' | 'r'>, width: number, height: number) {
  const cx = mark.x * width;
  const cy = mark.y * height;
  const radius = mark.r * width;
  const ring = Math.max(2, Math.round(width * 0.004));
  const cell = Math.max(2, Math.round(width * 0.004));
  const badge = Math.ceil((7 * cell) / 2 + cell * 1.5);
  // The badge sits on the ring at its upper left, kept inside the picture.
  const at = Math.SQRT1_2 * radius;
  const bx = Math.min(width - badge, Math.max(badge, cx - at));
  const by = Math.min(height - badge, Math.max(badge, cy - at));
  return { cx, cy, radius, ring, cell, badge, bx, by };
}

function paint(pixels: Buffer, width: number, x: number, y: number, colour: readonly [number, number, number]): void {
  const offset = (y * width + x) * 4;
  pixels[offset] = colour[0];
  pixels[offset + 1] = colour[1];
  pixels[offset + 2] = colour[2];
  pixels[offset + 3] = 255;
}

/** Draw each mark into RGBA pixels: its ring, then its badge with the number, in the order drawn (later ones on top). */
function drawMarks(pixels: Buffer, width: number, height: number, marks: Array<Pick<ShotMark, 'n' | 'x' | 'y' | 'r'>>): void {
  for (const mark of marks) {
    const { cx, cy, radius, ring, cell, badge, bx, by } = markGeometry(mark, width, height);
    const outer = radius + ring / 2;
    const inner = Math.max(0, radius - ring / 2);
    for (let y = Math.max(0, Math.floor(cy - outer)); y <= Math.min(height - 1, Math.ceil(cy + outer)); y++) {
      for (let x = Math.max(0, Math.floor(cx - outer)); x <= Math.min(width - 1, Math.ceil(cx + outer)); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= outer && d >= inner) paint(pixels, width, x, y, MARK_COLOUR);
      }
    }
    const left = Math.round(bx - (5 * cell) / 2);
    const top = Math.round(by - (7 * cell) / 2);
    for (let y = Math.max(0, Math.floor(by - badge)); y <= Math.min(height - 1, Math.ceil(by + badge)); y++) {
      for (let x = Math.max(0, Math.floor(bx - badge)); x <= Math.min(width - 1, Math.ceil(bx + badge)); x++) {
        if (Math.hypot(x + 0.5 - bx, y + 0.5 - by) > badge) continue;
        const ink = digitInk(mark.n, Math.floor((x - left) / cell), Math.floor((y - top) / cell)) && x >= left && y >= top;
        paint(pixels, width, x, y, ink ? DIGIT_COLOUR : MARK_COLOUR);
      }
    }
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** RGBA pixels as an 8-bit PNG (also what the tests write their pictures with). */
export function encodePng(pixels: Buffer, width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) pixels.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** How long one decode may take: well below the review lock's 60 s stale limit, which the send holds. */
const DECODE_TIMEOUT_MS = 30_000;

/** Decode a picture to RGBA pixels through the workspace ffmpeg; a decode that takes longer than 30 s is refused. */
export async function decodeImage(path: string): Promise<{ pixels: Buffer; width: number; height: number }> {
  const { width, height } = imageSize(path);
  const pixels = await new Promise<Buffer>((done, fail) => {
    execFile(
      resolveBinary('ffmpeg'),
      ['-v', 'error', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
      { encoding: 'buffer', maxBuffer: width * height * 4 + 1024, timeout: DECODE_TIMEOUT_MS, killSignal: 'SIGKILL' },
      (error, stdout, stderr) => {
        if (!error) return done(stdout);
        if (error.killed) return fail(new ValidationError(`decoding ${path} took longer than ${DECODE_TIMEOUT_MS / 1000} s`));
        fail(new ValidationError(`${path} cannot be decoded: ${stderr.toString().trim() || error.message}`));
      },
    );
  });
  if (pixels.length !== width * height * 4) throw new ValidationError(`${path} did not decode to ${width}×${height} pixels`);
  return { pixels, width, height };
}

/** Write a copy of `source` with the marks drawn in to `output` (PNG). */
export async function annotateImage(source: string, marks: Array<Pick<ShotMark, 'n' | 'x' | 'y' | 'r'>>, output: string): Promise<void> {
  const { pixels, width, height } = await decodeImage(source);
  drawMarks(pixels, width, height, marks);
  await ensureDir(dirname(output));
  // The round's folder is new; the round file that names this copy is written after it.
  await writeFile(output, encodePng(pixels, width, height));
}
