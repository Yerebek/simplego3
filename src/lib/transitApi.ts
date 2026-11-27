import {
  SERVICE_LOCATIONS,
  SINGAPORE_POSTAL_SECTORS,
  SINGAPORE_QUICK_LOCATIONS,
  ServiceLocation,
} from '../data/simplygoData';

export const VERCEL_DEPLOYMENT_URL = 'https://enhancedversion2.vercel.app';

const CONFIGURED_API_BASE = (
  import.meta.env.VITE_API_BASE_URL as string | undefined
)?.trim().replace(/\/+$/, '');

export interface WeatherAreaMetadata {
  name: string;
  label_location: {
    latitude: number;
    longitude: number;
  };
}

export interface WeatherForecastEntry {
  area: string;
  forecast: string;
}

export interface WeatherSnapshot {
  updatedAt: string;
  validPeriodText: string;
  validStart: string;
  validEnd: string;
  areas: WeatherAreaMetadata[];
  forecasts: WeatherForecastEntry[];
}

export interface TrafficIncidentItem {
  Type: string;
  Latitude: number;
  Longitude: number;
  Message: string;
}

export interface TrainAlertSegment {
  Line: string;
  Direction?: string;
  Stations?: string;
  FreePublicBus?: string;
  FreeMRTShuttle?: string;
  MRTShuttleDirection?: string;
}

export interface TrainServiceAlertData {
  Status: number; // 1 = normal, 2 = disrupted
  AffectedSegments: TrainAlertSegment[];
  Message: Array<{ Content: string; CreatedDate?: string }>;
}

export interface BusArrivalService {
  ServiceNo: string;
  Operator: string;
  NextBus?: {
    EstimatedArrival: string;
    Load: string;
    Feature: string;
    Type: string;
  };
  NextBus2?: {
    EstimatedArrival: string;
    Load: string;
  };
}

export interface ResolvedLocation {
  label: string;
  lat: number;
  lng: number;
  source: 'onemap' | 'gps' | 'postal-sector' | 'station-directory';
  address?: string;
}

export interface LtaFeedResult<T> {
  ok: boolean;
  needsKey: boolean;
  data?: T;
  errorMessage?: string;
  sourceLabel: string;
}

function buildApiUrl(path: string, baseOverride?: string): string {
  const base = baseOverride ?? CONFIGURED_API_BASE ?? '';
  return `${base}${path}`;
}

async function fetchJsonWithFallback(
  path: string
): Promise<{ status: number; ok: boolean; body: Record<string, unknown>; sourceLabel: string }> {
  const primaryUrl = buildApiUrl(path);
  try {
    const resp = await fetch(primaryUrl, { headers: { Accept: 'application/json' } });
    const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (resp.ok) {
      return { status: resp.status, ok: true, body, sourceLabel: primaryUrl.startsWith('http') ? VERCEL_DEPLOYMENT_URL : 'Server API' };
    }

    // If local server does not have LTA_ACCOUNT_KEY configured yet, check the configured Vercel deployment URL
    if (
      resp.status === 503 &&
      !CONFIGURED_API_BASE &&
      typeof window !== 'undefined' &&
      window.location.origin !== VERCEL_DEPLOYMENT_URL
    ) {
      try {
        const remoteResp = await fetch(`${VERCEL_DEPLOYMENT_URL}${path}`, {
          headers: { Accept: 'application/json' },
        });
        if (remoteResp.ok) {
          const remoteBody = (await remoteResp.json().catch(() => ({}))) as Record<string, unknown>;
          return {
            status: remoteResp.status,
            ok: true,
            body: remoteBody,
            sourceLabel: VERCEL_DEPLOYMENT_URL,
          };
        }
      } catch {
        // Ignore remote fallback errors and return primary 503 response
      }
    }

    return { status: resp.status, ok: false, body, sourceLabel: 'Server API' };
  } catch {
    return {
      status: 0,
      ok: false,
      body: { error: 'Unable to reach transit API right now.' },
      sourceLabel: 'Server API',
    };
  }
}

export async function fetchWeatherForecast(): Promise<WeatherSnapshot> {
  const endpoints = [
    buildApiUrl('/api/weather'),
    'https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast',
  ];

  for (const url of endpoints) {
    try {
      const resp = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        data?: {
          area_metadata?: WeatherAreaMetadata[];
          items?: Array<{
            update_timestamp?: string;
            valid_period?: { start?: string; end?: string; text?: string };
            forecasts?: WeatherForecastEntry[];
          }>;
        };
      };
      const item = json.data?.items?.[0];
      const areas = json.data?.area_metadata ?? [];
      if (item && Array.isArray(item.forecasts) && item.forecasts.length > 0) {
        return {
          updatedAt: item.update_timestamp ?? new Date().toISOString(),
          validPeriodText: item.valid_period?.text ?? 'Next 2 hours',
          validStart: item.valid_period?.start ?? '',
          validEnd: item.valid_period?.end ?? '',
          areas,
          forecasts: item.forecasts,
        };
      }
    } catch {
      // Try next endpoint
    }
  }

  throw new Error(
    'Live 2-hour weather forecast from Data.gov.sg is temporarily unavailable.'
  );
}

export async function fetchTrafficIncidents(
  serviceNo?: string
): Promise<LtaFeedResult<TrafficIncidentItem[]>> {
  const qs = serviceNo?.trim()
    ? `?ServiceNo=${encodeURIComponent(serviceNo.trim())}`
    : '';
  const result = await fetchJsonWithFallback(`/api/trafficincidents${qs}`);

  if (result.ok) {
    const items = Array.isArray(result.body.value)
      ? (result.body.value as TrafficIncidentItem[])
      : [];
    return {
      ok: true,
      needsKey: false,
      data: items,
      sourceLabel: result.sourceLabel,
    };
  }

  const isMissingKey = result.status === 503;
  return {
    ok: false,
    needsKey: isMissingKey,
    errorMessage: isMissingKey
      ? 'Live LTA DataMall traffic alerts activate as soon as LTA_ACCOUNT_KEY is added to your environment settings.'
      : String(
          result.body.error ||
            'Could not load live traffic incidents from LTA DataMall.'
        ),
    sourceLabel: result.sourceLabel,
  };
}

export async function fetchTrainServiceAlerts(
  serviceNo?: string
): Promise<LtaFeedResult<TrainServiceAlertData>> {
  const qs = serviceNo?.trim()
    ? `?ServiceNo=${encodeURIComponent(serviceNo.trim())}`
    : '';
  const result = await fetchJsonWithFallback(`/api/trainservicealerts${qs}`);

  if (result.ok) {
    const val = (result.body.value ?? {}) as Partial<TrainServiceAlertData>;
    return {
      ok: true,
      needsKey: false,
      data: {
        Status: typeof val.Status === 'number' ? val.Status : 1,
        AffectedSegments: Array.isArray(val.AffectedSegments)
          ? val.AffectedSegments
          : [],
        Message: Array.isArray(val.Message) ? val.Message : [],
      },
      sourceLabel: result.sourceLabel,
    };
  }

  const isMissingKey = result.status === 503;
  return {
    ok: false,
    needsKey: isMissingKey,
    errorMessage: isMissingKey
      ? 'Live MRT/LRT train service alerts activate once LTA_ACCOUNT_KEY is configured.'
      : String(
          result.body.error ||
            'Could not load train service alerts from LTA DataMall.'
        ),
    sourceLabel: result.sourceLabel,
  };
}

export async function fetchBusArrival(
  busStopCode: string,
  serviceNo?: string
): Promise<LtaFeedResult<BusArrivalService[]>> {
  const params = new URLSearchParams({ BusStopCode: busStopCode.trim() });
  if (serviceNo?.trim()) {
    params.set('ServiceNo', serviceNo.trim());
  }
  const result = await fetchJsonWithFallback(
    `/api/busarrival?${params.toString()}`
  );

  if (result.ok) {
    const services = Array.isArray(result.body.Services)
      ? (result.body.Services as BusArrivalService[])
      : [];
    return {
      ok: true,
      needsKey: false,
      data: services,
      sourceLabel: result.sourceLabel,
    };
  }

  const isMissingKey = result.status === 503;
  return {
    ok: false,
    needsKey: isMissingKey,
    errorMessage: isMissingKey
      ? 'Live Bus Arrival times require LTA_ACCOUNT_KEY on the server.'
      : String(
          result.body.error ||
            'Unable to fetch bus arrival estimates for that stop.'
        ),
    sourceLabel: result.sourceLabel,
  };
}

export async function resolveSingaporeLocation(
  rawQuery: string,
  weatherAreas: WeatherAreaMetadata[] = []
): Promise<ResolvedLocation | null> {
  const q = rawQuery.trim();
  if (!q) return null;

  // 1. Try OneMap server proxy first when configured
  try {
    const resp = await fetch(
      buildApiUrl(`/api/onemap?searchVal=${encodeURIComponent(q)}`),
      { headers: { Accept: 'application/json' } }
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        found?: number;
        results?: Array<{
          SEARCHVAL?: string;
          ADDRESS?: string;
          POSTAL?: string;
          LATITUDE?: string;
          LONGITUDE?: string;
        }>;
      };
      const first = data.results?.[0];
      if (first?.LATITUDE && first?.LONGITUDE) {
        const lat = Number(first.LATITUDE);
        const lng = Number(first.LONGITUDE);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            label: first.SEARCHVAL || q,
            address: first.ADDRESS,
            lat,
            lng,
            source: 'onemap',
          };
        }
      }
    }
  } catch {
    // Fall through to resilient Singapore postal/landmark directory
  }

  // 2. Six-digit Singapore postal code sector matching
  const postalMatch = q.match(/^\d{6}$/);
  if (postalMatch) {
    const sector = q.slice(0, 2);
    const hit = SINGAPORE_POSTAL_SECTORS[sector];
    if (hit) {
      return {
        label: `Postal ${q} (${hit.area})`,
        lat: hit.lat,
        lng: hit.lng,
        source: 'postal-sector',
      };
    }
  }

  // 3. Match quick MRT / station presets or SimplyGo service locations
  const lower = q.toLowerCase();
  const presetHit = SINGAPORE_QUICK_LOCATIONS.find(
    (p) =>
      p.label.toLowerCase().includes(lower) ||
      p.area.toLowerCase().includes(lower) ||
      p.postalCode === q
  );
  if (presetHit) {
    return {
      label: presetHit.label,
      lat: presetHit.lat,
      lng: presetHit.lng,
      source: 'station-directory',
    };
  }

  const officeHit = SERVICE_LOCATIONS.find(
    (loc) =>
      loc.station.toLowerCase().includes(lower) ||
      loc.name.toLowerCase().includes(lower) ||
      loc.planningArea.toLowerCase().includes(lower)
  );
  if (officeHit) {
    return {
      label: officeHit.station,
      lat: officeHit.lat,
      lng: officeHit.lng,
      source: 'station-directory',
    };
  }

  // 4. Match any of the 47 Singapore planning areas from NEA/Data.gov.sg
  const areaHit = weatherAreas.find((a) =>
    a.name.toLowerCase().includes(lower)
  );
  if (areaHit) {
    return {
      label: areaHit.name,
      lat: areaHit.label_location.latitude,
      lng: areaHit.label_location.longitude,
      source: 'station-directory',
    };
  }

  // 5. Partial match across Singapore postal sector descriptions
  const sectorEntry = Object.values(SINGAPORE_POSTAL_SECTORS).find((s) =>
    s.area.toLowerCase().includes(lower)
  );
  if (sectorEntry) {
    return {
      label: sectorEntry.area,
      lat: sectorEntry.lat,
      lng: sectorEntry.lng,
      source: 'postal-sector',
    };
  }

  return null;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function sortLocationsByDistance(
  lat: number,
  lng: number,
  locations: ServiceLocation[] = SERVICE_LOCATIONS
): Array<ServiceLocation & { distanceKm: number }> {
  return [...locations]
    .map((loc) => ({
      ...loc,
      distanceKm: haversineDistanceKm(lat, lng, loc.lat, loc.lng),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export function findNearestAreaName(
  lat: number,
  lng: number,
  areas: WeatherAreaMetadata[]
): string | null {
  if (areas.length === 0) return null;
  let closest = areas[0];
  let best = haversineDistanceKm(
    lat,
    lng,
    closest.label_location.latitude,
    closest.label_location.longitude
  );
  for (let i = 1; i < areas.length; i++) {
    const candidate = areas[i];
    const dist = haversineDistanceKm(
      lat,
      lng,
      candidate.label_location.latitude,
      candidate.label_location.longitude
    );
    if (dist < best) {
      best = dist;
      closest = candidate;
    }
  }
  return closest.name;
}

export function getWeatherJourneyAdvice(forecast: string): {
  category: 'rain' | 'cloudy' | 'fair';
  headline: string;
  bufferTip: string;
  checklist: string[];
} {
  const lower = forecast.toLowerCase();
  if (
    lower.includes('thunder') ||
    lower.includes('heavy') ||
    lower.includes('shower') ||
    lower.includes('rain')
  ) {
    return {
      category: 'rain',
      headline: 'Wet-weather commute ahead',
      bufferTip:
        'Allow 10–15 extra minutes for slower road traffic and sheltered MRT linkways.',
      checklist: [
        'Leave early and bring an umbrella for open bus-stop transfers.',
        'Prefer MRT or sheltered linkways where possible during heavy showers.',
        'Check live bus arrival times before leaving shelter.',
      ],
    };
  }

  if (lower.includes('cloud') || lower.includes('wind') || lower.includes('hazy')) {
    return {
      category: 'cloudy',
      headline: 'Mild travel conditions',
      bufferTip:
        'Normal journey times expected; keep an eye on showers if clouds thicken.',
      checklist: [
        'Standard bus and MRT transfer times apply across your route.',
        'Keep your SimplyGo card topped up or Auto Top-Up enabled before boarding.',
        'Check Train Service Alerts below for any line advisories.',
      ],
    };
  }

  return {
    category: 'fair',
    headline: 'Clear travel conditions',
    bufferTip:
      'Smooth outdoor transfers expected across MRT stations and bus interchanges.',
    checklist: [
      'Normal walking and bus transfer durations apply.',
      'Good visibility for cycling or last-mile walks to MRT stations.',
      'Use the nearest SimplyGo office finder if you need card support along the way.',
    ],
  };
}
