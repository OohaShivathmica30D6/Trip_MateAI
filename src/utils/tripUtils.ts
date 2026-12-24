import type {
  ActivityItem,
  CurrencyCode,
  DistanceUnit,
  GeoPoint,
  ParsedTripIntent,
  PlanTier,
  TransportMode,
  TravelPace,
  TravelType,
  TripPlan,
} from '../types/travel';

const KNOWN_INTERNATIONAL_DESTINATIONS = new Set([
  'japan', 'tokyo', 'kyoto', 'osaka', 'paris', 'rome', 'france', 'italy',
  'london', 'uk', 'united kingdom', 'singapore', 'bangkok', 'thailand', 'phuket',
  'dubai', 'abu dhabi', 'uae', 'switzerland', 'zurich', 'bali', 'indonesia', 'ubud', 'jakarta',
  'new york', 'nyc', 'san francisco', 'los angeles', 'usa', 'united states', 'europe',
  'spain', 'barcelona', 'madrid', 'amsterdam', 'netherlands', 'germany', 'berlin',
  'korea', 'south korea', 'seoul', 'vietnam', 'hanoi', 'ho chi minh', 'ho chi minh city',
  'saigon', 'da nang', 'danang', 'hoi an', 'hue', 'ha long', 'halong', 'nha trang',
  'phu quoc', 'sapa', 'da lat', 'dalat', 'malaysia', 'kuala lumpur', 'sri lanka', 'colombo',
  'maldives', 'male', 'nepal', 'kathmandu', 'bhutan', 'cambodia', 'siem reap', 'laos',
  'philippines', 'manila', 'australia', 'sydney', 'melbourne', 'new zealand', 'auckland',
  'canada', 'toronto', 'turkey', 'istanbul', 'greece', 'athens', 'santorini',
  'portugal', 'lisbon', 'austria', 'vienna', 'prague', 'czech', 'hungary', 'budapest',
  'china', 'hong kong', 'taiwan', 'taipei', 'mauritius', 'seychelles', 'doha', 'qatar',
]);

const CITY_COUNTRY_MAP: Record<string, string> = {
  // India
  bangalore: 'IN', bengaluru: 'IN', goa: 'IN', mumbai: 'IN', delhi: 'IN',
  'new delhi': 'IN', jaipur: 'IN', kerala: 'IN', kochi: 'IN', hyderabad: 'IN',
  chennai: 'IN', kolkata: 'IN', pune: 'IN', udaipur: 'IN', manali: 'IN',
  india: 'IN', coorg: 'IN', pondicherry: 'IN', puducherry: 'IN', ahmedabad: 'IN',
  surat: 'IN', indore: 'IN', agra: 'IN', varanasi: 'IN', shimla: 'IN',
  ooty: 'IN', munnar: 'IN', mysore: 'IN', mysuru: 'IN', hampi: 'IN',
  gokarna: 'IN', madurai: 'IN', coimbatore: 'IN', jodhpur: 'IN', rishikesh: 'IN',
  haridwar: 'IN', dehradun: 'IN', darjeeling: 'IN', gangtok: 'IN', andaman: 'IN',
  'port blair': 'IN', lakshadweep: 'IN', lonavala: 'IN', nashik: 'IN', vadodara: 'IN',
  // Vietnam
  vietnam: 'VN', hanoi: 'VN', 'ho chi minh': 'VN', 'ho chi minh city': 'VN',
  saigon: 'VN', 'da nang': 'VN', danang: 'VN', 'hoi an': 'VN', hue: 'VN',
  'ha long': 'VN', halong: 'VN', 'nha trang': 'VN', 'phu quoc': 'VN',
  sapa: 'VN', 'da lat': 'VN', dalat: 'VN',
  // Asia & Middle East
  japan: 'JP', tokyo: 'JP', kyoto: 'JP', osaka: 'JP',
  singapore: 'SG',
  dubai: 'AE', 'abu dhabi': 'AE', uae: 'AE',
  doha: 'QA', qatar: 'QA',
  bangkok: 'TH', phuket: 'TH', thailand: 'TH',
  bali: 'ID', ubud: 'ID', denpasar: 'ID', jakarta: 'ID', indonesia: 'ID',
  malaysia: 'MY', 'kuala lumpur': 'MY',
  'sri lanka': 'LK', colombo: 'LK',
  maldives: 'MV', male: 'MV',
  nepal: 'NP', kathmandu: 'NP',
  bhutan: 'BT',
  cambodia: 'KH', 'siem reap': 'KH',
  laos: 'LA',
  philippines: 'PH', manila: 'PH',
  korea: 'KR', 'south korea': 'KR', seoul: 'KR',
  china: 'CN', 'hong kong': 'HK', taiwan: 'TW', taipei: 'TW',
  // Europe & UK
  paris: 'FR', lyon: 'FR', france: 'FR',
  rome: 'IT', florence: 'IT', venice: 'IT', milan: 'IT', italy: 'IT',
  london: 'GB', edinburgh: 'GB', uk: 'GB', 'united kingdom': 'GB',
  spain: 'ES', barcelona: 'ES', madrid: 'ES',
  amsterdam: 'NL', netherlands: 'NL',
  germany: 'DE', berlin: 'DE',
  switzerland: 'CH', zurich: 'CH',
  austria: 'AT', vienna: 'AT',
  portugal: 'PT', lisbon: 'PT',
  greece: 'GR', athens: 'GR', santorini: 'GR',
  turkey: 'TR', istanbul: 'TR',
  prague: 'CZ', czech: 'CZ',
  hungary: 'HU', budapest: 'HU',
  // Americas & Oceania
  'new york': 'US', nyc: 'US', 'san francisco': 'US', 'los angeles': 'US', usa: 'US', 'united states': 'US',
  canada: 'CA', toronto: 'CA',
  australia: 'AU', sydney: 'AU', melbourne: 'AU',
  'new zealand': 'NZ', auckland: 'NZ',
  mauritius: 'MU', seychelles: 'SC',
};

const SORTED_COUNTRY_KEYS = Object.keys(CITY_COUNTRY_MAP).sort((a, b) => b.length - a.length);

export function inferCountryCode(place?: string | null): string | null {
  const normalized = (place || '').toLowerCase().trim();
  if (!normalized) return null;
  if (CITY_COUNTRY_MAP[normalized]) return CITY_COUNTRY_MAP[normalized];
  for (const key of SORTED_COUNTRY_KEYS) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[^a-z])${escaped}(?:$|[^a-z])`, 'i').test(normalized)) {
      return CITY_COUNTRY_MAP[key];
    }
  }
  return null;
}

export function isCrossCountryTrip(
  origin?: string | null,
  destination?: string | null
): {
  isInternational: boolean;
  classification: 'DOMESTIC' | 'INTERNATIONAL' | 'UNVERIFIED';
  originCountry: string | null;
  destCountry: string | null;
} {
  const originCountry = inferCountryCode(origin);
  const destCountry = inferCountryCode(destination);
  const destLower = (destination || '').toLowerCase().trim();
  const isKnownIntlDest =
    KNOWN_INTERNATIONAL_DESTINATIONS.has(destLower) ||
    Array.from(KNOWN_INTERNATIONAL_DESTINATIONS).some((k) => {
      const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^a-z])${escaped}(?:$|[^a-z])`, 'i').test(destLower);
    });

  if (originCountry && destCountry) {
    const isInternational = originCountry !== destCountry;
    return {
      isInternational,
      classification: isInternational ? 'INTERNATIONAL' : 'DOMESTIC',
      originCountry,
      destCountry,
    };
  }
  if (isKnownIntlDest && originCountry === 'IN') {
    return {
      isInternational: true,
      classification: 'INTERNATIONAL',
      originCountry,
      destCountry,
    };
  }
  return {
    isInternational: isKnownIntlDest && originCountry !== destCountry,
    classification: 'UNVERIFIED',
    originCountry,
    destCountry,
  };
}

export function classifyTripScope(
  origin?: string | null,
  destination?: string | null
): {
  isInternational: boolean;
  classification: 'DOMESTIC' | 'INTERNATIONAL' | 'UNVERIFIED';
  originCountry: string | null;
  destCountry: string | null;
} {
  return isCrossCountryTrip(origin, destination);
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function diffDaysInclusive(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T12:00:00Z`).getTime();
  const e = new Date(`${endDate}T12:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  return Math.round((e - s) / 86_400_000) + 1;
}

export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatDistance(km: number, unit: DistanceUnit = 'km'): string {
  const safe = Math.max(0, km);
  if (unit === 'mi') {
    return `${(safe * 0.621371).toFixed(safe >= 100 ? 0 : 1)} mi`;
  }
  return `${safe.toFixed(safe >= 100 ? 0 : 1)} km`;
}

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Nearest-neighbor route optimizer for daily sightseeing activities.
 * Keeps the first scheduled stop as anchor and reorders subsequent stops to minimize total distance.
 */
export function optimizeActivityRoute(activities: ActivityItem[]): {
  optimized: ActivityItem[];
  beforeKm: number;
  afterKm: number;
  savedKm: number;
} {
  if (activities.length <= 2) {
    const dist = activities.length === 2 ? haversineDistanceKm(activities[0].coords, activities[1].coords) : 0;
    return {
      optimized: [...activities],
      beforeKm: Number(dist.toFixed(2)),
      afterKm: Number(dist.toFixed(2)),
      savedKm: 0,
    };
  }

  const totalDistance = (list: ActivityItem[]) =>
    list.slice(0, -1).reduce((sum, curr, idx) => sum + haversineDistanceKm(curr.coords, list[idx + 1].coords), 0);

  const beforeKm = totalDistance(activities);
  const remaining = [...activities];
  const ordered: ActivityItem[] = [remaining.shift()!];

  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineDistanceKm(last.coords, remaining[i].coords);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }

  // Re-assign original time slots cleanly in chronological order so schedules stay coherent
  const timeSlots = activities.map((a) => ({ startTime: a.startTime, endTime: a.endTime }));
  const optimized = ordered.map((item, idx) => ({
    ...item,
    startTime: timeSlots[idx].startTime,
    endTime: timeSlots[idx].endTime,
  }));

  const afterKm = totalDistance(optimized);
  return {
    optimized,
    beforeKm: Number(beforeKm.toFixed(2)),
    afterKm: Number(afterKm.toFixed(2)),
    savedKm: Number(Math.max(0, beforeKm - afterKm).toFixed(2)),
  };
}

/**
 * Natural-language travel intent extractor (works offline & deterministic, augmented by Gemini when live).
 */
export function parseNaturalLanguageIntent(
  prompt: string,
  defaults?: { origin?: string; currency?: CurrencyCode; passportNationality?: string; startDate?: string }
): ParsedTripIntent {
  const text = prompt.trim();
  const lower = text.toLowerCase();

  // Origin / Destination extraction
  let origin = defaults?.origin || '';
  let destination = '';
  const fromToMatch = text.match(/from\s+([A-Za-z\s]+?)\s+to\s+([A-Za-z\s]+?)(?=\s+(?:via|stopping|stopover|stop\s+(?:at|in)|through|under|with|for|in|by|on|during|\d)|[,.]|$)/i);
  if (fromToMatch) {
    origin = titleCase(fromToMatch[1].trim());
    destination = titleCase(fromToMatch[2].trim());
  } else {
    const toMatch = text.match(/(?:trip|travel|fly|go|visit|compare.*?)\s+to\s+([A-Za-z\s]+?)(?=\s+(?:via|stopping|stopover|stop\s+(?:at|in)|through|under|with|for|in|by|on|during|\d)|[,.]|$)/i);
    if (toMatch) {
      destination = titleCase(toMatch[1].trim());
    } else {
      const barePairMatch = text.match(
        /(?:^|\b(?:days?|nights?|trip|plan|itinerary|budget)\s+)([A-Za-z][A-Za-z\s]{1,28}?)\s*(?:\bto\b|->|→)\s*([A-Za-z][A-Za-z\s]{1,28}?)(?=\s+(?:via|stopping|stopover|stop\s+(?:at|in)|through|under|with|for|in|by|on|during|budget|\d)|[,.]|$)/i
      );
      if (barePairMatch) {
        const candOrigin = barePairMatch[1].trim();
        const candDest = barePairMatch[2].trim();
        const stopWords = /^(?:i|we|want|wants|like|need|how|best|way|ways|places?|guide|going|try|see|eat|plan|trip)$/i;
        if (candOrigin && candDest && !stopWords.test(candOrigin.split(/\s+/)[0]) && !stopWords.test(candDest.split(/\s+/)[0])) {
          origin = origin || titleCase(candOrigin);
          destination = titleCase(candDest);
        }
      }
    }
  }

  // Special case: "weekend road trip"
  if (!destination && /weekend road trip/i.test(lower)) {
    origin = origin || 'Bangalore';
    destination = 'Coorg';
  }

  // Intermediate journey / stops extraction (e.g., "via Pune", "stopping at Hampi", "with a stop in Mysore")
  const intermediateStops: string[] = [];
  const stopMatch = text.match(
    /(?:\bvia\b|\bstopping\s+(?:at|in|by)\b|\bstop(?:over)?\s+(?:at|in)\b|\bthrough\b)\s+([A-Za-z\s,&]+?)(?=\s+(?:under|for|with|in\s+\d|by|on|during|\d)|[.!?]|$)/i
  );
  if (stopMatch) {
    const rawStops = stopMatch[1]
      .split(/\s*(?:,|&|\band\b)\s*/i)
      .map((s) => titleCase(s.trim()))
      .filter((s) => s.length >= 2 && s.toLowerCase() !== origin.toLowerCase() && s.toLowerCase() !== destination.toLowerCase());
    for (const stop of rawStops) {
      if (!intermediateStops.some((x) => x.toLowerCase() === stop.toLowerCase())) {
        intermediateStops.push(stop);
      }
    }
  }

  // Days count
  let daysCount = 0;
  const daysMatch = lower.match(/(\d+)\s*[-\s]?\s*day/);
  if (daysMatch) {
    daysCount = Math.min(21, Math.max(1, parseInt(daysMatch[1], 10)));
  } else if (/weekend/.test(lower)) {
    daysCount = 3;
  } else if (/week\b/.test(lower)) {
    daysCount = 7;
  }

  // Travelers & Travel Type
  let travelers = 0;
  let travelType: TravelType = 'couple';
  if (/\bhoneymoon\b/.test(lower)) {
    travelers = 2;
    travelType = 'honeymoon';
  } else if (/\b(?:couple|two people|2 people|two travelers|for two|2 adults|duo|partner)\b/.test(lower)) {
    travelers = 2;
    travelType = 'couple';
  } else if (/\bfamily|kids|children|parents\b/.test(lower)) {
    travelers = 4;
    travelType = 'family';
  } else if (/\bfriends|squad|boys|girls|gang|bachelor\b/.test(lower)) {
    travelers = 4;
    travelType = 'friends';
  } else if (/\bbusiness|work trip|conference|corporate\b/.test(lower)) {
    travelers = 1;
    travelType = 'business';
  } else if (/\bsenior|elderly|retired\b/.test(lower)) {
    travelers = 2;
    travelType = 'seniors';
  } else if (/\bsolo|one person|1 person|alone\b/.test(lower)) {
    travelers = 1;
    travelType = 'solo';
  } else if (/\bgroup\b/.test(lower)) {
    travelers = 6;
    travelType = 'group';
  }

  const tMatch = lower.match(/(\d+)\s*(?:people|persons|travelers|travellers|adults|friends|guests)/);
  if (tMatch) {
    travelers = Math.min(16, Math.max(1, parseInt(tMatch[1], 10)));
    if (travelers === 1) travelType = 'solo';
    else if (/\bfriends\b/.test(lower)) travelType = 'friends';
    else if (travelers >= 5) travelType = 'group';
  }

  // Currency & Budget extraction
  let currency: CurrencyCode = defaults?.currency || 'INR';
  let budgetCap = 0;

  if (/₹|\binr\b|rupee/.test(lower)) currency = 'INR';
  else if (/€|\beur\b|euro/.test(lower)) currency = 'EUR';
  else if (/¥|\bjpy\b|yen/.test(lower)) currency = 'JPY';
  else if (/£|\bgbp\b|pound/.test(lower)) currency = 'GBP';
  else if (/\$|\busd\b|dollar/.test(lower)) currency = 'USD';

  const budgetMatch = text.match(/(?:under|budget|within|max|below|around)\s*(?:₹|\$|€|£|¥|INR|USD|EUR|GBP|JPY)?\s*([\d,]+(?:\.\d+)?)\s*(k)?/i);
  if (budgetMatch) {
    const rawNum = parseFloat(budgetMatch[1].replace(/,/g, ''));
    budgetCap = budgetMatch[2] ? rawNum * 1000 : rawNum;
  } else {
    const symMatch = text.match(/(₹|\$|€|£|¥)\s*([\d,]+(?:\.\d+)?)\s*(k)?/i);
    if (symMatch) {
      const rawNum = parseFloat(symMatch[2].replace(/,/g, ''));
      budgetCap = symMatch[3] ? rawNum * 1000 : rawNum;
    }
  }

  // Tier & Pace
  let tier: PlanTier = 'balanced';
  if (/\b(?:cheap|affordable|budget|backpack|low[\s-]cost|economy)\b/.test(lower)) tier = 'budget';
  else if (/\b(?:luxury|premium|5[\s-]?star|upscale|honeymoon)\b/.test(lower)) tier = 'luxury';

  let pace: TravelPace = 'moderate';
  if (/\b(?:relaxed|slow|chill|easy|leisurely)\b/.test(lower)) pace = 'relaxed';
  else if (/\b(?:packed|fast|intense|everything|maximum)\b/.test(lower)) pace = 'packed';

  // Dietary & Accessibility
  const dietaryPreferences: string[] = [];
  if (/vegetarian|\bveg\b/.test(lower)) dietaryPreferences.push('Vegetarian');
  if (/vegan/.test(lower)) dietaryPreferences.push('Vegan');
  if (/halal/.test(lower)) dietaryPreferences.push('Halal');
  if (/gluten[\s-]?free/.test(lower)) dietaryPreferences.push('Gluten-free');

  let accessibilityNeeds = '';
  if (/wheelchair|accessible|step[\s-]?free|mobility/.test(lower)) {
    accessibilityNeeds = 'Step-free access & wheelchair-friendly transit prioritized';
  } else if (/senior|elderly/.test(lower)) {
    accessibilityNeeds = 'Minimal stairs, comfortable transit transfers, slower pacing';
  }

  // Interests
  const interests: string[] = [];
  if (/beach|coast|island/.test(lower)) interests.push('Beaches');
  if (/food|culinary|cuisine|street food|cafe/.test(lower)) interests.push('Food & Dining');
  if (/history|heritage|museum|temple|fort|architecture/.test(lower)) interests.push('Culture & Heritage');
  if (/scenic|road trip|mountain|nature|hiking|waterfall/.test(lower)) interests.push('Nature & Scenic Stops');
  if (/family|kid|disneyland|theme park/.test(lower)) interests.push('Family Friendly');
  if (/shopping|market|fashion/.test(lower)) interests.push('Shopping');
  if (/nightlife|party|club|bar/.test(lower)) interests.push('Nightlife');
  if (interests.length === 0) interests.push('Sightseeing', 'Local Cuisine');

  // Transport preferences
  const transportPreferences: TransportMode[] = [];
  if (/flight|fly|plane|air/.test(lower)) transportPreferences.push('flight');
  if (/train|rail|shinkansen|tgv|eurostar/.test(lower)) transportPreferences.push('train');
  if (/bus|coach|volvo/.test(lower)) transportPreferences.push('bus');
  if (/road trip|car|drive|self[\s-]?drive/.test(lower)) transportPreferences.push('personal_vehicle', 'rental_car');
  if (/scooter|bike|motorcycle/.test(lower)) transportPreferences.push('motorcycle_scooter');
  if (/ferry|boat|cruise/.test(lower)) transportPreferences.push('ferry');
  if (transportPreferences.length === 0) transportPreferences.push('flight', 'train', 'bus');

  const crossCountry = isCrossCountryTrip(origin || 'Bangalore', destination);
  const isInternational = crossCountry.isInternational;

  // If destination is international and no explicit currency mentioned, keep INR or USD neatly
  if (isInternational && !defaults?.currency && !/₹|\binr\b|rupee|€|\beur\b|\$|\busd\b/.test(lower)) {
    currency = 'INR';
  }

  // Dates
  const today = new Date();
  today.setUTCDate(today.getUTCDate() + 14);
  const startDate = defaults?.startDate || today.toISOString().slice(0, 10);
  const resolvedDays = daysCount || 5;
  const endDate = addDaysIso(startDate, resolvedDays - 1);

  // Missing essential info prompts
  const missingFields: ParsedTripIntent['missingFields'] = [];
  if (!origin) {
    missingFields.push({
      field: 'origin',
      question: 'Which city are you departing from?',
      suggestions: ['Bangalore', 'Mumbai', 'Delhi', 'Paris'],
    });
  }
  if (!destination) {
    missingFields.push({
      field: 'destination',
      question: 'Where would you like to travel?',
      suggestions: ['Goa', 'Japan', 'Rome', 'Delhi'],
    });
  }
  if (!daysCount) {
    missingFields.push({
      field: 'daysCount',
      question: 'How many days is your trip?',
      suggestions: ['3 days', '5 days', '7 days', '10 days'],
    });
  }
  if (!travelers) {
    missingFields.push({
      field: 'travelers',
      question: 'How many travelers are going?',
      suggestions: ['1 (Solo)', '2 (Couple)', '4 (Family)'],
    });
  }
  if (!budgetCap) {
    missingFields.push({
      field: 'budgetCap',
      question: `What is your target total budget (${currency})?`,
      suggestions:
        currency === 'INR'
          ? ['₹15,000', '₹40,000', '₹1,20,000']
          : currency === 'EUR'
          ? ['€800', '€1,500', '€3,000']
          : ['$1,000', '$2,500', '$5,000'],
    });
  }

  return {
    rawPrompt: text,
    origin: origin || 'Bangalore',
    destination: destination || 'Goa',
    intermediateStops: intermediateStops.slice(0, 4),
    daysCount: resolvedDays,
    startDate,
    endDate,
    travelers: travelers || 2,
    budgetCap: budgetCap || (isInternational ? (currency === 'INR' ? 180000 : 2800) : currency === 'INR' ? 25000 : 600),
    currency,
    tier,
    pace,
    travelType,
    interests,
    dietaryPreferences,
    accessibilityNeeds,
    transportPreferences,
    passportNationality: defaults?.passportNationality || 'India',
    isInternational,
    missingFields,
  };
}

export const TRAVEL_TYPE_OPTIONS: Array<{ value: TravelType; label: string; hint: string }> = [
  { value: 'solo', label: 'Solo', hint: 'Flexible pace & safe central stays' },
  { value: 'couple', label: 'Couple', hint: 'Scenic evenings & boutique stays' },
  { value: 'honeymoon', label: 'Honeymoon', hint: 'Private views & unhurried luxury' },
  { value: 'family', label: 'Family', hint: 'Kid-friendly stops & easy transit' },
  { value: 'friends', label: 'Friends', hint: 'Shared stays, nightlife & road trips' },
  { value: 'seniors', label: 'Seniors', hint: 'Step-free access & gentle pacing' },
  { value: 'business', label: 'Business', hint: 'Fast transit & central Wi-Fi hotels' },
  { value: 'group', label: 'Group', hint: 'Coordinated rooms & group transfers' },
];

export function formatTravelTypeLabel(type?: TravelType): string {
  const found = TRAVEL_TYPE_OPTIONS.find((t) => t.value === type);
  return found ? found.label : 'Solo';
}

function titleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function formatIcsDateTime(dateIso: string, hhmm: string): string {
  const d = dateIso.replace(/-/g, '');
  const parts = hhmm.split(':');
  const hh = (parts[0] || '09').padStart(2, '0');
  const mm = (parts[1] || '00').padStart(2, '0');
  return `${d}T${hh}${mm}00`;
}

export function generateIcsCalendar(trip: TripPlan): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TripMate AI//Itinerary Export//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(trip.title)}`,
  ];

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  for (const day of trip.itinerary) {
    for (const act of day.activities) {
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${trip.id}-d${day.dayNumber}-${act.id}@tripmate.ai`);
      lines.push(`DTSTAMP:${stamp}`);
      lines.push(`DTSTART:${formatIcsDateTime(day.date, act.startTime)}`);
      lines.push(`DTEND:${formatIcsDateTime(day.date, act.endTime)}`);
      lines.push(`SUMMARY:${escapeIcsText(act.title)}`);
      lines.push(`LOCATION:${escapeIcsText(`${act.neighborhood}, ${trip.destination}`)}`);
      lines.push(
        `DESCRIPTION:${escapeIcsText(
          `${act.description}${act.openingHours ? `\nHours: ${act.openingHours}` : ''}${
            act.rainyDayAlternative ? `\nRainy-day alternative: ${act.rainyDayAlternative}` : ''
          }`
        )}`
      );
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function normalizeTransportLabel(mode: TransportMode): string {
  const labels: Record<TransportMode, string> = {
    flight: 'Flight',
    bus: 'Intercity Bus',
    train: 'Train / Rail',
    metro: 'Metro / Subway',
    local_bus_tram: 'Local Bus & Tram',
    taxi_ridehail: 'Taxi / Ride-Hailing',
    rental_car: 'Rental Car',
    personal_vehicle: 'Road Trip / Car',
    motorcycle_scooter: 'Motorcycle / Scooter',
    bicycle: 'Bicycle / Cycling',
    walking: 'Walking',
    ferry: 'Ferry / Water Taxi',
    boat_cruise: 'Boat / Cruise',
    airport_transfer: 'Airport Transfer',
    multimodal: 'Multimodal Combo',
  };
  return labels[mode] || mode;
}

export function normalizeProviderPrice(rawPrice: unknown, fallback = 0): number {
  if (typeof rawPrice === 'number' && Number.isFinite(rawPrice) && rawPrice >= 0) {
    return rawPrice;
  }
  if (typeof rawPrice === 'string') {
    const cleaned = rawPrice.replace(/[^0-9.]/g, '');
    const parsed = parseFloat(cleaned);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return fallback;
}

/**
 * Copies text reliably even inside sandboxed iframes where navigator.clipboard may be blocked.
 */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function buildShareUrl(trip: Pick<TripPlan, 'id' | 'shareToken'>): string {
  const token = trip.shareToken || trip.id;
  if (typeof window === 'undefined') return `/?share=${encodeURIComponent(token)}`;
  return `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(token)}`;
}

