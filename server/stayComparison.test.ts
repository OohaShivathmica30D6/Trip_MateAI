import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AccommodationOption } from '../src/types/travel';
import { compareStaysAcrossProviders, mergeStayListings } from './stayComparison';

const makeGoogleStay = (overrides: Partial<AccommodationOption> = {}): AccommodationOption => ({
  id: 'gplaces-abc',
  hotelId: 'ChIJ_abc',
  sourceProvider: 'google_places',
  comparedSources: ['google_places'],
  name: 'Taj Exotica Resort & Spa',
  type: 'resort',
  neighborhood: 'Benaulim, Goa',
  tier: 'luxury',
  pricePerNight: 0,
  roomsRequired: 1,
  taxesPercent: 0,
  rating: 4.7,
  guestScore: 4.7,
  guestScoreScale: 5,
  userRatingCount: 4120,
  reviewLabel: '4.7/5 (4,120 Google reviews)',
  amenities: ['Pool', 'Wi-Fi'],
  accessibilityNote: 'Check on Maps',
  coords: { lat: 15.252, lng: 73.924 },
  bookingUrl: 'https://maps.google.com/?cid=123',
  googleMapsUri: 'https://maps.google.com/?cid=123',
  freshness: 'live',
  verificationBadge: 'Google Places Verified',
  googlePlacesData: {
    placeId: 'ChIJ_abc',
    rating: 4.7,
    userRatingCount: 4120,
    googleMapsUri: 'https://maps.google.com/?cid=123',
  },
  ...overrides,
});

const makeStayApiStay = (overrides: Partial<AccommodationOption> = {}): AccommodationOption => ({
  id: 'stayapi-999',
  hotelId: '999',
  sourceProvider: 'stayapi',
  comparedSources: ['stayapi'],
  name: 'Taj Exotica Resort Spa',
  type: 'resort',
  neighborhood: 'Benaulim',
  tier: 'luxury',
  pricePerNight: 18500,
  roomsRequired: 1,
  taxesPercent: 18,
  rating: 9.2,
  guestScore: 9.2,
  guestScoreScale: 10,
  userRatingCount: 1580,
  reviewLabel: '9.2/10 Booking.com',
  amenities: ['Beachfront', 'Breakfast'],
  accessibilityNote: 'Confirm directly',
  coords: { lat: 15.2525, lng: 73.9242 },
  bookingUrl: 'https://www.booking.com/hotel/in/taj-exotica.html',
  providerUrl: 'https://www.booking.com/hotel/in/taj-exotica.html',
  totalStayPrice: 43660,
  baseStayPrice: 37000,
  taxAmount: 6660,
  taxesIncluded: false,
  priceType: 'confirmed',
  availabilityStatus: 'available',
  sellerCurrency: 'INR',
  freshness: 'live',
  verificationBadge: 'StayAPI Verified',
  ...overrides,
});

describe('mergeStayListings', () => {
  it('merges matching Google Places and StayAPI hotels without mixing rating scales', () => {
    const { stays, matchedCount } = mergeStayListings([makeGoogleStay()], [makeStayApiStay()]);
    assert.equal(matchedCount, 1);
    assert.equal(stays.length, 1);

    const combined = stays[0];
    assert.equal(combined.sourceProvider, 'combined');
    assert.equal(combined.verificationBadge, 'Google Places + StayAPI');
    assert.deepEqual(combined.comparedSources, ['google_places', 'stayapi']);
    assert.equal(combined.googlePlacesData?.rating, 4.7);
    assert.equal(combined.stayApiData?.rating, 9.2);
    assert.equal(combined.stayApiData?.scale, 10);
    assert.equal(combined.totalStayPrice, 43660);
    assert.ok(combined.amenities.includes('Pool'));
    assert.ok(combined.amenities.includes('Beachfront'));
  });

  it('keeps unmatched hotels from both providers separate', () => {
    const g = makeGoogleStay({ name: 'Alila Diwa Goa', coords: { lat: 15.301, lng: 73.918 } });
    const s = makeStayApiStay({ name: 'W Goa Vagator', coords: { lat: 15.598, lng: 73.736 } });
    const { stays, matchedCount } = mergeStayListings([g], [s]);
    assert.equal(matchedCount, 0);
    assert.equal(stays.length, 2);
  });
});

describe('compareStaysAcrossProviders', () => {
  it('skips StayAPI cleanly when includeStayApi is false and attaches Aviationstack arrival context', async () => {
    let stayApiCalled = false;
    const result = await compareStaysAcrossProviders(
      {
        origin: 'Bangalore',
        destination: 'Goa',
        checkin: '2026-12-28',
        checkout: '2026-12-30',
        adults: 2,
        rooms: 1,
        currency: 'INR',
        includeStayApi: false,
      },
      {
        hasGoogleKey: () => true,
        hasStayApiKey: () => true,
        hasAviationKey: () => true,
        searchGoogle: async () => ({
          status: 'ok',
          searchToken: 'tok',
          locationId: 'goa',
          locationName: 'Goa',
          checkin: '2026-12-28',
          checkout: '2026-12-30',
          nights: 2,
          adults: 2,
          rooms: 1,
          country: 'IN',
          cached: false,
          hotels: [
            {
              hotelId: 'g1',
              name: 'Taj Exotica Resort & Spa',
              neighborhood: 'Benaulim, Goa',
              guestScore: 4.7,
              userRatingCount: 4120,
              reviewLabel: '4.7/5',
              amenities: ['Pool'],
              freebies: [],
              coords: { lat: 15.252, lng: 73.924 },
              providerUrl: 'https://maps.google.com/?cid=123',
              googleMapsUri: 'https://maps.google.com/?cid=123',
              providerName: 'Google Maps',
              nights: 2,
              taxEstimated: true,
              currency: 'INR',
              verificationBadge: 'Google Places Verified',
            },
          ],
        }),
        searchStayApi: async () => {
          stayApiCalled = true;
          return {
            status: 'error',
            code: 'NO_RESULTS',
            httpStatus: 404,
            message: 'Should not be called',
          };
        },
        checkFlights: async (dep, arr) => {
          assert.equal(dep, 'BLR');
          assert.equal(arr, 'GOI');
          return {
            status: 'ok',
            count: 3,
            airline: 'IndiGo',
            flightNumber: '6E512',
            departureTime: '08:15',
            arrivalTime: '09:30',
            durationMinutes: 75,
          };
        },
      }
    );

    assert.equal(stayApiCalled, false);
    assert.equal(result.sources.stayApi.status, 'skipped');
    assert.equal(result.sources.googlePlaces.status, 'ok');
    assert.equal(result.sources.aviationstack.status, 'ok');
    assert.equal(result.sources.aviationstack.airline, 'IndiGo');
    assert.equal(result.stays.length, 1);
  });

  it('returns partial success when StayAPI fails (404/401) while Google Places succeeds', async () => {
    const result = await compareStaysAcrossProviders(
      {
        origin: 'Mumbai',
        destination: 'Goa',
        checkin: '2026-12-28',
        checkout: '2026-12-30',
        adults: 2,
        rooms: 1,
        currency: 'INR',
        includeStayApi: true,
      },
      {
        hasGoogleKey: () => true,
        hasStayApiKey: () => true,
        hasAviationKey: () => false,
        searchGoogle: async () => ({
          status: 'ok',
          searchToken: 'tok',
          locationId: 'goa',
          locationName: 'Goa',
          checkin: '2026-12-28',
          checkout: '2026-12-30',
          nights: 2,
          adults: 2,
          rooms: 1,
          country: 'IN',
          cached: false,
          hotels: [
            {
              hotelId: 'g1',
              name: 'Caravela Beach Resort',
              neighborhood: 'Varca, Goa',
              guestScore: 4.4,
              userRatingCount: 2500,
              reviewLabel: '4.4/5',
              amenities: ['Beach'],
              freebies: [],
              coords: { lat: 15.22, lng: 73.93 },
              providerUrl: 'https://maps.google.com/?cid=456',
              googleMapsUri: 'https://maps.google.com/?cid=456',
              providerName: 'Google Maps',
              nights: 2,
              taxEstimated: true,
              currency: 'INR',
              verificationBadge: 'Google Places Verified',
            },
          ],
        }),
        searchStayApi: async () => ({
          status: 'error',
          code: 'NO_RESULTS',
          httpStatus: 404,
          message: 'StayAPI could not resolve destination "Goa".',
        }),
      }
    );

    assert.equal(result.status, 'ok');
    assert.equal(result.sources.googlePlaces.status, 'ok');
    assert.equal(result.sources.stayApi.status, 'no_results');
    assert.equal(result.sources.aviationstack.status, 'unconfigured');
    assert.equal(result.stays.length, 1);
    assert.equal(result.stays[0].name, 'Caravela Beach Resort');
  });
});
