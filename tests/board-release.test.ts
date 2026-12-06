import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The release view's pure helpers, loaded with the fake-document pattern of
// tests/board-feedback.test.ts: no DOM library is installed.

interface ReleaseView {
  count(value: string, field: { unit?: 'chars' | 'bytes'; counting?: 'x' }): number;
  tabOf(event: { platform: string }): string;
  refusalLines(refusal: { reason: string; message: string; length: number; fields: { field: string; message: string }[] }): string[];
  applySavedMeasurement(data: unknown, entry: unknown, point: string, result: unknown): void;
  savedLines(measurement: { numbers: Record<string, number>; hours_after_post: number }, platform?: string): string[];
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

  it('asks for the viewed percentage of a YouTube point the API pulled, and only for that', () => {
    const pulled = { numbers: { views: 1500, average_viewed: 31.4, engaged_views: 900 }, hours_after_post: 168 };
    expect(view.savedLines(pulled, 'youtube')).toEqual(['Views: 1500', 'Average percentage viewed: 31.4 %', 'Engaged views: 900', 'Viewed: still to enter', 'entered after 168 h']);
    // A point with its viewed percentage, and the other platforms, have no such line.
    expect(view.savedLines({ numbers: { ...pulled.numbers, viewed: 41.2 }, hours_after_post: 168 }, 'youtube')).not.toContain('Viewed: still to enter');
    expect(view.savedLines({ numbers: { views: 640 }, hours_after_post: 168 }, 'tiktok')).toEqual(['Views: 640', 'entered after 168 h']);
  });

  it('shows what TikTok and Instagram report, in the order of their fields', () => {
    expect(view.savedLines({ numbers: { views: 2300, average_watch_time: 6.4, watched_full: 18, steepest_drop: 3 }, hours_after_post: 49 })).toEqual([
      'Views: 2300',
      'Average watch time (seconds): 6.4',
      'Watched full video: 18.0 %',
      'Second of the steepest drop: 3.0',
      'entered after 49 h',
    ]);
    expect(view.savedLines({ numbers: { views: 640, skip_rate: 41.5 }, hours_after_post: 168 })).toEqual(['Views: 640', 'Skip rate: 41.5 %', 'entered after 168 h']);
  });

  describe('what the page holds after a save', () => {
    const card = (id: string, note?: string) => ({ id, heading: id, files: [], fields: [], checklist: [], numbers: { platform: id.split(':')[2], length: 60, points: {}, fields: [], ...(note ? { note } : {}) } });
    const board = () => ({
      platforms: [
        { id: 'shorts', posts: [card('short:Z1-works:youtube'), card('short:Z2-deploy:youtube', 'another Short')] },
        { id: 'tiktok', posts: [card('short:Z1-works:tiktok'), { id: 'measure:Z1-works:48h', heading: 'm', files: [], fields: [], checklist: [] }] },
      ],
      status: { items: {} as Record<string, unknown> },
    });
    const measurement = { numbers: { views: 2500 }, entered_at: '2027-01-10T18:10:00.000Z', by: 'user', hours_after_post: 49 };

    it('puts the note on every card of the Short and on no other, the point and the length are on the saved card', () => {
      const data = board();
      const tiktok = data.platforms[1]!.posts[0]!;
      view.applySavedMeasurement(data, tiktok, '7d', { saved: true, measurement, length: 16, note: 'The fire frame holds' });
      expect((data.platforms[0]!.posts[0] as ReturnType<typeof card>).numbers.note).toBe('The fire frame holds');
      expect((tiktok as ReturnType<typeof card>).numbers).toMatchObject({ note: 'The fire frame holds', length: 16, points: { '7d': measurement } });
      expect((data.platforms[0]!.posts[1] as ReturnType<typeof card>).numbers.note).toBe('another Short');
      expect((data.platforms[1]!.posts[1] as { numbers?: unknown }).numbers).toBeUndefined();
    });

    it('removes the note from every card of the Short when the save has none', () => {
      const data = board();
      const youtube = data.platforms[0]!.posts[0] as ReturnType<typeof card>;
      youtube.numbers.note = 'old';
      view.applySavedMeasurement(data, youtube, '48h', { saved: true, measurement, length: 60 });
      expect(youtube.numbers).not.toHaveProperty('note');
      expect((data.platforms[0]!.posts[1] as ReturnType<typeof card>).numbers.note).toBe('another Short');
    });

    it('gives the measure event its done mark when the save completed it, and touches no status otherwise', () => {
      const data = board();
      const youtube = data.platforms[0]!.posts[0]!;
      view.applySavedMeasurement(data, youtube, '48h', { saved: true, measurement, length: 60 });
      expect(data.status.items).toEqual({});
      view.applySavedMeasurement(data, youtube, '48h', { saved: true, measurement, length: 60, measureDone: { id: 'measure:Z1-works:48h', at: '2027-01-10T18:10:00.000Z' } });
      expect(data.status.items).toEqual({ 'measure:Z1-works:48h': { done: true, at: '2027-01-10T18:10:00.000Z', by: 'user' } });
    });
  });

  it('names the new fields and the note in English and German', async () => {
    const fields = [{ field: 'skip_rate', message: 'Skip rate: a percentage from 0 to 100.' }, { field: 'note', message: 'Note: at most 500 characters.' }];
    expect(view.refusalLines({ reason: 'fields', message: '', length: 60, fields })).toEqual(['Skip rate: a percentage from 0 to 100.', 'Note: at most 500 characters.']);
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const lib = (await import('../packages/cli/src/board/lib.js')) as { setLang(code: string | null): void };
    lib.setLang('de');
    try {
      expect(view.refusalLines({ reason: 'fields', message: '', length: 60, fields })).toEqual(['Skip-Rate: ein Prozentwert von 0 bis 100.', 'Notiz: höchstens 500 Zeichen.']);
      expect(view.savedLines({ numbers: { views: 640, skip_rate: 41.5 }, hours_after_post: 168 })).toEqual(['Aufrufe: 640', 'Skip-Rate: 41,5 %', 'eingetragen nach 168 h']);
      expect(view.savedLines({ numbers: { views: 1500, average_viewed: 31.4 }, hours_after_post: 168 }, 'youtube')).toContain('Angesehen: noch einzutragen');
    } finally {
      lib.setLang('en');
    }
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
