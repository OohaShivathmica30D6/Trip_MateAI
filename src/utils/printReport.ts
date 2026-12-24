import { getDestinationPhotoshootSpots } from '../data/travelContent';
import type { CurrencyCode, TripPlan } from '../types/travel';
import { convertCurrency, formatMoney } from './budget';
import { resolveDestinationTheme } from './destinationTheme';
import { formatDuration, formatTravelTypeLabel, normalizeTransportLabel } from './tripUtils';

function escapeHtml(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPrintableReportHtml(
  trip: TripPlan,
  displayCurrency: CurrencyCode = trip.currency,
  fxRates?: Record<CurrencyCode, number>
): string {
  const theme = resolveDestinationTheme(trip.destination);
  const fx = (amount: number) =>
    fxRates ? convertCurrency(amount, trip.currency, displayCurrency, fxRates) : amount;
  const photos = getDestinationPhotoshootSpots(trip.destination);
  const selectedTransport =
    trip.transportOptions.find((t) => t.id === trip.selectedTransportId) || trip.transportOptions[0];
  const selectedStay =
    trip.accommodationOptions.find((s) => s.id === trip.selectedAccommodationId) ||
    trip.accommodationOptions[0];

  const transportRows = trip.transportOptions
    .map(
      (t) => `
      <tr class="${t.id === selectedTransport?.id ? 'selected-row' : ''}">
        <td><strong>${escapeHtml(t.title)}</strong>${t.id === selectedTransport?.id ? ' (Selected)' : ''}<br/><span class="muted">${escapeHtml(normalizeTransportLabel(t.mode))} · ${escapeHtml(t.provider)}${t.serviceNumber ? ` · ${escapeHtml(t.serviceNumber)}` : ''}${t.boardingPoint ? `<br/>Board: ${escapeHtml(t.boardingPoint)}` : ''}${t.classOrSeat ? ` · ${escapeHtml(t.classOrSeat)}` : ''}</span></td>
        <td>${escapeHtml(t.departureTime)} (${escapeHtml(t.departureTimezone)}) → ${escapeHtml(t.arrivalTime)} (${escapeHtml(t.arrivalTimezone)})</td>
        <td>${escapeHtml(formatDuration(t.durationMinutes))} · ${t.transfers} transfer(s)</td>
        <td class="num">${escapeHtml(formatMoney(fx(t.pricePerPerson), displayCurrency))}</td>
      </tr>`
    )
    .join('');

  const stayCards = trip.accommodationOptions
    .map(
      (s) => `
      <div class="card ${s.id === selectedStay?.id ? 'selected-card' : ''}">
        <div class="card-head">
          <div>
            <strong>${escapeHtml(s.name)}</strong>${s.id === selectedStay?.id ? ' — Selected' : ''}
            <div class="muted">${escapeHtml(s.tier.toUpperCase())} · ${escapeHtml(s.type)} · ${escapeHtml(s.neighborhood)} · Rating ${s.rating}</div>
          </div>
          <div class="num"><strong>${escapeHtml(formatMoney(fx(s.pricePerNight), displayCurrency))}</strong>/nt<br/><span class="muted">+${s.taxesPercent}% tax</span></div>
        </div>
        <div class="muted" style="margin-top:4px;">${escapeHtml(s.amenities.join(' · '))}</div>
      </div>`
    )
    .join('');

  const daySections = trip.itinerary
    .map(
      (day) => `
      <div class="day-block">
        <h3>Day ${day.dayNumber}: ${escapeHtml(day.title)} <span class="muted">(${escapeHtml(day.date)} · ${escapeHtml(day.theme)})</span></h3>
        ${day.dailyNotes ? `<p class="muted" style="margin:2px 0 8px;">${escapeHtml(day.dailyNotes)}</p>` : ''}
        <table>
          <thead><tr><th style="width:90px;">Time</th><th>Activity & Neighborhood</th><th style="width:120px;text-align:right;">Est. Cost / pax</th></tr></thead>
          <tbody>
            ${day.activities
              .map(
                (a) => `
              <tr>
                <td class="mono">${escapeHtml(a.startTime)}–${escapeHtml(a.endTime)}</td>
                <td><strong>${escapeHtml(a.title)}</strong> <span class="muted">(${escapeHtml(a.neighborhood)})</span><br/><span class="muted">${escapeHtml(a.description)}</span></td>
                <td class="num">${a.costPerPerson > 0 ? escapeHtml(formatMoney(fx(a.costPerPerson), displayCurrency)) : 'Free'}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`
    )
    .join('');

  const budgetRows = trip.budget.items
    .map(
      (item) => `
      <tr>
        <td><strong>${escapeHtml(item.label)}</strong><br/><span class="muted">${escapeHtml(item.note)}</span></td>
        <td class="num">${escapeHtml(formatMoney(fx(item.perPersonAmount), displayCurrency))}</td>
        <td class="num"><strong>${escapeHtml(formatMoney(fx(item.amount), displayCurrency))}</strong></td>
      </tr>`
    )
    .join('');

  const restaurantList = trip.localIntelligence.restaurants
    .map(
      (r) =>
        `<li><strong>${escapeHtml(r.name)}</strong> (${escapeHtml(r.neighborhood)}) — ${escapeHtml(r.signatureDish)} · <span class="muted">${escapeHtml(r.dietary.join(', '))} · est. ${escapeHtml(formatMoney(fx(r.estimatedMealCost), displayCurrency))}</span></li>`
    )
    .join('');

  const photoList = photos
    .map(
      (p) =>
        `<li><strong>${escapeHtml(p.name)}</strong> — Best at ${escapeHtml(p.bestTime)} · ${escapeHtml(p.tip)} <span class="muted">(${escapeHtml(p.fee)})</span></li>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(trip.title)} — TripMate AI Printable Itinerary</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      font-family: "Baskerville Old Face", "Libre Baskerville", Georgia, serif;
      color: #171614;
      background: ${theme.bgLight};
      line-height: 1.5;
      font-size: 13px;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2ddd3;
      border-radius: 10px;
      overflow: hidden;
    }
    .banner {
      background: linear-gradient(120deg, ${theme.bannerFrom}, ${theme.bannerTo});
      color: #ffffff;
      padding: 26px 28px;
    }
    .banner .eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.88; }
    .banner h1 { font-family: "Castellar", "Cinzel", Georgia, serif; margin: 6px 0; font-size: 24px; letter-spacing: 0.03em; }
    .banner p { margin: 4px 0 0; font-size: 12px; opacity: 0.92; }
    .toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 28px;
      background: #f5f2eb;
      border-bottom: 1px solid #e2ddd3;
      font-size: 12px;
    }
    .btn {
      background: ${theme.accent};
      color: #fff;
      border: none;
      padding: 8px 16px;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 600;
      font-family: inherit;
    }
    .content { padding: 22px 28px; }
    h2 {
      font-family: "Bell MT", Georgia, serif;
      font-size: 16px;
      color: ${theme.inkAccentLight};
      border-bottom: 2px solid ${theme.accent}33;
      padding-bottom: 4px;
      margin: 22px 0 10px;
    }
    h3 { font-family: "Bell MT", Georgia, serif; font-size: 14px; margin: 14px 0 6px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #e2ddd3; border-radius: 8px; padding: 10px; background: #faf8f4; }
    .kpi .label { font-size: 10px; text-transform: uppercase; color: #5f5b52; }
    .kpi .val { font-size: 15px; font-weight: 700; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 12px; }
    th, td { border-bottom: 1px solid #ebe6dc; padding: 7px 8px; text-align: left; vertical-align: top; }
    th { background: #f7f4ee; font-weight: 700; color: #3f3b35; }
    .selected-row { background: ${theme.surfaceTint}; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mono { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .muted { color: #5f5b52; font-size: 11px; }
    .card { border: 1px solid #e2ddd3; border-radius: 8px; padding: 10px 12px; margin-bottom: 8px; break-inside: avoid; }
    .selected-card { border-color: ${theme.accent}; background: ${theme.surfaceTint}; }
    .card-head { display: flex; justify-content: space-between; gap: 12px; }
    .day-block { break-inside: avoid; margin-bottom: 14px; }
    ul { padding-left: 18px; margin: 6px 0; }
    li { margin-bottom: 4px; }
    .footer { padding: 14px 28px; border-top: 1px solid #e2ddd3; font-size: 11px; color: #5f5b52; display: flex; justify-content: space-between; }
    @media print {
      body { padding: 0; background: #fff; }
      .sheet { border: none; border-radius: 0; max-width: none; }
      .toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="toolbar">
      <span>Saved by TripMate AI · Destination Theme: <strong>${escapeHtml(theme.label)}</strong></span>
      <button class="btn" onclick="window.print()">Print / Save as PDF</button>
    </div>
    <div class="banner">
      <div class="eyebrow">TripMate AI · ${escapeHtml(trip.isInternational ? 'International' : 'Domestic')} Travel Dossier · ${escapeHtml(formatTravelTypeLabel(trip.travelType))}</div>
      <h1>${escapeHtml(trip.title)}</h1>
      <p>${escapeHtml([trip.origin, ...(trip.intermediateStops || []), trip.destination].join(' → '))} · ${escapeHtml(trip.startDate)} to ${escapeHtml(trip.endDate)} (${trip.daysCount} days) · ${trip.travelers} traveler(s) · ${escapeHtml(trip.pace)} pace</p>
    </div>
    <div class="content">
      <div class="kpis">
        <div class="kpi"><div class="label">Estimated Total</div><div class="val">${escapeHtml(formatMoney(fx(trip.budget.groupTotal), displayCurrency))}</div></div>
        <div class="kpi"><div class="label">Per Traveler</div><div class="val">${escapeHtml(formatMoney(fx(trip.budget.perPersonTotal), displayCurrency))}</div></div>
        <div class="kpi"><div class="label">Travel Type</div><div class="val">${escapeHtml(formatTravelTypeLabel(trip.travelType))}</div></div>
        <div class="kpi"><div class="label">Target Budget</div><div class="val">${escapeHtml(formatMoney(fx(trip.budgetCap), displayCurrency))}</div></div>
      </div>
      <p>${escapeHtml(trip.summary)}</p>

      <h2>1. Transportation Options</h2>
      <table>
        <thead><tr><th>Option</th><th>Schedule</th><th>Duration</th><th style="text-align:right;">Per Leg</th></tr></thead>
        <tbody>${transportRows}</tbody>
      </table>

      <h2>2. Accommodation Recommendations</h2>
      ${stayCards}

      <h2>3. Day-by-Day Itinerary</h2>
      ${daySections}

      <h2>4. Itemized Budget Breakdown (${escapeHtml(displayCurrency)})</h2>
      <table>
        <thead><tr><th>Category</th><th style="text-align:right;">Per Person</th><th style="text-align:right;">Group Total</th></tr></thead>
        <tbody>
          ${budgetRows}
          <tr><td><strong>Total Estimated Cost</strong></td><td class="num"><strong>${escapeHtml(formatMoney(fx(trip.budget.perPersonTotal), displayCurrency))}</strong></td><td class="num"><strong>${escapeHtml(formatMoney(fx(trip.budget.groupTotal), displayCurrency))}</strong></td></tr>
        </tbody>
      </table>

      <h2>5. Restaurants, Dining & Photoshoot Spots</h2>
      <h3>Recommended Places to Eat</h3>
      <ul>${restaurantList}</ul>
      <h3>Golden-Hour Photoshoot Spots</h3>
      <ul>${photoList}</ul>

      <h2>6. Entry, Safety & Practical Notes</h2>
      <p><strong>Visa Summary:</strong> ${escapeHtml(trip.internationalGuidance.visaSummary)}</p>
      <p><strong>Currency & Tipping:</strong> ${escapeHtml(trip.localIntelligence.localCurrencyInfo.cashVsCard)} ${escapeHtml(trip.localIntelligence.localCurrencyInfo.tippingCustom)}</p>
      <p class="muted">Disclaimer: ${escapeHtml(trip.dataMode === 'demo' ? 'Generated with deterministic demo estimates — confirm live fares, opening hours, and booking links directly with providers.' : 'Enriched with live APIs where available; confirm final fares and schedules before booking.')}</p>
    </div>
    <div class="footer">
      <span>TripMate AI — Intelligent Multi-Agent Travel Planner</span>
      <span>Theme: ${escapeHtml(theme.label)}</span>
    </div>
  </div>
</body>
</html>`;
}

export function downloadPrintableReport(
  trip: TripPlan,
  displayCurrency: CurrencyCode = trip.currency,
  fxRates?: Record<CurrencyCode, number>
): void {
  const html = buildPrintableReportHtml(trip, displayCurrency, fxRates);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeSlug = trip.id.replace(/[^a-zA-Z0-9_-]/g, '-');
  link.href = url;
  link.download = `${safeSlug}-printable-itinerary.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
