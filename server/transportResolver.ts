import type {
  CurrencyCode,
  GeoPoint,
  RailRadarBetweenResponse,
  TransportMode,
  TransportOption,
  UnavailableTransportMode,
} from '../src/types/travel';
import {
  detectCorridorConnectivity,
  estimateFlightMetrics,
  estimateLandMetrics,
  formatClockAdd,
  lookupFallbackCoords,
  lookupIataCode,
  scaleFromInr,
} from '../src/utils/transportFeasibility';
import { STATIC_FX_PER_USD } from '../src/utils/budget';
import {
  checkLiveFlights,
  fetchOpenRouteServiceOutcome,
  geocodePlace,
  verifyTransitCorridorWithTavily,
  type AviationstackFlightCheck,
  type OrsProfile,
  type OrsRouteOutcome,
  type TavilyCorridorCheck,
} from './providers';

import { checkRailRadarCorridor } from './railradar';

export interface TransportResolverOptions {
  originCoords?: GeoPoint;
  destinationCoords?: GeoPoint;
  intermediateStops?: string[];
  intermediateStopCoords?: GeoPoint[];
  currency?: CurrencyCode;
  isInternational?: boolean;
  tier?: 'budget' | 'balanced' | 'luxury';
  transportPreferences?: TransportMode[];
  useLiveProviders?: boolean;
  departureDate?: string;
}

export interface TransportResolverAdapters {
  geocode: (query: string) => Promise<{ point: GeoPoint; freshness: 'live' | 'demo_estimate' } | null>;
  checkRoadRoute: (
    from: GeoPoint,
    to: GeoPoint,
    waypoints: GeoPoint[],
    profile: OrsProfile
  ) => Promise<OrsRouteOutcome>;
  checkFlights: (depIata: string | null, arrIata: string | null) => Promise<AviationstackFlightCheck>;
  checkTransit: (origin: string, destination: string, mode: 'train' | 'ferry') => Promise<TavilyCorridorCheck>;
  checkRailRadar?: (params: {
    origin: string;
    destination: string;
    date?: string;
    live?: boolean;
    limit?: number;
  }) => Promise<RailRadarBetweenResponse>;
}

const defaultAdapters: TransportResolverAdapters = {
  geocode: geocodePlace,
  checkRoadRoute: fetchOpenRouteServiceOutcome,
  checkFlights: checkLiveFlights,
  checkTransit: verifyTransitCorridorWithTavily,
  checkRailRadar: checkRailRadarCorridor,
};

export interface ResolvedTransportResult {
  originCoords: GeoPoint;
  destinationCoords: GeoPoint;
  intermediateStopCoords: GeoPoint[];
  straightLineKm: number;
  separatedByWater: boolean;
  transportOptions: TransportOption[];
  unavailableTransportModes: UnavailableTransportMode[];
  recommendedTransportId: string;
}

/**
 * Deterministic transport feasibility & routing pipeline:
 * 1. Geocodes origin/destination (fallback to built-in coordinates) and computes Haversine distance.
 * 2. Evaluates `self-drive` (`personal_vehicle`) & `bus` via OpenRouteService directions.
 *    If ORS returns `no_route` or the corridor is separated by water, marks them `unavailable`.
 * 3. Evaluates `flight` via Aviationstack (when configured) or Haversine ocean/distance calculation.
 *    Long-haul ocean crossings always reflect realistic flight + layover time (never a fake 6h ground drive).
 * 4. Evaluates `train` independently via Tavily web search verification (never inferred from ORS failure).
 *    Overseas/island routes without a verified rail link are marked `unavailable` with an explicit reason.
 */
export async function resolveTransportModes(
  origin: string,
  destination: string,
  options: TransportResolverOptions = {},
  adapters: TransportResolverAdapters = defaultAdapters
): Promise<ResolvedTransportResult> {
  const currency: CurrencyCode = options.currency || 'INR';
  const stops = (options.intermediateStops || []).filter(Boolean).slice(0, 4);
  const prefs = options.transportPreferences || [];
  const useLive = options.useLiveProviders !== false;

  // Step 1: Geocode origin, destination, and optional intermediate stops
  let originCoords = options.originCoords || null;
  let destinationCoords = options.destinationCoords || null;
  let intermediateStopCoords = options.intermediateStopCoords || [];

  if (useLive && (!originCoords || !destinationCoords)) {
    const [oGeo, dGeo] = await Promise.all([
      originCoords ? Promise.resolve(null) : adapters.geocode(origin),
      destinationCoords ? Promise.resolve(null) : adapters.geocode(destination),
    ]);
    if (oGeo) originCoords = oGeo.point;
    if (dGeo) destinationCoords = dGeo.point;
  }

  const finalOriginCoords = originCoords || lookupFallbackCoords(origin);
  const finalDestCoords = destinationCoords || lookupFallbackCoords(destination);

  if (intermediateStopCoords.length !== stops.length) {
    if (useLive && stops.length > 0) {
      const resolvedStops = await Promise.all(stops.map((s) => adapters.geocode(s)));
      intermediateStopCoords = stops.map((s, idx) => resolvedStops[idx]?.point || lookupFallbackCoords(s));
    } else {
      intermediateStopCoords = stops.map((s) => lookupFallbackCoords(s));
    }
  }

  const connectivity = detectCorridorConnectivity(origin, destination, finalOriginCoords, finalDestCoords);
  const isIntl = Boolean(options.isInternational || connectivity.separatedByWater);
  const routeLabel = stops.length > 0
    ? `${origin} → ${stops.join(' → ')} → ${destination}`
    : `${origin} → ${destination}`;
  const fullRoutePoints = [finalOriginCoords, ...intermediateStopCoords, finalDestCoords];

  const transportOptions: TransportOption[] = [];
  const unavailableTransportModes: UnavailableTransportMode[] = [];

  // Steps 2, 3, 4 in parallel for low latency
  const depIata = lookupIataCode(origin);
  const arrIata = lookupIataCode(destination);
  const shouldCheckFlight = connectivity.straightLineKm >= 180 || connectivity.separatedByWater;

  const shouldCheckRailRadar =
    useLive && !connectivity.separatedByWater && !options.isInternational && Boolean(adapters.checkRailRadar);

  const [orsOutcome, flightCheck, trainCheck, railRadarCheck] = await Promise.all([
    useLive
      ? adapters.checkRoadRoute(finalOriginCoords, finalDestCoords, intermediateStopCoords, 'driving-car')
      : Promise.resolve<OrsRouteOutcome>({ kind: 'error', reason: 'Live routing disabled (Demo Mode)' }),
    useLive && shouldCheckFlight
      ? adapters.checkFlights(depIata, arrIata)
      : Promise.resolve<AviationstackFlightCheck>({ status: 'unconfigured', reason: 'Live flight check disabled or unconfigured' }),
    useLive
      ? adapters.checkTransit(origin, destination, 'train')
      : Promise.resolve<TavilyCorridorCheck>({ status: 'unconfigured', reason: 'Live transit verification disabled or unconfigured' }),
    shouldCheckRailRadar && adapters.checkRailRadar
      ? adapters.checkRailRadar({ origin, destination, date: options.departureDate, live: true, limit: 6 })
      : Promise.resolve<RailRadarBetweenResponse>({
          status: connectivity.separatedByWater || options.isInternational ? 'not_applicable' : 'unconfigured',
          count: 0,
          trains: [],
          message: 'RailRadar check skipped or unconfigured',
          retrievedAt: new Date().toISOString(),
        }),
  ]);

  // --- Evaluate FLIGHT ---
  if (!shouldCheckFlight) {
    unavailableTransportModes.push({
      mode: 'flight',
      title: 'Commercial Flight',
      status: 'unavailable',
      reason: `Route is short-haul (~${connectivity.straightLineKm} km straight-line); ground transport is faster and more practical than airport transfers.`,
      checkedBy: ['Distance Feasibility'],
    });
  } else {
    const fEst = estimateFlightMetrics(connectivity.straightLineKm, isIntl, options.tier);
    if (flightCheck.status === 'ok') {
      const sourceName = flightCheck.providerSource || 'Aviationstack';
      const durationMinutes = flightCheck.durationMinutes ?? fEst.durationMinutes;
      const depTime = flightCheck.departureTime || '08:00';
      const [depH, depM] = depTime.split(':').map((n) => Number(n) || 0);
      const arrTime = flightCheck.arrivalTime || formatClockAdd(depH, depM, durationMinutes);
      let pricePerPerson = scaleFromInr(fEst.priceInr, currency);
      let hasLiveFare = false;
      if (flightCheck.pricePerPerson && flightCheck.pricePerPerson > 0) {
        if (!flightCheck.currency || flightCheck.currency === currency) {
          pricePerPerson = Math.round(flightCheck.pricePerPerson);
          hasLiveFare = true;
        } else {
          const fromRate = STATIC_FX_PER_USD[flightCheck.currency] || 1;
          const toRate = STATIC_FX_PER_USD[currency] || 1;
          pricePerPerson = Math.max(1, Math.round((flightCheck.pricePerPerson / fromRate) * toRate));
          hasLiveFare = true;
        }
      }
      transportOptions.push({
        id: 'res-flight',
        mode: 'flight',
        title: `Flight (${origin} → ${destination})`,
        provider: flightCheck.airline,
        serviceNumber: flightCheck.flightNumber,
        origin,
        destination,
        departureTime: depTime,
        arrivalTime: arrTime,
        departureTimezone: 'Local',
        arrivalTimezone: 'Local',
        durationMinutes,
        distanceKm: fEst.distanceKm,
        transfers: flightCheck.stops ?? (flightCheck.durationMinutes ? 0 : fEst.transfers),
        pricePerPerson,
        currency,
        emissionsKgPerPerson: fEst.emissionsKg,
        convenienceScore: 9.2,
        overnight: durationMinutes >= 600,
        bookingUrl: flightCheck.bookingUrl || 'https://www.google.com/travel/flights',
        freshness: 'live',
        verificationStatus: 'live',
        verificationNote: `Verified via ${sourceName} (${flightCheck.count} flight${flightCheck.count === 1 ? '' : 's'} found${hasLiveFare ? '; live fare included' : '; fare is estimated'}).`,
        availabilityNote: `Live schedule confirmed via ${sourceName}. Verify ticket fare before booking.`,
        recommended: connectivity.separatedByWater || !prefs.includes('personal_vehicle'),
        routePoints: [finalOriginCoords, finalDestCoords],
      });
    } else if (flightCheck.status === 'no_flights' && !connectivity.separatedByWater) {
      const sourceName = flightCheck.providerSource || 'Aviationstack';
      unavailableTransportModes.push({
        mode: 'flight',
        title: 'Commercial Flight',
        status: 'unavailable',
        reason: flightCheck.reason,
        checkedBy: [sourceName],
      });
    } else {
      // Overseas/island routes or missing Aviationstack key: emit realistic Haversine flight with explicit Unverified badge
      transportOptions.push({
        id: 'res-flight',
        mode: 'flight',
        title: `Flight (${origin} → ${destination})`,
        provider: 'Scheduled Airline (Estimated)',
        origin,
        destination,
        departureTime: '07:30',
        arrivalTime: formatClockAdd(7, 30, fEst.durationMinutes),
        departureTimezone: 'Local',
        arrivalTimezone: 'Local',
        durationMinutes: fEst.durationMinutes,
        distanceKm: fEst.distanceKm,
        transfers: fEst.transfers,
        pricePerPerson: scaleFromInr(fEst.priceInr, currency),
        currency,
        emissionsKgPerPerson: fEst.emissionsKg,
        convenienceScore: fEst.transfers === 0 ? 9.1 : 8.4,
        overnight: fEst.overnight,
        bookingUrl: 'https://www.google.com/travel/flights',
        freshness: 'demo_estimate',
        verificationStatus: 'unverified_estimate',
        verificationNote:
          flightCheck.status === 'unconfigured'
            ? 'Unverified / Estimated — configure AVIATIONSTACK_API_KEY for live flight verification.'
            : `Unverified / Estimated — ${flightCheck.reason}.`,
        availabilityNote:
          fEst.transfers > 0
            ? `Estimated ${fEst.transfers}-stop international flight incl. layover buffer. Verify live fares & schedules.`
            : 'Estimated flight time from great-circle distance. Verify live fares & schedules.',
        recommended: connectivity.separatedByWater || !prefs.includes('personal_vehicle'),
        routePoints: [finalOriginCoords, finalDestCoords],
      });
    }
  }

  // --- Evaluate SELF-DRIVE & BUS (strictly via OpenRouteService + corridor water/border check) ---
  const roadBlockedByOrs = orsOutcome.kind === 'no_route' || orsOutcome.kind === 'error';
  const roadBlockedByGeography = connectivity.separatedByWater && orsOutcome.kind !== 'ok';
  const roadBlockedByExtremeBorder = isIntl && connectivity.straightLineKm > 2500;

  if (roadBlockedByOrs || roadBlockedByGeography || roadBlockedByExtremeBorder) {
    const checkedBy: string[] = [];
    if (roadBlockedByOrs) checkedBy.push('OpenRouteService');
    if (connectivity.separatedByWater || roadBlockedByExtremeBorder) checkedBy.push('Corridor Feasibility');
    const roadReason =
      orsOutcome.kind === 'no_route'
        ? orsOutcome.reason
        : orsOutcome.kind === 'error'
          ? `No continuous driving route verified — OpenRouteService check failed (${orsOutcome.reason}).`
          : roadBlockedByExtremeBorder
            ? `Impractical cross-border overland route (${connectivity.straightLineKm.toLocaleString()} km straight-line across multiple international borders); fly instead.`
            : connectivity.reason ||
              `No continuous driving route — ${origin} to ${destination} is separated by water or border restriction.`;

    unavailableTransportModes.push({
      mode: 'personal_vehicle',
      title: 'Self-Drive / Road Trip',
      status: 'unavailable',
      reason: roadReason,
      checkedBy,
    });
    unavailableTransportModes.push({
      mode: 'bus',
      title: 'Intercity Coach / Bus',
      status: 'unavailable',
      reason: roadReason,
      checkedBy,
    });
  } else if (orsOutcome.kind === 'ok') {
    const realKm = Math.max(1, orsOutcome.route.distanceKm);
    const realDriveMin = Math.max(15, orsOutcome.route.durationMinutes);
    const busMin = Math.max(realDriveMin + 20, Math.round(realDriveMin * 1.24));
    const drivePriceInr = Math.max(350, Math.round((realKm * 4.1) / 50) * 50);
    const busPriceInr = Math.max(300, Math.round((350 + realKm * 1.9) / 50) * 50);
    const drivePoints = orsOutcome.route.points.length >= 2 ? orsOutcome.route.points : fullRoutePoints;

    transportOptions.push({
      id: 'res-road',
      mode: 'personal_vehicle',
      title: stops.length > 0 ? `Scenic Road Trip via ${stops.join(', ')}` : 'Self-Drive / Road Trip',
      provider: 'OpenRouteService Live Routing',
      origin,
      destination,
      departureTime: '06:30',
      arrivalTime: formatClockAdd(6, 30, realDriveMin),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: realDriveMin,
      distanceKm: realKm,
      transfers: 0,
      pricePerPerson: scaleFromInr(drivePriceInr, currency),
      currency,
      emissionsKgPerPerson: Math.max(5, Math.round(realKm * 0.068)),
      convenienceScore: realDriveMin <= 480 ? 8.8 : 7.2,
      overnight: realDriveMin >= 660,
      bookingUrl: 'https://www.openstreetmap.org/',
      freshness: 'live',
      verificationStatus: 'live',
      verificationNote: 'Distance & drive time verified via OpenRouteService live road routing (fuel/toll cost estimated).',
      availabilityNote: 'Continuous driving route confirmed via OpenRouteService.',
      recommended: prefs.includes('personal_vehicle'),
      routePoints: drivePoints,
    });

    transportOptions.push({
      id: 'res-bus',
      mode: 'bus',
      title: `Intercity AC Coach${stops.length > 0 ? ` (via ${stops[0]})` : ''}`,
      provider: 'Express Coach (ORS Road Route)',
      origin,
      destination,
      departureTime: busMin >= 480 ? '21:00' : '08:00',
      arrivalTime: formatClockAdd(busMin >= 480 ? 21 : 8, 0, busMin),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: busMin,
      distanceKm: realKm,
      transfers: 0,
      pricePerPerson: scaleFromInr(busPriceInr, currency),
      currency,
      emissionsKgPerPerson: Math.max(4, Math.round(realKm * 0.03)),
      convenienceScore: busMin <= 540 ? 7.6 : 6.5,
      overnight: busMin >= 480,
      bookingUrl: 'https://www.openstreetmap.org/',
      freshness: 'live',
      verificationStatus: 'unverified_estimate',
      verificationNote: 'Road distance verified via OpenRouteService; bus schedules & fares are unverified estimates.',
      availabilityNote: 'Road corridor verified; check live coach operator timings before booking.',
      routePoints: drivePoints,
    });
  }

  // --- Evaluate TRAIN / RAIL independently (via Tavily + fixed-link check; NEVER inferred from ORS failure) ---
  const tEst = estimateLandMetrics(
    orsOutcome.kind === 'ok' ? Math.round(orsOutcome.route.distanceKm / 1.22) : connectivity.straightLineKm,
    'train',
    stops.length
  );

  if (connectivity.separatedByWater && !connectivity.hasFixedRailTunnel) {
    unavailableTransportModes.push({
      mode: 'train',
      title: 'Intercity Rail / Train',
      status: 'unavailable',
      reason:
        connectivity.reason ||
        `Unavailable — overseas route (${origin} → ${destination}), no direct passenger rail link across water.`,
      checkedBy:
        trainCheck.status === 'unconfigured'
          ? ['Corridor Feasibility']
          : ['Corridor Feasibility', 'Tavily Web Search'],
    });
  } else if (railRadarCheck.status === 'ok' && railRadarCheck.trains.length > 0) {
    const priorityScore = (name: string, type?: string) => {
      const text = `${name} ${type || ''}`.toLowerCase();
      if (text.includes('vande bharat')) return 0;
      if (text.includes('shatabdi') || text.includes('rajdhani') || text.includes('duronto')) return 1;
      if (text.includes('superfast')) return 2;
      return 3;
    };
    const topTrains = [...railRadarCheck.trains]
      .sort((a, b) => {
        const pDiff = priorityScore(a.trainName, a.trainType) - priorityScore(b.trainName, b.trainType);
        if (pDiff !== 0) return pDiff;
        return (a.durationMinutes ?? 99999) - (b.durationMinutes ?? 99999);
      })
      .slice(0, 3);

    topTrains.forEach((tr, idx) => {
      const durMin = tr.durationMinutes && tr.durationMinutes > 0 ? tr.durationMinutes : tEst.durationMinutes;
      const distKm = tr.distanceKm && tr.distanceKm > 0 ? tr.distanceKm : tEst.distanceKm;
      const depTime = tr.departureTime || (tEst.overnight ? '20:30' : '07:00');
      const [depH, depM] = depTime.split(':').map((n) => Number(n) || 0);
      const arrTime = tr.arrivalTime || formatClockAdd(depH, depM, durMin);
      const isPremium = /vande bharat|shatabdi|rajdhani|duronto/i.test(`${tr.trainName} ${tr.trainType || ''}`);
      const estFareInr = Math.round(tEst.priceInr * (isPremium ? 1.35 : 1));
      const delayNote =
        typeof tr.delayMinutes === 'number'
          ? tr.delayMinutes > 0
            ? `Running ~${tr.delayMinutes}m late`
            : 'On time'
          : tr.liveStatus || 'Schedule verified via RailRadar';

      transportOptions.push({
        id: idx === 0 ? 'res-train' : `res-train-${tr.trainNumber}`,
        mode: 'train',
        title: `${tr.trainName} (${tr.trainNumber})`,
        provider: 'Indian Railways (RailRadar Live)',
        serviceNumber: tr.trainNumber,
        origin: tr.fromStationName ? `${tr.fromStationName} (${tr.fromStationCode})` : `${origin} (${tr.fromStationCode})`,
        destination: tr.toStationName ? `${tr.toStationName} (${tr.toStationCode})` : `${destination} (${tr.toStationCode})`,
        departureTime: depTime,
        arrivalTime: arrTime,
        departureTimezone: 'IST',
        arrivalTimezone: 'IST',
        durationMinutes: durMin,
        distanceKm: distKm,
        transfers: 0,
        pricePerPerson: scaleFromInr(estFareInr, currency),
        currency,
        emissionsKgPerPerson: Math.max(4, Math.round(distKm * 0.014)),
        convenienceScore: isPremium ? 9.1 : durMin <= 420 ? 8.7 : 8.1,
        overnight: durMin >= 540,
        bookingUrl: 'https://www.irctc.co.in/',
        freshness: 'live',
        verificationStatus: 'live',
        verificationNote: `Verified via RailRadar (${tr.fromStationCode} → ${tr.toStationCode}; ${delayNote}; fare is estimated until Fare Check).`,
        availabilityNote: tr.classes && tr.classes.length > 0
          ? `Classes: ${tr.classes.join(', ')}. Live schedule from RailRadar.`
          : 'Live schedule confirmed via RailRadar. Check live fare & seats before booking.',
        boardingPoint: tr.fromStationName ? `${tr.fromStationName} (${tr.fromStationCode})` : tr.fromStationCode,
        dropPoint: tr.toStationName ? `${tr.toStationName} (${tr.toStationCode})` : tr.toStationCode,
        classOrSeat: tr.classes?.slice(0, 3).join(' / ') || undefined,
        recommended: idx === 0 && (prefs.includes('train') || (!prefs.includes('personal_vehicle') && !prefs.includes('flight'))),
        routePoints: fullRoutePoints,
        railRadarData: {
          trainNumber: tr.trainNumber,
          trainName: tr.trainName,
          fromStationCode: tr.fromStationCode,
          toStationCode: tr.toStationCode,
          trainType: tr.trainType,
          category: tr.category,
          runDays: tr.runDays,
          delayMinutes: tr.delayMinutes,
          liveStatus: tr.liveStatus,
          classes: tr.classes,
          fareIsLive: false,
        },
      });
    });
  } else if (trainCheck.status === 'no_corridor' && railRadarCheck.status !== 'ok') {
    unavailableTransportModes.push({
      mode: 'train',
      title: 'Intercity Rail / Train',
      status: 'unavailable',
      reason: trainCheck.reason,
      checkedBy: railRadarCheck.status === 'no_trains' ? ['RailRadar API', 'Tavily Web Search'] : ['Tavily Web Search'],
    });
  } else if (railRadarCheck.status === 'no_trains' && trainCheck.status !== 'verified') {
    unavailableTransportModes.push({
      mode: 'train',
      title: 'Intercity Rail / Train',
      status: 'unavailable',
      reason: railRadarCheck.message || `No direct trains found by RailRadar between ${origin} and ${destination}.`,
      checkedBy: ['RailRadar API'],
    });
  } else if (trainCheck.status === 'verified') {
    transportOptions.push({
      id: 'res-train',
      mode: 'train',
      title: connectivity.hasFixedRailTunnel
        ? `High-Speed Channel Rail (${origin} → ${destination})`
        : `Intercity Express Rail (${routeLabel})`,
      provider: 'National / Intercity Rail (Verified Corridor)',
      origin,
      destination,
      departureTime: tEst.overnight ? '20:30' : '07:00',
      arrivalTime: formatClockAdd(tEst.overnight ? 20 : 7, tEst.overnight ? 30 : 0, tEst.durationMinutes),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: tEst.durationMinutes,
      distanceKm: tEst.distanceKm,
      transfers: stops.length,
      pricePerPerson: scaleFromInr(tEst.priceInr, currency),
      currency,
      emissionsKgPerPerson: tEst.emissionsKg,
      convenienceScore: tEst.durationMinutes <= 420 ? 8.8 : 8.0,
      overnight: tEst.overnight,
      bookingUrl: trainCheck.sourceUrl || 'https://www.irctc.co.in/',
      freshness: 'live',
      verificationStatus: 'live',
      verificationNote: `${trainCheck.summary} (timings & fares are estimated).`,
      availabilityNote: 'Rail corridor confirmed via Tavily search. Confirm exact timetable & seats.',
      recommended: stops.length > 0 && !prefs.includes('personal_vehicle'),
      routePoints: fullRoutePoints,
    });
  } else if (connectivity.hasFixedRailTunnel) {
    transportOptions.push({
      id: 'res-train',
      mode: 'train',
      title: `High-Speed Channel Rail (${origin} → ${destination})`,
      provider: 'Cross-Channel Rail (Estimated)',
      origin,
      destination,
      departureTime: '09:00',
      arrivalTime: formatClockAdd(9, 0, Math.min(tEst.durationMinutes, 210)),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: Math.min(tEst.durationMinutes, 210),
      distanceKm: tEst.distanceKm,
      transfers: 0,
      pricePerPerson: scaleFromInr(Math.max(7500, tEst.priceInr * 2.5), currency),
      currency,
      emissionsKgPerPerson: Math.max(8, Math.round(tEst.emissionsKg * 0.5)),
      convenienceScore: 9.0,
      overnight: false,
      bookingUrl: 'https://www.eurostar.com/',
      freshness: 'demo_estimate',
      verificationStatus: 'unverified_estimate',
      verificationNote: 'Unverified / Estimated — configure TAVILY_API_KEY for live rail corridor verification.',
      availabilityNote: 'Cross-channel rail corridor exists; confirm live Eurostar timings & seats.',
      routePoints: fullRoutePoints,
    });
  } else {
    // Connected domestic/mainland corridor without Tavily confirmation -> allow with explicit Unverified / Estimated badge
    transportOptions.push({
      id: 'res-train',
      mode: 'train',
      title: `Intercity Express Rail (${routeLabel})`,
      provider: 'National Rail (Estimated)',
      origin,
      destination,
      departureTime: tEst.overnight ? '20:30' : '07:00',
      arrivalTime: formatClockAdd(tEst.overnight ? 20 : 7, tEst.overnight ? 30 : 0, tEst.durationMinutes),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: tEst.durationMinutes,
      distanceKm: tEst.distanceKm,
      transfers: stops.length,
      pricePerPerson: scaleFromInr(tEst.priceInr, currency),
      currency,
      emissionsKgPerPerson: tEst.emissionsKg,
      convenienceScore: tEst.durationMinutes <= 420 ? 8.5 : 7.8,
      overnight: tEst.overnight,
      bookingUrl: 'https://www.irctc.co.in/',
      freshness: 'demo_estimate',
      verificationStatus: 'unverified_estimate',
      verificationNote:
        railRadarCheck.status === 'unconfigured' && trainCheck.status === 'unconfigured'
          ? 'Unverified / Estimated — configure RAILRADAR_API_KEY (or TAVILY_API_KEY) for live Indian Railways schedules.'
          : trainCheck.status === 'unconfigured'
            ? `Unverified / Estimated — ${railRadarCheck.message || 'configure RAILRADAR_API_KEY for live train schedules'}.`
            : `Unverified / Estimated — ${trainCheck.reason}.`,
      availabilityNote: 'Estimated from land corridor distance. Confirm live train schedules before booking.',
      recommended: stops.length > 0 && !prefs.includes('personal_vehicle'),
      routePoints: fullRoutePoints,
    });
  }

  // Pick a safe recommended transport option (never an unavailable mode)
  const preferredAvailable = transportOptions.find((t) => prefs.includes(t.mode));
  const flaggedRecommended = transportOptions.find((t) => t.recommended);
  const chosen = preferredAvailable || flaggedRecommended || transportOptions[0];
  const recommendedTransportId = chosen?.id || '';

  return {
    originCoords: finalOriginCoords,
    destinationCoords: finalDestCoords,
    intermediateStopCoords,
    straightLineKm: connectivity.straightLineKm,
    separatedByWater: connectivity.separatedByWater,
    transportOptions,
    unavailableTransportModes,
    recommendedTransportId,
  };
}
