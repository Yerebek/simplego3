import {
  ensureGetMethod,
  getQueryParam,
  type ApiRequest,
  type ApiResponse,
} from './_lta.js';

const ONEMAP_SEARCH_URL = 'https://www.onemap.gov.sg/api/common/elastic/search';
const ONEMAP_TOKEN_URL = 'https://www.onemap.gov.sg/api/auth/post/getToken';
const REQUEST_TIMEOUT_MS = 10_000;

let cachedToken: { token: string; expiresAtMs: number } | null = null;

async function resolveOneMapToken(): Promise<string | null> {
  const staticToken = process.env.ONEMAP_API_TOKEN?.trim();
  if (staticToken) {
    return staticToken;
  }

  if (cachedToken && Date.now() < cachedToken.expiresAtMs) {
    return cachedToken.token;
  }

  const email = process.env.ONEMAP_EMAIL?.trim();
  const password = process.env.ONEMAP_PASSWORD?.trim();
  if (!email || !password) {
    return null;
  }

  try {
    const resp = await fetch(ONEMAP_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      access_token?: string;
      expiry_timestamp?: string | number;
    };
    if (!data.access_token) return null;

    const expirySec = Number(data.expiry_timestamp ?? 0);
    const expiresAtMs =
      expirySec > 0 ? expirySec * 1000 - 60_000 : Date.now() + 3600_000;
    cachedToken = { token: data.access_token, expiresAtMs };
    return data.access_token;
  } catch {
    return null;
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!ensureGetMethod(req, res)) return;

  const searchVal = getQueryParam(req, 'searchVal', 'q');
  if (!searchVal || searchVal.length > 80) {
    res.status(400).json({
      error: 'Provide a searchVal query parameter (postal code, street, or MRT station).',
    });
    return;
  }

  const token = await resolveOneMapToken();
  if (!token) {
    res.status(200).json({
      found: 0,
      results: [],
      configured: false,
      message:
        'ONEMAP_API_TOKEN is not configured; using built-in Singapore location lookup.',
    });
    return;
  }

  const url = new URL(ONEMAP_SEARCH_URL);
  url.searchParams.set('searchVal', searchVal);
  url.searchParams.set('returnGeom', 'Y');
  url.searchParams.set('getAddrDetails', 'Y');
  url.searchParams.set('pageNum', '1');

  try {
    const upstream = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: token,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: `OneMap Search returned status ${upstream.status}.`,
        configured: true,
      });
      return;
    }

    const payload = (await upstream.json()) as Record<string, unknown>;
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=60');
    res.status(200).json({
      ...payload,
      configured: true,
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? 'OneMap request timed out.'
        : 'Unable to reach OneMap Search API.',
      configured: true,
    });
  }
}
