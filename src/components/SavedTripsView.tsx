import { useMemo, useState } from 'react';
import { Copy, Download, Heart, Search, Share2, Trash2 } from 'lucide-react';
import type { TripPlan } from '../types/travel';
import { formatMoney } from '../utils/budget';
import { ImageWithFallback } from './ImageWithFallback';

interface SavedTripsViewProps {
  trips: TripPlan[];
  onOpenTrip: (trip: TripPlan) => void;
  onDuplicateTrip: (id: string) => void;
  onToggleFavorite: (trip: TripPlan) => void;
  onDeleteTrip: (id: string) => void;
  onExportIcs: (trip: TripPlan) => void;
  onShareTrip: (trip: TripPlan) => void;
  onNewTrip: () => void;
}

export function SavedTripsView({
  trips,
  onOpenTrip,
  onDuplicateTrip,
  onToggleFavorite,
  onDeleteTrip,
  onExportIcs,
  onShareTrip,
  onNewTrip,
}: SavedTripsViewProps) {
  const [query, setQuery] = useState('');

  // Only show trips explicitly saved by the user, deduplicated by id
  const savedTrips = useMemo(() => {
    const seen = new Set<string>();
    return trips.filter((t) => {
      if (!t.isFavorite) return false;
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  }, [trips]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return savedTrips.filter((t) => {
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.destination.toLowerCase().includes(q) ||
        t.origin.toLowerCase().includes(q)
      );
    });
  }, [savedTrips, query]);

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-medium text-[#0B5FFF] dark:text-[#60A5FA]">
            Your bookmarked itineraries (only trips you explicitly save appear here)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Saved Trips ({savedTrips.length})
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="saved-search" className="sr-only">
              Search saved trips
            </label>
            <input
              id="saved-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter saved trips..."
              className="pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {savedTrips.length === 0 ? 'No saved trips yet' : 'No saved trips match your search'}
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {savedTrips.length === 0
              ? 'Open any trip dashboard and click the Save button to keep it here.'
              : 'Try a different keyword or clear the search box.'}
          </p>
          <button
            type="button"
            onClick={onNewTrip}
            className="mt-4 px-5 py-2 text-xs font-semibold rounded-lg bg-[#0B5FFF] text-white cursor-pointer"
          >
            Create New Trip
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((trip) => (
            <article
              key={trip.id}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
            >
              <div className="aspect-[16/9] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                <ImageWithFallback
                  src={trip.heroImage}
                  alt={trip.title}
                  fallbackTitle={trip.destination}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-5 flex flex-col flex-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {trip.origin} → {trip.destination} · {trip.daysCount} days · {trip.dataMode === 'demo' ? 'Demo Estimate' : 'Live Hybrid'}
                </p>
                <h2 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  {trip.title}
                </h2>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {trip.startDate} to {trip.endDate} · {trip.travelers} traveler{trip.travelers > 1 ? 's' : ''}
                </p>
                <p className="mt-3 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                  {formatMoney(trip.budget.groupTotal, trip.currency)}
                </p>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenTrip(trip)}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0B5FFF] hover:bg-[#0847C7] rounded-lg cursor-pointer"
                  >
                    Open Dashboard
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(trip)}
                      aria-label={`${trip.isFavorite ? 'Remove favorite' : 'Add favorite'} ${trip.title}`}
                      className={`p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ${
                        trip.isFavorite ? 'text-rose-500' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Heart className="w-4 h-4" fill={trip.isFavorite ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateTrip(trip.id)}
                      aria-label={`Duplicate ${trip.title}`}
                      className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportIcs(trip)}
                      aria-label={`Export ICS for ${trip.title}`}
                      className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onShareTrip(trip)}
                      aria-label={`Copy share link for ${trip.title}`}
                      className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTrip(trip.id)}
                      aria-label={`Delete ${trip.title}`}
                      className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
