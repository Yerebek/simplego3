const LTA_BASE_URL = 'https://datamall2.mytransport.sg/ltaodataservice';
const REQUEST_TIMEOUT_MS = 10_000;

export interface ApiRequest {
  method?: string;
  query?: Record<string, unknown>;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): unknown;
  setHeader(name: string, value: string | readonly string[]): unknown;
}

export function getQueryParam(
  req: ApiRequest,
  ...keys: string[]
): string | undefined {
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

export function ensureGetMethod(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method && req.method.toUpperCase() !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed. Use GET.' });
    return false;
  }
  return true;
}

export function getLtaAccountKey(): string | null {
  const key = process.env.LTA_ACCOUNT_KEY?.trim();
  return key ? key : null;
}

export async function proxyLtaEndpoint(
  endpointPath: 'v3/BusArrival' | 'TrafficIncidents' | 'TrainServiceAlerts',
  params: Record<string, string | undefined>,
  res: ApiResponse
): Promise<void> {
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
