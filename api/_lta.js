const LTA_BASE_URL = 'https://datamall2.mytransport.sg/ltaodataservice';
const REQUEST_TIMEOUT_MS = 10_000;

export const ALLOWED_ORIGINS = [
  'https://enhancedversion2.vercel.app',
];

export function applyCorsHeaders(req, res) {
  const originHeader = req.headers?.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;

  if (
    origin &&
    (ALLOWED_ORIGINS.includes(origin) ||
      origin.endsWith('.vercel.app') ||
      origin.endsWith('.run.app') ||
      origin.startsWith('http://localhost:'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', 'https://enhancedversion2.vercel.app');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export function getQueryParam(req, ...keys) {
  const query = req.query ?? {};
  for (const key of keys) {
    const raw = query[key];
    if (typeof raw === 'string' && raw.trim() !== '') {
      return raw.trim();
    }
    if (Array.isArray(raw) && typeof raw[0] === 'string' && raw[0].trim() !== '') {
      return raw[0].trim();
    }
  }
  return undefined;
}

export function ensureGetMethod(req, res) {
  applyCorsHeaders(req, res);

  if (req.method && req.method.toUpperCase() === 'OPTIONS') {
    res.status(204).json({});
    return false;
  }

  if (req.method && req.method.toUpperCase() !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(405).json({ error: 'Method not allowed. Use GET.' });
    return false;
  }
  return true;
}

export function getLtaAccountKey() {
  const key = process.env.LTA_ACCOUNT_KEY?.trim();
  return key ? key : null;
}

export async function proxyLtaEndpoint(endpointPath, params, res) {
  const accountKey = getLtaAccountKey();
  if (!accountKey) {
    res.status(503).json({
      error: 'LTA DataMall AccountKey is not configured.',
      hint: 'Set LTA_ACCOUNT_KEY in your server environment variables.',
    });
    return;
  }

  const url = new URL(`${LTA_BASE_URL}/${endpointPath}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      url.searchParams.set(key, value);
    }
  }

  try {
    const upstream = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        AccountKey: accountKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const contentType = upstream.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const payload = isJson ? await upstream.json() : await upstream.text();

    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: `LTA DataMall request failed with status ${upstream.status}`,
        details: typeof payload === 'string' ? payload.slice(0, 300) : payload,
      });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(payload);
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? 'LTA DataMall request timed out.'
        : 'Unable to reach LTA DataMall service.',
    });
  }
}
