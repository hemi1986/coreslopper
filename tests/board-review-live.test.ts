// The review player under live updates (packages/cli/src/board/review.js, ADR 0069): a render in progress must never
// replace the player the user watches. No DOM library is installed, so a small fake document stands in.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';

interface ReviewModule { showReview(slug: string, video?: string, quiet?: boolean | 'now'): Promise<unknown> }
type Player = FakeElement & { paused: boolean; ended: boolean; currentTime: number };
let review: ReviewModule;
let main: FakeElement;
let renders: { name: string; path: string; fps: number; modified: string }[];
/** Runs while the data loads, after the request went out. */
let whileLoading: () => void;
const location = { hash: '' };

const file = (name: string) => ({ name, path: `renders/${name}`, fps: 30, modified: '2026-12-25T10:00:00.000Z' });
const player = () => main.querySelector('video') as Player;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  vi.stubGlobal('location', location);
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: (id: string) => (id === 'main' ? main : main.all().find((node) => node.getAttribute('id') === id) ?? null),
    querySelector: () => null,
    documentElement: new FakeElement('html'),
    body: { contains: () => true },
    addEventListener() {}, removeEventListener() {},
  });
  vi.stubGlobal('fetch', async (path: string) => {
    const body = path.startsWith('/api/review/')
      ? { slug: 'demo', title: 'Demo', renders: [...renders], sections: [], shots: [], notes: {}, rounds: [] }
      : { slug: 'demo', hasRelease: false };
    return { ok: true, statusText: 'OK', json: async () => { whileLoading(); return body; } };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  review = (await import('../packages/cli/src/board/review.js')) as ReviewModule;
});

beforeEach(async () => {
  main = new FakeElement('main');
  renders = [file('16x9.mp4')];
  whileLoading = () => undefined;
  location.hash = '#/p/demo/review';
  await review.showReview('demo');
  Object.assign(player(), { paused: true, ended: false, currentTime: 0 });
});

describe('the review player under live updates', () => {
  it('keeps the player when nothing it shows changed', async () => {
    const before = player();
    expect(await review.showReview('demo', undefined, true)).toBeUndefined();
    expect(player()).toBe(before);
  });

  it('shows a new render when the user is not watching', async () => {
    const before = player();
    renders = [file('9x16.mp4'), file('16x9.mp4')];
    await review.showReview('demo', undefined, true);
    expect(player()).not.toBe(before);
    expect(player().getAttribute('src')).toContain('9x16.mp4');
  });

  it('holds back when the user pressed play while the data loaded, until they ask for it', async () => {
    const before = player();
    renders = [file('9x16.mp4'), file('16x9.mp4')];
    whileLoading = () => { before.paused = false; };
    expect(await review.showReview('demo', undefined, true)).toBe(false);
    expect(player()).toBe(before);
    await review.showReview('demo', undefined, 'now');
    expect(player()).not.toBe(before);
  });

  it('draws nothing over a view the user went to meanwhile', async () => {
    const before = player();
    renders = [file('9x16.mp4')];
    whileLoading = () => { location.hash = '#/p/demo'; };
    expect(await review.showReview('demo', undefined, true)).toBeUndefined();
    expect(player()).toBe(before);
  });
});
