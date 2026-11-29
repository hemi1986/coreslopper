import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import { kineticProps, LYRIC_TYPOGRAPHY } from '@coreslopper/core/browser';
import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { buildKineticTimeline, kineticUnits, scrambleText, type Reveal } from '../lib/kinetic';
import { placeBox } from '../lib/lottie';
import { timedLyricWords } from '../lib/timing';

gsap.registerPlugin(SplitText);

interface Built {
  timeline: gsap.core.Timeline;
  targets: HTMLElement[];
  texts: string[];
  reveals: Reveal[];
}

/**
 * The shot's lyric line, animated word by word (ST-090). SplitText splits the line once; a paused GSAP timeline holds
 * every word's tween at its sung start, and each frame sets it with `seek(frame / fps)`. Scramble glyphs come from
 * `random` of the shot id, the unit and the frame.
 */
export function KineticLyrics({
  shot,
  timing,
  style,
  width,
  height,
}: {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  width: number;
  height: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const props = kineticProps(shot) ?? { preset: 'rise' as const, split: 'words' as const, typography: LYRIC_TYPOGRAPHY, position: 'center' as const };
  const { preset, split } = props;
  const words = useMemo(
    () => timedLyricWords(shot.text ?? '', shot.highlights, shot.section, timing, shot.startSeconds, shot.endSeconds),
    [shot.text, shot.highlights, shot.section, timing, shot.startSeconds, shot.endSeconds],
  );
  const line = words.map((word) => word.text).join(' ');
  const shotSeconds = shot.endSeconds - shot.startSeconds;
  const ref = useRef<HTMLDivElement>(null);
  const built = useRef<Built | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  const apply = (at: number) => {
    const current = built.current;
    if (!current) return;
    current.timeline.seek(at / fps, false);
    if (preset !== 'scramble') return;
    current.targets.forEach((target, index) => {
      target.textContent = scrambleText(current.texts[index]!, current.reveals[index]!.reveal, `${shot.id}:${index}:${at}`);
    });
  };

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.textContent = line;
    const splitText = new SplitText(element, { type: split === 'chars' ? 'words,chars' : 'words', wordsClass: 'kinetic-word', charsClass: 'kinetic-char' });
    const wordElements = splitText.words as HTMLElement[];
    wordElements.forEach((word, index) => {
      word.style.display = 'inline-block';
      if (words[index]?.highlight) {
        word.style.color = style.palette.accent ?? '';
        word.style.textShadow = `0 0 0.3em ${style.palette.accent}`;
      }
    });
    const targets = (split === 'chars' ? splitText.chars : splitText.words) as HTMLElement[];
    targets.forEach((target) => (target.style.display = 'inline-block'));
    const charsPerWord = wordElements.map((word) => word.querySelectorAll('.kinetic-char').length);
    const units = kineticUnits(words, { split, preset, shotStartSeconds: shot.startSeconds, fps, charsPerWord });
    const reveals = units.map(() => ({ reveal: 0 }));
    const timeline = buildKineticTimeline(preset, units, targets, reveals, fps, shotSeconds);
    built.current = { timeline, targets, texts: targets.map((target) => target.textContent ?? ''), reveals };
    apply(frameRef.current);
    return () => {
      timeline.kill();
      splitText.revert();
      element.textContent = '';
      built.current = null;
    };
    // `apply` reads only refs and the deps listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, words, split, preset, fps, shot.startSeconds, shotSeconds, style.palette.accent]);

  useLayoutEffect(() => {
    apply(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

  const typography = style.typography[props.typography] ?? style.typography[LYRIC_TYPOGRAPHY];
  const vertical = height > width * 1.2;
  const square = Math.abs(height - width) < width * 0.2;
  const base = vertical ? width * 0.13 : square ? width * 0.1 : Math.min(width * 0.085, height * 0.13);
  const fit = (width * 0.86) / (Math.max(5, words.length) * 0.6);
  const fontSize = Math.max(width * 0.035, Math.min(base, fit));
  const boxWidth = width * 0.86;
  const boxHeight = fontSize * 3.4;
  const margin = Math.round(Math.min(width, height) * 0.06);
  const placed = placeBox(props.position, boxWidth, boxHeight, width, height);
  const top = props.position === 'top' ? margin : props.position === 'bottom' ? placed.top - margin : placed.top;

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          left: placed.left,
          top,
          width: boxWidth,
          height: boxHeight,
          display: 'flex',
          alignItems: props.position === 'top' ? 'flex-start' : props.position === 'bottom' ? 'flex-end' : 'center',
          justifyContent: 'center',
          textAlign: 'center',
        }}
      >
        <div
          ref={ref}
          style={{
            fontFamily: typography?.family ?? 'Space Grotesk',
            fontWeight: typography?.weight ?? 700,
            letterSpacing: typography?.letterSpacing !== undefined ? `${typography.letterSpacing}em` : undefined,
            fontSize,
            lineHeight: 1.1,
            color: style.palette.text,
            textShadow: `0 0 ${fontSize * 0.16}px ${style.palette.primary}55`,
            wordSpacing: '0.12em',
          }}
        />
      </div>
    </AbsoluteFill>
  );
}
