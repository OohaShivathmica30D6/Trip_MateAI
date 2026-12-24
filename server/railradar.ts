import type {
  RailRadarBetweenResponse,
  RailRadarFareResponse,
  RailRadarLiveStatusResponse,
  RailRadarTrainSummary,
} from '../src/types/travel';
import { lookupCityEntry, lookupRailStationCode } from '../src/utils/transportFeasibility';

const RAILRADAR_BASE_URL = 'https://api.railradar.in/v1';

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

export function getRailRadarApiKey(): string | null {
  const raw = process.env.RAILRADAR_API_KEY?.trim();
  if (!raw || raw === 'MY_RAILRADAR_API_KEY') return null;
  return raw;
}

export function hasRailRadarKey(): boolean {
  return Boolean(getRailRadarApiKey());
}

export function sanitizeStationCode(input?: string | null): string | null {
  if (!input) return null;
  const cleaned = input.trim().toUpperCase();
  if (/^[A-Z0-9]{1,10}$/.test(cleaned)) return cleaned;
  return null;
}

export function sanitizeTrainNumber(input?: string | null): string | null {
  if (!input) return null;
  const cleaned = input.trim();
  if (/^\d{4,5}$/.test(cleaned)) return cleaned;
  return null;
}

export function parseDurationToMinutes(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;

  const hhmm = s.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (hhmm) {
    const h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    if (Number.isFinite(h) && Number.isFinite(m)) return h * 60 + m;
  }

  const hmText = s.match(/(?:(\d+)\s*h(?:rs?|ours?)?)?\s*(?:(\d+)\s*m(?:in(?:s|utes?)?)?)?/);
  if (hmText && (hmText[1] || hmText[2])) {
    const h = Number(hmText[1] || 0);
    const m = Number(hmText[2] || 0);
    const total = h * 60 + m;
    if (total > 0) return total;
  }

  const num = Number(s);
  if (Number.isFinite(num) && num > 0) return Math.round(num);
  return undefined;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
}

function pickString(obj: Record<string, unknown> | null, keys: string[]): string | undefined {
  if (!obj) return undefined;
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

function pickNumber(obj: Record<string, unknown> | null, keys: string[]): number | undefined {
  if (!obj) return undefined;
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v.replace(/[^\d.-]/g, ''));
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function normalizeRunDays(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) {
    const days = raw.map((d) => String(d).trim()).filter(Boolean);
    return days.length > 0 ? days : undefined;
  }
  const obj = asRecord(raw);
  if (obj) {
    const days = Object.entries(obj)
      .filter(([, v]) => Boolean(v) && v !== '0' && v !== 'N' && v !== 'n')
      .map(([k]) => k.slice(0, 3).toUpperCase());
    return days.length > 0 ? days : undefined;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[,\s/]+/)
      .map((d) => d.trim())
      .filter(Boolean);
  }
  return undefined;
}

function normalizeClasses(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) {
    const out = raw
      .map((c) => {
        if (typeof c === 'string') return c.trim().toUpperCase();
        const rec = asRecord(c);
        return pickString(rec, ['code', 'classCode', 'class', 'name'])?.toUpperCase() || '';
      })
      .filter(Boolean);
    return out.length > 0 ? out : undefined;
  }
  return undefined;
}

function mapTrainRecord(
  raw: unknown,
  fallbackFrom: string,
  fallbackTo: string
): RailRadarTrainSummary | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const nestedTrain = asRecord(rec.train);
  const trainNumber =
    pickString(rec, ['trainNumber', 'train_number', 'number', 'trainNo']) ||
    pickString(nestedTrain, ['number', 'trainNumber', 'train_number']);
  if (!trainNumber) return null;

  const trainName =
    pickString(rec, ['trainName', 'train_name', 'name']) ||
    pickString(nestedTrain, ['name', 'trainName', 'train_name']) ||
    `Train ${trainNumber}`;

  const fromObj = asRecord(rec.fromStation) || asRecord(rec.from) || asRecord(rec.source);
  const toObj = asRecord(rec.toStation) || asRecord(rec.to) || asRecord(rec.destination);
  const liveObj = asRecord(rec.liveStatus) || asRecord(rec.live) || asRecord(rec.status);

  const fromStationCode = (
    pickString(fromObj, ['code', 'stationCode', 'station_code']) ||
    pickString(rec, ['fromStationCode', 'from_code', 'sourceCode', 'from']) ||
    fallbackFrom
  ).toUpperCase();

  const toStationCode = (
    pickString(toObj, ['code', 'stationCode', 'station_code']) ||
    pickString(rec, ['toStationCode', 'to_code', 'destinationCode', 'to']) ||
    fallbackTo
  ).toUpperCase();

  const departureTime =
    pickString(fromObj, ['departureTime', 'departure', 'std', 'etd', 'time']) ||
    pickString(rec, ['departureTime', 'departure_time', 'depTime', 'departure', 'std']);
  const arrivalTime =
    pickString(toObj, ['arrivalTime', 'arrival', 'sta', 'eta', 'time']) ||
    pickString(rec, ['arrivalTime', 'arrival_time', 'arrTime', 'arrival', 'sta']);

  const durationMinutes =
    parseDurationToMinutes(rec.durationMinutes ?? rec.duration_minutes ?? rec.duration ?? rec.travelTime) ??
    undefined;

  const distanceKm = pickNumber(rec, ['distanceKm', 'distance_km', 'distance']);
  const delayMinutes =
    pickNumber(liveObj, ['delayMinutes', 'delay_minutes', 'delay', 'lateMinutes']) ??
    pickNumber(rec, ['delayMinutes', 'delay_minutes', 'delay']);

  const liveStatus =
    pickString(liveObj, ['statusText', 'status', 'message', 'state']) ||
    (typeof rec.liveStatus === 'string' ? rec.liveStatus.trim() : undefined);

  return {
    trainNumber,
    trainName,
    fromStationCode,
    fromStationName: pickString(fromObj, ['name', 'stationName', 'station_name']) || pickString(rec, ['fromStationName']),
    toStationCode,
    toStationName: pickString(toObj, ['name', 'stationName', 'station_name']) || pickString(rec, ['toStationName']),
    departureTime,
    arrivalTime,
    durationMinutes,
    distanceKm: distanceKm && distanceKm > 0 ? Math.round(distanceKm) : undefined,
    trainType: pickString(rec, ['trainType', 'train_type', 'type']) || pickString(nestedTrain, ['type']),
    category: pickString(rec, ['category']) || pickString(nestedTrain, ['category']),
    runDays: normalizeRunDays(rec.runDays ?? rec.runningDays ?? rec.days),
    classes: normalizeClasses(rec.classes ?? rec.availableClasses ?? rec.coachClasses),
    delayMinutes: typeof delayMinutes === 'number' ? Math.round(delayMinutes) : undefined,
    liveStatus,
    platform: pickString(fromObj, ['platform']) || pickString(rec, ['platform']),
  };
}

export function parseRailRadarBetweenPayload(
  payload: unknown,
  fromCode: string,
  toCode: string,
  date?: string,
  live?: boolean
): RailRadarBetweenResponse {
  const retrievedAt = new Date().toISOString();
  const root = asRecord(payload);
  const data = root && 'data' in root ? root.data : payload;
  const dataRec = asRecord(data);

  let rawList: unknown[] = [];
  if (Array.isArray(data)) {
    rawList = data;
  } else if (dataRec) {
    if (Array.isArray(dataRec.trains)) rawList = dataRec.trains;
    else if (Array.isArray(dataRec.results)) rawList = dataRec.results;
    else if (Array.isArray(dataRec.items)) rawList = dataRec.items;
  } else if (root && Array.isArray(root.trains)) {
    rawList = root.trains;
  }

  const trains = rawList
    .map((item) => mapTrainRecord(item, fromCode, toCode))
    .filter((t): t is RailRadarTrainSummary => Boolean(t));

  if (trains.length === 0) {
    return {
      status: 'no_trains',
      fromCode,
      toCode,
      date,
      live,
      count: 0,
      trains: [],
      message: `No direct Indian Railways trains found between ${fromCode} and ${toCode}${date ? ` on ${date}` : ''}.`,
      retrievedAt,
    };
  }

  return {
    status: 'ok',
    fromCode,
    toCode,
    date,
    live,
    count: trains.length,
    trains,
    message: `Loaded ${trains.length} direct train${trains.length === 1 ? '' : 's'} from RailRadar (${fromCode} → ${toCode}).`,
    retrievedAt,
  };
}

export function parseRailRadarLivePayload(
  payload: unknown,
  trainNumber: string
): RailRadarLiveStatusResponse {
  const retrievedAt = new Date().toISOString();
  const root = asRecord(payload);
  const data = asRecord(root?.data) || root;
  if (!data) {
    return {
      status: 'not_found',
      trainNumber,
      message: `No live running status returned for train ${trainNumber}.`,
      retrievedAt,
    };
  }

  const currentStationObj = asRecord(data.currentStation) || asRecord(data.current_station);
  const nextStationObj = asRecord(data.nextStation) || asRecord(data.next_station);
  const trainObj = asRecord(data.train);

  return {
    status: 'ok',
    trainNumber,
    trainName: pickString(data, ['trainName', 'train_name', 'name']) || pickString(trainObj, ['name']),
    currentStation:
      pickString(currentStationObj, ['name', 'stationName']) ||
      pickString(data, ['currentStationName', 'current_station_name', 'currentLocation']),
    currentStationCode:
      pickString(currentStationObj, ['code', 'stationCode']) ||
      pickString(data, ['currentStationCode', 'current_station_code']),
    statusText: pickString(data, ['statusText', 'status', 'runningStatus', 'message', 'summary']),
    delayMinutes: pickNumber(data, ['delayMinutes', 'delay_minutes', 'delay', 'overallDelay']),
    nextStation:
      pickString(nextStationObj, ['name', 'stationName']) ||
      pickString(data, ['nextStationName', 'next_station_name']),
    lastUpdated: pickString(data, ['lastUpdated', 'updatedAt', 'timestamp']),
    message: `Live status retrieved from RailRadar for train ${trainNumber}.`,
    retrievedAt,
  };
}

export function parseRailRadarFarePayload(
  payload: unknown,
  trainNumber: string,
  fromCode: string,
  toCode: string,
  classCode: string,
  quotaCode: string,
  date?: string
): RailRadarFareResponse {
  const retrievedAt = new Date().toISOString();
  const root = asRecord(payload);
  const data = asRecord(root?.data) || root;
  const breakdown = asRecord(data?.fare) || asRecord(data?.breakdown) || data;

  const totalFare =
    pickNumber(breakdown, ['totalFare', 'total_fare', 'total', 'amount', 'netFare']) ??
    pickNumber(data, ['totalFare', 'total_fare', 'total', 'amount']);

  if (!totalFare || totalFare <= 0) {
    return {
      status: 'not_found',
      trainNumber,
      fromCode,
      toCode,
      classCode,
      quotaCode,
      date,
      currency: 'INR',
      message: `No fare data returned for train ${trainNumber} (${classCode}).`,
      retrievedAt,
    };
  }

  return {
    status: 'ok',
    trainNumber,
    fromCode,
    toCode,
    classCode,
    quotaCode,
    date,
    totalFare: Math.round(totalFare),
    baseFare: pickNumber(breakdown, ['baseFare', 'base_fare', 'base']),
    reservationCharge: pickNumber(breakdown, ['reservationCharge', 'reservation_charge', 'reservation']),
    superfastCharge: pickNumber(breakdown, ['superfastCharge', 'superfast_charge', 'superfast']),
    gst: pickNumber(breakdown, ['gst', 'serviceTax', 'tax']),
    currency: 'INR',
    message: `Live ${classCode} fare fetched from RailRadar for train ${trainNumber}.`,
    retrievedAt,
  };
}

async function fetchRailRadarJson(pathAndQuery: string, apiKey: string, timeoutMs = 6000): Promise<{
  ok: boolean;
  status: number;
  json?: unknown;
  errorMessage?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${RAILRADAR_BASE_URL}${pathAndQuery}`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        'User-Agent': 'TripMateAI/1.0 (Travel Planner)',
      },
    });
    clearTimeout(timer);
    if (!res.ok) {
      let msg = `RailRadar HTTP ${res.status}`;
      if (res.status === 401) msg = 'RailRadar authentication failed (HTTP 401). Verify RAILRADAR_API_KEY.';
      else if (res.status === 403) msg = 'RailRadar key is revoked or inactive (HTTP 403).';
      else if (res.status === 404) msg = 'RailRadar station or train was not found (HTTP 404).';
      else if (res.status === 429) msg = 'RailRadar rate limit reached (HTTP 429).';
      return { ok: false, status: res.status, errorMessage: msg };
    }
    const json = await res.json();
    return { ok: true, status: res.status, json };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      status: 502,
      errorMessage: err instanceof Error ? err.message : 'Unable to reach RailRadar API.',
    };
  }
}

export async function searchTrainsBetweenStations(params: {
  from: string;
  to: string;
  date?: string;
  live?: boolean;
  limit?: number;
}): Promise<RailRadarBetweenResponse> {
  const retrievedAt = new Date().toISOString();
  const apiKey = getRailRadarApiKey();
  const fromCode = sanitizeStationCode(params.from);
  const toCode = sanitizeStationCode(params.to);

  if (!fromCode || !toCode) {
    return {
      status: 'error',
      count: 0,
      trains: [],
      message: 'Valid Indian Railways station codes (e.g. MAS, SBC, NDLS, CSMT) are required.',
      retrievedAt,
    };
  }
  if (fromCode === toCode) {
    return {
      status: 'error',
      fromCode,
      toCode,
      count: 0,
      trains: [],
      message: 'Origin and destination station codes must be different.',
      retrievedAt,
    };
  }
  if (!apiKey) {
    return {
      status: 'unconfigured',
      fromCode,
      toCode,
      date: params.date,
      live: params.live,
      count: 0,
      trains: [],
      message: 'RAILRADAR_API_KEY not configured. Add it to server secrets for live Indian Railways trains.',
      retrievedAt,
    };
  }

  const validDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : undefined;
  const live = Boolean(params.live);
  const cacheKey = `rr:between:${fromCode}:${toCode}:${validDate || 'any'}:${live ? '1' : '0'}`;
  const cached = getCached<RailRadarBetweenResponse>(cacheKey);
  if (cached) {
    const sliced = params.limit ? cached.trains.slice(0, params.limit) : cached.trains;
    return { ...cached, cached: true, count: sliced.length, trains: sliced };
  }

  const qs = new URLSearchParams();
  if (validDate) qs.set('date', validDate);
  if (live) qs.set('live', 'true');
  const query = qs.toString();
  const path = `/trains/between/${encodeURIComponent(fromCode)}/${encodeURIComponent(toCode)}${query ? `?${query}` : ''}`;

  const res = await fetchRailRadarJson(path, apiKey);
  if (!res.ok) {
    return {
      status: res.status === 404 ? 'no_trains' : 'error',
      fromCode,
      toCode,
      date: validDate,
      live,
      count: 0,
      trains: [],
      message: res.errorMessage || `RailRadar request failed (HTTP ${res.status}).`,
      retrievedAt,
    };
  }

  const parsed = parseRailRadarBetweenPayload(res.json, fromCode, toCode, validDate, live);
  if (parsed.status === 'ok' || parsed.status === 'no_trains') {
    setCached(cacheKey, parsed, live ? 2 * 60 * 1000 : 15 * 60 * 1000);
  }
  const sliced = params.limit ? parsed.trains.slice(0, params.limit) : parsed.trains;
  return { ...parsed, count: sliced.length, trains: sliced };
}

export async function fetchRailRadarLiveStatus(trainNumberInput: string): Promise<RailRadarLiveStatusResponse> {
  const retrievedAt = new Date().toISOString();
  const trainNumber = sanitizeTrainNumber(trainNumberInput);
  if (!trainNumber) {
    return {
      status: 'error',
      trainNumber: trainNumberInput,
      message: 'Train number must be 4 to 5 digits.',
      retrievedAt,
    };
  }
  const apiKey = getRailRadarApiKey();
  if (!apiKey) {
    return {
      status: 'unconfigured',
      trainNumber,
      message: 'RAILRADAR_API_KEY not configured.',
      retrievedAt,
    };
  }

  const cacheKey = `rr:live:${trainNumber}`;
  const cached = getCached<RailRadarLiveStatusResponse>(cacheKey);
  if (cached) return cached;

  const res = await fetchRailRadarJson(`/trains/${encodeURIComponent(trainNumber)}/live`, apiKey);
  if (!res.ok) {
    return {
      status: res.status === 404 ? 'not_found' : 'error',
      trainNumber,
      message: res.errorMessage || `Live status unavailable (HTTP ${res.status}).`,
      retrievedAt,
    };
  }

  const parsed = parseRailRadarLivePayload(res.json, trainNumber);
  if (parsed.status === 'ok') {
    setCached(cacheKey, parsed, 90 * 1000);
  }
  return parsed;
}

export async function fetchRailRadarFare(params: {
  trainNumber: string;
  from: string;
  to: string;
  date?: string;
  classCode?: string;
  quotaCode?: string;
}): Promise<RailRadarFareResponse> {
  const retrievedAt = new Date().toISOString();
  const trainNumber = sanitizeTrainNumber(params.trainNumber);
  const fromCode = sanitizeStationCode(params.from);
  const toCode = sanitizeStationCode(params.to);
  const classCode = (params.classCode || '3A').trim().toUpperCase().slice(0, 4);
  const quotaCode = (params.quotaCode || 'GN').trim().toUpperCase().slice(0, 4);
  const validDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : undefined;

  if (!trainNumber || !fromCode || !toCode) {
    return {
      status: 'error',
      trainNumber: params.trainNumber,
      fromCode: params.from,
      toCode: params.to,
      classCode,
      quotaCode,
      date: validDate,
      currency: 'INR',
      message: 'Valid train number (4–5 digits) and station codes are required.',
      retrievedAt,
    };
  }
  const apiKey = getRailRadarApiKey();
  if (!apiKey) {
    return {
      status: 'unconfigured',
      trainNumber,
      fromCode,
      toCode,
      classCode,
      quotaCode,
      date: validDate,
      currency: 'INR',
      message: 'RAILRADAR_API_KEY not configured.',
      retrievedAt,
    };
  }

  const cacheKey = `rr:fare:${trainNumber}:${fromCode}:${toCode}:${classCode}:${quotaCode}:${validDate || 'any'}`;
  const cached = getCached<RailRadarFareResponse>(cacheKey);
  if (cached) return cached;

  const qs = new URLSearchParams({
    source: fromCode,
    destination: toCode,
    classCode,
    quotaCode,
  });
  if (validDate) qs.set('journeyDate', validDate);

  const res = await fetchRailRadarJson(`/trains/${encodeURIComponent(trainNumber)}/fare?${qs.toString()}`, apiKey);
  if (!res.ok) {
    return {
      status: res.status === 404 ? 'not_found' : 'error',
      trainNumber,
      fromCode,
      toCode,
      classCode,
      quotaCode,
      date: validDate,
      currency: 'INR',
      message: res.errorMessage || `Fare lookup unavailable (HTTP ${res.status}).`,
      retrievedAt,
    };
  }

  const parsed = parseRailRadarFarePayload(res.json, trainNumber, fromCode, toCode, classCode, quotaCode, validDate);
  if (parsed.status === 'ok') {
    setCached(cacheKey, parsed, 30 * 60 * 1000);
  }
  return parsed;
}

export async function checkRailRadarCorridor(params: {
  origin?: string;
  destination?: string;
  fromCode?: string;
  toCode?: string;
  date?: string;
  live?: boolean;
  limit?: number;
}): Promise<RailRadarBetweenResponse> {
  const retrievedAt = new Date().toISOString();
  const explicitFrom = sanitizeStationCode(params.fromCode);
  const explicitTo = sanitizeStationCode(params.toCode);

  if (!explicitFrom && !explicitTo && params.origin && params.destination) {
    const oEntry = lookupCityEntry(params.origin);
    const dEntry = lookupCityEntry(params.destination);
    if (
      (oEntry && oEntry.region !== 'india_mainland') ||
      (dEntry && dEntry.region !== 'india_mainland')
    ) {
      return {
        status: 'not_applicable',
        count: 0,
        trains: [],
        message: 'RailRadar covers Indian Railways national corridors only.',
        retrievedAt,
      };
    }
  }

  const fromCode = explicitFrom || (params.origin ? lookupRailStationCode(params.origin) : null);
  const toCode = explicitTo || (params.destination ? lookupRailStationCode(params.destination) : null);

  if (!fromCode || !toCode) {
    return {
      status: 'not_applicable',
      fromCode: fromCode || undefined,
      toCode: toCode || undefined,
      count: 0,
      trains: [],
      message: 'Could not map origin and destination to Indian Railways station codes. Enter codes manually (e.g. MAS → SBC).',
      retrievedAt,
    };
  }

  return searchTrainsBetweenStations({
    from: fromCode,
    to: toCode,
    date: params.date,
    live: params.live,
    limit: params.limit ?? 8,
  });
}
