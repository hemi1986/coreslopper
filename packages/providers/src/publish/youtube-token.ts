import { ConfigError } from '@coreslopper/core';
import { delay, type FetchLike } from '../http.js';
import { fetchWithRetry, httpError, PublishError, readJson } from './http.js';
import { RefreshingToken } from './oauth.js';

// The one place that turns the YouTube refresh token into access tokens: the publisher (Data API) and the Short
// numbers reader (Analytics API) both go through `YouTubeAccessToken`, so a fix to refresh, masking or the 401 retry
// is made once. Not exported from the package: only the credentials and their resolver are.

export const YOUTUBE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** What Google answers a call with when the token lacks the scope the endpoint needs. */
export const INSUFFICIENT_SCOPE = /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes/i;

export interface YouTubeCredentials {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
}

export function resolveYouTubeCredentials(env: NodeJS.ProcessEnv = process.env): YouTubeCredentials {
  const read = (key: string) => env[key]?.trim() || undefined;
  return {
    clientId: read('YOUTUBE_CLIENT_ID'),
    clientSecret: read('YOUTUBE_CLIENT_SECRET'),
    refreshToken: read('YOUTUBE_REFRESH_TOKEN'),
  };
}

export async function tokenRequest(
  params: Record<string, string>,
  fetchImpl: FetchLike,
  secrets: (string | undefined)[],
  sleep?: (ms: number) => Promise<void>,
): Promise<Record<string, unknown>> {
  const response = await fetchWithRetry(
    fetchImpl,
    YOUTUBE_TOKEN_URL,
    { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() },
    { secrets, sleep, timeoutMs: 30_000 },
  );
  const body = await readJson(response);
  if (response.ok) return body;
  if (body.error === 'invalid_grant') {
    throw new ConfigError(
      'YouTube rejected the refresh token (revoked, or expired after 7 days while the OAuth app is in Testing). ' +
        'Run "npm run cli -- publish-auth youtube" again.',
    );
  }
  if (body.error === 'invalid_client') {
    throw new ConfigError('YouTube rejected YOUTUBE_CLIENT_ID or YOUTUBE_CLIENT_SECRET. Check them in .env (see docs/publishing.md).');
  }
  throw httpError('YouTube token request', response.status, body, secrets);
}

export interface YouTubeAccessTokenOptions extends YouTubeCredentials {
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Access tokens from the stored refresh token: credentials from the options over the environment, a cached token
 * until shortly before it expires, one refresh and retry after a 401, and the scopes Google granted with the last
 * refresh. `secrets` grows with every access token so every message can be masked with it.
 */
export class YouTubeAccessToken {
  readonly fetchImpl: FetchLike;
  readonly sleep: (ms: number) => Promise<void>;
  readonly secrets: (string | undefined)[];
  private readonly token: RefreshingToken;
  private granted: string[] = [];

  constructor(options: YouTubeAccessTokenOptions = {}) {
    const credentials = { ...resolveYouTubeCredentials(), ...stripUndefined(options) };
    const { clientId, clientSecret, refreshToken } = credentials;
    if (!clientId || !clientSecret) {
      throw new ConfigError('YouTube credentials are not set. Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to .env (see docs/publishing.md).');
    }
    if (!refreshToken) {
      throw new ConfigError('YOUTUBE_REFRESH_TOKEN is not set. Run "npm run cli -- publish-auth youtube" once.');
    }
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? delay;
    this.secrets = [clientSecret, refreshToken];
    this.token = new RefreshingToken(async () => {
      const body = await tokenRequest(
        { client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' },
        this.fetchImpl,
        this.secrets,
        this.sleep,
      );
      if (typeof body.access_token !== 'string') throw new PublishError('Google returned no access token.');
      this.secrets.push(body.access_token);
      this.granted = typeof body.scope === 'string' ? body.scope.split(/\s+/).filter(Boolean) : [];
      return { accessToken: body.access_token, expiresInSeconds: Number(body.expires_in ?? 3600) };
    });
  }

  /** An access token, refreshed when the cached one is about to expire. */
  get(): Promise<string> {
    return this.token.get();
  }

  /** The scopes the last refresh granted; call after `get()`. Empty when Google named none. */
  scopes(): string[] {
    return this.granted;
  }

  /** Send a call with the access token; after a 401 refresh once and send again. */
  async authorized(send: (token: string) => Promise<Response>): Promise<Response> {
    let response = await send(await this.token.get());
    if (response.status === 401) {
      this.token.invalidate();
      response = await send(await this.token.get());
    }
    return response;
  }
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}
