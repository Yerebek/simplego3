import {
  ensureGetMethod,
  getQueryParam,
  proxyLtaEndpoint,
  type ApiRequest,
  type ApiResponse,
} from './_lta.ts';

const BUS_STOP_CODE_REGEX = /^\d{5}$/;
const SERVICE_NO_REGEX = /^[A-Za-z0-9]{1,10}$/;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!ensureGetMethod(req, res)) return;

  const busStopCode = getQueryParam(req, 'BusStopCode', 'busStopCode');
  const serviceNo = getQueryParam(req, 'ServiceNo', 'serviceNo');

  if (!busStopCode || !BUS_STOP_CODE_REGEX.test(busStopCode)) {
    res.status(400).json({
      error: 'A valid 5-digit BusStopCode query parameter is required (e.g. ?BusStopCode=83139).',
    });
    return;
  }

  if (serviceNo !== undefined && !SERVICE_NO_REGEX.test(serviceNo)) {
    res.status(400).json({
      error: 'Invalid ServiceNo query parameter. Use alphanumeric characters only (e.g. &ServiceNo=7).',
    });
    return;
  }

  await proxyLtaEndpoint(
    'v3/BusArrival',
    {
      BusStopCode: busStopCode,
      ServiceNo: serviceNo,
    },
    res
  );
}
