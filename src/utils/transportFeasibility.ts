import type {
  CurrencyCode,
  GeoPoint,
  TransportMode,
  TransportOption,
  UnavailableTransportMode,
} from '../types/travel';
import { haversineDistanceKm } from './tripUtils';

export interface CityCoordEntry {
  lat: number;
  lng: number;
  region: string;
  isIsland?: boolean;
  iata?: string;
  railCode?: string;
}

export const KNOWN_CITY_REGISTRY: Record<string, CityCoordEntry> = {
  // India mainland
  bangalore: { lat: 12.9716, lng: 77.5946, region: 'india_mainland', iata: 'BLR', railCode: 'SBC' },
  bengaluru: { lat: 12.9716, lng: 77.5946, region: 'india_mainland', iata: 'BLR', railCode: 'SBC' },
  chennai: { lat: 13.0827, lng: 80.2707, region: 'india_mainland', iata: 'MAA', railCode: 'MAS' },
  goa: { lat: 15.4909, lng: 73.8278, region: 'india_mainland', iata: 'GOI', railCode: 'MAO' },
  mumbai: { lat: 19.076, lng: 72.8777, region: 'india_mainland', iata: 'BOM', railCode: 'CSMT' },
  delhi: { lat: 28.6139, lng: 77.209, region: 'india_mainland', iata: 'DEL', railCode: 'NDLS' },
  'new delhi': { lat: 28.6139, lng: 77.209, region: 'india_mainland', iata: 'DEL', railCode: 'NDLS' },
  pune: { lat: 18.5204, lng: 73.8567, region: 'india_mainland', iata: 'PNQ', railCode: 'PUNE' },
  hampi: { lat: 15.335, lng: 76.46, region: 'india_mainland', railCode: 'HPT' },
  mysore: { lat: 12.2958, lng: 76.6394, region: 'india_mainland', iata: 'MYQ', railCode: 'MYS' },
  mysuru: { lat: 12.2958, lng: 76.6394, region: 'india_mainland', iata: 'MYQ', railCode: 'MYS' },
  gokarna: { lat: 14.5479, lng: 74.3188, region: 'india_mainland', railCode: 'GOK' },
  agra: { lat: 27.1767, lng: 78.0081, region: 'india_mainland', iata: 'AGR', railCode: 'AGC' },
  varanasi: { lat: 25.3176, lng: 82.9739, region: 'india_mainland', iata: 'VNS', railCode: 'BSB' },
  shimla: { lat: 31.1048, lng: 77.1734, region: 'india_mainland', iata: 'SLV', railCode: 'KLK' },
  manali: { lat: 32.2396, lng: 77.1887, region: 'india_mainland' },
  ooty: { lat: 11.4102, lng: 76.695, region: 'india_mainland', railCode: 'MTP' },
  munnar: { lat: 10.0889, lng: 77.0595, region: 'india_mainland' },
  lonavala: { lat: 18.7557, lng: 73.4091, region: 'india_mainland', railCode: 'LNL' },
  pondicherry: { lat: 11.9416, lng: 79.8083, region: 'india_mainland', iata: 'PNY', railCode: 'PDY' },
  puducherry: { lat: 11.9416, lng: 79.8083, region: 'india_mainland', iata: 'PNY', railCode: 'PDY' },
  nashik: { lat: 19.9975, lng: 73.7898, region: 'india_mainland', iata: 'ISK', railCode: 'NK' },
  jodhpur: { lat: 26.2389, lng: 73.0243, region: 'india_mainland', iata: 'JDH', railCode: 'JU' },
  ajmer: { lat: 26.4499, lng: 74.6399, region: 'india_mainland', railCode: 'AII' },
  surat: { lat: 21.1702, lng: 72.8311, region: 'india_mainland', iata: 'STV', railCode: 'ST' },
  vadodara: { lat: 22.3072, lng: 73.1812, region: 'india_mainland', iata: 'BDQ', railCode: 'BRC' },
  indore: { lat: 22.7196, lng: 75.8577, region: 'india_mainland', iata: 'IDR', railCode: 'INDB' },
  belgaum: { lat: 15.8497, lng: 74.4977, region: 'india_mainland', iata: 'IXG', railCode: 'BGM' },
  hubli: { lat: 15.3647, lng: 75.124, region: 'india_mainland', iata: 'HBX', railCode: 'UBL' },
  jaipur: { lat: 26.9124, lng: 75.7873, region: 'india_mainland', iata: 'JAI', railCode: 'JP' },
  udaipur: { lat: 24.5854, lng: 73.7125, region: 'india_mainland', iata: 'UDR', railCode: 'UDZ' },
  coorg: { lat: 12.4244, lng: 75.7382, region: 'india_mainland' },
  kerala: { lat: 9.9312, lng: 76.2673, region: 'india_mainland', iata: 'COK', railCode: 'ERS' },
  kochi: { lat: 9.9312, lng: 76.2673, region: 'india_mainland', iata: 'COK', railCode: 'ERS' },
  coimbatore: { lat: 11.0168, lng: 76.9558, region: 'india_mainland', iata: 'CJB', railCode: 'CBE' },
  madurai: { lat: 9.9252, lng: 78.1198, region: 'india_mainland', iata: 'IXM', railCode: 'MDU' },
  hyderabad: { lat: 17.385, lng: 78.4867, region: 'india_mainland', iata: 'HYD', railCode: 'SC' },
  kolkata: { lat: 22.5726, lng: 88.3639, region: 'india_mainland', iata: 'CCU', railCode: 'HWH' },
  ahmedabad: { lat: 23.0225, lng: 72.5714, region: 'india_mainland', iata: 'AMD', railCode: 'ADI' },
  vellore: { lat: 12.9165, lng: 79.1325, region: 'india_mainland', railCode: 'KPD' },
  hosur: { lat: 12.7409, lng: 77.8253, region: 'india_mainland', railCode: 'HSRA' },

  // Indian Ocean & South Asia islands
  andaman: { lat: 11.6234, lng: 92.7265, region: 'island_andaman', isIsland: true, iata: 'IXZ' },
  'port blair': { lat: 11.6234, lng: 92.7265, region: 'island_andaman', isIsland: true, iata: 'IXZ' },
  lakshadweep: { lat: 10.5667, lng: 72.6417, region: 'island_lakshadweep', isIsland: true, iata: 'AGX' },
  maldives: { lat: 4.1755, lng: 73.5093, region: 'island_maldives', isIsland: true, iata: 'MLE' },
  male: { lat: 4.1755, lng: 73.5093, region: 'island_maldives', isIsland: true, iata: 'MLE' },
  'sri lanka': { lat: 6.9271, lng: 79.8612, region: 'island_sri_lanka', isIsland: true, iata: 'CMB' },
  colombo: { lat: 6.9271, lng: 79.8612, region: 'island_sri_lanka', isIsland: true, iata: 'CMB' },
  mauritius: { lat: -20.3484, lng: 57.5522, region: 'island_mauritius', isIsland: true, iata: 'MRU' },
  seychelles: { lat: -4.6796, lng: 55.492, region: 'island_seychelles', isIsland: true, iata: 'SEZ' },

  // Southeast Asia
  bali: { lat: -8.4095, lng: 115.1889, region: 'island_bali', isIsland: true, iata: 'DPS' },
  denpasar: { lat: -8.6705, lng: 115.2126, region: 'island_bali', isIsland: true, iata: 'DPS' },
  ubud: { lat: -8.5069, lng: 115.2625, region: 'island_bali', isIsland: true, iata: 'DPS' },
  jakarta: { lat: -6.2088, lng: 106.8456, region: 'island_java', isIsland: true, iata: 'CGK' },
  lombok: { lat: -8.65, lng: 116.3249, region: 'island_lombok', isIsland: true, iata: 'LOP' },
  indonesia: { lat: -6.2088, lng: 106.8456, region: 'island_java', isIsland: true, iata: 'CGK' },
  singapore: { lat: 1.3521, lng: 103.8198, region: 'se_asia_mainland', iata: 'SIN' },
  'kuala lumpur': { lat: 3.139, lng: 101.6869, region: 'se_asia_mainland', iata: 'KUL' },
  bangkok: { lat: 13.7563, lng: 100.5018, region: 'se_asia_mainland', iata: 'BKK' },
  thailand: { lat: 13.7563, lng: 100.5018, region: 'se_asia_mainland', iata: 'BKK' },
  phuket: { lat: 7.8804, lng: 98.3923, region: 'se_asia_mainland', iata: 'HKT' },
  hanoi: { lat: 21.0278, lng: 105.8342, region: 'se_asia_mainland', iata: 'HAN' },
  'ho chi minh': { lat: 10.8231, lng: 106.6297, region: 'se_asia_mainland', iata: 'SGN' },
  saigon: { lat: 10.8231, lng: 106.6297, region: 'se_asia_mainland', iata: 'SGN' },
  'da nang': { lat: 16.0544, lng: 108.2022, region: 'se_asia_mainland', iata: 'DAD' },
  danang: { lat: 16.0544, lng: 108.2022, region: 'se_asia_mainland', iata: 'DAD' },
  'hoi an': { lat: 15.8801, lng: 108.338, region: 'se_asia_mainland', iata: 'DAD' },
  'phu quoc': { lat: 10.2899, lng: 103.984, region: 'island_vietnam', isIsland: true, iata: 'PQC' },
  'nha trang': { lat: 12.2388, lng: 109.1967, region: 'se_asia_mainland', iata: 'CXR' },
  vietnam: { lat: 21.0278, lng: 105.8342, region: 'se_asia_mainland', iata: 'HAN' },
  manila: { lat: 14.5995, lng: 120.9842, region: 'island_philippines', isIsland: true, iata: 'MNL' },
  philippines: { lat: 14.5995, lng: 120.9842, region: 'island_philippines', isIsland: true, iata: 'MNL' },

  // East Asia & Oceania
  tokyo: { lat: 35.6762, lng: 139.6503, region: 'island_japan', isIsland: true, iata: 'HND' },
  kyoto: { lat: 35.0116, lng: 135.7681, region: 'island_japan', isIsland: true, iata: 'KIX' },
  osaka: { lat: 34.6937, lng: 135.5023, region: 'island_japan', isIsland: true, iata: 'KIX' },
  japan: { lat: 35.6762, lng: 139.6503, region: 'island_japan', isIsland: true, iata: 'HND' },
  taipei: { lat: 25.033, lng: 121.5654, region: 'island_taiwan', isIsland: true, iata: 'TPE' },
  seoul: { lat: 37.5665, lng: 126.978, region: 'korea_peninsula', iata: 'ICN' },
  sydney: { lat: -33.8688, lng: 151.2093, region: 'island_australia', isIsland: true, iata: 'SYD' },
  melbourne: { lat: -37.8136, lng: 144.9631, region: 'island_australia', isIsland: true, iata: 'MEL' },
  australia: { lat: -33.8688, lng: 151.2093, region: 'island_australia', isIsland: true, iata: 'SYD' },
  auckland: { lat: -36.8485, lng: 174.7633, region: 'island_nz', isIsland: true, iata: 'AKL' },
  'new zealand': { lat: -36.8485, lng: 174.7633, region: 'island_nz', isIsland: true, iata: 'AKL' },

  // Middle East
  dubai: { lat: 25.2048, lng: 55.2708, region: 'middle_east', iata: 'DXB' },
  'abu dhabi': { lat: 24.4539, lng: 54.3773, region: 'middle_east', iata: 'AUH' },
  doha: { lat: 25.2854, lng: 51.531, region: 'middle_east', iata: 'DOH' },

  // Europe
  paris: { lat: 48.8566, lng: 2.3522, region: 'europe_mainland', iata: 'CDG' },
  rome: { lat: 41.9028, lng: 12.4964, region: 'europe_mainland', iata: 'FCO' },
  florence: { lat: 43.7696, lng: 11.2558, region: 'europe_mainland', iata: 'FLR' },
  venice: { lat: 45.4408, lng: 12.3155, region: 'europe_mainland', iata: 'VCE' },
  lyon: { lat: 45.764, lng: 4.8357, region: 'europe_mainland', iata: 'LYS' },
  milan: { lat: 45.4642, lng: 9.19, region: 'europe_mainland', iata: 'MXP' },
  amsterdam: { lat: 52.3676, lng: 4.9041, region: 'europe_mainland', iata: 'AMS' },
  berlin: { lat: 52.52, lng: 13.405, region: 'europe_mainland', iata: 'BER' },
  madrid: { lat: 40.4168, lng: -3.7038, region: 'europe_mainland', iata: 'MAD' },
  barcelona: { lat: 41.3874, lng: 2.1686, region: 'europe_mainland', iata: 'BCN' },
  zurich: { lat: 47.3769, lng: 8.5417, region: 'europe_mainland', iata: 'ZRH' },
  vienna: { lat: 48.2082, lng: 16.3738, region: 'europe_mainland', iata: 'VIE' },
  london: { lat: 51.5072, lng: -0.1276, region: 'island_uk', isIsland: true, iata: 'LHR' },
  edinburgh: { lat: 55.9533, lng: -3.1883, region: 'island_uk', isIsland: true, iata: 'EDI' },
  dublin: { lat: 53.3498, lng: -6.2603, region: 'island_ireland', isIsland: true, iata: 'DUB' },
  iceland: { lat: 64.1466, lng: -21.9426, region: 'island_iceland', isIsland: true, iata: 'KEF' },
  reykjavik: { lat: 64.1466, lng: -21.9426, region: 'island_iceland', isIsland: true, iata: 'KEF' },

  // North America
  'new york': { lat: 40.7128, lng: -74.006, region: 'north_america', iata: 'JFK' },
  nyc: { lat: 40.7128, lng: -74.006, region: 'north_america', iata: 'JFK' },
  'san francisco': { lat: 37.7749, lng: -122.4194, region: 'north_america', iata: 'SFO' },
  'los angeles': { lat: 34.0522, lng: -118.2437, region: 'north_america', iata: 'LAX' },
  toronto: { lat: 43.6532, lng: -79.3832, region: 'north_america', iata: 'YYZ' },
  honolulu: { lat: 21.3069, lng: -157.8583, region: 'island_hawaii', isIsland: true, iata: 'HNL' },
  hawaii: { lat: 21.3069, lng: -157.8583, region: 'island_hawaii', isIsland: true, iata: 'HNL' },
};

export function lookupCityEntry(place: string): CityCoordEntry | null {
  const normalized = place.toLowerCase().trim();
  if (!normalized) return null;
  if (KNOWN_CITY_REGISTRY[normalized]) return KNOWN_CITY_REGISTRY[normalized];
  // Prefer longest matching city key to avoid partial substring collisions
  const keys = Object.keys(KNOWN_CITY_REGISTRY).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (normalized.includes(key)) return KNOWN_CITY_REGISTRY[key];
  }
  return null;
}

export function lookupFallbackCoords(place: string): GeoPoint {
  const entry = lookupCityEntry(place);
  if (entry) return { lat: entry.lat, lng: entry.lng, label: place };
  return { lat: 20.5937, lng: 78.9629, label: place };
}

export function lookupIataCode(place: string): string | null {
  return lookupCityEntry(place)?.iata || null;
}

export function lookupRailStationCode(place: string): string | null {
  const trimmed = place.trim().toUpperCase();
  if (/^[A-Z]{2,5}$/.test(trimmed) && !lookupCityEntry(place)) {
    return trimmed;
  }
  return lookupCityEntry(place)?.railCode || null;
}

export interface CorridorConnectivity {
  straightLineKm: number;
  separatedByWater: boolean;
  sameRegion: boolean;
  originRegion: string | null;
  destRegion: string | null;
  hasFixedRailTunnel?: boolean;
  reason?: string;
}

export function detectCorridorConnectivity(
  origin: string,
  destination: string,
  originCoords: GeoPoint,
  destCoords: GeoPoint
): CorridorConnectivity {
  const straightLineKm = Math.round(haversineDistanceKm(originCoords, destCoords));
  const oEntry = lookupCityEntry(origin);
  const dEntry = lookupCityEntry(destination);
  const originRegion = oEntry?.region || null;
  const destRegion = dEntry?.region || null;

  if (originRegion && destRegion && originRegion === destRegion) {
    return {
      straightLineKm,
      separatedByWater: false,
      sameRegion: true,
      originRegion,
      destRegion,
    };
  }

  // Known cross-water fixed rail link: Channel Tunnel (UK <-> mainland Europe)
  const isEurostarLink =
    (originRegion === 'island_uk' && destRegion === 'europe_mainland') ||
    (originRegion === 'europe_mainland' && destRegion === 'island_uk');
  if (isEurostarLink) {
    return {
      straightLineKm,
      separatedByWater: true,
      sameRegion: false,
      originRegion,
      destRegion,
      hasFixedRailTunnel: true,
      reason: 'Separated by the English Channel (no direct public highway; rail available via Channel Tunnel).',
    };
  }

  if (originRegion && destRegion && (oEntry?.isIsland || dEntry?.isIsland)) {
    return {
      straightLineKm,
      separatedByWater: true,
      sameRegion: false,
      originRegion,
      destRegion,
      reason: `Overseas / island route (${origin} → ${destination}) — separated by water with no continuous road or direct rail link.`,
    };
  }

  if (originRegion && destRegion && originRegion !== destRegion) {
    return {
      straightLineKm,
      separatedByWater: true,
      sameRegion: false,
      originRegion,
      destRegion,
      reason: `Cross-region / international route (${origin} → ${destination}) — no continuous drivable road or direct passenger rail corridor verified.`,
    };
  }

  // Heuristic for unknown cities separated by very long distances (> 2800 km)
  if (straightLineKm > 2800) {
    return {
      straightLineKm,
      separatedByWater: true,
      sameRegion: false,
      originRegion,
      destRegion,
      reason: `Long-haul route (~${straightLineKm.toLocaleString()} km straight-line) without a verified continuous road or rail link.`,
    };
  }

  return {
    straightLineKm,
    separatedByWater: false,
    sameRegion: false,
    originRegion,
    destRegion,
  };
}

export function formatClockAdd(startHour: number, startMin: number, addMinutes: number): string {
  const total = startHour * 60 + startMin + Math.max(0, Math.round(addMinutes));
  const dayOffset = Math.floor(total / 1440);
  const rem = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(rem / 60)).padStart(2, '0');
  const mm = String(rem % 60).padStart(2, '0');
  return dayOffset > 0 ? `${hh}:${mm} (+${dayOffset})` : `${hh}:${mm}`;
}

export interface EstimatedFlightMetrics {
  distanceKm: number;
  durationMinutes: number;
  transfers: number;
  overnight: boolean;
  priceInr: number;
  emissionsKg: number;
}

export function estimateFlightMetrics(
  straightLineKm: number,
  isInternational: boolean,
  tier?: 'budget' | 'balanced' | 'luxury'
): EstimatedFlightMetrics {
  const distanceKm = Math.max(150, Math.round(straightLineKm * 1.08));
  const airTimeMin = Math.round((distanceKm / 780) * 60);
  const groundTaxiMin = 45;
  const transfers = isInternational && distanceKm >= 2400 ? 1 : distanceKm >= 6500 ? 1 : 0;
  // Realistic layover buffer for connecting international flights (never fake ~6h ground time)
  const layoverMin = transfers > 0 ? (distanceKm >= 6000 ? 195 : 150) : 0;
  const durationMinutes = Math.max(60, groundTaxiMin + airTimeMin + layoverMin);
  const overnight = durationMinutes >= 600;
  const rawInr = isInternational
    ? 6000 + Math.round(distanceKm * 2.95)
    : 2200 + Math.round(distanceKm * 3.4);
  const tierFactor = tier === 'budget' ? 0.92 : tier === 'luxury' ? 1.45 : 1.0;
  let priceInr = Math.max(2800, Math.min(85000, Math.round((rawInr * tierFactor) / 100) * 100));
  // Keep regional short/mid-haul international budget flights (e.g. BLR -> HAN/SGN/DAD) in ₹25k–₹38k round-trip (₹12.5k–₹19k/way)
  if (isInternational && tier === 'budget' && distanceKm >= 1800 && distanceKm <= 4200) {
    priceInr = Math.max(12500, Math.min(19000, priceInr));
  }
  const emissionsKg = Math.max(35, Math.round(distanceKm * 0.088));

  return { distanceKm, durationMinutes, transfers, overnight, priceInr, emissionsKg };
}

export function estimateLandMetrics(
  straightLineKm: number,
  mode: 'personal_vehicle' | 'bus' | 'train',
  extraStopsCount = 0
): {
  distanceKm: number;
  durationMinutes: number;
  overnight: boolean;
  priceInr: number;
  emissionsKg: number;
} {
  const stopKm = extraStopsCount * 45;
  const stopMin = extraStopsCount * 55;
  if (mode === 'train') {
    const distanceKm = Math.max(40, Math.round(straightLineKm * 1.18 + stopKm));
    const avgKmh = distanceKm > 900 ? 64 : distanceKm > 300 ? 62 : 55;
    const durationMinutes = Math.max(55, Math.round((distanceKm / avgKmh) * 60) + stopMin);
    const priceInr = Math.max(250, Math.round((300 + distanceKm * 1.65) / 50) * 50);
    const emissionsKg = Math.max(3, Math.round(distanceKm * 0.022));
    return { distanceKm, durationMinutes, overnight: durationMinutes >= 540, priceInr, emissionsKg };
  }
  if (mode === 'bus') {
    const distanceKm = Math.max(40, Math.round(straightLineKm * 1.24 + stopKm));
    const avgKmh = 46;
    const durationMinutes = Math.max(60, Math.round((distanceKm / avgKmh) * 60) + stopMin);
    const priceInr = Math.max(300, Math.round((350 + distanceKm * 1.9) / 50) * 50);
    const emissionsKg = Math.max(4, Math.round(distanceKm * 0.03));
    return { distanceKm, durationMinutes, overnight: durationMinutes >= 480, priceInr, emissionsKg };
  }
  const distanceKm = Math.max(30, Math.round(straightLineKm * 1.22 + stopKm));
  const avgKmh = distanceKm > 500 ? 58 : 54;
  const durationMinutes = Math.max(45, Math.round((distanceKm / avgKmh) * 60) + stopMin);
  const priceInr = Math.max(350, Math.round((distanceKm * 4.1) / 50) * 50);
  const emissionsKg = Math.max(5, Math.round(distanceKm * 0.068));
  return { distanceKm, durationMinutes, overnight: durationMinutes >= 660, priceInr, emissionsKg };
}

export function scaleFromInr(inr: number, currency: CurrencyCode): number {
  if (currency === 'INR') return Math.max(1, Math.round(inr));
  if (currency === 'VND') return Math.max(1, Math.round(inr * 300));
  if (currency === 'JPY') return Math.max(1, Math.round(inr * 1.8));
  if (currency === 'THB') return Math.max(1, Math.round(inr * 0.42));
  if (currency === 'AED') return Math.max(1, Math.round(inr * 0.044));
  if (currency === 'SGD') return Math.max(1, Math.round(inr * 0.016));
  if (currency === 'GBP') return Math.max(1, Math.round(inr * 0.0095));
  if (currency === 'EUR') return Math.max(1, Math.round(inr * 0.011));
  return Math.max(1, Math.round(inr * 0.012));
}

export interface FallbackTransportBuildInput {
  origin: string;
  destination: string;
  originCoords: GeoPoint;
  destCoords: GeoPoint;
  intermediateStops?: string[];
  currency: CurrencyCode;
  isInternational: boolean;
  tier?: 'budget' | 'balanced' | 'luxury';
  transportPreferences?: TransportMode[];
}

/**
 * Deterministic, geography-aware fallback transport builder used synchronously
 * before live API verification completes (and in offline Demo Mode).
 * NEVER fabricates impossible trains, buses, or ~6-hour self-drive routes across oceans.
 */
export function buildRealisticFallbackTransport(
  input: FallbackTransportBuildInput
): {
  transportOptions: TransportOption[];
  unavailableTransportModes: UnavailableTransportMode[];
  straightLineKm: number;
} {
  const stops = (input.intermediateStops || []).filter(Boolean).slice(0, 4);
  const stopCoords = stops.map((s) => lookupFallbackCoords(s));
  const fullRoutePoints = [input.originCoords, ...stopCoords, input.destCoords];
  const routeLabel =
    stops.length > 0
      ? `${input.origin} → ${stops.join(' → ')} → ${input.destination}`
      : `${input.origin} → ${input.destination}`;

  const connectivity = detectCorridorConnectivity(
    input.origin,
    input.destination,
    input.originCoords,
    input.destCoords
  );
  const prefs = input.transportPreferences || [];
  const transportOptions: TransportOption[] = [];
  const unavailableTransportModes: UnavailableTransportMode[] = [];

  // 1. Flight (always evaluated for >= 180 km or water-separated routes)
  if (connectivity.straightLineKm >= 180 || connectivity.separatedByWater) {
    const f = estimateFlightMetrics(
      connectivity.straightLineKm,
      input.isInternational || connectivity.separatedByWater,
      input.tier
    );
    const depH = 7;
    const depM = 30;
    transportOptions.push({
      id: 'res-flight',
      mode: 'flight',
      title: `Flight (${input.origin} → ${input.destination})`,
      provider: 'Scheduled Airline (Estimated)',
      origin: input.origin,
      destination: input.destination,
      departureTime: '07:30',
      arrivalTime: formatClockAdd(depH, depM, f.durationMinutes),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: f.durationMinutes,
      distanceKm: f.distanceKm,
      transfers: f.transfers,
      pricePerPerson: scaleFromInr(f.priceInr, input.currency),
      currency: input.currency,
      emissionsKgPerPerson: f.emissionsKg,
      convenienceScore: f.transfers === 0 ? 9.2 : 8.4,
      overnight: f.overnight,
      bookingUrl: 'https://www.google.com/travel/flights',
      freshness: 'demo_estimate',
      verificationStatus: 'unverified_estimate',
      verificationNote: 'Unverified / Estimated — live flight schedules require Aviationstack verification.',
      availabilityNote:
        f.transfers > 0
          ? `Estimated ${f.transfers}-stop international flight incl. layover buffer. Verify live fares & schedules.`
          : 'Estimated direct flight duration from great-circle distance. Verify live fares & schedules.',
      recommended: connectivity.separatedByWater || !prefs.includes('personal_vehicle'),
      routePoints: [input.originCoords, input.destCoords],
    });
  } else {
    unavailableTransportModes.push({
      mode: 'flight',
      title: 'Commercial Flight',
      status: 'unavailable',
      reason: `Route is short-haul (~${connectivity.straightLineKm} km straight-line); ground transport is faster and more practical than airport transfers.`,
      checkedBy: ['Distance Feasibility'],
    });
  }

  // 2. Rail / Train
  if (connectivity.hasFixedRailTunnel) {
    const t = estimateLandMetrics(connectivity.straightLineKm, 'train', 0);
    transportOptions.push({
      id: 'res-train',
      mode: 'train',
      title: `High-Speed Channel Rail (${input.origin} → ${input.destination})`,
      provider: 'Cross-Channel Rail (Estimated)',
      origin: input.origin,
      destination: input.destination,
      departureTime: '09:00',
      arrivalTime: formatClockAdd(9, 0, Math.min(t.durationMinutes, 210)),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: Math.min(t.durationMinutes, 210),
      distanceKm: t.distanceKm,
      transfers: 0,
      pricePerPerson: scaleFromInr(Math.max(7500, t.priceInr * 2.5), input.currency),
      currency: input.currency,
      emissionsKgPerPerson: Math.max(8, Math.round(t.emissionsKg * 0.5)),
      convenienceScore: 9.0,
      overnight: false,
      bookingUrl: 'https://www.eurostar.com/',
      freshness: 'demo_estimate',
      verificationStatus: 'unverified_estimate',
      verificationNote: 'Unverified / Estimated — confirm live rail schedules via Tavily / rail operator.',
      availabilityNote: 'Estimated cross-channel rail corridor. Verify live seat availability.',
      routePoints: fullRoutePoints,
    });
  } else if (connectivity.separatedByWater) {
    unavailableTransportModes.push({
      mode: 'train',
      title: 'Intercity Rail / Train',
      status: 'unavailable',
      reason:
        connectivity.reason ||
        `Unavailable — overseas route (${input.origin} → ${input.destination}), no direct passenger rail link.`,
      checkedBy: ['Corridor Feasibility'],
    });
  } else {
    const t = estimateLandMetrics(connectivity.straightLineKm, 'train', stops.length);
    transportOptions.push({
      id: 'res-train',
      mode: 'train',
      title: `Intercity Express Rail (${routeLabel})`,
      provider: 'National Rail (Estimated)',
      origin: input.origin,
      destination: input.destination,
      departureTime: t.overnight ? '20:30' : '07:00',
      arrivalTime: formatClockAdd(t.overnight ? 20 : 7, t.overnight ? 30 : 0, t.durationMinutes),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: t.durationMinutes,
      distanceKm: t.distanceKm,
      transfers: stops.length,
      pricePerPerson: scaleFromInr(t.priceInr, input.currency),
      currency: input.currency,
      emissionsKgPerPerson: t.emissionsKg,
      convenienceScore: t.durationMinutes <= 420 ? 8.6 : 7.8,
      overnight: t.overnight,
      bookingUrl: 'https://www.irctc.co.in/',
      freshness: 'demo_estimate',
      verificationStatus: 'unverified_estimate',
      verificationNote: 'Unverified / Estimated — rail corridor not yet verified via live search.',
      availabilityNote: 'Estimated from rail corridor distance. Verify live trains before booking.',
      recommended: stops.length > 0 && !prefs.includes('personal_vehicle'),
      routePoints: fullRoutePoints,
    });
  }

  // 3. Self-Drive & Intercity Bus
  if (connectivity.separatedByWater || (input.isInternational && connectivity.straightLineKm > 2500)) {
    const roadReason = connectivity.separatedByWater
      ? connectivity.reason ||
        `No continuous driving route — ${input.origin} to ${input.destination} is separated by water or border restriction.`
      : `Impractical cross-border overland route (${connectivity.straightLineKm.toLocaleString()} km straight-line across multiple international borders); fly instead.`;
    unavailableTransportModes.push({
      mode: 'personal_vehicle',
      title: 'Self-Drive / Road Trip',
      status: 'unavailable',
      reason: roadReason,
      checkedBy: ['Corridor Feasibility'],
    });
    unavailableTransportModes.push({
      mode: 'bus',
      title: 'Intercity Coach / Bus',
      status: 'unavailable',
      reason: roadReason,
      checkedBy: ['Corridor Feasibility'],
    });
  } else {
    const r = estimateLandMetrics(connectivity.straightLineKm, 'personal_vehicle', stops.length);
    const b = estimateLandMetrics(connectivity.straightLineKm, 'bus', stops.length);
    transportOptions.push({
      id: 'res-road',
      mode: 'personal_vehicle',
      title: stops.length > 0 ? `Scenic Road Trip via ${stops.join(', ')}` : `Self-Drive / Road Trip`,
      provider: 'Estimated Highway Route',
      origin: input.origin,
      destination: input.destination,
      departureTime: '06:30',
      arrivalTime: formatClockAdd(6, 30, r.durationMinutes),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: r.durationMinutes,
      distanceKm: r.distanceKm,
      transfers: 0,
      pricePerPerson: scaleFromInr(r.priceInr, input.currency),
      currency: input.currency,
      emissionsKgPerPerson: r.emissionsKg,
      convenienceScore: r.durationMinutes <= 480 ? 8.6 : 7.0,
      overnight: r.overnight,
      bookingUrl: 'https://www.openstreetmap.org/',
      freshness: 'demo_estimate',
      verificationStatus: 'unverified_estimate',
      verificationNote: 'Unverified / Estimated — live OpenRouteService driving route not yet checked.',
      availabilityNote: 'Estimated fuel & highway tolls per traveler from straight-line distance.',
      recommended: prefs.includes('personal_vehicle'),
      routePoints: fullRoutePoints,
    });
    transportOptions.push({
      id: 'res-bus',
      mode: 'bus',
      title: `Intercity AC Coach${stops.length > 0 ? ` (via ${stops[0]})` : ''}`,
      provider: 'Express Coach Operator (Estimated)',
      origin: input.origin,
      destination: input.destination,
      departureTime: b.overnight ? '21:00' : '08:00',
      arrivalTime: formatClockAdd(b.overnight ? 21 : 8, 0, b.durationMinutes),
      departureTimezone: 'Local',
      arrivalTimezone: 'Local',
      durationMinutes: b.durationMinutes,
      distanceKm: b.distanceKm,
      transfers: 0,
      pricePerPerson: scaleFromInr(b.priceInr, input.currency),
      currency: input.currency,
      emissionsKgPerPerson: b.emissionsKg,
      convenienceScore: b.durationMinutes <= 540 ? 7.4 : 6.4,
      overnight: b.overnight,
      bookingUrl: 'https://www.openstreetmap.org/',
      freshness: 'demo_estimate',
      verificationStatus: 'unverified_estimate',
      verificationNote: 'Unverified / Estimated — live coach schedules & ORS route not yet checked.',
      availabilityNote: 'Estimated bus fare & duration. Verify live coach timings before booking.',
      routePoints: fullRoutePoints,
    });
  }

  return {
    transportOptions,
    unavailableTransportModes,
    straightLineKm: connectivity.straightLineKm,
  };
}
