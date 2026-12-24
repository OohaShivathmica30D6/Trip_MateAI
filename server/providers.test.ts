import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrsCoordinates,
  classifyGooglePlacesHttpError,
  computeIndianHotelGstRate,
  computeStayNights,
  downsampleRoutePoints,
  extractIndicativeNightlyRate,
  formatGooglePriceLevel,
  getGooglePlacesApiKey,
  getProviderStatusReport,
  hasGooglePlacesKey,
  isValidGooglePhotoName,
  mapTransportModeToOrsProfile,
  parseGooglePlaceToHotelStay,
  resolveCountryIso,
} from './providers';

test('buildOrsCoordinates orders coordinates as [lng, lat] with intermediate waypoints', () => {
  const coords = buildOrsCoordinates(
    { lat: 12.9716, lng: 77.5946 },
    { lat: 15.2993, lng: 74.124 },
    [{ lat: 15.335, lng: 76.46 }]
  );
  assert.deepEqual(coords, [
    [77.5946, 12.9716],
    [76.46, 15.335],
    [74.124, 15.2993],
  ]);
});

test('mapTransportModeToOrsProfile maps bicycle, walking, and ground modes properly', () => {
  assert.equal(mapTransportModeToOrsProfile('bicycle'), 'cycling-regular');
  assert.equal(mapTransportModeToOrsProfile('walking'), 'foot-walking');
  assert.equal(mapTransportModeToOrsProfile('personal_vehicle'), 'driving-car');
  assert.equal(mapTransportModeToOrsProfile('bus'), 'driving-car');
  assert.equal(mapTransportModeToOrsProfile(undefined), 'driving-car');
});

test('downsampleRoutePoints preserves endpoints and respects maxPoints', () => {
  const dense = Array.from({ length: 100 }, (_, i) => ({ lat: i * 0.01, lng: i * 0.02 }));
  const sampled = downsampleRoutePoints(dense, 10);
  assert.equal(sampled.length, 10);
  assert.deepEqual(sampled[0], dense[0]);
  assert.deepEqual(sampled[9], dense[99]);
});

test('getProviderStatusReport includes Google Places API (New) and omits Amadeus/Ktemia', () => {
  const report = getProviderStatusReport();
  const ors = report.find((p) => p.name === 'OpenRouteService Routing');
  assert.ok(ors, 'Expected OpenRouteService Routing entry in provider status report');
  assert.equal(typeof ors.configured, 'boolean');
  assert.ok(ors.fallback.toLowerCase().includes('osrm'));

  const gplaces = report.find((p) => p.name === 'Google Places API (New)');
  assert.ok(gplaces, 'Expected Google Places API (New) entry in provider status report');
  assert.equal(typeof gplaces.configured, 'boolean');

  const amadeus = report.find((p) => p.name.toLowerCase().includes('amadeus'));
  assert.equal(amadeus, undefined, 'Expected Amadeus entry to be removed');

  const ktemia = report.find((p) => p.name.toLowerCase().includes('ktemia'));
  assert.equal(ktemia, undefined, 'Expected Ktemia entry to be removed');
});

test('hasGooglePlacesKey prefers GOOGLE_PLACES_API_KEY, then VITE_GOOGLE_MAPS_API_KEY, then GOOGLE_MAPS_API_KEY', () => {
  const prevPlaces = process.env.GOOGLE_PLACES_API_KEY;
  const prevVite = process.env.VITE_GOOGLE_MAPS_API_KEY;
  const prevPlain = process.env.GOOGLE_MAPS_API_KEY;
  try {
    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_MAPS_API_KEY;
    assert.equal(hasGooglePlacesKey(), false);
    assert.equal(getGooglePlacesApiKey(), null);

    process.env.VITE_GOOGLE_MAPS_API_KEY = 'MY_GOOGLE_MAPS_API_KEY';
    assert.equal(hasGooglePlacesKey(), false);

    process.env.GOOGLE_MAPS_API_KEY = '"fallback-key-123"';
    assert.equal(hasGooglePlacesKey(), true);
    assert.equal(getGooglePlacesApiKey(), 'fallback-key-123');

    process.env.VITE_GOOGLE_MAPS_API_KEY = '"vite-key-456"';
    assert.equal(getGooglePlacesApiKey(), 'vite-key-456');

    process.env.GOOGLE_PLACES_API_KEY = '"places-key-789"';
    assert.equal(getGooglePlacesApiKey(), 'places-key-789');
  } finally {
    if (prevPlaces === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
    else process.env.GOOGLE_PLACES_API_KEY = prevPlaces;
    if (prevVite === undefined) delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    else process.env.VITE_GOOGLE_MAPS_API_KEY = prevVite;
    if (prevPlain === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = prevPlain;
  }
});

test('isValidGooglePhotoName validates resource names strictly', () => {
  assert.equal(isValidGooglePhotoName('places/ChIJ123_abc-def/photos/AUc7tX_99-abc='), true);
  assert.equal(isValidGooglePhotoName('places/../secret/photos/abc'), false);
  assert.equal(isValidGooglePhotoName('https://example.com/photo.jpg'), false);
  assert.equal(isValidGooglePhotoName(''), false);
});

test('formatGooglePriceLevel maps Google enum values to friendly labels', () => {
  assert.equal(formatGooglePriceLevel('PRICE_LEVEL_INEXPENSIVE'), '$ Budget');
  assert.equal(formatGooglePriceLevel('PRICE_LEVEL_MODERATE'), '$$ Moderate');
  assert.equal(formatGooglePriceLevel('PRICE_LEVEL_EXPENSIVE'), '$$$ Upscale');
  assert.equal(formatGooglePriceLevel('PRICE_LEVEL_VERY_EXPENSIVE'), '$$$$ Luxury');
  assert.equal(formatGooglePriceLevel(undefined), undefined);
});

test('computeStayNights calculates nights accurately and defaults safely to 1', () => {
  assert.equal(computeStayNights('2027-01-10', '2027-01-13'), 3);
  assert.equal(computeStayNights('2027-01-10', '2027-01-10'), 1);
  assert.equal(computeStayNights('2027-01-13', '2027-01-10'), 1);
  assert.equal(computeStayNights('invalid', '2027-01-13'), 1);
});

test('resolveCountryIso maps currencies to ISO alpha-2 and honors explicit ISO override', () => {
  assert.equal(resolveCountryIso(undefined, 'INR'), 'IN');
  assert.equal(resolveCountryIso(undefined, 'USD'), 'US');
  assert.equal(resolveCountryIso('fr', 'INR'), 'FR');
  assert.equal(resolveCountryIso('invalid', undefined), 'IN');
});

test('classifyGooglePlacesHttpError maps 429, 403, 400, and 404 responses cleanly', () => {
  const rate = classifyGooglePlacesHttpError(
    429,
    JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } })
  );
  assert.equal(rate.code, 'RATE_LIMIT_EXCEEDED');
  assert.equal(rate.httpStatus, 429);

  const denied = classifyGooglePlacesHttpError(
    403,
    JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'API not enabled' } })
  );
  assert.equal(denied.code, 'PERMISSION_DENIED');
  assert.equal(denied.httpStatus, 403);

  const bad = classifyGooglePlacesHttpError(
    400,
    JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Bad field mask' } })
  );
  assert.equal(bad.code, 'INVALID_SEARCH_TOKEN');
  assert.equal(bad.httpStatus, 400);

  const none = classifyGooglePlacesHttpError(
    404,
    JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'Place not found' } })
  );
  assert.equal(none.code, 'NO_RESULTS');
  assert.equal(none.httpStatus, 404);
});

test('parseGooglePlaceToHotelStay proxies photos and never fabricates missing room rates or taxes', () => {
  const stay = parseGooglePlaceToHotelStay(
    {
      id: 'ChIJ_hotel_123',
      displayName: { text: 'Sea Breeze Residency' },
      shortFormattedAddress: 'Fort Kochi, Kochi',
      formattedAddress: '12 Beach Road, Fort Kochi, Kochi, Kerala',
      location: { latitude: 9.9658, longitude: 76.2421 },
      rating: 4.6,
      userRatingCount: 412,
      priceLevel: 'PRICE_LEVEL_MODERATE',
      photos: [{ name: 'places/ChIJ_hotel_123/photos/photo_abc123' }],
      googleMapsUri: 'https://maps.google.com/?cid=12345',
      editorialSummary: { text: 'Calm heritage stay near the waterfront.' },
      accessibilityOptions: { wheelchairAccessibleEntrance: true },
    },
    3,
    'INR'
  );
  assert.ok(stay);
  assert.equal(stay.hotelId, 'ChIJ_hotel_123');
  assert.equal(stay.guestScore, 4.6);
  assert.equal(stay.userRatingCount, 412);
  assert.equal(stay.priceLevel, '$$ Moderate');
  assert.equal(stay.baseStayPrice, undefined);
  assert.equal(stay.totalStayPrice, undefined);
  assert.equal(stay.taxAmount, undefined);
  assert.equal(stay.verificationBadge, 'Google Places Verified');
  assert.equal(
    stay.imageUrl,
    '/api/hotels/photo?name=places%2FChIJ_hotel_123%2Fphotos%2Fphoto_abc123&maxWidthPx=800'
  );
  assert.equal(stay.googleMapsUri, 'https://maps.google.com/?cid=12345');
  assert.ok(stay.amenities.includes('Step-free entrance'));

  const withRange = parseGooglePlaceToHotelStay(
    {
      id: 'ChIJ_hotel_456',
      displayName: { text: 'Harbor Inn' },
      priceRange: {
        startPrice: { currencyCode: 'INR', units: '3500' },
        endPrice: { currencyCode: 'INR', units: '5200' },
      },
    },
    2,
    'INR'
  );
  assert.ok(withRange);
  assert.equal(withRange.baseRatePerNight, 3500);
  assert.equal(withRange.baseStayPrice, 7000);
  assert.equal(withRange.totalStayPrice, undefined);
  assert.equal(withRange.imageUrl, undefined);
  assert.ok(withRange.priceRangeLabel?.includes('3,500'));

  // Guard against null/missing id or displayName
  assert.equal(parseGooglePlaceToHotelStay({} as never, 2, 'INR'), null);
  assert.equal(parseGooglePlaceToHotelStay(null as never, 2, 'INR'), null);
  assert.equal(parseGooglePlaceToHotelStay({ id: 'only-id' }, 2, 'INR'), null);
});

test('computeIndianHotelGstRate applies Indian GST slabs accurately', () => {
  assert.equal(computeIndianHotelGstRate(900), 0);
  assert.equal(computeIndianHotelGstRate(1000), 0);
  assert.equal(computeIndianHotelGstRate(1001), 12);
  assert.equal(computeIndianHotelGstRate(3500), 12);
  assert.equal(computeIndianHotelGstRate(7500), 12);
  assert.equal(computeIndianHotelGstRate(7501), 18);
  assert.equal(computeIndianHotelGstRate(15000), 18);
});

test('extractIndicativeNightlyRate extracts median matching currency rate and filters outliers', () => {
  const res = extractIndicativeNightlyRate(
    [
      { title: 'Sea Breeze Residency', content: 'Rates start from ₹3,200 per night. Booking fee ₹50.' },
      { title: 'Compare Deals', content: 'Average room rate is Rs. 4,000 in peak season; ₹4,800 weekends.' },
    ],
    'INR'
  );
  assert.ok(res);
  assert.equal(res.currency, 'INR');
  assert.equal(res.ratePerNight, 4000);

  const empty = extractIndicativeNightlyRate(
    [{ title: 'Review', content: 'Great hotel with 4.5 star rating and 1200 reviews.' }],
    'INR'
  );
  assert.equal(empty, null);

  const vndRate = extractIndicativeNightlyRate(
    [
      {
        title: 'Hanoi Tour Package',
        content: '5-day Vietnam tour package ₹95,000 including airfare.',
      },
      {
        title: 'Hanoi Boutique Hotel',
        content: 'Hotel room average ₫900,000 per night.',
      },
      {
        title: 'Booking Info',
        content: 'Typical nightly rate 1,100,000 VND for standard double room.',
      },
    ],
    'INR'
  );
  assert.ok(vndRate);
  assert.equal(vndRate.currency, 'VND');
  assert.equal(vndRate.ratePerNight, 1000000);
});
