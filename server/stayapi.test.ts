import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyStayApiHttpError,
  computeNameSimilarity,
  dedupeStayApiHotels,
  evaluateHotelVerification,
  filterAndSortStayApiStays,
  getStayApiKey,
  hasStayApiKey,
  parseStayApiHotelItem,
  sanitizeVerifiedUrl,
} from './stayapi';
import { calculateTripBudget } from '../src/utils/budget';

test('getStayApiKey / hasStayApiKey reject missing and placeholder keys', () => {
  const prev = process.env.STAYAPI_API_KEY;
  try {
    delete process.env.STAYAPI_API_KEY;
    assert.equal(getStayApiKey(), null);
    assert.equal(hasStayApiKey(), false);

    process.env.STAYAPI_API_KEY = 'MY_STAYAPI_KEY';
    assert.equal(getStayApiKey(), null);

    process.env.STAYAPI_API_KEY = 'short';
    assert.equal(getStayApiKey(), null);

    process.env.STAYAPI_API_KEY = '"test_stayapi_key_12345"';
    assert.equal(getStayApiKey(), 'test_stayapi_key_12345');
    assert.equal(hasStayApiKey(), true);
  } finally {
    if (prev === undefined) delete process.env.STAYAPI_API_KEY;
    else process.env.STAYAPI_API_KEY = prev;
  }
});

test('classifyStayApiHttpError maps HTTP errors accurately', () => {
  assert.equal(classifyStayApiHttpError(401, '{}').code, 'INVALID_API_KEY');
  assert.equal(classifyStayApiHttpError(403, '{"message":"Forbidden"}').code, 'INVALID_API_KEY');
  assert.equal(classifyStayApiHttpError(429, '').code, 'RATE_LIMIT_EXCEEDED');
  assert.equal(classifyStayApiHttpError(404, '').code, 'NO_RESULTS');
  assert.equal(classifyStayApiHttpError(400, '{"error":"Bad date"}').code, 'INVALID_REQUEST');
  assert.equal(classifyStayApiHttpError(502, 'Gateway error').code, 'ERROR');
});

test('sanitizeVerifiedUrl blocks unsafe schemes and private/loopback hosts', () => {
  assert.equal(sanitizeVerifiedUrl('https://www.booking.com/hotel/vn/example.html'), 'https://www.booking.com/hotel/vn/example.html');
  assert.equal(sanitizeVerifiedUrl('http://example.com/stay'), 'http://example.com/stay');
  assert.equal(sanitizeVerifiedUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeVerifiedUrl('data:text/html,<script>alert(1)</script>'), undefined);
  assert.equal(sanitizeVerifiedUrl('http://localhost:3000/secret'), undefined);
  assert.equal(sanitizeVerifiedUrl('http://127.0.0.1/admin'), undefined);
  assert.equal(sanitizeVerifiedUrl('http://169.254.169.254/latest/meta-data'), undefined);
  assert.equal(sanitizeVerifiedUrl('http://10.0.0.5/internal'), undefined);
  assert.equal(sanitizeVerifiedUrl('http://192.168.1.10/router'), undefined);
  assert.equal(sanitizeVerifiedUrl('not-a-url'), undefined);
});

test('parseStayApiHotelItem parses real fields with zero hallucination and separate rating source', () => {
  const retrievedAt = '2026-12-23T12:00:00.000Z';
  const parsed = parseStayApiHotelItem(
    {
      hotel_id: '123456',
      name: 'Hanoi Old Quarter Boutique',
      address: '12 Hang Bac, Hoan Kiem, Hanoi',
      location: { lat: 21.0342, lng: 105.8535, city: 'Hanoi' },
      price: { amount: 12000, currency: 'INR', display: '₹12,000', labels: ['Taxes and charges included'] },
      review_score: 8.8,
      review_count: 540,
      star_rating: 4,
      photo: 'https://cf.bstatic.com/example.jpg',
      url: 'https://www.booking.com/hotel/vn/hanoi-old-quarter.html',
      amenities: ['Free WiFi', 'Breakfast'],
    },
    {
      checkin: '2027-01-10',
      checkout: '2027-01-14',
      nights: 4,
      rooms: 1,
      requestedCurrency: 'INR',
      retrievedAt,
      searchToken: 'stayapi:-3714993:2027-01-10:2027-01-14:2:1:INR',
    }
  );

  assert.ok(parsed);
  assert.equal(parsed.id, 'stayapi-123456');
  assert.equal(parsed.sourceProvider, 'stayapi');
  assert.equal(parsed.pricePerNight, 3000);
  assert.equal(parsed.totalStayPrice, 12000);
  assert.equal(parsed.taxesIncluded, true);
  assert.equal(parsed.priceType, 'confirmed');
  assert.equal(parsed.availabilityStatus, 'available');
  assert.equal(parsed.guestScore, 8.8);
  assert.equal(parsed.guestScoreScale, 10);
  assert.equal(parsed.ratingSource, 'StayAPI (Booking.com)');
  assert.equal(parsed.retrievedAt, retrievedAt);
  assert.equal(parsed.bookingLinks?.length, 1);

  // Missing fields must remain undefined/unavailable — never fabricated
  const sparse = parseStayApiHotelItem(
    { hotel_id: '999', name: 'Minimal Inn' },
    {
      checkin: '2027-01-10',
      checkout: '2027-01-12',
      nights: 2,
      rooms: 1,
      requestedCurrency: 'INR',
      retrievedAt,
      searchToken: 'stayapi:-1:2027-01-10:2027-01-12:2:1:INR',
    }
  );
  assert.ok(sparse);
  assert.equal(sparse.pricePerNight, 0);
  assert.equal(sparse.totalStayPrice, undefined);
  assert.equal(sparse.priceType, 'unavailable');
  assert.equal(sparse.availabilityStatus, 'not_confirmed');
  assert.equal(sparse.guestScore, undefined);
  assert.equal(sparse.imageUrl, undefined);
  assert.equal(sparse.bookingUrl, '');
  assert.deepEqual(sparse.bookingLinks, []);
  assert.equal(sparse.neighborhood, 'Location not verified');
});

test('dedupeStayApiHotels removes duplicate hotelIds and near-identical properties', () => {
  const base = parseStayApiHotelItem(
    {
      hotel_id: '101',
      name: 'Grand Palace Hotel',
      location: { lat: 12.9716, lng: 77.5946 },
      price: { amount: 4000, currency: 'INR' },
    },
    {
      checkin: '2027-01-10',
      checkout: '2027-01-12',
      nights: 2,
      rooms: 1,
      requestedCurrency: 'INR',
      retrievedAt: '2026-12-23T12:00:00.000Z',
      searchToken: 'tok',
    }
  )!;
  const dupId = { ...base, id: 'stayapi-101-dup' };
  const dupNear = {
    ...base,
    id: 'stayapi-102',
    hotelId: '102',
    coords: { lat: 12.9717, lng: 77.5947 },
  };
  const distinct = {
    ...base,
    id: 'stayapi-103',
    hotelId: '103',
    name: 'Garden Courtyard Stay',
    coords: { lat: 12.99, lng: 77.61 },
  };
  const result = dedupeStayApiHotels([base, dupId, dupNear, distinct]);
  assert.equal(result.length, 2);
});

test('evaluateHotelVerification detects matches, >350m location conflicts, name mismatches, and missing matches', () => {
  const stay = parseStayApiHotelItem(
    {
      hotel_id: '555',
      name: 'La Siesta Classic Ma May',
      location: { lat: 21.0352, lng: 105.8531 },
      price: { amount: 16000, currency: 'INR' },
      review_score: 9.2,
    },
    {
      checkin: '2027-01-10',
      checkout: '2027-01-14',
      nights: 4,
      rooms: 1,
      requestedCurrency: 'INR',
      retrievedAt: '2026-12-23T12:00:00.000Z',
      searchToken: 'tok',
    }
  )!;

  assert.ok(computeNameSimilarity('La Siesta Classic Ma May', 'La Siesta Classic Ma May Hotel') > 0.8);

  const verified = evaluateHotelVerification(stay, {
    id: 'ChIJ_verified',
    displayName: { text: 'La Siesta Classic Ma May Hotel' },
    formattedAddress: '94 Ma May, Hanoi',
    location: { latitude: 21.0354, longitude: 105.8532 },
    rating: 4.7,
    userRatingCount: 1200,
    googleMapsUri: 'https://maps.google.com/?cid=123',
  });
  assert.equal(verified.verification.status, 'verified');
  assert.equal(verified.badge, 'StayAPI + Google Verified');
  assert.equal(verified.conflicts.length, 0);
  // Google rating stays cleanly separated from StayAPI guestScore
  assert.equal(verified.verification.googleRating, 4.7);
  assert.equal(stay.guestScore, 9.2);

  const locConflict = evaluateHotelVerification(stay, {
    id: 'ChIJ_far',
    displayName: { text: 'La Siesta Classic Ma May' },
    location: { latitude: 21.0552, longitude: 105.8531 },
  });
  assert.equal(locConflict.verification.status, 'conflict');
  assert.equal(locConflict.badge, 'StayAPI (Conflict Detected)');
  assert.ok(locConflict.conflicts.some((c) => /Location mismatch/i.test(c)));

  const nameConflict = evaluateHotelVerification(stay, {
    id: 'ChIJ_wrong_name',
    displayName: { text: 'Totally Different Backpackers' },
    location: { latitude: 21.0352, longitude: 105.8531 },
  });
  assert.equal(nameConflict.verification.status, 'conflict');
  assert.equal(nameConflict.badge, 'StayAPI (Conflict Detected)');
  assert.ok(nameConflict.conflicts.some((c) => /Name mismatch/i.test(c)));

  const unverified = evaluateHotelVerification(stay, null);
  assert.equal(unverified.verification.status, 'unverified');
  assert.equal(unverified.badge, 'StayAPI (Location Unverified)');
});

test('filterAndSortStayApiStays strictly enforces budget ceiling and sorts by lowest verified price', () => {
  const ctx = {
    checkin: '2027-01-10',
    checkout: '2027-01-12',
    nights: 2,
    rooms: 1,
    requestedCurrency: 'INR' as const,
    retrievedAt: '2026-12-23T12:00:00.000Z',
    searchToken: 'tok',
  };
  const cheap = parseStayApiHotelItem(
    { hotel_id: '1', name: 'Budget Nest', address: 'Old Quarter, Hanoi', price: { amount: 4000, currency: 'INR' }, review_score: 8.2 },
    ctx
  )!;
  const pricey = parseStayApiHotelItem(
    { hotel_id: '2', name: 'Luxury Tower', address: 'Old Quarter, Hanoi', price: { amount: 14000, currency: 'INR' }, review_score: 9.4 },
    ctx
  )!;
  const unpriced = parseStayApiHotelItem(
    { hotel_id: '3', name: 'Mystery Stay', address: 'Old Quarter, Hanoi' },
    ctx
  )!;

  const underBudget = filterAndSortStayApiStays([pricey, unpriced, cheap], {
    maxBudgetPerNight: 3000,
    minRating: 4.0,
    locationQuery: 'old quarter',
    sortBy: 'price_asc',
  });
  assert.equal(underBudget.length, 1);
  assert.equal(underBudget[0].hotelId, '1');

  const sortedAll = filterAndSortStayApiStays([pricey, unpriced, cheap], { sortBy: 'price_asc' });
  assert.deepEqual(
    sortedAll.map((s) => s.hotelId),
    ['1', '2', '3']
  );
});

test('calculateTripBudget handles StayAPI confirmed prices without double-counting taxes', () => {
  const stay = parseStayApiHotelItem(
    {
      hotel_id: '777',
      name: 'Confirmed Stay Hanoi',
      price: { amount: 10000, currency: 'INR', tax_amount: 1200, taxes_included: true },
      review_score: 8.6,
    },
    {
      checkin: '2027-01-10',
      checkout: '2027-01-14',
      nights: 4,
      rooms: 1,
      requestedCurrency: 'INR',
      retrievedAt: '2026-12-23T12:00:00.000Z',
      searchToken: 'tok',
    }
  )!;

  const budget = calculateTripBudget({
    currency: 'INR',
    travelers: 2,
    nights: 4,
    daysCount: 5,
    targetBudget: 80000,
    tier: 'budget',
    selectedAccommodation: stay,
    itinerary: [],
    dailyFoodBudgetPerPerson: 1000,
  });

  const accItem = budget.items.find((i) => i.id === 'budget-accommodation');
  assert.ok(accItem);
  assert.equal(accItem.amount, 10000);
  assert.equal(accItem.taxesAmount, 1200);
  assert.match(accItem.note, /Confirmed price via StayAPI/);
  // Stay tax must NOT be re-added inside budget-taxes
  const taxItem = budget.items.find((i) => i.id === 'budget-taxes');
  assert.equal(taxItem?.amount, 0);
});
