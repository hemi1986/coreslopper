import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ProjectConfigSchema } from '../packages/core/src/schema.ts';
import { YOUTUBE_ANALYTICS_SCOPE, YOUTUBE_SCOPE, YOUTUBE_FORCE_SSL_SCOPE } from '../packages/providers/src/index.ts';
import { pullShortMeasurements } from '../packages/cli/src/short-measurement-pull.ts';
import { loadShortMeasurements, shortMeasurementsPath } from '../packages/cli/src/short-measurements.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const NOW = new Date('2027-01-20T12:00:00+01:00');
const URL_OF_Z1 = 'https://www.youtube.com/shorts/abc123XYZ_0';

/** The ISO time of a post `days` days before NOW, in the calendar's zone. */
const postedAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000 - 3_600_000).toISOString().replace('Z', '+00:00');
const event = (name: string, at: string) => ({ id: `short:${name}:youtube`, at, platform: 'shorts', step: 'short', item: name });

interface Setup {
  /** Per Short: how many days ago it was posted, and its live URL. */
  shorts: Record<string, { days: number; url?: string | null }>;
  measurements?: unknown;
  publishLog?: unknown;
  distribution?: 'public' | 'internal';
}

/** A workspace with one released project whose calendar holds the given YouTube Shorts, each marked posted. */
async function workspace(setup: Setup): Promise<{ root: string; dir: string }> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-pull-'));
  temporary.push(root);
  const dir = join(root, 'projects', 'neon');
  await mkdir(join(dir, 'review'), { recursive: true });
  await writeFile(
    join(dir, 'project.yaml'),
    stringify(
      ProjectConfigSchema.parse({
        version: 1,
        slug: 'neon',
        title: 'Neon',
        created: '2026-11-16T00:00:00Z',
        workflow: { version: '0.1.0' },
        budget_usd: 40,
        formats: { master: { aspect: '16:9', width: 1920, height: 1080, fps: 30 } },
        ...(setup.distribution ? { distribution: setup.distribution } : {}),
      }),
    ),
  );
  const names = Object.keys(setup.shorts);
  await writeFile(
    join(dir, 'review', 'calendar.yaml'),
    stringify({
      version: 1,
      project: 'neon',
      title: 'Neon',
      release_date: '2027-01-01',
      proposed: false,
      timezone: 'UTC',
      events: names.map((name) => event(name, postedAgo(setup.shorts[name]!.days))),
    }),
  );
  await writeFile(
    join(dir, 'review', 'release-status.json'),
    JSON.stringify({
      version: 1,
      items: Object.fromEntries(
        names.map((name) => [`short:${name}:youtube`, { done: true, at: '2027-01-08T17:00:00.000Z', by: 'user', ...(setup.shorts[name]!.url ? { url: setup.shorts[name]!.url } : {}) }]),
      ),
    }),
  );
  if (setup.measurements) await writeFile(shortMeasurementsPath(dir), JSON.stringify(setup.measurements));
  if (setup.publishLog) await writeFile(join(dir, 'review', 'publish.json'), JSON.stringify(setup.publishLog));
  return { root, dir };
}

type Call = { url: string; init?: RequestInit };
/** A Google that answers the token refresh with `scope` and every report with `report` (or the given response). */
function google(options: { scope: string; report?: () => Response }) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, ...(init ? { init } : {}) });
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return Response.json({ access_token: 'ya29.access-token-value', expires_in: 3600, scope: options.scope });
    }
    return options.report?.() ?? Response.json({ columnHeaders: [{ name: 'views' }, { name: 'engagedViews' }, { name: 'averageViewPercentage' }], rows: [[1500, 900, 31.43]] });
  };
  const reports = () => calls.filter((call) => call.url.includes('youtubeanalytics.googleapis.com'));
  return { calls, fetchImpl, reports };
}

const env = { YOUTUBE_CLIENT_ID: 'id', YOUTUBE_CLIENT_SECRET: 'secret-value-1', YOUTUBE_REFRESH_TOKEN: '1//refresh-token-value' };
const withEnv = async <T>(fn: () => Promise<T>): Promise<T> => {
  const before = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const ALL = [YOUTUBE_SCOPE, YOUTUBE_FORCE_SSL_SCOPE, YOUTUBE_ANALYTICS_SCOPE].join(' ');

describe('short-numbers pull', () => {
  it('ST-145: The pull fills an open 7-day point', async () => {
    const { root, dir } = await workspace({ shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } } });
    const fake = google({ scope: ALL });
    const result = await withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }));
    const point = (await loadShortMeasurements(dir)).measurements['short:Z1-works:youtube']!['7d']!;
    expect(point.numbers).toEqual({ views: 1500, engaged_views: 900, average_viewed: 31.4 });
    expect(point.numbers).not.toHaveProperty('viewed');
    expect(point).toMatchObject({ by: 'api', hours_after_post: 168, entered_at: NOW.toISOString() });
    // The measure event stays open: the pull never gives it a done mark.
    const status = JSON.parse(await readFile(join(dir, 'review', 'release-status.json'), 'utf8')) as { items: Record<string, unknown> };
    expect(status.items['measure:Z1-works:7d']).toBeUndefined();
    expect(result.pulled).toEqual([{ project: 'neon', name: 'Z1-works', id: 'short:Z1-works:youtube', point: '7d', fields: ['views', 'engaged_views', 'average_viewed'] }]);
    // The report asks for the publish day to seven days after it, for the video of the live URL.
    const report = new URL(fake.reports()[0]!.url);
    expect(report.searchParams.get('metrics')).toBe('views,engagedViews,averageViewPercentage');
    expect(report.searchParams.get('filters')).toBe('video==abc123XYZ_0');
    const start = new Date(postedAgo(12)).toISOString().slice(0, 10);
    expect(report.searchParams.get('startDate')).toBe(start);
    expect(report.searchParams.get('endDate')).toBe(new Date(Date.parse(`${start}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10));
    // learnings/shorts.md is written again.
    expect(await readFile(join(root, 'learnings', 'shorts.md'), 'utf8')).toContain('Z1-works');
  });

  it('ST-145: A number the user entered stays', async () => {
    const user = { numbers: { views: 1400, viewed: 41.2, average_viewed: 30 }, entered_at: '2027-01-16T10:00:00.000Z', by: 'user', hours_after_post: 160 };
    const { root, dir } = await workspace({
      shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } },
      measurements: { version: 1, measurements: { 'short:Z1-works:youtube': { '7d': user } } },
    });
    const fake = google({ scope: ALL });
    await withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }));
    const point = (await loadShortMeasurements(dir)).measurements['short:Z1-works:youtube']!['7d']!;
    expect(point.numbers).toEqual({ views: 1400, viewed: 41.2, average_viewed: 30, engaged_views: 900 });
    expect(point).toMatchObject({ by: 'user', hours_after_post: 160, entered_at: user.entered_at });
  });

  it('ST-145: A post younger than ten days is skipped', async () => {
    const { root, dir } = await workspace({ shorts: { 'Z2-deploy': { days: 8, url: 'https://www.youtube.com/shorts/def456UVW_1' } } });
    const fake = google({ scope: ALL });
    const result = await withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }));
    expect(result.skipped).toEqual(['neon/Z2-deploy: posted 8 days ago; the 7-day numbers come after 10']);
    expect(result.pulled).toEqual([]);
    expect(await readFile(shortMeasurementsPath(dir), 'utf8').catch(() => undefined)).toBeUndefined();
    expect(fake.calls).toEqual([]);
  });

  it('ST-145: Without the analytics scope the pull is refused', async () => {
    const { root, dir } = await workspace({ shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } } });
    const fake = google({ scope: `${YOUTUBE_SCOPE} ${YOUTUBE_FORCE_SSL_SCOPE}` });
    await expect(withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }))).rejects.toThrow(
      'YouTube is not authorized for analytics. Run: npm run cli -- publish-auth youtube',
    );
    expect(fake.reports()).toEqual([]);
    expect(await readFile(shortMeasurementsPath(dir), 'utf8').catch(() => undefined)).toBeUndefined();
    expect(await readFile(join(root, 'learnings', 'shorts.md'), 'utf8').catch(() => undefined)).toBeUndefined();
  });
});

describe('short-numbers pull: the video, Google and the mock', () => {
  it('takes the video of the autopilot or publish log when the post has no live URL, and names a Short with neither', async () => {
    const { root, dir } = await workspace({
      shorts: { 'Z1-works': { days: 12 }, 'Z3-none': { days: 12 } },
      publishLog: { version: 1, entries: [{ platform: 'youtube', item: 'Z1-works', file: 'renders/shorts/Z1-works-9x16.mp4', file_hash: 'a'.repeat(64), remote_id: 'logVideo_01', status: 'uploaded', at: '2027-01-08T10:00:00Z' }] },
    });
    const fake = google({ scope: ALL });
    const result = await withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }));
    expect(fake.reports()).toHaveLength(1);
    expect(new URL(fake.reports()[0]!.url).searchParams.get('filters')).toBe('video==logVideo_01');
    expect(result.skipped).toEqual(['neon/Z3-none: no video id; enter the live URL on the board']);
    expect((await loadShortMeasurements(dir)).measurements['short:Z3-none:youtube']).toBeUndefined();
  });

  it('stops with Google\'s message when Google refuses a call', async () => {
    const { root } = await workspace({ shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } } });
    const fake = google({ scope: ALL, report: () => Response.json({ error: { code: 400, message: 'Unknown identifier (abc) given in field parameters.filters.' } }, { status: 400 }) });
    await expect(withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }))).rejects.toThrow('Unknown identifier (abc) given in field parameters.filters.');
  });

  it('writes nothing for a video the API has no row for yet, and names it', async () => {
    const { root, dir } = await workspace({ shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } } });
    const fake = google({ scope: ALL, report: () => Response.json({ columnHeaders: [], rows: [] }) });
    const result = await withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }));
    expect(result.skipped).toHaveLength(1);
    expect(await readFile(shortMeasurementsPath(dir), 'utf8').catch(() => undefined)).toBeUndefined();
  });

  it('leaves a point alone whose entered views are below the pulled engaged views, and names it', async () => {
    const user = { numbers: { views: 800, viewed: 41.2, average_viewed: 30 }, entered_at: '2027-01-16T10:00:00.000Z', by: 'user', hours_after_post: 160 };
    const { root, dir } = await workspace({
      shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } },
      measurements: { version: 1, measurements: { 'short:Z1-works:youtube': { '7d': user } } },
    });
    const fake = google({ scope: ALL });
    const result = await withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }));
    expect(result.skipped[0]).toContain('neon/Z1-works');
    expect((await loadShortMeasurements(dir)).measurements['short:Z1-works:youtube']!['7d']).toEqual(user);
  });

  it('asks nothing when the point has every field the pull gives', async () => {
    const full = { numbers: { views: 1400, viewed: 41.2, average_viewed: 30, engaged_views: 700 }, entered_at: '2027-01-16T10:00:00.000Z', by: 'user', hours_after_post: 160 };
    const { root } = await workspace({
      shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } },
      measurements: { version: 1, measurements: { 'short:Z1-works:youtube': { '7d': full } } },
    });
    const fake = google({ scope: ALL });
    const result = await withEnv(() => pullShortMeasurements({ root, now: NOW, deps: { fetchImpl: fake.fetchImpl } }));
    expect(fake.reports()).toEqual([]);
    expect(result.pulled).toEqual([]);
  });

  it('--mock uses no token and no network, and a project that is not released publicly is left out', async () => {
    const { root, dir } = await workspace({ shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } } });
    const internal = await workspace({ shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } }, distribution: 'internal' });
    const result = await pullShortMeasurements({ root, now: NOW, mock: true });
    expect(result.pulled).toHaveLength(1);
    expect((await loadShortMeasurements(dir)).measurements['short:Z1-works:youtube']!['7d']).toMatchObject({ by: 'api', numbers: { views: expect.any(Number) } });
    const left = await pullShortMeasurements({ root: internal.root, now: NOW, mock: true });
    expect(left.pulled).toEqual([]);
  });

  it('--project names one project, and an unknown one is an error', async () => {
    const { root } = await workspace({ shorts: { 'Z1-works': { days: 12, url: URL_OF_Z1 } } });
    await expect(pullShortMeasurements({ root, now: NOW, mock: true, project: 'nope' })).rejects.toThrow('nope');
    expect((await pullShortMeasurements({ root, now: NOW, mock: true, project: 'neon' })).pulled).toHaveLength(1);
  });
});
