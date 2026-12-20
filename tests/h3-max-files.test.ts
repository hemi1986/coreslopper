// The MiniMax H3 Max graph's files per weights set (ADR 0077): what a pick's `weights` swaps in the graph and what
// `gpu up` downloads into the rental.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  H3_MAX_SHARED_FILES,
  H3_WEIGHTS,
  H3_WEIGHT_FILES,
  applyH3Weights,
  fileName,
  h3MaxDownloadGb,
  h3MaxDownloads,
  parseH3Weights,
} from '../packages/providers/src/h3-max-files.ts';
import { parseWorkflow, type ComfyWorkflow } from '../packages/providers/src/index.ts';

const text = readFileSync(join(__dirname, '..', 'comfyui', 'workflows', 'h3-max.json'), 'utf8');
const shipped = (): ComfyWorkflow => parseWorkflow(text, 'h3-max.json');

/** Every string input of the graph. */
const strings = (workflow: ComfyWorkflow) =>
  Object.values(workflow).flatMap((node) => Object.values(node.inputs).filter((value): value is string => typeof value === 'string'));

describe('the weights of the Max graph', () => {
  it('ships the graph on the int8 files', () => {
    const names = strings(shipped());
    for (const entry of Object.values(H3_WEIGHT_FILES.int8)) expect(names, fileName(entry)).toContain(fileName(entry));
    const int8 = shipped();
    applyH3Weights(int8, 'int8', 'h3-max');
    expect(int8).toEqual(shipped());
  });

  it.each(['pruned-bf16', 'bf16'] as const)('points every swapped part at the %s files and keeps the rest', (weights) => {
    const workflow = shipped();
    applyH3Weights(workflow, weights, 'h3-max');
    const names = strings(workflow);
    for (const [part, entry] of Object.entries(H3_WEIGHT_FILES[weights])) expect(names, part).toContain(fileName(entry));
    // The int8 parts the set replaces are gone; shared files such as the audio VAE stay.
    for (const [part, entry] of Object.entries(H3_WEIGHT_FILES.int8)) {
      if (fileName(entry) !== fileName(H3_WEIGHT_FILES[weights][part as keyof (typeof H3_WEIGHT_FILES)['int8']])) {
        expect(names, part).not.toContain(fileName(entry));
      }
    }
    expect(names).toContain('minimax_h3_audio_vae_fp32.safetensors');
    // Back to int8 is the shipped graph again.
    applyH3Weights(workflow, 'int8', 'h3-max');
    expect(workflow).toEqual(shipped());
  });

  it('refuses a graph that names no file of a part', () => {
    const workflow: ComfyWorkflow = { '1': { class_type: 'CLIPLoader', inputs: { clip_name: 'other.safetensors' } } };
    expect(() => applyH3Weights(workflow, 'bf16', 'mine.json')).toThrow(/mine\.json names no fl2va file of weights int8, pruned-bf16, bf16/);
  });

  it('parses the weights a pick names and refuses any other', () => {
    expect(H3_WEIGHTS.map((entry) => parseH3Weights(entry))).toEqual(['int8', 'pruned-bf16', 'bf16']);
    expect(parseH3Weights(undefined)).toBeUndefined();
    expect(() => parseH3Weights('fp4', 'ComfyUI param weights')).toThrow('ComfyUI param weights must be one of int8, pruned-bf16, bf16, got "fp4".');
    expect(() => parseH3Weights(8)).toThrow(/weights must be one of/);
  });
});

describe('the downloads of a rental', () => {
  it('always holds the int8 set and the shared files, each file once', () => {
    const int8 = h3MaxDownloads([]);
    expect(int8).toEqual(h3MaxDownloads(['int8']));
    expect(int8).toEqual([...Object.values(H3_WEIGHT_FILES.int8), ...H3_MAX_SHARED_FILES]);
    const all = h3MaxDownloads(['bf16', 'pruned-bf16', 'int8']);
    expect(new Set(all.map((entry) => entry.path)).size).toBe(all.length);
    for (const entry of int8) expect(all).toContainEqual(entry);
    // bf16 and pruned-bf16 share the video VAE and the ControlNet patch: downloaded once.
    expect(all.filter((entry) => entry.path === H3_WEIGHT_FILES.bf16.videoVae.path)).toHaveLength(1);
  });

  it('grows the disk with each larger set', () => {
    const int8 = h3MaxDownloadGb(['int8']);
    const pruned = h3MaxDownloadGb(['pruned-bf16']);
    const both = h3MaxDownloadGb(['pruned-bf16', 'bf16']);
    expect(int8).toBeLessThan(pruned);
    expect(pruned).toBeLessThan(both);
    expect(Number.isInteger(both)).toBe(true);
  });
});
