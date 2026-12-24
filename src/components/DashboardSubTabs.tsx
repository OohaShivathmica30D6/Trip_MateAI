import { useCallback, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Filter,
  MapPin,
  Plane,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { getDestinationPhotoshootSpots } from '../data/travelContent';
import type {
  AccommodationOption,
  CurrencyCode,
  EntityReview,
  HotelGuestReview,
  HotelOfferSeller,
  StayComparisonResponse,
  StayComparisonSourceStatus,
  TravelType,
  TripPlan,
} from '../types/travel';
import { convertCurrency, formatMoney } from '../utils/budget';
import { ImageWithFallback } from './ImageWithFallback';
import { ReviewsPanel } from './ReviewsPanel';

interface StaysWeatherTabProps {
  trip: TripPlan;
  displayCurrency: CurrencyCode;
  fxConvert: (amt: number) => number;
  fxRates?: Record<CurrencyCode, number>;
  onSelectStay: (stay: AccommodationOption) => void;
  onReplaceStays?: (stays: AccommodationOption[]) => void;
  onRefreshWeather: () => void;
  weatherLoading: boolean;
  reviews?: EntityReview[];
  readOnly?: boolean;
  onNotify?: (msg: string, type?: 'info' | 'success' | 'error') => void;
  onSubmitReview?: (payload: {
    targetType: 'hotel' | 'transport';
    targetId: string;
    targetName: string;
    rating: number;
    travelType: TravelType;
    comment: string;
  }) => Promise<boolean>;
}

interface HotelErrorState {
  code: string;
  message: string;
}

interface ExpandedStayData {
  loading: boolean;
  error?: HotelErrorState;
  sellers: HotelOfferSeller[];
  reviews: HotelGuestReview[];
  averageScore?: number;
  totalReviews?: number;
  description?: string;
  reviewSource?: string;
  reviewScale?: number;
}

function getHotelInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length === 0) return 'HT';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function computeCalendarNights(checkin?: string, checkout?: string, fallbackDays = 2): number {
  if (checkin && checkout) {
    const inMs = Date.parse(`${checkin}T00:00:00Z`);
    const outMs = Date.parse(`${checkout}T00:00:00Z`);
    if (Number.isFinite(inMs) && Number.isFinite(outMs) && outMs > inMs) {
      return Math.max(1, Math.round((outMs - inMs) / (24 * 60 * 60 * 1000)));
    }
  }
  return Math.max(1, fallbackDays - 1);
}

function formatErrorTitle(code: string): string {
  if (code === 'RATE_LIMIT_EXCEEDED') return 'API Rate Limit Reached (429 RATE_LIMIT_EXCEEDED)';
  if (code === 'INVALID_API_KEY') return 'StayAPI Key Rejected (Check STAYAPI_API_KEY)';
  if (code === 'PERMISSION_DENIED') return 'Google Places API Access Denied (403 PERMISSION_DENIED)';
  if (code === 'INVALID_SEARCH_TOKEN') return 'Invalid Request Parameters (400 INVALID_ARGUMENT)';
  if (code === 'INVALID_REQUEST') return 'Invalid Search Parameters (400)';
  if (code === 'NO_RESULTS') return 'No Lodging Found (404 NO_RESULTS)';
  if (code === 'TIMEOUT') return 'Hotel Search Timed Out (504)';
  if (code === 'UNCONFIGURED') return 'API Key Required';
  return 'Live Hotel Search Unavailable';
}

function formatRetrievedTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 16).replace('T', ' ');
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export function StaysWeatherTab({
  trip,
  displayCurrency,
  fxConvert,
  fxRates,
  onSelectStay,
  onReplaceStays,
  onRefreshWeather,
  weatherLoading,
  reviews = [],
  readOnly = false,
  onNotify,
  onSubmitReview,
}: StaysWeatherTabProps) {
  const [hotelLoading, setHotelLoading] = useState(false);
  const [stayApiLoading, setStayApiLoading] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [includeStayApi, setIncludeStayApi] = useState(true);
  const [comparison, setComparison] = useState<StayComparisonResponse | null>(null);
  const [hotelError, setHotelError] = useState<HotelErrorState | null>(null);
  const [lastCached, setLastCached] = useState(false);
  const [lastProviderLabel, setLastProviderLabel] = useState<string | null>(null);
  const [expandedStayId, setExpandedStayId] = useState<string | null>(null);
  const [stayDetailsMap, setStayDetailsMap] = useState<Record<string, ExpandedStayData>>({});
  const [maxBudgetInput, setMaxBudgetInput] = useState<string>('');
  const [minRatingInput, setMinRatingInput] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<'price_asc' | 'rating_desc' | 'distance_asc'>('price_asc');
  const lastSearchKeyRef = useRef<string>('');

  const rooms = Math.max(1, Math.ceil(trip.travelers / 2));
  const nights = computeCalendarNights(trip.startDate, trip.endDate, trip.daysCount);

  const parsedMaxBudget = (() => {
    const n = Number(maxBudgetInput);
    return maxBudgetInput.trim() !== '' && Number.isFinite(n) && n > 0 ? n : undefined;
  })();
  const parsedMinRating = (() => {
    const n = Number(minRatingInput);
    return minRatingInput.trim() !== '' && Number.isFinite(n) && n > 0 ? n : undefined;
  })();
  const hasActiveFilters = Boolean(parsedMaxBudget !== undefined || parsedMinRating !== undefined || locationFilter.trim());

  const selectedStay =
    trip.accommodationOptions.find((s) => s.id === trip.selectedAccommodationId) ||
    trip.accommodationOptions[0];
  const rawAlternativeStays = trip.accommodationOptions.filter((s) => s.id !== selectedStay?.id);

  const getStayEffectiveNightlyInTripCurrency = (stay: AccommodationOption): number => {
    const stayRooms = Math.max(1, stay.roomsRequired ?? rooms);
    const stayNights = Math.max(1, stay.nights ?? nights);
    if (typeof stay.totalStayPrice === 'number' && stay.totalStayPrice > 0) {
      const conv = convertCurrency(stay.totalStayPrice, stay.sellerCurrency || trip.currency, trip.currency, fxRates);
      return conv / (stayNights * stayRooms);
    }
    return stay.pricePerNight > 0 ? stay.pricePerNight : 0;
  };

  const selectedExceedsBudget =
    parsedMaxBudget !== undefined &&
    selectedStay !== undefined &&
    (getStayEffectiveNightlyInTripCurrency(selectedStay) === 0 ||
      getStayEffectiveNightlyInTripCurrency(selectedStay) > parsedMaxBudget);

  const alternativeStays = rawAlternativeStays
    .filter((stay) => {
      if (parsedMaxBudget !== undefined) {
        const nightly = getStayEffectiveNightlyInTripCurrency(stay);
        if (!(nightly > 0) || nightly > parsedMaxBudget) return false;
      }
      if (parsedMinRating !== undefined) {
        const rawScore =
          stay.guestScore !== undefined
            ? stay.guestScoreScale === 10 && parsedMinRating <= 5
              ? stay.guestScore / 2
              : stay.guestScore
            : stay.googleVerification?.googleRating ?? (stay.rating > 0 ? stay.rating : undefined);
        if (rawScore === undefined || rawScore < parsedMinRating) return false;
      }
      if (locationFilter.trim()) {
        const needle = locationFilter.trim().toLowerCase();
        const hay = `${stay.neighborhood || ''} ${stay.address || ''} ${stay.googleVerification?.formattedAddress || ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (!hasActiveFilters && sortBy === 'price_asc' && a.sourceProvider !== 'stayapi' && b.sourceProvider !== 'stayapi') {
        return 0;
      }
      if (sortBy === 'rating_desc') {
        const ra = a.guestScore ?? a.rating ?? 0;
        const rb = b.guestScore ?? b.rating ?? 0;
        if (rb !== ra) return rb - ra;
        return (getStayEffectiveNightlyInTripCurrency(a) || Infinity) - (getStayEffectiveNightlyInTripCurrency(b) || Infinity);
      }
      if (sortBy === 'distance_asc') {
        const da = a.nearbyAttractions?.[0]?.distanceKm ?? Infinity;
        const db = b.nearbyAttractions?.[0]?.distanceKm ?? Infinity;
        if (da !== db) return da - db;
        return (getStayEffectiveNightlyInTripCurrency(a) || Infinity) - (getStayEffectiveNightlyInTripCurrency(b) || Infinity);
      }
      const pa = getStayEffectiveNightlyInTripCurrency(a) || Infinity;
      const pb = getStayEffectiveNightlyInTripCurrency(b) || Infinity;
      return pa - pb;
    });

  const convertFromStayCurrency = useCallback(
    (amount: number, sourceCurrency?: CurrencyCode): number => {
      if (sourceCurrency && sourceCurrency !== trip.currency) {
        return convertCurrency(amount, sourceCurrency, displayCurrency, fxRates);
      }
      return fxConvert(amount);
    },
    [displayCurrency, fxConvert, fxRates, trip.currency]
  );

  const computeStayBreakdown = (stay: AccommodationOption) => {
    const stayRooms = Math.max(1, stay.roomsRequired ?? rooms);
    const stayNights = Math.max(1, stay.nights ?? nights);
    if (stay.sourceProvider === 'stayapi' || (stay.sourceProvider === 'combined' && stay.stayApiData?.totalStayPrice && stay.stayApiData.totalStayPrice > 0)) {
      const cur = stay.stayApiData?.currency || stay.sellerCurrency || trip.currency;
      const totalVal = stay.stayApiData?.totalStayPrice ?? stay.totalStayPrice;
      const baseVal = stay.stayApiData?.baseStayPrice ?? stay.baseStayPrice;
      const taxVal = stay.stayApiData?.taxAmount ?? stay.taxAmount;
      const hasLiveTotal = typeof totalVal === 'number' && totalVal > 0;
      const base = hasLiveTotal
        ? typeof baseVal === 'number'
          ? baseVal
          : totalVal
        : 0;
      const total = hasLiveTotal ? totalVal : 0;
      const tax = hasLiveTotal
        ? Math.max(0, typeof taxVal === 'number' ? taxVal : total - base)
        : 0;
      const isConfirmed =
        hasLiveTotal &&
        (stay.priceType === 'confirmed' || stay.stayApiData?.priceType === 'confirmed' || stay.taxesIncluded === true || typeof taxVal === 'number');
      return {
        isLiveVerified: true,
        isIndicative: hasLiveTotal && !isConfirmed,
        isGooglePlaces: stay.sourceProvider === 'combined',
        isStayApi: true,
        hasLivePrice: hasLiveTotal,
        hasPriceEstimate: false,
        rooms: stayRooms,
        nights: stayNights,
        currency: cur,
        base,
        tax,
        total,
        basePerNight: hasLiveTotal ? base / (stayNights * stayRooms) : 0,
        totalPerNight: hasLiveTotal ? total / (stayNights * stayRooms) : 0,
        taxEstimated: stay.taxEstimated !== false,
        taxPercent: stay.taxesPercent,
        badge: stay.verificationBadge || (stay.sourceProvider === 'combined' ? ('Google Places + StayAPI' as const) : ('StayAPI Verified' as const)),
        verifyUrl: stay.providerUrl || stay.stayApiData?.providerUrl || stay.bookingUrl || stay.googleMapsUri || '',
      };
    }
    if (stay.sourceProvider === 'google_places' || stay.sourceProvider === 'combined') {
      const cur = stay.sellerCurrency || trip.currency;
      const hasLiveTotal = typeof stay.totalStayPrice === 'number' && stay.totalStayPrice > 0;
      const hasBaseEstimate = typeof stay.baseStayPrice === 'number' && stay.baseStayPrice > 0;
      if (hasLiveTotal) {
        const base = typeof stay.baseStayPrice === 'number' ? stay.baseStayPrice : stay.totalStayPrice!;
        const total = stay.totalStayPrice!;
        const tax = Math.max(0, typeof stay.taxAmount === 'number' ? stay.taxAmount : total - base);
        const isIndicative = stay.verificationBadge === 'Indicative Rate (Est. Tax)';
        return {
          isLiveVerified: !isIndicative,
          isIndicative,
          isGooglePlaces: true,
          hasLivePrice: true,
          hasPriceEstimate: false,
          rooms: stayRooms,
          nights: stayNights,
          currency: cur,
          base,
          tax,
          total,
          basePerNight: base / stayNights,
          totalPerNight: total / stayNights,
          taxEstimated: stay.taxEstimated !== false,
          taxPercent: stay.taxesPercent,
          badge:
            stay.verificationBadge ||
            (stay.taxEstimated === false ? 'Verified (Exact Taxes)' : 'Verified (Estimated Taxes)'),
          verifyUrl: stay.googleMapsUri || stay.providerUrl || stay.bookingUrl,
        };
      }
      if (hasBaseEstimate) {
        const base = stay.baseStayPrice! * stayRooms;
        return {
          isLiveVerified: true,
          isIndicative: false,
          isGooglePlaces: true,
          hasLivePrice: false,
          hasPriceEstimate: true,
          rooms: stayRooms,
          nights: stayNights,
          currency: cur,
          base,
          tax: 0,
          total: base,
          basePerNight: stay.baseStayPrice! / stayNights,
          totalPerNight: stay.baseStayPrice! / stayNights,
          taxEstimated: true,
          taxPercent: 0,
          badge: 'Google Places Verified' as const,
          verifyUrl: stay.googleMapsUri || stay.providerUrl || stay.bookingUrl,
        };
      }
      return {
        isLiveVerified: true,
        isIndicative: false,
        isGooglePlaces: true,
        hasLivePrice: false,
        hasPriceEstimate: false,
        rooms: stayRooms,
        nights: stayNights,
        currency: cur,
        base: 0,
        tax: 0,
        total: 0,
        basePerNight: 0,
        totalPerNight: 0,
        taxEstimated: true,
        taxPercent: 0,
        badge: 'Google Places Verified' as const,
        verifyUrl: stay.googleMapsUri || stay.providerUrl || stay.bookingUrl,
      };
    }
    const base = stay.pricePerNight * stayRooms * stayNights;
    const tax = base * (stay.taxesPercent / 100);
    const total = base + tax;
    return {
      isLiveVerified: false,
      isIndicative: false,
      isGooglePlaces: false,
      hasLivePrice: true,
      hasPriceEstimate: false,
      rooms: stayRooms,
      nights: stayNights,
      currency: trip.currency,
      base,
      tax,
      total,
      basePerNight: base / stayNights,
      totalPerNight: total / stayNights,
      taxEstimated: true,
      taxPercent: stay.taxesPercent,
      badge: undefined,
      verifyUrl: stay.bookingUrl,
    };
  };

  const handleSearchLiveHotels = async (force = false) => {
    const country = trip.countryCode && /^[A-Za-z]{2}$/.test(trip.countryCode) ? trip.countryCode : 'IN';
    const key = `${trip.destination.toLowerCase()}|${trip.startDate}|${trip.endDate}|${trip.travelers}|${rooms}|${country}`;
    if (!force && lastSearchKeyRef.current === key && trip.accommodationOptions.some((s) => s.sourceProvider === 'google_places')) {
      return;
    }
    lastSearchKeyRef.current = key;
    setHotelLoading(true);
    setHotelError(null);

    try {
      const res = await fetch('/api/hotels/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: trip.destination,
          checkin: trip.startDate,
          checkout: trip.endDate,
          adults: trip.travelers,
          rooms,
          country,
          currency: trip.currency,
          fallbackLat: trip.destinationCoords?.lat,
          fallbackLng: trip.destinationCoords?.lng,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        status?: string;
        code?: string;
        message?: string;
        cached?: boolean;
        stays?: AccommodationOption[];
      };
      if (res.status === 429 || data.code === 'RATE_LIMIT_EXCEEDED' || data.code === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      if (!res.ok || data.status !== 'ok' || !Array.isArray(data.stays)) {
        setHotelError({
          code: data.code || `HTTP_${res.status}`,
          message: data.message || `Could not load live hotels (HTTP ${res.status}).`,
        });
        return;
      }
      setLastCached(Boolean(data.cached));
      setLastProviderLabel('Google Places API (New)');
      onReplaceStays?.(data.stays);
      onNotify?.(
        `Loaded ${data.stays.length} verified Google Places stay${data.stays.length === 1 ? '' : 's'}${data.cached ? ' (cached)' : ''}.`,
        'success'
      );
    } catch {
      setHotelError({
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server to search Google Places stays. Please check your connection and try again.',
      });
    } finally {
      setHotelLoading(false);
    }
  };

  const handleSearchStayApi = async () => {
    const country = trip.countryCode && /^[A-Za-z]{2}$/.test(trip.countryCode) ? trip.countryCode : undefined;
    setStayApiLoading(true);
    setHotelError(null);
    try {
      const res = await fetch('/api/stayapi/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: trip.destination,
          checkin: trip.startDate,
          checkout: trip.endDate,
          adults: trip.travelers,
          rooms,
          currency: trip.currency,
          maxBudgetPerNight: parsedMaxBudget,
          minRating: parsedMinRating,
          locationQuery: locationFilter.trim() || undefined,
          sortBy,
          verifyWithGoogle: true,
          countryIso: country,
          fallbackLat: trip.destinationCoords?.lat,
          fallbackLng: trip.destinationCoords?.lng,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        status?: string;
        code?: string;
        message?: string;
        cached?: boolean;
        stays?: AccommodationOption[];
        verificationSummary?: {
          verifiedCount: number;
          conflictCount: number;
          unverifiedCount: number;
        };
      };
      if (!res.ok || data.status !== 'ok' || !Array.isArray(data.stays)) {
        setHotelError({
          code: data.code || `HTTP_${res.status}`,
          message: data.message || `Could not load hotels from StayAPI (HTTP ${res.status}).`,
        });
        return;
      }
      setLastCached(Boolean(data.cached));
      setLastProviderLabel('StayAPI + Google Places cross-check');
      onReplaceStays?.(data.stays);
      const vs = data.verificationSummary;
      const summaryText = vs
        ? ` (${vs.verifiedCount} Google-verified${vs.conflictCount > 0 ? `, ${vs.conflictCount} conflict${vs.conflictCount === 1 ? '' : 's'}` : ''})`
        : '';
      onNotify?.(
        data.stays.length > 0
          ? `Loaded ${data.stays.length} StayAPI hotel${data.stays.length === 1 ? '' : 's'}${summaryText}${data.cached ? ' (cached)' : ''}.`
          : 'No StayAPI hotels matched your budget/rating/location filters.',
        data.stays.length > 0 ? 'success' : 'info'
      );
    } catch {
      setHotelError({
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server to search StayAPI hotels. Please check your connection and try again.',
      });
    } finally {
      setStayApiLoading(false);
    }
  };

  const handleCompareAllSources = async () => {
    const country = trip.countryCode && /^[A-Za-z]{2}$/.test(trip.countryCode) ? trip.countryCode : undefined;
    setCompareLoading(true);
    setHotelError(null);
    try {
      const res = await fetch('/api/stays/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: trip.origin,
          destination: trip.destination,
          checkin: trip.startDate,
          checkout: trip.endDate,
          adults: trip.travelers,
          rooms,
          currency: trip.currency,
          includeStayApi,
          maxBudgetPerNight: parsedMaxBudget,
          minRating: parsedMinRating,
          locationQuery: locationFilter.trim() || undefined,
          sortBy,
          countryIso: country,
          fallbackLat: trip.destinationCoords?.lat,
          fallbackLng: trip.destinationCoords?.lng,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<StayComparisonResponse> & {
        code?: string;
        message?: string;
      };
      if (
        data.sources?.googlePlaces?.code === 'RATE_LIMIT_EXCEEDED' ||
        data.sources?.googlePlaces?.code === 'RESOURCE_EXHAUSTED'
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      if (!res.ok || data.status !== 'ok' || !data.sources || !Array.isArray(data.stays)) {
        setHotelError({
          code: data.code || `HTTP_${res.status}`,
          message: data.message || `Could not compare stays across providers (HTTP ${res.status}).`,
        });
        return;
      }
      const typed = data as StayComparisonResponse;
      setComparison(typed);
      setLastCached(Boolean(typed.sources.googlePlaces.cached && (!includeStayApi || typed.sources.stayApi.cached)));
      setLastProviderLabel(
        includeStayApi
          ? 'Google Places + StayAPI + Aviationstack'
          : 'Google Places + Aviationstack (StayAPI skipped)'
      );
      if (typed.stays.length > 0) {
        onReplaceStays?.(typed.stays);
        onNotify?.(
          `Compared ${typed.stays.length} stay${typed.stays.length === 1 ? '' : 's'} (Google Places: ${typed.sources.googlePlaces.count}${
            includeStayApi ? `, StayAPI: ${typed.sources.stayApi.count}` : ', StayAPI: skipped'
          }${typed.matchedCount > 0 ? `, ${typed.matchedCount} matched` : ''}).`,
          'success'
        );
      } else {
        setHotelError({
          code: typed.sources.googlePlaces.code || typed.sources.stayApi.code || 'NO_RESULTS',
          message:
            typed.sources.googlePlaces.message ||
            typed.sources.stayApi.message ||
            'No verified stays matched your dates or filters.',
        });
      }
    } catch {
      setHotelError({
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server to compare stays across APIs. Please check your connection and retry.',
      });
    } finally {
      setCompareLoading(false);
    }
  };

  const renderSourceStatusChip = (status: StayComparisonSourceStatus) => {
    if (status === 'ok') {
      return (
        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-[10px] font-semibold">
          Connected
        </span>
      );
    }
    if (status === 'skipped') {
      return (
        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold">
          Skipped
        </span>
      );
    }
    if (status === 'no_results') {
      return (
        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[10px] font-semibold">
          No Results
        </span>
      );
    }
    if (status === 'unconfigured') {
      return (
        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold">
          Not Set Up
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 text-[10px] font-semibold">
        Unavailable
      </span>
    );
  };

  const handleToggleDetails = async (stay: AccommodationOption) => {
    if (expandedStayId === stay.id) {
      setExpandedStayId(null);
      return;
    }
    setExpandedStayId(stay.id);

    // Do not duplicate fetch if already loaded for this stay
    if (stayDetailsMap[stay.id] && !stayDetailsMap[stay.id].error) {
      return;
    }

    if (!stay.hotelId) {
      setStayDetailsMap((prev) => ({
        ...prev,
        [stay.id]: {
          loading: false,
          error: {
            code: 'INVALID_SEARCH_TOKEN',
            message: 'Run a Google Places stay search first to inspect links and guest reviews.',
          },
          sellers: [],
          reviews: [],
        },
      }));
      return;
    }

    setStayDetailsMap((prev) => ({
      ...prev,
      [stay.id]: { loading: true, sellers: [], reviews: [] },
    }));

    try {
      if (stay.sourceProvider === 'stayapi') {
        const params = new URLSearchParams({
          hotelId: stay.hotelId,
          hotelName: stay.name,
          currency: trip.currency,
          adults: String(trip.travelers),
          rooms: String(rooms),
        });
        if (stay.checkIn) params.set('checkin', stay.checkIn);
        if (stay.checkOut) params.set('checkout', stay.checkOut);

        const detailsRes = await fetch(`/api/stayapi/details?${params.toString()}`);
        const detailsData = (await detailsRes.json().catch(() => ({}))) as {
          status?: string;
          code?: string;
          message?: string;
          description?: string;
          sellers?: HotelOfferSeller[];
        };
        if (!detailsRes.ok || detailsData.status !== 'ok') {
          setStayDetailsMap((prev) => ({
            ...prev,
            [stay.id]: {
              loading: false,
              error: {
                code: detailsData.code || `HTTP_${detailsRes.status}`,
                message: detailsData.message || 'Could not load StayAPI property details.',
              },
              sellers: [],
              reviews: [],
            },
          }));
          return;
        }

        const reviewsRes = await fetch(`/api/stayapi/reviews?hotelId=${encodeURIComponent(stay.hotelId)}`);
        const reviewsData = (await reviewsRes.json().catch(() => ({}))) as {
          status?: string;
          reviews?: HotelGuestReview[];
          averageScore?: number;
          totalReviews?: number;
          source?: string;
        };
        setStayDetailsMap((prev) => ({
          ...prev,
          [stay.id]: {
            loading: false,
            description: detailsData.description,
            sellers: detailsData.sellers || [],
            reviews: reviewsRes.ok && reviewsData.status === 'ok' ? reviewsData.reviews || [] : [],
            averageScore: reviewsData.averageScore,
            totalReviews: reviewsData.totalReviews,
            reviewSource: reviewsData.source || 'Booking.com (via StayAPI)',
            reviewScale: 10,
          },
        }));
        return;
      }

      const resolvedGooglePlaceId = stay.googlePlacesData?.placeId || stay.hotelId;
      const tokenParam = encodeURIComponent(stay.searchToken || 'gplaces');
      const detailsRes = await fetch(
        `/api/hotels/details?token=${tokenParam}&resultId=${encodeURIComponent(resolvedGooglePlaceId)}&currency=${encodeURIComponent(trip.currency)}`
      );
      const detailsData = (await detailsRes.json().catch(() => ({}))) as {
        status?: string;
        code?: string;
        message?: string;
        sellers?: HotelOfferSeller[];
      };

      if (detailsRes.status === 429 || detailsData.code === 'RATE_LIMIT_EXCEEDED' || detailsData.code === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }

      if (!detailsRes.ok || detailsData.status !== 'ok') {
        setStayDetailsMap((prev) => ({
          ...prev,
          [stay.id]: {
            loading: false,
            error: {
              code: detailsData.code || `HTTP_${detailsRes.status}`,
              message: detailsData.message || 'Could not load Google Maps property details.',
            },
            sellers: [],
            reviews: [],
          },
        }));
        return;
      }

      const reviewsRes = await fetch(`/api/hotels/reviews?hotelId=${encodeURIComponent(resolvedGooglePlaceId)}`);
      const reviewsData = (await reviewsRes.json().catch(() => ({}))) as {
        status?: string;
        code?: string;
        reviews?: HotelGuestReview[];
        averageScore?: number;
        totalReviews?: number;
      };
      if (reviewsRes.status === 429 || reviewsData.code === 'RATE_LIMIT_EXCEEDED' || reviewsData.code === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }

      setStayDetailsMap((prev) => ({
        ...prev,
        [stay.id]: {
          loading: false,
          sellers: detailsData.sellers || [],
          reviews: reviewsRes.ok && reviewsData.status === 'ok' ? reviewsData.reviews || [] : [],
          averageScore: reviewsData.averageScore,
          totalReviews: reviewsData.totalReviews,
          reviewSource: 'Google Maps',
          reviewScale: 5,
        },
      }));
    } catch {
      setStayDetailsMap((prev) => ({
        ...prev,
        [stay.id]: {
          loading: false,
          error: { code: 'NETWORK_ERROR', message: 'Network error while fetching seller details and reviews.' },
          sellers: [],
          reviews: [],
        },
      }));
    }
  };

  const renderBadge = (badge?: AccommodationOption['verificationBadge']) => {
    if (!badge) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[10px] font-semibold">
          <AlertTriangle className="w-3 h-3" />
          Demo Estimate
        </span>
      );
    }
    const isConflict = badge === 'StayAPI (Conflict Detected)';
    const isUnverified = badge === 'StayAPI (Location Unverified)';
    const isIndicative = badge === 'Indicative Rate (Est. Tax)';
    const isExact =
      badge === 'Verified (Exact Taxes)' ||
      badge === 'Google Places Verified' ||
      badge === 'StayAPI + Google Verified' ||
      badge === 'Google Places + StayAPI';
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
          isConflict
            ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
            : isIndicative || isUnverified
            ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
            : isExact
            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
            : 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800/70'
        }`}
      >
        {isConflict || isIndicative || isUnverified ? (
          <AlertTriangle className="w-3 h-3" />
        ) : (
          <ShieldCheck className="w-3 h-3" />
        )}
        {badge}
      </span>
    );
  };

  const renderExpandedDetails = (stay: AccommodationOption) => {
    if (expandedStayId !== stay.id) return null;
    const data = stayDetailsMap[stay.id];
    if (!data) return null;

    return (
      <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700 space-y-4 text-xs">
        {data.loading ? (
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            Fetching verified links & guest reviews from {stay.sourceProvider === 'stayapi' ? 'StayAPI' : 'Google Places'}...
          </div>
        ) : data.error ? (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200">
            <p className="font-semibold">{formatErrorTitle(data.error.code)}</p>
            <p className="mt-0.5">{data.error.message}</p>
          </div>
        ) : (
          <>
            {data.description && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <p className="font-display text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Property Description ({stay.sourceProvider === 'stayapi' ? 'StayAPI' : 'Google Places'})
                </p>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-4">
                  {data.description}
                </p>
              </div>
            )}
            <div>
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">
                Verified Booking & Property Links ({data.sellers.length})
              </h4>
              {data.sellers.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">No verified external booking links returned for this property.</p>
              ) : (
                <div className="space-y-2">
                  {data.sellers.map((s, idx) => (
                    <div
                      key={`${s.provider}-${idx}`}
                      className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{s.provider}</span>
                          {renderBadge(
                            typeof s.totalPriceAmount === 'number'
                              ? s.taxEstimated
                                ? 'Verified (Estimated Taxes)'
                                : 'Verified (Exact Taxes)'
                              : 'Google Places Verified'
                          )}
                        </div>
                        {typeof s.totalPriceAmount === 'number' && typeof s.priceAmount === 'number' ? (
                          <p className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                            Base {formatMoney(convertFromStayCurrency(s.priceAmount, s.currency), displayCurrency)} + Taxes{' '}
                            {formatMoney(convertFromStayCurrency(s.taxAmount ?? 0, s.currency), displayCurrency)} ={' '}
                            <strong className="text-slate-900 dark:text-slate-100">
                              {formatMoney(convertFromStayCurrency(s.totalPriceAmount, s.currency), displayCurrency)}
                            </strong>
                          </p>
                        ) : typeof s.priceAmount === 'number' ? (
                          <p className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                            Reported range start: {formatMoney(convertFromStayCurrency(s.priceAmount, s.currency), displayCurrency)} (check live taxes & availability)
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            Verify current nightly rates, taxes & room availability directly on the destination page.
                          </p>
                        )}
                        {s.freebies.length > 0 && (
                          <p className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                            {s.freebies.join(' · ')}
                          </p>
                        )}
                      </div>
                      <a
                        href={s.providerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-[11px] hover:opacity-90 shrink-0"
                      >
                        {s.directWithProperty ? 'Visit Official Site' : 'View on Google Maps'}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">
                {data.reviewSource || (stay.sourceProvider === 'stayapi' ? 'Booking.com (via StayAPI)' : 'Google Maps')} Guest Reviews ({data.totalReviews ?? data.reviews.length})
                {typeof data.averageScore === 'number'
                  ? ` · Avg ${data.averageScore} / ${data.reviewScale ?? (stay.sourceProvider === 'stayapi' ? 10 : 5)}`
                  : ''}
              </h4>
              {data.reviews.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  No guest reviews returned by {stay.sourceProvider === 'stayapi' ? 'StayAPI' : 'Google Places'} for this property.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {data.reviews.slice(0, 6).map((rev) => (
                    <div
                      key={rev.id}
                      className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{rev.author}</span>
                        {typeof rev.score === 'number' && (
                          <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {rev.score}
                          </span>
                        )}
                      </div>
                      {rev.title && <p className="font-medium text-slate-800 dark:text-slate-200">{rev.title}</p>}
                      {rev.comment && <p className="text-slate-600 dark:text-slate-400 line-clamp-3">{rev.comment}</p>}
                      {rev.pros && <p className="text-emerald-700 dark:text-emerald-400">+ {rev.pros}</p>}
                      {rev.cons && <p className="text-rose-700 dark:text-rose-400">- {rev.cons}</p>}
                      {(rev.source || rev.date) && (
                        <p className="text-[10px] text-slate-400">
                          {[rev.source, rev.travelerType, rev.date].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  const selectedBreakdown = selectedStay ? computeStayBreakdown(selectedStay) : null;

  return (
    <div className="space-y-8">
      {/* Multi-Source Stays & Hotels Comparison Header (Google Places + Optional StayAPI + Aviationstack) */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.12em] font-semibold tm-accent-text">
              Multi-Source Stay Comparison · Google Places · Optional StayAPI · Aviationstack
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Stays in {trip.destination} ({trip.startDate} → {trip.endDate} · {nights} night{nights === 1 ? '' : 's'})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {trip.travelers} traveler{trip.travelers > 1 ? 's' : ''} · {rooms} room{rooms > 1 ? 's' : ''}
              {lastProviderLabel
                ? ` · Source: ${lastProviderLabel}`
                : ' · Compare Google Places listings, optional StayAPI quotes, and Aviationstack arrival flights'}
              {lastCached ? ' · Served from cache' : ''}
            </p>
          </div>

          {!readOnly && onReplaceStays && (
            <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeStayApi}
                  onChange={(e) => setIncludeStayApi(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Include StayAPI as an optional source
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCompareAllSources()}
                  disabled={compareLoading || stayApiLoading || hotelLoading}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg tm-accent-bg cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${compareLoading ? 'animate-spin' : ''}`} />
                  {compareLoading
                    ? 'Comparing APIs...'
                    : includeStayApi
                    ? 'Compare All 3 APIs'
                    : 'Compare Places & Flights'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSearchLiveHotels(true)}
                  disabled={hotelLoading || stayApiLoading || compareLoading}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${hotelLoading ? 'animate-spin' : ''}`} />
                  {hotelLoading ? 'Searching...' : 'Google Places'}
                </button>
                {includeStayApi && (
                  <button
                    type="button"
                    onClick={() => void handleSearchStayApi()}
                    disabled={stayApiLoading || hotelLoading || compareLoading}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${stayApiLoading ? 'animate-spin' : ''}`} />
                    {stayApiLoading ? 'Searching...' : 'StayAPI Only'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Budget-Friendly Hotel Research Filters */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
              <Filter className="w-3 h-3" /> Max Budget / Night ({trip.currency})
            </span>
            <input
              type="number"
              min={0}
              step={100}
              value={maxBudgetInput}
              onChange={(e) => setMaxBudgetInput(e.target.value)}
              placeholder="No limit"
              className="mt-1 w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
              Min Rating (1–5 or 1–10)
            </span>
            <input
              type="number"
              min={0}
              max={10}
              step={0.5}
              value={minRatingInput}
              onChange={(e) => setMinRatingInput(e.target.value)}
              placeholder="Any rating"
              className="mt-1 w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
              Preferred Area / Neighborhood
            </span>
            <input
              type="text"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              placeholder="e.g. Old Quarter, center"
              className="mt-1 w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
              Sort Results
            </span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'price_asc' | 'rating_desc' | 'distance_asc')}
              className="mt-1 w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            >
              <option value="price_asc">Lowest verified price</option>
              <option value="rating_desc">Highest guest rating</option>
              <option value="distance_asc">Closest to attractions</option>
            </select>
          </label>
        </div>

        {/* 3-API Source Comparison Strip */}
        {comparison && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-slate-900 dark:text-slate-100">Google Places API (New)</span>
                {renderSourceStatusChip(comparison.sources.googlePlaces.status)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {comparison.sources.googlePlaces.message}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {comparison.sources.googlePlaces.count} listing{comparison.sources.googlePlaces.count === 1 ? '' : 's'}
                {comparison.matchedCount > 0 ? ` · ${comparison.matchedCount} matched w/ StayAPI` : ''}
              </p>
            </div>

            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-slate-900 dark:text-slate-100">StayAPI (Optional)</span>
                {renderSourceStatusChip(comparison.sources.stayApi.status)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {comparison.sources.stayApi.message}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {comparison.sources.stayApi.count} hotel quote{comparison.sources.stayApi.count === 1 ? '' : 's'} · live pricing &amp; availability
              </p>
            </div>

            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1">
                  <Plane className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  Aviationstack Context
                </span>
                {renderSourceStatusChip(comparison.sources.aviationstack.status)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {comparison.sources.aviationstack.status === 'ok'
                  ? `${comparison.sources.aviationstack.airline || 'Scheduled Carrier'}${
                      comparison.sources.aviationstack.flightNumber ? ` ${comparison.sources.aviationstack.flightNumber}` : ''
                    } (${comparison.sources.aviationstack.depIata} → ${comparison.sources.aviationstack.arrIata})${
                      comparison.sources.aviationstack.departureTime && comparison.sources.aviationstack.arrivalTime
                        ? ` · ${comparison.sources.aviationstack.departureTime}–${comparison.sources.aviationstack.arrivalTime}`
                        : ''
                    }${comparison.sources.aviationstack.durationMinutes ? ` · ${comparison.sources.aviationstack.durationMinutes} min` : ''}`
                  : comparison.sources.aviationstack.message}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Flight arrival schedule paired with stay check-in (not hotel rates)
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Explicit Error Banner (never silently falls back to fake demo prices) */}
      {hotelError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          <div>
            <p className="font-display font-bold text-sm">{formatErrorTitle(hotelError.code)}</p>
            <p className="mt-1 leading-relaxed">{hotelError.message}</p>
            <p className="mt-1 text-[11px] opacity-85">
              TripMate never substitutes fabricated hotel names, photos, or fake prices when live verification is unavailable.
            </p>
          </div>
        </div>
      )}

      {/* Empty State when no live stays loaded yet */}
      {!selectedStay && !hotelError && (
        <section className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] p-10 text-center space-y-3">
          <Building2 className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            No live hotels loaded yet
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Click <strong>Search Verified Hotels (StayAPI)</strong> to retrieve live prices, availability, and Booking.com ratings cross-checked against Google Places — or use <strong>Google Places Lookup</strong> for place discovery.
          </p>
        </section>
      )}

      {/* A. Selected Stay */}
      {selectedStay && selectedBreakdown && (
        <section>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[11px] uppercase tracking-[0.12em] font-semibold text-emerald-700 dark:text-emerald-400">
                Included in Your Money Budget (Tax-Inclusive Total)
              </p>
              <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50">
                Your Selected Stay
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {renderBadge(selectedBreakdown.badge)}
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {selectedBreakdown.nights} nt · {selectedBreakdown.rooms} room{selectedBreakdown.rooms > 1 ? 's' : ''}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border-2 border-emerald-500/60 dark:border-emerald-500/50 bg-white dark:bg-[#111827] overflow-hidden shadow-sm">
            <div className="grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-5 relative bg-slate-100 dark:bg-slate-800">
                <ImageWithFallback
                  src={selectedStay.imageUrl}
                  alt={`${selectedStay.name} in ${selectedStay.neighborhood}`}
                  className="w-full h-64 lg:h-full object-cover"
                  fallbackTitle={selectedStay.name}
                  fallbackInitials={getHotelInitials(selectedStay.name)}
                  fallbackStars={selectedStay.starRating}
                />
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-semibold shadow-sm">
                  Selected Stay
                </span>
                {(selectedStay.starRating || selectedStay.guestScore || selectedStay.rating > 0) && (
                  <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-black/75 text-white text-[11px] font-semibold tabular-nums backdrop-blur-xs inline-flex items-center gap-1">
                    {selectedStay.starRating ? (
                      <>
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {selectedStay.starRating}★
                      </>
                    ) : null}
                    {selectedStay.guestScore ? ` · ${selectedStay.guestScore}` : selectedStay.rating > 0 ? ` · ${selectedStay.rating}` : ''}
                  </span>
                )}
              </div>

              <div className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" />
                        {selectedStay.address || selectedStay.neighborhood || 'Location not verified'}
                        {selectedStay.providerName ? ` · via ${selectedStay.providerName}` : ''}
                      </p>
                      <h3 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                        {selectedStay.name}
                      </h3>
                      {selectedStay.sourceProvider === 'stayapi' || selectedStay.sourceProvider === 'combined' ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                            Booking.com (StayAPI):{' '}
                            <strong>
                              {typeof (selectedStay.stayApiData?.rating ?? selectedStay.guestScore) === 'number' &&
                              (selectedStay.sourceProvider === 'stayapi' || selectedStay.stayApiData?.rating !== undefined)
                                ? `${selectedStay.stayApiData?.rating ?? selectedStay.guestScore}/${selectedStay.stayApiData?.scale ?? selectedStay.guestScoreScale ?? 10}`
                                : 'Not returned'}
                            </strong>
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">|</span>
                          <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                            Google Places:{' '}
                            <strong>
                              {typeof (selectedStay.googlePlacesData?.rating ?? selectedStay.googleVerification?.googleRating) === 'number'
                                ? `${selectedStay.googlePlacesData?.rating ?? selectedStay.googleVerification?.googleRating}/5`
                                : 'Not verified'}
                            </strong>
                            {(selectedStay.googlePlacesData?.userRatingCount ?? selectedStay.googleVerification?.googleReviewCount)
                              ? ` (${(selectedStay.googlePlacesData?.userRatingCount ?? selectedStay.googleVerification?.googleReviewCount)!.toLocaleString()})`
                              : ''}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              (selectedStay.stayApiData?.availabilityStatus ?? selectedStay.availabilityStatus) === 'available'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : (selectedStay.stayApiData?.availabilityStatus ?? selectedStay.availabilityStatus) === 'unavailable'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                            }`}
                          >
                            {(selectedStay.stayApiData?.availabilityStatus ?? selectedStay.availabilityStatus) === 'available'
                              ? 'Available for selected dates'
                              : (selectedStay.stayApiData?.availabilityStatus ?? selectedStay.availabilityStatus) === 'unavailable'
                              ? 'Unavailable'
                              : 'Availability not confirmed'}
                          </span>
                        </div>
                      ) : (
                        <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                          {selectedStay.reviewLabel}
                        </p>
                      )}
                      {selectedExceedsBudget && parsedMaxBudget !== undefined && (
                        <p className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Exceeds your {formatMoney(parsedMaxBudget, trip.currency)}/night filter (or price unavailable)
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      {selectedBreakdown.hasLivePrice ? (
                        <>
                          <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                            {formatMoney(convertFromStayCurrency(selectedBreakdown.total, selectedBreakdown.currency), displayCurrency)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatMoney(convertFromStayCurrency(selectedBreakdown.totalPerNight, selectedBreakdown.currency), displayCurrency)}/rm/nt{' '}
                            {selectedStay.sourceProvider === 'stayapi'
                              ? selectedBreakdown.isIndicative
                                ? 'estimated'
                                : 'confirmed'
                              : selectedBreakdown.isIndicative
                              ? 'indicative incl. tax'
                              : 'incl. taxes'}
                          </p>
                        </>
                      ) : selectedBreakdown.hasPriceEstimate ? (
                        <>
                          <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                            {formatMoney(convertFromStayCurrency(selectedBreakdown.total, selectedBreakdown.currency), displayCurrency)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Est. from range · excl. taxes
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                            {selectedStay.sourceProvider === 'stayapi'
                              ? 'Price unavailable'
                              : selectedStay.priceLevel || 'Check live rate'}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {selectedStay.sourceProvider === 'stayapi' ? 'Verify directly' : 'via Google Maps'}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {selectedStay.conflicts && selectedStay.conflicts.length > 0 && (
                    <div className="mt-3 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-900 dark:text-rose-200 space-y-1">
                      <p className="font-semibold inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" /> Verification Conflict Detected
                      </p>
                      {selectedStay.conflicts.map((c, idx) => (
                        <p key={idx} className="text-[11px]">{c}</p>
                      ))}
                    </div>
                  )}

                  {selectedStay.editorialSummary && (
                    <p className="mt-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {selectedStay.editorialSummary}
                    </p>
                  )}

                  {/* Explicit Nightly Rate + Taxes Breakdown or Google Places Note */}
                  {selectedBreakdown.hasLivePrice || selectedBreakdown.hasPriceEstimate ? (
                    <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-900/50 rounded-xl p-3.5 border border-slate-100 dark:border-slate-800">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-slate-400">Base Rate / Night</p>
                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                          {formatMoney(convertFromStayCurrency(selectedBreakdown.basePerNight, selectedBreakdown.currency), displayCurrency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-slate-400">
                          {selectedBreakdown.isIndicative && selectedBreakdown.taxPercent > 0
                            ? `Est. Tax (${selectedBreakdown.taxPercent}% GST)`
                            : 'Taxes & Fees (Stay)'}
                        </p>
                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                          {selectedBreakdown.hasLivePrice
                            ? formatMoney(convertFromStayCurrency(selectedBreakdown.tax, selectedBreakdown.currency), displayCurrency)
                            : 'Verify live'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-slate-400">
                          {selectedBreakdown.isIndicative
                            ? `Indicative Stay (${selectedBreakdown.nights}n)`
                            : selectedBreakdown.hasLivePrice
                            ? `Total Stay (${selectedBreakdown.nights}n)`
                            : `Est. Range (${selectedBreakdown.nights}n)`}
                        </p>
                        <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                          {formatMoney(convertFromStayCurrency(selectedBreakdown.total, selectedBreakdown.currency), displayCurrency)}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                      {selectedStay.sourceProvider === 'stayapi'
                        ? 'StayAPI did not return a confirmed room price for these dates. Verify current pricing and availability directly with the property.'
                        : <>Google Places provides verified property details, ratings, photos, and guest reviews — live room rates and taxes are not returned by Places API. Open <strong>Verify Rates & Photos on Google Maps</strong> to check live pricing.</>}
                    </div>
                  )}

                  {selectedStay.sourceProvider === 'stayapi' && (selectedStay.additionalChargesNote || selectedStay.retrievedAt) && (
                    <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {selectedStay.additionalChargesNote && <span>{selectedStay.additionalChargesNote}</span>}
                      {formatRetrievedTimestamp(selectedStay.retrievedAt) && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3" /> Retrieved {formatRetrievedTimestamp(selectedStay.retrievedAt)}
                        </span>
                      )}
                    </p>
                  )}

                  {selectedStay.nearbyAttractions && selectedStay.nearbyAttractions.length > 0 && (
                    <div className="mt-3 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">Nearby attractions (Google Places): </span>
                      {selectedStay.nearbyAttractions
                        .slice(0, 3)
                        .map((a) => `${a.name} (${a.distanceKm} km)`)
                        .join(' · ')}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {selectedStay.freebies?.map((f) => (
                      <span
                        key={f}
                        className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {f}
                      </span>
                    ))}
                    {(selectedStay.amenities || []).slice(0, 6).map((amenity) => (
                      <span
                        key={amenity}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-300"
                      >
                        {amenity}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => void handleToggleDetails(selectedStay)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {expandedStayId === selectedStay.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    {expandedStayId === selectedStay.id ? 'Hide Links & Reviews' : 'View Links & Reviews'}
                  </button>

                  {selectedBreakdown.verifyUrl && (
                    <a
                      href={selectedBreakdown.verifyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
                    >
                      {selectedStay.sourceProvider === 'stayapi'
                        ? selectedStay.providerUrl
                          ? 'View Verified Booking Link'
                          : 'View on Google Maps'
                        : 'Verify Rates & Photos on Google Maps'}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
            <div className="px-5 sm:px-6 pb-5">{renderExpandedDetails(selectedStay)}</div>
          </div>
        </section>
      )}

      {/* Empty filter notice */}
      {rawAlternativeStays.length > 0 && alternativeStays.length === 0 && hasActiveFilters && (
        <section className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-5 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <p>
            No alternative hotels match your active filters
            {parsedMaxBudget !== undefined ? ` (max ${formatMoney(parsedMaxBudget, trip.currency)}/night)` : ''}. Hotels exceeding your budget are strictly hidden.
          </p>
          <button
            type="button"
            onClick={() => {
              setMaxBudgetInput('');
              setMinRatingInput('');
              setLocationFilter('');
            }}
            className="px-3 py-1.5 rounded-lg bg-amber-200/70 dark:bg-amber-900/60 font-semibold cursor-pointer hover:opacity-90"
          >
            Clear Filters
          </button>
        </section>
      )}

      {/* B. Alternative Verified Stays */}
      {alternativeStays.length > 0 && (
        <section>
          <div className="mb-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Alternative Stays ({alternativeStays.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compare verified prices, taxes/charges, and separate provider ratings. Click swap to update your Money Budget immediately.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {alternativeStays.map((stay) => {
              const bd = computeStayBreakdown(stay);
              const totalDisp = convertFromStayCurrency(bd.total, bd.currency);
              const selectedTotalDisp = selectedBreakdown
                ? convertFromStayCurrency(selectedBreakdown.total, selectedBreakdown.currency)
                : 0;
              const delta = selectedBreakdown ? totalDisp - selectedTotalDisp : 0;
              return (
                <div
                  key={stay.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="relative h-48 bg-slate-100 dark:bg-slate-800">
                      <ImageWithFallback
                        src={stay.imageUrl}
                        alt={`${stay.name} in ${stay.neighborhood}`}
                        className="w-full h-full object-cover"
                        fallbackTitle={stay.name}
                        fallbackInitials={getHotelInitials(stay.name)}
                        fallbackStars={stay.starRating}
                      />
                      <span className="absolute top-2.5 left-2.5">{renderBadge(bd.badge)}</span>
                      {(stay.starRating || stay.guestScore || stay.rating > 0) && (
                        <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-white/95 text-slate-900 text-[11px] font-bold tabular-nums shadow-sm">
                          {stay.starRating ? `${stay.starRating}★` : ''}
                          {stay.guestScore ? ` · ${stay.guestScore}` : stay.rating > 0 && !stay.starRating ? `★ ${stay.rating}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {stay.address || stay.neighborhood || 'Location not verified'}
                        {stay.providerName ? ` · via ${stay.providerName}` : ''}
                      </p>
                      <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-50">
                        {stay.name}
                      </h3>

                      {(stay.sourceProvider === 'stayapi' || stay.sourceProvider === 'combined') && (
                        <div className="mt-2 space-y-1.5 text-[11px]">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-700 dark:text-slate-200 tabular-nums">
                            <span>
                              Booking.com: <strong>{typeof (stay.stayApiData?.rating ?? (stay.sourceProvider === 'stayapi' ? stay.guestScore : undefined)) === 'number' ? `${stay.stayApiData?.rating ?? stay.guestScore}/${stay.stayApiData?.scale ?? stay.guestScoreScale ?? 10}` : 'Not returned'}</strong>
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">|</span>
                            <span>
                              Google: <strong>{typeof (stay.googlePlacesData?.rating ?? stay.googleVerification?.googleRating) === 'number' ? `${stay.googlePlacesData?.rating ?? stay.googleVerification?.googleRating}/5` : 'Not verified'}</strong>
                            </span>
                          </div>
                          <p
                            className={`inline-flex items-center px-2 py-0.5 rounded font-semibold ${
                              stay.availabilityStatus === 'available'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : stay.availabilityStatus === 'unavailable'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                            }`}
                          >
                            {stay.availabilityStatus === 'available'
                              ? 'Available for selected dates'
                              : stay.availabilityStatus === 'unavailable'
                              ? 'Unavailable'
                              : 'Availability not confirmed'}
                          </p>
                          {stay.conflicts && stay.conflicts.length > 0 && (
                            <p className="p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200">
                              <AlertTriangle className="w-3 h-3 inline mr-1" />
                              {stay.conflicts[0]}
                            </p>
                          )}
                          {stay.nearbyAttractions && stay.nearbyAttractions.length > 0 && (
                            <p className="text-slate-500 dark:text-slate-400">
                              Near: {stay.nearbyAttractions.slice(0, 2).map((a) => `${a.name} (${a.distanceKm} km)`).join(' · ')}
                            </p>
                          )}
                        </div>
                      )}

                      {(bd.hasLivePrice || bd.hasPriceEstimate) && (
                        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-900/50 rounded-lg p-2.5 border border-slate-100 dark:border-slate-800 tabular-nums">
                          <div>
                            <span className="text-slate-400 block">Base / night</span>
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {formatMoney(convertFromStayCurrency(bd.basePerNight, bd.currency), displayCurrency)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Taxes & fees</span>
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {bd.hasLivePrice
                                ? bd.tax > 0
                                  ? formatMoney(convertFromStayCurrency(bd.tax, bd.currency), displayCurrency)
                                  : stay.taxesIncluded
                                  ? 'Included'
                                  : 'May apply'
                                : 'Verify live'}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {stay.freebies?.slice(0, 2).map((f) => (
                          <span key={f} className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-[11px] text-emerald-700 dark:text-emerald-300">
                            {f}
                          </span>
                        ))}
                        {(stay.amenities || []).slice(0, 3).map((a) => (
                          <span key={a} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                            {a}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        {bd.hasLivePrice || bd.hasPriceEstimate ? (
                          <>
                            <p className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-50">
                              {formatMoney(totalDisp, displayCurrency)}
                              <span className="text-xs font-normal text-slate-500">
                                {stay.sourceProvider === 'stayapi'
                                  ? bd.isIndicative
                                    ? ' est.'
                                    : ' confirmed'
                                  : bd.isIndicative
                                  ? ' indicative'
                                  : bd.hasLivePrice
                                  ? ' total'
                                  : ' est.'}
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatMoney(convertFromStayCurrency(bd.totalPerNight, bd.currency), displayCurrency)}/rm/nt{' '}
                              {stay.sourceProvider === 'stayapi'
                                ? stay.taxesIncluded
                                  ? 'taxes incl.'
                                  : bd.tax > 0
                                  ? 'incl. reported tax'
                                  : 'extra taxes may apply'
                                : bd.isIndicative
                                ? 'est. incl. tax'
                                : bd.hasLivePrice
                                ? 'incl. taxes'
                                : 'excl. taxes'}{' '}
                              ({bd.nights}n)
                            </p>
                            {stay.sourceProvider === 'stayapi' && formatRetrievedTimestamp(stay.retrievedAt) && (
                              <p className="text-[10px] text-slate-400 tabular-nums">
                                Retrieved {formatRetrievedTimestamp(stay.retrievedAt)}
                              </p>
                            )}
                          </>
                        ) : (
                          <>
                            <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                              {stay.sourceProvider === 'stayapi'
                                ? 'Price unavailable'
                                : stay.priceLevel || 'Check live rate'}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {stay.sourceProvider === 'stayapi'
                                ? 'Verify directly with property'
                                : stay.userRatingCount
                                ? `${stay.userRatingCount.toLocaleString()} Google reviews`
                                : 'Open Google Maps for rates'}
                            </p>
                          </>
                        )}
                      </div>
                      {(bd.hasLivePrice || bd.hasPriceEstimate) && (selectedBreakdown?.hasLivePrice || selectedBreakdown?.hasPriceEstimate) && Math.round(delta) !== 0 && (
                        <span
                          className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded ${
                            delta < 0
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {delta < 0
                            ? `Saves ${formatMoney(Math.abs(delta), displayCurrency)}`
                            : `+${formatMoney(delta, displayCurrency)}`}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectStay(stay)}
                        className="flex-1 py-2 text-xs font-semibold rounded-lg tm-accent-bg cursor-pointer hover:opacity-95"
                      >
                        Swap to This Stay
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleDetails(stay)}
                        className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Links & Reviews
                      </button>
                      {bd.verifyUrl && (
                        <a
                          href={bd.verifyUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Verify Rates & Photos for ${stay.name} on Google Maps`}
                          title="Verify Rates & Photos on Google Maps"
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>

                    {renderExpandedDetails(stay)}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Weather Forecast Cards */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Weather Forecast — {trip.weather?.location || trip.destination}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {trip.weather?.sourceLabel || 'Seasonal estimate'} · Retrieved {trip.weather?.retrievedAt || '—'} ·{' '}
              {trip.weather?.freshness === 'live' ? 'Live Data' : 'Demo / Seasonal Fallback'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshWeather}
            disabled={weatherLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${weatherLoading ? 'animate-spin' : ''}`} />
            Refresh Live Weather
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">{trip.weather?.advisory || 'Weather outlook unavailable — refresh to fetch live forecast.'}</p>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          {(trip.weather?.days || []).map((d) => (
            <div
              key={d.date}
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-xs"
            >
              <p className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{(d.date || '').slice(5)}</p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">{d.condition}</p>
              <p className="mt-2 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                {d.tempMaxC}° / {d.tempMinC}°C
              </p>
              <p className="mt-1 text-slate-500 dark:text-slate-400 tabular-nums">
                Rain {d.precipitationProb}% · {d.windSpeedKmh} km/h
              </p>
              {d.rainyDayTip && (
                <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">{d.rainyDayTip}</p>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Hotel & Stay Reviews */}
      {trip.accommodationOptions.length > 0 && (
        <ReviewsPanel
          title="Community Stay Notes"
          targetType="hotel"
          options={trip.accommodationOptions.map((s) => ({ id: s.id, name: s.name }))}
          reviews={reviews}
          readOnly={readOnly}
          defaultTravelType={trip.travelType || 'friends'}
          onSubmitReview={onSubmitReview}
        />
      )}
    </div>
  );
}

interface LocalGuideTabProps {
  trip: TripPlan;
  displayCurrency: CurrencyCode;
  fxConvert: (amt: number) => number;
}

export function LocalGuideTab({ trip, displayCurrency, fxConvert }: LocalGuideTabProps) {
  const local = trip.localIntelligence;
  const photoshootSpots = getDestinationPhotoshootSpots(trip.destination);
  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          Local Intelligence — {trip.destination}
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-4xl">
          {local?.overview || 'Local travel notes for your destination.'}
        </p>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Famous Attractions
            </h3>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
              {(local?.famousAttractions || []).map((item) => (
                <li key={item}>· {item}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Hidden Gems
            </h3>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
              {(local?.hiddenGems || []).map((item) => (
                <li key={item}>· {item}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Safe & Convenient Neighborhoods
            </h3>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
              {(local?.safeNeighborhoods || []).map((item) => (
                <li key={item}>· {item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Dining & Dietary Options */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 mb-4">
          Local Cuisine, Vegetarian, Vegan & Halal Options
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(local?.restaurants || []).map((r) => (
            <div key={r.name} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {r.neighborhood} · {r.cuisine}
              </p>
              <p className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 mt-1">
                {r.name}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Try: {r.signatureDish}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {(r.dietary || []).join(' · ')} · Est.{' '}
                <span className="font-mono tabular-nums">
                  {formatMoney(fxConvert(r.estimatedMealCost), displayCurrency)}
                </span>
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Golden-Hour Photoshoot Spots */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="mb-4">
          <h3 className="font-heading text-base font-bold text-slate-900 dark:text-slate-50 inline-flex items-center gap-2">
            <Camera className="w-4 h-4 tm-accent-text" aria-hidden="true" />
            Photoshoot Spots in {trip.destination}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Recommended lighting windows, framing tips, and entry notes.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {photoshootSpots.map((spot) => (
            <div
              key={spot.name}
              className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 tm-accent-soft"
            >
              <p className="text-[11px] font-semibold tm-accent-text">
                Best at {spot.bestTime} · {spot.fee}
              </p>
              <p className="font-heading font-bold text-sm text-slate-900 dark:text-slate-100 mt-1">
                {spot.name}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                {spot.tip}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Practical Advice Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Local Transport & Travel Passes
            </h3>
            <ul className="space-y-1 text-slate-600 dark:text-slate-300">
              {(local?.localTransportAndPasses || []).map((p) => (
                <li key={p}>· {p}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Useful Phrases ({local?.languageAndPhrases?.primaryLanguage || 'Local'})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(local?.languageAndPhrases?.phrases || []).map((ph) => (
                <div key={ph.phrase} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{ph.phrase}</span>
                    <span className="text-slate-500 dark:text-slate-400 ml-2">({ph.pronunciation})</span>
                  </div>
                  <span className="text-slate-600 dark:text-slate-300">{ph.meaning}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              Currency, Seasons & Accessibility
            </h3>
            <p className="text-slate-600 dark:text-slate-300">
              <strong>{local?.localCurrencyInfo?.code || trip.currency}:</strong> {local?.localCurrencyInfo?.cashVsCard || ''} {local?.localCurrencyInfo?.tippingCustom || ''}
            </p>
            <p className="text-slate-600 dark:text-slate-300 mt-1"><strong>Best seasons:</strong> {local?.bestSeasons || '—'}</p>
            <p className="text-slate-600 dark:text-slate-300 mt-1"><strong>Accessibility:</strong> {local?.accessibilityInfo || '—'}</p>
          </div>
        </section>

        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Cultural Etiquette
            </h3>
            <ul className="space-y-1 text-slate-600 dark:text-slate-300">
              {(local?.culturalEtiquette || []).map((item) => (
                <li key={item}>· {item}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Safety & Common Scams to Avoid
            </h3>
            <ul className="space-y-1 text-slate-600 dark:text-slate-300">
              {(local?.scamsAndSafety || []).map((item) => (
                <li key={item}>· {item}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Emergency Contacts
            </h3>
            <div className="space-y-1.5">
              {(local?.emergencyContacts || []).map((e) => (
                <div key={e.label} className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  <span className="text-slate-700 dark:text-slate-200">{e.label} ({e.note})</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">{e.number}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Sources & Retrieval Dates
            </h3>
            <ul className="space-y-1">
              {(local?.sources || []).map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                  <a href={s.url} target="_blank" rel="noreferrer" className="text-[#0B5FFF] dark:text-[#60A5FA] hover:underline truncate">
                    {s.title}
                  </a>
                  <span className="shrink-0 tabular-nums text-slate-400">{s.retrievedAt}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}

export function VisaRulesTab({ trip }: { trip: TripPlan }) {
  const g = trip.internationalGuidance;
  if (!g) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-slate-600 dark:text-slate-300">
        Visa and entry guidance is currently unavailable for this itinerary. Verify official entry rules before departure.
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
        <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <p>{g.disclaimer}</p>
      </div>

      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {g.isInternational ? 'International Entry Guidance' : 'Domestic Travel Rules'} · Checked {g.lastChecked || '—'}
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 mt-1">
              {g.passportNationality} → {g.destinationCountry}
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">Visa Summary</h3>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{g.visaSummary}</p>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">Transit Rules</h3>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{g.transitRules}</p>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">Passport & ID Validity</h3>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{g.passportValidity}</p>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">Health & Travel Insurance</h3>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{g.healthAndInsurance}</p>
          </div>
          <div className="md:col-span-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">Baggage & Transfer Buffers</h3>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{g.baggageAndTransferBuffers}</p>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
            Authoritative Official Sources
          </h3>
          <div className="flex flex-wrap gap-3">
            {(g.officialLinks || []).map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-[#0B5FFF] dark:text-[#60A5FA] hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {link.title} ({link.authority})
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
