import {
  ensureGetMethod,
  type ApiRequest,
  type ApiResponse,
} from './_lta.js';

const WEATHER_URL =
  'https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast';
const REQUEST_TIMEOUT_MS = 10_000;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!ensureGetMethod(req, res)) return;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const apiKey = process.env.DATA_GOV_SG_API_KEY?.trim();
  if (apiKey) {
    headers['x-api-key'] = apiKey;
  }

  try {
    const upstream = await fetch(WEATHER_URL, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: `Data.gov.sg weather service returned status ${upstream.status}.`,
      });
      return;
    }

    const payload = await upstream.json();
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=60');
    res.status(200).json(payload);
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? 'Data.gov.sg weather request timed out.'
        : 'Unable to reach Data.gov.sg weather service.',
    });
  }
}
