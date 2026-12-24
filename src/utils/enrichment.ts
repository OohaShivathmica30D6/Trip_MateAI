import type { AccommodationOption, TransportOption, TripPlan } from '../types/travel';
import { ensureConsistentTripBudget, formatMoney } from './budget';
import { inferCountryCode, isCrossCountryTrip } from './tripUtils';

function stableNumber(seed: string, min: number, max: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return min + (hash % (max - min + 1));
}

export function enrichAccommodationOption(
  stay: AccommodationOption,
  _destination: string,
  travelers: number
): AccommodationOption {
  const rooms = Math.max(1, stay.roomsRequired ?? Math.ceil(travelers / 2));
  const rawImg = stay.imageUrl?.trim() || '';
  const safeImageUrl =
    rawImg && (/^https?:\/\//i.test(rawImg) || rawImg.startsWith('/api/hotels/photo?'))
      ? rawImg
      : undefined;

  if (stay.sourceProvider === 'stayapi') {
    return {
      ...stay,
      imageUrl: safeImageUrl,
      roomsRequired: rooms,
      verificationBadge: stay.verificationBadge || 'StayAPI Verified',
    };
  }

  if (stay.sourceProvider === 'combined') {
    return {
      ...stay,
      imageUrl: safeImageUrl,
      roomsRequired: rooms,
      verificationBadge: stay.verificationBadge || 'Google Places + StayAPI',
    };
  }

  if (stay.sourceProvider === 'google_places') {
    return {
      ...stay,
      imageUrl: safeImageUrl,
      roomsRequired: rooms,
      verificationBadge: stay.verificationBadge || 'Google Places Verified',
    };
  }

  return {
    ...stay,
    imageUrl: safeImageUrl,
    roomsRequired: rooms,
  };
}

export function enrichTransportOption(
  option: TransportOption,
  intermediateStops: string[] = []
): TransportOption {
  // Flights already carry concise airport/airline info — keep them clean and lightly filled
  const viaNote =
    intermediateStops.length > 0
      ? ` via ${intermediateStops.join(' → ')}`
      : '';
  const priceStr = formatMoney(option.pricePerPerson, option.currency);

  if (option.mode === 'flight') {
    return {
      ...option,
      boardingPoint: option.boardingPoint || `${option.origin} Airport (Departures Terminal)`,
      dropPoint: option.dropPoint || `${option.destination} Airport (Arrivals)`,
      classOrSeat: option.classOrSeat || 'Economy (standard cabin seat)',
      baggageAllowance: option.baggageAllowance || '7 kg cabin + 15 kg check-in (verify carrier tier)',
      cancellationPolicy: option.cancellationPolicy || 'Airline fare rules apply; flexible fare recommended.',
      fareBreakdown: option.fareBreakdown || `${priceStr}/pax base + typical airport fees (one-way est.)`,
      bestFor: option.bestFor || 'Fastest intercity or international connection',
      bookingTip: option.bookingTip || (intermediateStops.length > 0
        ? `Note: Direct flights skip ${intermediateStops.join(', ')}. Consider rail or road if you want to visit stops in between.`
        : 'Arrive 2 hrs prior (domestic) or 3 hrs prior (international).'),
    };
  }

  const num = stableNumber(`${option.id}-${option.origin}-${option.destination}`, 1100, 9899);

  switch (option.mode) {
    case 'train':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `Express #${num}`,
        boardingPoint: option.boardingPoint || `${option.origin} Central / Junction Railway Station (verify platform on live board)`,
        dropPoint: option.dropPoint || `${option.destination} Main Railway Station${viaNote}`,
        classOrSeat: option.classOrSeat || (option.overnight ? 'AC 2-Tier / 3-Tier Sleeper Berth (Reserved)' : 'AC Chair Car / Reserved Window Seat'),
        baggageAllowance: option.baggageAllowance || 'Up to 35–40 kg included in compartment racks (no strict liquid cap)',
        amenities: option.amenities || ['Reserved berth/seat', 'Charging socket', 'Onboard pantry / station catering', 'Overhead luggage rack'],
        cancellationPolicy: option.cancellationPolicy || 'Partial refund up to 48 hrs before departure; sliding clerkage fee applies.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax one-way (base rail fare + reservation charge est.)`,
        bookingTip: option.bookingTip || `Book 30–60 days ahead for confirmed seats; carry valid photo ID.${viaNote ? ` Check halt times at ${intermediateStops.join(', ')} for break-journey stops.` : ''}`,
        bestFor: option.bestFor || 'Best comfort, lowest CO₂, and city-center-to-city-center arrival',
      };

    case 'bus':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `Coach AC-${num % 900 + 100}`,
        boardingPoint: option.boardingPoint || `${option.origin} Main Intercity Bus Terminal / Highway Pickup Hub`,
        dropPoint: option.dropPoint || `${option.destination} Central Bus Stand / Major Junction${viaNote}`,
        classOrSeat: option.classOrSeat || (option.overnight ? 'AC Multi-Axle Semi-Sleeper / Sleeper Berth (2+1 layout)' : 'AC Volvo Executive Recliner (2+2)'),
        baggageAllowance: option.baggageAllowance || '1 large suitcase (underbelly hold) + 1 cabin backpack per traveler',
        amenities: option.amenities || ['AC climate control', 'USB charging port', 'Live GPS bus tracking', option.overnight ? 'Blanket & pillow' : 'Reclining backrest', '1–2 scheduled rest stops'],
        cancellationPolicy: option.cancellationPolicy || 'Tiered refund: 80–90% before 24 hrs, lower within 12 hrs of pickup.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax one-way (seat/berth fare + highway toll incl.)`,
        bookingTip: option.bookingTip || `Arrive 20 min before boarding; keep digital ticket ready and save driver contact.${viaNote ? ` Request drop/pickup near ${intermediateStops.join(', ')} bypass.` : ''}`,
        bestFor: option.bestFor || 'Budget-friendly flexible timings and overnight hotel savings',
      };

    case 'personal_vehicle':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `Highway Corridor${viaNote}`,
        boardingPoint: option.boardingPoint || `Door-to-door departure from your home/stay in ${option.origin}`,
        dropPoint: option.dropPoint || `Direct arrival at your selected stay in ${option.destination}${viaNote}`,
        classOrSeat: option.classOrSeat || 'Private Hatchback / Sedan / SUV (full boot space)',
        baggageAllowance: option.baggageAllowance || 'Flexible trunk capacity (2–4 suitcases + daypacks)',
        amenities: option.amenities || ['Stop anytime for viewpoints & meals', 'Flexible start time', 'Door-to-door luggage', 'Music & AC control'],
        cancellationPolicy: option.cancellationPolicy || 'No booking cancellation penalty; fuel & toll spend only when driving.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax one-way est. (fuel split + FASTag/highway tolls)`,
        bookingTip: option.bookingTip || `Start before 06:30 to beat city traffic; inspect tires, coolant & FASTag balance.${viaNote ? ` Ideal for scenic detours via ${intermediateStops.join(' → ')}.` : ''}`,
        bestFor: option.bestFor || 'Maximum freedom for road trips, families, and intermediate stops',
      };

    case 'rental_car':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `Self-Drive / Chauffeur Hire`,
        boardingPoint: option.boardingPoint || `${option.origin} City Hub / Airport Car Rental Counter`,
        dropPoint: option.dropPoint || `${option.destination} Drop Hub or Round-Trip Return${viaNote}`,
        classOrSeat: option.classOrSeat || 'Compact SUV / Sedan (AC, automatic or manual)',
        baggageAllowance: option.baggageAllowance || '3 medium suitcases + carry-ons',
        amenities: option.amenities || ['Basic insurance coverage', 'GPS / phone mount', '24×7 roadside assistance', 'Flexible sightseeing halts'],
        cancellationPolicy: option.cancellationPolicy || 'Free cancellation usually 24–48 hrs prior; check refundable deposit terms.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax one-way est. (rental share + fuel + tolls; excludes refundable deposit)`,
        bookingTip: option.bookingTip || 'Record walk-around photos/video at pickup and confirm exact km & fuel policy.',
        bestFor: option.bestFor || 'Groups wanting private flexibility without driving their own car',
      };

    case 'motorcycle_scooter':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `Two-Wheeler Touring Route`,
        boardingPoint: option.boardingPoint || `${option.origin} Rental Hub / Parking`,
        dropPoint: option.dropPoint || `${option.destination} Stay Parking${viaNote}`,
        classOrSeat: option.classOrSeat || 'Touring Motorcycle / Scooter (2 certified helmets)',
        baggageAllowance: option.baggageAllowance || '1 soft tail-bag or backpack (10–15 kg recommended)',
        amenities: option.amenities || ['Easy narrow-lane access', 'Low parking fees', 'Flexible cafe & photo stops'],
        cancellationPolicy: option.cancellationPolicy || 'Usually flexible up to 12–24 hrs prior; license check required.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax one-way est. (fuel + rental share)`,
        bookingTip: option.bookingTip || 'Carry original driving license, wear full-face helmet & avoid night highway riding in rain.',
        bestFor: option.bestFor || 'Solo/duo explorers on coastal or hill roads with light luggage',
      };

    case 'ferry':
    case 'boat_cruise':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `Vessel #TM-${num % 90 + 10}`,
        boardingPoint: option.boardingPoint || `${option.origin} Ferry Terminal / Jetty Gate`,
        dropPoint: option.dropPoint || `${option.destination} Harbor Jetty${viaNote}`,
        classOrSeat: option.classOrSeat || 'Covered Upper/Lower Deck Seating (AC lounge optional)',
        baggageAllowance: option.baggageAllowance || '1 checked bag + 1 daypack per passenger',
        amenities: option.amenities || ['Open deck scenic views', 'Life jackets & safety briefing', 'Refreshment counter', 'Restrooms onboard'],
        cancellationPolicy: option.cancellationPolicy || 'Weather-dependent refund or reschedule; verify 24 hrs prior.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax one-way (passenger ticket + port fee est.)`,
        bookingTip: option.bookingTip || 'Reach jetty 30 min early for boarding pass; carry motion-sickness tablets if breezy.',
        bestFor: option.bestFor || 'Scenic coastal crossings and relaxed island hops',
      };

    case 'metro':
    case 'local_bus_tram':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `City Transit Line ${num % 9 + 1}`,
        boardingPoint: option.boardingPoint || `Nearest ${option.origin} Metro / Transit Station`,
        dropPoint: option.dropPoint || `${option.destination} Central Interchange`,
        classOrSeat: option.classOrSeat || 'Open transit seating + standing (AC coaches on metro)',
        baggageAllowance: option.baggageAllowance || 'Carry-on backpack / compact roller recommended during peak hours',
        amenities: option.amenities || ['Frequent 4–10 min headways', 'Contactless smart-card / QR fare', 'Elevator access at major hubs'],
        cancellationPolicy: option.cancellationPolicy || 'Pay-as-you-go smart card or day pass (non-refundable once tapped).',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax est. (point-to-point pass/fare)`,
        bookingTip: option.bookingTip || 'Avoid 08:30–10:00 and 17:30–19:30 rush windows with large suitcases.',
        bestFor: option.bestFor || 'Ultra-affordable traffic-free urban mobility',
      };

    case 'taxi_ridehail':
    case 'airport_transfer':
      return {
        ...option,
        serviceNumber: option.serviceNumber || 'Private Pre-Booked Cab / Ride-Hail',
        boardingPoint: option.boardingPoint || `Exact doorstep pickup in ${option.origin}`,
        dropPoint: option.dropPoint || `Direct drop-off at ${option.destination}${viaNote}`,
        classOrSeat: option.classOrSeat || 'AC Sedan / Innova SUV (private vehicle)',
        baggageAllowance: option.baggageAllowance || '2–3 large bags (confirm boot size for hatchbacks)',
        amenities: option.amenities || ['Door-to-door pickup', 'Tracked trip & SOS button', 'AC comfort', 'No luggage hauling'],
        cancellationPolicy: option.cancellationPolicy || 'Small fee if cancelled after driver dispatch; free before pickup window.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax one-way est. (base + distance fare; tolls/airport fee may apply)`,
        bookingTip: option.bookingTip || 'Confirm driver plate & OTP before boarding; ask upfront if tolls are included.',
        bestFor: option.bestFor || 'Hassle-free transfers with kids, seniors, or heavy bags',
      };

    case 'multimodal':
      return {
        ...option,
        serviceNumber: option.serviceNumber || `Combo Route (${option.segments?.length || 2} Legs)`,
        boardingPoint: option.boardingPoint || `${option.origin} First Departure Hub`,
        dropPoint: option.dropPoint || `${option.destination} Final Arrival Point${viaNote}`,
        classOrSeat: option.classOrSeat || 'Mixed cabin/berth/road transfer per leg (see breakdown below)',
        baggageAllowance: option.baggageAllowance || 'Plan for the strictest leg limit (typically 15–20 kg + daypack)',
        amenities: option.amenities || ['Optimized cost-vs-time combo', 'Clear leg-by-leg transfer sequence', 'Intermediate buffer time included'],
        cancellationPolicy: option.cancellationPolicy || 'Each leg follows its own operator policy — keep 90+ min transfer buffer.',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax combined one-way across all listed segments`,
        bookingTip: option.bookingTip || 'Save offline tickets for every leg and avoid tight connections during peak traffic.',
        bestFor: option.bestFor || 'Reaching destinations without direct rail or flights — or adding scenic stops',
      };

    case 'bicycle':
    case 'walking':
    default:
      return {
        ...option,
        serviceNumber: option.serviceNumber || 'Active Slow-Travel Route',
        boardingPoint: option.boardingPoint || `${option.origin} Trailhead / Starting Point`,
        dropPoint: option.dropPoint || `${option.destination} Arrival Quarter`,
        classOrSeat: option.classOrSeat || 'Self-paced active travel (0 tailpipe emissions)',
        baggageAllowance: option.baggageAllowance || 'Light daypack / panniers only',
        amenities: option.amenities || ['Zero emissions', 'Scenic photo stops', 'Complete flexibility'],
        cancellationPolicy: option.cancellationPolicy || 'Free and self-paced (check bike rental hours if hiring).',
        fareBreakdown: option.fareBreakdown || `${priceStr}/pax est. (rental/refreshments only)`,
        bookingTip: option.bookingTip || 'Carry water, sunscreen, and start early to stay comfortable.',
        bestFor: option.bestFor || 'Neighborhood exploration and short scenic hops',
      };
  }
}

/**
 * Single normalization pipeline for every TripPlan loaded in API, store, share link, or UI:
 * - Enriches all non-flight transport cards with structured boarding/drop/class/baggage/policy details
 * - Enriches all accommodation options with real photos, room type, distance, check-in/out & pros
 * - Recomputes budget breakdown deterministically so KPIs, charts, tables, and reports never mismatch
 */
export function ensureConsistentTrip(trip: TripPlan): TripPlan {
  const stops = trip.intermediateStops || [];
  const enrichedTransport = (trip.transportOptions || []).map((t) => enrichTransportOption(t, stops));
  const enrichedStays = (trip.accommodationOptions || []).map((s) =>
    enrichAccommodationOption(s, trip.destination, trip.travelers)
  );
  const crossCheck = isCrossCountryTrip(trip.origin || '', trip.destination || '');
  const resolvedIsInternational =
    crossCheck.originCountry && crossCheck.destCountry
      ? crossCheck.isInternational
      : Boolean(trip.isInternational || crossCheck.isInternational);
  const resolvedCountryCode =
    crossCheck.destCountry ||
    inferCountryCode(trip.destination || '') ||
    trip.countryCode ||
    (resolvedIsInternational ? 'INTL' : 'IN');

  return ensureConsistentTripBudget({
    ...trip,
    isInternational: resolvedIsInternational,
    countryCode: resolvedCountryCode,
    internationalGuidance: trip.internationalGuidance
      ? { ...trip.internationalGuidance, isInternational: resolvedIsInternational }
      : trip.internationalGuidance,
    transportOptions: enrichedTransport,
    accommodationOptions: enrichedStays,
  });
}
