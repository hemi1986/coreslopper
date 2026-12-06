import { ConfigError } from '@coreslopper/core';
import type { FetchLike } from '../http.js';
import { fetchWithRetry, httpError, PublishError } from './http.js';
import { resolveYouTubeCredentials, tokenRequest, YOUTUBE_ANALYTICS_SCOPE, type YouTubeCredentials } from './youtube.js';

const REPORTS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';

/** What the pull says when the token has no analytics scope: the same text for a token that says so and a call that is refused for it. */
export const YOUTUBE_ANALYTICS_NOT_AUTHORIZED = 'YouTube is not authorized for analytics. Run: npm run cli -- publish-auth youtube';

/** The numbers the YouTube Analytics API reports for one video over a window of days (CMD-PullShortMeasurements). */
export interface ShortAnalyticsReport {
  views: number;
  engagedViews: number;
  averageViewPercentage: number;
}

/** The reader `short-numbers pull` asks: one check before any request, then one report per video. */
export interface ShortAnalytics {
  /** Throws a `ConfigError` naming `publish-auth youtube` unless the token has the analytics scope; sends no analytics request. */
  authorize(): Promise<void>;
  /** The three metrics of the video from `startDate` to `endDate` (`YYYY-MM-DD`, both included); undefined when the API has no row yet. */
  shortReport(videoId: string, startDate: string, endDate: string): Promise<ShortAnalyticsReport | undefined>;
}

export interface YouTubeAnalyticsOptions extends YouTubeCredentials {
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * The YouTube Analytics API (`reports.query`), read with the publish token's refresh token. The scope is checked on
 * the token the refresh returns, so a token from before `yt-analytics.readonly` is refused before any report call.
 */
export class YouTubeAnalytics implements ShortAnalytics {
  private readonly fetchImpl: FetchLike;
  private readonly sleep?: (ms: number) => Promise<void>;
  private readonly credentials: Required<YouTubeCredentials>;
  private readonly secrets: (string | undefined)[];
  private accessToken?: string;

  constructor(options: YouTubeAnalyticsOptions = {}) {
    const resolved = { ...resolveYouTubeCredentials(), ...Object.fromEntries(Object.entries(options).filter(([key, value]) => value !== undefined && ['clientId', 'clientSecret', 'refreshToken'].includes(key))) };
    const { clientId, clientSecret, refreshToken } = resolved;
    if (!clientId || !clientSecret) {
      throw new ConfigError('YouTube credentials are not set. Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to .env (see docs/publishing.md).');
    }
    if (!refreshToken) throw new ConfigError('YOUTUBE_REFRESH_TOKEN is not set. Run "npm run cli -- publish-auth youtube" once.');
    this.credentials = { clientId, clientSecret, refreshToken };
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep;
    this.secrets = [clientSecret, refreshToken];
  }

  async authorize(): Promise<void> {
    const body = await tokenRequest(
      {
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
        refresh_token: this.credentials.refreshToken,
        grant_type: 'refresh_token',
      },
      this.fetchImpl,
      this.secrets,
      this.sleep,
    );
    if (typeof body.access_token !== 'string') throw new PublishError('Google returned no access token.');
    this.secrets.push(body.access_token);
    const scopes = typeof body.scope === 'string' ? body.scope.split(/\s+/) : [];
    if (!scopes.includes(YOUTUBE_ANALYTICS_SCOPE)) throw new ConfigError(YOUTUBE_ANALYTICS_NOT_AUTHORIZED);
    this.accessToken = body.access_token;
  }

  async shortReport(videoId: string, startDate: string, endDate: string): Promise<ShortAnalyticsReport | undefined> {
    if (!this.accessToken) await this.authorize();
    const query = new URLSearchParams({
      ids: 'channel==MINE',
      metrics: 'views,engagedViews,averageViewPercentage',
      filters: `video==${videoId}`,
      startDate,
      endDate,
    });
    const url = `${REPORTS_URL}?${query.toString()}`;
    const send = () =>
      fetchWithRetry(this.fetchImpl, url, { method: 'GET', headers: { authorization: `Bearer ${this.accessToken}` } }, { secrets: this.secrets, sleep: this.sleep, timeoutMs: 60_000 });
    let response = await send();
    if (response.status === 401) {
      await this.authorize();
      response = await send();
    }
    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null) json = parsed as Record<string, unknown>;
    } catch {
      // A body that is no JSON is reported by its status below.
    }
    if (!response.ok) {
      if (response.status === 403 && /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes/i.test(text)) {
        throw new ConfigError(YOUTUBE_ANALYTICS_NOT_AUTHORIZED);
      }
      const error = json.error as { message?: unknown } | undefined;
      const message = typeof error?.message === 'string' && error.message ? error.message : undefined;
      // Google's own message, with secrets masked.
      throw message ? new PublishError(`YouTube Analytics refused the request (HTTP ${response.status}): ${message}`, response.status, json) : httpError('YouTube Analytics reports.query', response.status, json, this.secrets);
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

/** Numbers made from the video ID, no network and no token: what `short-numbers pull --mock` fills. */
export class MockYouTubeAnalytics implements ShortAnalytics {
  async authorize(): Promise<void> {}

  async shortReport(videoId: string): Promise<ShortAnalyticsReport> {
    const seed = [...videoId].reduce((sum, character) => sum + character.charCodeAt(0), 0);
    const views = 500 + (seed % 1000);
    return { views, engagedViews: Math.floor(views * 0.6), averageViewPercentage: 20 + (seed % 400) / 10 };
  }
}
