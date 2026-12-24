import type { CurrencyCode, GeoPoint, WeatherForecastDay, WeatherReport } from '../src/types/travel';
import { convertCurrency, STATIC_FX_PER_USD } from '../src/utils/budget';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function fetchWithTimeoutRetry(url: string, timeoutMs = 4500, retries = 1): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'TripMateAI/1.0 (Travel Planner)' },
      });
      clearTimeout(timer);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
  }
  throw lastErr;
}

function weatherCodeToCondition(code: number): { condition: string; tip?: string } {
  if (code === 0) return { condition: 'Clear & Sunny' };
  if (code <= 3) return { condition: 'Partly Cloudy' };
  if (code === 45 || code === 48) return { condition: 'Misty / Foggy', tip: 'Morning fog possible — allow buffer on scenic drives.' };
  if (code >= 51 && code <= 67) return { condition: 'Rain Showers', tip: 'Swap outdoor stops for museums, covered markets, or cafes.' };
  if (code >= 71 && code <= 77) return { condition: 'Snow / Sleet', tip: 'Pack insulated layers and verify rail/road status.' };
  if (code >= 80 && code <= 82) return { condition: 'Passing Showers', tip: 'Carry a compact umbrella and keep indoor backups handy.' };
  if (code >= 95) return { condition: 'Thunderstorms', tip: 'Prioritize indoor cultural sites and avoid coastal cliffs.' };
  return { condition: 'Variable' };
}

export async function fetchLiveWeather(lat: number, lng: number, location: string): Promise<WeatherReport> {
  const cacheKey = `wx:${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = getCached<WeatherReport>(cacheKey);
  if (cached) return { ...cached, freshness: 'cached' };

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&timezone=auto&forecast_days=7`;

  try {
    const res = await fetchWithTimeoutRetry(url, 4000, 1);
    const json = (await res.json()) as {
      daily?: {
        time: string[];
        weather_code: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_probability_max: number[];
        wind_speed_10m_max: number[];
      };
    };
    const d = json.daily;
    if (!d || !Array.isArray(d.time) || d.time.length === 0) {
      throw new Error('Malformed weather payload');
    }
    const days: WeatherForecastDay[] = d.time.map((date, idx) => {
      const code = d.weather_code?.[idx] ?? 0;
      const mapped = weatherCodeToCondition(code);
      return {
        date,
        tempMinC: Math.round(d.temperature_2m_min?.[idx] ?? 18),
        tempMaxC: Math.round(d.temperature_2m_max?.[idx] ?? 26),
        precipitationProb: Math.round(d.precipitation_probability_max?.[idx] ?? 0),
        weatherCode: code,
        condition: mapped.condition,
        windSpeedKmh: Math.round(d.wind_speed_10m_max?.[idx] ?? 10),
        rainyDayTip: mapped.tip,
      };
    });

    const rainyDays = days.filter((x) => x.precipitationProb >= 40).length;
    const report: WeatherReport = {
      location,
      coords: { lat, lng },
      freshness: 'live',
      sourceLabel: 'Open-Meteo Live Forecast',
      retrievedAt: new Date().toISOString().slice(0, 10),
      days,
      advisory:
        rainyDays > 0
          ? `${rainyDays} day${rainyDays > 1 ? 's' : ''} show elevated rain probability — rainy-day alternatives are flagged in your itinerary.`
          : 'Mostly favorable outdoor conditions across the forecast window.',
    };
    setCached(cacheKey, report, 30 * 60 * 1000);
    return report;
  } catch {
    return {
      location,
      coords: { lat, lng },
      freshness: 'demo_estimate',
      sourceLabel: 'Open-Meteo Unavailable (Seasonal Fallback)',
      retrievedAt: new Date().toISOString().slice(0, 10),
      days: [],
      advisory: 'Live forecast temporarily unreachable; displaying stored seasonal estimates.',
    };
  }
}

export async function fetchExchangeRates(): Promise<{
  base: CurrencyCode;
  rates: Record<CurrencyCode, number>;
  freshness: 'live' | 'cached' | 'demo_estimate';
  sourceLabel: string;
  retrievedAt: string;
}> {
  const cacheKey = 'fx:USD';
  const cached = getCached<Record<CurrencyCode, number>>(cacheKey);
  if (cached) {
    return {
      base: 'USD',
      rates: cached,
      freshness: 'cached',
      sourceLabel: 'Frankfurter FX (Cached)',
      retrievedAt: new Date().toISOString().slice(0, 10),
    };
  }

  try {
    const res = await fetchWithTimeoutRetry(
      'https://api.frankfurter.app/latest?from=USD&to=INR,EUR,JPY,GBP,SGD,THB',
      3500,
      1
    );
    const json = (await res.json()) as { rates?: Record<string, number>; date?: string };
    if (!json.rates) throw new Error('Invalid FX payload');
    const merged: Record<CurrencyCode, number> = {
      USD: 1,
      INR: json.rates.INR ?? STATIC_FX_PER_USD.INR,
      EUR: json.rates.EUR ?? STATIC_FX_PER_USD.EUR,
      JPY: json.rates.JPY ?? STATIC_FX_PER_USD.JPY,
      GBP: json.rates.GBP ?? STATIC_FX_PER_USD.GBP,
      SGD: json.rates.SGD ?? STATIC_FX_PER_USD.SGD,
      THB: json.rates.THB ?? STATIC_FX_PER_USD.THB,
      AED: STATIC_FX_PER_USD.AED, // Fixed peg to USD
      VND: STATIC_FX_PER_USD.VND,
    };
    setCached(cacheKey, merged, 60 * 60 * 1000);
    return {
      base: 'USD',
      rates: merged,
      freshness: 'live',
      sourceLabel: 'Frankfurter / ECB Live Rates',
      retrievedAt: json.date || new Date().toISOString().slice(0, 10),
    };
  } catch {
    return {
      base: 'USD',
      rates: { ...STATIC_FX_PER_USD },
      freshness: 'demo_estimate',
      sourceLabel: 'Static Demo FX Table (Offline Fallback)',
      retrievedAt: '2026-12-21',
    };
  }
}

export async function geocodePlace(query: string): Promise<{ point: GeoPoint; freshness: 'live' | 'demo_estimate' } | null> {
  const key = `geo:${query.toLowerCase().trim()}`;
  const cached = getCached<GeoPoint>(key);
  if (cached) return { point: cached, freshness: 'live' };

  try {
    const res = await fetchWithTimeoutRetry(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
      3500,
      0
    );
    const items = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
    if (!items.length) return null;
    const point: GeoPoint = {
      lat: parseFloat(items[0].lat),
      lng: parseFloat(items[0].lon),
      label: items[0].display_name.split(',')[0],
    };
    setCached(key, point, 24 * 60 * 60 * 1000);
    return { point, freshness: 'live' };
  } catch {
    return null;
  }
}

export type OrsProfile = 'driving-car' | 'cycling-regular' | 'foot-walking';

export interface RouteResult {
  distanceKm: number;
  durationMinutes: number;
  points: GeoPoint[];
  freshness: 'live' | 'cached' | 'demo_estimate';
  provider: 'openrouteservice' | 'osrm';
  sourceLabel: string;
  profile: OrsProfile;
}

let lastOrsDiagnostic: string | null = null;

export function getLastOrsDiagnostic(): string | null {
  return lastOrsDiagnostic;
}

function normalizeOrsApiKey(raw?: string): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  // Strip accidental surrounding quotes pasted into env config
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned || cleaned === 'MY_OPENROUTESERVICE_API_KEY') return null;
  return cleaned;
}

export function hasOpenRouteServiceKey(): boolean {
  return Boolean(normalizeOrsApiKey(process.env.OPENROUTESERVICE_API_KEY));
}

export function mapTransportModeToOrsProfile(mode?: string): OrsProfile {
  if (mode === 'bicycle') return 'cycling-regular';
  if (mode === 'walking') return 'foot-walking';
  return 'driving-car';
}

export function buildOrsCoordinates(
  from: GeoPoint,
  to: GeoPoint,
  waypoints: GeoPoint[] = []
): Array<[number, number]> {
  return [from, ...waypoints, to].map((pt) => [pt.lng, pt.lat]);
}

export function downsampleRoutePoints(points: GeoPoint[], maxPoints = 220): GeoPoint[] {
  if (points.length <= maxPoints || maxPoints < 2) return points;
  const result: GeoPoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? points.length - 1 : Math.round(i * step);
    result.push(points[idx]);
  }
  return result;
}

export type OrsRouteOutcome =
  | { kind: 'ok'; route: RouteResult }
  | { kind: 'no_route'; reason: string }
  | { kind: 'error'; reason: string };

export async function fetchOpenRouteServiceOutcome(
  from: GeoPoint,
  to: GeoPoint,
  waypoints: GeoPoint[] = [],
  profile: OrsProfile = 'driving-car'
): Promise<OrsRouteOutcome> {
  const apiKey = normalizeOrsApiKey(process.env.OPENROUTESERVICE_API_KEY);
  if (!apiKey) {
    lastOrsDiagnostic = 'key_missing';
    return { kind: 'error', reason: 'OPENROUTESERVICE_API_KEY not configured' };
  }

  const coordinates = buildOrsCoordinates(from, to, waypoints);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const authHeader = apiKey.startsWith('Bearer ') ? apiKey : apiKey;
    const res = await fetch(
      `https://api.heigit.org/openrouteservice/v2/directions/${profile}/geojson`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json, application/geo+json, application/gpx+xml, img/png; charset=utf-8',
          'User-Agent': 'TripMateAI/1.0 (Travel Planner)',
        },
        body: JSON.stringify({
          coordinates,
          instructions: false,
          radiuses: coordinates.map(() => 1500),
        }),
      }
    );
    clearTimeout(timer);
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      let safeMsg = `HTTP ${res.status}`;
      let errCode: number | undefined;
      try {
        const parsed = JSON.parse(errBody) as { error?: { message?: string; code?: number } | string };
        if (typeof parsed.error === 'string') {
          safeMsg = `HTTP ${res.status}: ${parsed.error.slice(0, 140)}`;
        } else if (parsed.error?.message) {
          errCode = parsed.error.code;
          safeMsg = `HTTP ${res.status}: ${parsed.error.message.slice(0, 140)}`;
        }
      } catch {
        // Keep status-only diagnostic
      }
      lastOrsDiagnostic = safeMsg;
      console.warn('[ORS]', safeMsg);
      if (
        res.status === 404 ||
        errCode === 2009 ||
        errCode === 2010 ||
        /route could not be found|could not find point|not routable/i.test(safeMsg)
      ) {
        return {
          kind: 'no_route',
          reason: 'No continuous driving route found by OpenRouteService (separated by water, missing road link, or border restriction).',
        };
      }
      return { kind: 'error', reason: safeMsg };
    }

    const json = (await res.json()) as {
      features?: Array<{
        properties?: { summary?: { distance?: number; duration?: number } };
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };
    const feature = json.features?.[0];
    const summary = feature?.properties?.summary;
    const rawCoords = feature?.geometry?.coordinates || [];
    if (!summary || rawCoords.length < 2) {
      lastOrsDiagnostic = 'empty_geometry';
      return {
        kind: 'no_route',
        reason: 'OpenRouteService returned no drivable geometry between origin and destination.',
      };
    }

    const points = downsampleRoutePoints(
      rawCoords.map(([lng, lat]) => ({ lat, lng })),
      220
    );
    lastOrsDiagnostic = 'ok';
    return {
      kind: 'ok',
      route: {
        distanceKm: Math.round((summary.distance ?? 0) / 1000),
        durationMinutes: Math.round((summary.duration ?? 0) / 60),
        points,
        freshness: 'live',
        provider: 'openrouteservice',
        sourceLabel: 'OpenRouteService Live Routing',
        profile,
      },
    };
  } catch (err) {
    clearTimeout(timer);
    lastOrsDiagnostic = err instanceof Error ? err.name : 'network_error';
    console.warn('[ORS] request failed:', lastOrsDiagnostic);
    return { kind: 'error', reason: lastOrsDiagnostic };
  }
}

async function fetchOsrmRoute(
  from: GeoPoint,
  to: GeoPoint,
  waypoints: GeoPoint[] = [],
  profile: OrsProfile = 'driving-car'
): Promise<RouteResult | null> {
  const osrmProfile =
    profile === 'cycling-regular' ? 'bike' : profile === 'foot-walking' ? 'foot' : 'driving';
  const coordPath = [from, ...waypoints, to]
    .map((p) => `${p.lng},${p.lat}`)
    .join(';');
  try {
    const url = `https://router.project-osrm.org/route/v1/${osrmProfile}/${coordPath}?overview=simplified&geometries=geojson`;
    const res = await fetchWithTimeoutRetry(url, 4000, 0);
    const json = (await res.json()) as {
      routes?: Array<{ distance: number; duration: number; geometry?: { coordinates: Array<[number, number]> } }>;
    };
    const r = json.routes?.[0];
    if (!r) return null;
    const points = downsampleRoutePoints(
      (r.geometry?.coordinates || []).map(([lng, lat]) => ({ lat, lng })),
      220
    );
    return {
      distanceKm: Math.round(r.distance / 1000),
      durationMinutes: Math.round(r.duration / 60),
      points,
      freshness: 'live',
      provider: 'osrm',
      sourceLabel: hasOpenRouteServiceKey()
        ? 'OSRM Live Routing (Fallback)'
        : 'OSRM Keyless Live Routing',
      profile,
    };
  } catch {
    return null;
  }
}

export async function fetchRoadRoute(
  from: GeoPoint,
  to: GeoPoint,
  waypoints: GeoPoint[] = [],
  profile: OrsProfile = 'driving-car'
): Promise<RouteResult | null> {
  const cleanStops = waypoints.slice(0, 6);
  const sig = [from, ...cleanStops, to].map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join('|');
  const key = `route:${profile}:${hasOpenRouteServiceKey() ? 'ors' : 'osrm'}:${sig}`;
  const cached = getCached<RouteResult>(key);
  if (cached) return { ...cached, freshness: 'cached' };

  const orsOutcome = await fetchOpenRouteServiceOutcome(from, to, cleanStops, profile);
  if (orsOutcome.kind === 'no_route') return null;
  const result = orsOutcome.kind === 'ok' ? orsOutcome.route : await fetchOsrmRoute(from, to, cleanStops, profile);
  if (result) {
    setCached(key, result, 12 * 60 * 60 * 1000);
  }
  return result;
}

export type AviationstackFlightCheck =
  | {
      status: 'ok';
      count: number;
      airline: string;
      flightNumber?: string;
      departureTime?: string;
      arrivalTime?: string;
      durationMinutes?: number;
      stops?: number;
      pricePerPerson?: number;
      currency?: CurrencyCode;
      bookingUrl?: string;
      providerSource?: 'Aviationstack';
    }
  | { status: 'no_flights'; reason: string; providerSource?: 'Aviationstack' }
  | { status: 'unconfigured'; reason: string; providerSource?: 'Aviationstack' }
  | { status: 'error'; reason: string; providerSource?: 'Aviationstack' };

export function hasAviationstackKey(): boolean {
  const raw = process.env.AVIATIONSTACK_API_KEY?.trim();
  return Boolean(raw && raw !== 'MY_AVIATIONSTACK_API_KEY');
}

export async function checkAviationstackFlights(
  depIata: string | null,
  arrIata: string | null
): Promise<AviationstackFlightCheck> {
  const apiKey = process.env.AVIATIONSTACK_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_AVIATIONSTACK_API_KEY') {
    return { status: 'unconfigured', reason: 'AVIATIONSTACK_API_KEY not configured' };
  }
  if (!depIata || !arrIata) {
    return { status: 'error', reason: 'Missing IATA airport code for origin or destination' };
  }
  if (depIata === arrIata) {
    return { status: 'no_flights', reason: 'Origin and destination share the same airport.' };
  }

  const cacheKey = `avstack:${depIata}:${arrIata}`;
  const cached = getCached<AviationstackFlightCheck>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(apiKey)}&dep_iata=${encodeURIComponent(depIata)}&arr_iata=${encodeURIComponent(arrIata)}&limit=5`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return { status: 'error', reason: `Aviationstack HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      error?: { message?: string };
      data?: Array<{
        airline?: { name?: string };
        flight?: { iata?: string };
        departure?: { scheduled?: string };
        arrival?: { scheduled?: string };
      }>;
    };
    if (json.error) {
      return { status: 'error', reason: json.error.message || 'Aviationstack API error' };
    }
    const flights = json.data || [];
    if (flights.length === 0) {
      return {
        status: 'no_flights',
        reason: `No direct scheduled flights returned by Aviationstack for ${depIata} → ${arrIata} (connecting itineraries may still exist).`,
      };
    }
    const sample = flights[0];
    const depIso = sample.departure?.scheduled;
    const arrIso = sample.arrival?.scheduled;
    let durationMinutes: number | undefined;
    if (depIso && arrIso) {
      const diffMin = Math.round((new Date(arrIso).getTime() - new Date(depIso).getTime()) / 60000);
      if (Number.isFinite(diffMin) && diffMin >= 30 && diffMin <= 1800) {
        durationMinutes = diffMin;
      }
    }
    const result: AviationstackFlightCheck = {
      status: 'ok',
      count: flights.length,
      airline: sample.airline?.name || 'Scheduled Carrier',
      flightNumber: sample.flight?.iata || undefined,
      departureTime: depIso ? depIso.slice(11, 16) : undefined,
      arrivalTime: arrIso ? arrIso.slice(11, 16) : undefined,
      durationMinutes,
    };
    setCached(cacheKey, result, 30 * 60 * 1000);
    return result;
  } catch (err) {
    clearTimeout(timer);
    return { status: 'error', reason: err instanceof Error ? err.name : 'network_error' };
  }
}

export type TavilyCorridorCheck =
  | { status: 'verified'; summary: string; sourceUrl?: string }
  | { status: 'no_corridor'; reason: string; sourceUrl?: string }
  | { status: 'inconclusive'; reason: string; sourceUrl?: string }
  | { status: 'unconfigured'; reason: string }
  | { status: 'error'; reason: string };

export function hasTavilyKey(): boolean {
  const raw = process.env.TAVILY_API_KEY?.trim();
  return Boolean(raw && raw !== 'MY_TAVILY_API_KEY');
}

export function classifyTavilyTransitResponse(
  origin: string,
  destination: string,
  mode: 'train' | 'ferry',
  results: Array<{ title?: string; content?: string; url?: string }>
): TavilyCorridorCheck {
  if (!results.length) {
    return { status: 'inconclusive', reason: `No search evidence found for ${mode} between ${origin} and ${destination}.` };
  }
  const combined = results
    .map((r) => `${r.title || ''} ${r.content || ''}`)
    .join(' ')
    .toLowerCase();
  const topUrl = results[0]?.url;

  const negativeRegex =
    mode === 'train'
      ? /\b(no direct train(s)?|not a direct train|no train(s)? (available|run|exist|service|between|from)|not connected by rail|no railway|cannot (travel|go) by train|only (by )?flight|separated by (sea|ocean|water)|no rail link)\b/gi
      : /\b(no (direct )?ferry|no ferry service|no passenger ferry|ferry (is )?not available)\b/gi;

  const positiveRegex =
    mode === 'train'
      ? /\b(vande bharat|shatabdi|rajdhani|express train|daily train|direct train|irctc|eurostar|shinkansen|tgv|amtrak|rail link|trains? run(s|ning)? (from|between)|hours? by train|km by train)\b/i
      : /\b(daily ferry|direct ferry|passenger ferry operates|ferry service|ferry route|hours? by ferry)\b/i;

  const hasNeg = negativeRegex.test(combined);
  negativeRegex.lastIndex = 0;
  const stripped = combined.replace(negativeRegex, ' ');
  const hasPos = positiveRegex.test(stripped);

  if (hasNeg && !hasPos) {
    return {
      status: 'no_corridor',
      reason: `Unavailable — Tavily search indicates no direct ${mode} corridor between ${origin} and ${destination}.`,
      sourceUrl: topUrl,
    };
  }
  if (hasPos && !hasNeg) {
    return {
      status: 'verified',
      summary: `Tavily web search confirms an active ${mode} corridor between ${origin} and ${destination}.`,
      sourceUrl: topUrl,
    };
  }
  return {
    status: 'inconclusive',
    reason: `Search results for ${mode} between ${origin} and ${destination} were inconclusive.`,
    sourceUrl: topUrl,
  };
}

export async function verifyTransitCorridorWithTavily(
  origin: string,
  destination: string,
  mode: 'train' | 'ferry' = 'train'
): Promise<TavilyCorridorCheck> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_TAVILY_API_KEY') {
    return { status: 'unconfigured', reason: 'TAVILY_API_KEY not configured' };
  }

  const cacheKey = `tavily:${mode}:${origin.toLowerCase().trim()}:${destination.toLowerCase().trim()}`;
  const cached = getCached<TavilyCorridorCheck>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const query =
      mode === 'train'
        ? `direct train from ${origin} to ${destination} railway availability`
        : `passenger ferry from ${origin} to ${destination} availability`;
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 4,
      }),
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { status: 'error', reason: `Tavily HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      results?: Array<{ title?: string; content?: string; url?: string }>;
    };
    const verdict = classifyTavilyTransitResponse(origin, destination, mode, json.results || []);
    setCached(cacheKey, verdict, 12 * 60 * 60 * 1000);
    return verdict;
  } catch (err) {
    clearTimeout(timer);
    return { status: 'error', reason: err instanceof Error ? err.name : 'network_error' };
  }
}

const GOOGLE_PLACES_BASE_URL = 'https://places.googleapis.com/v1';

function normalizeSecret(raw?: string, placeholders: string[] = []): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned || placeholders.includes(cleaned)) return null;
  return cleaned;
}

export function getGooglePlacesApiKey(): string | null {
  const placeholders = [
    'MY_GOOGLE_MAPS_API_KEY',
    'YOUR_GOOGLE_MAPS_API_KEY',
    'MY_GOOGLE_PLACES_API_KEY',
    'YOUR_GOOGLE_PLACES_API_KEY',
  ];
  const fromPlaces = normalizeSecret(process.env.GOOGLE_PLACES_API_KEY, placeholders);
  if (fromPlaces) return fromPlaces;
  const fromVite = normalizeSecret(process.env.VITE_GOOGLE_MAPS_API_KEY, placeholders);
  if (fromVite) return fromVite;
  return normalizeSecret(process.env.GOOGLE_MAPS_API_KEY, placeholders);
}

export function hasGooglePlacesKey(): boolean {
  return getGooglePlacesApiKey() !== null;
}

function sanitizeHttpUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function defaultFutureDate(daysAhead = 14): string {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export async function checkLiveFlights(
  depIata: string | null,
  arrIata: string | null,
  _departureDate?: string
): Promise<AviationstackFlightCheck> {
  return checkAviationstackFlights(depIata, arrIata);
}

export type HotelErrorCode =
  | 'UNCONFIGURED'
  | 'NO_RESULTS'
  | 'INVALID_SEARCH_TOKEN'
  | 'RATE_LIMIT_EXCEEDED'
  | 'PERMISSION_DENIED'
  | 'ERROR';

export interface HotelErrorResult {
  status: 'error';
  code: HotelErrorCode;
  httpStatus: number;
  message: string;
}

export interface GooglePlaceHotelStay {
  hotelId: string;
  name: string;
  starRating?: number;
  guestScore?: number;
  userRatingCount?: number;
  priceLevel?: string;
  priceRangeLabel?: string;
  editorialSummary?: string;
  googleMapsUri?: string;
  websiteUri?: string;
  reviewLabel: string;
  neighborhood: string;
  address?: string;
  imageUrl?: string;
  coords?: GeoPoint;
  amenities: string[];
  freebies: string[];
  nights: number;
  baseStayPrice?: number;
  totalStayPrice?: number;
  taxAmount?: number;
  baseRatePerNight?: number;
  totalPerNight?: number;
  taxEstimated: boolean;
  taxRatePercent?: number;
  verificationBadge:
    | 'Verified (Exact Taxes)'
    | 'Verified (Estimated Taxes)'
    | 'Google Places Verified'
    | 'Indicative Rate (Est. Tax)';
  currency: CurrencyCode;
  providerName: string;
  providerUrl: string;
}

export interface GooglePlaceHotelSearchResult {
  status: 'ok';
  searchToken: string;
  locationId: string;
  locationName: string;
  checkin: string;
  checkout: string;
  nights: number;
  adults: number;
  rooms: number;
  country: string;
  cached: boolean;
  hotels: GooglePlaceHotelStay[];
}

export interface GooglePlaceHotelSellerDetail {
  provider: string;
  providerCode?: string;
  providerDomain?: string;
  priceAmount?: number;
  totalPriceAmount?: number;
  taxAmount?: number;
  currency: CurrencyCode;
  taxEstimated: boolean;
  freebies: string[];
  rateType?: string;
  providerUrl: string;
  directWithProperty?: boolean;
  instantBooking?: boolean;
}

export interface GooglePlaceHotelReviewDetail {
  id: string;
  author: string;
  score?: number;
  title?: string;
  comment?: string;
  pros?: string;
  cons?: string;
  travelerType?: string;
  source?: string;
  date?: string;
}

const VALID_CURRENCIES = new Set<CurrencyCode>(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND']);
const CURRENCY_TO_COUNTRY_ISO: Record<CurrencyCode, string> = {
  INR: 'IN',
  USD: 'US',
  EUR: 'FR',
  JPY: 'JP',
  GBP: 'GB',
  SGD: 'SG',
  THB: 'TH',
  AED: 'AE',
  VND: 'VN',
};

function normalizeCurrencyCode(raw: string | undefined, fallback: CurrencyCode = 'INR'): CurrencyCode {
  if (!raw) return fallback;
  const upper = raw.toUpperCase() as CurrencyCode;
  return VALID_CURRENCIES.has(upper) ? upper : fallback;
}

export function resolveCountryIso(rawCountry?: string, currency?: CurrencyCode): string {
  if (rawCountry && /^[A-Za-z]{2}$/.test(rawCountry.trim())) {
    return rawCountry.trim().toUpperCase();
  }
  if (currency && CURRENCY_TO_COUNTRY_ISO[currency]) {
    return CURRENCY_TO_COUNTRY_ISO[currency];
  }
  return 'IN';
}

export function computeStayNights(checkin: string, checkout: string): number {
  const inMs = Date.parse(`${checkin}T00:00:00Z`);
  const outMs = Date.parse(`${checkout}T00:00:00Z`);
  if (!Number.isFinite(inMs) || !Number.isFinite(outMs) || outMs <= inMs) {
    return 1;
  }
  return Math.max(1, Math.round((outMs - inMs) / (24 * 60 * 60 * 1000)));
}

export function isValidGooglePhotoName(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_=-]+$/.test(raw.trim());
}

export function formatGooglePriceLevel(level?: string): string | undefined {
  switch (level) {
    case 'PRICE_LEVEL_FREE':
      return 'Free';
    case 'PRICE_LEVEL_INEXPENSIVE':
      return '$ Budget';
    case 'PRICE_LEVEL_MODERATE':
      return '$$ Moderate';
    case 'PRICE_LEVEL_EXPENSIVE':
      return '$$$ Upscale';
    case 'PRICE_LEVEL_VERY_EXPENSIVE':
      return '$$$$ Luxury';
    default:
      return undefined;
  }
}

export function classifyGooglePlacesHttpError(status: number, rawBody: string): HotelErrorResult {
  let apiStatus = '';
  let serverMsg = '';
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { code?: number; status?: string; message?: string };
    };
    if (parsed.error) {
      apiStatus = String(parsed.error.status || '');
      serverMsg = parsed.error.message || '';
    }
  } catch {
    serverMsg = rawBody.slice(0, 180);
  }
  const combined = `${apiStatus} ${serverMsg}`.toUpperCase();

  if (status === 429 || combined.includes('RESOURCE_EXHAUSTED') || combined.includes('QUOTA')) {
    return {
      status: 'error',
      code: 'RATE_LIMIT_EXCEEDED',
      httpStatus: 429,
      message: 'Google Places API quota or rate limit reached (429 RESOURCE_EXHAUSTED). Please wait before retrying.',
    };
  }
  if (status === 403 || combined.includes('PERMISSION_DENIED') || combined.includes('API_KEY_INVALID')) {
    return {
      status: 'error',
      code: 'PERMISSION_DENIED',
      httpStatus: 403,
      message:
        serverMsg ||
        'Google Places API (New) denied this request (HTTP 403). Verify that Places API (New) is enabled and the API key restrictions allow this request.',
    };
  }
  if (status === 400 || combined.includes('INVALID_ARGUMENT')) {
    return {
      status: 'error',
      code: 'INVALID_SEARCH_TOKEN',
      httpStatus: 400,
      message: serverMsg || 'Google Places API rejected the request parameters (HTTP 400 INVALID_ARGUMENT).',
    };
  }
  if (status === 404 || combined.includes('NOT_FOUND')) {
    return {
      status: 'error',
      code: 'NO_RESULTS',
      httpStatus: 404,
      message: 'No matching lodging places found on Google Places for this request (NO_RESULTS).',
    };
  }
  return {
    status: 'error',
    code: 'ERROR',
    httpStatus: status >= 400 && status < 600 ? status : 502,
    message: serverMsg || `Google Places API returned HTTP ${status}.`,
  };
}

export async function searchHotelImageWithTavily(hotelName: string, city: string): Promise<string | undefined> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_TAVILY_API_KEY') return undefined;
  const cleanName = hotelName.trim();
  const cleanCity = city.trim();
  if (!cleanName || !cleanCity) return undefined;

  const cacheKey = `tavily:img:${cleanName.toLowerCase()}:${cleanCity.toLowerCase()}`;
  const cached = getCached<string | null>(cacheKey);
  if (cached !== null) return cached || undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query: `"${cleanName}" "${cleanCity}" hotel exterior room`,
        search_depth: 'basic',
        include_images: true,
        max_results: 3,
      }),
    });
    clearTimeout(timer);
    if (!res.ok) {
      setCached(cacheKey, '', 60 * 60 * 1000);
      return undefined;
    }
    const json = (await res.json()) as {
      images?: Array<string | { url?: string }>;
    };
    const firstRaw = json.images?.[0];
    const urlStr = typeof firstRaw === 'string' ? firstRaw : firstRaw?.url;
    const safe = sanitizeHttpUrl(urlStr);
    setCached(cacheKey, safe || '', 24 * 60 * 60 * 1000);
    return safe;
  } catch {
    clearTimeout(timer);
    setCached(cacheKey, '', 30 * 60 * 1000);
    return undefined;
  }
}

export function computeIndianHotelGstRate(nightlyInr: number): number {
  if (!Number.isFinite(nightlyInr) || nightlyInr <= 1000) return 0;
  if (nightlyInr <= 7500) return 12;
  return 18;
}

export interface IndicativeRateResult {
  ratePerNight: number;
  currency: CurrencyCode;
  sourceUrl?: string;
}

const RATE_MATCH_REGEX =
  /(?:(₹|rs\.?|inr|usd|\$|eur|€|gbp|£|vnd|₫|đồng)\s*([\d,]+(?:\.\d{1,2})?))|(?:([\d,]+(?:\.\d{1,2})?)\s*(inr|usd|eur|gbp|vnd|₫|đồng)(?![a-z]))/gi;

function tokenToCurrency(token: string, fallback: CurrencyCode): CurrencyCode {
  const t = token.toLowerCase().replace(/\.$/, '');
  if (t === '₹' || t === 'rs' || t === 'inr') return 'INR';
  if (t === '$' || t === 'usd') return 'USD';
  if (t === '€' || t === 'eur') return 'EUR';
  if (t === '£' || t === 'gbp') return 'GBP';
  if (t === '₫' || t === 'vnd' || t === 'đồng') return 'VND';
  return fallback;
}

const PACKAGE_OUTLIER_REGEX = /\b(package|tour|flight\s*\+\s*hotel|airfare|round[\s-]*trip)\b/i;

export function extractIndicativeNightlyRate(
  results: Array<{ title?: string; content?: string; url?: string }>,
  fallbackCurrency: CurrencyCode = 'INR'
): IndicativeRateResult | null {
  if (!Array.isArray(results) || results.length === 0) return null;

  const candidates: Array<{ amount: number; currency: CurrencyCode; sourceUrl?: string }> = [];
  for (const r of results) {
    const text = `${r?.title || ''} ${r?.content || ''}`;
    RATE_MATCH_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = RATE_MATCH_REGEX.exec(text)) !== null) {
      const token = match[1] || match[4] || '';
      const rawNum = (match[2] || match[3] || '').replace(/,/g, '');
      const val = Number(rawNum);
      if (!Number.isFinite(val) || val <= 0) continue;

      const contextStart = Math.max(0, match.index - 35);
      const contextEnd = Math.min(text.length, match.index + match[0].length + 35);
      const snippet = text.slice(contextStart, contextEnd);
      if (PACKAGE_OUTLIER_REGEX.test(snippet)) continue;

      const cur = tokenToCurrency(token, fallbackCurrency);
      const inrEq = convertCurrency(val, cur, 'INR');
      if (inrEq < 350 || inrEq > 150000) continue;
      candidates.push({ amount: val, currency: cur, sourceUrl: sanitizeHttpUrl(r?.url) });
    }
  }

  if (candidates.length === 0) return null;

  // Prefer values already matching fallbackCurrency to avoid unnecessary conversion noise
  const sameCurrency = candidates.filter((c) => c.currency === fallbackCurrency);
  const pool = sameCurrency.length > 0 ? sameCurrency : candidates;
  const chosenCurrency = pool[0].currency;
  const sorted = pool
    .filter((c) => c.currency === chosenCurrency)
    .map((c) => c.amount)
    .sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  return {
    ratePerNight:
      chosenCurrency === 'INR' ||
      chosenCurrency === 'JPY' ||
      chosenCurrency === 'THB' ||
      chosenCurrency === 'VND'
        ? Math.round(median)
        : Number(median.toFixed(2)),
    currency: chosenCurrency,
    sourceUrl: pool.find((c) => c.sourceUrl)?.sourceUrl,
  };
}

export async function fetchIndicativeHotelRateWithTavily(
  hotelName: string,
  city: string,
  countryIso: string,
  fallbackCurrency: CurrencyCode = 'INR'
): Promise<IndicativeRateResult | null> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_TAVILY_API_KEY') return null;
  const cleanName = hotelName.trim();
  const cleanCity = city.trim();
  if (!cleanName || !cleanCity) return null;

  const cacheKey = `tavily:rate:${cleanName.toLowerCase()}:${cleanCity.toLowerCase()}:${countryIso}:${fallbackCurrency}`;
  const cached = getCached<IndicativeRateResult | 'none'>(cacheKey);
  if (cached !== null) return cached === 'none' ? null : cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query: `"${cleanName}" "${cleanCity}" hotel price per night ${countryIso === 'IN' ? 'INR' : fallbackCurrency}`,
        search_depth: 'basic',
        max_results: 4,
      }),
    });
    clearTimeout(timer);
    if (!res.ok) {
      setCached(cacheKey, 'none', 60 * 60 * 1000);
      return null;
    }
    const json = (await res.json()) as {
      results?: Array<{ title?: string; content?: string; url?: string }>;
    };
    const extracted = extractIndicativeNightlyRate(json.results || [], fallbackCurrency);
    setCached(cacheKey, extracted || 'none', 12 * 60 * 60 * 1000);
    return extracted;
  } catch {
    clearTimeout(timer);
    setCached(cacheKey, 'none', 30 * 60 * 1000);
    return null;
  }
}

interface GoogleMoneyValue {
  currencyCode?: string;
  units?: string | number;
  nanos?: number;
}

export interface GoogleRawPlace {
  id?: string;
  name?: string;
  displayName?: { text?: string; languageCode?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  priceRange?: { startPrice?: GoogleMoneyValue; endPrice?: GoogleMoneyValue };
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  types?: string[];
  photos?: Array<{ name?: string; widthPx?: number; heightPx?: number }>;
  editorialSummary?: { text?: string };
  googleMapsUri?: string;
  googleMapsLinks?: {
    placeUri?: string;
    directionsUri?: string;
    reviewsUri?: string;
    photosUri?: string;
    writeAReviewUri?: string;
  };
  websiteUri?: string;
  internationalPhoneNumber?: string;
  regularOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
  accessibilityOptions?: {
    wheelchairAccessibleEntrance?: boolean;
    wheelchairAccessibleParking?: boolean;
    wheelchairAccessibleRestroom?: boolean;
    wheelchairAccessibleSeating?: boolean;
  };
  reviews?: Array<{
    name?: string;
    relativePublishTimeDescription?: string;
    rating?: number;
    text?: { text?: string };
    originalText?: { text?: string };
    authorAttribution?: { displayName?: string };
    publishTime?: string;
  }>;
}

function parseGoogleMoneyAmount(money?: GoogleMoneyValue): number | undefined {
  if (!money || typeof money !== 'object') return undefined;
  const units = Number(money.units ?? 0);
  const nanos = Number(money.nanos ?? 0);
  if (!Number.isFinite(units) || !Number.isFinite(nanos)) return undefined;
  const total = units + nanos / 1e9;
  return total > 0 ? total : undefined;
}

function extractAccessibilityAmenities(opts?: GoogleRawPlace['accessibilityOptions']): string[] {
  const out: string[] = [];
  if (!opts) return out;
  if (opts.wheelchairAccessibleEntrance) out.push('Step-free entrance');
  if (opts.wheelchairAccessibleParking) out.push('Accessible parking');
  if (opts.wheelchairAccessibleRestroom) out.push('Accessible restroom');
  return out;
}

export function parseGooglePlaceToHotelStay(
  place: GoogleRawPlace,
  nights: number,
  fallbackCurrency: CurrencyCode = 'INR'
): GooglePlaceHotelStay | null {
  if (!place || typeof place !== 'object') return null;
  const hotelId = String(place?.id ?? '').trim();
  const name = String(place?.displayName?.text ?? '').trim();
  if (!hotelId || !name) return null;

  const safeNights = Math.max(1, nights);
  const guestScore =
    typeof place?.rating === 'number' && Number.isFinite(place.rating) && place.rating > 0
      ? Number(place.rating.toFixed(1))
      : undefined;
  const userRatingCount =
    typeof place?.userRatingCount === 'number' && Number.isFinite(place.userRatingCount)
      ? Math.max(0, Math.round(place.userRatingCount))
      : undefined;

  const priceLevel = formatGooglePriceLevel(place?.priceLevel);
  const startAmt = parseGoogleMoneyAmount(place?.priceRange?.startPrice);
  const endAmt = parseGoogleMoneyAmount(place?.priceRange?.endPrice);
  const priceCur = normalizeCurrencyCode(
    place?.priceRange?.startPrice?.currencyCode || place?.priceRange?.endPrice?.currencyCode,
    fallbackCurrency
  );
  const priceRangeLabel =
    startAmt && endAmt
      ? `${priceCur} ${Math.round(startAmt).toLocaleString()}–${Math.round(endAmt).toLocaleString()}`
      : startAmt
      ? `From ${priceCur} ${Math.round(startAmt).toLocaleString()}`
      : endAmt
      ? `Up to ${priceCur} ${Math.round(endAmt).toLocaleString()}`
      : undefined;

  // Never fabricate live booking quotes or tax-inclusive prices when Places API does not supply them
  const reportedPerNight = startAmt ?? undefined;
  const baseStayPrice = reportedPerNight ? Number((reportedPerNight * safeNights).toFixed(2)) : undefined;

  const lat = place?.location?.latitude;
  const lng = place?.location?.longitude;
  const coords =
    typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng, label: name }
      : undefined;

  const firstPhotoName = place?.photos?.[0]?.name;
  const imageUrl = isValidGooglePhotoName(firstPhotoName)
    ? `/api/hotels/photo?name=${encodeURIComponent(firstPhotoName!.trim())}&maxWidthPx=800`
    : undefined;

  const neighborhood = place?.shortFormattedAddress || place?.formattedAddress || 'Central area';
  const googleMapsUri =
    sanitizeHttpUrl(place?.googleMapsUri) ||
    sanitizeHttpUrl(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(hotelId)}`);
  const websiteUri = sanitizeHttpUrl(place?.websiteUri);

  const amenities: string[] = [];
  if (place.primaryTypeDisplayName?.text) amenities.push(place.primaryTypeDisplayName.text);
  if (priceLevel) amenities.push(priceLevel);
  amenities.push(...extractAccessibilityAmenities(place.accessibilityOptions));

  const reviewLabel = guestScore
    ? `${guestScore} / 5 on Google Maps${userRatingCount ? ` (${userRatingCount.toLocaleString()} reviews)` : ''}`
    : 'Verified Google Places listing';

  return {
    hotelId,
    name,
    starRating: undefined,
    guestScore,
    userRatingCount,
    priceLevel,
    priceRangeLabel,
    editorialSummary: place.editorialSummary?.text?.trim() || undefined,
    googleMapsUri,
    websiteUri,
    reviewLabel,
    neighborhood,
    address: place.formattedAddress || undefined,
    imageUrl,
    coords,
    amenities: Array.from(new Set(amenities)).slice(0, 8),
    freebies: [],
    nights: safeNights,
    baseStayPrice,
    totalStayPrice: undefined, // Google Places does not return tax-inclusive room booking totals
    taxAmount: undefined,
    baseRatePerNight: reportedPerNight ? Number(reportedPerNight.toFixed(2)) : undefined,
    totalPerNight: undefined,
    taxEstimated: true,
    verificationBadge: 'Google Places Verified',
    currency: priceCur,
    providerName: 'Google Places API (New)',
    providerUrl: googleMapsUri || websiteUri || '',
  };
}

const PLACES_SEARCH_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.priceLevel',
  'places.priceRange',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.photos',
  'places.editorialSummary',
  'places.googleMapsUri',
  'places.websiteUri',
  'places.accessibilityOptions',
].join(',');

const PLACES_DETAILS_FIELD_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'rating',
  'userRatingCount',
  'priceLevel',
  'priceRange',
  'editorialSummary',
  'googleMapsUri',
  'googleMapsLinks',
  'websiteUri',
  'internationalPhoneNumber',
  'regularOpeningHours',
  'accessibilityOptions',
  'reviews',
].join(',');

// Halt on 429/403/400 without auto-retrying: briefly remember fatal errors per request key
const haltedPlacesRequests = new Map<string, { err: HotelErrorResult; expiresAt: number }>();

function getHaltedError(key: string): HotelErrorResult | null {
  const entry = haltedPlacesRequests.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    haltedPlacesRequests.delete(key);
    return null;
  }
  return entry.err;
}

function latchHaltedError(key: string, err: HotelErrorResult): void {
  if (err.httpStatus === 429 || err.httpStatus === 403 || err.httpStatus === 400) {
    haltedPlacesRequests.set(key, { err, expiresAt: Date.now() + 15_000 });
  }
}

export async function searchGooglePlacesHotels(
  locationQuery: string,
  checkin?: string,
  checkout?: string,
  adults = 2,
  rooms = 1,
  country?: string,
  fallbackCurrency: CurrencyCode = 'INR'
): Promise<GooglePlaceHotelSearchResult | HotelErrorResult> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey) {
    return {
      status: 'error',
      code: 'UNCONFIGURED',
      httpStatus: 503,
      message:
        'VITE_GOOGLE_MAPS_API_KEY is not configured on the server. Enable Google Places API (New) to load live verified stays.',
    };
  }
  const q = locationQuery.trim();
  if (!q) {
    return { status: 'error', code: 'NO_RESULTS', httpStatus: 400, message: 'Destination city is required.' };
  }

  const inDate = checkin && /^\d{4}-\d{2}-\d{2}$/.test(checkin) ? checkin : defaultFutureDate(14);
  const outDate = checkout && /^\d{4}-\d{2}-\d{2}$/.test(checkout) ? checkout : defaultFutureDate(17);
  const nights = computeStayNights(inDate, outDate);
  const safeAdults = Math.max(1, Math.min(9, Math.round(adults)));
  const safeRooms = Math.max(1, Math.min(8, Math.round(rooms)));
  const countryIso = resolveCountryIso(country, fallbackCurrency);

  // Cache search results short-term (45 min, well under the 30-day Maps Content limit)
  const cacheKey = `gplaces:hotels:${q.toLowerCase()}:${countryIso}`;
  const cached = getCached<GooglePlaceHotelSearchResult>(cacheKey);
  if (cached) {
    const searchToken = `gplaces:${inDate}:${outDate}:${safeAdults}:${safeRooms}:${fallbackCurrency}`;
    return {
      ...cached,
      searchToken,
      checkin: inDate,
      checkout: outDate,
      nights,
      adults: safeAdults,
      rooms: safeRooms,
      cached: true,
      hotels: cached.hotels.map((h) => {
        if (h.verificationBadge === 'Indicative Rate (Est. Tax)' && typeof h.baseRatePerNight === 'number' && h.baseRatePerNight > 0) {
          const baseTotal = Number((h.baseRatePerNight * nights * safeRooms).toFixed(2));
          const ratePct = typeof h.taxRatePercent === 'number' ? h.taxRatePercent : 0;
          const taxAmt = Number((baseTotal * (ratePct / 100)).toFixed(2));
          const totalStay = Number((baseTotal + taxAmt).toFixed(2));
          return {
            ...h,
            nights,
            baseStayPrice: baseTotal,
            taxAmount: taxAmt,
            totalStayPrice: totalStay,
            totalPerNight: Number((totalStay / nights).toFixed(2)),
          };
        }
        return {
          ...h,
          nights,
          baseStayPrice: h.baseRatePerNight ? Number((h.baseRatePerNight * nights).toFixed(2)) : undefined,
        };
      }),
    };
  }

  const halted = getHaltedError(cacheKey);
  if (halted) return halted;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${GOOGLE_PLACES_BASE_URL}/places:searchText`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': PLACES_SEARCH_FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: `hotels in ${q}`,
        includedType: 'hotel',
        pageSize: 8,
        languageCode: 'en',
        regionCode: countryIso,
      }),
    });
    clearTimeout(timer);

    if (!res.ok) {
      const classified = classifyGooglePlacesHttpError(res.status, await res.text().catch(() => ''));
      latchHaltedError(cacheKey, classified);
      return classified;
    }

    const json = (await res.json()) as { places?: GoogleRawPlace[] };
    const rawPlaces = Array.isArray(json.places) ? json.places : [];
    const parsedHotels = rawPlaces
      .map((place) => parseGooglePlaceToHotelStay(place, nights, fallbackCurrency))
      .filter((h): h is GooglePlaceHotelStay => h !== null);

    if (parsedHotels.length === 0) {
      return {
        status: 'error',
        code: 'NO_RESULTS',
        httpStatus: 404,
        message: `No hotels returned by Google Places API (New) for "${q}" (NO_RESULTS).`,
      };
    }

    // Sequentially enrich up to top 4 hotels with Tavily indicative nightly rates + Indian GST slab
    if (hasTavilyKey()) {
      const enrichCount = Math.min(4, parsedHotels.length);
      for (let i = 0; i < enrichCount; i++) {
        const stay = parsedHotels[i];
        if (!stay || typeof stay.totalStayPrice === 'number') continue;
        try {
          const indicative = await fetchIndicativeHotelRateWithTavily(
            stay.name,
            q,
            countryIso,
            fallbackCurrency
          );
          if (!indicative || !(indicative.ratePerNight > 0)) continue;

          const baseRatePerNight = indicative.ratePerNight;
          const nightlyInr =
            indicative.currency === 'INR'
              ? baseRatePerNight
              : convertCurrency(baseRatePerNight, indicative.currency, 'INR');
          const taxRatePercent = countryIso === 'IN' ? computeIndianHotelGstRate(nightlyInr) : 0;
          const baseStayPrice = Number((baseRatePerNight * nights * safeRooms).toFixed(2));
          const taxAmount = Number((baseStayPrice * (taxRatePercent / 100)).toFixed(2));
          const totalStayPrice = Number((baseStayPrice + taxAmount).toFixed(2));

          parsedHotels[i] = {
            ...stay,
            currency: indicative.currency,
            baseRatePerNight,
            baseStayPrice,
            taxAmount,
            taxRatePercent,
            totalStayPrice,
            totalPerNight: Number((totalStayPrice / nights).toFixed(2)),
            taxEstimated: true,
            verificationBadge: 'Indicative Rate (Est. Tax)',
          };
        } catch (err) {
          console.warn('[TavilyRate] Skipping indicative rate lookup for', stay.name, err);
        }
      }
    }

    const searchToken = `gplaces:${inDate}:${outDate}:${safeAdults}:${safeRooms}:${fallbackCurrency}`;
    const result: GooglePlaceHotelSearchResult = {
      status: 'ok',
      searchToken,
      locationId: q.toLowerCase().replace(/\s+/g, '-'),
      locationName: q,
      checkin: inDate,
      checkout: outDate,
      nights,
      adults: safeAdults,
      rooms: safeRooms,
      country: countryIso,
      cached: false,
      hotels: parsedHotels,
    };
    setCached(cacheKey, result, 45 * 60 * 1000);
    return result;
  } catch (err) {
    clearTimeout(timer);
    return {
      status: 'error',
      code: 'ERROR',
      httpStatus: 502,
      message: err instanceof Error ? err.message : 'Unable to reach Google Places API (New).',
    };
  }
}

interface CachedGooglePlaceBundle {
  sellers: GooglePlaceHotelSellerDetail[];
  amenities: string[];
  reviews: GooglePlaceHotelReviewDetail[];
  averageScore?: number;
  totalReviews?: number;
  googleMapsUri?: string;
  websiteUri?: string;
  editorialSummary?: string;
}

async function fetchGooglePlaceBundle(
  placeId: string,
  fallbackCurrency: CurrencyCode = 'INR'
): Promise<{ status: 'ok'; data: CachedGooglePlaceBundle } | HotelErrorResult> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey) {
    return {
      status: 'error',
      code: 'UNCONFIGURED',
      httpStatus: 503,
      message: 'VITE_GOOGLE_MAPS_API_KEY is not configured on the server.',
    };
  }
  const cleanId = placeId.trim();
  if (!cleanId) {
    return { status: 'error', code: 'NO_RESULTS', httpStatus: 400, message: 'placeId is required.' };
  }

  const cacheKey = `gplaces:details:${cleanId}`;
  const cached = getCached<CachedGooglePlaceBundle>(cacheKey);
  if (cached) return { status: 'ok', data: cached };

  const halted = getHaltedError(cacheKey);
  if (halted) return halted;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${GOOGLE_PLACES_BASE_URL}/places/${encodeURIComponent(cleanId)}`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': PLACES_DETAILS_FIELD_MASK,
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      const classified = classifyGooglePlacesHttpError(res.status, await res.text().catch(() => ''));
      latchHaltedError(cacheKey, classified);
      return classified;
    }

    const place = (await res.json()) as GoogleRawPlace;
    const placeName = String(place.displayName?.text || cleanId).trim();
    const googleMapsUri =
      sanitizeHttpUrl(place.googleMapsLinks?.placeUri) ||
      sanitizeHttpUrl(place.googleMapsUri) ||
      sanitizeHttpUrl(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeName)}&query_place_id=${encodeURIComponent(cleanId)}`);
    const websiteUri = sanitizeHttpUrl(place.websiteUri);
    const reviewsUri = sanitizeHttpUrl(place.googleMapsLinks?.reviewsUri);
    const priceCur = normalizeCurrencyCode(
      place.priceRange?.startPrice?.currencyCode || place.priceRange?.endPrice?.currencyCode,
      fallbackCurrency
    );
    const startAmt = parseGoogleMoneyAmount(place.priceRange?.startPrice);

    const sellers: GooglePlaceHotelSellerDetail[] = [];
    if (websiteUri) {
      let domain: string | undefined;
      try {
        domain = new URL(websiteUri).hostname.replace(/^www\./, '');
      } catch {
        domain = undefined;
      }
      sellers.push({
        provider: `${placeName} (Official Site)`,
        providerDomain: domain,
        priceAmount: startAmt,
        currency: priceCur,
        taxEstimated: true,
        freebies: ['Direct property link'],
        providerUrl: websiteUri,
        directWithProperty: true,
      });
    }
    if (googleMapsUri) {
      sellers.push({
        provider: 'Google Maps Listing & Rates',
        providerDomain: 'google.com/maps',
        priceAmount: startAmt,
        currency: priceCur,
        taxEstimated: true,
        freebies: reviewsUri ? ['Live rates, photos & guest reviews'] : ['Live rates & property details'],
        providerUrl: googleMapsUri,
        directWithProperty: false,
      });
    }

    const rawReviews = Array.isArray(place.reviews) ? place.reviews : [];
    const reviews: GooglePlaceHotelReviewDetail[] = rawReviews.slice(0, 8).map((rev, idx) => ({
      id: rev.name || `${cleanId}-rev-${idx}`,
      author: rev.authorAttribution?.displayName || 'Google Maps Reviewer',
      score: typeof rev.rating === 'number' && Number.isFinite(rev.rating) ? rev.rating : undefined,
      comment: rev.text?.text || rev.originalText?.text || undefined,
      source: 'Google Maps',
      date: rev.relativePublishTimeDescription || (rev.publishTime ? rev.publishTime.slice(0, 10) : undefined),
    }));

    const amenities: string[] = [];
    if (place.internationalPhoneNumber) amenities.push(`Phone: ${place.internationalPhoneNumber}`);
    if (place.regularOpeningHours?.openNow === true) amenities.push('Open now');
    amenities.push(...extractAccessibilityAmenities(place.accessibilityOptions));

    const bundle: CachedGooglePlaceBundle = {
      sellers,
      amenities: Array.from(new Set(amenities)).slice(0, 10),
      reviews,
      averageScore: typeof place.rating === 'number' && Number.isFinite(place.rating) ? Number(place.rating.toFixed(1)) : undefined,
      totalReviews: typeof place.userRatingCount === 'number' && Number.isFinite(place.userRatingCount) ? Math.round(place.userRatingCount) : reviews.length,
      googleMapsUri,
      websiteUri,
      editorialSummary: place.editorialSummary?.text?.trim() || undefined,
    };

    // Short cache (6h) keeps Google Maps Content well within the 30-day rule
    setCached(cacheKey, bundle, 6 * 60 * 60 * 1000);
    return { status: 'ok', data: bundle };
  } catch (err) {
    clearTimeout(timer);
    return {
      status: 'error',
      code: 'ERROR',
      httpStatus: 502,
      message: err instanceof Error ? err.message : 'Unable to fetch Google Places details.',
    };
  }
}

export async function fetchGooglePlaceDetails(
  _token: string,
  resultId: string,
  fallbackCurrency: CurrencyCode = 'INR'
): Promise<
  | {
      status: 'ok';
      sellers: GooglePlaceHotelSellerDetail[];
      photos: string[];
      amenities: string[];
      googleMapsUri?: string;
      websiteUri?: string;
      editorialSummary?: string;
    }
  | HotelErrorResult
> {
  const bundle = await fetchGooglePlaceBundle(resultId, fallbackCurrency);
  if (bundle.status === 'error') return bundle;
  return {
    status: 'ok',
    sellers: bundle.data.sellers,
    photos: [],
    amenities: bundle.data.amenities,
    googleMapsUri: bundle.data.googleMapsUri,
    websiteUri: bundle.data.websiteUri,
    editorialSummary: bundle.data.editorialSummary,
  };
}

export async function fetchGooglePlaceReviews(
  hotelId: string
): Promise<
  | { status: 'ok'; averageScore?: number; totalReviews?: number; reviews: GooglePlaceHotelReviewDetail[] }
  | HotelErrorResult
> {
  const bundle = await fetchGooglePlaceBundle(hotelId);
  if (bundle.status === 'error') return bundle;
  return {
    status: 'ok',
    averageScore: bundle.data.averageScore,
    totalReviews: bundle.data.totalReviews,
    reviews: bundle.data.reviews,
  };
}

export async function fetchGooglePlacePhoto(
  photoName: string,
  maxWidthPx = 800
): Promise<
  | { status: 'ok'; contentType: string; buffer: Buffer }
  | HotelErrorResult
> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey) {
    return {
      status: 'error',
      code: 'UNCONFIGURED',
      httpStatus: 503,
      message: 'VITE_GOOGLE_MAPS_API_KEY is not configured on the server.',
    };
  }
  const cleanName = photoName.trim();
  if (!isValidGooglePhotoName(cleanName)) {
    return {
      status: 'error',
      code: 'INVALID_SEARCH_TOKEN',
      httpStatus: 400,
      message: 'Invalid Google Places photo resource name.',
    };
  }
  const safeWidth = Math.max(100, Math.min(1600, Math.round(Number(maxWidthPx) || 800)));
  const cacheKey = `gplaces:photo:${cleanName}:${safeWidth}`;
  const halted = getHaltedError(cacheKey);
  if (halted) return halted;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `${GOOGLE_PLACES_BASE_URL}/${cleanName}/media?maxWidthPx=${safeWidth}`,
      {
        method: 'GET',
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'X-Goog-Api-Key': apiKey },
      }
    );
    clearTimeout(timer);
    if (!res.ok) {
      const classified = classifyGooglePlacesHttpError(res.status, await res.text().catch(() => ''));
      latchHaltedError(cacheKey, classified);
      return classified;
    }
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const arr = await res.arrayBuffer();
    return { status: 'ok', contentType, buffer: Buffer.from(arr) };
  } catch (err) {
    clearTimeout(timer);
    return {
      status: 'error',
      code: 'ERROR',
      httpStatus: 502,
      message: err instanceof Error ? err.message : 'Unable to fetch Google Places photo.',
    };
  }
}

export function getProviderStatusReport() {
  return [
    { name: 'Gemini Multi-Agent AI', configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'), tier: 'AI Orchestration', fallback: 'Deterministic Demo Agent Engine' },
    { name: 'OpenRouteService Routing', configured: hasOpenRouteServiceKey(), tier: 'Optional API Key', fallback: 'OSRM keyless live routing & map corridor' },
    { name: 'Open-Meteo Weather', configured: true, tier: 'Keyless Live API', fallback: 'Seasonal climatology estimates' },
    { name: 'Frankfurter FX (ECB)', configured: true, tier: 'Keyless Live API', fallback: 'Static FX reference table' },
    { name: 'OSM Nominatim & OSRM', configured: true, tier: 'Keyless Live API', fallback: 'Built-in city coordinates & corridors' },
    { name: 'Google Places API (New)', configured: hasGooglePlacesKey(), tier: 'Maps Platform Key', fallback: 'Live error shown (no fake hotel prices)' },
    { name: 'Aviationstack Status', configured: hasAviationstackKey(), tier: 'Optional Paid Key', fallback: 'Haversine flight estimate (badged Unverified)' },
    { name: 'Tavily Travel Search', configured: hasTavilyKey(), tier: 'Optional Paid Key', fallback: 'Deterministic corridor feasibility checks' },
  ];
}
