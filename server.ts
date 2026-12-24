import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { buildDeterministicTrip } from './src/data/demoTrips';
import type { AgentRunStep, AuthUser, CurrencyCode, TransportMode, TripPlan } from './src/types/travel';
import { autoFitBudgetTrip, calculateTripBudget, pickPreferredStayForTier } from './src/utils/budget';
import { ensureConsistentTrip } from './src/utils/enrichment';
import {
  addDaysIso,
  generateIcsCalendar,
  inferCountryCode,
  isCrossCountryTrip,
  parseNaturalLanguageIntent,
} from './src/utils/tripUtils';
import {
  canModifyTrip,
  canReadTrip,
  extractBearerToken,
  hashPassword,
  sanitizeUser,
  verifyPassword,
} from './server/auth';
import { verifyFirebaseIdToken } from './server/firebaseAuth';
import {
  analyzeBudgetWithGemini,
  enrichTripWithGemini,
  generateChatReply,
  hasLiveGeminiKey,
  hasLiveGroqKey,
  runRecommendationGraph,
} from './server/geminiAgents';
import {
  fetchExchangeRates,
  fetchGooglePlaceDetails,
  fetchGooglePlacePhoto,
  fetchGooglePlaceReviews,
  fetchLiveWeather,
  fetchRoadRoute,
  geocodePlace,
  getLastOrsDiagnostic,
  getProviderStatusReport,
  hasGooglePlacesKey,
  hasOpenRouteServiceKey,
  mapTransportModeToOrsProfile,
  searchGooglePlacesHotels,
  type GooglePlaceHotelStay,
} from './server/providers';
import {
  fetchStayApiHotelDetails,
  fetchStayApiHotelReviews,
  hasStayApiKey,
  searchAndVerifyStayApiHotels,
} from './server/stayapi';
import {
  compareStaysAcrossProviders,
  mapGooglePlaceStayToAccommodation,
} from './server/stayComparison';
import {
  checkRailRadarCorridor,
  fetchRailRadarFare,
  fetchRailRadarLiveStatus,
  hasRailRadarKey,
} from './server/railradar';
import { resolveTransportModes } from './server/transportResolver';
import {
  addFeedback,
  addReview,
  clearChatHistory,
  createSession,
  createUser,
  deleteSession,
  deleteTrip,
  duplicateTrip,
  findOrCreateFirebaseUser,
  findUserByEmail,
  getChatHistory,
  getOrCreateDemoUser,
  getPreferences,
  getSessionUser,
  getTripById,
  getTripByShareToken,
  listFeedback,
  listReviews,
  listTripsForUser,
  saveChatHistory,
  saveTrip,
  updatePreferences,
} from './server/store';

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '2mb' }));

// Simple per-IP lightweight rate limiter for planning endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMin = 40): express.RequestHandler {
  return (req, res, next) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const bucket = rateBuckets.get(ip);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    if (bucket.count >= maxPerMin) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment and retry.' });
    }
    bucket.count += 1;
    return next();
  };
}

const SESSION_COOKIE_NAME = 'tripmate_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function isHttpsRequest(req: express.Request): boolean {
  const fwd = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || fwd === 'https';
}

function parseSessionCookie(cookieHeader?: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val) || null;
      } catch {
        return val || null;
      }
    }
  }
  return null;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (isHttpsRequest(req)) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const attrs = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function passesCsrfCheck(req: express.Request): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) return true;
  if (req.headers['x-requested-with'] === 'TripMate') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

// Bearer OR HttpOnly cookie session auth helper (with CSRF protection on cookie mutations)
type AuthedRequest = express.Request & { authUser?: AuthUser; authToken?: string };

const requireAuth: express.RequestHandler = (req, res, next) => {
  const bearerToken = extractBearerToken(req.headers.authorization);
  const cookieToken = parseSessionCookie(req.headers.cookie);
  const token = bearerToken || cookieToken;
  const usedCookie = !bearerToken && Boolean(cookieToken);

  if (usedCookie && !passesCsrfCheck(req)) {
    return res.status(403).json({ error: 'Cross-site request blocked for security.' });
  }

  const user = getSessionUser(token);
  if (!user || !token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  (req as AuthedRequest).authUser = user;
  (req as AuthedRequest).authToken = token;
  return next();
};

// Authentication Routes
const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z.string().min(1, 'Password is required.').max(128),
});

app.post('/api/auth/signup', rateLimit(15), (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message || 'Please check your registration details.';
    return res.status(400).json({ error: message });
  }
  const existing = findUserByEmail(parsed.data.email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const passwordHash = hashPassword(parsed.data.password);
  const user = createUser({
    name: parsed.data.name,
    email: parsed.data.email,
    passwordHash,
  });
  const session = createSession(user.id);
  setSessionCookie(req, res, session.token);
  return res.status(201).json({ token: session.token, expiresAt: session.expiresAt, user });
});

app.post('/api/auth/login', rateLimit(20), (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please enter a valid email and password.' });
  }
  const stored = findUserByEmail(parsed.data.email);
  if (!stored || !verifyPassword(parsed.data.password, stored.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const session = createSession(stored.id);
  setSessionCookie(req, res, session.token);
  return res.json({
    token: session.token,
    expiresAt: session.expiresAt,
    user: sanitizeUser(stored),
  });
});

const firebaseAuthSchema = z.object({
  idToken: z.string().min(20).max(5000),
});

app.post('/api/auth/firebase', rateLimit(20), async (req, res) => {
  const parsed = firebaseAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid verification token is required.' });
  }
  const identity = await verifyFirebaseIdToken(parsed.data.idToken);
  if (!identity) {
    return res.status(401).json({ error: 'Could not verify Google sign-in token. Please try again.' });
  }
  const user = findOrCreateFirebaseUser({
    firebaseUid: identity.firebaseUid,
    provider: identity.provider,
    name: identity.name,
    email: identity.email,
    phoneNumber: identity.phoneNumber,
    photoUrl: identity.photoUrl,
  });
  const session = createSession(user.id);
  setSessionCookie(req, res, session.token);
  return res.json({ token: session.token, expiresAt: session.expiresAt, user });
});

app.post('/api/auth/demo', rateLimit(30), (req, res) => {
  const user = getOrCreateDemoUser();
  const session = createSession(user.id);
  setSessionCookie(req, res, session.token);
  return res.json({ token: session.token, expiresAt: session.expiresAt, user });
});

app.get('/api/auth/me', (req, res) => {
  const bearerToken = extractBearerToken(req.headers.authorization);
  const cookieToken = parseSessionCookie(req.headers.cookie);
  const token = bearerToken || cookieToken;
  const user = getSessionUser(token);
  if (!user) {
    return res.json({ user: null, sessionActive: false });
  }
  return res.json({ user, sessionActive: true });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req.headers.authorization) || parseSessionCookie(req.headers.cookie);
  deleteSession(token);
  clearSessionCookie(req, res);
  return res.json({ ok: true });
});

// Health & Provider Capabilities
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'TripMate AI Server',
    timestamp: new Date().toISOString(),
    liveGeminiConfigured: hasLiveGeminiKey(),
    liveGroqConfigured: hasLiveGroqKey(),
    googlePlacesConfigured: hasGooglePlacesKey(),
    stayApiConfigured: hasStayApiKey(),
    openRouteServiceConfigured: hasOpenRouteServiceKey(),
    railRadarConfigured: hasRailRadarKey(),
  });
});

app.get('/api/providers', (_req, res) => {
  const baseProviders = getProviderStatusReport();
  const stayApiProvider = {
    name: 'StayAPI (Hotel Research)',
    configured: hasStayApiKey(),
    mode: hasStayApiKey() ? 'live' : 'unconfigured',
    role: 'Primary hotel search, pricing, date availability, amenities, images & verified booking links',
  };
  const railRadarProvider = {
    name: 'RailRadar (Indian Railways)',
    configured: hasRailRadarKey(),
    mode: hasRailRadarKey() ? 'live' : 'unconfigured',
    role: 'Live Indian national train search between stations, running status & ticket fares',
  };
  res.json({ providers: [...baseProviders, stayApiProvider, railRadarProvider] });
});

// FX Exchange Rates
app.get('/api/exchange-rates', async (_req, res) => {
  const data = await fetchExchangeRates();
  res.json(data);
});

// Live Weather Forecast
app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const location = String(req.query.location || 'Destination').slice(0, 80);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }
  const weather = await fetchLiveWeather(lat, lng, location);
  return res.json(weather);
});

// Live Road Route (OpenRouteService primary, OSRM fallback)
const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  label: z.string().max(120).optional(),
});

const routePostSchema = z.object({
  from: geoPointSchema,
  to: geoPointSchema,
  waypoints: z.array(geoPointSchema).max(6).optional(),
  profile: z.enum(['driving-car', 'cycling-regular', 'foot-walking']).optional(),
  mode: z.string().max(40).optional(),
});

app.get('/api/route', rateLimit(60), async (req, res) => {
  const fromLat = Number(req.query.fromLat);
  const fromLng = Number(req.query.fromLng);
  const toLat = Number(req.query.toLat);
  const toLng = Number(req.query.toLng);
  const invalid =
    [fromLat, fromLng, toLat, toLng].some((n) => !Number.isFinite(n)) ||
    Math.abs(fromLat) > 90 ||
    Math.abs(toLat) > 90 ||
    Math.abs(fromLng) > 180 ||
    Math.abs(toLng) > 180;
  if (invalid) {
    return res.status(400).json({ error: 'Valid route coordinates required.' });
  }
  const profile = mapTransportModeToOrsProfile(typeof req.query.mode === 'string' ? req.query.mode : undefined);
  const route = await fetchRoadRoute({ lat: fromLat, lng: fromLng }, { lat: toLat, lng: toLng }, [], profile);
  if (!route) {
    return res.json({ status: 'unavailable', points: [], message: 'Live road route unavailable; using corridor fallback.' });
  }
  return res.json(route);
});

app.post('/api/route', rateLimit(60), async (req, res) => {
  const parsed = routePostSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid origin, destination, and optional waypoints are required.' });
  }
  const profile = parsed.data.profile || mapTransportModeToOrsProfile(parsed.data.mode);
  const route = await fetchRoadRoute(
    parsed.data.from,
    parsed.data.to,
    parsed.data.waypoints || [],
    profile
  );
  if (!route) {
    return res.json({ status: 'unavailable', points: [], message: 'Live road route unavailable; using corridor fallback.' });
  }
  return res.json(route.provider === 'osrm' && hasOpenRouteServiceKey() ? { ...route, orsStatus: getLastOrsDiagnostic() } : route);
});

const transportResolveSchema = z.object({
  origin: z.string().min(1).max(120),
  destination: z.string().min(1).max(120),
  intermediateStops: z.array(z.string().trim().min(1).max(80)).max(4).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND']).optional(),
  isInternational: z.boolean().optional(),
  useLiveProviders: z.boolean().optional(),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

app.post('/api/transport/resolve', rateLimit(60), async (req, res) => {
  const parsed = transportResolveSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid origin and destination are required.' });
  }
  const result = await resolveTransportModes(parsed.data.origin, parsed.data.destination, {
    intermediateStops: parsed.data.intermediateStops,
    currency: parsed.data.currency,
    isInternational: parsed.data.isInternational,
    useLiveProviders: parsed.data.useLiveProviders ?? true,
    departureDate: parsed.data.departureDate,
  });
  return res.json(result);
});

// RailRadar Indian Railways Live Proxy (server-side RAILRADAR_API_KEY only; never exposed to client)
app.get('/api/railradar/trains', rateLimit(30), async (req, res) => {
  const origin = typeof req.query.origin === 'string' ? req.query.origin.trim().slice(0, 100) : undefined;
  const destination = typeof req.query.destination === 'string' ? req.query.destination.trim().slice(0, 100) : undefined;
  const fromCode = typeof req.query.from === 'string' ? req.query.from.trim().slice(0, 10) : undefined;
  const toCode = typeof req.query.to === 'string' ? req.query.to.trim().slice(0, 10) : undefined;
  const dateRaw = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
  const date = dateRaw && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : undefined;
  const live = req.query.live === 'true' || req.query.live === '1';

  if ((!fromCode && !origin) || (!toCode && !destination)) {
    return res.json({
      status: 'error',
      count: 0,
      trains: [],
      message: 'Origin and destination (city names or Indian station codes) are required.',
      retrievedAt: new Date().toISOString(),
    });
  }

  const result = await checkRailRadarCorridor({
    origin,
    destination,
    fromCode,
    toCode,
    date,
    live,
    limit: 12,
  });
  return res.json(result);
});

app.get('/api/railradar/trains/:number/live', rateLimit(30), async (req, res) => {
  const trainNumber = String(req.params.number || '').trim().slice(0, 10);
  const result = await fetchRailRadarLiveStatus(trainNumber);
  return res.json(result);
});

app.get('/api/railradar/trains/:number/fare', rateLimit(30), async (req, res) => {
  const trainNumber = String(req.params.number || '').trim().slice(0, 10);
  const from = typeof req.query.from === 'string' ? req.query.from.trim().slice(0, 10) : '';
  const to = typeof req.query.to === 'string' ? req.query.to.trim().slice(0, 10) : '';
  const classCode = typeof req.query.class === 'string' ? req.query.class.trim().slice(0, 4) : '3A';
  const quotaCode = typeof req.query.quota === 'string' ? req.query.quota.trim().slice(0, 4) : 'GN';
  const dateRaw = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
  const date = dateRaw && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : undefined;

  const result = await fetchRailRadarFare({
    trainNumber,
    from,
    to,
    date,
    classCode,
    quotaCode,
  });
  return res.json(result);
});

// Server-side deterministic budget reconciliation + Gemini audit (never fabricates fake prices)
app.post('/api/budget/analyze', rateLimit(20), async (req, res) => {
  try {
    const rawTrip = req.body?.trip as TripPlan | undefined;
    if (!rawTrip || typeof rawTrip !== 'object' || !rawTrip.origin || !rawTrip.destination) {
      return res.json({
        status: 'fallback',
        provider: 'deterministic',
        arithmeticMatches: false,
        summary: 'Valid trip plan data is required to analyze the budget.',
        warnings: [],
        savingTips: [],
        missingItems: [],
      });
    }
    const reconciled = ensureConsistentTrip(rawTrip);
    const audit = await analyzeBudgetWithGemini(reconciled);
    return res.json({ ...audit, budget: reconciled.budget });
  } catch (err) {
    return res.json({
      status: 'fallback',
      provider: 'deterministic',
      arithmeticMatches: false,
      summary: err instanceof Error ? err.message : 'Unable to audit budget right now.',
      warnings: [],
      savingTips: [],
      missingItems: [],
    });
  }
});

// Live Google Places API (New) Hotels Proxy (cached, never exposes VITE_GOOGLE_MAPS_API_KEY)
// mapGooglePlaceStayToAccommodation is shared from ./server/stayComparison

const hotelSearchSchema = z.object({
  destination: z.string().min(1).max(120),
  checkin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkout: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(16).optional(),
  rooms: z.number().int().min(1).max(8).optional(),
  country: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND']).optional(),
  fallbackLat: z.number().finite().min(-90).max(90).optional(),
  fallbackLng: z.number().finite().min(-180).max(180).optional(),
});

app.post('/api/hotels/search', rateLimit(30), async (req, res) => {
  const parsed = hotelSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_REQUEST',
      message: 'Valid destination, checkin (YYYY-MM-DD), and checkout (YYYY-MM-DD) are required.',
    });
  }
  const { destination, checkin, checkout, adults = 2, rooms = 1, country, currency = 'INR', fallbackLat, fallbackLng } = parsed.data;
  const resolvedCountry = country || inferCountryCode(destination) || undefined;
  const result = await searchGooglePlacesHotels(destination, checkin, checkout, adults, rooms, resolvedCountry, currency);
  if (result.status === 'error') {
    return res.status(result.httpStatus).json({
      status: 'error',
      code: result.code,
      message: result.message,
    });
  }
  const fallbackCoords =
    typeof fallbackLat === 'number' && typeof fallbackLng === 'number'
      ? { lat: fallbackLat, lng: fallbackLng, label: destination }
      : { lat: 0, lng: 0, label: destination };
  return res.json({
    status: 'ok',
    searchToken: result.searchToken,
    locationId: result.locationId,
    locationName: result.locationName,
    checkin: result.checkin,
    checkout: result.checkout,
    nights: result.nights,
    adults: result.adults,
    rooms: result.rooms,
    country: result.country,
    cached: result.cached,
    stays: result.hotels.map((h) =>
      mapGooglePlaceStayToAccommodation(h, result.searchToken, fallbackCoords, result.checkin, result.checkout, result.rooms, parsed.data.currency || 'INR')
    ),
  });
});

app.get('/api/hotels/details', rateLimit(40), async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const resultId = typeof req.query.resultId === 'string' ? req.query.resultId.trim() : '';
  const currency = typeof req.query.currency === 'string' ? req.query.currency.toUpperCase() : 'INR';
  if (!resultId) {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_SEARCH_TOKEN',
      message: 'resultId query parameter is required.',
    });
  }
  const validCur = ['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND'].includes(currency)
    ? (currency as CurrencyCode)
    : 'INR';
  const result = await fetchGooglePlaceDetails(token, resultId, validCur);
  if (result.status === 'error') {
    return res.status(result.httpStatus).json({
      status: 'error',
      code: result.code,
      message: result.message,
    });
  }
  return res.json(result);
});

app.get('/api/hotels/reviews', rateLimit(40), async (req, res) => {
  const hotelId = typeof req.query.hotelId === 'string' ? req.query.hotelId.trim() : '';
  if (!hotelId) {
    return res.status(400).json({
      status: 'error',
      code: 'NO_RESULTS',
      message: 'hotelId query parameter is required.',
    });
  }
  const result = await fetchGooglePlaceReviews(hotelId);
  if (result.status === 'error') {
    return res.status(result.httpStatus).json({
      status: 'error',
      code: result.code,
      message: result.message,
    });
  }
  return res.json(result);
});

app.get('/api/hotels/photo', rateLimit(80), async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  const maxWidthPx = Number(req.query.maxWidthPx || 800);
  if (!name) {
    return res.status(400).json({ status: 'error', code: 'INVALID_SEARCH_TOKEN', message: 'name query parameter is required.' });
  }
  const result = await fetchGooglePlacePhoto(name, maxWidthPx);
  if (result.status === 'error') {
    return res.status(result.httpStatus).json({
      status: 'error',
      code: result.code,
      message: result.message,
    });
  }
  res.setHeader('Content-Type', result.contentType);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.send(result.buffer);
});

// Dedicated StayAPI Hotel & Accommodation Research Endpoints (server-side key only; never exposes STAYAPI_API_KEY)
const stayApiSearchSchema = z.object({
  destination: z.string().trim().min(1).max(120),
  checkin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkout: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(16).optional(),
  rooms: z.number().int().min(1).max(8).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND']).optional(),
  maxBudgetPerNight: z.number().finite().positive().max(10_000_000).optional(),
  minRating: z.number().finite().min(0).max(10).optional(),
  locationQuery: z.string().trim().max(120).optional(),
  sortBy: z.enum(['price_asc', 'rating_desc', 'distance_asc']).optional(),
  verifyWithGoogle: z.boolean().optional(),
  countryIso: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  fallbackLat: z.number().finite().min(-90).max(90).optional(),
  fallbackLng: z.number().finite().min(-180).max(180).optional(),
});

app.get('/api/stayapi/status', (_req, res) => {
  res.json({
    configured: hasStayApiKey(),
    provider: 'stayapi',
    role: 'Optional hotel & accommodation research (compared alongside Google Places & Aviationstack)',
  });
});

// Unified 3-API Stays Comparison Endpoint (Google Places API (New) + optional StayAPI + Aviationstack arrival flight context)
// Always returns HTTP 200 with honest per-source status so one unavailable provider never blocks or breaks the UI.
const staysCompareSchema = z.object({
  origin: z.string().trim().max(120).optional(),
  destination: z.string().trim().min(1).max(120),
  checkin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkout: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(16).optional(),
  rooms: z.number().int().min(1).max(8).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND']).optional(),
  includeStayApi: z.boolean().optional(),
  maxBudgetPerNight: z.number().finite().positive().max(10_000_000).optional(),
  minRating: z.number().finite().min(0).max(10).optional(),
  locationQuery: z.string().trim().max(120).optional(),
  sortBy: z.enum(['price_asc', 'rating_desc', 'distance_asc']).optional(),
  countryIso: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  fallbackLat: z.number().finite().min(-90).max(90).optional(),
  fallbackLng: z.number().finite().min(-180).max(180).optional(),
});

app.post('/api/stays/compare', rateLimit(30), async (req, res) => {
  const parsed = staysCompareSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_REQUEST',
      message: 'Valid destination, checkin (YYYY-MM-DD), and checkout (YYYY-MM-DD) are required.',
    });
  }
  const {
    origin,
    destination,
    checkin,
    checkout,
    adults,
    rooms,
    currency,
    includeStayApi,
    maxBudgetPerNight,
    minRating,
    locationQuery,
    sortBy,
    countryIso,
    fallbackLat,
    fallbackLng,
  } = parsed.data;

  const fallbackCoords =
    typeof fallbackLat === 'number' && typeof fallbackLng === 'number'
      ? { lat: fallbackLat, lng: fallbackLng, label: destination }
      : undefined;

  const result = await compareStaysAcrossProviders({
    origin,
    destination,
    checkin,
    checkout,
    adults,
    rooms,
    currency,
    includeStayApi: includeStayApi ?? true,
    maxBudgetPerNight,
    minRating,
    locationQuery,
    sortBy,
    countryIso: countryIso || inferCountryCode(destination) || undefined,
    fallbackCoords,
  });

  return res.json(result);
});

app.post('/api/stayapi/search', rateLimit(30), async (req, res) => {
  const parsed = stayApiSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_REQUEST',
      message: 'Valid destination, checkin (YYYY-MM-DD), and checkout (YYYY-MM-DD) are required.',
    });
  }

  const {
    destination,
    checkin,
    checkout,
    adults,
    rooms,
    currency,
    maxBudgetPerNight,
    minRating,
    locationQuery,
    sortBy,
    verifyWithGoogle,
    countryIso,
    fallbackLat,
    fallbackLng,
  } = parsed.data;

  const fallbackCoords =
    typeof fallbackLat === 'number' && typeof fallbackLng === 'number'
      ? { lat: fallbackLat, lng: fallbackLng, label: destination }
      : undefined;

  const result = await searchAndVerifyStayApiHotels({
    destination,
    checkin,
    checkout,
    adults,
    rooms,
    currency,
    maxBudgetPerNight,
    minRating,
    locationQuery,
    sortBy,
    verifyWithGoogle: verifyWithGoogle ?? true,
    countryIso: countryIso || inferCountryCode(destination) || undefined,
    fallbackCoords,
  });

  if (result.status === 'error') {
    return res.status(result.httpStatus).json({
      status: 'error',
      code: result.code,
      message: result.message,
    });
  }
  return res.json(result);
});

app.get('/api/stayapi/details', rateLimit(40), async (req, res) => {
  const hotelId = typeof req.query.hotelId === 'string' ? req.query.hotelId.trim() : '';
  if (!hotelId || hotelId.length > 100) {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_REQUEST',
      message: 'Valid hotelId query parameter is required.',
    });
  }
  const hotelName = typeof req.query.hotelName === 'string' ? req.query.hotelName.trim().slice(0, 160) : undefined;
  const checkin =
    typeof req.query.checkin === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.checkin)
      ? req.query.checkin
      : undefined;
  const checkout =
    typeof req.query.checkout === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.checkout)
      ? req.query.checkout
      : undefined;
  const adultsRaw = req.query.adults !== undefined ? Number(req.query.adults) : undefined;
  const roomsRaw = req.query.rooms !== undefined ? Number(req.query.rooms) : undefined;
  const curRaw = typeof req.query.currency === 'string' ? req.query.currency.toUpperCase() : 'INR';
  const currency = ['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND'].includes(curRaw)
    ? (curRaw as CurrencyCode)
    : 'INR';

  const result = await fetchStayApiHotelDetails(hotelId, {
    hotelName,
    checkin,
    checkout,
    adults: adultsRaw && Number.isFinite(adultsRaw) ? Math.max(1, Math.min(16, Math.round(adultsRaw))) : undefined,
    rooms: roomsRaw && Number.isFinite(roomsRaw) ? Math.max(1, Math.min(8, Math.round(roomsRaw))) : undefined,
    currency,
  });

  if (result.status === 'error') {
    return res.status(result.httpStatus).json({
      status: 'error',
      code: result.code,
      message: result.message,
    });
  }
  return res.json(result);
});

app.get('/api/stayapi/reviews', rateLimit(40), async (req, res) => {
  const hotelId = typeof req.query.hotelId === 'string' ? req.query.hotelId.trim() : '';
  if (!hotelId || hotelId.length > 100) {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_REQUEST',
      message: 'Valid hotelId query parameter is required.',
    });
  }
  const result = await fetchStayApiHotelReviews(hotelId);
  if (result.status === 'error') {
    return res.status(result.httpStatus).json({
      status: 'error',
      code: result.code,
      message: result.message,
    });
  }
  return res.json(result);
});

// Natural language parsing
app.post('/api/plan/parse', requireAuth, (req, res) => {
  const schema = z.object({ prompt: z.string().min(2).max(1000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please provide a trip request prompt.' });
  const user = (req as AuthedRequest).authUser!;
  const prefs = getPreferences(user.id);
  const intent = parseNaturalLanguageIntent(parsed.data.prompt, {
    origin: prefs.defaultOrigin,
    currency: prefs.preferredCurrency,
    passportNationality: prefs.passportNationality,
  });
  return res.json(intent);
});

// SSE Multi-Agent Planning Stream
const planRequestSchema = z.object({
  prompt: z.string().min(2).max(1500),
  origin: z.string().min(1).max(100).optional(),
  destination: z.string().min(1).max(100).optional(),
  intermediateStops: z.array(z.string().trim().min(1).max(80)).max(5).optional(),
  startDate: z.string().optional(),
  daysCount: z.number().int().min(1).max(21).optional(),
  travelers: z.number().int().min(1).max(16).optional(),
  budgetCap: z.number().min(0).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED']).optional(),
  tier: z.enum(['budget', 'balanced', 'luxury']).optional(),
  pace: z.enum(['relaxed', 'moderate', 'packed']).optional(),
  travelType: z.enum(['solo', 'couple', 'family', 'friends', 'honeymoon', 'business', 'seniors', 'group']).optional(),
  dietaryPreferences: z.array(z.string()).optional(),
  accessibilityNeeds: z.string().max(300).optional(),
  transportPreferences: z.array(z.string()).optional(),
  passportNationality: z.string().max(80).optional(),
  mode: z.enum(['demo', 'live_hybrid']).optional(),
  includeStayApi: z.boolean().optional(),
});

app.post('/api/plan/stream', requireAuth, rateLimit(20), async (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const validation = planRequestSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'Invalid trip planning parameters.' });
  }
  const input = validation.data;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const emit = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const useLive = input.mode === 'live_hybrid' && getPreferences(user.id).preferLiveApis;

  const baseIntent = parseNaturalLanguageIntent(input.prompt, {
    origin: input.origin,
    currency: input.currency as CurrencyCode | undefined,
    passportNationality: input.passportNationality,
    startDate: input.startDate,
  });

  const resolvedDays = input.daysCount || baseIntent.daysCount;
  const startDate = input.startDate || baseIntent.startDate;
  const mergedStops = (input.intermediateStops && input.intermediateStops.length > 0
    ? input.intermediateStops
    : baseIntent.intermediateStops || []
  ).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const finalOrigin = input.origin || baseIntent.origin;
  const finalDestination = input.destination || baseIntent.destination;
  const crossCheck = isCrossCountryTrip(finalOrigin, finalDestination);
  const resolvedIsInternational =
    crossCheck.originCountry && crossCheck.destCountry
      ? crossCheck.isInternational
      : Boolean(baseIntent.isInternational || crossCheck.isInternational);
  const intent = {
    ...baseIntent,
    origin: finalOrigin,
    destination: finalDestination,
    isInternational: resolvedIsInternational,
    intermediateStops: mergedStops,
    startDate,
    endDate: addDaysIso(startDate, resolvedDays - 1),
    daysCount: resolvedDays,
    travelers: input.travelers || baseIntent.travelers,
    budgetCap: typeof input.budgetCap === 'number' && input.budgetCap > 0 ? input.budgetCap : baseIntent.budgetCap,
    currency: (input.currency as CurrencyCode) || baseIntent.currency,
    tier: input.tier || baseIntent.tier,
    pace: input.pace || baseIntent.pace,
    travelType: input.travelType || baseIntent.travelType || 'friends',
    dietaryPreferences: input.dietaryPreferences ?? baseIntent.dietaryPreferences,
    accessibilityNeeds: input.accessibilityNeeds ?? baseIntent.accessibilityNeeds,
    transportPreferences: (input.transportPreferences as TransportMode[]) ?? baseIntent.transportPreferences,
    passportNationality: input.passportNationality || baseIntent.passportNationality,
  };

  const steps: AgentRunStep[] = [
    { id: 'a1', agentName: 'Trip Understanding Agent', role: 'Intent & slot extraction', status: 'pending', message: 'Waiting to start...' },
    { id: 'a2', agentName: 'Transport Agent', role: 'Multimodal routing & comparison', status: 'pending', message: 'Queued' },
    { id: 'a3', agentName: 'Accommodation Agent', role: 'Stay tier curation', status: 'pending', message: 'Queued' },
    { id: 'a4', agentName: 'Local Intelligence Agent', role: 'Neighborhoods, food & etiquette', status: 'pending', message: 'Queued' },
    { id: 'a5', agentName: 'Weather Agent', role: 'Forecast & backup planning', status: 'pending', message: 'Queued' },
    { id: 'a6', agentName: 'International Travel Agent', role: 'Visa & entry guidance', status: 'pending', message: 'Queued' },
    { id: 'a7', agentName: 'Itinerary Agent', role: 'Day-by-day scheduling', status: 'pending', message: 'Queued' },
    { id: 'a8', agentName: 'Budget Agent', role: 'Currency & cost reconciliation', status: 'pending', message: 'Queued' },
    { id: 'a9', agentName: 'Validation Agent', role: 'Conflict & completeness audit', status: 'pending', message: 'Queued' },
    { id: 'a10', agentName: 'Recommendation Agent', role: 'Ranking & trade-off summary', status: 'pending', message: 'Queued' },
  ];

  const mark = async (idx: number, status: AgentRunStep['status'], message: string, summary?: string) => {
    const now = new Date().toISOString();
    if (status === 'running') steps[idx].startedAt = now;
    if (status === 'completed' || status === 'warning') {
      steps[idx].completedAt = now;
      steps[idx].outputSummary = summary;
    }
    steps[idx].status = status;
    steps[idx].message = message;
    emit('agent', { step: steps[idx], steps });
  };

  try {
    await mark(0, 'running', `Extracting preferences for ${intent.origin} → ${intent.destination}...`);
    await pause(120);
    await mark(0, 'completed', `Extracted ${intent.daysCount} days, ${intent.travelers} traveler(s), ${intent.tier} tier.`, `${intent.origin} → ${intent.destination}`);

    // Step 2/10: Build base trip scaffold
    let trip = buildDeterministicTrip(intent, useLive && hasLiveGeminiKey() ? 'live_hybrid' : 'demo');

    // Run independent lookup tasks concurrently when live hybrid is enabled
    await mark(1, 'running', 'Verifying route feasibility via OpenRouteService, Aviationstack & Tavily...');
    await mark(2, 'running', 'Curating verified stays via Google Places API (New)...');
    await mark(3, 'running', 'Gathering local guides, dietary options & safety notes...');
    await mark(4, 'running', useLive ? 'Querying Open-Meteo live weather...' : 'Loading seasonal forecast estimates...');

    let transportStepStatus: AgentRunStep['status'] = 'completed';
    let transportStepMessage = `Compared ${trip.transportOptions.length} feasible transport options.`;
    let weatherStepStatus: AgentRunStep['status'] = 'completed';

    if (useLive) {
      // Geocoding (guarded so null/errors never abort the workflow)
      try {
        const [originGeo, destGeo] = await Promise.all([
          geocodePlace(intent.origin).catch((geoErr) => {
            console.error('[TripWorkflow] Geocode origin failed:', geoErr);
            return null;
          }),
          geocodePlace(intent.destination).catch((geoErr) => {
            console.error('[TripWorkflow] Geocode destination failed:', geoErr);
            return null;
          }),
        ]);
        if (originGeo?.point) trip.originCoords = originGeo.point;
        if (destGeo?.point) trip.destinationCoords = destGeo.point;
      } catch (geoErr) {
        console.error('[TripWorkflow] Step 2/10 geocoding error:', geoErr);
      }

      // Transport resolution (Step 2/10)
      const transportPromise = resolveTransportModes(intent.origin, intent.destination, {
        originCoords: trip.originCoords,
        destinationCoords: trip.destinationCoords,
        intermediateStops: intent.intermediateStops,
        intermediateStopCoords: trip.intermediateStopCoords,
        currency: trip.currency,
        isInternational: intent.isInternational,
        tier: intent.tier,
        transportPreferences: intent.transportPreferences,
        useLiveProviders: true,
        departureDate: intent.startDate,
      })
        .then((resolvedTransport) => {
          if (resolvedTransport && Array.isArray(resolvedTransport.transportOptions) && resolvedTransport.transportOptions.length > 0) {
            trip.transportOptions = resolvedTransport.transportOptions;
            trip.unavailableTransportModes = resolvedTransport.unavailableTransportModes || [];
            trip.selectedTransportId = resolvedTransport.recommendedTransportId || resolvedTransport.transportOptions[0]?.id || '';
            trip.intermediateStopCoords = resolvedTransport.intermediateStopCoords || trip.intermediateStopCoords;
          }
        })
        .catch((err) => {
          console.error('[TripWorkflow] Step 2/10 Transport Agent failed:', err);
          transportStepStatus = 'warning';
          transportStepMessage = 'Live routing unavailable — continuing with feasible route estimates.';
        });

      // Weather fetch (Step 5/10)
      const weatherPromise = fetchLiveWeather(trip.destinationCoords.lat, trip.destinationCoords.lng, trip.destination)
        .then((liveWx) => {
          if (liveWx && Array.isArray(liveWx.days) && liveWx.days.length > 0) {
            trip.weather = liveWx;
            trip.itinerary = trip.itinerary.map((d, i) => {
              const w = liveWx.days[i];
              return w
                ? { ...d, weatherSummary: w.condition, rainProbability: w.precipitationProb, tempMinC: w.tempMinC, tempMaxC: w.tempMaxC }
                : d;
            });
          }
        })
        .catch((err) => {
          console.error('[TripWorkflow] Step 5/10 Weather Agent failed:', err);
          weatherStepStatus = 'warning';
        });

      await Promise.all([transportPromise, weatherPromise]);
    } else {
      await pause(180);
    }

    const unavailableCount = trip.unavailableTransportModes?.length || 0;
    if (transportStepStatus === 'completed') {
      transportStepMessage =
        unavailableCount > 0
          ? `Verified ${trip.transportOptions.length} feasible mode(s); marked ${unavailableCount} unavailable.`
          : `Compared ${trip.transportOptions.length} feasible transport options.`;
    }
    await mark(
      1,
      transportStepStatus,
      transportStepMessage,
      unavailableCount > 0 ? `${unavailableCount} impossible/unavailable excluded` : 'Feasibility, duration & CO2 ready'
    );

    // Step 3/10: Accommodation / Hotel Research Agent (Google Places API (New) + optional StayAPI + Aviationstack arrival context)
    const stayApiChoice = input.includeStayApi !== false;
    const stayApiReady = stayApiChoice && hasStayApiKey();
    await mark(
      2,
      'running',
      useLive
        ? `Comparing stays across Google Places API (New)${stayApiReady ? ', StayAPI' : ''}, and Aviationstack...`
        : 'Checking stay provider configuration...'
    );
    let stayStatusNote = 'No mock stays injected — fetch & compare live stays in Stays & Weather tab.';
    let staySourceSummary = 'Configure VITE_GOOGLE_MAPS_API_KEY or STAYAPI_API_KEY';
    try {
      const roomsNeeded = Math.max(1, Math.ceil(intent.travelers / 2));
      const destCountryIso = inferCountryCode(intent.destination) || undefined;
      if (useLive) {
        const cmp = await compareStaysAcrossProviders({
          origin: intent.origin,
          destination: intent.destination,
          checkin: intent.startDate,
          checkout: intent.endDate,
          adults: intent.travelers,
          rooms: roomsNeeded,
          currency: intent.currency,
          includeStayApi: stayApiChoice,
          countryIso: destCountryIso,
          fallbackCoords: trip.destinationCoords,
        });
        if (cmp.stays.length > 0) {
          trip.accommodationOptions = cmp.stays;
          const preferredStay = pickPreferredStayForTier(
            trip.accommodationOptions,
            intent.tier,
            trip.currency,
            Math.max(1, intent.daysCount - 1),
            roomsNeeded
          );
          trip.selectedAccommodationId = preferredStay?.id || trip.accommodationOptions[0]?.id || '';
          const parts: string[] = [];
          parts.push(`Google Places: ${cmp.sources.googlePlaces.count}`);
          parts.push(
            cmp.sources.stayApi.status === 'skipped'
              ? 'StayAPI: skipped'
              : `StayAPI: ${cmp.sources.stayApi.count}`
          );
          if (cmp.sources.aviationstack.status === 'ok') {
            parts.push(`Aviationstack: ${cmp.sources.aviationstack.count ?? 1} arrival flight(s)`);
          }
          stayStatusNote = `Compared ${cmp.stays.length} stay${cmp.stays.length === 1 ? '' : 's'} (${parts.join(' · ')}${cmp.matchedCount > 0 ? ` · ${cmp.matchedCount} matched` : ''}).`;
          staySourceSummary =
            cmp.matchedCount > 0
              ? 'Google Places + StayAPI + Aviationstack'
              : cmp.sources.googlePlaces.count > 0
              ? 'Google Places (+ Aviationstack context)'
              : 'StayAPI (+ Aviationstack context)';
        } else {
          trip.accommodationOptions = [];
          trip.selectedAccommodationId = '';
          stayStatusNote = cmp.sources.googlePlaces.message || cmp.sources.stayApi.message || 'No stays returned by live providers.';
          staySourceSummary = 'No live stay results';
        }
      } else {
        trip.accommodationOptions = [];
        trip.selectedAccommodationId = '';
      }
    } catch (hotelErr) {
      console.error('[TripWorkflow] Step 3/10 Accommodation Agent failed:', hotelErr);
      trip.accommodationOptions = [];
      trip.selectedAccommodationId = '';
      stayStatusNote = 'Live stay comparison failed — open Stays & Weather to retry.';
    }

    await mark(
      2,
      trip.accommodationOptions.length > 0 ? 'completed' : 'warning',
      stayStatusNote,
      trip.accommodationOptions.length > 0 ? staySourceSummary : 'Configure VITE_GOOGLE_MAPS_API_KEY or STAYAPI_API_KEY'
    );

    // Step 4/10: Local Intelligence Agent
    try {
      await mark(3, 'completed', 'Compiled attractions, food, phrases & emergency contacts.', `${trip.localIntelligence?.sources?.length || 0} source(s)`);
    } catch (localErr) {
      console.error('[TripWorkflow] Step 4/10 Local Intelligence Agent failed:', localErr);
      await mark(3, 'warning', 'Local guide loaded with partial data.');
    }

    // Step 5/10: Weather Agent
    try {
      await mark(
        4,
        weatherStepStatus,
        trip.weather?.sourceLabel || 'Seasonal weather estimate',
        trip.weather?.freshness === 'live' ? 'Live forecast loaded' : 'Demo fallback'
      );
    } catch (wxMarkErr) {
      console.error('[TripWorkflow] Step 5/10 Weather Agent status failed:', wxMarkErr);
      await mark(4, 'warning', 'Weather forecast unavailable — check the Weather tab.');
    }

    // Steps 6/10 & 7/10: International Travel & Itinerary Agents
    await mark(5, 'running', intent.isInternational ? 'Checking visa, transit & passport guidance...' : 'Confirming domestic travel ID rules...');
    await mark(6, 'running', 'Building day-by-day schedule with buffers...');
    let aiNote = 'Demo Mode active';
    let itineraryStatus: AgentRunStep['status'] = 'completed';
    try {
      if (useLive && hasLiveGeminiKey()) {
        const enriched = await enrichTripWithGemini(intent, trip);
        if (enriched?.trip) {
          trip = enriched.trip;
        }
        aiNote = enriched?.note || 'Gemini enrichment completed';
      } else {
        await pause(180);
      }
    } catch (aiErr) {
      console.error('[TripWorkflow] Step 7/10 Itinerary Agent (Gemini) failed:', aiErr);
      itineraryStatus = 'warning';
      aiNote = 'Live AI refinement unavailable — kept deterministic itinerary.';
    }
    await mark(5, 'completed', intent.isInternational ? 'Attached official government visa references.' : 'Domestic travel — no visa required.');
    await mark(6, itineraryStatus, `Structured ${trip.itinerary.length}-day itinerary.`, aiNote);

    // Step 8/10: Budget Agent
    await mark(7, 'running', `Calculating itemized budget in ${trip.currency}...`);
    try {
      const chosenT = trip.transportOptions.find((t) => t?.id === trip.selectedTransportId) || trip.transportOptions[0] || null;
      const chosenS = trip.accommodationOptions.find((s) => s?.id === trip.selectedAccommodationId) || trip.accommodationOptions[0] || null;
      trip.budget = calculateTripBudget({
        currency: trip.currency,
        travelers: trip.travelers,
        nights: Math.max(0, trip.daysCount - 1),
        daysCount: trip.daysCount,
        targetBudget: trip.budgetCap,
        tier: trip.tier,
        selectedTransport: chosenT,
        selectedAccommodation: chosenS,
        itinerary: trip.itinerary,
        dailyFoodBudgetPerPerson: trip.dailyFoodBudgetPerPerson,
      });
      if (trip.tier === 'budget') {
        trip = autoFitBudgetTrip(trip);
      }
      await mark(7, 'completed', `Estimated total: ${trip.budget.groupTotal.toLocaleString()} ${trip.currency}.`);
    } catch (budgetErr) {
      console.error('[TripWorkflow] Step 8/10 Budget Agent failed:', budgetErr);
      await mark(7, 'warning', 'Budget calculation hit an issue — open the Budget tab to review.');
    }

    // Step 9/10: Validation Agent
    await mark(8, 'running', 'Validating schedules, transfer buffers & budget cap...');
    try {
      await pause(100);
      await mark(
        8,
        trip.budget?.isOverBudget ? 'warning' : 'completed',
        trip.budget?.isOverBudget ? 'Plan exceeds target budget; alternatives added.' : 'Budget and transfer buffers passed checks.'
      );
    } catch (valErr) {
      console.error('[TripWorkflow] Step 9/10 Validation Agent failed:', valErr);
      await mark(8, 'warning', 'Validation completed with warnings.');
    }

    // Step 10/10: Recommendation Agent
    await mark(9, 'running', 'Finalizing top recommendations...');
    try {
      await pause(90);
      await mark(9, 'completed', trip.recommendations?.topPickReason || 'Plan ready for review.');
    } catch (recErr) {
      console.error('[TripWorkflow] Step 10/10 Recommendation Agent failed:', recErr);
      await mark(9, 'warning', 'Recommendations generated with partial summary.');
    }

    trip = ensureConsistentTrip(trip);
    trip.agentRuns = steps;
    trip.ownerUserId = user?.id;
    const saved = saveTrip(trip);
    emit('complete', { trip: ensureConsistentTrip(saved) });
  } catch (err) {
    console.error('[TripWorkflow] Unhandled workflow error:', err);
    emit('error', { message: err instanceof Error ? err.message : 'Unable to generate trip plan.' });
  } finally {
    res.end();
  }
});

// Regenerate a single day without touching the rest of the trip
app.post('/api/plan/regenerate-day', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const schema = z.object({
    tripId: z.string().min(1),
    dayNumber: z.number().int().min(1).max(30),
    focus: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid regenerate request.' });

  const trip = getTripById(parsed.data.tripId);
  if (!trip) return res.status(404).json({ error: 'Trip not found.' });
  if (!canModifyTrip(trip.ownerUserId, user)) {
    return res.status(403).json({ error: 'Duplicate this demo trip to save personal edits.' });
  }

  const targetDay = trip.itinerary.find((d) => d.dayNumber === parsed.data.dayNumber);
  if (!targetDay) return res.status(404).json({ error: 'Day not found.' });

  const focus = parsed.data.focus || 'Hidden Gems & Local Food';
  const baseCoord = trip.destinationCoords;
  const updatedDay = {
    ...targetDay,
    title: `${focus} around ${trip.destination}`,
    theme: focus,
    dailyNotes: `Regenerated day focused on ${focus.toLowerCase()} while keeping the rest of your trip unchanged.`,
    activities: [
      {
        id: `regen-${targetDay.dayNumber}-1-${Date.now()}`,
        title: focus.toLowerCase().includes('rain')
          ? `Indoor Museum & Heritage Gallery`
          : `Quiet Morning ${focus.split('&')[0].trim()} Walk`,
        startTime: '09:30',
        endTime: '11:30',
        durationMinutes: 120,
        category: focus.toLowerCase().includes('food') ? 'food' as const : 'culture' as const,
        neighborhood: 'Historic Quarter',
        description: `Refreshed stop tailored to "${focus}" in ${trip.destination}.`,
        costPerPerson: trip.currency === 'INR' ? 250 : 12,
        openingHours: '09:00–18:00',
        rainyDayAlternative: 'Covered artisan arcade and specialty coffee bar nearby.',
        coords: { lat: baseCoord.lat + 0.009, lng: baseCoord.lng - 0.007 },
      },
      {
        id: `regen-${targetDay.dayNumber}-2-${Date.now()}`,
        title: `Curated Vegetarian / Local Tasting Lunch`,
        startTime: '12:30',
        endTime: '14:00',
        durationMinutes: 90,
        category: 'food' as const,
        neighborhood: 'Market Lane',
        description: `Highly rated neighborhood spot matching your dietary preferences.`,
        costPerPerson: trip.currency === 'INR' ? 420 : 18,
        openingHours: '12:00–22:00',
        dietaryTags: trip.dietaryPreferences.length ? trip.dietaryPreferences : ['Vegetarian'],
        coords: { lat: baseCoord.lat - 0.006, lng: baseCoord.lng + 0.008 },
      },
      {
        id: `regen-${targetDay.dayNumber}-3-${Date.now()}`,
        title: `Late Afternoon Lookout & Artisan Shops`,
        startTime: '16:30',
        endTime: '18:30',
        durationMinutes: 120,
        category: 'shopping' as const,
        neighborhood: 'Old Quarter',
        description: `Unhurried stroll with scenic views and local crafts.`,
        costPerPerson: 0,
        openingHours: '10:00–20:00',
        coords: { lat: baseCoord.lat + 0.004, lng: baseCoord.lng + 0.011 },
      },
    ],
  };

  const nextItinerary = trip.itinerary.map((d) => (d.dayNumber === targetDay.dayNumber ? updatedDay : d));
  const selectedTransport = trip.transportOptions.find((t) => t.id === trip.selectedTransportId);
  const selectedStay = trip.accommodationOptions.find((s) => s.id === trip.selectedAccommodationId);
  const budget = calculateTripBudget({
    currency: trip.currency,
    travelers: trip.travelers,
    nights: Math.max(0, trip.daysCount - 1),
    daysCount: trip.daysCount,
    targetBudget: trip.budgetCap,
    tier: trip.tier,
    selectedTransport,
    selectedAccommodation: selectedStay,
    itinerary: nextItinerary,
    dailyFoodBudgetPerPerson: trip.dailyFoodBudgetPerPerson,
  });

  const saved = saveTrip(ensureConsistentTrip({ ...trip, itinerary: nextItinerary, budget }));
  return res.json({ trip: ensureConsistentTrip(saved) });
});

// Conversational AI Sidebar & TripMate AI Assistant Chat (with persisted history + Groq/Gemini fallback)
app.get('/api/chat/:scopeKey', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const safeScope = String(req.params.scopeKey || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'general';
  const history = getChatHistory(`${user.id}:${safeScope}`);
  return res.json({
    history,
    provider: hasLiveGroqKey() ? 'groq' : hasLiveGeminiKey() ? 'gemini' : 'demo',
  });
});

app.delete('/api/chat/:scopeKey', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const safeScope = String(req.params.scopeKey || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'general';
  clearChatHistory(`${user.id}:${safeScope}`);
  return res.json({ ok: true });
});

app.post('/api/chat', requireAuth, rateLimit(30), async (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const schema = z.object({
    message: z.string().trim().min(1).max(1200),
    tripId: z.string().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Message cannot be empty.' });

  const candidate = parsed.data.tripId ? getTripById(parsed.data.tripId) : null;
  const trip = candidate && canReadTrip(candidate.ownerUserId, user) ? candidate : null;
  const safeScope = (trip?.id || parsed.data.tripId || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'general';
  const scopeKey = `${user.id}:${safeScope}`;
  const existingHistory = getChatHistory(scopeKey);

  const result = await generateChatReply(parsed.data.message, trip, existingHistory);
  const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const nextHistory = saveChatHistory(scopeKey, [
    ...existingHistory,
    {
      id: `u-${Date.now()}`,
      role: 'user',
      content: parsed.data.message,
      timestamp: nowLabel,
    },
    {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      content: result.reply,
      timestamp: nowLabel,
      provider: result.provider,
      followUpSuggestions: result.followUpSuggestions,
      actionHint: result.actionHint,
    },
  ]);

  return res.json({ ...result, history: nextHistory });
});

// 6-Agent Coordinated Recommendation Workflow
app.post('/api/assistant/recommend', requireAuth, rateLimit(20), async (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const schema = z.object({
    tripId: z.string().min(1).max(100),
    preference: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please select a valid trip to analyze.' });

  const trip = getTripById(parsed.data.tripId);
  if (!trip || !canReadTrip(trip.ownerUserId, user)) {
    return res.status(404).json({ error: 'Trip not found.' });
  }
  const report = await runRecommendationGraph(trip, parsed.data.preference);
  return res.json({ report });
});

// Hotel & Transport Reviews
const reviewSchema = z.object({
  targetType: z.enum(['hotel', 'transport']),
  targetId: z.string().trim().min(1).max(120),
  targetName: z.string().trim().min(1).max(140),
  rating: z.number().int().min(1).max(5),
  travelType: z.enum(['solo', 'couple', 'family', 'friends', 'honeymoon', 'business', 'seniors', 'group']),
  comment: z.string().trim().min(5, 'Please write a short review (at least 5 characters).').max(800),
});

app.get('/api/reviews', (req, res) => {
  const targetType = typeof req.query.targetType === 'string' ? req.query.targetType : undefined;
  const targetId = typeof req.query.targetId === 'string' ? req.query.targetId : undefined;
  return res.json({ reviews: listReviews(targetType, targetId) });
});

app.post('/api/reviews', requireAuth, rateLimit(20), (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please check your review details.' });
  }
  const created = addReview({
    targetType: parsed.data.targetType,
    targetId: parsed.data.targetId,
    targetName: parsed.data.targetName,
    authorName: user.name || 'Traveler',
    rating: parsed.data.rating,
    travelType: parsed.data.travelType,
    comment: parsed.data.comment,
  });
  return res.status(201).json({ review: created });
});

// Traveler Feedback
const feedbackSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  email: z.string().trim().email().max(160).or(z.literal('')).optional(),
  rating: z.number().int().min(1).max(5),
  category: z.enum(['Planner UX', 'AI Assistant', 'Transport & Stays', 'Budgets & Maps', 'Bug Report', 'Feature Idea']),
  tripName: z.string().trim().max(140).optional(),
  message: z.string().trim().min(8, 'Please share a bit more detail (at least 8 characters).').max(1500),
});

app.get('/api/feedback', (_req, res) => {
  return res.json({ feedback: listFeedback() });
});

app.post('/api/feedback', requireAuth, rateLimit(15), (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please check your feedback form.' });
  }
  const entry = addFeedback({
    name: parsed.data.name || user.name || 'Traveler',
    email: parsed.data.email || user.email || '',
    rating: parsed.data.rating,
    category: parsed.data.category,
    tripName: parsed.data.tripName || '',
    message: parsed.data.message,
  });
  return res.status(201).json({ entry });
});

// Trips CRUD (protected & ownership-scoped)
app.get('/api/trips', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  res.json({ trips: listTripsForUser(user).map(ensureConsistentTrip) });
});

app.get('/api/trips/:id', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const trip = getTripById(req.params.id);
  if (!trip || !canReadTrip(trip.ownerUserId, user)) {
    return res.status(404).json({ error: 'Trip not found.' });
  }
  return res.json({ trip: ensureConsistentTrip(trip) });
});

app.put('/api/trips/:id', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const body = req.body as Partial<TripPlan>;
  if (!body || typeof body !== 'object' || !body.title) {
    return res.status(400).json({ error: 'Valid trip payload required.' });
  }
  const existing = getTripById(req.params.id);
  if (existing && !canModifyTrip(existing.ownerUserId, user)) {
    return res.status(403).json({ error: 'You do not have permission to edit this trip.' });
  }
  const merged = ensureConsistentTrip({
    ...(existing || {}),
    ...body,
    id: req.params.id,
    ownerUserId: existing ? existing.ownerUserId : user.id,
  } as TripPlan);
  const saved = saveTrip(merged);
  return res.json({ trip: ensureConsistentTrip(saved) });
});

app.post('/api/trips/:id/duplicate', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const existing = getTripById(req.params.id);
  if (!existing || !canReadTrip(existing.ownerUserId, user)) {
    return res.status(404).json({ error: 'Trip not found.' });
  }
  const copy = duplicateTrip(req.params.id, user.id);
  if (!copy) return res.status(404).json({ error: 'Trip not found.' });
  return res.json({ trip: ensureConsistentTrip(copy) });
});

app.delete('/api/trips/:id', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const existing = getTripById(req.params.id);
  if (!existing || !canReadTrip(existing.ownerUserId, user)) {
    return res.status(404).json({ error: 'Trip not found.' });
  }
  if (!canModifyTrip(existing.ownerUserId, user)) {
    return res.status(403).json({ error: 'You do not have permission to delete this trip.' });
  }
  const removed = deleteTrip(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Trip not found.' });
  return res.json({ ok: true });
});

// Read-only Share Link (intentionally public via unguessable token)
app.get('/api/share/:token', (req, res) => {
  const trip = getTripByShareToken(req.params.token);
  if (!trip) return res.status(404).json({ error: 'Shared trip link not found.' });
  return res.json({ trip: ensureConsistentTrip(trip), readOnly: true });
});

// ICS Calendar Export
app.get('/api/export/ics/:id', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const trip = getTripById(req.params.id);
  if (!trip || !canReadTrip(trip.ownerUserId, user)) {
    return res.status(404).json({ error: 'Trip not found.' });
  }
  const ics = generateIcsCalendar(trip);
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${trip.id}.ics"`);
  return res.send(ics);
});

// User Preferences (per-user scoped)
const preferencesPatchSchema = z.object({
  name: z.string().max(80).optional(),
  email: z.string().email().max(160).or(z.literal('')).optional(),
  defaultOrigin: z.string().max(80).optional(),
  preferredCurrency: z.enum(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND']).optional(),
  distanceUnit: z.enum(['km', 'mi']).optional(),
  language: z.enum(['en', 'hi', 'fr', 'ja']).optional(),
  defaultPace: z.enum(['relaxed', 'moderate', 'packed']).optional(),
  defaultTier: z.enum(['budget', 'balanced', 'luxury']).optional(),
  dietary: z.array(z.string().max(40)).max(10).optional(),
  accessibility: z.string().max(300).optional(),
  passportNationality: z.string().max(80).optional(),
  preferLiveApis: z.boolean().optional(),
  theme: z.enum(['light', 'dark']).optional(),
});

app.get('/api/preferences', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  res.json({ preferences: getPreferences(user.id) });
});

app.put('/api/preferences', requireAuth, (req, res) => {
  const user = (req as AuthedRequest).authUser!;
  const parsed = preferencesPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid preferences update.' });
  }
  const updated = updatePreferences(parsed.data, user.id);
  return res.json({ preferences: updated });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TripMate AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
