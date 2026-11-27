import {
  ensureGetMethod,
  getLtaAccountKey,
  type ApiRequest,
  type ApiResponse,
} from './_lta.ts';

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (!ensureGetMethod(req, res)) return;

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    service: 'simplygo-lta-api',
    timestamp: new Date().toISOString(),
    ltaConfigured: getLtaAccountKey() !== null,
  });
}
