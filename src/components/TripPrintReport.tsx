import { getDestinationPhotoshootSpots } from '../data/travelContent';
import type { CurrencyCode, TripPlan } from '../types/travel';
import { convertCurrency, formatMoney } from '../utils/budget';
import { resolveDestinationTheme } from '../utils/destinationTheme';
import { formatDuration, formatTravelTypeLabel, normalizeTransportLabel } from '../utils/tripUtils';

interface TripPrintReportProps {
  trip: TripPlan;
  displayCurrency: CurrencyCode;
  fxRates: Record<CurrencyCode, number>;
}

export function TripPrintReport({ trip, displayCurrency, fxRates }: TripPrintReportProps) {
  const theme = resolveDestinationTheme(trip.destination);
  const fx = (amount: number) => convertCurrency(amount, trip.currency, displayCurrency, fxRates);
  const photos = getDestinationPhotoshootSpots(trip.destination);
  const selectedTransport =
    trip.transportOptions.find((t) => t.id === trip.selectedTransportId) || trip.transportOptions[0];
  const selectedStay =
    trip.accommodationOptions.find((s) => s.id === trip.selectedAccommodationId) ||
    trip.accommodationOptions[0];

  return (
    <article className="print-only bg-white text-[#171614] text-[12px] leading-relaxed">
      {/* Header Banner */}
      <div
        className="rounded-lg p-6 text-white mb-6 print-break-inside-avoid"
        style={{ background: `linear-gradient(120deg, ${theme.bannerFrom}, ${theme.bannerTo})` }}
      >
        <p className="text-[10px] uppercase tracking-[0.14em] opacity-90">
          TripMate AI · {trip.isInternational ? 'International' : 'Domestic'} Travel Dossier ·{' '}
          {formatTravelTypeLabel(trip.travelType)} · {theme.label}
        </p>
        <h1 className="font-display text-2xl font-bold mt-1">{trip.title}</h1>
        <p className="mt-1 text-xs opacity-95">
          {[trip.origin, ...(trip.intermediateStops || []), trip.destination].join(' → ')} · {trip.startDate} to {trip.endDate} ({trip.daysCount} days) ·{' '}
          {trip.travelers} traveler{trip.travelers > 1 ? 's' : ''} · {trip.pace} pace
        </p>
      </div>

      {/* Executive Summary KPIs */}
      <section className="grid grid-cols-4 gap-3 mb-5 print-break-inside-avoid">
        <div className="border border-slate-300 rounded p-3">
          <p className="text-[10px] uppercase text-slate-500">Estimated Total</p>
          <p className="font-mono text-sm font-bold">{formatMoney(fx(trip.budget.groupTotal), displayCurrency)}</p>
        </div>
        <div className="border border-slate-300 rounded p-3">
          <p className="text-[10px] uppercase text-slate-500">Per Traveler</p>
          <p className="font-mono text-sm font-bold">{formatMoney(fx(trip.budget.perPersonTotal), displayCurrency)}</p>
        </div>
        <div className="border border-slate-300 rounded p-3">
          <p className="text-[10px] uppercase text-slate-500">Travel Type</p>
          <p className="font-heading text-sm font-bold">{formatTravelTypeLabel(trip.travelType)}</p>
        </div>
        <div className="border border-slate-300 rounded p-3">
          <p className="text-[10px] uppercase text-slate-500">Target Budget</p>
          <p className="font-mono text-sm font-bold">{formatMoney(fx(trip.budgetCap), displayCurrency)}</p>
        </div>
      </section>

      <p className="mb-5 text-slate-700">{trip.summary}</p>

      {/* 1. Transport */}
      <section className="mb-6 print-break-inside-avoid">
        <h2
          className="font-heading text-base font-bold pb-1 mb-2 border-b-2"
          style={{ color: theme.inkAccentLight, borderColor: `${theme.accent}55` }}
        >
          1. Transportation Options
        </h2>
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-slate-100 text-left">
              <th className="p-2 border-b border-slate-300">Option</th>
              <th className="p-2 border-b border-slate-300">Schedule</th>
              <th className="p-2 border-b border-slate-300">Duration</th>
              <th className="p-2 border-b border-slate-300 text-right">Per Leg</th>
            </tr>
          </thead>
          <tbody>
            {trip.transportOptions.map((t) => (
              <tr key={t.id} className={t.id === selectedTransport?.id ? 'bg-slate-50 font-medium' : ''}>
                <td className="p-2 border-b border-slate-200">
                  <strong>{t.title}</strong>
                  {t.id === selectedTransport?.id ? ' (Selected)' : ''}
                  <div className="text-[10px] text-slate-500">
                    {normalizeTransportLabel(t.mode)} · {t.provider}
                    {t.boardingPoint ? ` · From: ${t.boardingPoint}` : ''}
                    {t.classOrSeat ? ` · ${t.classOrSeat}` : ''}
                  </div>
                </td>
                <td className="p-2 border-b border-slate-200">
                  {t.departureTime} ({t.departureTimezone}) → {t.arrivalTime} ({t.arrivalTimezone})
                </td>
                <td className="p-2 border-b border-slate-200">
                  {formatDuration(t.durationMinutes)} · {t.transfers} transfer(s)
                </td>
                <td className="p-2 border-b border-slate-200 text-right font-mono">
                  {formatMoney(fx(t.pricePerPerson), displayCurrency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* 2. Stays & Hotels */}
      <section className="mb-6 print-break-inside-avoid">
        <h2
          className="font-heading text-base font-bold pb-1 mb-2 border-b-2"
          style={{ color: theme.inkAccentLight, borderColor: `${theme.accent}55` }}
        >
          2. Hotels & Stays
        </h2>
        <div className="space-y-2">
          {trip.accommodationOptions.map((s) => (
            <div key={s.id} className="border border-slate-300 rounded p-2.5 flex justify-between gap-4">
              <div>
                <p className="font-semibold">
                  {s.name} {s.id === selectedStay?.id ? '(Selected)' : ''}
                </p>
                <p className="text-[10px] text-slate-600">
                  {s.tier.toUpperCase()} · {s.type} · {s.neighborhood} · Rating {s.rating} ({s.reviewLabel})
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">{s.amenities.join(' · ')}</p>
              </div>
              <div className="text-right font-mono shrink-0">
                <p className="font-bold">{formatMoney(fx(s.pricePerNight), displayCurrency)}/nt</p>
                <p className="text-[10px] text-slate-500">+{s.taxesPercent}% tax</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Complete Day-by-Day Itinerary */}
      <section className="mb-6">
        <h2
          className="font-heading text-base font-bold pb-1 mb-2 border-b-2"
          style={{ color: theme.inkAccentLight, borderColor: `${theme.accent}55` }}
        >
          3. Complete Day-by-Day Itinerary
        </h2>
        {trip.itinerary.map((day) => (
          <div key={day.dayNumber} className="mb-4 print-break-inside-avoid">
            <h3 className="font-heading text-sm font-bold">
              Day {day.dayNumber}: {day.title}{' '}
              <span className="text-[11px] font-normal text-slate-500">
                ({day.date} · {day.theme})
              </span>
            </h3>
            <table className="w-full border-collapse text-[11px] mt-1">
              <tbody>
                {day.activities.map((a) => (
                  <tr key={a.id}>
                    <td className="p-1.5 border-b border-slate-200 font-mono w-24 align-top">
                      {a.startTime}–{a.endTime}
                    </td>
                    <td className="p-1.5 border-b border-slate-200">
                      <strong>{a.title}</strong> ({a.neighborhood})
                      <div className="text-[10px] text-slate-600">{a.description}</div>
                    </td>
                    <td className="p-1.5 border-b border-slate-200 text-right font-mono w-24 align-top">
                      {a.costPerPerson > 0 ? formatMoney(fx(a.costPerPerson), displayCurrency) : 'Free'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      {/* 4. Budget Breakdown */}
      <section className="mb-6 print-break-inside-avoid">
        <h2
          className="font-heading text-base font-bold pb-1 mb-2 border-b-2"
          style={{ color: theme.inkAccentLight, borderColor: `${theme.accent}55` }}
        >
          4. Itemized Budget Breakdown ({displayCurrency})
        </h2>
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-slate-100 text-left">
              <th className="p-2 border-b border-slate-300">Category</th>
              <th className="p-2 border-b border-slate-300 text-right">Per Traveler</th>
              <th className="p-2 border-b border-slate-300 text-right">Group Total</th>
            </tr>
          </thead>
          <tbody>
            {trip.budget.items.map((item) => (
              <tr key={item.id}>
                <td className="p-2 border-b border-slate-200">
                  <strong>{item.label}</strong>
                  <div className="text-[10px] text-slate-500">{item.note}</div>
                </td>
                <td className="p-2 border-b border-slate-200 text-right font-mono">
                  {formatMoney(fx(item.perPersonAmount), displayCurrency)}
                </td>
                <td className="p-2 border-b border-slate-200 text-right font-mono font-semibold">
                  {formatMoney(fx(item.amount), displayCurrency)}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-50 font-bold">
              <td className="p-2">Total Estimated Trip Cost</td>
              <td className="p-2 text-right font-mono">
                {formatMoney(fx(trip.budget.perPersonTotal), displayCurrency)}
              </td>
              <td className="p-2 text-right font-mono">
                {formatMoney(fx(trip.budget.groupTotal), displayCurrency)}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* 5. Restaurants & Photoshoot Spots */}
      <section className="mb-6 print-break-inside-avoid">
        <h2
          className="font-heading text-base font-bold pb-1 mb-2 border-b-2"
          style={{ color: theme.inkAccentLight, borderColor: `${theme.accent}55` }}
        >
          5. Restaurants, Dining & Photoshoot Spots
        </h2>
        <div className="grid grid-cols-2 gap-4 text-[11px]">
          <div>
            <p className="font-semibold mb-1">Recommended Places to Eat</p>
            <ul className="space-y-1">
              {trip.localIntelligence.restaurants.map((r) => (
                <li key={r.name}>
                  · <strong>{r.name}</strong> ({r.neighborhood}) — {r.signatureDish} [{r.dietary.join('/')}]
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="font-semibold mb-1">Photoshoot Spots</p>
            <ul className="space-y-1">
              {photos.map((p) => (
                <li key={p.name}>
                  · <strong>{p.name}</strong> — {p.bestTime} ({p.fee})
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 6. Visa & Practical Guidance */}
      <section className="print-break-inside-avoid">
        <h2
          className="font-heading text-base font-bold pb-1 mb-2 border-b-2"
          style={{ color: theme.inkAccentLight, borderColor: `${theme.accent}55` }}
        >
          6. Entry Rules & Practical Disclaimer
        </h2>
        <p className="text-[11px] mb-1">
          <strong>Visa Summary:</strong> {trip.internationalGuidance.visaSummary}
        </p>
        <p className="text-[11px] text-slate-600">
          <strong>Currency & Tipping:</strong> {trip.localIntelligence.localCurrencyInfo.cashVsCard}{' '}
          {trip.localIntelligence.localCurrencyInfo.tippingCustom}
        </p>
        <p className="text-[10px] text-slate-500 mt-3 pt-2 border-t border-slate-200">
          {trip.dataMode === 'demo'
            ? 'Demo Mode Estimate: Verify fares, schedules, taxes, and visas directly with official providers before booking.'
            : 'Hybrid Mode: Enriched with live APIs where configured; verify final bookings with licensed providers.'}
        </p>
      </section>
    </article>
  );
}
