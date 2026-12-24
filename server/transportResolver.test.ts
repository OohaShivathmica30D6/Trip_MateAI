import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTransportModes, type TransportResolverAdapters } from './transportResolver';
import { classifyTavilyTransitResponse } from './providers';
import { buildRealisticFallbackTransport, lookupFallbackCoords } from '../src/utils/transportFeasibility';

function makeMockAdapters(overrides: Partial<TransportResolverAdapters> = {}): TransportResolverAdapters {
  return {
    geocode: async (q) => ({ point: lookupFallbackCoords(q), freshness: 'demo_estimate' }),
    checkRoadRoute: async () => ({ kind: 'error', reason: 'mock_ors_unconfigured' }),
    checkFlights: async () => ({ status: 'unconfigured', reason: 'AVIATIONSTACK_API_KEY not configured' }),
    checkTransit: async () => ({ status: 'unconfigured', reason: 'TAVILY_API_KEY not configured' }),
    ...overrides,
  };
}

test('Chennai -> Bali returns flights ONLY; train, self-drive, and bus are unavailable with explicit reasons', async () => {
  const result = await resolveTransportModes(
    'Chennai',
    'Bali',
    { currency: 'INR', isInternational: true },
    makeMockAdapters({
      checkRoadRoute: async () => ({
        kind: 'no_route',
        reason: 'No continuous driving route found by OpenRouteService (separated by water).',
      }),
      checkTransit: async () => ({
        status: 'no_corridor',
        reason: 'Unavailable — Tavily search indicates no direct train corridor between Chennai and Bali.',
      }),
    })
  );

  assert.equal(result.separatedByWater, true);
  assert.ok(result.straightLineKm > 3800 && result.straightLineKm < 4800, `Expected ~4500km straight-line, got ${result.straightLineKm}`);

  // Available options: flight ONLY
  assert.deepEqual(
    result.transportOptions.map((t) => t.mode),
    ['flight']
  );
  const flight = result.transportOptions[0];
  assert.ok(flight.distanceKm > 4000, `Flight distance should reflect overseas route, got ${flight.distanceKm}`);
  assert.ok(flight.durationMinutes >= 480, `Overseas flight duration with layover should not be fake short time, got ${flight.durationMinutes}`);
  assert.equal(flight.verificationStatus, 'unverified_estimate');
  assert.ok(flight.verificationNote?.toLowerCase().includes('unverified'));
  assert.equal(result.recommendedTransportId, flight.id);

  // Unavailable modes: personal_vehicle, bus, train
  const unavailableModes = result.unavailableTransportModes.map((u) => u.mode);
  assert.ok(unavailableModes.includes('personal_vehicle'));
  assert.ok(unavailableModes.includes('bus'));
  assert.ok(unavailableModes.includes('train'));
  for (const u of result.unavailableTransportModes) {
    assert.equal(u.status, 'unavailable');
    assert.ok(u.reason.length > 15);
    assert.ok(u.checkedBy.length > 0);
  }
});

test('Chennai -> Bengaluru evaluates road, bus, train, and flight with live ORS & Tavily data', async () => {
  const result = await resolveTransportModes(
    'Chennai',
    'Bengaluru',
    { currency: 'INR', isInternational: false },
    makeMockAdapters({
      checkRoadRoute: async () => ({
        kind: 'ok',
        route: {
          distanceKm: 346,
          durationMinutes: 375,
          points: [
            { lat: 13.0827, lng: 80.2707 },
            { lat: 12.9716, lng: 77.5946 },
          ],
          freshness: 'live',
          provider: 'openrouteservice',
          sourceLabel: 'OpenRouteService Live Routing',
          profile: 'driving-car',
        },
      }),
      checkFlights: async () => ({
        status: 'ok',
        count: 6,
        airline: 'IndiGo',
        flightNumber: '6E402',
        departureTime: '08:15',
        arrivalTime: '09:20',
        durationMinutes: 65,
      }),
      checkTransit: async () => ({
        status: 'verified',
        summary: 'Tavily web search confirms an active train corridor between Chennai and Bengaluru.',
        sourceUrl: 'https://www.irctc.co.in/',
      }),
    })
  );

  assert.equal(result.separatedByWater, false);
  assert.equal(result.unavailableTransportModes.length, 0);

  const modes = result.transportOptions.map((t) => t.mode);
  assert.ok(modes.includes('flight'));
  assert.ok(modes.includes('personal_vehicle'));
  assert.ok(modes.includes('bus'));
  assert.ok(modes.includes('train'));

  const drive = result.transportOptions.find((t) => t.mode === 'personal_vehicle')!;
  assert.equal(drive.distanceKm, 346);
  assert.equal(drive.durationMinutes, 375);
  assert.equal(drive.verificationStatus, 'live');

  const flight = result.transportOptions.find((t) => t.mode === 'flight')!;
  assert.equal(flight.provider, 'IndiGo');
  assert.equal(flight.durationMinutes, 65);
  assert.equal(flight.verificationStatus, 'live');

  const train = result.transportOptions.find((t) => t.mode === 'train')!;
  assert.equal(train.verificationStatus, 'live');
});

test('Synchronous fallback builder also blocks impossible trains & 6h self-drive on Chennai -> Bali', () => {
  const res = buildRealisticFallbackTransport({
    origin: 'Chennai',
    destination: 'Bali',
    originCoords: lookupFallbackCoords('Chennai'),
    destCoords: lookupFallbackCoords('Bali'),
    currency: 'INR',
    isInternational: true,
  });

  assert.deepEqual(
    res.transportOptions.map((t) => t.mode),
    ['flight']
  );
  assert.ok(res.transportOptions[0].durationMinutes >= 480);
  assert.equal(res.transportOptions[0].verificationStatus, 'unverified_estimate');
  const blocked = res.unavailableTransportModes.map((u) => u.mode);
  assert.ok(blocked.includes('train'));
  assert.ok(blocked.includes('personal_vehicle'));
  assert.ok(blocked.includes('bus'));
});

test('Train availability is never inferred from ORS failure on a domestic route', async () => {
  const result = await resolveTransportModes(
    'Chennai',
    'Bengaluru',
    { currency: 'INR', isInternational: false },
    makeMockAdapters({
      checkRoadRoute: async () => ({ kind: 'no_route', reason: 'ORS temporary road gap' }),
      checkTransit: async () => ({
        status: 'verified',
        summary: 'Shatabdi and Vande Bharat trains run daily between Chennai and Bengaluru.',
      }),
    })
  );

  // Road and bus are marked unavailable due to ORS no_route, while train remains available!
  assert.ok(result.unavailableTransportModes.some((u) => u.mode === 'personal_vehicle'));
  assert.ok(result.unavailableTransportModes.some((u) => u.mode === 'bus'));
  const train = result.transportOptions.find((t) => t.mode === 'train');
  assert.ok(train, 'Train must NOT be blocked solely by ORS failure');
  assert.equal(train.verificationStatus, 'live');
});

test('classifyTavilyTransitResponse correctly distinguishes verified rail vs no rail corridor', () => {
  const neg = classifyTavilyTransitResponse('Chennai', 'Bali', 'train', [
    {
      title: 'How to get from Chennai to Bali',
      content: 'There is no direct train between Chennai and Bali as they are separated by ocean. Travel is only by flight.',
      url: 'https://example.com',
    },
  ]);
  assert.equal(neg.status, 'no_corridor');

  const pos = classifyTavilyTransitResponse('Chennai', 'Bengaluru', 'train', [
    {
      title: 'Chennai to Bengaluru Trains',
      content: 'Daily Shatabdi and Vande Bharat express trains run between Chennai and Bengaluru on IRCTC.',
      url: 'https://www.irctc.co.in/',
    },
  ]);
  assert.equal(pos.status, 'verified');
});

test('Noisy Tavily false-positive cannot override physical ocean separation on Chennai -> Bali', async () => {
  const result = await resolveTransportModes(
    'Chennai',
    'Bali',
    { currency: 'INR', isInternational: true },
    makeMockAdapters({
      checkRoadRoute: async () => ({ kind: 'no_route', reason: 'Separated by ocean' }),
      checkTransit: async () => ({
        status: 'verified',
        summary: 'Noisy SEO snippet mentioning express train to airport',
      }),
    })
  );

  assert.deepEqual(
    result.transportOptions.map((t) => t.mode),
    ['flight']
  );
  assert.ok(result.unavailableTransportModes.some((u) => u.mode === 'train'));
  assert.ok(result.unavailableTransportModes.some((u) => u.mode === 'personal_vehicle'));
  assert.ok(result.unavailableTransportModes.some((u) => u.mode === 'bus'));
});

test('Bangalore -> Hanoi budget-tier round-trip flight falls in realistic ₹25,000–₹38,000 per person range', async () => {
  const result = await resolveTransportModes(
    'Bangalore',
    'Hanoi',
    { currency: 'INR', isInternational: true, tier: 'budget' },
    makeMockAdapters({
      checkRoadRoute: async () => ({ kind: 'no_route', reason: 'International route' }),
      checkTransit: async () => ({ status: 'no_corridor', reason: 'No direct rail corridor' }),
    })
  );
  const flight = result.transportOptions.find((t) => t.mode === 'flight');
  assert.ok(flight, 'Expected flight option for Bangalore -> Hanoi');
  const roundTripPerPerson = flight.pricePerPerson * 2;
  assert.ok(
    roundTripPerPerson >= 25000 && roundTripPerPerson <= 38000,
    `Expected BLR-HAN budget round-trip fare ₹25,000–₹38,000/pax, got ₹${roundTripPerPerson}`
  );
});

test('ORS error marks self-drive and bus unavailable without fabricating driving durations, while rail stays independent', async () => {
  const result = await resolveTransportModes(
    'Chennai',
    'Bengaluru',
    { currency: 'INR', isInternational: false },
    makeMockAdapters({
      checkRoadRoute: async () => ({ kind: 'error', reason: 'ORS HTTP 503' }),
      checkRailRadar: async () => ({
        status: 'ok',
        fromCode: 'MAS',
        toCode: 'SBC',
        count: 1,
        trains: [
          {
            trainNumber: '20607',
            trainName: 'Vande Bharat Express',
            fromStationCode: 'MAS',
            toStationCode: 'SBC',
            departureTime: '05:50',
            arrivalTime: '10:25',
            durationMinutes: 275,
            distanceKm: 359,
          },
        ],
        message: '1 live train',
        retrievedAt: new Date().toISOString(),
      }),
    })
  );

  assert.ok(result.unavailableTransportModes.some((u) => u.mode === 'personal_vehicle'));
  assert.ok(result.unavailableTransportModes.some((u) => u.mode === 'bus'));
  assert.ok(!result.transportOptions.some((t) => t.mode === 'personal_vehicle'));
  assert.ok(!result.transportOptions.some((t) => t.mode === 'bus'));
  const train = result.transportOptions.find((t) => t.mode === 'train');
  assert.ok(train, 'Train must still be available from RailRadar when ORS errors');
  assert.equal(train.verificationStatus, 'live');
});

test('RailRadar no_trains marks train unavailable when Tavily is not verified', async () => {
  const result = await resolveTransportModes(
    'Chennai',
    'Bengaluru',
    { currency: 'INR', isInternational: false },
    makeMockAdapters({
      checkRoadRoute: async () => ({ kind: 'no_route', reason: 'no road' }),
      checkRailRadar: async () => ({
        status: 'no_trains',
        fromCode: 'MAS',
        toCode: 'SBC',
        count: 0,
        trains: [],
        message: 'No direct trains found by RailRadar.',
        retrievedAt: new Date().toISOString(),
      }),
    })
  );

  const blockedTrain = result.unavailableTransportModes.find((u) => u.mode === 'train');
  assert.ok(blockedTrain, 'Expected train to be marked unavailable on RailRadar no_trains');
  assert.ok(blockedTrain.checkedBy.includes('RailRadar API'));
});

