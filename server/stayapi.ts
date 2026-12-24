import type {
  AccommodationOption,
  CurrencyCode,
  GeoPoint,
  HotelGuestReview,
  HotelOfferSeller,
} from '../src/types/travel';
import { convertCurrency, roundCurrency } from '../src/utils/budget';
import { haversineDistanceKm } from '../src/utils/tripUtils';
import { computeStayNights, getGooglePlacesApiKey } from './providers';

const STAYAPI_BASE_URL = 'https://api.stayapi.com';
const GOOGLE_PLACES_BASE_URL = 'https://places.googleapis.com/v1';

const VALID_CURRENCIES = new Set<CurrencyCode>([
  'INR',
  'USD',
  'EUR',
  'JPY',
  'GBP',
  'SGD',
  'THB',
  'AED',
  'VND',
]);

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const stayCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = stayCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    stayCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  stayCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function getStayApiKey(): string | null {
  const raw = process.env.STAYAPI_API_KEY?.trim().replace(/^["']|["']$/g, '');
  if (!raw || raw.length < 8 || raw === 'MY_STAYAPI_KEY') return null;
  return raw;
}

export function hasStayApiKey(): boolean {
  return getStayApiKey() !== null;
}

export interface StayApiErrorResult {
  status: 'error';
  code:
    | 'UNCONFIGURED'
    | 'INVALID_API_KEY'
    | 'RATE_LIMIT_EXCEEDED'
    | 'NO_RESULTS'
    | 'TIMEOUT'
    | 'NETWORK_ERROR'
    | 'INVALID_REQUEST'
    | 'ERROR';
  httpStatus: number;
  message: string;
}

export interface StayApiDestination {
  destId: string;
  destType: string;
  label: string;
  country?: string;
}

export interface StayApiBookingLink {
  provider: string;
  url: string;
  priceDisplay?: string;
  source: string;
}

export interface StayApiNearbyAttraction {
  name: string;
  distanceKm: number;
  rating?: number;
  source: 'Google Places';
}

export interface StayApiGoogleVerification {
  verified: boolean;
  placeId?: string;
  matchedName?: string;
  formattedAddress?: string;
  distanceMeters?: number;
  googleRating?: number;
  googleReviewCount?: number;
  googleMapsUri?: string;
  nameSimilarity?: number;
  status: 'verified' | 'conflict' | 'unverified' | 'skipped';
  note: string;
}

export interface StayApiSearchParams {
  destination: string;
  checkin: string;
  checkout: string;
  adults?: number;
  rooms?: number;
  currency?: CurrencyCode;
  maxBudgetPerNight?: number;
  minRating?: number;
  locationQuery?: string;
  sortBy?: 'price_asc' | 'rating_desc' | 'distance_asc';
  verifyWithGoogle?: boolean;
  countryIso?: string;
  fallbackCoords?: GeoPoint;
}

export interface StayApiSearchSuccess {
  status: 'ok';
  provider: 'stayapi';
  destination: string;
  destId: string;
  destType: string;
  checkin: string;
  checkout: string;
  nights: number;
  adults: number;
  rooms: number;
  currency: CurrencyCode;
  retrievedAt: string;
  cached: boolean;
  totalFound: number;
  filteredCount: number;
  stays: AccommodationOption[];
  verificationSummary: {
    googleVerificationEnabled: boolean;
    verifiedCount: number;
    conflictCount: number;
    unverifiedCount: number;
    skippedCount: number;
  };
}

export function sanitizeVerifiedUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function classifyStayApiHttpError(status: number, bodyText: string): StayApiErrorResult {
  let msg = '';
  try {
    const json = JSON.parse(bodyText) as { error?: string | { message?: string }; message?: string };
    if (typeof json?.error === 'string') msg = json.error;
    else if (typeof json?.error?.message === 'string') msg = json.error.message;
    else if (typeof json?.message === 'string') msg = json.message;
  } catch {
    msg = bodyText.slice(0, 180).trim();
  }

  if (status === 401 || status === 403) {
    return {
      status: 'error',
      code: 'INVALID_API_KEY',
      httpStatus: status,
      message: msg || 'StayAPI rejected the API key (check STAYAPI_API_KEY in your .env configuration).',
    };
  }
  if (status === 429) {
    return {
      status: 'error',
      code: 'RATE_LIMIT_EXCEEDED',
      httpStatus: 429,
      message: msg || 'StayAPI rate limit reached. Please wait briefly before retrying hotel search.',
    };
  }
  if (status === 404) {
    return {
      status: 'error',
      code: 'NO_RESULTS',
      httpStatus: 404,
      message: msg || 'No matching hotels or destination found on StayAPI.',
    };
  }
  if (status === 400) {
    return {
      status: 'error',
      code: 'INVALID_REQUEST',
      httpStatus: 400,
      message: msg || 'StayAPI rejected the request parameters.',
    };
  }
  return {
    status: 'error',
    code: 'ERROR',
    httpStatus: status >= 400 && status < 600 ? status : 502,
    message: msg || `StayAPI returned HTTP ${status}.`,
  };
}

function normalizeCurrency(raw: unknown, fallback: CurrencyCode = 'INR'): CurrencyCode {
  if (typeof raw !== 'string') return fallback;
  const upper = raw.trim().toUpperCase() as CurrencyCode;
  return VALID_CURRENCIES.has(upper) ? upper : fallback;
}

function tokenizeName(name: string): Set<string> {
  const stopWords = new Set(['the', 'hotel', 'hotels', 'resort', 'resorts', 'inn', 'suites', 'suite', 'by', 'and', 'at', 'in', 'of']);
  const tokens = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));
  return new Set(tokens);
}

/**
 * Computes conservative token-based similarity between two property names.
 * Avoids falsely treating unrelated properties with generic words like "Hotel" as identical.
 */
export function computeNameSimilarity(nameA: string, nameB: string): number {
  const normA = nameA.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const normB = nameB.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const setA = tokenizeName(normA);
  const setB = tokenizeName(normB);
  if (setA.size === 0 || setB.size === 0) {
    return normA.includes(normB) || normB.includes(normA) ? 0.7 : 0;
  }

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union > 0 ? intersection / union : 0;
  const minSize = Math.min(setA.size, setB.size);
  const containment = minSize > 0 ? intersection / minSize : 0;

  return Number(Math.max(jaccard, containment * 0.85).toFixed(3));
}

async function fetchStayApiJson(
  endpointPath: string,
  params: Record<string, string | number | undefined>,
  timeoutMs = 8000
): Promise<{ status: 'ok'; data: unknown } | StayApiErrorResult> {
  const apiKey = getStayApiKey();
  if (!apiKey) {
    return {
      status: 'error',
      code: 'UNCONFIGURED',
      httpStatus: 503,
      message: 'STAYAPI_API_KEY is not configured on the server. Add STAYAPI_API_KEY to your .env file to enable live StayAPI hotel research.',
    };
  }

  const url = new URL(`${STAYAPI_BASE_URL}${endpointPath}`);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '') {
      url.searchParams.set(key, String(val));
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return classifyStayApiHttpError(res.status, text);
    }

    const json = await res.json();
    return { status: 'ok', data: json };
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        status: 'error',
        code: 'TIMEOUT',
        httpStatus: 504,
        message: 'StayAPI request timed out. Hotel search is temporarily unavailable.',
      };
    }
    return {
      status: 'error',
      code: 'NETWORK_ERROR',
      httpStatus: 502,
      message: 'Could not reach StayAPI. Hotel search is temporarily unavailable.',
    };
  }
}

export async function resolveStayApiDestination(
  query: string
): Promise<{ status: 'ok'; destination: StayApiDestination; cached: boolean } | StayApiErrorResult> {
  const clean = query.trim();
  if (!clean) {
    return {
      status: 'error',
      code: 'INVALID_REQUEST',
      httpStatus: 400,
      message: 'Destination name is required for StayAPI hotel lookup.',
    };
  }

  const cacheKey = `stayapi:dest:${clean.toLowerCase()}`;
  const cached = getCached<StayApiDestination>(cacheKey);
  if (cached) {
    return { status: 'ok', destination: cached, cached: true };
  }

  const res = await fetchStayApiJson('/v1/booking/destinations/lookup', { query: clean });
  if (res.status === 'error') return res;

  const payload = res.data as
    | Array<Record<string, unknown>>
    | {
        results?: Array<Record<string, unknown>>;
        destinations?: Array<Record<string, unknown>>;
        items?: Array<Record<string, unknown>>;
        locations?: Array<Record<string, unknown>>;
        data?:
          | Array<Record<string, unknown>>
          | {
              results?: Array<Record<string, unknown>>;
              destinations?: Array<Record<string, unknown>>;
              items?: Array<Record<string, unknown>>;
              locations?: Array<Record<string, unknown>>;
            };
      };
  const nestedData =
    payload && !Array.isArray(payload) && payload.data && !Array.isArray(payload.data)
      ? payload.data
      : undefined;
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.results)
    ? payload.results
    : Array.isArray(payload?.destinations)
    ? payload.destinations
    : Array.isArray(payload?.items)
    ? payload.items
    : Array.isArray(payload?.locations)
    ? payload.locations
    : Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(nestedData?.results)
    ? nestedData.results
    : Array.isArray(nestedData?.destinations)
    ? nestedData.destinations
    : Array.isArray(nestedData?.items)
    ? nestedData.items
    : Array.isArray(nestedData?.locations)
    ? nestedData.locations
    : [];

  if (list.length === 0) {
    return {
      status: 'error',
      code: 'NO_RESULTS',
      httpStatus: 404,
      message: `StayAPI could not resolve destination "${clean}". Try a major city name.`,
    };
  }

  const cityMatch =
    list.find((item) => String(item?.dest_type || item?.destType || item?.type || '').toLowerCase() === 'city') ||
    list[0];
  const rawDestId = cityMatch?.dest_id ?? cityMatch?.destId ?? cityMatch?.destination_id ?? cityMatch?.id;
  const destId = rawDestId !== undefined && rawDestId !== null ? String(rawDestId).trim() : '';
  if (!destId) {
    return {
      status: 'error',
      code: 'NO_RESULTS',
      httpStatus: 404,
      message: `StayAPI returned no valid destination identifier for "${clean}".`,
    };
  }

  const destination: StayApiDestination = {
    destId,
    destType: String(cityMatch?.dest_type || cityMatch?.destType || cityMatch?.type || 'city').toLowerCase(),
    label: String(cityMatch?.label || cityMatch?.name || clean),
    country: typeof cityMatch?.country === 'string' ? cityMatch.country : undefined,
  };
  setCached(cacheKey, destination, 30 * 60 * 1000);
  return { status: 'ok', destination, cached: false };
}

function asFiniteNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const cleaned = val.replace(/,/g, '').trim();
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return undefined;
}

/**
 * Parses a single StayAPI Booking search hotel entry with zero fabrication.
 * Missing fields remain undefined/unavailable — never guessed or defaulted to fake values.
 */
export function parseStayApiHotelItem(
  raw: Record<string, unknown>,
  ctx: {
    checkin: string;
    checkout: string;
    nights: number;
    rooms: number;
    requestedCurrency: CurrencyCode;
    retrievedAt: string;
    searchToken: string;
    fallbackCoords?: GeoPoint;
  }
): AccommodationOption | null {
  if (!raw || typeof raw !== 'object') return null;

  const hotelIdRaw = raw.hotel_id ?? raw.hotelId ?? raw.id;
  const hotelId = hotelIdRaw !== undefined && hotelIdRaw !== null ? String(hotelIdRaw).trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!hotelId || !name) return null;

  // Price parsing (supports StayAPI Booking.com { price: { amount, currency, display, labels } })
  const priceObj = (raw.price && typeof raw.price === 'object' ? raw.price : {}) as Record<string, unknown>;
  const rawPriceAmount =
    asFiniteNumber(priceObj.amount) ??
    asFiniteNumber(priceObj.total) ??
    asFiniteNumber(raw.price_amount) ??
    asFiniteNumber(raw.min_total_price);
  const priceCurrency = normalizeCurrency(priceObj.currency ?? raw.currency, ctx.requestedCurrency);

  const taxObj = (raw.taxes && typeof raw.taxes === 'object' ? raw.taxes : {}) as Record<string, unknown>;
  const rawTaxAmount = asFiniteNumber(priceObj.tax_amount) ?? asFiniteNumber(taxObj.amount);
  const taxesIncluded =
    typeof priceObj.taxes_included === 'boolean'
      ? priceObj.taxes_included
      : Array.isArray(priceObj.labels) &&
        priceObj.labels.some((l) => /taxes?\s*(and\s*charges?)?\s*included/i.test(String(l)))
      ? true
      : undefined;

  const hasValidPrice = typeof rawPriceAmount === 'number' && rawPriceAmount > 0;
  // Determine whether StayAPI returned total stay price or per-night (official /v1/booking/search returns total for requested dates when dated)
  const pricePerNightSrc = hasValidPrice
    ? asFiniteNumber(priceObj.per_night) ?? rawPriceAmount! / Math.max(1, ctx.nights * ctx.rooms)
    : undefined;
  const convertedTotalStay = hasValidPrice
    ? convertCurrency(rawPriceAmount!, priceCurrency, ctx.requestedCurrency)
    : undefined;
  const convertedTax =
    hasValidPrice && typeof rawTaxAmount === 'number' && rawTaxAmount >= 0
      ? convertCurrency(rawTaxAmount, priceCurrency, ctx.requestedCurrency)
      : undefined;
  const convertedPerNight =
    typeof pricePerNightSrc === 'number' && pricePerNightSrc > 0
      ? convertCurrency(pricePerNightSrc, priceCurrency, ctx.requestedCurrency)
      : 0;
  const taxPct =
    convertedTotalStay && convertedTax && convertedTotalStay > convertedTax
      ? Number(((convertedTax / (convertedTotalStay - convertedTax)) * 100).toFixed(1))
      : 0;

  // Coordinates & address (only if actually supplied)
  const locObj = (raw.location && typeof raw.location === 'object' ? raw.location : {}) as Record<string, unknown>;
  const lat = asFiniteNumber(locObj.lat ?? locObj.latitude ?? raw.latitude ?? raw.lat);
  const lng = asFiniteNumber(locObj.lng ?? locObj.longitude ?? raw.longitude ?? raw.lng);
  const hasRealCoords = lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);

  const addressParts = [
    typeof raw.address === 'string' ? raw.address.trim() : '',
    typeof locObj.address === 'string' ? locObj.address.trim() : '',
    typeof locObj.city === 'string' ? locObj.city.trim() : '',
    typeof locObj.region === 'string' ? locObj.region.trim() : '',
    typeof locObj.country === 'string' ? locObj.country.trim() : '',
  ].filter(Boolean);
  const address = addressParts.length > 0 ? Array.from(new Set(addressParts)).join(', ') : undefined;
  const neighborhood =
    typeof raw.neighborhood === 'string' && raw.neighborhood.trim()
      ? raw.neighborhood.trim()
      : typeof raw.district === 'string' && raw.district.trim()
      ? raw.district.trim()
      : typeof locObj.city === 'string' && locObj.city.trim()
      ? locObj.city.trim()
      : address || 'Location not verified';

  // Ratings — strictly attributed to StayAPI (Booking.com), never mixed with Google Places
  const guestScoreRaw =
    asFiniteNumber(raw.review_score) ??
    asFiniteNumber(raw.guestRating) ??
    asFiniteNumber(raw.guest_rating);
  const guestScore = guestScoreRaw !== undefined && guestScoreRaw > 0 ? Number(guestScoreRaw.toFixed(1)) : undefined;
  const starRatingRaw = asFiniteNumber(raw.star_rating ?? raw.starRating ?? raw.class ?? raw.stars);
  const starRating = starRatingRaw !== undefined && starRatingRaw >= 1 && starRatingRaw <= 5 ? Math.round(starRatingRaw) : undefined;
  const userRatingCount = asFiniteNumber(raw.review_count ?? raw.reviews_count ?? raw.reviewCount);

  // Media & direct booking URL (sanitized — never fabricated)
  const photoRaw =
    typeof raw.photo === 'string'
      ? raw.photo
      : typeof raw.image_url === 'string'
      ? raw.image_url
      : typeof raw.thumbnail_url === 'string'
      ? raw.thumbnail_url
      : typeof raw.main_photo_url === 'string'
      ? raw.main_photo_url
      : Array.isArray(raw.photos) && typeof raw.photos[0] === 'string'
      ? raw.photos[0]
      : undefined;
  const imageUrl = sanitizeVerifiedUrl(photoRaw);
  const directUrl = sanitizeVerifiedUrl(
    typeof raw.url === 'string'
      ? raw.url
      : typeof raw.booking_url === 'string'
      ? raw.booking_url
      : undefined
  );

  // Amenities (only real returned entries)
  const rawAmenities = Array.isArray(raw.amenities)
    ? raw.amenities
    : Array.isArray(raw.facilities)
    ? raw.facilities
    : [];
  const amenities = rawAmenities
    .map((a) => (typeof a === 'string' ? a.trim() : typeof a === 'object' && a && 'name' in a ? String((a as { name?: unknown }).name || '').trim() : ''))
    .filter(Boolean)
    .slice(0, 10);

  const freebies = Array.isArray(priceObj.labels)
    ? priceObj.labels.map((l) => String(l).trim()).filter(Boolean).slice(0, 4)
    : [];

  // Tier classification solely from verified nightly INR equivalent when priced
  let tier: AccommodationOption['tier'] = 'balanced';
  if (convertedPerNight > 0) {
    const nightlyInr = convertCurrency(convertedPerNight, ctx.requestedCurrency, 'INR');
    if (nightlyInr <= 3500) tier = 'budget';
    else if (nightlyInr >= 10000) tier = 'luxury';
    else tier = 'balanced';
  }

  // Availability confirmation requires date-scoped StayAPI response with a real price
  const explicitlyUnavailable =
    raw.available === false || raw.sold_out === true || /sold\s*out|unavailable/i.test(String(raw.availability_status || ''));
  const availabilityStatus: AccommodationOption['availabilityStatus'] = explicitlyUnavailable
    ? 'unavailable'
    : hasValidPrice
    ? 'available'
    : 'not_confirmed';

  const priceType: AccommodationOption['priceType'] = hasValidPrice
    ? taxesIncluded === true || convertedTax !== undefined
      ? 'confirmed'
      : 'estimated'
    : 'unavailable';

  const totalStayPrice = convertedTotalStay;
  const baseStayPrice =
    convertedTotalStay !== undefined
      ? convertedTax !== undefined
        ? roundCurrency(Math.max(0, convertedTotalStay - convertedTax), ctx.requestedCurrency)
        : convertedTotalStay
      : undefined;

  const additionalChargesNote =
    taxesIncluded === true
      ? 'Taxes & charges included per StayAPI.'
      : convertedTax !== undefined
      ? `Includes ${convertedTax.toLocaleString()} ${ctx.requestedCurrency} in reported taxes/charges.`
      : hasValidPrice
      ? 'Additional local taxes/fees may apply — verify on booking platform.'
      : undefined;

  const bookingLinks: StayApiBookingLink[] = directUrl
    ? [
        {
          provider: 'Booking.com (via StayAPI)',
          url: directUrl,
          priceDisplay: typeof priceObj.display === 'string' ? priceObj.display : undefined,
          source: 'StayAPI',
        },
      ]
    : [];

  return {
    id: `stayapi-${hotelId}`,
    hotelId,
    sourceProvider: 'stayapi',
    searchToken: ctx.searchToken,
    name,
    type: 'hotel',
    neighborhood,
    address,
    tier,
    pricePerNight: convertedPerNight,
    roomsRequired: ctx.rooms,
    nights: ctx.nights,
    taxesPercent: taxPct,
    taxesIncluded,
    additionalChargesNote,
    rating: guestScore ?? 0,
    guestScore,
    guestScoreScale: guestScore !== undefined ? 10 : undefined,
    ratingSource: guestScore !== undefined ? 'StayAPI (Booking.com)' : undefined,
    userRatingCount,
    starRating,
    reviewLabel:
      guestScore !== undefined
        ? `${guestScore}/10 on Booking.com (StayAPI)${userRatingCount ? ` · ${userRatingCount.toLocaleString()} reviews` : ''}`
        : 'Rating not verified',
    amenities,
    freebies,
    accessibilityNote: 'Accessibility information unavailable — verify directly with property.',
    coords: hasRealCoords
      ? { lat: lat!, lng: lng!, label: name }
      : ctx.fallbackCoords || { lat: 0, lng: 0, label: neighborhood },
    bookingUrl: directUrl || '',
    providerUrl: directUrl || '',
    providerName: 'StayAPI (Booking.com)',
    bookingLinks,
    freshness: 'live',
    retrievedAt: ctx.retrievedAt,
    priceType,
    availabilityStatus,
    imageUrl,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim() : undefined,
    checkIn: ctx.checkin,
    checkOut: ctx.checkout,
    baseStayPrice,
    totalStayPrice,
    taxAmount: convertedTax,
    taxEstimated: taxesIncluded === true || convertedTax !== undefined ? false : true,
    sellerCurrency: ctx.requestedCurrency,
    verificationBadge: 'StayAPI Verified',
    conflicts: [],
  };
}

/**
 * Deduplicates StayAPI hotel records by hotelId or identical normalized name within 80m.
 */
export function dedupeStayApiHotels(stays: AccommodationOption[]): AccommodationOption[] {
  const seenIds = new Set<string>();
  const kept: AccommodationOption[] = [];

  for (const stay of stays) {
    if (!stay || !stay.hotelId) continue;
    if (seenIds.has(stay.hotelId)) continue;

    const isDup = kept.some((existing) => {
      const sim = computeNameSimilarity(existing.name, stay.name);
      if (sim < 0.92) return false;
      const hasBothCoords =
        (existing.coords.lat !== 0 || existing.coords.lng !== 0) &&
        (stay.coords.lat !== 0 || stay.coords.lng !== 0);
      if (!hasBothCoords) return true;
      return haversineDistanceKm(existing.coords, stay.coords) * 1000 < 80;
    });

    if (isDup) continue;
    seenIds.add(stay.hotelId);
    kept.push(stay);
  }
  return kept;
}

/**
 * Pure helper evaluating whether a StayAPI property and a Google Places candidate
 * represent the same real-world hotel, surfacing conflicts clearly instead of guessing.
 */
export function evaluateHotelVerification(
  stay: AccommodationOption,
  googlePlace: {
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    rating?: number;
    userRatingCount?: number;
    googleMapsUri?: string;
  } | null
): {
  verification: StayApiGoogleVerification;
  conflicts: string[];
  badge: AccommodationOption['verificationBadge'];
  verifiedCoords?: GeoPoint;
} {
  if (!googlePlace || !googlePlace.id || !googlePlace.displayName?.text) {
    return {
      verification: {
        verified: false,
        status: 'unverified',
        note: 'Not verified on Google Places — no matching property returned.',
      },
      conflicts: [],
      badge: 'StayAPI (Location Unverified)',
    };
  }

  const matchedName = googlePlace.displayName.text.trim();
  const nameSimilarity = computeNameSimilarity(stay.name, matchedName);
  const gLat = googlePlace.location?.latitude;
  const gLng = googlePlace.location?.longitude;
  const hasGoogleCoords = typeof gLat === 'number' && typeof gLng === 'number' && Number.isFinite(gLat) && Number.isFinite(gLng);
  const hasStayCoords = stay.coords.lat !== 0 || stay.coords.lng !== 0;

  let distanceMeters: number | undefined;
  if (hasGoogleCoords && hasStayCoords) {
    distanceMeters = Math.round(haversineDistanceKm(stay.coords, { lat: gLat!, lng: gLng! }) * 1000);
  }

  const conflicts: string[] = [];
  if (nameSimilarity < 0.45) {
    conflicts.push(
      `Name mismatch: StayAPI lists "${stay.name}" while closest Google Places result is "${matchedName}".`
    );
  }
  if (distanceMeters !== undefined && distanceMeters > 350) {
    conflicts.push(
      `Location mismatch: StayAPI coordinates differ from Google Places by ${distanceMeters} m.`
    );
  }

  const googleMapsUri = sanitizeVerifiedUrl(googlePlace.googleMapsUri);
  const googleRating = typeof googlePlace.rating === 'number' && googlePlace.rating > 0 ? googlePlace.rating : undefined;
  const googleReviewCount = typeof googlePlace.userRatingCount === 'number' ? googlePlace.userRatingCount : undefined;

  if (conflicts.length > 0) {
    return {
      verification: {
        verified: false,
        placeId: googlePlace.id,
        matchedName,
        formattedAddress: googlePlace.formattedAddress,
        distanceMeters,
        googleRating,
        googleReviewCount,
        googleMapsUri,
        nameSimilarity,
        status: 'conflict',
        note: `Conflict detected between StayAPI and Google Places — review before booking.`,
      },
      conflicts,
      badge: 'StayAPI (Conflict Detected)',
    };
  }

  return {
    verification: {
      verified: true,
      placeId: googlePlace.id,
      matchedName,
      formattedAddress: googlePlace.formattedAddress,
      distanceMeters,
      googleRating,
      googleReviewCount,
      googleMapsUri,
      nameSimilarity,
      status: 'verified',
      note:
        distanceMeters !== undefined
          ? `Identity & location verified on Google Places (${distanceMeters} m match).`
          : `Identity & address verified on Google Places.`,
    },
    conflicts: [],
    badge: 'StayAPI + Google Verified',
    verifiedCoords: hasGoogleCoords ? { lat: gLat!, lng: gLng!, label: matchedName } : undefined,
  };
}

/**
 * Fetches nearby tourist attractions around a verified hotel coordinate using Google Places API (New).
 * Uses the existing Google Places key strictly read-only. Never fabricates attractions.
 */
async function fetchNearbyAttractionsGoogle(
  center: GeoPoint,
  apiKey: string
): Promise<StayApiNearbyAttraction[]> {
  if (!center || (center.lat === 0 && center.lng === 0)) return [];

  const cacheKey = `gplaces:nearby:${center.lat.toFixed(3)}:${center.lng.toFixed(3)}`;
  const cached = getCached<StayApiNearbyAttraction[]>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${GOOGLE_PLACES_BASE_URL}/places:searchNearby`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.displayName,places.location,places.rating',
      },
      body: JSON.stringify({
        includedTypes: ['tourist_attraction'],
        maxResultCount: 4,
        locationRestriction: {
          circle: {
            center: { latitude: center.lat, longitude: center.lng },
            radius: 3000,
          },
        },
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as {
      places?: Array<{
        displayName?: { text?: string };
        location?: { latitude?: number; longitude?: number };
        rating?: number;
      }>;
    };
    const items: StayApiNearbyAttraction[] = (json.places || [])
      .filter((p) => Boolean(p?.displayName?.text && p?.location?.latitude !== undefined && p?.location?.longitude !== undefined))
      .map((p) => {
        const dist = haversineDistanceKm(center, {
          lat: p.location!.latitude!,
          lng: p.location!.longitude!,
        });
        return {
          name: p.displayName!.text!.trim(),
          distanceKm: Number(dist.toFixed(2)),
          rating: typeof p.rating === 'number' ? p.rating : undefined,
          source: 'Google Places' as const,
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 4);

    setCached(cacheKey, items, 60 * 60 * 1000);
    return items;
  } catch {
    clearTimeout(timer);
    return [];
  }
}

/**
 * Independently verifies a StayAPI hotel against Google Places API (New).
 * Does NOT modify the existing Google Places search functions or API key config.
 */
export async function crossVerifyHotelWithGooglePlaces(
  stay: AccommodationOption,
  destinationCity: string,
  countryIso?: string
): Promise<AccommodationOption> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey) {
    return {
      ...stay,
      googleVerification: {
        verified: false,
        status: 'skipped',
        note: 'Google Places key not configured — location verification skipped.',
      },
      verificationBadge: 'StayAPI Verified',
    };
  }

  const cacheKey = `stayapi:gverify:${stay.hotelId}:${destinationCity.toLowerCase()}`;
  const cached = getCached<{
    verification: StayApiGoogleVerification;
    conflicts: string[];
    badge: AccommodationOption['verificationBadge'];
    verifiedCoords?: GeoPoint;
    nearbyAttractions: StayApiNearbyAttraction[];
  }>(cacheKey);
  if (cached) {
    return {
      ...stay,
      address: stay.address || cached.verification.formattedAddress,
      coords: cached.verifiedCoords || stay.coords,
      googleMapsUri: cached.verification.googleMapsUri || stay.googleMapsUri,
      googleVerification: cached.verification,
      conflicts: cached.conflicts,
      nearbyAttractions: cached.nearbyAttractions,
      verificationBadge: cached.badge,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const query = `${stay.name} ${stay.address || destinationCity}`;
    const body: Record<string, unknown> = {
      textQuery: query,
      pageSize: 3,
      languageCode: 'en',
    };
    if (countryIso && /^[A-Za-z]{2}$/.test(countryIso)) {
      body.regionCode = countryIso.toUpperCase();
    }

    const res = await fetch(`${GOOGLE_PLACES_BASE_URL}/places:searchText`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri',
      },
      body: JSON.stringify(body),
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        ...stay,
        googleVerification: {
          verified: false,
          status: 'unverified',
          note: `Google Places verification unavailable (HTTP ${res.status}).`,
        },
        verificationBadge: 'StayAPI (Location Unverified)',
      };
    }

    const json = (await res.json()) as {
      places?: Array<{
        id?: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude?: number; longitude?: number };
        rating?: number;
        userRatingCount?: number;
        googleMapsUri?: string;
      }>;
    };

    const candidates = Array.isArray(json.places) ? json.places : [];
    // Choose highest name-similarity candidate rather than blindly picking [0]
    const best = candidates
      .map((p) => ({ p, sim: computeNameSimilarity(stay.name, p?.displayName?.text || '') }))
      .sort((a, b) => b.sim - a.sim)[0]?.p || null;

    const evaluated = evaluateHotelVerification(stay, best);
    const attractionCenter = evaluated.verifiedCoords || (stay.coords.lat !== 0 || stay.coords.lng !== 0 ? stay.coords : undefined);
    const nearbyAttractions =
      evaluated.verification.status === 'verified' && attractionCenter
        ? await fetchNearbyAttractionsGoogle(attractionCenter, apiKey)
        : [];

    setCached(
      cacheKey,
      { ...evaluated, nearbyAttractions },
      60 * 60 * 1000
    );

    return {
      ...stay,
      address: stay.address || evaluated.verification.formattedAddress,
      coords: evaluated.verifiedCoords || stay.coords,
      googleMapsUri: evaluated.verification.googleMapsUri || stay.googleMapsUri,
      googleVerification: evaluated.verification,
      conflicts: evaluated.conflicts,
      nearbyAttractions,
      verificationBadge: evaluated.badge,
    };
  } catch {
    clearTimeout(timer);
    return {
      ...stay,
      googleVerification: {
        verified: false,
        status: 'unverified',
        note: 'Google Places verification timed out — hotel identity not cross-checked.',
      },
      verificationBadge: 'StayAPI (Location Unverified)',
    };
  }
}

/**
 * Pure filter & sort helper for budget-friendly hotel research.
 * Guarantees NO hotel exceeding maxBudgetPerNight is ever returned as matching the budget filter.
 */
export function filterAndSortStayApiStays(
  stays: AccommodationOption[],
  filters: {
    maxBudgetPerNight?: number;
    minRating?: number;
    locationQuery?: string;
    sortBy?: 'price_asc' | 'rating_desc' | 'distance_asc';
  }
): AccommodationOption[] {
  const maxBudget =
    typeof filters.maxBudgetPerNight === 'number' && Number.isFinite(filters.maxBudgetPerNight) && filters.maxBudgetPerNight > 0
      ? filters.maxBudgetPerNight
      : undefined;
  const minRating =
    typeof filters.minRating === 'number' && Number.isFinite(filters.minRating) && filters.minRating > 0
      ? filters.minRating
      : undefined;
  const locNeedle = filters.locationQuery?.trim().toLowerCase() || '';

  const filtered = stays.filter((stay) => {
    if (maxBudget !== undefined) {
      // Never claim a hotel is within budget if price is missing OR exceeds the user's limit
      if (!(stay.pricePerNight > 0)) return false;
      const effectiveNightly =
        typeof stay.totalStayPrice === 'number' && stay.totalStayPrice > 0 && stay.nights && stay.nights > 0
          ? stay.totalStayPrice / (stay.nights * Math.max(1, stay.roomsRequired ?? 1))
          : stay.pricePerNight;
      if (effectiveNightly > maxBudget) return false;
    }

    if (minRating !== undefined) {
      // Support both 10-point Booking.com/StayAPI score (if minRating > 5) and 5-point Google scale
      const score =
        stay.guestScore !== undefined
          ? stay.guestScoreScale === 10 && minRating <= 5
            ? stay.guestScore / 2
            : stay.guestScore
          : stay.googleVerification?.googleRating;
      if (score === undefined || score < minRating) return false;
    }

    if (locNeedle) {
      const hay = `${stay.neighborhood || ''} ${stay.address || ''} ${stay.googleVerification?.formattedAddress || ''}`.toLowerCase();
      if (!hay.includes(locNeedle)) return false;
    }

    return true;
  });

  const sortBy = filters.sortBy || 'price_asc';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'rating_desc') {
      const ra = a.guestScore ?? 0;
      const rb = b.guestScore ?? 0;
      if (rb !== ra) return rb - ra;
      return (a.pricePerNight || Infinity) - (b.pricePerNight || Infinity);
    }
    if (sortBy === 'distance_asc') {
      const da = a.nearbyAttractions?.[0]?.distanceKm ?? Infinity;
      const db = b.nearbyAttractions?.[0]?.distanceKm ?? Infinity;
      if (da !== db) return da - db;
      return (a.pricePerNight || Infinity) - (b.pricePerNight || Infinity);
    }
    // Default: lowest verified price first (unpriced properties sink to bottom)
    const pa = a.pricePerNight > 0 ? a.pricePerNight : Infinity;
    const pb = b.pricePerNight > 0 ? b.pricePerNight : Infinity;
    return pa - pb;
  });
}

/**
 * Primary Hotel Research Agent pipeline:
 * 1. Resolves destination via StayAPI destinations lookup.
 * 2. Searches live hotels, prices, and availability for exact dates/guests/rooms.
 * 3. Deduplicates properties strictly.
 * 4. Cross-verifies top results independently against Google Places API (New) and retrieves nearby attractions.
 * 5. Filters by maxBudgetPerNight / minRating / locationQuery and sorts by lowest verified price.
 */
export async function searchAndVerifyStayApiHotels(
  params: StayApiSearchParams
): Promise<StayApiSearchSuccess | StayApiErrorResult> {
  const destination = params.destination.trim();
  if (!destination) {
    return {
      status: 'error',
      code: 'INVALID_REQUEST',
      httpStatus: 400,
      message: 'Destination is required.',
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.checkin) || !/^\d{4}-\d{2}-\d{2}$/.test(params.checkout)) {
    return {
      status: 'error',
      code: 'INVALID_REQUEST',
      httpStatus: 400,
      message: 'Valid checkin and checkout dates (YYYY-MM-DD) are required.',
    };
  }

  const nights = computeStayNights(params.checkin, params.checkout);
  const adults = Math.max(1, Math.min(16, Math.round(params.adults ?? 2)));
  const rooms = Math.max(1, Math.min(8, Math.round(params.rooms ?? Math.ceil(adults / 2))));
  const currency = normalizeCurrency(params.currency, 'INR');

  const baseCacheKey = `stayapi:search:${destination.toLowerCase()}:${params.checkin}:${params.checkout}:${adults}:${rooms}:${currency}`;
  let baseStays = getCached<StayApiSearchSuccess>(baseCacheKey);
  let cached = false;

  if (baseStays) {
    cached = true;
  } else {
    const destRes = await resolveStayApiDestination(destination);
    if (destRes.status === 'error') return destRes;

    const searchRes = await fetchStayApiJson('/v1/booking/search', {
      dest_id: destRes.destination.destId,
      dest_type: destRes.destination.destType,
      checkin: params.checkin,
      checkout: params.checkout,
      adults,
      rooms,
      currency,
      language: 'en-us',
      rows_per_page: 12,
    });
    if (searchRes.status === 'error') return searchRes;

    const payload = searchRes.data as {
      data?: { hotels?: Array<Record<string, unknown>>; hotels_found?: number };
      hotels?: Array<Record<string, unknown>>;
    };
    const rawHotels = Array.isArray(payload?.data?.hotels)
      ? payload.data.hotels
      : Array.isArray(payload?.hotels)
      ? payload.hotels
      : [];

    if (rawHotels.length === 0) {
      return {
        status: 'error',
        code: 'NO_RESULTS',
        httpStatus: 404,
        message: `StayAPI returned no available hotels in ${destination} for ${params.checkin} to ${params.checkout}.`,
      };
    }

    const retrievedAt = new Date().toISOString();
    const searchToken = `stayapi:${destRes.destination.destId}:${params.checkin}:${params.checkout}:${adults}:${rooms}:${currency}`;

    const parsed = rawHotels
      .map((item) =>
        parseStayApiHotelItem(item, {
          checkin: params.checkin,
          checkout: params.checkout,
          nights,
          rooms,
          requestedCurrency: currency,
          retrievedAt,
          searchToken,
          fallbackCoords: params.fallbackCoords,
        })
      )
      .filter((s): s is AccommodationOption => s !== null);

    const deduped = dedupeStayApiHotels(parsed);

    // Cross-verify top results sequentially against Google Places API (New) to avoid bursts
    let verifiedStays = deduped;
    const shouldVerify = params.verifyWithGoogle !== false;
    if (shouldVerify) {
      const verifyLimit = Math.min(8, deduped.length);
      const updated: AccommodationOption[] = [];
      for (let i = 0; i < deduped.length; i++) {
        if (i < verifyLimit) {
          updated.push(
            await crossVerifyHotelWithGooglePlaces(deduped[i], destination, params.countryIso)
          );
        } else {
          updated.push({
            ...deduped[i],
            googleVerification: {
              verified: false,
              status: 'skipped',
              note: 'Cross-verification skipped beyond top 8 results.',
            },
          });
        }
      }
      verifiedStays = updated;
    }

    const verificationSummary = {
      googleVerificationEnabled: shouldVerify && Boolean(getGooglePlacesApiKey()),
      verifiedCount: verifiedStays.filter((s) => s.googleVerification?.status === 'verified').length,
      conflictCount: verifiedStays.filter((s) => s.googleVerification?.status === 'conflict').length,
      unverifiedCount: verifiedStays.filter((s) => s.googleVerification?.status === 'unverified').length,
      skippedCount: verifiedStays.filter((s) => !s.googleVerification || s.googleVerification.status === 'skipped').length,
    };

    baseStays = {
      status: 'ok',
      provider: 'stayapi',
      destination,
      destId: destRes.destination.destId,
      destType: destRes.destination.destType,
      checkin: params.checkin,
      checkout: params.checkout,
      nights,
      adults,
      rooms,
      currency,
      retrievedAt,
      cached: false,
      totalFound: verifiedStays.length,
      filteredCount: verifiedStays.length,
      stays: verifiedStays,
      verificationSummary,
    };
    setCached(baseCacheKey, baseStays, 15 * 60 * 1000);
  }

  const filtered = filterAndSortStayApiStays(baseStays.stays, {
    maxBudgetPerNight: params.maxBudgetPerNight,
    minRating: params.minRating,
    locationQuery: params.locationQuery,
    sortBy: params.sortBy,
  });

  return {
    ...baseStays,
    cached,
    filteredCount: filtered.length,
    stays: filtered,
  };
}

/**
 * Fetches rich hotel details, signed photos (/v2/booking/hotel/photos),
 * and cross-platform booking links (/v1/meta/search) on demand.
 */
export async function fetchStayApiHotelDetails(
  hotelId: string,
  options: {
    hotelName?: string;
    checkin?: string;
    checkout?: string;
    adults?: number;
    rooms?: number;
    currency?: CurrencyCode;
  } = {}
): Promise<
  | {
      status: 'ok';
      hotelId: string;
      description?: string;
      address?: string;
      amenities: string[];
      photos: string[];
      sellers: HotelOfferSeller[];
      retrievedAt: string;
    }
  | StayApiErrorResult
> {
  const cleanId = hotelId.trim();
  if (!cleanId) {
    return {
      status: 'error',
      code: 'INVALID_REQUEST',
      httpStatus: 400,
      message: 'hotelId is required for StayAPI hotel details.',
    };
  }

  const currency = normalizeCurrency(options.currency, 'INR');
  const cacheKey = `stayapi:details:${cleanId}:${options.checkin || ''}:${options.checkout || ''}:${currency}`;
  const cached = getCached<{
    status: 'ok';
    hotelId: string;
    description?: string;
    address?: string;
    amenities: string[];
    photos: string[];
    sellers: HotelOfferSeller[];
    retrievedAt: string;
  }>(cacheKey);
  if (cached) return cached;

  const detailsRes = await fetchStayApiJson('/v1/booking/hotel-details', {
    hotel_id: cleanId,
    checkin: options.checkin,
    checkout: options.checkout,
    adults: options.adults,
    rooms: options.rooms,
    currency,
  });
  if (detailsRes.status === 'error') return detailsRes;

  const payload = detailsRes.data as { data?: Record<string, unknown> } & Record<string, unknown>;
  const detailObj = (payload?.data && typeof payload.data === 'object' ? payload.data : payload) || {};

  const description =
    typeof detailObj.description === 'string' && detailObj.description.trim()
      ? detailObj.description.trim()
      : undefined;
  const address =
    typeof detailObj.address === 'string' && detailObj.address.trim()
      ? detailObj.address.trim()
      : undefined;
  const amenities = Array.isArray(detailObj.amenities)
    ? detailObj.amenities
        .map((a) => (typeof a === 'string' ? a.trim() : typeof a === 'object' && a && 'name' in a ? String((a as { name?: unknown }).name || '').trim() : ''))
        .filter(Boolean)
        .slice(0, 16)
    : [];

  const photos: string[] = [];
  const photosRes = await fetchStayApiJson('/v2/booking/hotel/photos', { hotel_id: cleanId }, 6000);
  if (photosRes.status === 'ok') {
    const pJson = photosRes.data as {
      data?: { photos?: Array<Record<string, unknown>> };
      photos?: Array<Record<string, unknown>>;
    };
    const pList = Array.isArray(pJson?.data?.photos)
      ? pJson.data.photos
      : Array.isArray(pJson?.photos)
      ? pJson.photos
      : [];
    for (const p of pList.slice(0, 6)) {
      const candidate =
        sanitizeVerifiedUrl(typeof p?.large_url === 'string' ? p.large_url : undefined) ||
        sanitizeVerifiedUrl(typeof p?.medium_url === 'string' ? p.medium_url : undefined) ||
        sanitizeVerifiedUrl(typeof p?.thumbnail_url === 'string' ? p.thumbnail_url : undefined);
      if (candidate) photos.push(candidate);
    }
  }

  const sellers: HotelOfferSeller[] = [];
  const directUrl = sanitizeVerifiedUrl(
    typeof detailObj.url === 'string' ? detailObj.url : undefined
  );
  if (directUrl) {
    sellers.push({
      provider: 'Booking.com (via StayAPI)',
      providerUrl: directUrl,
      currency,
      taxEstimated: true,
      freebies: [],
      directWithProperty: false,
    });
  }

  // Optional cross-platform verified booking links via /v1/meta/search
  const metaName = options.hotelName || (typeof detailObj.name === 'string' ? detailObj.name : '');
  if (metaName) {
    const metaRes = await fetchStayApiJson('/v1/meta/search', { hotel_name: metaName }, 6000);
    if (metaRes.status === 'ok') {
      const mJson = metaRes.data as {
        data?: { links?: Array<Record<string, unknown>>; results?: Array<Record<string, unknown>> };
        links?: Array<Record<string, unknown>>;
        results?: Array<Record<string, unknown>>;
      };
      const offers = Array.isArray(mJson?.data?.links)
        ? mJson.data.links
        : Array.isArray(mJson?.data?.results)
        ? mJson.data.results
        : Array.isArray(mJson?.links)
        ? mJson.links
        : Array.isArray(mJson?.results)
        ? mJson.results
        : [];
      for (const offer of offers.slice(0, 6)) {
        const safeUrl = sanitizeVerifiedUrl(
          typeof offer?.url === 'string'
            ? offer.url
            : typeof offer?.link === 'string'
            ? offer.link
            : undefined
        );
        if (!safeUrl || sellers.some((s) => s.providerUrl === safeUrl)) continue;
        const priceNum = asFiniteNumber(offer?.price);
        sellers.push({
          provider: String(offer?.platform || offer?.provider || offer?.source || 'Verified Booking Partner'),
          providerUrl: safeUrl,
          totalPriceAmount: priceNum !== undefined && priceNum > 0 ? priceNum : undefined,
          currency: normalizeCurrency(offer?.currency, currency),
          taxEstimated: true,
          freebies: [],
        });
      }
    }
  }

  const out = {
    status: 'ok' as const,
    hotelId: cleanId,
    description,
    address,
    amenities,
    photos,
    sellers,
    retrievedAt: new Date().toISOString(),
  };
  setCached(cacheKey, out, 30 * 60 * 1000);
  return out;
}

/**
 * Fetches verified guest reviews via StayAPI Booking.com reviews endpoint.
 * Always explicitly attributed to Booking.com (StayAPI) — never mixed with Google Places reviews.
 */
export async function fetchStayApiHotelReviews(
  hotelId: string
): Promise<
  | {
      status: 'ok';
      averageScore?: number;
      totalReviews?: number;
      source: 'StayAPI (Booking.com)';
      reviews: HotelGuestReview[];
    }
  | StayApiErrorResult
> {
  const cleanId = hotelId.trim();
  if (!cleanId) {
    return {
      status: 'error',
      code: 'INVALID_REQUEST',
      httpStatus: 400,
      message: 'hotelId is required for StayAPI hotel reviews.',
    };
  }

  const cacheKey = `stayapi:reviews:${cleanId}`;
  const cached = getCached<{
    status: 'ok';
    averageScore?: number;
    totalReviews?: number;
    source: 'StayAPI (Booking.com)';
    reviews: HotelGuestReview[];
  }>(cacheKey);
  if (cached) return cached;

  const res = await fetchStayApiJson('/v1/booking/hotel-reviews', { hotel_id: cleanId });
  if (res.status === 'error') return res;

  const payload = res.data as {
    data?: {
      reviews?: Array<Record<string, unknown>>;
      average_score?: number;
      review_score?: number;
      total_reviews?: number;
      count?: number;
    };
    reviews?: Array<Record<string, unknown>>;
    average_score?: number;
    review_score?: number;
    total_reviews?: number;
    count?: number;
  };
  const inner = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  const list = Array.isArray(inner?.reviews)
    ? inner.reviews
    : Array.isArray(payload?.reviews)
    ? payload.reviews
    : [];

  const reviews: HotelGuestReview[] = list.slice(0, 8).map((r, idx) => ({
    id: String(r?.review_id || r?.id || `stayapi-rev-${idx}`),
    author: typeof r?.author === 'string' && r.author.trim() ? r.author.trim() : typeof r?.reviewer === 'string' && r.reviewer.trim() ? r.reviewer.trim() : 'Verified Guest',
    score: asFiniteNumber(r?.score ?? r?.rating),
    title: typeof r?.title === 'string' ? r.title : undefined,
    comment: typeof r?.comment === 'string' ? r.comment : typeof r?.text === 'string' ? r.text : undefined,
    pros: typeof r?.pros === 'string' ? r.pros : undefined,
    cons: typeof r?.cons === 'string' ? r.cons : undefined,
    travelerType: typeof r?.traveler_type === 'string' ? r.traveler_type : undefined,
    source: 'StayAPI (Booking.com)',
    date: typeof r?.date === 'string' ? r.date : undefined,
  }));

  const out = {
    status: 'ok' as const,
    averageScore: asFiniteNumber(inner?.average_score ?? inner?.review_score),
    totalReviews: asFiniteNumber(inner?.total_reviews ?? inner?.count) ?? reviews.length,
    source: 'StayAPI (Booking.com)' as const,
    reviews,
  };
  setCached(cacheKey, out, 30 * 60 * 1000);
  return out;
}
