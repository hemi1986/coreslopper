import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTION_CRAFT_STYLES, StyleBibleSchema } from '../packages/core/src/schema.js';

// Upstream the craft lives in the workspace payload; in a workspace it is at the root.
const CRAFT = existsSync('workspace/.claude/skills/remotion-motion/craft')
  ? 'workspace/.claude/skills/remotion-motion/craft'
  : '.claude/skills/remotion-motion/craft';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

function style(craft: unknown) {
  return StyleBibleSchema.safeParse({ name: 'Look', palette: {}, typography: {}, motion: { craft } });
}

function messages(craft: unknown): string {
  const result = style(craft);
  return result.success ? '' : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n');
}

describe('motion.craft in style.yaml', () => {
  it('accepts a style from each vendored index', () => {
    for (const craft of [
      { source: 'anidoodle', style: 'koi' },
      { source: 'papercraft', style: 'papercraft' },
      { source: 'mg-styles', style: '05-cel-boil' },
    ]) {
      const result = style(craft);
      expect(result.success, JSON.stringify(craft)).toBe(true);
      expect(result.success && result.data.motion.craft).toEqual(craft);
    }
  });

  it('keeps the motion defaults without a craft', () => {
    const result = StyleBibleSchema.parse({ name: 'Look', palette: {}, typography: {} });
    expect(result.motion).toEqual({ easing: 'easeOut', grain: 0.08 });
  });

  it('refuses an unknown source and names the valid sources', () => {
    expect(messages({ source: 'lottie', style: 'koi' })).toBe(
      'motion.craft.source: unknown craft source "lottie"; valid sources: anidoodle, papercraft, mg-styles',
    );
  });

  it('refuses a style id that is not in the source index and names the valid ids', () => {
    const message = messages({ source: 'anidoodle', style: 'Koi' });
    expect(message).toMatch(/^motion\.craft\.style: unknown anidoodle style "Koi"; valid styles: balloon, /);
    expect(message).toContain(MOTION_CRAFT_STYLES.anidoodle.join(', '));
    expect(messages({ source: 'mg-styles', style: 'koi' })).toContain('valid styles: 01-flat-vector, 02-line-art');
  });
});

describe('the vendored craft', () => {
  it('has the style ids of each source index', () => {
    const index = readFileSync(join(CRAFT, 'anidoodle/references/styles/INDEX.md'), 'utf8');
    const anidoodle = [...index.matchAll(/^\| \d+ \| [^|]*\(`(\w+)`\)/gm)].map((match) => match[1]);
    expect(anidoodle).toEqual(MOTION_CRAFT_STYLES.anidoodle);

    const films = readdirSync(join(CRAFT, 'mg-styles')).filter((name) => /^\d\d-/.test(name)).sort();
    expect(films).toEqual(MOTION_CRAFT_STYLES['mg-styles']);
    for (const film of films) {
      expect(existsSync(join(CRAFT, 'mg-styles', film, 'prompt.md')), film).toBe(true);
    }
    expect(existsSync(join(CRAFT, 'papercraft/SKILL.md'))).toBe(true);
  });

  it('carries style knowledge only: no engine, no media, no audio sample', () => {
    const all = files(CRAFT).map((path) => relative(CRAFT, path));
    expect(all.filter((path) => path.startsWith('anidoodle/engine') || path.startsWith('anidoodle/example'))).toEqual([]);
    expect(all.filter((path) => /\.(mp4|webm|mov|gif|wav|mp3|ogg|flac|m4a|aac|png|jpe?g|webp|hdr|ply)$/i.test(path))).toEqual([]);
    expect(all.filter((path) => /(^|\/)audio\.py$|^papercraft\/scripts\//.test(path))).toEqual([]);
    expect(all).toEqual(expect.arrayContaining(['anidoodle/LICENSE', 'anidoodle/NOTICE']));
  });

  it('keeps the vendored Remotion files free of left-out skills, Remotion renders, and Studio editing rules', () => {
    for (const path of files(join(CRAFT, 'remotion'))) {
      const text = readFileSync(path, 'utf8');
      expect(text, path).not.toMatch(
        /remotion-(best-practices|create|studio|interactivity|maps|elements|render|license|saas|upgrade|multimedia)\b/,
      );
      expect(text, path).not.toMatch(/Best Practices|npx remotion render|timeline-structure|connected-compositions|video-editing\.md|compositions\.md|editable in (Remotion )?Studio|Studio can edit/);
    }
  });

  it('records every source with its commit and licence in the third-party notices', () => {
    const notices = readFileSync('docs/THIRD_PARTY.md', 'utf8');
    for (const source of [
      'remotion-dev/skills',
      'LottieFiles/motion-design-skill',
      'alexgreensh/anidoodle',
      'xikhar/papercraft',
      'Vincentwei1021/mg-styles-15',
    ]) {
      expect(notices, source).toContain(`https://github.com/${source}`);
    }
    const remotion = notices.slice(notices.indexOf('### Vendored with changes'));
    for (const path of files(join(CRAFT, 'remotion'))) {
      // Every vendored Remotion file is listed as changed or as vendored as-is.
      expect(remotion, path).toContain(`${basename(path)}\``);
    }
  });
});
