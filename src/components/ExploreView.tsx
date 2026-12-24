import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, MapPin, Search } from 'lucide-react';
import {
  CATEGORY_PLACES,
  GLOBAL_PHOTOSHOOT_SPOTS,
  TRAVEL_CATEGORIES,
} from '../data/travelContent';
import type { CurrencyCode, ExploreDestination } from '../types/travel';
import { convertCurrency, formatMoney } from '../utils/budget';
import { ImageWithFallback } from './ImageWithFallback';

interface ExploreViewProps {
  destinations: ExploreDestination[];
  preferredCurrency: CurrencyCode;
  fxRates: Record<CurrencyCode, number>;
  onPlanPrompt: (prompt: string) => void;
  onOpenDemoId: (id: string) => void;
}

const REGIONS: Array<'All' | ExploreDestination['region']> = [
  'All',
  'Domestic India',
  'Asia',
  'Europe',
  'Scenic Road Trips',
];

export function ExploreView({
  destinations,
  preferredCurrency,
  fxRates,
  onPlanPrompt,
  onOpenDemoId,
}: ExploreViewProps) {
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState<'All' | ExploreDestination['region']>('All');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const categoryDetailRef = useRef<HTMLDivElement | null>(null);

  const selectedCategory = useMemo(
    () => TRAVEL_CATEGORIES.find((c) => c.id === selectedCategoryId) || null,
    [selectedCategoryId]
  );

  const selectedCategoryPlaces = useMemo(
    () =>
      selectedCategoryId
        ? CATEGORY_PLACES.filter((p) => p.categoryId === selectedCategoryId)
        : [],
    [selectedCategoryId]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return destinations.filter((d) => {
      if (region !== 'All' && d.region !== region) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.country.toLowerCase().includes(q) ||
        d.tagline.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [destinations, query, region]);

  const handleSelectCategory = (categoryId: string) => {
    setSelectedCategoryId(categoryId);
    window.setTimeout(() => {
      categoryDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  // Dedicated Category Places View when a user clicks a Travel Category
  if (selectedCategory) {
    return (
      <div
        ref={categoryDetailRef}
        className="max-w-[1360px] mx-auto px-4 sm:px-6 py-8 space-y-8"
      >
        {/* Top Back + Category Switcher */}
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => {
              setSelectedCategoryId(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tm-accent-text hover:underline w-fit cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to all travel categories
          </button>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {TRAVEL_CATEGORIES.map((cat) => {
              const active = cat.id === selectedCategory.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                    active
                      ? 'tm-accent-bg border-transparent'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14131c] text-slate-700 dark:text-slate-300 hover:border-slate-400'
                  }`}
                >
                  {cat.title}
                </button>
              );
            })}
          </div>
        </div>

        {/* Category Hero Banner */}
        <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 h-[240px] sm:h-[290px]">
          <ImageWithFallback
            src={selectedCategory.image}
            alt={selectedCategory.title}
            fallbackGradient="linear-gradient(135deg, #0f4c5c, #245a63)"
            fallbackTitle={selectedCategory.title}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/15" />
          <div className="absolute bottom-6 left-6 right-6 text-white flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.14em] text-white/85 font-medium">
                {selectedCategoryPlaces.length} curated places · {selectedCategory.tags.join(' · ')}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">
                {selectedCategory.title}
              </h1>
              <p className="text-sm text-white/90 mt-1 max-w-2xl">
                {selectedCategory.subtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onPlanPrompt(selectedCategory.samplePrompt)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg bg-white text-slate-900 hover:bg-slate-100 cursor-pointer whitespace-nowrap self-start sm:self-end"
            >
              Quick-plan this category
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Related Places Grid */}
        <section>
          <h2 className="font-heading text-xl font-bold text-slate-900 dark:text-slate-50 mb-5">
            Places for {selectedCategory.title}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {selectedCategoryPlaces.map((place) => {
              const estDaily = convertCurrency(
                place.avgDailyBudgetINR,
                'INR',
                preferredCurrency,
                fxRates
              );
              return (
                <article
                  key={place.id}
                  className="bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col sm:flex-row"
                >
                  <div className="sm:w-56 shrink-0 aspect-[16/10] sm:aspect-auto overflow-hidden">
                    <ImageWithFallback
                      src={place.image}
                      alt={place.name}
                      fallbackGradient="linear-gradient(135deg, #0f4c5c, #245a63)"
                      fallbackTitle={place.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 tm-accent-text shrink-0" aria-hidden="true" />
                        {place.region} · Best {place.bestSeason}
                      </p>
                      <h3 className="mt-1 font-heading text-lg font-bold text-slate-900 dark:text-slate-50">
                        {place.name}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {place.description}
                      </p>
                      <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <strong>Highlights:</strong> {place.highlights.join(' · ')}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span>
                          Est.{' '}
                          <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {formatMoney(estDaily, preferredCurrency)}
                          </strong>{' '}
                          / day
                        </span>
                        <span className="tabular-nums">{place.recommendedDays} days ideal</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onPlanPrompt(place.samplePrompt)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg tm-accent-bg cursor-pointer whitespace-nowrap"
                        >
                          Plan Trip
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        {place.linkedDemoTripId && (
                          <button
                            type="button"
                            onClick={() => onOpenDemoId(place.linkedDemoTripId!)}
                            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            Open Demo
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-8 space-y-12">
      {/* Section 1: Travel Categories with photography */}
      <section>
        <div className="mb-6">
          <p className="text-xs font-semibold tm-accent-text">Browse by mood & style</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mt-1">
            Travel Categories
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Select any category to explore handpicked places, highlights, best seasons, and estimated daily budgets.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {TRAVEL_CATEGORIES.map((cat) => {
            const count = CATEGORY_PLACES.filter((p) => p.categoryId === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.id)}
                className="group text-left rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14131c] flex flex-col cursor-pointer hover:shadow-md transition-shadow"
              >
                <div className="aspect-[16/10] w-full overflow-hidden relative">
                  <ImageWithFallback
                    src={cat.image}
                    alt={cat.title}
                    fallbackGradient="linear-gradient(135deg, #0f4c5c, #245a63)"
                    fallbackTitle={cat.title}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 text-white">
                    <h2 className="font-heading text-lg font-bold leading-snug">{cat.title}</h2>
                  </div>
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{cat.subtitle}</p>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {count} places · {cat.tags.slice(0, 2).join(' · ')}
                    </span>
                    <span className="font-semibold tm-accent-text inline-flex items-center gap-1 whitespace-nowrap">
                      Explore places <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: Curated Destinations */}
      <section>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-semibold tm-accent-text">Curated corridors & seasonal picks</p>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mt-1">
              Explore Destinations
            </h2>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="explore-search" className="sr-only">
              Search destinations
            </label>
            <input
              id="explore-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search city, country, rail, beach..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14131c] text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg mb-6 w-fit max-w-full overflow-x-auto">
          {REGIONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRegion(r)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                region === r
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
            <p className="font-heading text-base font-semibold text-slate-900 dark:text-slate-100">
              No matching destinations
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setRegion('All');
              }}
              className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg tm-accent-bg cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((dest) => {
              const estDaily = convertCurrency(dest.avgDailyBudgetINR, 'INR', preferredCurrency, fxRates);
              return (
                <article
                  key={dest.id}
                  className="bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden">
                    <ImageWithFallback
                      src={dest.image}
                      alt={`${dest.name}, ${dest.country}`}
                      fallbackGradient={dest.accentGradient}
                      fallbackTitle={dest.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex flex-col flex-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {dest.country} · {dest.region} · {dest.bestSeason}
                    </p>
                    <h3 className="mt-1 font-heading text-lg font-bold text-slate-900 dark:text-slate-50">
                      {dest.name}
                    </h3>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
                      {dest.tagline}
                    </p>

                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2">
                      <span>
                        Est.{' '}
                        <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(estDaily, preferredCurrency)}
                        </strong>{' '}
                        / day
                      </span>
                      <span className="tabular-nums">{dest.recommendedDays} days ideal</span>
                    </div>

                    <div className="mt-4 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPlanPrompt(dest.samplePrompt)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg tm-accent-bg cursor-pointer whitespace-nowrap"
                      >
                        Plan Trip
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      {dest.linkedDemoTripId && (
                        <button
                          type="button"
                          onClick={() => onOpenDemoId(dest.linkedDemoTripId!)}
                          className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          Open Demo
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Photoshoot Spots Showcase */}
      <section>
        <div className="mb-6">
          <p className="text-xs font-semibold tm-accent-text inline-flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            Golden-hour framing & lighting guides
          </p>
          <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mt-1">
            Photoshoot Spots
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Best times, light direction, angle notes, and entry tips for memorable travel portraits and architecture shots.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {GLOBAL_PHOTOSHOOT_SPOTS.map((spot) => (
            <article
              key={spot.id}
              className="bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
            >
              <div className="aspect-[16/10] w-full overflow-hidden">
                <ImageWithFallback
                  src={spot.image}
                  alt={spot.name}
                  fallbackGradient="linear-gradient(135deg, #5c2618, #a16207)"
                  fallbackTitle={spot.destination}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-5 flex-1 flex flex-col">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {spot.destination} · Best {spot.bestTime}
                </p>
                <h3 className="mt-1 font-heading text-base font-bold text-slate-900 dark:text-slate-50">
                  {spot.name}
                </h3>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong>Light:</strong> {spot.lightingTip}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed flex-1">
                  <strong>Angle:</strong> {spot.angleTip}
                </p>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">{spot.entryFee}</span>
                  <button
                    type="button"
                    onClick={() => onPlanPrompt(spot.samplePrompt)}
                    className="font-semibold tm-accent-text hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    Plan around spot
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
