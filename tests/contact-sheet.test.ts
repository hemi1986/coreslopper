import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { loadProject } from '@coreslopper/core';
import { renderContactSheetSvg } from '../packages/cli/src/contact-sheet.js';

describe('contact sheet', () => {
  it('renders every shot and never leaks undefined palette values', async () => {
    const project = await loadProject(join(process.cwd(), 'projects/demo'));
    const svg = renderContactSheetSvg(
      project.config.title,
      project.effectiveTiming!.audio.duration,
      project.effectiveTiming!.bpm,
      [
        {
          ...project.storyboard!.shots[0]!,
          guideFrames: undefined,
          startSeconds: 0,
          endSeconds: 2,
          startFrame: 0,
          endFrame: 60,
          durationInFrames: 60,
        },
        {
          ...project.storyboard!.shots[1]!,
          guideFrames: undefined,
          startSeconds: 2,
          endSeconds: 5,
          startFrame: 60,
          endFrame: 150,
          durationInFrames: 90,
        },
      ],
      project.style!,
    );
    expect(svg).toContain('shot-001');
    expect(svg).toContain('shot-002');
    expect(svg).toContain('MOTION');
    expect(svg).not.toContain('undefined');
    expect(svg.startsWith('<?xml')).toBe(true);
  });

  it('marks a shot with shortOpener and leaves another unchanged', async () => {
    const project = await loadProject(join(process.cwd(), 'projects/demo'));
    const shot = (index: number, opener: boolean) => ({
      ...project.storyboard!.shots[index]!,
      ...(opener ? { shortOpener: true } : {}),
      guideFrames: undefined,
      startSeconds: 0,
      endSeconds: 2,
      startFrame: 0,
      endFrame: 60,
      durationInFrames: 60,
    });
    const render = (opener: boolean) =>
      renderContactSheetSvg('T', 12, undefined, [shot(0, opener)], project.style!);
    expect(render(true)).toContain('SHORT OPENER');
    expect(render(false)).not.toContain('SHORT OPENER');
  });

  it('colours a card by its source from the style palette', async () => {
    const project = await loadProject(join(process.cwd(), 'projects/demo'));
    const style = { ...project.style!, palette: { text: '#111111', secondary: '#222222', accent: '#333333', primary: '#444444' } };
    const colourOf = (source: 'motion' | 'ai-clip' | 'footage' | 'mixed') => {
      const shot = { ...project.storyboard!.shots[0]!, source, guideFrames: undefined, startSeconds: 0, endSeconds: 2, startFrame: 0, endFrame: 60, durationInFrames: 60 };
      return /<rect width="\d+" height="5" rx="2.5" fill="(#\w+)"/.exec(renderContactSheetSvg('T', 12, undefined, [shot], style))![1];
    };

    expect([colourOf('motion'), colourOf('ai-clip'), colourOf('footage'), colourOf('mixed')]).toEqual(['#111111', '#222222', '#333333', '#444444']);
  });

  it("shows a shot's camera shot by name", async () => {
    const project = await loadProject(join(process.cwd(), 'projects/demo'));
    const shot = {
      ...project.storyboard!.shots[0]!,
      source: 'ai-clip' as const,
      description: 'A cinematic moment.',
      cameraShot: 'dolly-zoom',
      guideFrames: undefined,
      startSeconds: 0,
      endSeconds: 2,
      startFrame: 0,
      endFrame: 60,
      durationInFrames: 60,
    };
    const svg = renderContactSheetSvg('T', 12, undefined, [shot], project.style!);
    expect(svg).toContain('CAMERA SHOT: dolly zoom');
    expect(svg).not.toContain('dolly-zoom');
  });
});
