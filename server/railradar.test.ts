import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRailRadarCorridor,
  parseDurationToMinutes,
  parseRailRadarBetweenPayload,
  parseRailRadarFarePayload,
  parseRailRadarLivePayload,
  sanitizeStationCode,
  sanitizeTrainNumber,
} from './railradar';
import { resolveTransportModes } from './transportResolver';
import { lookupFallbackCoords, lookupRailStationCode } from '../src/utils/transportFeasibility';

test('sanitizeStationCode and sanitizeTrainNumber validate formats strictly', () => {
  assert.equal(sanitizeStationCode(' mas '), 'MAS');
  assert.equal(sanitizeStationCode('ndls'), 'NDLS');
  assert.equal(sanitizeStationCode('MAS/../../evil'), null);
  assert.equal(sanitizeStationCode(''), null);

  assert.equal(sanitizeTrainNumber('12007'), '12007');
  assert.equal(sanitizeTrainNumber('20607'), '20607');
  assert.equal(sanitizeTrainNumber('12'), null);
  assert.equal(sanitizeTrainNumber('12007abc'), null);
});

test('lookupRailStationCode maps Indian cities and accepts direct station codes', () => {
  assert.equal(lookupRailStationCode('Chennai'), 'MAS');
  assert.equal(lookupRailStationCode('Bengaluru'), 'SBC');
  assert.equal(lookupRailStationCode('Goa'), 'MAO');
  assert.equal(lookupRailStationCode('New Delhi'), 'NDLS');
  assert.equal(lookupRailStationCode('KJM'), 'KJM');
});

test('parseDurationToMinutes parses HH:MM, text, and numeric formats', () => {
  assert.equal(parseDurationToMinutes('04:25'), 265);
  assert.equal(parseDurationToMinutes('5h 10m'), 310);
  assert.equal(parseDurationToMinutes('145'), 145);
  assert.equal(parseDurationToMinutes(200), 200);
  assert.equal(parseDurationToMinutes(''), undefined);
});

test('parseRailRadarBetweenPayload parses RailRadar envelope without fabricating missing data', () => {
  const payload = {
    success: true,
    data: {
      trains: [
        {
          trainNumber: '20607',
          trainName: 'Vande Bharat Express',
          fromStationCode: 'MAS',
          toStationCode: 'SBC',
          departureTime: '05:50',
          arrivalTime: '10:25',
          duration: '04:35',
          distanceKm: 362,
          trainType: 'vande-bharat',
          classes: ['CC', 'EC'],
          liveStatus: { statusText: 'On time', delayMinutes: 0 },
        },
        {
          train_number: '12607',
          train_name: 'Lalbagh Express',
          from: { code: 'MAS', name: 'MGR Chennai Central', departureTime: '15:30' },
          to: { code: 'SBC', name: 'KSR Bengaluru', arrivalTime: '21:35' },
          durationMinutes: 365,
        },
      ],
    },
    meta: { executionTime: 18 },
  };

  const parsed = parseRailRadarBetweenPayload(payload, 'MAS', 'SBC', '2026-12-28', true);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.count, 2);
  assert.equal(parsed.trains[0].trainNumber, '20607');
  assert.equal(parsed.trains[0].durationMinutes, 275);
  assert.equal(parsed.trains[0].distanceKm, 362);
  assert.equal(parsed.trains[0].delayMinutes, 0);
  assert.deepEqual(parsed.trains[0].classes, ['CC', 'EC']);

  // Second train omits distanceKm/delayMinutes — must remain undefined, never fabricated
  assert.equal(parsed.trains[1].trainNumber, '12607');
  assert.equal(parsed.trains[1].distanceKm, undefined);
  assert.equal(parsed.trains[1].delayMinutes, undefined);
});

test('parseRailRadarLivePayload and parseRailRadarFarePayload parse responses safely', () => {
  const live = parseRailRadarLivePayload(
    {
      success: true,
      data: {
        trainName: 'Shatabdi Express',
        currentStation: { name: 'Katpadi Jn', code: 'KPD' },
        statusText: 'Running 12 min late',
        delayMinutes: 12,
      },
    },
    '12007'
  );
  assert.equal(live.status, 'ok');
  assert.equal(live.currentStation, 'Katpadi Jn');
  assert.equal(live.delayMinutes, 12);

  const fare = parseRailRadarFarePayload(
    {
      success: true,
      data: {
        fare: { baseFare: 680, reservationCharge: 40, superfastCharge: 45, gst: 39, totalFare: 804 },
      },
    },
    '12007',
    'MAS',
    'SBC',
    'CC',
    'GN',
    '2026-12-28'
  );
  assert.equal(fare.status, 'ok');
  assert.equal(fare.totalFare, 804);
  assert.equal(fare.baseFare, 680);
  assert.equal(fare.gst, 39);
});

test('checkRailRadarCorridor marks international routes as not_applicable', async () => {
  const res = await checkRailRadarCorridor({ origin: 'Chennai', destination: 'Bali' });
  assert.equal(res.status, 'not_applicable');
  assert.equal(res.count, 0);
});

test('resolveTransportModes uses RailRadar live trains on Indian domestic corridors', async () => {
  const result = await resolveTransportModes(
    'Chennai',
    'Bengaluru',
    { currency: 'INR', isInternational: false, departureDate: '2026-12-28' },
    {
      geocode: async (q) => ({ point: lookupFallbackCoords(q), freshness: 'demo_estimate' }),
      checkRoadRoute: async () => ({ kind: 'error', reason: 'mock' }),
      checkFlights: async () => ({ status: 'unconfigured', reason: 'mock' }),
      checkTransit: async () => ({ status: 'unconfigured', reason: 'mock' }),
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
            distanceKm: 362,
            trainType: 'vande-bharat',
            classes: ['CC', 'EC'],
            delayMinutes: 0,
          },
        ],
        message: 'Loaded 1 live train',
        retrievedAt: new Date().toISOString(),
      }),
    }
  );

  const rail = result.transportOptions.find((t) => t.mode === 'train');
  assert.ok(rail, 'Expected RailRadar train option');
  assert.equal(rail.serviceNumber, '20607');
  assert.equal(rail.departureTime, '05:50');
  assert.equal(rail.arrivalTime, '10:25');
  assert.equal(rail.durationMinutes, 275);
  assert.equal(rail.verificationStatus, 'live');
  assert.equal(rail.railRadarData?.fareIsLive, false);
  assert.ok(rail.verificationNote?.includes('RailRadar'));
});
