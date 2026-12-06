import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The release view's pure helpers, loaded with the fake-document pattern of
// tests/board-feedback.test.ts: no DOM library is installed.

interface ReleaseView {
  count(value: string, field: { unit?: 'chars' | 'bytes'; counting?: 'x' }): number;
  tabOf(event: { platform: string }): string;
  refusalLines(refusal: { reason: string; message: string; length: number; fields: { field: string; message: string }[] }): string[];
  savedLines(measurement: { numbers: Record<string, number>; hours_after_post: number }): string[];
}

let view: ReleaseView;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en' });
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute() {}, addEventListener() {}, appendChild() {} }),
    createTextNode: (data: string) => ({ data }),
    getElementById: () => null,
    documentElement: { lang: 'en' },
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  view = (await import('../packages/cli/src/board/release.js')) as ReleaseView;
});

afterAll(() => vi.unstubAllGlobals());

describe('the release view’s helpers', () => {
  it('counts bytes and characters as the platform does, with a link as 23 characters on X', () => {
    expect(view.count('ä', { unit: 'bytes' })).toBe(2);
    expect(view.count('abc', { unit: 'chars' })).toBe(3);
    expect(view.count('a𝐀', {})).toBe(2);
    expect(view.count('Hi https://a.co/x', { counting: 'x' })).toBe(26);
    expect(view.count('https://a.co/x', { counting: 'x' })).toBe(23);
  });

  it('opens a distributor event on the Spotify tab and every other event on its own platform', () => {
    expect(view.tabOf({ platform: 'distributor' })).toBe('spotify');
    expect(view.tabOf({ platform: 'youtube' })).toBe('youtube');
    expect(view.tabOf({ platform: 'shorts' })).toBe('shorts');
  });
});

describe('the Numbers block’s texts (ST-138)', () => {
  const refusal = { reason: 'fields', message: '', length: 16, fields: [{ field: 'views', message: 'Views: a whole number from 0, e.g. 748.' }, { field: 'steepest_drop', message: 'Steepest drop: a second between 0 and 16.' }] };

  it('names each wrong field with the server’s text in English', () => {
    expect(view.refusalLines(refusal)).toEqual(['Views: a whole number from 0, e.g. 748.', 'Steepest drop: a second between 0 and 16.']);
    expect(view.refusalLines({ reason: 'not-posted', message: 'Mark the post as posted first.', length: 60, fields: [] })).toEqual(['Mark the post as posted first.']);
  });

  it('shows the numbers, the swiped-away share and the hours of the entry', () => {
    const lines = view.savedLines({ numbers: { views: 748, viewed: 38.9, average_viewed: 26.5, engaged_views: 512, steepest_drop: 4 }, hours_after_post: 49 });
    expect(lines).toEqual(['Views: 748', 'Viewed (not swiped away): 38.9 % · swiped away: 61.1 %', 'Average percentage viewed: 26.5 %', 'Engaged views: 512', 'Second of the steepest drop: 4.0', 'entered after 49 h']);
    expect(view.savedLines({ numbers: { views: 1, viewed: 100, average_viewed: 0 }, hours_after_post: 0 }).length).toBe(4);
  });

  it('writes the German texts with a decimal comma, also in the length of a Short', async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const lib = (await import('../packages/cli/src/board/lib.js')) as { setLang(code: string | null): void };
    lib.setLang('de');
    try {
      expect(view.refusalLines({ ...refusal, length: 16.5 })).toEqual(['Aufrufe: eine ganze Zahl ab 0, z. B. 748.', 'Steilster Abfall: eine Sekunde zwischen 0 und 16,5.']);
      expect(view.refusalLines({ reason: 'not-posted', message: 'Mark the post as posted first.', length: 60, fields: [] })).toEqual(['Markiere den Post zuerst als gepostet.']);
      expect(view.savedLines({ numbers: { views: 748, viewed: 38.9, average_viewed: 26.5, steepest_drop: 4 }, hours_after_post: 49 })).toEqual([
        'Aufrufe: 748',
        'Angesehen (nicht weggewischt): 38,9 % · weggewischt: 61,1 %',
        'Durchschnittlich angesehen: 26,5 %',
        'Sekunde des steilsten Abfalls: 4,0',
        'eingetragen nach 49 h',
      ]);
    } finally {
      lib.setLang('en');
    }
  });
});
