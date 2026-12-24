import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, IndianRupee, Loader2, Radio, Train } from 'lucide-react';
import type {
  RailRadarBetweenResponse,
  RailRadarFareResponse,
  RailRadarLiveStatusResponse,
  TripPlan,
} from '../types/travel';
import { lookupCityEntry, lookupRailStationCode } from '../utils/transportFeasibility';
import { formatDuration } from '../utils/tripUtils';

interface RailRadarPanelProps {
  trip: TripPlan;
}

const RAIL_CLASSES = ['3A', '2A', '1A', 'CC', 'SL', '2S'] as const;

export function RailRadarPanel({ trip }: RailRadarPanelProps) {
  const originEntry = lookupCityEntry(trip.origin);
  const destEntry = lookupCityEntry(trip.destination);
  const isIndiaCorridor =
    !trip.isInternational &&
    ((originEntry?.region === 'india_mainland' || !originEntry) &&
      (destEntry?.region === 'india_mainland' || !destEntry));

  const [fromCode, setFromCode] = useState(() => lookupRailStationCode(trip.origin) || '');
  const [toCode, setToCode] = useState(() => lookupRailStationCode(trip.destination) || '');
  const [journeyDate, setJourneyDate] = useState(() => trip.startDate || '');
  const [selectedClass, setSelectedClass] = useState<string>('3A');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RailRadarBetweenResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [liveByTrain, setLiveByTrain] = useState<Record<string, RailRadarLiveStatusResponse | undefined>>({});
  const [liveLoading, setLiveLoading] = useState<Record<string, boolean>>({});
  const [fareByTrain, setFareByTrain] = useState<Record<string, RailRadarFareResponse | undefined>>({});
  const [fareLoading, setFareLoading] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setFromCode(lookupRailStationCode(trip.origin) || '');
    setToCode(lookupRailStationCode(trip.destination) || '');
    setJourneyDate(trip.startDate || '');
    setResult(null);
    setErrorMsg(null);
    setLiveByTrain({});
    setFareByTrain({});
  }, [trip.id, trip.origin, trip.destination, trip.startDate]);

  if (!isIndiaCorridor) {
    return null;
  }

  async function handleSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const f = fromCode.trim().toUpperCase();
    const t = toCode.trim().toUpperCase();
    if (!f && !trip.origin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (f) qs.set('from', f);
      else qs.set('origin', trip.origin);
      if (t) qs.set('to', t);
      else qs.set('destination', trip.destination);
      if (journeyDate && /^\d{4}-\d{2}-\d{2}$/.test(journeyDate)) {
        qs.set('date', journeyDate);
      }
      qs.set('live', 'true');

      const res = await fetch(`/api/railradar/trains?${qs.toString()}`);
      if (!res.ok) {
        setErrorMsg(`Unable to query RailRadar (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as RailRadarBetweenResponse;
      setResult(data);
      if (data.fromCode) setFromCode(data.fromCode);
      if (data.toCode) setToCode(data.toCode);
    } catch {
      setErrorMsg('Network error while checking RailRadar trains.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCheckLive(trainNumber: string) {
    setLiveLoading((prev) => ({ ...prev, [trainNumber]: true }));
    try {
      const res = await fetch(`/api/railradar/trains/${encodeURIComponent(trainNumber)}/live`);
      if (!res.ok) return;
      const data = (await res.json()) as RailRadarLiveStatusResponse;
      setLiveByTrain((prev) => ({ ...prev, [trainNumber]: data }));
    } catch {
      setLiveByTrain((prev) => ({
        ...prev,
        [trainNumber]: {
          status: 'error',
          trainNumber,
          message: 'Unable to fetch live running status.',
          retrievedAt: new Date().toISOString(),
        },
      }));
    } finally {
      setLiveLoading((prev) => ({ ...prev, [trainNumber]: false }));
    }
  }

  async function handleCheckFare(trainNumber: string, trFrom: string, trTo: string) {
    setFareLoading((prev) => ({ ...prev, [trainNumber]: true }));
    try {
      const qs = new URLSearchParams({
        from: trFrom || fromCode,
        to: trTo || toCode,
        class: selectedClass,
      });
      if (journeyDate && /^\d{4}-\d{2}-\d{2}$/.test(journeyDate)) {
        qs.set('date', journeyDate);
      }
      const res = await fetch(`/api/railradar/trains/${encodeURIComponent(trainNumber)}/fare?${qs.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as RailRadarFareResponse;
      setFareByTrain((prev) => ({ ...prev, [trainNumber]: data }));
    } catch {
      setFareByTrain((prev) => ({
        ...prev,
        [trainNumber]: {
          status: 'error',
          trainNumber,
          fromCode: trFrom,
          toCode: trTo,
          classCode: selectedClass,
          quotaCode: 'GN',
          currency: 'INR',
          message: 'Unable to fetch live fare.',
          retrievedAt: new Date().toISOString(),
        },
      }));
    } finally {
      setFareLoading((prev) => ({ ...prev, [trainNumber]: false }));
    }
  }

  return (
    <section
      className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
      aria-label="RailRadar Indian Railways Lookup"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#0B5FFF]/10 text-[#0B5FFF] flex items-center justify-center shrink-0 mt-0.5">
            <Train className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50">
              National Rail Live Lookup (RailRadar)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Check direct Indian Railways trains, live running delays, and ticket fare breakdowns between stations.
            </p>
          </div>
        </div>
        {result?.status === 'ok' && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 text-[11px] font-semibold shrink-0 self-start sm:self-center">
            <CheckCircle2 className="w-3 h-3" />
            {result.count} live train{result.count === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <form onSubmit={handleSearch} className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
            From Station
          </label>
          <input
            type="text"
            value={fromCode}
            onChange={(e) => setFromCode(e.target.value.toUpperCase().slice(0, 10))}
            placeholder="e.g. MAS"
            className="w-full px-2.5 py-2 text-xs font-mono uppercase rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
            To Station
          </label>
          <input
            type="text"
            value={toCode}
            onChange={(e) => setToCode(e.target.value.toUpperCase().slice(0, 10))}
            placeholder="e.g. SBC"
            className="w-full px-2.5 py-2 text-xs font-mono uppercase rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
            Journey Date
          </label>
          <input
            type="date"
            value={journeyDate}
            onChange={(e) => setJourneyDate(e.target.value)}
            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
            Fare Class
          </label>
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          >
            {RAIL_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={loading}
          className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#0B5FFF] hover:bg-[#0847C7] disabled:opacity-60 text-white cursor-pointer transition-colors"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}
          {loading ? 'Checking…' : 'Check Trains'}
        </button>
      </form>

      {errorMsg && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {result && result.status !== 'ok' && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{result.message}</span>
        </div>
      )}

      {result?.status === 'ok' && result.trains.length > 0 && (
        <div className="space-y-2.5">
          {result.trains.map((tr) => {
            const liveInfo = liveByTrain[tr.trainNumber];
            const fareInfo = fareByTrain[tr.trainNumber];
            return (
              <div
                key={tr.trainNumber}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      <span className="font-mono text-[#0B5FFF] mr-1.5">{tr.trainNumber}</span>
                      {tr.trainName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {tr.fromStationCode} {tr.departureTime || '—'} → {tr.toStationCode} {tr.arrivalTime || '—'}
                      {tr.durationMinutes ? ` · ${formatDuration(tr.durationMinutes)}` : ''}
                      {tr.distanceKm ? ` · ${tr.distanceKm} km` : ''}
                      {tr.trainType ? ` · ${tr.trainType}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {typeof tr.delayMinutes === 'number' && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          tr.delayMinutes > 0
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        <Clock className="w-2.5 h-2.5" />
                        {tr.delayMinutes > 0 ? `+${tr.delayMinutes}m late` : 'On time'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCheckLive(tr.trainNumber)}
                      disabled={Boolean(liveLoading[tr.trainNumber])}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                    >
                      {liveLoading[tr.trainNumber] ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Radio className="w-3 h-3" />
                      )}
                      Live Status
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCheckFare(tr.trainNumber, tr.fromStationCode, tr.toStationCode)}
                      disabled={Boolean(fareLoading[tr.trainNumber])}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                    >
                      {fareLoading[tr.trainNumber] ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <IndianRupee className="w-3 h-3" />
                      )}
                      {selectedClass} Fare
                    </button>
                  </div>
                </div>

                {tr.classes && tr.classes.length > 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Classes: <span className="font-mono text-slate-700 dark:text-slate-300">{tr.classes.join(', ')}</span>
                    {tr.runDays && tr.runDays.length > 0 ? ` · Runs: ${tr.runDays.join(', ')}` : ''}
                  </p>
                )}

                {(liveInfo || fareInfo) && (
                  <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 text-[11px]">
                    {liveInfo && (
                      <p className={liveInfo.status === 'ok' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>
                        {liveInfo.status === 'ok'
                          ? `Live: ${liveInfo.statusText || 'Running'}${liveInfo.currentStation ? ` · At ${liveInfo.currentStation}` : ''}${typeof liveInfo.delayMinutes === 'number' ? ` (${liveInfo.delayMinutes > 0 ? `+${liveInfo.delayMinutes}m` : 'On time'})` : ''}`
                          : liveInfo.message}
                      </p>
                    )}
                    {fareInfo && (
                      <p className={fareInfo.status === 'ok' ? 'text-slate-800 dark:text-slate-200 font-semibold' : 'text-amber-700 dark:text-amber-300'}>
                        {fareInfo.status === 'ok'
                          ? `${fareInfo.classCode} (${fareInfo.quotaCode}) Total: ₹${fareInfo.totalFare?.toLocaleString('en-IN')}${fareInfo.baseFare ? ` (Base ₹${fareInfo.baseFare}${fareInfo.gst ? `, GST ₹${fareInfo.gst}` : ''})` : ''}`
                          : fareInfo.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
