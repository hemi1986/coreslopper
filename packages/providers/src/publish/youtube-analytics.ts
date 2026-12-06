import { ConfigError, type PulledYouTubeNumbers } from '@coreslopper/core';
import { fetchWithRetry, httpError, PublishError, redactSecrets } from './http.js';
import { INSUFFICIENT_SCOPE, YouTubeAccessToken, type YouTubeAccessTokenOptions } from './youtube-token.js';
import { YOUTUBE_ANALYTICS_SCOPE } from './youtube.js';

const REPORTS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';

/** What the pull says when the token has no analytics scope: the same text for a token that says so and a call that is refused for it. */
export const YOUTUBE_ANALYTICS_NOT_AUTHORIZED = 'YouTube is not authorized for analytics. Run: npm run cli -- publish-auth youtube';

/** The reader `short-numbers pull` asks: one check before any request, then one read per video. */
export interface ShortNumbersReader {
  /** Throws a `ConfigError` naming `publish-auth youtube` unless the token has the analytics scope; sends no report request. */
  authorize(): Promise<void>;
  /** The three numbers of the video from `startDate` to `endDate` (`YYYY-MM-DD`, both included); undefined when the API has no row yet. */
  readShort(videoId: string, startDate: string, endDate: string): Promise<PulledYouTubeNumbers | undefined>;
}

/**
 * The YouTube Analytics API (`reports.query`), read with the publish token's refresh token. The scope is checked on
 * the token the refresh returns, so a token from before `yt-analytics.readonly` is refused before any report call.
 */
export class YouTubeAnalytics implements ShortNumbersReader {
  private readonly access: YouTubeAccessToken;

  constructor(options: YouTubeAccessTokenOptions = {}) {
    this.access = new YouTubeAccessToken(options);
  }

  async authorize(): Promise<void> {
    await this.access.get();
    if (!this.access.scopes().includes(YOUTUBE_ANALYTICS_SCOPE)) throw new ConfigError(YOUTUBE_ANALYTICS_NOT_AUTHORIZED);
  }

  async readShort(videoId: string, startDate: string, endDate: string): Promise<PulledYouTubeNumbers | undefined> {
    const query = new URLSearchParams({
      ids: 'channel==MINE',
      metrics: 'views,engagedViews,averageViewPercentage',
      filters: `video==${videoId}`,
      startDate,
      endDate,
    });
    const url = `${REPORTS_URL}?${query.toString()}`;
    const { secrets } = this.access;
    const response = await this.access.authorized((token) =>
      fetchWithRetry(this.access.fetchImpl, url, { method: 'GET', headers: { authorization: `Bearer ${token}` } }, { secrets, sleep: this.access.sleep, timeoutMs: 60_000 }),
    );
    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null) json = parsed as Record<string, unknown>;
    } catch {
      // A body that is no JSON is reported by its status below.
    }
    if (!response.ok) {
      if (response.status === 403 && INSUFFICIENT_SCOPE.test(text)) throw new ConfigError(YOUTUBE_ANALYTICS_NOT_AUTHORIZED);
      const error = json.error as { message?: unknown } | undefined;
      const message = typeof error?.message === 'string' && error.message ? error.message : undefined;
      // Google's own message, with secrets masked.
      throw message
        ? new PublishError(redactSecrets(`YouTube Analytics refused the request (HTTP ${response.status}): ${message}`, secrets), response.status, json)
        : httpError('YouTube Analytics reports.query', response.status, json, secrets);
    }
    const headers = Array.isArray(json.columnHeaders) ? (json.columnHeaders as { name?: unknown }[]).map((header) => header.name) : [];
    const row = Array.isArray(json.rows) ? (json.rows[0] as unknown) : undefined;
    if (!Array.isArray(row)) return undefined;
    const value = (name: string): number | undefined => {
      const cell: unknown = row[headers.indexOf(name)];
      return typeof cell === 'number' && Number.isFinite(cell) ? cell : undefined;
    };
    const views = value('views');
    const engagedViews = value('engagedViews');
    const averageViewPercentage = value('averageViewPercentage');
    if (views === undefined || engagedViews === undefined || averageViewPercentage === undefined) return undefined;
    return { views, engagedViews, averageViewPercentage };
  }
}

/** Numbers made from the video ID, no network and no token: what `short-numbers pull --mock` shows. */
export class MockYouTubeAnalytics implements ShortNumbersReader {
  async authorize(): Promise<void> {}

  async readShort(videoId: string): Promise<PulledYouTubeNumbers> {
    const seed = [...videoId].reduce((sum, character) => sum + character.charCodeAt(0), 0);
    const views = 500 + (seed % 1000);
    return { views, engagedViews: Math.floor(views * 0.6), averageViewPercentage: 20 + (seed % 400) / 10 };
  }
}
