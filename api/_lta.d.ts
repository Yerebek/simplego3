export const ALLOWED_ORIGINS: string[];

export interface ApiRequest {
  method?: string;
  query?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): unknown;
  end?(chunk?: unknown): unknown;
  setHeader(name: string, value: string | readonly string[]): unknown;
}

export function applyCorsHeaders(req: ApiRequest, res: ApiResponse): void;
export function getQueryParam(req: ApiRequest, ...keys: string[]): string | undefined;
export function ensureGetMethod(req: ApiRequest, res: ApiResponse): boolean;
export function getLtaAccountKey(): string | null;
export function proxyLtaEndpoint(
  endpointPath: 'v3/BusArrival' | 'TrafficIncidents' | 'TrainServiceAlerts',
  params: Record<string, string | undefined>,
  res: ApiResponse
): Promise<void>;
