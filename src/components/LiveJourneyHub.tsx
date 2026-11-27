import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bus,
  CheckCircle2,
  Cloud,
  CloudRain,
  Compass,
  HelpCircle,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Sun,
  TrainFront,
} from 'lucide-react';
import {
  AssistanceCategory,
  CARD_CHARM_DESIGNS,
  SERVICE_LOCATIONS,
  SINGAPORE_QUICK_LOCATIONS,
  ScreenId,
  TICKET_OFFICE_STOCK,
} from '../data/simplygoData';
import {
  BusArrivalService,
  LtaFeedResult,
  ResolvedLocation,
  TrafficIncidentItem,
  TrainServiceAlertData,
  WeatherSnapshot,
  fetchBusArrival,
  fetchTrafficIncidents,
  fetchTrainServiceAlerts,
  fetchWeatherForecast,
  findNearestAreaName,
  getWeatherJourneyAdvice,
  resolveSingaporeLocation,
  sortLocationsByDistance,
} from '../lib/transitApi';
import { StockStatusIndicator } from './StockStatusIndicator';

interface LiveJourneyHubProps {
  onNavigate: (
    screen: ScreenId,
    options?: {
      assistanceCategory?: AssistanceCategory;
    }
  ) => void;
}

const STORAGE_AREA_KEY = 'simplygo_preferred_weather_area';
const STORAGE_LOC_KEY = 'simplygo_preferred_location';

function formatClockTime(date: Date): string {
  return date.toLocaleTimeString('en-SG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatBusEta(iso: string | undefined): string {
  if (!iso) return '—';
  const diffMin = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (Number.isNaN(diffMin)) return '—';
  if (diffMin <= 1) return 'Arr';
  return `${diffMin} min`;
}

export function LiveJourneyHub({ onNavigate }: LiveJourneyHubProps) {
  // 1. Weather Indicator State (Data.gov.sg)
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(true);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [selectedArea, setSelectedArea] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_AREA_KEY) || 'City';
    } catch {
      return 'City';
    }
  });
  const [showWeatherGuide, setShowWeatherGuide] = useState<boolean>(false);

  // 2. Traffic & Train Indicator State (LTA DataMall)
  const [trafficFeed, setTrafficFeed] =
    useState<LtaFeedResult<TrafficIncidentItem[]> | null>(null);
  const [trainFeed, setTrainFeed] =
    useState<LtaFeedResult<TrainServiceAlertData> | null>(null);
  const [ltaLoading, setLtaLoading] = useState<boolean>(true);
  const [incidentFilter, setIncidentFilter] = useState<string>('');
  const [busStopInput, setBusStopInput] = useState<string>('83139');
  const [serviceNoInput, setServiceNoInput] = useState<string>('7');
  const [busArrivalFeed, setBusArrivalFeed] =
    useState<LtaFeedResult<BusArrivalService[]> | null>(null);
  const [busLoading, setBusLoading] = useState<boolean>(false);
  const [busValidationError, setBusValidationError] = useState<string | null>(
    null
  );

  // 3. Nearest SimplyGo Office State (OneMap / GPS)
  const [locationInput, setLocationInput] = useState<string>('');
  const [resolvedLocation, setResolvedLocation] =
    useState<ResolvedLocation | null>(() => {
      try {
        const saved = localStorage.getItem(STORAGE_LOC_KEY);
        return saved ? (JSON.parse(saved) as ResolvedLocation) : null;
      } catch {
        return null;
      }
    });
  const [locationBusy, setLocationBusy] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadAllLiveFeeds = useCallback(async () => {
    setWeatherLoading(true);
    setLtaLoading(true);
    setWeatherError(null);

    const [weatherRes, trafficRes, trainRes] = await Promise.allSettled([
      fetchWeatherForecast(),
      fetchTrafficIncidents(),
      fetchTrainServiceAlerts(),
    ]);

    if (weatherRes.status === 'fulfilled') {
      setWeather(weatherRes.value);
      const areas = weatherRes.value.forecasts.map((f) => f.area);
      setSelectedArea((prev) =>
        areas.includes(prev) ? prev : areas[0] || 'City'
      );
    } else {
      setWeatherError(
        'Could not load the 2-hour NEA forecast. Try refreshing in a moment.'
      );
    }
    setWeatherLoading(false);

    if (trafficRes.status === 'fulfilled') {
      setTrafficFeed(trafficRes.value);
    }
    if (trainRes.status === 'fulfilled') {
      setTrainFeed(trainRes.value);
    }
    setLtaLoading(false);
    setLastUpdated(new Date());
  }, []);

  useEffect(() => {
    void loadAllLiveFeeds();
  }, [loadAllLiveFeeds]);

  const handleAreaChange = (area: string) => {
    setSelectedArea(area);
    try {
      localStorage.setItem(STORAGE_AREA_KEY, area);
    } catch {
      // Ignore storage failures
    }
  };

  const applyResolvedLocation = (loc: ResolvedLocation) => {
    setResolvedLocation(loc);
    setLocationError(null);
    try {
      localStorage.setItem(STORAGE_LOC_KEY, JSON.stringify(loc));
    } catch {
      // Ignore storage failures
    }
    if (weather?.areas.length) {
      const nearestArea = findNearestAreaName(loc.lat, loc.lng, weather.areas);
      if (nearestArea) handleAreaChange(nearestArea);
    }
  };

  const handleLocationSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = locationInput.trim();
    if (!q) {
      setLocationError(
        'Enter a 6-digit Singapore postal code or MRT station name (e.g. 048619 or Tampines).'
      );
      return;
    }
    setLocationBusy(true);
    setLocationError(null);
    const match = await resolveSingaporeLocation(q, weather?.areas ?? []);
    setLocationBusy(false);
    if (!match) {
      setLocationError(
        `We couldn't find "${q}". Try a 6-digit postal code (e.g. 529508) or pick a station below.`
      );
      return;
    }
    applyResolvedLocation(match);
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setLocationError(
        'Location detection is not supported in this browser. Enter a postal code or pick an area instead.'
      );
      return;
    }
    setLocationBusy(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationBusy(false);
        applyResolvedLocation({
          label: 'Current GPS Location',
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          source: 'gps',
        });
      },
      () => {
        setLocationBusy(false);
        setLocationError(
          'Location permission was declined. Enter a Singapore postal code or pick a quick station below.'
        );
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleCheckBusArrival = async (e: React.FormEvent) => {
    e.preventDefault();
    const stop = busStopInput.trim();
    const svc = serviceNoInput.trim();
    if (!/^\d{5}$/.test(stop)) {
      setBusValidationError('Bus stop code must be 5 digits (e.g. 83139).');
      return;
    }
    if (svc && !/^[A-Za-z0-9]{1,10}$/.test(svc)) {
      setBusValidationError('Service number must be letters/digits only (e.g. 7).');
      return;
    }
    setBusValidationError(null);
    setBusLoading(true);
    const res = await fetchBusArrival(stop, svc || undefined);
    setBusArrivalFeed(res);
    setBusLoading(false);
  };

  const activeForecast =
    weather?.forecasts.find((f) => f.area === selectedArea)?.forecast ??
    weather?.forecasts[0]?.forecast ??
    'Partly Cloudy';
  const weatherAdvice = getWeatherJourneyAdvice(activeForecast);

  const incidents = trafficFeed?.data ?? [];
  const filteredIncidents = incidentFilter.trim()
    ? incidents.filter(
        (item) =>
          item.Message.toLowerCase().includes(incidentFilter.toLowerCase()) ||
          item.Type.toLowerCase().includes(incidentFilter.toLowerCase())
      )
    : incidents;

  const trainData = trainFeed?.data;
  const trainDisrupted = Boolean(
    trainData && (trainData.Status === 2 || trainData.AffectedSegments.length > 0)
  );

  const sortedOffices = resolvedLocation
    ? sortLocationsByDistance(
        resolvedLocation.lat,
        resolvedLocation.lng,
        SERVICE_LOCATIONS
      )
    : SERVICE_LOCATIONS.map((loc) => ({ ...loc, distanceKm: null as number | null }));

  const nearestOffice = sortedOffices[0];
  const nearestOfficeStock = nearestOffice.officeId
    ? TICKET_OFFICE_STOCK[nearestOffice.officeId]
    : undefined;

  return (
    <section
      id="live-journey-hub"
      className="py-10 lg:py-12 bg-white border-b border-slate-200/80"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Section Header + Visibility of System Status */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#3f84c5]">
              Live Commuter Conditions
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#142333] mt-0.5">
              Plan Your Journey Ahead
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Check real-time weather readiness, MRT & road conditions, and your nearest SimplyGo counter before heading out.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {lastUpdated && (
              <span className="text-xs text-slate-500 tabular-nums">
                Updated {formatClockTime(lastUpdated)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadAllLiveFeeds()}
              disabled={weatherLoading || ltaLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 hover:border-[#316aa1] bg-white text-xs font-semibold text-[#142333] hover:text-[#316aa1] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  weatherLoading || ltaLoading ? 'animate-spin' : ''
                }`}
              />
              <span>
                {weatherLoading || ltaLoading ? 'Refreshing...' : 'Refresh Live Data'}
              </span>
            </button>
          </div>
        </div>

        {/* 3-Column Operational Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {/* Card 1: Weather Indicator (#10 Help and Documentation) */}
          <div className="border border-slate-200 rounded-2xl p-6 bg-white flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Data.gov.sg · 2-Hour Forecast
                  </p>
                  <h3 className="text-lg font-bold text-[#142333] mt-0.5">
                    Weather Readiness
                  </h3>
                </div>
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    weatherAdvice.category === 'rain'
                      ? 'bg-amber-50 text-amber-700'
                      : weatherAdvice.category === 'cloudy'
                      ? 'bg-[#ebf2f9] text-[#316aa1]'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {weatherAdvice.category === 'rain' ? (
                    <CloudRain className="w-5 h-5" />
                  ) : weatherAdvice.category === 'cloudy' ? (
                    <Cloud className="w-5 h-5" />
                  ) : (
                    <Sun className="w-5 h-5" />
                  )}
                </div>
              </div>

              {/* Area Selector (#7 Flexibility & Saved Preference) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="weather-area-select"
                  className="text-xs font-semibold text-slate-600 block"
                >
                  Select Planning Area
                </label>
                <select
                  id="weather-area-select"
                  value={selectedArea}
                  onChange={(e) => handleAreaChange(e.target.value)}
                  disabled={!weather}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold text-[#142333] focus:outline-none focus:border-[#316aa1] cursor-pointer"
                >
                  {weather ? (
                    weather.forecasts.map((f) => (
                      <option key={f.area} value={f.area}>
                        {f.area} — {f.forecast}
                      </option>
                    ))
                  ) : (
                    <option value={selectedArea}>{selectedArea}</option>
                  )}
                </select>
              </div>

              {weatherLoading ? (
                <div className="space-y-2 py-2" aria-busy="true">
                  <div className="h-5 w-2/3 bg-slate-100 rounded animate-pulse" />
                  <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
                  <div className="h-4 w-5/6 bg-slate-100 rounded animate-pulse" />
                </div>
              ) : weatherError ? (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                  <p className="font-semibold">{weatherError}</p>
                  <button
                    type="button"
                    onClick={() => void loadAllLiveFeeds()}
                    className="px-2.5 py-1 bg-white border border-amber-300 rounded-md font-semibold cursor-pointer"
                  >
                    Retry Weather Feed
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xl font-bold text-[#142333]">
                      {activeForecast}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums shrink-0">
                      {weather?.validPeriodText}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#316aa1]">
                    {weatherAdvice.headline}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {weatherAdvice.bufferTip}
                  </p>
                </div>
              )}
            </div>

            {/* #10 Help and Documentation: Concise Commute Preparation Guide */}
            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowWeatherGuide((prev) => !prev)}
                className="w-full flex items-center justify-between text-xs font-semibold text-[#316aa1] hover:underline cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>
                    {showWeatherGuide
                      ? 'Hide Journey Preparation Steps'
                      : 'How to Prepare for Today’s Weather'}
                  </span>
                </span>
                <span>{showWeatherGuide ? '−' : '+'}</span>
              </button>

              {showWeatherGuide && (
                <ul className="space-y-1.5 text-xs text-slate-600 pt-1">
                  {weatherAdvice.checklist.map((step, idx) => (
                    <li key={step} className="flex items-start gap-2">
                      <span className="font-mono font-semibold text-[#316aa1] tabular-nums">
                        0{idx + 1}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Card 2: Live Traffic & Train Indicator (#1 Visibility of System Status) */}
          <div className="border border-slate-200 rounded-2xl p-6 bg-white flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    LTA DataMall · Live Network Status
                  </p>
                  <h3 className="text-lg font-bold text-[#142333] mt-0.5">
                    Traffic & Train Indicator
                  </h3>
                </div>
                <div className="w-10 h-10 rounded-xl bg-[#ebf2f9] text-[#316aa1] flex items-center justify-center shrink-0">
                  <TrainFront className="w-5 h-5" />
                </div>
              </div>

              {ltaLoading ? (
                <div className="space-y-2.5 py-2" aria-busy="true">
                  <div className="h-10 w-full bg-slate-100 rounded-lg animate-pulse" />
                  <div className="h-16 w-full bg-slate-100 rounded-lg animate-pulse" />
                </div>
              ) : trafficFeed?.needsKey || trainFeed?.needsKey ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                  <div className="flex items-start gap-2 text-[#142333] font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>Waiting for LTA DataMall AccountKey</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Add <span className="font-mono text-[#142333]">LTA_ACCOUNT_KEY</span> to your server environment variables to stream live MRT alerts, road traffic incidents, and bus arrivals.
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadAllLiveFeeds()}
                    className="px-3 py-1.5 bg-white border border-slate-300 hover:border-[#316aa1] rounded-lg font-semibold text-[#142333] cursor-pointer"
                  >
                    Retry Connection
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* MRT / LRT Train Service Status */}
                  <div
                    className={`p-3.5 rounded-xl border ${
                      trainDisrupted
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold">
                      {trainDisrupted ? (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {trainDisrupted
                          ? 'Train Service Alert Active'
                          : 'MRT & LRT Running Normally'}
                      </span>
                    </div>
                    {trainDisrupted && trainData?.Message?.[0]?.Content && (
                      <p className="mt-1.5 text-xs leading-relaxed">
                        {trainData.Message[0].Content}
                      </p>
                    )}
                    {!trainDisrupted && (
                      <p className="mt-1 text-xs opacity-85">
                        No active rail service disruptions reported by LTA.
                      </p>
                    )}
                  </div>

                  {/* Road Traffic Incidents List */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#142333]">
                        Active Road Incidents
                      </span>
                      <span className="font-mono font-semibold text-[#316aa1] tabular-nums">
                        {filteredIncidents.length}
                        {incidentFilter ? ` / ${incidents.length}` : ''}
                      </span>
                    </div>

                    {incidents.length > 0 && (
                      <input
                        type="search"
                        value={incidentFilter}
                        onChange={(e) => setIncidentFilter(e.target.value)}
                        placeholder="Filter by road or expressway (e.g. PIE, ECP)..."
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-[#316aa1]"
                        aria-label="Filter live road traffic incidents"
                      />
                    )}

                    {filteredIncidents.length === 0 ? (
                      <p className="text-xs text-slate-500 py-1">
                        {incidentFilter
                          ? `No incidents matching "${incidentFilter}".`
                          : 'No major road incidents reported right now.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100 max-h-36 overflow-y-auto pr-1">
                        {filteredIncidents.slice(0, 4).map((inc, idx) => (
                          <li key={`${inc.Type}-${idx}`} className="py-2 text-xs">
                            <span className="font-semibold text-[#142333]">
                              {inc.Type}
                            </span>
                            <p className="text-slate-600 mt-0.5 leading-snug">
                              {inc.Message}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Bus Service Arrival Check (&ServiceNo=7) */}
              <form
                onSubmit={handleCheckBusArrival}
                className="pt-3 border-t border-slate-100 space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#142333] inline-flex items-center gap-1.5">
                    <Bus className="w-3.5 h-3.5 text-[#316aa1]" />
                    <span>Quick Bus Arrival Check</span>
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Stop + Service
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    value={busStopInput}
                    onChange={(e) => {
                      setBusStopInput(e.target.value);
                      if (busValidationError) setBusValidationError(null);
                    }}
                    placeholder="Stop 83139"
                    className="w-24 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono tabular-nums focus:outline-none focus:border-[#316aa1]"
                    aria-label="5-digit bus stop code"
                  />
                  <input
                    type="text"
                    maxLength={8}
                    value={serviceNoInput}
                    onChange={(e) => {
                      setServiceNoInput(e.target.value);
                      if (busValidationError) setBusValidationError(null);
                    }}
                    placeholder="Svc e.g. 7"
                    className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-[#316aa1]"
                    aria-label="Bus service number"
                  />
                  <button
                    type="submit"
                    disabled={busLoading}
                    className="px-3 py-1.5 bg-[#316aa1] hover:bg-[#255582] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {busLoading ? '...' : 'Check'}
                  </button>
                </div>

                {busValidationError && (
                  <p className="text-xs text-red-700">{busValidationError}</p>
                )}

                {busArrivalFeed && !busLoading && (
                  <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    {!busArrivalFeed.ok ? (
                      <p className="text-slate-600">
                        {busArrivalFeed.errorMessage}
                      </p>
                    ) : (busArrivalFeed.data?.length ?? 0) === 0 ? (
                      <p className="text-slate-600">
                        No active arrival data for stop {busStopInput}
                        {serviceNoInput ? ` (Service ${serviceNoInput})` : ''}.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {busArrivalFeed.data!.slice(0, 3).map((svc) => (
                          <div
                            key={svc.ServiceNo}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="font-mono font-bold text-[#142333]">
                              Bus {svc.ServiceNo}
                            </span>
                            <span className="font-mono text-[#316aa1] font-semibold tabular-nums">
                              {formatBusEta(svc.NextBus?.EstimatedArrival)} ·{' '}
                              {formatBusEta(svc.NextBus2?.EstimatedArrival)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </form>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => onNavigate('services')}
                className="text-xs font-semibold text-[#316aa1] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Full Traffic & Fare Tools</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Card 3: Nearest SimplyGo Office Finder (#7 Flexibility & Efficiency) */}
          <div className="border border-slate-200 rounded-2xl p-6 bg-white flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    OneMap · EZ-Link & Assistance Locator
                  </p>
                  <h3 className="text-lg font-bold text-[#142333] mt-0.5">
                    Nearest SimplyGo Office
                  </h3>
                </div>
                <div className="w-10 h-10 rounded-xl bg-[#ebf2f9] text-[#316aa1] flex items-center justify-center shrink-0">
                  <Compass className="w-5 h-5" />
                </div>
              </div>

              <form onSubmit={handleLocationSearch} className="flex gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={locationInput}
                    onChange={(e) => {
                      setLocationInput(e.target.value);
                      if (locationError) setLocationError(null);
                    }}
                    placeholder="Postal code or MRT (e.g. 529508)"
                    className="w-full pl-8 pr-2.5 py-2 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-[#316aa1]"
                    aria-label="Enter Singapore postal code or MRT station"
                  />
                </div>
                <button
                  type="submit"
                  disabled={locationBusy}
                  className="px-3 py-2 bg-[#316aa1] hover:bg-[#255582] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  Find
                </button>
                <button
                  type="button"
                  onClick={handleUseGps}
                  disabled={locationBusy}
                  title="Use my current location"
                  aria-label="Use my current GPS location"
                  className="px-2.5 py-2 border border-slate-200 hover:border-[#316aa1] rounded-lg text-slate-700 hover:text-[#316aa1] transition-colors shrink-0 cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                </button>
              </form>

              {/* Quick MRT Presets (#6 Recognition & #7 Efficiency) */}
              <div className="flex flex-wrap gap-1.5">
                {SINGAPORE_QUICK_LOCATIONS.slice(0, 4).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setLocationInput(preset.label);
                      applyResolvedLocation({
                        label: preset.label,
                        lat: preset.lat,
                        lng: preset.lng,
                        source: 'station-directory',
                      });
                    }}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-[#ebf2f9] text-slate-700 hover:text-[#316aa1] text-xs font-semibold rounded-md transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
                {resolvedLocation && (
                  <button
                    type="button"
                    onClick={() => {
                      setResolvedLocation(null);
                      setLocationInput('');
                      setLocationError(null);
                      try {
                        localStorage.removeItem(STORAGE_LOC_KEY);
                      } catch {
                        // Ignore
                      }
                    }}
                    className="px-2 py-1 text-xs font-medium text-slate-500 hover:text-[#142333] cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>

              {locationError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {locationError}
                </div>
              )}

              {/* Nearest Match Result */}
              <div className="p-4 rounded-xl bg-[#ebf2f9]/65 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#316aa1]">
                    {resolvedLocation
                      ? `Nearest to ${resolvedLocation.label}`
                      : 'Featured SimplyGo Ticket Office'}
                  </span>
                  {nearestOffice.distanceKm !== null && (
                    <span className="font-mono font-bold text-[#142333] tabular-nums">
                      {nearestOffice.distanceKm.toFixed(1)} km
                    </span>
                  )}
                </div>

                <div>
                  <h4 className="text-sm font-bold text-[#142333]">
                    {nearestOffice.name}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#316aa1] shrink-0 mt-0.5" />
                    <span>
                      {nearestOffice.station} · {nearestOffice.hours}
                    </span>
                  </p>
                </div>

                {nearestOfficeStock && (
                  <div className="pt-2 border-t border-slate-200/80 space-y-1">
                    {Object.entries(nearestOfficeStock)
                      .slice(0, 2)
                      .map(([designId, entry]) => {
                        const design = CARD_CHARM_DESIGNS.find(
                          (d) => d.id === designId
                        );
                        if (!design) return null;
                        return (
                          <div
                            key={designId}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-slate-700 truncate">
                              {design.name}
                            </span>
                            <StockStatusIndicator
                              status={entry.status}
                              compact
                            />
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  onNavigate('locations', { assistanceCategory: 'ticket-office' })
                }
                className="text-xs font-semibold text-[#316aa1] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Compare All Offices by Distance</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <a
                href={`https://www.onemap.gov.sg/?lat=${nearestOffice.lat}&lng=${nearestOffice.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-slate-500 hover:text-[#316aa1] whitespace-nowrap shrink-0"
              >
                OneMap →
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
