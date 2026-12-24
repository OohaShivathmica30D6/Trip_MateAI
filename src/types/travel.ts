export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'JPY' | 'GBP' | 'SGD' | 'THB' | 'AED' | 'VND';

export type TransportMode =
  | 'flight'
  | 'bus'
  | 'train'
  | 'metro'
  | 'local_bus_tram'
  | 'taxi_ridehail'
  | 'rental_car'
  | 'personal_vehicle'
  | 'motorcycle_scooter'
  | 'bicycle'
  | 'walking'
  | 'ferry'
  | 'boat_cruise'
  | 'airport_transfer'
  | 'multimodal';

export type PlanTier = 'budget' | 'balanced' | 'luxury';
export type TravelPace = 'relaxed' | 'moderate' | 'packed';
export type TravelType =
  | 'solo'
  | 'couple'
  | 'family'
  | 'friends'
  | 'honeymoon'
  | 'business'
  | 'seniors'
  | 'group';
export type DataFreshness = 'live' | 'cached' | 'demo_estimate';
export type AgentStatus = 'pending' | 'running' | 'completed' | 'warning' | 'error';
export type DistanceUnit = 'km' | 'mi';
export type AppLanguage = 'en' | 'hi' | 'fr' | 'ja';

export interface GeoPoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface SourceReference {
  id: string;
  title: string;
  url: string;
  publisher: string;
  retrievedAt: string;
  dataType: DataFreshness;
}

export interface TransportSegment {
  mode: TransportMode;
  from: string;
  to: string;
  durationMinutes: number;
  distanceKm: number;
  provider: string;
  note?: string;
}

export interface TransportOption {
  id: string;
  mode: TransportMode;
  title: string;
  provider: string;
  origin: string;
  destination: string;
  departureTime: string;
  arrivalTime: string;
  departureTimezone: string;
  arrivalTimezone: string;
  durationMinutes: number;
  distanceKm: number;
  transfers: number;
  pricePerPerson: number; // Base price stored in trip.currency
  currency: CurrencyCode;
  emissionsKgPerPerson: number | null;
  convenienceScore: number; // 1-10 deterministic rubric based on transfers/duration
  overnight: boolean;
  bookingUrl: string;
  freshness: DataFreshness;
  availabilityNote: string;
  segments?: TransportSegment[];
  routePoints?: GeoPoint[];
  recommended?: boolean;
  serviceNumber?: string;
  boardingPoint?: string;
  dropPoint?: string;
  classOrSeat?: string;
  baggageAllowance?: string;
  amenities?: string[];
  cancellationPolicy?: string;
  fareBreakdown?: string;
  bookingTip?: string;
  bestFor?: string;
  verificationStatus?: 'live' | 'unverified_estimate';
  verificationNote?: string;
  railRadarData?: {
    trainNumber: string;
    trainName: string;
    fromStationCode: string;
    toStationCode: string;
    trainType?: string;
    category?: string;
    runDays?: string[];
    delayMinutes?: number;
    liveStatus?: string;
    classes?: string[];
    fareIsLive?: boolean;
  };
}

export interface RailRadarTrainSummary {
  trainNumber: string;
  trainName: string;
  fromStationCode: string;
  fromStationName?: string;
  toStationCode: string;
  toStationName?: string;
  departureTime?: string;
  arrivalTime?: string;
  durationMinutes?: number;
  distanceKm?: number;
  trainType?: string;
  category?: string;
  runDays?: string[];
  classes?: string[];
  delayMinutes?: number;
  liveStatus?: string;
  platform?: string;
}

export interface RailRadarBetweenResponse {
  status: 'ok' | 'no_trains' | 'unconfigured' | 'not_applicable' | 'error';
  fromCode?: string;
  toCode?: string;
  date?: string;
  live?: boolean;
  cached?: boolean;
  count: number;
  trains: RailRadarTrainSummary[];
  message: string;
  retrievedAt: string;
}

export interface RailRadarLiveStatusResponse {
  status: 'ok' | 'unconfigured' | 'not_found' | 'error';
  trainNumber: string;
  trainName?: string;
  currentStation?: string;
  currentStationCode?: string;
  statusText?: string;
  delayMinutes?: number;
  nextStation?: string;
  lastUpdated?: string;
  message: string;
  retrievedAt: string;
}

export interface RailRadarFareResponse {
  status: 'ok' | 'unconfigured' | 'not_found' | 'error';
  trainNumber: string;
  fromCode: string;
  toCode: string;
  classCode: string;
  quotaCode: string;
  date?: string;
  totalFare?: number;
  baseFare?: number;
  reservationCharge?: number;
  superfastCharge?: number;
  gst?: number;
  currency: 'INR';
  message: string;
  retrievedAt: string;
}

export interface UnavailableTransportMode {
  mode: TransportMode;
  title: string;
  status: 'unavailable';
  reason: string;
  checkedBy: string[];
}

export interface AccommodationOption {
  id: string;
  name: string;
  type: 'hotel' | 'hostel' | 'apartment' | 'resort' | 'guesthouse';
  neighborhood: string;
  tier: PlanTier;
  pricePerNight: number; // Total per room/night in trip.currency (covers up to 2 guests by default)
  roomsRequired?: number;
  taxesPercent: number;
  rating: number;
  reviewLabel: string;
  amenities: string[];
  accessibilityNote: string;
  coords: GeoPoint;
  bookingUrl: string;
  freshness: DataFreshness;
  recommended?: boolean;
  imageUrl?: string;
  description?: string;
  distanceFromCenter?: string;
  checkIn?: string;
  checkOut?: string;
  roomType?: string;
  cancellationPolicy?: string;
  pros?: string[];
  // Verified hotel provider metadata (Google Places API (New), optional StayAPI, and Aviationstack context)
  sourceProvider?: 'google_places' | 'stayapi' | 'combined' | 'demo';
  comparedSources?: Array<'google_places' | 'stayapi' | 'aviationstack'>;
  googlePlacesData?: {
    placeId?: string;
    rating?: number;
    userRatingCount?: number;
    priceLevel?: string;
    priceRangeLabel?: string;
    googleMapsUri?: string;
    websiteUri?: string;
    address?: string;
    editorialSummary?: string;
  };
  stayApiData?: {
    hotelId?: string;
    rating?: number;
    scale?: number;
    reviewCount?: number;
    baseStayPrice?: number;
    taxAmount?: number;
    totalStayPrice?: number;
    taxesIncluded?: boolean;
    availabilityStatus?: 'available' | 'not_confirmed' | 'unavailable';
    priceType?: 'confirmed' | 'estimated' | 'unavailable';
    providerUrl?: string;
    currency?: CurrencyCode;
    retrievedAt?: string;
  };
  searchToken?: string;
  hotelId?: string;
  address?: string;
  starRating?: number;
  guestScore?: number;
  guestScoreScale?: number;
  ratingSource?: string;
  userRatingCount?: number;
  priceLevel?: string;
  priceRangeLabel?: string;
  editorialSummary?: string;
  googleMapsUri?: string;
  websiteUri?: string;
  nights?: number;
  baseStayPrice?: number; // Estimated stay price before taxes when available
  totalStayPrice?: number; // Stay price including taxes when live quote is available
  taxAmount?: number;
  taxEstimated?: boolean;
  taxesIncluded?: boolean;
  additionalChargesNote?: string;
  priceType?: 'confirmed' | 'estimated' | 'unavailable';
  availabilityStatus?: 'available' | 'not_confirmed' | 'unavailable';
  retrievedAt?: string;
  providerName?: string;
  providerUrl?: string; // Exact verified URL unchanged (never fabricated)
  sellerCurrency?: CurrencyCode;
  freebies?: string[];
  bookingLinks?: Array<{
    provider: string;
    url: string;
    priceDisplay?: string;
    source: string;
  }>;
  conflicts?: string[];
  nearbyAttractions?: Array<{
    name: string;
    distanceKm: number;
    rating?: number;
    source: 'Google Places';
  }>;
  googleVerification?: {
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
  };
  verificationBadge?:
    | 'Verified (Exact Taxes)'
    | 'Verified (Estimated Taxes)'
    | 'Google Places Verified'
    | 'Indicative Rate (Est. Tax)'
    | 'StayAPI Verified'
    | 'StayAPI + Google Verified'
    | 'Google Places + StayAPI'
    | 'StayAPI (Conflict Detected)'
    | 'StayAPI (Location Unverified)';
}

export type StayComparisonSourceStatus = 'ok' | 'unconfigured' | 'skipped' | 'no_results' | 'error';

export interface StaySourceProviderSummary {
  status: StayComparisonSourceStatus;
  count: number;
  cached?: boolean;
  code?: string;
  message: string;
}

export interface AviationstackStayContext {
  status: StayComparisonSourceStatus;
  depIata: string | null;
  arrIata: string | null;
  count?: number;
  airline?: string;
  flightNumber?: string;
  departureTime?: string;
  arrivalTime?: string;
  durationMinutes?: number;
  message: string;
}

export interface StayComparisonResponse {
  status: 'ok';
  includeStayApi: boolean;
  destination: string;
  origin?: string;
  checkin: string;
  checkout: string;
  nights: number;
  rooms: number;
  matchedCount: number;
  retrievedAt: string;
  sources: {
    googlePlaces: StaySourceProviderSummary;
    stayApi: StaySourceProviderSummary;
    aviationstack: AviationstackStayContext;
  };
  stays: AccommodationOption[];
}

export interface HotelOfferSeller {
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

export interface HotelGuestReview {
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

export interface ActivityItem {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  category: 'sightseeing' | 'food' | 'transit' | 'culture' | 'nature' | 'shopping' | 'nightlife' | 'rest';
  neighborhood: string;
  description: string;
  costPerPerson: number; // In trip.currency
  openingHours: string;
  bookingNote?: string;
  rainyDayAlternative?: string;
  dietaryTags?: string[];
  accessibilityNote?: string;
  coords: GeoPoint;
  sourceId?: string;
}

export interface ItineraryDay {
  dayNumber: number;
  date: string;
  title: string;
  theme: string;
  pace: TravelPace;
  weatherSummary?: string;
  rainProbability?: number;
  tempMinC?: number;
  tempMaxC?: number;
  activities: ActivityItem[];
  dailyNotes: string;
  localTransferEstimatePerPerson: number;
}

export interface FoodRecommendation {
  name: string;
  neighborhood: string;
  cuisine: string;
  dietary: Array<'vegetarian' | 'vegan' | 'halal' | 'omnivore'>;
  estimatedMealCost: number;
  signatureDish: string;
  sourceUrl: string;
}

export interface PhraseEntry {
  phrase: string;
  pronunciation: string;
  meaning: string;
}

export interface LocalIntelligence {
  overview: string;
  famousAttractions: string[];
  hiddenGems: string[];
  restaurants: FoodRecommendation[];
  localTransportAndPasses: string[];
  safeNeighborhoods: string[];
  languageAndPhrases: {
    primaryLanguage: string;
    englishUsage: string;
    phrases: PhraseEntry[];
  };
  localCurrencyInfo: {
    code: CurrencyCode;
    tippingCustom: string;
    cashVsCard: string;
  };
  bestSeasons: string;
  culturalEtiquette: string[];
  accessibilityInfo: string;
  emergencyContacts: Array<{ label: string; number: string; note: string }>;
  scamsAndSafety: string[];
  shoppingAndNightlife: string[];
  familyActivities: string[];
  festivalsAndEvents: Array<{ name: string; window: string; note: string; verified: boolean }>;
  sources: SourceReference[];
}

export interface WeatherForecastDay {
  date: string;
  tempMinC: number;
  tempMaxC: number;
  precipitationProb: number;
  weatherCode: number;
  condition: string;
  windSpeedKmh: number;
  rainyDayTip?: string;
}

export interface WeatherReport {
  location: string;
  coords: GeoPoint;
  freshness: DataFreshness;
  sourceLabel: string;
  retrievedAt: string;
  days: WeatherForecastDay[];
  advisory: string;
}

export interface InternationalGuidance {
  isInternational: boolean;
  passportNationality: string;
  destinationCountry: string;
  visaSummary: string;
  transitRules: string;
  passportValidity: string;
  healthAndInsurance: string;
  baggageAndTransferBuffers: string;
  disclaimer: string;
  lastChecked: string;
  officialLinks: Array<{ title: string; url: string; authority: string }>;
  estimatedVisaFeePerPerson?: number;
}

export type TripClassification = 'DOMESTIC' | 'INTERNATIONAL' | 'UNVERIFIED';

export interface BudgetLineItem {
  id: string;
  category:
    | 'transport'
    | 'accommodation'
    | 'food'
    | 'activities'
    | 'visa'
    | 'local_transfers'
    | 'taxes_fees'
    | 'contingency';
  label: string;
  amount: number; // Group total in trip.currency
  perPersonAmount: number;
  note: string;
  sourceType: DataFreshness;
  verificationBadge?:
    | 'Verified (Exact Taxes)'
    | 'Verified (Estimated Taxes)'
    | 'Google Places Verified'
    | 'Indicative Rate (Est. Tax)'
    | 'StayAPI Verified'
    | 'StayAPI + Google Verified'
    | 'Google Places + StayAPI'
    | 'StayAPI (Conflict Detected)'
    | 'StayAPI (Location Unverified)';
  providerUrl?: string;
  baseRatePerNight?: number;
  taxesAmount?: number;
  totalPerNight?: number;
  nights?: number;
  unitPrice?: number;
  quantityLabel?: string;
  formula?: string;
}

export interface BudgetBreakdown {
  currency: CurrencyCode;
  travelers: number;
  nights: number;
  targetBudget: number;
  tier: PlanTier;
  items: BudgetLineItem[];
  subtotal: number;
  taxesAndFees: number;
  contingency: number;
  groupTotal: number;
  perPersonTotal: number;
  remaining: number;
  isOverBudget: boolean;
  overBudgetAmount: number;
  alternatives: string[];
}

export interface AgentRunStep {
  id: string;
  agentName: string;
  role: string;
  status: AgentStatus;
  message: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  outputSummary?: string;
}

export interface TripVersionSnapshot {
  id: string;
  label: string;
  createdAt: string;
  tier: PlanTier;
  selectedTransportId: string;
  selectedAccommodationId: string;
  groupTotal: number;
  currency: CurrencyCode;
  summary: string;
}

export interface TripPlan {
  id: string;
  title: string;
  prompt: string;
  origin: string;
  originCoords: GeoPoint;
  destination: string;
  destinationCoords: GeoPoint;
  intermediateStops?: string[];
  intermediateStopCoords?: GeoPoint[];
  countryCode: string;
  isInternational: boolean;
  startDate: string;
  endDate: string;
  daysCount: number;
  travelers: number;
  budgetCap: number;
  currency: CurrencyCode;
  tier: PlanTier;
  pace: TravelPace;
  travelType?: TravelType;
  interests: string[];
  dietaryPreferences: string[];
  accessibilityNeeds: string;
  transportPreferences: TransportMode[];
  passportNationality: string;
  dataMode: 'demo' | 'live_hybrid';
  aiPlannerUsed?: boolean;
  aiPlanningNote?: string;
  heroImage?: string;
  summary: string;
  recommendations: {
    budgetNote: string;
    balancedNote: string;
    luxuryNote: string;
    topPickReason: string;
    validationChecks: Array<{ label: string; status: 'pass' | 'warn'; detail: string }>;
  };
  transportOptions: TransportOption[];
  unavailableTransportModes?: UnavailableTransportMode[];
  selectedTransportId: string;
  accommodationOptions: AccommodationOption[];
  selectedAccommodationId: string;
  itinerary: ItineraryDay[];
  dailyFoodBudgetPerPerson: number;
  localIntelligence: LocalIntelligence;
  weather: WeatherReport;
  internationalGuidance: InternationalGuidance;
  budget: BudgetBreakdown;
  agentRuns: AgentRunStep[];
  sources: SourceReference[];
  versions: TripVersionSnapshot[];
  isFavorite?: boolean;
  shareToken?: string;
  ownerUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phoneNumber?: string;
  photoUrl?: string;
  authProvider?: 'password' | 'google' | 'phone' | 'demo';
  isDemo: boolean;
  createdAt: string;
}

export interface ParsedTripIntent {
  rawPrompt: string;
  origin: string;
  destination: string;
  intermediateStops?: string[];
  daysCount: number;
  startDate: string;
  endDate: string;
  travelers: number;
  budgetCap: number;
  currency: CurrencyCode;
  tier: PlanTier;
  pace: TravelPace;
  travelType?: TravelType;
  interests: string[];
  dietaryPreferences: string[];
  accessibilityNeeds: string;
  transportPreferences: TransportMode[];
  passportNationality: string;
  isInternational: boolean;
  missingFields: Array<{
    field: string;
    question: string;
    suggestions: string[];
  }>;
}

export interface UserPreferences {
  name: string;
  email: string;
  defaultOrigin: string;
  preferredCurrency: CurrencyCode;
  distanceUnit: DistanceUnit;
  language: AppLanguage;
  defaultPace: TravelPace;
  defaultTier: PlanTier;
  dietary: string[];
  accessibility: string;
  passportNationality: string;
  preferLiveApis: boolean;
  theme: 'light' | 'dark';
}

export interface ExploreDestination {
  id: string;
  name: string;
  country: string;
  region: 'Domestic India' | 'Asia' | 'Europe' | 'Scenic Road Trips';
  tagline: string;
  bestSeason: string;
  avgDailyBudgetINR: number;
  recommendedDays: number;
  tags: string[];
  highlights: string[];
  coords: GeoPoint;
  image?: string;
  accentGradient: string;
  samplePrompt: string;
  linkedDemoTripId?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  provider?: 'groq' | 'gemini' | 'demo';
  followUpSuggestions?: string[];
  actionHint?: { label: string; type: 'regenerate_day_2' | 'trim_budget' | 'suggest_hotels' };
  recommendationReport?: RecommendationReport;
}

export interface EntityReview {
  id: string;
  targetType: 'hotel' | 'transport';
  targetId: string;
  targetName: string;
  authorName: string;
  rating: number; // 1-5
  travelType: TravelType;
  comment: string;
  createdAt: string;
  isSample?: boolean;
}

export interface PhotoshootSpot {
  id: string;
  name: string;
  destination: string;
  region: string;
  bestTime: string;
  lightingTip: string;
  angleTip: string;
  entryFee: string;
  image: string;
  samplePrompt: string;
}

export interface TravelCategory {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  samplePrompt: string;
  tags: string[];
}

export interface CategoryPlace {
  id: string;
  categoryId: string;
  name: string;
  region: string;
  bestSeason: string;
  recommendedDays: number;
  avgDailyBudgetINR: number;
  description: string;
  highlights: string[];
  image: string;
  samplePrompt: string;
  linkedDemoTripId?: string;
}

export interface FeedbackEntry {
  id: string;
  name: string;
  email?: string;
  rating: number;
  category: 'Planner UX' | 'AI Assistant' | 'Transport & Stays' | 'Budgets & Maps' | 'Bug Report' | 'Feature Idea';
  tripName?: string;
  message: string;
  createdAt: string;
}

export interface RecommendationReport {
  generatedAt: string;
  provider: 'groq' | 'gemini' | 'demo';
  agentTrace: Array<{
    agent: string;
    status: 'completed' | 'warning';
    summary: string;
  }>;
  userRequirements: {
    route: string;
    dates: string;
    travelers: number;
    travelType: string;
    budgetTarget: string;
    dietary: string;
    paceAndTier: string;
  };
  flightAndTransport: Array<{
    title: string;
    mode: string;
    provider: string;
    duration: string;
    price: string;
    highlight: string;
  }>;
  hotelRecommendations: Array<{
    name: string;
    neighborhood: string;
    tier: string;
    pricePerNight: string;
    rating: number;
    whyItFits: string;
  }>;
  dayByDayItinerary: Array<{
    dayNumber: number;
    title: string;
    highlights: string[];
  }>;
  budgetBreakdown: {
    groupTotal: string;
    perPerson: string;
    targetStatus: string;
    items: Array<{ label: string; amount: string }>;
  };
  personalizedRecommendations: string[];
}
