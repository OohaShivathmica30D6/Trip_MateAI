import type {
  AccommodationOption,
  AviationstackStayContext,
  CurrencyCode,
  GeoPoint,
  StayComparisonResponse,
  StaySourceProviderSummary,
} from '../src/types/travel';
import { convertCurrency } from '../src/utils/budget';
import { lookupIataCode } from '../src/utils/transportFeasibility';
import {
  checkAviationstackFlights,
  computeStayNights,
  hasAviationstackKey,
  hasGooglePlacesKey,
  searchGooglePlacesHotels,
  type AviationstackFlightCheck,
  type GooglePlaceHotelSearchResult,
  type GooglePlaceHotelStay,
  type HotelErrorResult,
} from './providers';
import {
  computeNameSimilarity,
  hasStayApiKey,
  searchAndVerifyStayApiHotels,
  type StayApiErrorResult,
} from './stayapi';

type StayApiSearchOutcome = Awaited<ReturnType<typeof searchAndVerifyStayApiHotels>>;

export interface StayComparisonInput {
  origin?: string;
  destination: string;
  checkin: string;
  checkout: string;
  adults?: number;
  rooms?: number;
  currency?: CurrencyCode;
  includeStayApi?: boolean;
  maxBudgetPerNight?: number;
  minRating?: number;
  locationQuery?: string;
  sortBy?: 'price_asc' | 'rating_desc' | 'distance_asc';
  countryIso?: string;
  fallbackCoords?: GeoPoint;
}

export interface StayComparisonDeps {
  hasGoogleKey?: () => boolean;
  hasStayApiKey?: () => boolean;
  hasAviationKey?: () => boolean;
  searchGoogle?: (
    destination: string,
    checkin: string,
    checkout: string,
    adults: number,
    rooms: number,
    country: string | undefined,
    currency: CurrencyCode
  ) => Promise<GooglePlaceHotelSearchResult | HotelErrorResult>;
  searchStayApi?: (input: {
    destination: string;
    checkin: string;
    checkout: string;
    adults: number;
    rooms: number;
    currency: CurrencyCode;
    verifyWithGoogle: boolean;
    countryIso?: string;
    fallbackCoords?: GeoPoint;
  }) => Promise<StayApiSearchOutcome>;
  checkFlights?: (depIata: string | null, arrIata: string | null) => Promise<AviationstackFlightCheck>;
}

function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function hasValidCoords(pt?: GeoPoint): pt is GeoPoint {
  return Boolean(
    pt &&
      Number.isFinite(pt.lat) &&
      Number.isFinite(pt.lng) &&
      (pt.lat !== 0 || pt.lng !== 0)
  );
}

export function mapGooglePlaceStayToAccommodation(
  hotel: GooglePlaceHotelStay,
  searchToken: string,
  fallbackCoords: GeoPoint,
  checkin: string,
  checkout: string,
  rooms: number,
  targetCurrency?: CurrencyCode
): AccommodationOption {
  const outCurrency: CurrencyCode = targetCurrency || hotel.currency;
  const toOut = (val?: number) =>
    typeof val === 'number' && val > 0 ? convertCurrency(val, hotel.currency, outCurrency) : val;
  const convertedNightly = toOut(hotel.baseRatePerNight) ?? 0;
  const convertedBase = toOut(hotel.baseStayPrice);
  const convertedTotal = toOut(hotel.totalStayPrice);
  const convertedTax =
    typeof hotel.taxAmount === 'number' && hotel.taxAmount > 0
      ? convertCurrency(hotel.taxAmount, hotel.currency, outCurrency)
      : hotel.taxAmount;
  const tier: 'budget' | 'balanced' | 'luxury' =
    hotel.priceLevel === '$$$$ Luxury' || hotel.priceLevel === '$$$ Upscale'
      ? 'luxury'
      : hotel.priceLevel === '$ Budget' || hotel.priceLevel === 'Free'
      ? 'budget'
      : 'balanced';
  const stayType: 'hotel' | 'resort' | 'guesthouse' =
    /resort|spa|villa/i.test(hotel.name)
      ? 'resort'
      : /hostel|inn|guest|homestay/i.test(hotel.name)
      ? 'guesthouse'
      : 'hotel';

  return {
    id: `gplaces-${hotel.hotelId}`,
    hotelId: hotel.hotelId,
    searchToken,
    sourceProvider: 'google_places',
    comparedSources: ['google_places'],
    googlePlacesData: {
      placeId: hotel.hotelId,
      rating: hotel.guestScore,
      userRatingCount: hotel.userRatingCount,
      priceLevel: hotel.priceLevel,
      priceRangeLabel: hotel.priceRangeLabel,
      googleMapsUri: hotel.googleMapsUri,
      websiteUri: hotel.websiteUri,
      address: hotel.neighborhood,
      editorialSummary: hotel.editorialSummary,
    },
    name: hotel.name,
    type: stayType,
    neighborhood: hotel.neighborhood,
    tier,
    pricePerNight: convertedNightly,
    roomsRequired: rooms,
    taxesPercent:
      typeof hotel.taxRatePercent === 'number'
        ? hotel.taxRatePercent
        : hotel.baseStayPrice && hotel.taxAmount
        ? Math.round((hotel.taxAmount / hotel.baseStayPrice) * 100)
        : 0,
    rating: hotel.guestScore ?? 0,
    starRating: hotel.starRating,
    guestScore: hotel.guestScore,
    guestScoreScale: 5,
    ratingSource: 'Google Places',
    userRatingCount: hotel.userRatingCount,
    priceLevel: hotel.priceLevel,
    priceRangeLabel: hotel.priceRangeLabel,
    editorialSummary: hotel.editorialSummary,
    googleMapsUri: hotel.googleMapsUri,
    websiteUri: hotel.websiteUri,
    reviewLabel: hotel.reviewLabel,
    amenities: Array.isArray(hotel.amenities) ? hotel.amenities : [],
    freebies: Array.isArray(hotel.freebies) ? hotel.freebies : [],
    accessibilityNote: (hotel.amenities || []).some((a) => /step-free|accessible/i.test(a))
      ? 'Accessibility features reported on Google Maps — confirm specific room details with property.'
      : 'Verify step-free access directly on Google Maps or the property website.',
    coords: hasValidCoords(hotel.coords) ? hotel.coords : fallbackCoords,
    bookingUrl: hotel.googleMapsUri || hotel.providerUrl,
    providerUrl: hotel.providerUrl,
    providerName: hotel.providerName,
    freshness: 'live',
    imageUrl: hotel.imageUrl,
    description: hotel.editorialSummary,
    checkIn: checkin,
    checkOut: checkout,
    nights: hotel.nights,
    baseStayPrice: convertedBase,
    totalStayPrice: convertedTotal,
    taxAmount: convertedTax,
    taxEstimated: hotel.taxEstimated,
    sellerCurrency: outCurrency,
    verificationBadge: hotel.verificationBadge,
  };
}

function attachStayApiMeta(stay: AccommodationOption): AccommodationOption {
  return {
    ...stay,
    comparedSources: Array.from(new Set([...(stay.comparedSources || []), 'stayapi'])),
    stayApiData: stay.stayApiData || {
      hotelId: stay.hotelId,
      rating: stay.guestScore,
      scale: stay.guestScoreScale ?? 10,
      reviewCount: stay.userRatingCount,
      baseStayPrice: stay.baseStayPrice,
      taxAmount: stay.taxAmount,
      totalStayPrice: stay.totalStayPrice,
      taxesIncluded: stay.taxesIncluded,
      availabilityStatus: stay.availabilityStatus,
      priceType: stay.priceType,
      providerUrl: stay.providerUrl || stay.bookingUrl || undefined,
      currency: stay.sellerCurrency,
      retrievedAt: stay.retrievedAt,
    },
  };
}

/**
 * Merges lodging listings from Google Places API (New) and optional StayAPI without
 * fabricating missing fields or mixing /5 and /10 rating scales.
 */
export function mergeStayListings(
  googleStays: AccommodationOption[],
  stayApiStays: AccommodationOption[]
): { stays: AccommodationOption[]; matchedCount: number } {
  const merged: AccommodationOption[] = [];
  const usedStayApiIndices = new Set<number>();
  let matchedCount = 0;

  for (const gStay of googleStays) {
    let bestIdx = -1;
    let bestScore = 0;

    for (let i = 0; i < stayApiStays.length; i++) {
      if (usedStayApiIndices.has(i)) continue;
      const sStay = stayApiStays[i];
      const sim = computeNameSimilarity(gStay.name, sStay.name);
      const bothCoords = hasValidCoords(gStay.coords) && hasValidCoords(sStay.coords);
      const distMeters = bothCoords ? haversineMeters(gStay.coords, sStay.coords) : Infinity;

      const isMatch = sim >= 0.72 || (sim >= 0.55 && distMeters <= 400);
      if (isMatch && sim > bestScore) {
        bestScore = sim;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      usedStayApiIndices.add(bestIdx);
      matchedCount += 1;
      const sStay = attachStayApiMeta(stayApiStays[bestIdx]);
      const hasStayApiQuote = typeof sStay.totalStayPrice === 'number' && sStay.totalStayPrice > 0;
      const combinedAmenities = Array.from(
        new Set([...(sStay.amenities || []), ...(gStay.amenities || [])])
      );
      const combinedFreebies = Array.from(
        new Set([...(sStay.freebies || []), ...(gStay.freebies || [])])
      );
      const combinedLinks = [
        ...(sStay.bookingLinks || []),
        ...(gStay.googleMapsUri
          ? [{ provider: 'Google Maps', url: gStay.googleMapsUri, source: 'Google Places' }]
          : []),
        ...(gStay.websiteUri
          ? [{ provider: 'Property Website', url: gStay.websiteUri, source: 'Google Places' }]
          : []),
      ].filter((lnk, idx, arr) => Boolean(lnk.url) && arr.findIndex((x) => x.url === lnk.url) === idx);

      merged.push({
        ...gStay,
        id: `cmp-${gStay.hotelId || gStay.id}-${sStay.hotelId || sStay.id}`,
        sourceProvider: 'combined',
        comparedSources: ['google_places', 'stayapi'],
        verificationBadge: 'Google Places + StayAPI',
        amenities: combinedAmenities,
        freebies: combinedFreebies,
        bookingLinks: combinedLinks.length > 0 ? combinedLinks : gStay.bookingLinks,
        imageUrl: gStay.imageUrl || sStay.imageUrl,
        description: gStay.description || sStay.description,
        address: sStay.address || gStay.address || gStay.neighborhood,
        coords: hasValidCoords(gStay.coords) ? gStay.coords : sStay.coords,
        // Keep StayAPI pricing authoritative when it returns a live quote; never fabricate missing tax/price
        ...(hasStayApiQuote
          ? {
              baseStayPrice: sStay.baseStayPrice,
              totalStayPrice: sStay.totalStayPrice,
              taxAmount: sStay.taxAmount,
              taxEstimated: sStay.taxEstimated,
              taxesIncluded: sStay.taxesIncluded,
              pricePerNight: sStay.pricePerNight,
              priceType: sStay.priceType,
              sellerCurrency: sStay.sellerCurrency || gStay.sellerCurrency,
              availabilityStatus: sStay.availabilityStatus,
              additionalChargesNote: sStay.additionalChargesNote,
              retrievedAt: sStay.retrievedAt,
              providerUrl: sStay.providerUrl || gStay.googleMapsUri || gStay.providerUrl,
              bookingUrl: sStay.providerUrl || gStay.googleMapsUri || gStay.bookingUrl,
            }
          : {
              availabilityStatus: sStay.availabilityStatus,
              additionalChargesNote: sStay.additionalChargesNote,
              retrievedAt: sStay.retrievedAt,
            }),
        googlePlacesData: gStay.googlePlacesData,
        stayApiData: sStay.stayApiData,
        googleVerification: {
          verified: true,
          placeId: gStay.hotelId,
          matchedName: gStay.name,
          formattedAddress: gStay.address || gStay.neighborhood,
          distanceMeters:
            hasValidCoords(gStay.coords) && hasValidCoords(sStay.coords)
              ? Math.round(haversineMeters(gStay.coords, sStay.coords))
              : undefined,
          googleRating: gStay.googlePlacesData?.rating,
          googleReviewCount: gStay.googlePlacesData?.userRatingCount,
          googleMapsUri: gStay.googleMapsUri,
          nameSimilarity: Number(bestScore.toFixed(3)),
          status: 'verified',
          note: `Matched across Google Places API (New) and StayAPI (name similarity ${Math.round(bestScore * 100)}%).`,
        },
        providerName: 'Google Places + StayAPI',
      });
    } else {
      merged.push(gStay);
    }
  }

  for (let i = 0; i < stayApiStays.length; i++) {
    if (!usedStayApiIndices.has(i)) {
      merged.push(attachStayApiMeta(stayApiStays[i]));
    }
  }

  return { stays: merged, matchedCount };
}

function getEffectiveNightly(stay: AccommodationOption, targetCurrency: CurrencyCode, fallbackNights: number, fallbackRooms: number): number {
  const nights = Math.max(1, stay.nights ?? fallbackNights);
  const rooms = Math.max(1, stay.roomsRequired ?? fallbackRooms);
  const stayQuote = stay.stayApiData?.totalStayPrice ?? stay.totalStayPrice;
  const quoteCurrency = (stay.stayApiData?.totalStayPrice ? stay.stayApiData.currency : stay.sellerCurrency) || targetCurrency;
  if (typeof stayQuote === 'number' && stayQuote > 0) {
    return convertCurrency(stayQuote, quoteCurrency, targetCurrency) / (nights * rooms);
  }
  return stay.pricePerNight > 0 ? stay.pricePerNight : 0;
}

export async function compareStaysAcrossProviders(
  input: StayComparisonInput,
  deps: StayComparisonDeps = {}
): Promise<StayComparisonResponse> {
  const _hasGoogle = deps.hasGoogleKey ?? hasGooglePlacesKey;
  const _hasStayApi = deps.hasStayApiKey ?? hasStayApiKey;
  const _hasAviation = deps.hasAviationKey ?? hasAviationstackKey;
  const _searchGoogle = deps.searchGoogle ?? searchGooglePlacesHotels;
  const _searchStayApi = deps.searchStayApi ?? searchAndVerifyStayApiHotels;
  const _checkFlights = deps.checkFlights ?? checkAviationstackFlights;

  const destination = input.destination.trim();
  const origin = input.origin?.trim() || undefined;
  const checkin = input.checkin;
  const checkout = input.checkout;
  const adults = Math.max(1, Math.min(16, Math.round(input.adults ?? 2)));
  const rooms = Math.max(1, Math.min(8, Math.round(input.rooms ?? Math.ceil(adults / 2))));
  const currency: CurrencyCode = input.currency || 'INR';
  const includeStayApi = input.includeStayApi !== false;
  const nights = computeStayNights(checkin, checkout);
  const fallbackCoords: GeoPoint = hasValidCoords(input.fallbackCoords)
    ? input.fallbackCoords
    : { lat: 0, lng: 0, label: destination };
  const retrievedAt = new Date().toISOString();

  // 1. Google Places API (New)
  const googleTask = async (): Promise<{ stays: AccommodationOption[]; summary: StaySourceProviderSummary }> => {
    if (!_hasGoogle()) {
      return {
        stays: [],
        summary: {
          status: 'unconfigured',
          count: 0,
          code: 'UNCONFIGURED',
          message: 'Google Places API (New) key is not configured on the server.',
        },
      };
    }
    const res = await _searchGoogle(destination, checkin, checkout, adults, rooms, input.countryIso, currency);
    if (res.status === 'error') {
      return {
        stays: [],
        summary: {
          status: res.code === 'NO_RESULTS' ? 'no_results' : 'error',
          count: 0,
          code: res.code,
          message: res.message,
        },
      };
    }
    const stays = (res.hotels || [])
      .filter((h): h is GooglePlaceHotelStay => Boolean(h && h.hotelId))
      .map((h) => mapGooglePlaceStayToAccommodation(h, res.searchToken, fallbackCoords, res.checkin, res.checkout, res.rooms, currency));
    return {
      stays,
      summary: {
        status: stays.length > 0 ? 'ok' : 'no_results',
        count: stays.length,
        cached: Boolean(res.cached),
        message:
          stays.length > 0
            ? `Loaded ${stays.length} verified lodging listing${stays.length === 1 ? '' : 's'} from Google Places API (New).`
            : 'Google Places API (New) returned no lodging matches.',
      },
    };
  };

  // 2. StayAPI (optional user choice; skip Google cross-check here to avoid duplicate Google Places quota calls)
  const stayApiTask = async (): Promise<{ stays: AccommodationOption[]; summary: StaySourceProviderSummary }> => {
    if (!includeStayApi) {
      return {
        stays: [],
        summary: {
          status: 'skipped',
          count: 0,
          message: 'StayAPI turned off by choice — comparing Google Places & Aviationstack only.',
        },
      };
    }
    if (!_hasStayApi()) {
      return {
        stays: [],
        summary: {
          status: 'unconfigured',
          count: 0,
          code: 'UNCONFIGURED',
          message: 'STAYAPI_API_KEY is not configured on the server.',
        },
      };
    }
    const res = await _searchStayApi({
      destination,
      checkin,
      checkout,
      adults,
      rooms,
      currency,
      verifyWithGoogle: false,
      countryIso: input.countryIso,
      fallbackCoords,
    });
    if (res.status === 'error') {
      return {
        stays: [],
        summary: {
          status: res.code === 'NO_RESULTS' ? 'no_results' : 'error',
          count: 0,
          code: res.code,
          message: res.message,
        },
      };
    }
    const stays = Array.isArray(res.stays) ? res.stays.map(attachStayApiMeta) : [];
    return {
      stays,
      summary: {
        status: stays.length > 0 ? 'ok' : 'no_results',
        count: stays.length,
        cached: Boolean(res.cached),
        message:
          stays.length > 0
            ? `Loaded ${stays.length} hotel quote${stays.length === 1 ? '' : 's'} from StayAPI (Booking.com).`
            : 'StayAPI returned no hotel listings for these dates.',
      },
    };
  };

  // 3. Aviationstack API (arrival flight schedule context paired with stays — never fabricated as hotel data)
  const aviationTask = async (): Promise<AviationstackStayContext> => {
    const depIata = origin ? lookupIataCode(origin) : null;
    const arrIata = lookupIataCode(destination);
    if (!_hasAviation()) {
      return {
        status: 'unconfigured',
        depIata,
        arrIata,
        message: 'AVIATIONSTACK_API_KEY is not configured on the server.',
      };
    }
    if (!depIata || !arrIata) {
      return {
        status: 'no_results',
        depIata,
        arrIata,
        message: origin
          ? `No direct airport IATA code mapped for ${!depIata ? origin : destination} — flight arrival context unavailable.`
          : `Provide an origin city to pair Aviationstack arrival flight schedules with ${destination} stays.`,
      };
    }
    if (depIata === arrIata) {
      return {
        status: 'no_results',
        depIata,
        arrIata,
        message: 'Origin and destination share the same airport code.',
      };
    }
    const res = await _checkFlights(depIata, arrIata);
    if (res.status === 'ok') {
      return {
        status: 'ok',
        depIata,
        arrIata,
        count: res.count,
        airline: res.airline,
        flightNumber: res.flightNumber,
        departureTime: res.departureTime,
        arrivalTime: res.arrivalTime,
        durationMinutes: res.durationMinutes,
        message: `${res.count} scheduled flight${res.count === 1 ? '' : 's'} found (${depIata} → ${arrIata}) for stay check-in context.`,
      };
    }
    if (res.status === 'unconfigured') {
      return { status: 'unconfigured', depIata, arrIata, message: res.reason };
    }
    if (res.status === 'no_flights') {
      return { status: 'no_results', depIata, arrIata, message: res.reason };
    }
    return { status: 'error', depIata, arrIata, message: res.reason };
  };

  const [googleSettled, stayApiSettled, aviationSettled] = await Promise.allSettled([
    googleTask(),
    stayApiTask(),
    aviationTask(),
  ]);

  const googleResult =
    googleSettled.status === 'fulfilled'
      ? googleSettled.value
      : {
          stays: [] as AccommodationOption[],
          summary: {
            status: 'error' as const,
            count: 0,
            code: 'PROVIDER_ERROR',
            message: 'Google Places API (New) lookup failed unexpectedly.',
          },
        };

  const stayApiResult =
    stayApiSettled.status === 'fulfilled'
      ? stayApiSettled.value
      : {
          stays: [] as AccommodationOption[],
          summary: {
            status: 'error' as const,
            count: 0,
            code: 'PROVIDER_ERROR',
            message: 'StayAPI lookup failed unexpectedly.',
          },
        };

  const aviationContext: AviationstackStayContext =
    aviationSettled.status === 'fulfilled'
      ? aviationSettled.value
      : {
          status: 'error',
          depIata: origin ? lookupIataCode(origin) : null,
          arrIata: lookupIataCode(destination),
          message: 'Aviationstack flight arrival check failed unexpectedly.',
        };

  const { stays: mergedStays, matchedCount } = mergeStayListings(googleResult.stays, stayApiResult.stays);

  // Apply optional client-requested filters cleanly
  let filtered = mergedStays;
  if (typeof input.maxBudgetPerNight === 'number' && Number.isFinite(input.maxBudgetPerNight) && input.maxBudgetPerNight > 0) {
    filtered = filtered.filter((stay) => {
      const nightly = getEffectiveNightly(stay, currency, nights, rooms);
      return nightly > 0 && nightly <= input.maxBudgetPerNight!;
    });
  }
  if (typeof input.minRating === 'number' && Number.isFinite(input.minRating) && input.minRating > 0) {
    const threshold = input.minRating;
    filtered = filtered.filter((stay) => {
      const gRating = stay.googlePlacesData?.rating ?? (stay.sourceProvider === 'google_places' ? stay.guestScore : undefined);
      const sRating = stay.stayApiData?.rating ?? (stay.sourceProvider === 'stayapi' ? stay.guestScore : undefined);
      const sNormalized =
        typeof sRating === 'number'
          ? (stay.stayApiData?.scale ?? stay.guestScoreScale ?? 10) === 10 && threshold <= 5
            ? sRating / 2
            : sRating
          : undefined;
      const best = Math.max(gRating ?? -1, sNormalized ?? -1);
      return best >= threshold;
    });
  }
  if (input.locationQuery?.trim()) {
    const needle = input.locationQuery.trim().toLowerCase();
    filtered = filtered.filter((stay) => {
      const hay = `${stay.neighborhood || ''} ${stay.address || ''} ${stay.googlePlacesData?.address || ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }

  // Sort: prioritize combined (matched across both APIs) first when no explicit override, otherwise apply sortBy
  const sorted = [...filtered].sort((a, b) => {
    if (input.sortBy === 'rating_desc') {
      const ra = a.googlePlacesData?.rating ?? (a.stayApiData?.rating ? a.stayApiData.rating / 2 : a.rating || 0);
      const rb = b.googlePlacesData?.rating ?? (b.stayApiData?.rating ? b.stayApiData.rating / 2 : b.rating || 0);
      if (rb !== ra) return rb - ra;
    } else if (input.sortBy === 'distance_asc') {
      const da = a.nearbyAttractions?.[0]?.distanceKm ?? Infinity;
      const db = b.nearbyAttractions?.[0]?.distanceKm ?? Infinity;
      if (da !== db) return da - db;
    } else {
      const aCombined = a.sourceProvider === 'combined' ? 1 : 0;
      const bCombined = b.sourceProvider === 'combined' ? 1 : 0;
      if (bCombined !== aCombined) return bCombined - aCombined;
    }
    const pa = getEffectiveNightly(a, currency, nights, rooms) || Infinity;
    const pb = getEffectiveNightly(b, currency, nights, rooms) || Infinity;
    return pa - pb;
  });

  return {
    status: 'ok',
    includeStayApi,
    destination,
    origin,
    checkin,
    checkout,
    nights,
    rooms,
    matchedCount,
    retrievedAt,
    sources: {
      googlePlaces: googleResult.summary,
      stayApi: stayApiResult.summary,
      aviationstack: aviationContext,
    },
    stays: sorted,
  };
}
