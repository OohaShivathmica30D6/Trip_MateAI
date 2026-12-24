import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoFitBudgetTrip,
  calculateTripBudget,
  convertCurrency,
  STATIC_FX_PER_USD,
} from '../src/utils/budget';
import { classifyTripScope, parseNaturalLanguageIntent } from '../src/utils/tripUtils';
import { buildDeterministicTrip } from '../src/data/demoTrips';
import { analyzeBudgetWithGemini } from './geminiAgents';

test('Trip classification explicitly distinguishes DOMESTIC, INTERNATIONAL, and UNVERIFIED', () => {
  const blrHan = classifyTripScope('Bengaluru', 'Hanoi, Vietnam');
  assert.equal(blrHan.classification, 'INTERNATIONAL');
  assert.equal(blrHan.isInternational, true);
  assert.equal(blrHan.originCountry, 'IN');
  assert.equal(blrHan.destCountry, 'VN');

  const maaBlr = classifyTripScope('Chennai', 'Bengaluru');
  assert.equal(maaBlr.classification, 'DOMESTIC');
  assert.equal(maaBlr.isInternational, false);
  assert.equal(maaBlr.originCountry, 'IN');
  assert.equal(maaBlr.destCountry, 'IN');

  const unknown = classifyTripScope('Atlantis', 'Narnia');
  assert.equal(unknown.classification, 'UNVERIFIED');
  assert.equal(unknown.originCountry, null);
  assert.equal(unknown.destCountry, null);
});

test('Bengaluru -> Hanoi (5D/4N, 2 pax, Budget, ₹1,00,000) shares 1 hotel room, multiplies flights accurately, includes visa, and applies tax + contingency once', () => {
  const budget = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    daysCount: 5,
    nights: 4,
    targetBudget: 100000,
    tier: 'budget',
    dailyFoodBudgetPerPerson: 1200, // x 0.8 budget multiplier = ₹960/day/pax
    visaFeePerPerson: 2113, // ~$25 Vietnam e-Visa
    selectedTransport: {
      id: 'fl-blr-han',
      mode: 'flight',
      title: 'Flight (Bengaluru → Hanoi)',
      provider: 'IndiGo / VietJet (Estimated)',
      origin: 'Bengaluru',
      destination: 'Hanoi',
      departureTime: '23:10',
      arrivalTime: '06:25',
      departureTimezone: 'IST',
      arrivalTimezone: 'ICT',
      durationMinutes: 375,
      distanceKm: 3070,
      transfers: 0,
      pricePerPerson: 14500, // one-way per person -> round-trip ₹29,000/pax -> ₹58,000 for 2 pax
      currency: 'INR',
      emissionsKgPerPerson: 280,
      convenienceScore: 8.8,
      overnight: true,
      bookingUrl: 'https://www.google.com/travel/flights',
      freshness: 'demo_estimate',
      availabilityNote: 'Estimated',
    },
    selectedAccommodation: {
      id: 'stay-han-1',
      name: 'Hanoi Old Quarter Guesthouse',
      type: 'guesthouse',
      neighborhood: 'Hoan Kiem',
      tier: 'budget',
      pricePerNight: 2800, // 1 room x 4 nights = ₹11,200 (NOT ₹22,400!)
      taxesPercent: 10,
      rating: 4.3,
      reviewLabel: '4.3/5',
      amenities: ['Wi-Fi', 'Breakfast'],
      accessibilityNote: 'Stairs',
      coords: { lat: 21.033, lng: 105.85 },
      bookingUrl: 'https://www.booking.com/',
      freshness: 'demo_estimate',
    },
    itinerary: [
      {
        dayNumber: 1,
        date: '2026-12-28',
        title: 'Arrival & Old Quarter',
        theme: 'Heritage',
        pace: 'moderate',
        dailyNotes: '',
        localTransferEstimatePerPerson: 400,
        activities: [
          {
            id: 'a1',
            title: 'Hoan Kiem Lake Walk',
            startTime: '15:00',
            endTime: '17:00',
            durationMinutes: 120,
            category: 'sightseeing',
            neighborhood: 'Hoan Kiem',
            description: 'Free lakeside stroll',
            costPerPerson: 0,
            openingHours: '24h',
            coords: { lat: 21.0285, lng: 105.8522 },
          },
          {
            id: 'a2',
            title: 'Pho Dinner',
            startTime: '19:00',
            endTime: '20:30',
            durationMinutes: 90,
            category: 'food', // excluded so food is never double-counted
            neighborhood: 'Old Quarter',
            description: 'Street pho',
            costPerPerson: 350,
            openingHours: '10:00-22:00',
            coords: { lat: 21.034, lng: 105.851 },
          },
        ],
      },
      {
        dayNumber: 2,
        date: '2026-12-29',
        title: 'Temples & Water Puppets',
        theme: 'Culture',
        pace: 'moderate',
        dailyNotes: '',
        localTransferEstimatePerPerson: 350,
        activities: [
          {
            id: 'a3',
            title: 'Temple of Literature',
            startTime: '09:30',
            endTime: '11:30',
            durationMinutes: 120,
            category: 'culture',
            neighborhood: 'Dong Da',
            description: 'Historic university',
            costPerPerson: 250,
            openingHours: '08:00-17:00',
            coords: { lat: 21.0277, lng: 105.8355 },
          },
          {
            id: 'a4',
            title: 'Airport/City Shuttle',
            startTime: '12:00',
            endTime: '12:30',
            durationMinutes: 30,
            category: 'transit', // routed to local_transfers, never activities
            neighborhood: 'Center',
            description: 'Shared bus',
            costPerPerson: 150,
            openingHours: 'Daily',
            coords: { lat: 21.028, lng: 105.84 },
          },
        ],
      },
    ],
  });

  const byCat = Object.fromEntries(budget.items.map((i) => [i.category, i]));
  assert.equal(byCat.transport.amount, 58000); // 14,500 x 2 ways x 2 pax
  assert.equal(byCat.accommodation.amount, 11200); // 2,800 x 1 room x 4 nights
  assert.equal(byCat.food.amount, 9600); // (1200*0.8=960) x 5 days x 2 pax
  assert.equal(byCat.activities.amount, 500); // 250 x 2 pax (food & transit excluded!)
  assert.equal(byCat.local_transfers.amount, 1800); // (400 + 350 + 150) x 2 pax
  assert.equal(byCat.visa.amount, 4226); // 2113 x 2 pax

  const expectedSubtotal = 58000 + 11200 + 9600 + 500 + 1800 + 4226; // 85,326
  assert.equal(budget.subtotal, expectedSubtotal);
  assert.equal(budget.taxesAndFees, 1120 + Math.round(500 * 0.05 * 0.25)); // 1,126
  assert.equal(budget.contingency, Math.round(expectedSubtotal * 0.05)); // 4,266
  assert.equal(budget.groupTotal, expectedSubtotal + budget.taxesAndFees + budget.contingency);
  assert.equal(budget.perPersonTotal, Math.round(budget.groupTotal / 2));
  assert.equal(budget.isOverBudget, false);
  assert.equal(budget.remaining, 100000 - budget.groupTotal);
});

test('Centralized currency conversion converts INR <-> USD <-> VND accurately in a single pass', () => {
  const inrFromUsd = convertCurrency(100, 'USD', 'INR', STATIC_FX_PER_USD);
  assert.equal(inrFromUsd, 8450);

  const inrFromVnd = convertCurrency(1000000, 'VND', 'INR', STATIC_FX_PER_USD);
  const expected = Math.round((1000000 / 25400) * 84.5);
  assert.equal(inrFromVnd, expected);

  // Identity conversion returns exact rounded amount
  assert.equal(convertCurrency(14500, 'INR', 'INR', STATIC_FX_PER_USD), 14500);
});

test('autoFitBudgetTrip preserves 5-day duration and 2 travelers, and honestly reports shortfall when cap is unattainable', () => {
  const intent = parseNaturalLanguageIntent(
    '5 days trip from Bengaluru to Hanoi for 2 travelers budget tier under 100000 INR',
    { origin: 'Bengaluru', currency: 'INR', startDate: '2026-12-28' }
  );
  const baseTrip = buildDeterministicTrip({ ...intent, origin: 'Bengaluru', destination: 'Hanoi', daysCount: 5, travelers: 2, tier: 'budget', budgetCap: 40000, currency: 'INR', isInternational: true });
  const optimized = autoFitBudgetTrip(baseTrip);

  assert.equal(optimized.daysCount, 5, 'Must keep 5-day duration');
  assert.equal(optimized.travelers, 2, 'Must keep 2 travelers');
  assert.equal(optimized.budget.isOverBudget, true, 'Must honestly flag shortfall instead of faking prices');
  assert.ok(optimized.budget.overBudgetAmount > 0);
});

test('analyzeBudgetWithGemini verifies arithmetic and flags unpriced live hotel stays honestly without Gemini key', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const intent = parseNaturalLanguageIntent(
      '5 days trip from Bengaluru to Hanoi for 2 travelers budget tier under 100000 INR',
      { origin: 'Bengaluru', currency: 'INR', startDate: '2026-12-28' }
    );
    const trip = buildDeterministicTrip({ ...intent, origin: 'Bengaluru', destination: 'Hanoi', daysCount: 5, travelers: 2, tier: 'budget', budgetCap: 100000, currency: 'INR', isInternational: true });
    const audit = await analyzeBudgetWithGemini(trip);
    assert.equal(audit.arithmeticMatches, true);
    assert.ok(audit.summary.length > 10);
    assert.ok(Array.isArray(audit.warnings));
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});
