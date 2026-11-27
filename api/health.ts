import {
  ensureGetMethod,
  getLtaAccountKey,
  type ApiRequest,
  type ApiResponse,
} from './_lta.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (!ensureGetMethod(req, res)) return;

  const oneMapConfigured = Boolean(
    process.env.ONEMAP_API_TOKEN?.trim() ||
      (process.env.ONEMAP_EMAIL?.trim() && process.env.ONEMAP_PASSWORD?.trim())
  );

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    service: 'simplygo-transit-api',
    timestamp: new Date().toISOString(),
    endpoints: {
      ltaConfigured: getLtaAccountKey() !== null,
      weatherReady: true,
      oneMapConfigured,
    },
  });
}
