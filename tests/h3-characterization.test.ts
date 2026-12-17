// Characterization tests for the H3 prompt helpers (`packages/core/src/h3.ts`) before ST-215 adds the camera-shot
// keyframe-completion check on top of them.
import { describe, expect, it } from 'vitest';
import { checkH3Prompt, h3FormOf, renderH3Prompt, type H3Prompt } from '@coreslopper/core';

const REF: H3Prompt = {
  subjects: ['the hero in <Picture 1>.'],
  summary: { tasks: ['keyframe completion', 'reference generation'], text: 'A single shot.' },
  retention: [{ subject: 1, shots: [1], marker: 'fully_preserved', text: 'face and coat' }],
  shots: [{ text: 'The hero turns.' }],
  soundscape: 'Room tone.',
};

describe('H3 prompt helpers (characterization)', () => {
  it('tells the reference form from the base form', () => {
    expect(h3FormOf(REF)).toBe('ref');
    expect(h3FormOf({ shots: [{ text: 'One.' }], soundscape: 'Wind.' })).toBe('base');
  });

  it('renders a reference-form summary with its tasks joined by +', () => {
    expect(renderH3Prompt(REF)).toContain('summary:\n[keyframe completion + reference generation] A single shot.');
  });

  it('currently accepts a keyframe completion summary for a reference-form prompt', () => {
    expect(() =>
      checkH3Prompt(REF, { form: 'ref', model: 'comfyui/minimax-h3', references: { images: 1, videos: 0, audios: 0 } }),
    ).not.toThrow();
  });
});
