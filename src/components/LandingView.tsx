import { useState, type FormEvent } from 'react';
import { ArrowRight, Compass, Globe2, MapPinned, Moon, Sun, Wallet } from 'lucide-react';
import type { TripPlan } from '../types/travel';
import { MEDIA_ASSETS } from '../data/demoTrips';
import { formatMoney } from '../utils/budget';
import { ImageWithFallback } from './ImageWithFallback';

interface LandingViewProps {
  demoTrips: TripPlan[];
  onSubmitPrompt: (prompt: string) => void;
  onOpenTrip: (trip: TripPlan) => void;
  onExplore: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const EXAMPLE_PROMPTS = [
  'Plan a 5-day trip from Bangalore to Goa under ₹15,000.',
  'Plan a 10-day international trip from India to Japan for two people.',
  'Compare buses, trains and flights from Mumbai to Delhi.',
  'Plan a family-friendly trip to Paris with vegetarian food options.',
  'Find an affordable weekend road trip with scenic stops.',
];

export function LandingView({
  demoTrips,
  onSubmitPrompt,
  onOpenTrip,
  onExplore,
  theme,
  onToggleTheme,
}: LandingViewProps) {
  const [prompt, setPrompt] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length < 5) {
      setError('Describe your route, days, or destination to start planning.');
      return;
    }
    setError('');
    onSubmitPrompt(trimmed);
  };

  return (
    <div className="flex flex-col">
      {/* Hero Section */}
      <section className="relative min-h-[600px] lg:min-h-[640px] flex items-center overflow-hidden bg-slate-900">
        <ImageWithFallback
          src={MEDIA_ASSETS.hero}
          alt="Coastal highway overlooking sapphire bay at golden hour"
          className="absolute inset-0 w-full h-full object-cover object-center"
          fallbackGradient="from-slate-800 via-slate-900 to-blue-950"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/35"
          aria-hidden="true"
        />

        <div className="relative z-10 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-16 lg:py-24">
          <div className="max-w-3xl">
            <p className="text-xs sm:text-sm font-medium tracking-wide text-slate-200 mb-4">
              Multi-agent travel orchestration · Live weather, FX & routing · Transparent demo mode
            </p>
            <h1 className="font-display text-white font-bold tracking-tight leading-[1.08] text-[clamp(2.25rem,4.5vw,3.75rem)] [text-wrap:balance]">
              Your journey our intelligence.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-200 leading-relaxed max-w-2xl">
              Compare 15+ transport modes, inspect interactive routes, verify local insights and visa links, and manage your complete budget in one editable workspace.
            </p>

            {/* Primary Natural Language Input */}
            <form
              onSubmit={handleSubmit}
              className="mt-8 bg-white dark:bg-[#111827] rounded-xl p-2 shadow-2xl border border-white/20 dark:border-slate-700"
            >
              <div className="flex flex-col sm:flex-row gap-2">
                <label htmlFor="hero-trip-prompt" className="sr-only">
                  Describe your trip
                </label>
                <input
                  id="hero-trip-prompt"
                  type="text"
                  value={prompt}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Try: Plan a 5-day trip from Bangalore to Goa under ₹15,000..."
                  className="flex-1 min-h-[48px] px-4 py-2 text-sm sm:text-base bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0B5FFF] hover:bg-[#0847C7] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Build Trip Plan
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              {error && (
                <p className="px-4 pt-1 pb-1.5 text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                  {error}
                </p>
              )}
            </form>

            {/* Example Prompt Quick Triggers */}
            <div className="mt-4 flex flex-wrap gap-2">
              {EXAMPLE_PROMPTS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => onSubmitPrompt(item)}
                  className="text-left text-xs font-medium text-white/95 bg-slate-900/65 hover:bg-slate-900/85 border border-white/25 backdrop-blur-sm px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Workspace Mode Strip */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>10 specialized planning agents</span>
            <span aria-hidden="true">·</span>
            <span>15+ transport modes</span>
            <span aria-hidden="true">·</span>
            <span>Open-Meteo, Frankfurter FX & OSRM ready</span>
            <span aria-hidden="true">·</span>
            <span>Deterministic demo mode included</span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#0B5FFF] dark:hover:text-[#60A5FA] cursor-pointer whitespace-nowrap"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
          </button>
        </div>
      </div>

      {/* Preloaded Guided Demo Scenarios */}
      <section className="max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold text-[#0B5FFF] dark:text-[#60A5FA] mb-1">
              Preloaded demo scenarios
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Open a complete sample itinerary immediately
            </h2>
          </div>
          <button
            type="button"
            onClick={onExplore}
            className="text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-[#0B5FFF] dark:hover:text-[#60A5FA] underline underline-offset-4 cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            Explore all destinations
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {demoTrips.slice(0, 4).map((trip) => (
            <button
              key={trip.id}
              type="button"
              onClick={() => onOpenTrip(trip)}
              className="group text-left flex flex-col bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden hover:border-[#0B5FFF]/60 dark:hover:border-[#60A5FA]/60 transition-colors cursor-pointer"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                <ImageWithFallback
                  src={trip.heroImage}
                  alt={`${trip.origin} to ${trip.destination}`}
                  fallbackTitle={trip.destination}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              </div>
              <div className="p-4 flex flex-col flex-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {trip.isInternational ? 'International' : 'Domestic'} · {trip.daysCount} days · Demo Estimate
                </p>
                <h3 className="mt-1.5 font-display text-base font-semibold text-slate-900 dark:text-slate-50 leading-snug">
                  {trip.title}
                </h3>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 line-clamp-2 flex-1">
                  {trip.summary}
                </p>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-medium">
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(trip.budget.groupTotal, trip.currency)}
                  </span>
                  <span className="text-[#0B5FFF] dark:text-[#60A5FA] group-hover:translate-x-0.5 transition-transform">
                    Open plan →
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Capabilities Asymmetric Grid */}
      <section className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
        <div className="max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-16">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Built for transparent fares, realistic routing, and editable plans
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-400">
              Every recommendation distinguishes live provider responses from deterministic demo estimates and attaches official references.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F7F8FA] dark:bg-[#111827] flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0B5FFF] dark:text-[#60A5FA]">
                  <Compass className="w-4 h-4" aria-hidden="true" />
                  01. Multi-Agent Coordination
                </div>
                <h3 className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                  Ten specialized agents collaborate over streaming SSE updates
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                  Trip Understanding, Transport, Accommodation, Local Intelligence, Weather, International Travel, Itinerary, Budget, Validation, and Recommendation agents run concurrently where possible and expose plain-language progress without leaking raw model reasoning.
                </p>
              </div>
              <div className="mt-6 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs text-slate-700 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-4">
                <span>01. Intent</span>
                <span>02. Transport</span>
                <span>03. Stays</span>
                <span>04. Local Guide</span>
                <span>05. Weather</span>
                <span>06. Visas</span>
                <span>07. Itinerary</span>
                <span>08. Budget</span>
                <span>09. Validation</span>
                <span>10. Ranking</span>
              </div>
            </div>

            <div className="p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F7F8FA] dark:bg-[#111827]">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0B5FFF] dark:text-[#60A5FA]">
                <Wallet className="w-4 h-4" aria-hidden="true" />
                02. Budget Engine
              </div>
              <h3 className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                Zero double-counting math
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Separates transit hops from attraction fees, isolates accommodation taxes, adds a tier-aware contingency reserve, and recalculates instantly whenever you swap flights, trains, buses, or stays.
              </p>
            </div>

            <div className="p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F7F8FA] dark:bg-[#111827]">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0B5FFF] dark:text-[#60A5FA]">
                <MapPinned className="w-4 h-4" aria-hidden="true" />
                03. Interactive Maps & Routes
              </div>
              <h3 className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                Origin-to-activity clarity
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Filter markers by day, optimize sightseeing order with nearest-neighbor routing to cut travel distance, and export any trip to ICS Calendar or print-ready PDF.
              </p>
            </div>

            <div className="lg:col-span-2 p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F7F8FA] dark:bg-[#111827]">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0B5FFF] dark:text-[#60A5FA]">
                <Globe2 className="w-4 h-4" aria-hidden="true" />
                04. Domestic & International Readiness
              </div>
              <h3 className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                Time zones, currencies, dietary filters, and official visa references
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                Handles overnight rail and flight arrival offsets, vegetarian/vegan/halal restaurant discovery, step-free accessibility notes, emergency helplines, and links directly to official government immigration sources.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-[#F7F8FA] dark:bg-[#0B1120]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>
            <span className="font-display font-semibold text-slate-900 dark:text-slate-100">TripMate AI</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>Simulated fares and schedules are explicitly labeled as Demo Estimates.</span>
          </div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={onExplore} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Explore
            </button>
            <button type="button" onClick={() => onSubmitPrompt(EXAMPLE_PROMPTS[0])} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Try Goa Demo
            </button>
            <button type="button" onClick={() => onSubmitPrompt(EXAMPLE_PROMPTS[1])} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Try Japan Demo
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
