import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoFitBudgetTrip,
  calculateTripBudget,
  convertCurrency,
  ensureConsistentTripBudget,
  formatMoney,
} from './budget';
import { ensureConsistentTrip } from './enrichment';
import { buildDeterministicTrip, INITIAL_DEMO_TRIPS } from '../data/demoTrips';
import type { AccommodationOption, ItineraryDay, TransportOption } from '../types/travel';

const mockTransport: TransportOption = {
  id: 't1',
  mode: 'bus',
  title: 'Overnight Bus',
  provider: 'Demo Bus',
  origin: 'Bangalore',
  destination: 'Goa',
  departureTime: '20:30',
  arrivalTime: '08:00 (+1)',
  departureTimezone: 'IST',
  arrivalTimezone: 'IST',
  durationMinutes: 690,
  distanceKm: 560,
  transfers: 0,
  pricePerPerson: 1000,
  currency: 'INR',
  emissionsKgPerPerson: 18,
  convenienceScore: 7.5,
  overnight: true,
  bookingUrl: 'https://example.com',
  freshness: 'demo_estimate',
  availabilityNote: 'Demo',
};

const mockStay: AccommodationOption = {
  id: 's1',
  name: 'Demo Hostel',
  type: 'hostel',
  neighborhood: 'Anjuna',
  tier: 'budget',
  pricePerNight: 2000,
  taxesPercent: 10,
  rating: 4.5,
  reviewLabel: 'Good',
  amenities: [],
  accessibilityNote: '',
  coords: { lat: 15.5, lng: 73.7 },
  bookingUrl: 'https://example.com',
  freshness: 'demo_estimate',
};

const mockItinerary: ItineraryDay[] = [
  {
    dayNumber: 1,
    date: '2027-01-16',
    title: 'Day 1',
    theme: 'Heritage',
    pace: 'moderate',
    dailyNotes: '',
    localTransferEstimatePerPerson: 200,
    activities: [
      {
        id: 'a1',
        title: 'Museum Entry',
        startTime: '10:00',
        endTime: '12:00',
        durationMinutes: 120,
        category: 'culture',
        neighborhood: 'Center',
        description: 'Visit',
        costPerPerson: 300,
        openingHours: '09:00-18:00',
        coords: { lat: 15.5, lng: 73.8 },
      },
      {
        id: 'a2',
        title: 'River Ferry',
        startTime: '14:00',
        endTime: '14:30',
        durationMinutes: 30,
        category: 'transit',
        neighborhood: 'Jetty',
        description: 'Ferry crossing',
        costPerPerson: 50,
        openingHours: '06:00-22:00',
        coords: { lat: 15.52, lng: 73.9 },
      },
    ],
  },
];

test('budget engine avoids double-counting transit activities and stay taxes', () => {
  const result = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    nights: 2,
    daysCount: 3,
    targetBudget: 30000,
    tier: 'budget',
    selectedTransport: mockTransport,
    selectedAccommodation: mockStay,
    itinerary: mockItinerary,
    dailyFoodBudgetPerPerson: 500,
  });

  // Round-trip transport: 1000 * 2 * 2 travelers = 4000
  const transportItem = result.items.find((i) => i.category === 'transport');
  assert.equal(transportItem?.amount, 4000);

  // Stay base (1 room covers 2 travelers): 2000 * 2 nights = 4000 (excl tax)
  const stayItem = result.items.find((i) => i.category === 'accommodation');
  assert.equal(stayItem?.amount, 4000);

  // Activities exclude `transit` category: 300 * 2 travelers = 600
  const actItem = result.items.find((i) => i.category === 'activities');
  assert.equal(actItem?.amount, 600);

  // Local transfers include day estimate (200) + transit activity (50) = 250 * 2 = 500
  const localItem = result.items.find((i) => i.category === 'local_transfers');
  assert.equal(localItem?.amount, 500);

  // Food: 500 * 3 days * 0.8 (budget) * 2 travelers = 2400
  const foodItem = result.items.find((i) => i.category === 'food');
  assert.equal(foodItem?.amount, 2400);

  assert.equal(result.subtotal, 4000 + 4000 + 2400 + 600 + 500);
  assert.equal(result.isOverBudget, false);
  assert.equal(result.perPersonTotal, Math.round(result.groupTotal / 2));
});

test('budget engine flags over-budget plans and provides alternatives', () => {
  const result = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    nights: 4,
    daysCount: 5,
    targetBudget: 5000,
    tier: 'luxury',
    selectedTransport: { ...mockTransport, mode: 'flight', pricePerPerson: 4000 },
    selectedAccommodation: mockStay,
    itinerary: mockItinerary,
    dailyFoodBudgetPerPerson: 800,
  });

  assert.equal(result.isOverBudget, true);
  assert.ok(result.overBudgetAmount > 0);
  assert.ok(result.alternatives.length >= 2);
});

test('currency conversion and formatting handle INR and EUR accurately', () => {
  const inrToUsd = convertCurrency(8450, 'INR', 'USD');
  assert.equal(inrToUsd, 100);
  const same = convertCurrency(1234, 'EUR', 'EUR');
  assert.equal(same, 1234);
  assert.equal(formatMoney(15000, 'INR'), '₹15,000');
  assert.equal(formatMoney(1250, 'EUR'), '€1,250');
});

test('budget line items include explicit arithmetic formulas and reconcile stale totals', () => {
  const base = INITIAL_DEMO_TRIPS[0];
  const corrupted = {
    ...base,
    selectedTransportId: 'non-existent-id',
    budget: {
      ...base.budget,
      groupTotal: 999999,
      perPersonTotal: 111111,
      subtotal: 888888,
    },
  };

  const repaired = ensureConsistentTripBudget(corrupted);
  assert.ok(repaired.transportOptions.some((t) => t.id === repaired.selectedTransportId));
  const allItemsSum = repaired.budget.items.reduce((acc, i) => acc + i.amount, 0);
  const baseItemsSum = repaired.budget.items
    .filter((i) => i.category !== 'taxes_fees' && i.category !== 'contingency')
    .reduce((acc, i) => acc + i.amount, 0);
  assert.equal(repaired.budget.subtotal, baseItemsSum);
  assert.equal(repaired.budget.groupTotal, allItemsSum);
  assert.equal(
    repaired.budget.groupTotal,
    repaired.budget.subtotal + repaired.budget.taxesAndFees + repaired.budget.contingency
  );
  assert.equal(repaired.budget.perPersonTotal, Math.round(repaired.budget.groupTotal / repaired.travelers));

  const transportNote = repaired.budget.items.find((i) => i.category === 'transport')?.note || '';
  const stayNote = repaired.budget.items.find((i) => i.category === 'accommodation')?.note || '';
  assert.ok(transportNote.includes('×'), `Expected formula in transport note: ${transportNote}`);
  assert.ok(stayNote.includes('×'), `Expected formula in stay note: ${stayNote}`);
});

test('ensureConsistentTrip enriches non-flight transport details without fabricating stay stock photos', () => {
  const enriched = ensureConsistentTrip(INITIAL_DEMO_TRIPS[0]);
  const nonFlight = enriched.transportOptions.find((t) => t.mode !== 'flight');
  assert.ok(nonFlight, 'Expected at least one non-flight transport option');
  assert.ok(nonFlight.boardingPoint && nonFlight.boardingPoint.length > 0);
  assert.ok(nonFlight.dropPoint && nonFlight.dropPoint.length > 0);
  assert.ok(nonFlight.classOrSeat && nonFlight.classOrSeat.length > 0);
  assert.ok(nonFlight.cancellationPolicy && nonFlight.cancellationPolicy.length > 0);
  assert.ok(Array.isArray(nonFlight.amenities) && nonFlight.amenities.length > 0);

  for (const stay of enriched.accommodationOptions) {
    assert.ok(!stay.imageUrl || /^https?:\/\//i.test(stay.imageUrl), `Stay image must be real HTTP(S) or empty, got ${stay.imageUrl}`);
  }
});

test('budget engine handles Google Places stays honestly without fabricating room prices or taxes', () => {
  const gplaceNoPrice: AccommodationOption = {
    ...mockStay,
    id: 'gplaces-999',
    name: 'Sea Breeze Residency',
    sourceProvider: 'google_places',
    pricePerNight: 0,
    baseStayPrice: undefined,
    totalStayPrice: undefined,
    taxAmount: undefined,
    taxEstimated: true,
    nights: 2,
    sellerCurrency: 'INR',
    googleMapsUri: 'https://maps.google.com/?cid=999',
    providerUrl: 'https://maps.google.com/?cid=999',
    verificationBadge: 'Google Places Verified',
    freshness: 'live',
  };

  const noPriceResult = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    nights: 2,
    daysCount: 3,
    targetBudget: 30000,
    tier: 'balanced',
    selectedTransport: mockTransport,
    selectedAccommodation: gplaceNoPrice,
    itinerary: mockItinerary,
    dailyFoodBudgetPerPerson: 500,
  });

  const noPriceItem = noPriceResult.items.find((i) => i.category === 'accommodation');
  assert.equal(noPriceItem?.amount, 0, 'Accommodation budget must stay 0 when Google Places omits room rates');
  assert.equal(noPriceItem?.verificationBadge, 'Google Places Verified');
  assert.equal(noPriceItem?.providerUrl, 'https://maps.google.com/?cid=999');

  const gplaceWithRange: AccommodationOption = {
    ...gplaceNoPrice,
    baseStayPrice: 8000,
    priceRangeLabel: 'INR 4,000–5,500',
  };

  const rangeResult = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    nights: 2,
    daysCount: 3,
    targetBudget: 30000,
    tier: 'balanced',
    selectedTransport: mockTransport,
    selectedAccommodation: gplaceWithRange,
    itinerary: mockItinerary,
    dailyFoodBudgetPerPerson: 500,
  });

  const rangeItem = rangeResult.items.find((i) => i.category === 'accommodation');
  assert.equal(rangeItem?.amount, 8000);
  assert.equal(rangeItem?.verificationBadge, 'Google Places Verified');
  assert.equal(rangeItem?.sourceType, 'demo_estimate');
  assert.ok(rangeItem?.note.includes('INR 4,000–5,500'));
});

test('budget engine includes Indicative Rate (Est. Tax) total once without double-counting GST', () => {
  const gplaceIndicative: AccommodationOption = {
    ...mockStay,
    id: 'gplaces-ind-1',
    name: 'Malabar Heritage Inn',
    sourceProvider: 'google_places',
    pricePerNight: 4000,
    taxesPercent: 12,
    nights: 2,
    roomsRequired: 1,
    baseStayPrice: 8000,
    taxAmount: 960,
    totalStayPrice: 8960,
    taxEstimated: true,
    sellerCurrency: 'INR',
    googleMapsUri: 'https://maps.google.com/?cid=777',
    providerUrl: 'https://maps.google.com/?cid=777',
    verificationBadge: 'Indicative Rate (Est. Tax)',
    freshness: 'live',
  };

  const result = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    nights: 2,
    daysCount: 3,
    targetBudget: 30000,
    tier: 'balanced',
    selectedTransport: mockTransport,
    selectedAccommodation: gplaceIndicative,
    itinerary: mockItinerary,
    dailyFoodBudgetPerPerson: 500,
  });

  const stayItem = result.items.find((i) => i.category === 'accommodation');
  const taxItem = result.items.find((i) => i.category === 'taxes_fees');
  assert.equal(stayItem?.amount, 8960);
  assert.equal(stayItem?.sourceType, 'demo_estimate');
  assert.equal(stayItem?.verificationBadge, 'Indicative Rate (Est. Tax)');
  assert.ok(stayItem?.note.includes('12% GST/tax'));
  assert.ok(taxItem?.note.includes('Stay tax 0%'), `Expected stay tax excluded from taxes_fees line, got: ${taxItem?.note}`);
});

test('buildDeterministicTrip handles empty accommodationOptions without throwing null.id error', () => {
  const trip = buildDeterministicTrip(
    {
      rawPrompt: 'Chennai to Kochi for 3 days',
      origin: 'Chennai',
      destination: 'Kochi',
      startDate: '2027-02-10',
      endDate: '2027-02-12',
      daysCount: 3,
      travelers: 2,
      budgetCap: 25000,
      currency: 'INR',
      tier: 'balanced',
      pace: 'moderate',
      travelType: 'friends',
      interests: ['culture'],
      dietaryPreferences: [],
      accessibilityNeeds: '',
      isInternational: false,
      passportNationality: 'IN',
      missingFields: [],
      transportPreferences: [],
    },
    'live_hybrid'
  );
  assert.equal(trip.accommodationOptions.length, 0);
  assert.equal(trip.selectedAccommodationId, '');
  assert.equal(trip.versions[0]?.selectedAccommodationId, '');
  assert.ok(trip.selectedTransportId.length > 0);
});

test('budget engine excludes food-category activities, converts VND once, and stacks tax/contingency strictly once', () => {
  const itineraryWithFood: ItineraryDay[] = [
    {
      ...mockItinerary[0],
      activities: [
        ...mockItinerary[0].activities,
        {
          id: 'a-food',
          title: 'Local Street Food Lunch',
          startTime: '12:30',
          endTime: '14:00',
          durationMinutes: 90,
          category: 'food',
          neighborhood: 'Old Quarter',
          description: 'Included in Meals & Dining',
          costPerPerson: 900,
          openingHours: '11:00-22:00',
          coords: { lat: 21.0285, lng: 105.8542 },
        },
      ],
    },
  ];
  const vndStay: AccommodationOption = {
    ...mockStay,
    id: 'gplace-vn-1',
    name: 'Hanoi Boutique Stay',
    sourceProvider: 'google_places',
    sellerCurrency: 'VND',
    baseStayPrice: 3000000, // 3,000,000 VND total for 4 nights (~₹9,980)
    totalStayPrice: 3000000,
    taxAmount: 0,
    taxEstimated: true,
    nights: 4,
    roomsRequired: 1,
    taxesPercent: 0,
    verificationBadge: 'Indicative Rate (Est. Tax)',
    freshness: 'live',
  };
  const result = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    nights: 4,
    daysCount: 5,
    targetBudget: 100000,
    tier: 'budget',
    selectedTransport: { ...mockTransport, mode: 'flight', pricePerPerson: 16000 },
    selectedAccommodation: vndStay,
    itinerary: itineraryWithFood,
    dailyFoodBudgetPerPerson: 650,
  });

  // Food activity (900/pax) MUST NOT appear in Activities line (only Museum Entry 300 * 2 = 600)
  const actItem = result.items.find((i) => i.category === 'activities');
  assert.equal(actItem?.amount, 600);
  // VND stay converted once via convertCurrency (NOT × 2 travelers)
  const stayItem = result.items.find((i) => i.category === 'accommodation');
  assert.equal(stayItem?.amount, convertCurrency(3000000, 'VND', 'INR'));
  // Single pass: baseSubtotal + taxesAndFees + contingency === groupTotal
  assert.equal(result.groupTotal, result.subtotal + result.taxesAndFees + result.contingency);
});

test('autoFitBudgetTrip switches to cheaper stay and trims paid stops when Budget tier exceeds cap', () => {
  const base = buildDeterministicTrip(
    {
      rawPrompt: 'Bangalore to Vietnam 5 days 2 travelers budget 100000 INR',
      origin: 'Bangalore',
      destination: 'Vietnam',
      startDate: '2027-03-10',
      endDate: '2027-03-14',
      daysCount: 5,
      travelers: 2,
      budgetCap: 100000,
      currency: 'INR',
      tier: 'budget',
      pace: 'moderate',
      travelType: 'friends',
      interests: ['culture'],
      dietaryPreferences: [],
      accessibilityNeeds: '',
      isInternational: false, // intentionally stale to verify correction
      passportNationality: 'IN',
      missingFields: [],
      transportPreferences: [],
    },
    'demo'
  );
  assert.equal(base.isInternational, true);
  assert.equal(base.countryCode, 'VN');

  const expensiveStay: AccommodationOption = {
    ...mockStay,
    id: 'lux-stay',
    name: 'Luxury Resort',
    tier: 'luxury',
    pricePerNight: 18000,
    taxesPercent: 10,
  };
  const cheapStay: AccommodationOption = {
    ...mockStay,
    id: 'bud-stay',
    name: 'Old Quarter Hostel',
    tier: 'budget',
    pricePerNight: 2200,
    taxesPercent: 0,
  };
  const overBudgetTrip = {
    ...base,
    budgetCap: 85000,
    accommodationOptions: [expensiveStay, cheapStay],
    selectedAccommodationId: 'lux-stay',
  };
  const fitted = autoFitBudgetTrip(overBudgetTrip);
  assert.equal(fitted.selectedAccommodationId, 'bud-stay');
  assert.ok(fitted.recommendations.budgetNote.includes('Auto-adjusted for Budget tier'));
});

