import type {
  AccommodationOption,
  BudgetBreakdown,
  BudgetLineItem,
  CurrencyCode,
  ItineraryDay,
  PlanTier,
  TransportOption,
  TripPlan,
} from '../types/travel';

// Static fallback rates relative to 1 USD (used only when live FX API is unavailable or in Demo Mode)
export const STATIC_FX_PER_USD: Record<CurrencyCode, number> = {
  USD: 1,
  INR: 84.5,
  EUR: 0.92,
  JPY: 153.2,
  GBP: 0.79,
  SGD: 1.34,
  THB: 34.4,
  AED: 3.67,
  VND: 25400,
};

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  JPY: '¥',
  GBP: '£',
  SGD: 'S$',
  THB: '฿',
  AED: 'AED ',
  VND: '₫',
};

export const TIER_MULTIPLIERS: Record<PlanTier, { food: number; contingency: number; taxRate: number }> = {
  budget: { food: 0.8, contingency: 0.05, taxRate: 0.05 },
  balanced: { food: 1.0, contingency: 0.08, taxRate: 0.1 },
  luxury: { food: 1.65, contingency: 0.12, taxRate: 0.12 },
};

export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  ratesPerUsd: Record<CurrencyCode, number> = STATIC_FX_PER_USD
): number {
  if (!Number.isFinite(amount)) return 0;
  if (from === to) return roundCurrency(amount, to);
  const fromRate = ratesPerUsd[from] || STATIC_FX_PER_USD[from] || 1;
  const toRate = ratesPerUsd[to] || STATIC_FX_PER_USD[to] || 1;
  const inUsd = amount / fromRate;
  return roundCurrency(inUsd * toRate, to);
}

export function roundCurrency(amount: number, currency: CurrencyCode): number {
  if (currency === 'INR' || currency === 'JPY' || currency === 'THB' || currency === 'VND') {
    return Math.round(amount);
  }
  return Math.round(amount * 100) / 100;
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const symbol = CURRENCY_SYMBOLS[currency] || `${currency} `;
  const isWhole = currency === 'INR' || currency === 'JPY' || currency === 'THB' || currency === 'VND';
  const safeVal = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: isWhole ? 0 : 0,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(isWhole ? Math.round(safeVal) : Math.round(safeVal * 100) / 100);
  return `${symbol}${formatted}`;
}

export interface CalculateBudgetInput {
  currency: CurrencyCode;
  travelers: number;
  nights: number;
  daysCount: number;
  targetBudget: number;
  tier: PlanTier;
  selectedTransport?: TransportOption | null;
  selectedAccommodation?: AccommodationOption | null;
  itinerary: ItineraryDay[];
  dailyFoodBudgetPerPerson: number;
  includeReturnTransport?: boolean;
  visaFeePerPerson?: number;
}

/**
 * Deterministic, double-count-free trip budget engine.
 * Rules:
 * - Transport price is round-trip unless explicitly disabled.
 * - Accommodation is charged per room required (ceil(travelers / 2)) * nights;
 *   taxes on accommodation are added strictly once in the `taxes_fees` line item.
 * - Activities sum only explicit `costPerPerson` entries across itinerary days,
 *   excluding `transit` category entries (which are counted under `local_transfers`).
 * - Food uses dailyFoodBudgetPerPerson * daysCount * travelers * tier multiplier.
 * - Contingency is applied as a percentage of the base subtotal (excluding taxes).
 */
export function calculateTripBudget(input: CalculateBudgetInput): BudgetBreakdown {
  const travelers = Math.max(1, Math.floor(input.travelers));
  const daysCount = Math.max(1, Math.floor(input.daysCount));
  const nights = Math.max(0, Math.floor(input.nights));
  const targetBudget = Math.max(0, input.targetBudget);
  const tierConfig = TIER_MULTIPLIERS[input.tier] || TIER_MULTIPLIERS.balanced;
  const freshness = input.selectedTransport?.freshness ?? 'demo_estimate';

  const items: BudgetLineItem[] = [];

  // 1. Primary intercity / international transport (round-trip factor = 2 for point-to-point)
  const transportMultiplier = input.includeReturnTransport === false ? 1 : 2;
  const transportUnitFare = input.selectedTransport
    ? convertCurrency(input.selectedTransport.pricePerPerson, input.selectedTransport.currency || input.currency, input.currency)
    : 0;
  const transportPerPerson = roundCurrency(transportUnitFare * transportMultiplier, input.currency);
  const transportTotal = roundCurrency(transportPerPerson * travelers, input.currency);
  const transportQtyLabel = `${travelers} pax × ${transportMultiplier} ${transportMultiplier === 2 ? 'ways' : 'way'}`;
  const transportFormula = input.selectedTransport
    ? `${formatMoney(transportUnitFare, input.currency)} × ${transportQtyLabel} = ${formatMoney(transportTotal, input.currency)}`
    : 'Select transport';
  items.push({
    id: 'budget-transport',
    category: 'transport',
    label: input.selectedTransport
      ? `${input.selectedTransport.title}${transportMultiplier === 2 ? ' (Round-trip est.)' : ' (One-way)'}`
      : 'Intercity Transport',
    amount: transportTotal,
    perPersonAmount: transportPerPerson,
    note: input.selectedTransport
      ? `${transportFormula} (${input.selectedTransport.provider})`
      : 'Select a transport option to calculate exact fare',
    unitPrice: transportUnitFare,
    quantityLabel: transportQtyLabel,
    formula: transportFormula,
    sourceType: freshness,
  });

  // 2. Accommodation — Google Places API (New) returns verified lodging info & ratings, not live booking quotes/taxes
  const stay = input.selectedAccommodation;
  const rooms = stay
    ? Math.max(1, stay.roomsRequired ?? Math.ceil(travelers / 2))
    : Math.ceil(travelers / 2);
  const effectiveNights = Math.max(1, stay?.nights ?? (nights || 1));
  const hasCombinedStayApiQuote = Boolean(
    stay &&
      stay.sourceProvider === 'combined' &&
      typeof stay.totalStayPrice === 'number' &&
      stay.totalStayPrice > 0 &&
      stay.stayApiData?.totalStayPrice &&
      stay.stayApiData.totalStayPrice > 0
  );
  const isStayApi = Boolean(stay && (stay.sourceProvider === 'stayapi' || hasCombinedStayApiQuote));
  const isGooglePlace = Boolean(
    stay && (stay.sourceProvider === 'google_places' || (stay.sourceProvider === 'combined' && !hasCombinedStayApiQuote))
  );
  const isIndicativeRate = Boolean(
    isGooglePlace &&
      stay?.verificationBadge === 'Indicative Rate (Est. Tax)' &&
      typeof stay?.totalStayPrice === 'number' &&
      stay.totalStayPrice > 0
  );
  const hasVerifiedTotal = Boolean(
    isGooglePlace && !isIndicativeRate && typeof stay?.totalStayPrice === 'number' && stay.totalStayPrice > 0
  );
  const hasReportedEstimate = Boolean(
    isGooglePlace && !hasVerifiedTotal && !isIndicativeRate && typeof stay?.baseStayPrice === 'number' && stay.baseStayPrice > 0
  );

  let stayBudgetTotal = 0;
  let stayTaxTotal = 0;
  let stayNote = 'No live accommodation selected — open Stays & Weather to search StayAPI or Google Places';
  let stayVerificationBadge: BudgetLineItem['verificationBadge'] | undefined;
  let stayProviderUrl: string | undefined;
  let stayBasePerNight: number | undefined;
  let stayTaxAmount: number | undefined;
  let stayTotalPerNight: number | undefined;
  let stayNightsMeta: number | undefined;
  let stayTaxRate = stay ? stay.taxesPercent : 0;

  let stayUnitPrice: number | undefined;
  let stayQtyLabel = `${rooms} room${rooms > 1 ? 's' : ''} × ${effectiveNights} nt${effectiveNights === 1 ? '' : 's'}`;
  let stayFormula = '—';

  if (isStayApi && stay) {
    const srcCur = stay.sellerCurrency || input.currency;
    const hasStayApiPrice = typeof stay.totalStayPrice === 'number' && stay.totalStayPrice > 0;
    stayVerificationBadge = stay.verificationBadge || 'StayAPI Verified';
    stayProviderUrl = stay.providerUrl || stay.bookingUrl || stay.googleMapsUri || undefined;
    stayNightsMeta = effectiveNights;
    stayTaxTotal = 0;
    stayTaxRate = 0;

    if (hasStayApiPrice) {
      const totalConverted = convertCurrency(stay.totalStayPrice!, srcCur, input.currency);
      const baseRaw = typeof stay.baseStayPrice === 'number' ? stay.baseStayPrice : stay.totalStayPrice!;
      const baseConverted = convertCurrency(baseRaw, srcCur, input.currency);
      const taxConverted =
        typeof stay.taxAmount === 'number' && stay.taxAmount >= 0
          ? convertCurrency(stay.taxAmount, srcCur, input.currency)
          : Math.max(0, roundCurrency(totalConverted - baseConverted, input.currency));
      const basePerNight = roundCurrency(baseConverted / (effectiveNights * rooms), input.currency);
      const totalPerNight = roundCurrency(totalConverted / effectiveNights, input.currency);
      const isConfirmed = stay.priceType === 'confirmed' || stay.taxesIncluded === true || typeof stay.taxAmount === 'number';
      const priceKindLabel = isConfirmed ? 'Confirmed price' : 'Estimated price';

      stayBudgetTotal = roundCurrency(totalConverted, input.currency);
      stayBasePerNight = basePerNight;
      stayTaxAmount = taxConverted;
      stayTotalPerNight = totalPerNight;
      stayUnitPrice = basePerNight;
      const taxClause =
        stay.taxesIncluded === true
          ? 'taxes included'
          : taxConverted > 0
          ? `incl. ${formatMoney(taxConverted, input.currency)} reported tax`
          : 'additional local taxes may apply';
      stayFormula = `${formatMoney(basePerNight, input.currency)}/rm/nt × ${stayQtyLabel} (${taxClause}) = ${formatMoney(stayBudgetTotal, input.currency)}`;
      stayNote = `${priceKindLabel} via StayAPI (Booking.com): ${stayFormula}${stay.retrievedAt ? ` · retrieved ${stay.retrievedAt.slice(0, 16).replace('T', ' ')} UTC` : ''}`;
    } else {
      stayBudgetTotal = 0;
      stayFormula = 'Price unavailable — verify directly';
      stayNote = 'StayAPI did not return a confirmed room price for these dates. Verify pricing directly with the property.';
    }
  } else if (isIndicativeRate && stay) {
    const srcCur = stay.sellerCurrency || input.currency;
    const totalConverted = convertCurrency(stay.totalStayPrice!, srcCur, input.currency);
    const baseRaw = typeof stay.baseStayPrice === 'number' ? stay.baseStayPrice : stay.totalStayPrice!;
    const baseConverted = convertCurrency(baseRaw, srcCur, input.currency);
    const taxConverted = Math.max(0, roundCurrency(totalConverted - baseConverted, input.currency));
    const basePerNight = roundCurrency(baseConverted / (effectiveNights * rooms), input.currency);
    const totalPerNight = roundCurrency(totalConverted / effectiveNights, input.currency);
    const pctLabel = stay.taxesPercent > 0 ? `${stay.taxesPercent}% GST/tax` : '0% GST';

    stayBudgetTotal = roundCurrency(totalConverted, input.currency);
    stayTaxTotal = 0;
    stayTaxRate = 0;
    stayVerificationBadge = 'Indicative Rate (Est. Tax)';
    stayProviderUrl = stay.googleMapsUri || stay.providerUrl || stay.bookingUrl;
    stayBasePerNight = basePerNight;
    stayTaxAmount = taxConverted;
    stayTotalPerNight = totalPerNight;
    stayNightsMeta = effectiveNights;
    stayUnitPrice = basePerNight;
    stayFormula = `${formatMoney(basePerNight, input.currency)}/rm/nt × ${stayQtyLabel} + ${pctLabel} (${formatMoney(taxConverted, input.currency)}) = ${formatMoney(stayBudgetTotal, input.currency)}`;
    stayNote = `Indicative rate: base ${formatMoney(basePerNight, input.currency)}/rm/nt × ${stayQtyLabel} + ${pctLabel} (${formatMoney(taxConverted, input.currency)}) = ${formatMoney(stayBudgetTotal, input.currency)} total (${formatMoney(totalPerNight, input.currency)}/nt — verify live on Google Maps)`;
  } else if (hasVerifiedTotal && stay) {
    const srcCur = stay.sellerCurrency || input.currency;
    const totalConverted = convertCurrency(stay.totalStayPrice!, srcCur, input.currency);
    const baseRaw = typeof stay.baseStayPrice === 'number' ? stay.baseStayPrice : stay.totalStayPrice!;
    const baseConverted = convertCurrency(baseRaw, srcCur, input.currency);
    const taxConverted = Math.max(0, roundCurrency(totalConverted - baseConverted, input.currency));
    const basePerNight = roundCurrency(baseConverted / (effectiveNights * rooms), input.currency);
    const totalPerNight = roundCurrency(totalConverted / effectiveNights, input.currency);

    stayBudgetTotal = roundCurrency(totalConverted, input.currency);
    stayTaxTotal = 0;
    stayTaxRate = 0;
    stayVerificationBadge =
      stay.verificationBadge ||
      (stay.taxEstimated === false ? 'Verified (Exact Taxes)' : 'Verified (Estimated Taxes)');
    stayProviderUrl = stay.googleMapsUri || stay.providerUrl || stay.bookingUrl;
    stayBasePerNight = basePerNight;
    stayTaxAmount = taxConverted;
    stayTotalPerNight = totalPerNight;
    stayNightsMeta = effectiveNights;
    stayUnitPrice = basePerNight;
    stayFormula = `${formatMoney(basePerNight, input.currency)}/rm/nt × ${stayQtyLabel} + Taxes ${formatMoney(taxConverted, input.currency)} = ${formatMoney(stayBudgetTotal, input.currency)}`;
    stayNote = `Base ${formatMoney(basePerNight, input.currency)}/rm/nt × ${stayQtyLabel} + Taxes & fees ${formatMoney(taxConverted, input.currency)} = ${formatMoney(stayBudgetTotal, input.currency)} total (${formatMoney(totalPerNight, input.currency)}/nt incl. taxes)`;
  } else if (hasReportedEstimate && stay) {
    const srcCur = stay.sellerCurrency || input.currency;
    const baseConverted = convertCurrency(stay.baseStayPrice!, srcCur, input.currency);
    const basePerNight = roundCurrency(baseConverted / effectiveNights, input.currency);

    stayBudgetTotal = roundCurrency(baseConverted * rooms, input.currency);
    stayTaxTotal = 0;
    stayTaxRate = 0;
    stayVerificationBadge = stay.verificationBadge || 'Google Places Verified';
    stayProviderUrl = stay.googleMapsUri || stay.providerUrl || stay.bookingUrl;
    stayBasePerNight = basePerNight;
    stayNightsMeta = effectiveNights;
    stayUnitPrice = basePerNight;
    stayFormula = `${formatMoney(basePerNight, input.currency)}/rm/nt × ${stayQtyLabel} = ${formatMoney(stayBudgetTotal, input.currency)}`;
    stayNote = `Estimated from Google Maps price range${stay.priceRangeLabel ? ` (${stay.priceRangeLabel})` : ''} × ${stayQtyLabel} = ${formatMoney(stayBudgetTotal, input.currency)} — verify live room rates & taxes on Google Maps.`;
  } else if (isGooglePlace && stay) {
    stayBudgetTotal = 0;
    stayTaxTotal = 0;
    stayTaxRate = 0;
    stayVerificationBadge = 'Google Places Verified';
    stayProviderUrl = stay.googleMapsUri || stay.providerUrl || stay.bookingUrl;
    stayNightsMeta = effectiveNights;
    stayFormula = 'Verify live rate on Google Maps';
    stayNote = 'Google Places does not return live room rates or taxes — open Google Maps to verify current nightly pricing.';
  } else if (stay) {
    const nightlyRate = stay.pricePerNight;
    const stayBaseTotal = roundCurrency(nightlyRate * rooms * nights, input.currency);
    stayTaxTotal = roundCurrency(stayBaseTotal * (stay.taxesPercent / 100), input.currency);
    stayBudgetTotal = stayBaseTotal;
    stayUnitPrice = nightlyRate;
    stayQtyLabel = `${rooms} room${rooms > 1 ? 's' : ''} × ${nights} nt${nights === 1 ? '' : 's'}`;
    stayFormula = `${formatMoney(nightlyRate, input.currency)}/rm/nt × ${stayQtyLabel} = ${formatMoney(stayBaseTotal, input.currency)}`;
    stayNote = `${stayFormula} (excl. ${stay.taxesPercent}% tax · ${stay.neighborhood})`;
  }

  items.push({
    id: 'budget-accommodation',
    category: 'accommodation',
    label: stay
      ? `${stay.name} (${effectiveNights} night${effectiveNights === 1 ? '' : 's'}${isStayApi ? (stay.totalStayPrice && stay.totalStayPrice > 0 ? (stay.priceType === 'confirmed' ? ', StayAPI confirmed' : ', StayAPI est.') : ', price unavailable') : isIndicativeRate ? ', indicative incl. tax' : hasVerifiedTotal ? ', incl. taxes' : isGooglePlace ? ', check live rate' : ''})`
      : 'Accommodation',
    amount: stayBudgetTotal,
    perPersonAmount: roundCurrency(stayBudgetTotal / travelers, input.currency),
    note: stayNote,
    unitPrice: stayUnitPrice,
    quantityLabel: stay ? stayQtyLabel : undefined,
    formula: stayFormula,
    sourceType: isStayApi
      ? stay?.totalStayPrice && stay.totalStayPrice > 0
        ? 'live'
        : 'demo_estimate'
      : hasVerifiedTotal
      ? 'live'
      : isGooglePlace
      ? 'demo_estimate'
      : stay?.freshness ?? 'demo_estimate',
    verificationBadge: stayVerificationBadge,
    providerUrl: stayProviderUrl,
    baseRatePerNight: stayBasePerNight,
    taxesAmount: stayTaxAmount,
    totalPerNight: stayTotalPerNight,
    nights: stayNightsMeta,
  });

  const stayBaseTotal = stayBudgetTotal;

  // 3. Food & dining
  const foodDailyTiered = roundCurrency(input.dailyFoodBudgetPerPerson * tierConfig.food, input.currency);
  const foodPerPerson = roundCurrency(foodDailyTiered * daysCount, input.currency);
  const foodTotal = roundCurrency(foodPerPerson * travelers, input.currency);
  const foodQtyLabel = `${daysCount} day${daysCount === 1 ? '' : 's'} × ${travelers} pax`;
  const foodFormula = `${formatMoney(foodDailyTiered, input.currency)}/day/pax × ${foodQtyLabel} = ${formatMoney(foodTotal, input.currency)}`;
  items.push({
    id: 'budget-food',
    category: 'food',
    label: `Meals & Dining (${daysCount} day${daysCount === 1 ? '' : 's'})`,
    amount: foodTotal,
    perPersonAmount: foodPerPerson,
    note: `${foodFormula} (${input.tier} tier)`,
    unitPrice: foodDailyTiered,
    quantityLabel: foodQtyLabel,
    formula: foodFormula,
    sourceType: 'demo_estimate',
  });

  // 4. Activities & entry fees (strictly exclude `transit` AND `food` categories to prevent double-counting!)
  let activitiesPerPerson = 0;
  let activityTransitPerPerson = 0;
  for (const day of input.itinerary) {
    activityTransitPerPerson += day.localTransferEstimatePerPerson || 0;
    for (const act of day.activities) {
      if (act.category === 'transit') {
        activityTransitPerPerson += act.costPerPerson || 0;
      } else if (act.category === 'food') {
        // Already counted in Meals & Dining above
        continue;
      } else {
        activitiesPerPerson += act.costPerPerson || 0;
      }
    }
  }
  activitiesPerPerson = roundCurrency(activitiesPerPerson, input.currency);
  const activitiesTotal = roundCurrency(activitiesPerPerson * travelers, input.currency);
  const actQtyLabel = `${travelers} pax`;
  const actFormula = `${formatMoney(activitiesPerPerson, input.currency)}/pax × ${actQtyLabel} = ${formatMoney(activitiesTotal, input.currency)}`;
  items.push({
    id: 'budget-activities',
    category: 'activities',
    label: 'Activities & Entry Fees',
    amount: activitiesTotal,
    perPersonAmount: activitiesPerPerson,
    note: `${actFormula} (paid sights; meals & transit excluded)`,
    unitPrice: activitiesPerPerson,
    quantityLabel: actQtyLabel,
    formula: actFormula,
    sourceType: 'demo_estimate',
  });

  // 5. Local transfers (metro, taxis, scooters, airport transfer)
  const localTransfersPerPerson = roundCurrency(activityTransitPerPerson, input.currency);
  const localTransfersTotal = roundCurrency(localTransfersPerPerson * travelers, input.currency);
  const localQtyLabel = `${travelers} pax`;
  const localFormula = `${formatMoney(localTransfersPerPerson, input.currency)}/pax × ${localQtyLabel} = ${formatMoney(localTransfersTotal, input.currency)}`;
  items.push({
    id: 'budget-local-transfers',
    category: 'local_transfers',
    label: 'Local Transfers & Passes',
    amount: localTransfersTotal,
    perPersonAmount: localTransfersPerPerson,
    note: `${localFormula} (daily rides, transit & stopover hops)`,
    unitPrice: localTransfersPerPerson,
    quantityLabel: localQtyLabel,
    formula: localFormula,
    sourceType: 'demo_estimate',
  });

  // 5b. Visa & entry fees (per person, only when explicitly provided)
  const visaPerPerson =
    typeof input.visaFeePerPerson === 'number' && input.visaFeePerPerson > 0
      ? roundCurrency(input.visaFeePerPerson, input.currency)
      : 0;
  const visaTotal = roundCurrency(visaPerPerson * travelers, input.currency);
  if (visaTotal > 0) {
    const visaQtyLabel = `${travelers} pax`;
    const visaFormula = `${formatMoney(visaPerPerson, input.currency)}/pax × ${visaQtyLabel} = ${formatMoney(visaTotal, input.currency)}`;
    items.push({
      id: 'budget-visa',
      category: 'visa',
      label: 'Visa & Entry Fees (Est.)',
      amount: visaTotal,
      perPersonAmount: visaPerPerson,
      note: `${visaFormula} (verify current embassy / e-Visa fee)`,
      unitPrice: visaPerPerson,
      quantityLabel: visaQtyLabel,
      formula: visaFormula,
      sourceType: 'demo_estimate',
    });
  }

  // Subtotal before taxes & contingency
  const subtotal = roundCurrency(
    transportTotal + stayBaseTotal + foodTotal + activitiesTotal + localTransfersTotal + visaTotal,
    input.currency
  );

  // 6. Taxes & booking fees — added strictly once (stay tax if not already included + platform fee on paid activities)
  const feeBase = roundCurrency(activitiesTotal * tierConfig.taxRate * 0.25, input.currency);
  const taxesAndFees = roundCurrency(stayTaxTotal + feeBase, input.currency);
  const taxFormula = `Stay tax (${stayTaxRate}%): ${formatMoney(stayTaxTotal, input.currency)} + Booking fees: ${formatMoney(feeBase, input.currency)} = ${formatMoney(taxesAndFees, input.currency)}`;
  items.push({
    id: 'budget-taxes',
    category: 'taxes_fees',
    label: 'Estimated Taxes & Fees',
    amount: taxesAndFees,
    perPersonAmount: roundCurrency(taxesAndFees / travelers, input.currency),
    note: `Stay tax ${stayTaxRate}% (${formatMoney(stayTaxTotal, input.currency)}) + booking fees (${formatMoney(feeBase, input.currency)})`,
    quantityLabel: 'Applied once',
    formula: taxFormula,
    sourceType: 'demo_estimate',
  });

  // 7. Contingency allowance — computed strictly once on base subtotal (never stacked on taxes!)
  const contingencyPct = Math.round(tierConfig.contingency * 100);
  const contingency = roundCurrency(subtotal * tierConfig.contingency, input.currency);
  const contingencyFormula = `${contingencyPct}% × ${formatMoney(subtotal, input.currency)} base subtotal = ${formatMoney(contingency, input.currency)}`;
  items.push({
    id: 'budget-contingency',
    category: 'contingency',
    label: `Contingency Buffer (${contingencyPct}%)`,
    amount: contingency,
    perPersonAmount: roundCurrency(contingency / travelers, input.currency),
    note: contingencyFormula,
    quantityLabel: `${contingencyPct}% of subtotal`,
    formula: contingencyFormula,
    sourceType: 'demo_estimate',
  });

  const groupTotal = roundCurrency(subtotal + taxesAndFees + contingency, input.currency);
  const perPersonTotal = roundCurrency(groupTotal / travelers, input.currency);
  const remaining = roundCurrency(targetBudget - groupTotal, input.currency);
  const isOverBudget = targetBudget > 0 && groupTotal > targetBudget;
  const overBudgetAmount = isOverBudget ? roundCurrency(groupTotal - targetBudget, input.currency) : 0;

  const alternatives: string[] = [];
  if (isOverBudget) {
    if (input.selectedTransport && input.selectedTransport.mode === 'flight') {
      alternatives.push('Switch from flight to overnight train or sleeper bus to reduce transport cost significantly.');
    }
    if (input.tier !== 'budget') {
      alternatives.push('Switch plan tier to Budget to select hostels/guesthouses and lower meal spend.');
    }
    if (nights >= 3) {
      alternatives.push(`Shorten stay by 1 night (${nights - 1} nights) or move to a transit-connected neighborhood.`);
    }
    alternatives.push('Replace paid guided experiences with free walking neighborhoods and public viewpoints.');
  }

  return {
    currency: input.currency,
    travelers,
    nights,
    targetBudget,
    tier: input.tier,
    items,
    subtotal,
    taxesAndFees,
    contingency,
    groupTotal,
    perPersonTotal,
    remaining,
    isOverBudget,
    overBudgetAmount,
    alternatives,
  };
}

/**
 * Guarantees a TripPlan's selected IDs and budget breakdown match its active transport,
 * stay, travelers, tier, nights, and itinerary with zero stale or mismatched figures.
 */
export function ensureConsistentTripBudget(trip: TripPlan): TripPlan {
  const selectedTransport =
    trip.transportOptions.find((t) => t?.id === trip.selectedTransportId) || trip.transportOptions[0] || null;
  const selectedAccommodation =
    trip.accommodationOptions.find((s) => s?.id === trip.selectedAccommodationId) ||
    trip.accommodationOptions[0] ||
    null;
  const effectiveDays = Math.max(1, trip.itinerary.length || trip.daysCount);
  const budget = calculateTripBudget({
    currency: trip.currency,
    travelers: trip.travelers,
    nights: Math.max(0, effectiveDays - 1),
    daysCount: effectiveDays,
    targetBudget: trip.budgetCap,
    tier: trip.tier,
    selectedTransport,
    selectedAccommodation,
    itinerary: trip.itinerary,
    dailyFoodBudgetPerPerson: trip.dailyFoodBudgetPerPerson,
    visaFeePerPerson: trip.internationalGuidance?.estimatedVisaFeePerPerson,
  });

  const hasCheaperGroundOption = trip.transportOptions.some(
    (t) =>
      t?.id !== selectedTransport?.id &&
      (t.mode === 'train' || t.mode === 'bus' || t.mode === 'personal_vehicle') &&
      t.pricePerPerson < (selectedTransport?.pricePerPerson ?? Infinity)
  );
  const reconciledAlternatives = budget.isOverBudget
    ? budget.alternatives.map((tip) => {
        if (tip.includes('overnight train or sleeper bus') && !hasCheaperGroundOption) {
          return 'Book flights earlier, compare nearby departure dates, or consider a 1-stop connecting itinerary to lower airfare.';
        }
        return tip;
      })
    : budget.alternatives;

  const nextValidationChecks = (trip.recommendations?.validationChecks || []).map((check) => {
    if (!/budget/i.test(check.label)) return check;
    if (budget.targetBudget <= 0) {
      return {
        ...check,
        status: 'pass' as const,
        detail: `Estimated group total ${formatMoney(budget.groupTotal, trip.currency)} (${formatMoney(budget.perPersonTotal, trip.currency)}/pax).`,
      };
    }
    if (budget.isOverBudget) {
      return {
        ...check,
        status: 'warn' as const,
        detail: `Exceeds ${formatMoney(budget.targetBudget, trip.currency)} target by ${formatMoney(budget.overBudgetAmount, trip.currency)} (${formatMoney(budget.groupTotal, trip.currency)} total).`,
      };
    }
    return {
      ...check,
      status: 'pass' as const,
      detail: `Within ${formatMoney(budget.targetBudget, trip.currency)} target with ${formatMoney(budget.remaining, trip.currency)} headroom.`,
    };
  });

  return {
    ...trip,
    daysCount: effectiveDays,
    selectedTransportId: selectedTransport?.id || trip.selectedTransportId,
    selectedAccommodationId: selectedAccommodation?.id || trip.selectedAccommodationId,
    budget: {
      ...budget,
      alternatives: reconciledAlternatives,
    },
    recommendations: {
      ...trip.recommendations,
      validationChecks: nextValidationChecks,
    },
  };
}

function getEffectiveStayTotalInTripCurrency(
  stay: AccommodationOption,
  tripCurrency: CurrencyCode,
  nights: number,
  rooms: number
): number {
  const srcCur = stay.sellerCurrency || tripCurrency;
  if (typeof stay.totalStayPrice === 'number' && stay.totalStayPrice > 0) {
    return convertCurrency(stay.totalStayPrice, srcCur, tripCurrency);
  }
  if (typeof stay.baseStayPrice === 'number' && stay.baseStayPrice > 0) {
    const baseConv = convertCurrency(stay.baseStayPrice, srcCur, tripCurrency);
    const effectiveNights = Math.max(1, stay.nights ?? Math.max(1, nights));
    const perNight = baseConv / effectiveNights;
    return perNight * Math.max(1, nights) * Math.max(1, rooms);
  }
  if (stay.pricePerNight > 0) {
    return stay.pricePerNight * Math.max(1, rooms) * Math.max(1, nights) * (1 + (stay.taxesPercent || 0) / 100);
  }
  return Infinity;
}

/**
 * Picks the most suitable accommodation option for the requested plan tier
 * instead of blindly taking Google's #1 (often luxury) result.
 */
export function pickPreferredStayForTier(
  stays: AccommodationOption[],
  tier: PlanTier,
  tripCurrency: CurrencyCode,
  nights = 1,
  rooms = 1
): AccommodationOption | undefined {
  if (!Array.isArray(stays) || stays.length === 0) return undefined;

  const priced = stays
    .map((stay) => ({
      stay,
      total: getEffectiveStayTotalInTripCurrency(stay, tripCurrency, nights, rooms),
    }))
    .filter((entry) => Number.isFinite(entry.total) && entry.total > 0)
    .sort((a, b) => a.total - b.total);

  if (tier === 'budget') {
    const budgetTierMatch = priced.find((e) => e.stay.tier === 'budget');
    if (budgetTierMatch) return budgetTierMatch.stay;
    if (priced.length > 0) return priced[0].stay;
    return stays.find((s) => s.tier === 'budget') || stays[0];
  }

  if (tier === 'luxury') {
    const luxuryMatch = [...priced].reverse().find((e) => e.stay.tier === 'luxury');
    if (luxuryMatch) return luxuryMatch.stay;
    if (priced.length > 0) return priced[priced.length - 1].stay;
    return stays.find((s) => s.tier === 'luxury') || stays[0];
  }

  const balancedMatch = stays.find((s) => s.tier === 'balanced');
  if (balancedMatch) return balancedMatch;
  if (priced.length > 0) return priced[Math.floor(priced.length / 2)].stay;
  return stays[0];
}

/**
 * When a Budget-tier trip exceeds its target budget cap, automatically selects lower-cost
 * feasible stays/transport and trims optional paid non-food/non-transit activities (highest
 * cost first), then lowers daily food budget down to a realistic floor before returning
 * the reconciled TripPlan.
 */
export function autoFitBudgetTrip(trip: TripPlan): TripPlan {
  let current = ensureConsistentTripBudget(trip);
  if (current.tier !== 'budget' || current.budgetCap <= 0 || !current.budget.isOverBudget) {
    return current;
  }

  const adjustments: string[] = [];
  const nights = Math.max(1, current.daysCount - 1);
  const rooms = Math.max(1, Math.ceil(current.travelers / 2));

  // 1. Switch to the lowest-cost priced stay
  const cheapestStay = pickPreferredStayForTier(
    current.accommodationOptions,
    'budget',
    current.currency,
    nights,
    rooms
  );
  if (cheapestStay && cheapestStay.id !== current.selectedAccommodationId) {
    const prevStay = current.accommodationOptions.find((s) => s.id === current.selectedAccommodationId);
    const prevCost = prevStay
      ? getEffectiveStayTotalInTripCurrency(prevStay, current.currency, nights, rooms)
      : Infinity;
    const nextCost = getEffectiveStayTotalInTripCurrency(cheapestStay, current.currency, nights, rooms);
    if (nextCost < prevCost) {
      current = ensureConsistentTripBudget({
        ...current,
        selectedAccommodationId: cheapestStay.id,
      });
      adjustments.push(`Switched stay to lower-cost ${cheapestStay.name}`);
    }
  }

  if (!current.budget.isOverBudget) {
    return appendBudgetFitNote(current, adjustments);
  }

  // 2. Switch to a cheaper feasible transport option (converted to trip currency)
  const pricedTransport = [...current.transportOptions]
    .map((t) => ({
      t,
      fare: convertCurrency(t.pricePerPerson, t.currency || current.currency, current.currency),
    }))
    .sort((a, b) => a.fare - b.fare);
  const cheapestTransport = pricedTransport[0]?.t;
  if (cheapestTransport && cheapestTransport.id !== current.selectedTransportId) {
    const activeTransport = current.transportOptions.find((t) => t.id === current.selectedTransportId);
    const activeFare = activeTransport
      ? convertCurrency(activeTransport.pricePerPerson, activeTransport.currency || current.currency, current.currency)
      : Infinity;
    if (pricedTransport[0].fare < activeFare) {
      current = ensureConsistentTripBudget({
        ...current,
        selectedTransportId: cheapestTransport.id,
      });
      adjustments.push(`Selected lower-fare ${cheapestTransport.title}`);
    }
  }

  if (!current.budget.isOverBudget) {
    return appendBudgetFitNote(current, adjustments);
  }

  // 3. Convert highest-cost optional paid non-food/non-transit activities to free self-guided alternatives
  const itinerary = current.itinerary.map((d) => ({
    ...d,
    activities: d.activities.map((a) => ({ ...a })),
  }));
  const paidRefs: Array<{ dayIdx: number; actIdx: number; cost: number }> = [];
  itinerary.forEach((day, dayIdx) => {
    day.activities.forEach((act, actIdx) => {
      if (act.category !== 'transit' && act.category !== 'food' && act.costPerPerson > 0) {
        paidRefs.push({ dayIdx, actIdx, cost: act.costPerPerson });
      }
    });
  });
  paidRefs.sort((a, b) => b.cost - a.cost);

  let trimmedCount = 0;
  for (const ref of paidRefs) {
    if (!current.budget.isOverBudget) break;
    const act = itinerary[ref.dayIdx].activities[ref.actIdx];
    act.costPerPerson = 0;
    if (!/free self-guided/i.test(act.description || '')) {
      act.description = `${act.description ? `${act.description} ` : ''}(Budget fit: free self-guided alternative.)`;
    }
    trimmedCount += 1;
    current = ensureConsistentTripBudget({ ...current, itinerary });
  }
  if (trimmedCount > 0) {
    adjustments.push(`Swapped ${trimmedCount} paid stop${trimmedCount === 1 ? '' : 's'} to free self-guided visits`);
  }

  if (!current.budget.isOverBudget) {
    return appendBudgetFitNote(current, adjustments);
  }

  // 4. Lower daily food allowance to a realistic local floor (never below ₹650 intl / ₹450 domestic eq.)
  const floorInr = current.isInternational ? 650 : 450;
  const floorLocal = convertCurrency(floorInr, 'INR', current.currency);
  if (current.dailyFoodBudgetPerPerson > floorLocal) {
    current = ensureConsistentTripBudget({
      ...current,
      dailyFoodBudgetPerPerson: floorLocal,
    });
    adjustments.push(`Lowered meal estimate to local eateries (${formatMoney(floorLocal, current.currency)}/day/pax base)`);
  }

  return appendBudgetFitNote(current, adjustments);
}

function appendBudgetFitNote(trip: TripPlan, adjustments: string[]): TripPlan {
  if (adjustments.length === 0) return trip;
  const noteSuffix = `Auto-adjusted for Budget tier: ${adjustments.join('; ')}.`;
  const existingNote = trip.recommendations?.budgetNote || '';
  return {
    ...trip,
    recommendations: {
      ...trip.recommendations,
      budgetNote: existingNote.includes('Auto-adjusted for Budget tier')
        ? existingNote
        : `${existingNote ? `${existingNote} ` : ''}${noteSuffix}`,
    },
  };
}


