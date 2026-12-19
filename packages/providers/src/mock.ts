import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { silentWav } from './http.js';
import type { Provider, ProviderInput, ProviderOutput } from './types.js';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function colorFromSeed(seed: number, index: number): string {
  const hue = (seed * 37 + index * 61) % 360;
  return `hsl(${hue} 80% 55%)`;
}

function placeholderSvg(input: ProviderInput, label: string): string {
  const width = input.width ?? 1024;
  const height = input.height ?? 576;
  const colors = [0, 1, 2].map((index) => colorFromSeed(input.seed, index));
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${colors[0]}"/>
      <stop offset="55%" stop-color="${colors[1]}"/>
      <stop offset="100%" stop-color="${colors[2]}"/>
    </linearGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#g)"/>
  <rect width="${width}" height="${height}" fill="url(#grid)"/>
  <text x="${width / 2}" y="${height / 2 - 18}" font-family="monospace" font-size="${Math.round(width / 26)}" fill="white" text-anchor="middle" opacity="0.92">${escapeXml(label)}</text>
  <text x="${width / 2}" y="${height / 2 + 34}" font-family="monospace" font-size="${Math.round(width / 52)}" fill="white" text-anchor="middle" opacity="0.7">${escapeXml(input.model)}</text>
  <text x="${width / 2}" y="${height / 2 + 78}" font-family="monospace" font-size="${Math.round(width / 64)}" fill="white" text-anchor="middle" opacity="0.55">seed ${input.seed}</text>
</svg>
`;
}

async function writePlaceholder(input: ProviderInput, label: string, suffix: string): Promise<ProviderOutput> {
  await mkdir(input.outputDir, { recursive: true });
  const path = join(input.outputDir, `mock-${input.seed}-${suffix}.svg`);
  await writeFile(path, placeholderSvg(input, label), 'utf8');
  return { files: [path], raw: { mock: true, label, model: input.model } };
}

/**
 * Length of a mock take without an explicit duration: about 14 characters per
 * second plus a short lead, so mock speech has realistic, deterministic lengths.
 */
export function mockAudioSeconds(text: string): number {
  const characters = [...text.trim()].length;
  return Math.round((0.5 + characters * 0.07) * 100) / 100;
}

export class MockProvider implements Provider {
  readonly name = 'mock';

  async generateImage(input: ProviderInput): Promise<ProviderOutput> {
    return writePlaceholder(input, 'MOCK IMAGE', 'image');
  }

  async editImage(input: ProviderInput): Promise<ProviderOutput> {
    return writePlaceholder(input, 'MOCK EDIT', 'edit');
  }

  async textToVideo(input: ProviderInput): Promise<ProviderOutput> {
    return writePlaceholder(input, `MOCK T2V ${input.durationSeconds ?? 5}s`, 'clip');
  }

  /** The clip it is given, unchanged: a Ripple keeps a clip's frames, length and sound, so the mock files a real clip. */
  async rippleVideo(input: ProviderInput): Promise<ProviderOutput> {
    if (!input.rippleClip) return writePlaceholder(input, `MOCK RIPPLE at ${input.rippleAtSeconds ?? 0}s`, 'clip');
    await mkdir(input.outputDir, { recursive: true });
    const path = join(input.outputDir, `mock-${input.seed}-ripple${extname(input.rippleClip) || '.mp4'}`);
    await copyFile(input.rippleClip, path);
    return { files: [path], raw: { mock: true, label: 'MOCK RIPPLE', model: input.model } };
  }

  async imageToVideo(input: ProviderInput): Promise<ProviderOutput> {
    return writePlaceholder(input, `MOCK CLIP ${input.durationSeconds ?? 5}s`, 'clip');
  }

  async firstLastFrameToVideo(input: ProviderInput): Promise<ProviderOutput> {
    if ((input.references ?? []).length < 2) {
      throw new Error('firstLastFrameToVideo requires a start frame and an end frame.');
    }
    return writePlaceholder(input, `MOCK FLF ${input.durationSeconds ?? 5}s`, 'clip');
  }

  async referenceToVideo(input: ProviderInput): Promise<ProviderOutput> {
    if ((input.references ?? []).length < 1) throw new Error('referenceToVideo requires at least one reference image.');
    return writePlaceholder(input, `MOCK REF2V ${input.durationSeconds ?? 5}s`, 'clip');
  }

  async lipSync(input: ProviderInput): Promise<ProviderOutput> {
    if (!input.references?.[0]) throw new Error('lipSync requires a face reference image.');
    if (!input.audio) throw new Error('lipSync requires an audio file.');
    return writePlaceholder(input, `MOCK LIPSYNC ${input.durationSeconds ?? '?'}s`, 'lipsync');
  }

  async generateAudio(input: ProviderInput): Promise<ProviderOutput> {
    await mkdir(input.outputDir, { recursive: true });
    const path = join(input.outputDir, `mock-${input.seed}-audio.wav`);
    await writeFile(path, silentWav(input.durationSeconds ?? mockAudioSeconds(input.prompt)));
    return { files: [path], raw: { mock: true, model: input.model } };
  }
}
