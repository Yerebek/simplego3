import {
  ensureGetMethod,
  getQueryParam,
  proxyLtaEndpoint,
  type ApiRequest,
  type ApiResponse,
} from './_lta.js';

const SERVICE_NO_REGEX = /^[A-Za-z0-9]{1,10}$/;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!ensureGetMethod(req, res)) return;

  const serviceNo = getQueryParam(req, 'ServiceNo', 'serviceNo');
  if (serviceNo !== undefined && !SERVICE_NO_REGEX.test(serviceNo)) {
    res.status(400).json({
      error: 'Invalid ServiceNo query parameter.',
    });
    return;
  }

  await proxyLtaEndpoint(
    'TrainServiceAlerts',
    {
      ServiceNo: serviceNo,
    },
    res
  );
}
