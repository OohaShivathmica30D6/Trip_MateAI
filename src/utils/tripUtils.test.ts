import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIso,
  diffDaysInclusive,
  formatDuration,
  generateIcsCalendar,
  inferCountryCode,
  isCrossCountryTrip,
  normalizeProviderPrice,
  optimizeActivityRoute,
  parseNaturalLanguageIntent,
} from './tripUtils';
import { INITIAL_DEMO_TRIPS } from '../data/demoTrips';
import type { ActivityItem } from '../types/travel';

test('date helpers compute inclusive duration and add days cleanly', () => {
  assert.equal(addDaysIso('2027-01-16', 4), '2027-01-20');
  assert.equal(diffDaysInclusive('2027-01-16', '2027-01-20'), 5);
  assert.equal(formatDuration(135), '2h 15m');
  assert.equal(formatDuration(45), '45m');
});

test('natural language parser extracts domestic budget trip accurately', () => {
  const intent = parseNaturalLanguageIntent('Plan a 5-day trip from Bangalore to Goa under ₹15,000.');
  assert.equal(intent.origin, 'Bangalore');
  assert.equal(intent.destination, 'Goa');
  assert.equal(intent.daysCount, 5);
  assert.equal(intent.currency, 'INR');
  assert.equal(intent.budgetCap, 15000);
  assert.equal(intent.isInternational, false);
});

test('natural language parser extracts international trip, travelers, and dietary tags', () => {
  const intent = parseNaturalLanguageIntent('Plan a 10-day international trip from India to Japan for two people with vegetarian food.');
  assert.equal(intent.origin, 'India');
  assert.equal(intent.destination, 'Japan');
  assert.equal(intent.daysCount, 10);
  assert.equal(intent.travelers, 2);
  assert.equal(intent.isInternational, true);
  assert.ok(intent.dietaryPreferences.includes('Vegetarian'));
});

test('natural language parser flags missing essential fields', () => {
  const intent = parseNaturalLanguageIntent('Compare scenic options');
  assert.ok(intent.missingFields.length >= 3);
});

test('route optimizer reduces or matches total sightseeing distance', () => {
  const stops: ActivityItem[] = [
    { id: '1', title: 'Start', startTime: '09:00', endTime: '10:00', durationMinutes: 60, category: 'sightseeing', neighborhood: 'A', description: '', costPerPerson: 0, openingHours: '', coords: { lat: 15.5, lng: 73.8 } },
    { id: '2', title: 'Far South', startTime: '10:30', endTime: '11:30', durationMinutes: 60, category: 'sightseeing', neighborhood: 'B', description: '', costPerPerson: 0, openingHours: '', coords: { lat: 15.0, lng: 74.0 } },
    { id: '3', title: 'Nearby North', startTime: '12:00', endTime: '13:00', durationMinutes: 60, category: 'sightseeing', neighborhood: 'C', description: '', costPerPerson: 0, openingHours: '', coords: { lat: 15.52, lng: 73.81 } },
  ];

  const { optimized, beforeKm, afterKm, savedKm } = optimizeActivityRoute(stops);
  assert.equal(optimized.length, 3);
  assert.equal(optimized[0].id, '1');
  assert.equal(optimized[1].id, '3');
  assert.ok(afterKm <= beforeKm);
  assert.ok(savedKm > 10);
});

test('provider price normalization handles strings, numbers, and invalid values', () => {
  assert.equal(normalizeProviderPrice('₹4,850'), 4850);
  assert.equal(normalizeProviderPrice(120.5), 120.5);
  assert.equal(normalizeProviderPrice('N/A', 99), 99);
});

test('ICS calendar export emits valid VCALENDAR and VEVENT entries', () => {
  const ics = generateIcsCalendar(INITIAL_DEMO_TRIPS[0]);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes('SUMMARY:Fontainhas Latin Quarter Stroll'));
  assert.ok(ics.includes('END:VCALENDAR'));
});

test('natural language parser extracts intermediate stops cleanly', () => {
  const intent = parseNaturalLanguageIntent(
    'Plan a 6-day trip from Bangalore to Goa via Hampi and Gokarna under ₹25,000.'
  );
  assert.equal(intent.origin, 'Bangalore');
  assert.equal(intent.destination, 'Goa');
  assert.deepEqual(intent.intermediateStops, ['Hampi', 'Gokarna']);
  assert.equal(intent.daysCount, 6);
  assert.equal(intent.budgetCap, 25000);
});

test('cross-country trips such as Bangalore -> Vietnam are always classified as INTERNATIONAL', () => {
  assert.equal(inferCountryCode('Vietnam'), 'VN');
  assert.equal(inferCountryCode('Ho Chi Minh City, Vietnam'), 'VN');
  assert.equal(inferCountryCode('Bangalore'), 'IN');

  const check1 = isCrossCountryTrip('Bangalore', 'Vietnam');
  assert.equal(check1.isInternational, true);
  assert.equal(check1.originCountry, 'IN');
  assert.equal(check1.destCountry, 'VN');

  const check2 = isCrossCountryTrip('Bangalore', 'Hanoi');
  assert.equal(check2.isInternational, true);

  const check3 = isCrossCountryTrip('Bangalore', 'Ho Chi Minh City, Vietnam');
  assert.equal(check3.isInternational, true);

  const intent = parseNaturalLanguageIntent('5 days Bangalore to Vietnam for 2 travelers budget ₹1,00,000');
  assert.equal(intent.isInternational, true);
});
