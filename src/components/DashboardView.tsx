import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  CloudRain,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Loader2,
  Plus,
  RefreshCw,
  Route,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AccommodationOption,
  ActivityItem,
  CurrencyCode,
  EntityReview,
  PlanTier,
  TransportMode,
  TransportOption,
  TravelType,
  TripPlan,
} from '../types/travel';
import {
  autoFitBudgetTrip,
  calculateTripBudget,
  convertCurrency,
  formatMoney,
  pickPreferredStayForTier,
} from '../utils/budget';
import { resolveDestinationTheme } from '../utils/destinationTheme';
import { ensureConsistentTrip } from '../utils/enrichment';
import { downloadPrintableReport } from '../utils/printReport';
import {
  buildShareUrl,
  classifyTripScope,
  copyTextWithFallback,
  formatDistance,
  formatDuration,
  formatTravelTypeLabel,
  normalizeTransportLabel,
  optimizeActivityRoute,
} from '../utils/tripUtils';
import { LocalGuideTab, StaysWeatherTab, VisaRulesTab } from './DashboardSubTabs';
import { RailRadarPanel } from './RailRadarPanel';
import { ReviewsPanel } from './ReviewsPanel';
import { TripMap } from './TripMap';
import { TripPrintReport } from './TripPrintReport';

type DashTab = 'overview' | 'transport' | 'itinerary' | 'budget' | 'local' | 'stays' | 'visa';

interface DashboardViewProps {
  authToken?: string | null;
  readOnly?: boolean;
  trip: TripPlan;
  fxRates: Record<CurrencyCode, number>;
  distanceUnit: 'km' | 'mi';
  theme: 'light' | 'dark';
  onUpdateTrip: (next: TripPlan) => void;
  onDuplicateTrip: (id: string) => void;
  onExportIcs: (trip: TripPlan) => void;
  onShareTrip: (trip: TripPlan) => void;
  onOpenSharePreview?: (trip: TripPlan) => void;
  onOpenAssistant?: () => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'error') => void;
  onNewTrip: () => void;
  onUnauthorized?: () => void;
}

const CHART_COLORS = ['#0E7490', '#059669', '#D97706', '#6D28D9', '#9F1239', '#64748B', '#94A3B8'];

export function DashboardView({
  authToken,
  readOnly = false,
  trip,
  fxRates,
  distanceUnit,
  theme,
  onUpdateTrip,
  onDuplicateTrip,
  onExportIcs,
  onShareTrip,
  onOpenSharePreview,
  onOpenAssistant,
  onNotify,
  onNewTrip,
  onUnauthorized,
}: DashboardViewProps) {
  const [tab, setTab] = useState<DashTab>('overview');
  const [mapDay, setMapDay] = useState<number | 'all'>('all');
  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>(trip.currency);
  const [transportFilter, setTransportFilter] = useState<'all' | TransportMode>('all');
  const [transportSort, setTransportSort] = useState<'recommended' | 'price' | 'duration' | 'emissions'>('recommended');
  const [rainyView, setRainyView] = useState(false);
  const [regenDayLoading, setRegenDayLoading] = useState<number | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [newActDay, setNewActDay] = useState<number | null>(null);
  const [newActTitle, setNewActTitle] = useState('');
  const [newActTime, setNewActTime] = useState('15:00');
  const [newActCost, setNewActCost] = useState('0');
  const [versionLabel, setVersionLabel] = useState('');
  const [reviews, setReviews] = useState<EntityReview[]>([]);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [budgetAuditLoading, setBudgetAuditLoading] = useState(false);
  const [budgetAudit, setBudgetAudit] = useState<{
    status: 'ok' | 'fallback';
    provider: 'gemini' | 'deterministic';
    arithmeticMatches: boolean;
    summary: string;
    warnings: string[];
    savingTips: string[];
    missingItems: string[];
  } | null>(null);

  // Single normalized source of truth so KPIs, charts, transport, stays, and report never mismatch
  const liveTrip = useMemo(() => ensureConsistentTrip(trip), [trip]);
  const tripScope = useMemo(
    () => classifyTripScope(liveTrip.origin, liveTrip.destination),
    [liveTrip.origin, liveTrip.destination]
  );
  const destinationTheme = useMemo(() => resolveDestinationTheme(liveTrip.destination), [liveTrip.destination]);
  const shareUrl = useMemo(() => buildShareUrl(liveTrip), [liveTrip.id, liveTrip.shareToken]);
  const routeChain = useMemo(
    () => [liveTrip.origin, ...(liveTrip.intermediateStops || []), liveTrip.destination].join(' → '),
    [liveTrip.origin, liveTrip.intermediateStops, liveTrip.destination]
  );

  useEffect(() => {
    setDisplayCurrency(trip.currency);
  }, [trip.id, trip.currency]);

  useEffect(() => {
    fetch('/api/reviews')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { reviews?: EntityReview[] } | null) => {
        if (data?.reviews) setReviews(data.reviews);
      })
      .catch(() => undefined);
  }, [trip.id]);

  const handleSubmitReview = async (payload: {
    targetType: 'hotel' | 'transport';
    targetId: string;
    targetName: string;
    rating: number;
    travelType: TravelType;
    comment: string;
  }): Promise<boolean> => {
    if (!authToken || readOnly) {
      onNotify('Sign in to post a review.', 'info');
      return false;
    }
    try {
      const reviewHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'TripMate',
      };
      if (authToken && authToken !== 'cookie-session') {
        reviewHeaders.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/reviews', {
        method: 'POST',
        credentials: 'include',
        headers: reviewHeaders,
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return false;
      }
      const data = (await res.json()) as { review?: EntityReview; error?: string };
      if (!res.ok || !data.review) {
        onNotify(data.error || 'Could not save review.', 'error');
        return false;
      }
      setReviews((prev) => [data.review!, ...prev]);
      onNotify(`Review posted for ${payload.targetName}.`, 'success');
      return true;
    } catch {
      onNotify('Could not reach server to save review.', 'error');
      return false;
    }
  };

  const fxConvert = (amount: number) =>
    convertCurrency(amount, trip.currency, displayCurrency, fxRates);

  const selectedTransport = useMemo(
    () => liveTrip.transportOptions.find((t) => t.id === liveTrip.selectedTransportId) || liveTrip.transportOptions[0],
    [liveTrip]
  );

  const selectedStay = useMemo(
    () => liveTrip.accommodationOptions.find((s) => s.id === liveTrip.selectedAccommodationId) || liveTrip.accommodationOptions[0],
    [liveTrip]
  );

  const recalculate = (
    overrides: Partial<Pick<TripPlan, 'selectedTransportId' | 'selectedAccommodationId' | 'tier' | 'itinerary' | 'travelers'>>
  ) => {
    const nextTransportId = overrides.selectedTransportId ?? trip.selectedTransportId;
    const nextStayId = overrides.selectedAccommodationId ?? trip.selectedAccommodationId;
    const nextTier = overrides.tier ?? trip.tier;
    const nextItinerary = overrides.itinerary ?? trip.itinerary;
    const nextTravelers = overrides.travelers ?? trip.travelers;
    const tObj = trip.transportOptions.find((t) => t.id === nextTransportId);
    const sObj = trip.accommodationOptions.find((s) => s.id === nextStayId);

    const budget = calculateTripBudget({
      currency: trip.currency,
      travelers: nextTravelers,
      nights: Math.max(0, trip.daysCount - 1),
      daysCount: trip.daysCount,
      targetBudget: trip.budgetCap,
      tier: nextTier,
      selectedTransport: tObj,
      selectedAccommodation: sObj,
      itinerary: nextItinerary,
      dailyFoodBudgetPerPerson: trip.dailyFoodBudgetPerPerson,
    });

    onUpdateTrip({
      ...trip,
      ...overrides,
      budget,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSelectTransport = (option: TransportOption) => {
    recalculate({ selectedTransportId: option.id });
    onNotify(`Transport updated to ${option.title}. Budget recalculated.`, 'success');
  };

  const handleSelectStay = (stay: AccommodationOption) => {
    recalculate({ selectedAccommodationId: stay.id, tier: stay.tier });
    onNotify(`Stay updated to ${stay.name}. Budget recalculated.`, 'success');
  };

  const handleReplaceStays = (stays: AccommodationOption[]) => {
    const nextStay = stays[0] || null;
    const budget = calculateTripBudget({
      currency: trip.currency,
      travelers: trip.travelers,
      nights: Math.max(0, trip.daysCount - 1),
      daysCount: trip.daysCount,
      targetBudget: trip.budgetCap,
      tier: trip.tier,
      selectedTransport: trip.transportOptions.find((t) => t.id === trip.selectedTransportId) || trip.transportOptions[0],
      selectedAccommodation: nextStay,
      itinerary: trip.itinerary,
      dailyFoodBudgetPerPerson: trip.dailyFoodBudgetPerPerson,
    });
    onUpdateTrip({
      ...trip,
      accommodationOptions: stays,
      selectedAccommodationId: nextStay?.id || '',
      budget,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSwitchTier = (tier: PlanTier) => {
    const rooms = Math.max(1, Math.ceil(trip.travelers / 2));
    const nights = Math.max(1, trip.daysCount - 1);
    const matchingStay = pickPreferredStayForTier(
      trip.accommodationOptions,
      tier,
      trip.currency,
      nights,
      rooms
    );
    const nextStayId = matchingStay ? matchingStay.id : trip.selectedAccommodationId;
    const tObj = trip.transportOptions.find((t) => t.id === trip.selectedTransportId);
    const sObj = trip.accommodationOptions.find((s) => s.id === nextStayId);
    const baseBudget = calculateTripBudget({
      currency: trip.currency,
      travelers: trip.travelers,
      nights: Math.max(0, trip.daysCount - 1),
      daysCount: trip.daysCount,
      targetBudget: trip.budgetCap,
      tier,
      selectedTransport: tObj,
      selectedAccommodation: sObj,
      itinerary: trip.itinerary,
      dailyFoodBudgetPerPerson: trip.dailyFoodBudgetPerPerson,
    });
    const nextTrip: TripPlan = {
      ...trip,
      tier,
      selectedAccommodationId: nextStayId,
      budget: baseBudget,
      updatedAt: new Date().toISOString(),
    };
    const finalTrip = tier === 'budget' ? autoFitBudgetTrip(nextTrip) : nextTrip;
    onUpdateTrip(finalTrip);
    onNotify(
      tier === 'budget' && finalTrip.recommendations?.budgetNote?.includes('Auto-adjusted for Budget tier')
        ? 'Switched to Budget plan and auto-selected lower-cost options to fit your target.'
        : `Switched plan tier to ${tier.charAt(0).toUpperCase() + tier.slice(1)}.`,
      'info'
    );
  };

  const handleOptimizeDay = (dayNumber: number) => {
    const day = trip.itinerary.find((d) => d.dayNumber === dayNumber);
    if (!day) return;
    const { optimized, savedKm } = optimizeActivityRoute(day.activities);
    const nextItinerary = trip.itinerary.map((d) =>
      d.dayNumber === dayNumber ? { ...d, activities: optimized } : d
    );
    recalculate({ itinerary: nextItinerary });
    onNotify(
      savedKm > 0
        ? `Day ${dayNumber} route optimized — saved ${formatDistance(savedKm, distanceUnit)}.`
        : `Day ${dayNumber} stops are already in efficient order.`,
      'success'
    );
  };

  const handleMoveActivity = (dayNumber: number, index: number, delta: -1 | 1) => {
    const nextItinerary = trip.itinerary.map((d) => {
      if (d.dayNumber !== dayNumber) return d;
      const list = [...d.activities];
      const target = index + delta;
      if (target < 0 || target >= list.length) return d;
      const [item] = list.splice(index, 1);
      list.splice(target, 0, item);
      return { ...d, activities: list };
    });
    recalculate({ itinerary: nextItinerary });
  };

  const handleDeleteActivity = (dayNumber: number, actId: string) => {
    const nextItinerary = trip.itinerary.map((d) =>
      d.dayNumber === dayNumber
        ? { ...d, activities: d.activities.filter((a) => a.id !== actId) }
        : d
    );
    recalculate({ itinerary: nextItinerary });
    onNotify('Activity removed and budget recalculated.', 'info');
  };

  const handleAddActivity = (e: FormEvent, dayNumber: number) => {
    e.preventDefault();
    const title = newActTitle.trim();
    if (!title) return;
    const newItem: ActivityItem = {
      id: `custom-${Date.now()}`,
      title,
      startTime: newActTime,
      endTime: `${String(Math.min(23, Number(newActTime.split(':')[0] || 15) + 1)).padStart(2, '0')}:30`,
      durationMinutes: 90,
      category: 'sightseeing',
      neighborhood: trip.destination,
      description: 'Custom stop added to your itinerary.',
      costPerPerson: Math.max(0, Number(newActCost) || 0),
      openingHours: 'Check locally',
      coords: {
        lat: trip.destinationCoords.lat + (Math.random() - 0.5) * 0.02,
        lng: trip.destinationCoords.lng + (Math.random() - 0.5) * 0.02,
      },
    };
    const nextItinerary = trip.itinerary.map((d) =>
      d.dayNumber === dayNumber ? { ...d, activities: [...d.activities, newItem] } : d
    );
    recalculate({ itinerary: nextItinerary });
    setNewActTitle('');
    setNewActCost('0');
    setNewActDay(null);
    onNotify(`Added "${title}" to Day ${dayNumber}.`, 'success');
  };

  const handleRegenerateDay = async (dayNumber: number) => {
    if (readOnly || !authToken) {
      onNotify('Sign in to regenerate itinerary days.', 'info');
      return;
    }
    setRegenDayLoading(dayNumber);
    try {
      const regenHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'TripMate',
      };
      if (authToken && authToken !== 'cookie-session') {
        regenHeaders.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/plan/regenerate-day', {
        method: 'POST',
        credentials: 'include',
        headers: regenHeaders,
        body: JSON.stringify({
          tripId: liveTrip.id,
          dayNumber,
          focus: rainyView ? 'Rainy-Day Indoor Culture' : 'Hidden Gems & Local Food',
        }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Server could not regenerate day.');
      }
      const data = (await res.json()) as { trip: TripPlan };
      onUpdateTrip(data.trip);
      onNotify(`Regenerated Day ${dayNumber} without changing other days.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not regenerate day right now. Try again shortly.',
        'error'
      );
    } finally {
      setRegenDayLoading(null);
    }
  };

  const handleRefreshWeather = async () => {
    setWeatherLoading(true);
    try {
      const res = await fetch(
        `/api/weather?lat=${trip.destinationCoords.lat}&lng=${trip.destinationCoords.lng}&location=${encodeURIComponent(trip.destination)}`
      );
      if (!res.ok) throw new Error('Weather error');
      const wx = await res.json();
      if (wx.days?.length) {
        onUpdateTrip({ ...trip, weather: wx });
        onNotify(`Weather refreshed (${wx.sourceLabel}).`, 'success');
      } else {
        onNotify('Live forecast unavailable; keeping seasonal estimates.', 'info');
      }
    } catch {
      onNotify('Live weather service unreachable; keeping cached forecast.', 'info');
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleSaveSnapshot = () => {
    const label = versionLabel.trim() || `${trip.tier.toUpperCase()} — ${selectedTransport?.mode || 'plan'}`;
    const snap = {
      id: `v-${Date.now()}`,
      label,
      createdAt: new Date().toISOString().slice(0, 10),
      tier: trip.tier,
      selectedTransportId: trip.selectedTransportId,
      selectedAccommodationId: trip.selectedAccommodationId,
      groupTotal: trip.budget.groupTotal,
      currency: trip.currency,
      summary: `${selectedTransport?.title || ''} · ${selectedStay?.name || ''}`,
    };
    onUpdateTrip({ ...trip, versions: [snap, ...trip.versions].slice(0, 8) });
    setVersionLabel('');
    onNotify(`Saved comparison version "${label}".`, 'success');
  };

  const handleOptimizeBudget = () => {
    const budgetTrip: TripPlan = { ...liveTrip, tier: 'budget' };
    const optimized = autoFitBudgetTrip(budgetTrip);
    onUpdateTrip(optimized);
    setBudgetAudit(null);
    if (optimized.budget.isOverBudget) {
      onNotify(
        `Optimized feasible picks (kept ${optimized.daysCount} days & ${optimized.travelers} travelers). Shortfall remains: ${formatMoney(fxConvert(optimized.budget.overBudgetAmount), displayCurrency)}.`,
        'info'
      );
    } else {
      onNotify(
        `Optimized within target budget with ${formatMoney(fxConvert(optimized.budget.remaining), displayCurrency)} left.`,
        'success'
      );
    }
  };

  const handleVerifyBudgetWithGemini = async () => {
    setBudgetAuditLoading(true);
    try {
      const res = await fetch('/api/budget/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip: liveTrip }),
      });
      if (!res.ok) {
        onNotify(`Budget check failed (HTTP ${res.status}).`, 'error');
        return;
      }
      const data = await res.json();
      setBudgetAudit(data);
    } catch {
      onNotify('Network error while checking budget with Gemini.', 'error');
    } finally {
      setBudgetAuditLoading(false);
    }
  };

  const filteredTransport = useMemo(() => {
    const list = liveTrip.transportOptions.filter((t) =>
      transportFilter === 'all' ? true : t.mode === transportFilter
    );
    return [...list].sort((a, b) => {
      if (transportSort === 'price') return a.pricePerPerson - b.pricePerPerson;
      if (transportSort === 'duration') return a.durationMinutes - b.durationMinutes;
      if (transportSort === 'emissions') return (a.emissionsKgPerPerson ?? 9999) - (b.emissionsKgPerPerson ?? 9999);
      return Number(Boolean(b.recommended)) - Number(Boolean(a.recommended));
    });
  }, [liveTrip.transportOptions, transportFilter, transportSort]);

  const alternativeTransport = useMemo(
    () => filteredTransport.filter((t) => t.id !== selectedTransport?.id),
    [filteredTransport, selectedTransport]
  );

  const budgetChartData = liveTrip.budget.items
    .map((i, idx) => ({
      name: i.category.replace('_', ' '),
      value: fxConvert(i.amount),
      label: i.label,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }))
    .filter((d) => d.value > 0);

  const transportChartData = liveTrip.transportOptions.map((t) => ({
    name: normalizeTransportLabel(t.mode),
    price: fxConvert(t.pricePerPerson * 2 * liveTrip.travelers),
    perPerson: fxConvert(t.pricePerPerson * 2),
    hours: Number((t.durationMinutes / 60).toFixed(1)),
    co2: t.emissionsKgPerPerson ?? 0,
  }));

  const cheaperTransport = useMemo(
    () => [...liveTrip.transportOptions].sort((a, b) => a.pricePerPerson - b.pricePerPerson)[0],
    [liveTrip.transportOptions]
  );
  const cheaperStay = useMemo(
    () => [...liveTrip.accommodationOptions].sort((a, b) => a.pricePerNight - b.pricePerNight)[0],
    [liveTrip.accommodationOptions]
  );

  const TABS: Array<{ id: DashTab; label: string }> = [
    { id: 'overview', label: 'Overview & Map' },
    { id: 'transport', label: `Transport (${liveTrip.transportOptions.length})` },
    { id: 'itinerary', label: `Itinerary (${liveTrip.itinerary.length}d)` },
    { id: 'budget', label: 'Budget' },
    { id: 'local', label: 'Local Guide' },
    { id: 'stays', label: 'Stays & Weather' },
    { id: 'visa', label: 'Visa & Rules' },
  ];

  const renderTransportDetails = (opt: TransportOption) => {
    const isFlight = opt.mode === 'flight';
    return (
      <div className="mt-3 space-y-2 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800">
          {opt.boardingPoint && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Boarding / Pickup</p>
              <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">{opt.boardingPoint}</p>
            </div>
          )}
          {opt.dropPoint && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Drop-off / Arrival</p>
              <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">{opt.dropPoint}</p>
            </div>
          )}
          {opt.classOrSeat && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">{isFlight ? 'Cabin Class' : 'Class / Seat / Vehicle'}</p>
              <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">{opt.classOrSeat}</p>
            </div>
          )}
          {opt.baggageAllowance && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Baggage Allowance</p>
              <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">{opt.baggageAllowance}</p>
            </div>
          )}
        </div>

        {opt.amenities && opt.amenities.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {opt.amenities.map((a) => (
              <span key={a} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                {a}
              </span>
            ))}
          </div>
        )}

        {opt.fareBreakdown && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-slate-200">Fare basis:</strong> {opt.fareBreakdown}
          </p>
        )}
        {opt.cancellationPolicy && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-slate-200">Cancellation:</strong> {opt.cancellationPolicy}
          </p>
        )}
        {opt.bookingTip && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            <strong className="text-slate-700 dark:text-slate-300">Tip:</strong> {opt.bookingTip}
          </p>
        )}
        {opt.bestFor && !isFlight && (
          <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            Best for: {opt.bestFor}
          </p>
        )}
        {opt.verificationNote && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
            {opt.verificationNote}
          </p>
        )}
      </div>
    );
  };

  const renderVerificationBadge = (opt: TransportOption) => {
    if (opt.verificationStatus === 'live') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-[10px] font-semibold uppercase tracking-wide">
          <ShieldCheck className="w-3 h-3" />
          LIVE
        </span>
      );
    }
    if (opt.verificationStatus === 'unverified_estimate') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[10px] font-semibold uppercase tracking-wide">
          <AlertTriangle className="w-3 h-3" />
          UNVERIFIED
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wide">
        ESTIMATED
      </span>
    );
  };

  return (
    <>
      <TripPrintReport trip={liveTrip} displayCurrency={displayCurrency} fxRates={fxRates} />

      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-6 sm:py-8 no-print">
        {/* Destination-Adaptive Editorial Banner */}
        <div className="tm-theme-banner rounded-2xl p-5 sm:p-7 text-white mb-6 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/85 font-medium">
                {tripScope.classification} · {routeChain} ·{' '}
                {formatTravelTypeLabel(liveTrip.travelType)} · Theme: {destinationTheme.label}
              </p>
              <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-wide text-white">
                {liveTrip.title}
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-white/90 tabular-nums">
                {liveTrip.startDate} to {liveTrip.endDate} ({liveTrip.daysCount} days) · {liveTrip.travelers} traveler{liveTrip.travelers > 1 ? 's' : ''} · {liveTrip.pace} pace · {destinationTheme.mood}
              </p>
              {liveTrip.intermediateStops && liveTrip.intermediateStops.length > 0 && (
                <p className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-medium text-white">
                  Stops in between: {liveTrip.intermediateStops.join(' → ')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
              <select
                aria-label="Display currency"
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(e.target.value as CurrencyCode)}
                className="px-2.5 py-2 text-xs font-medium rounded-lg border border-white/25 bg-white/15 text-white focus:outline-none focus:ring-2 focus:ring-white/60"
              >
                {(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED', 'VND'] as CurrencyCode[]).map((c) => (
                  <option key={c} value={c} className="text-slate-900">{c}</option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => onUpdateTrip({ ...trip, isFavorite: !trip.isFavorite })}
                aria-label="Toggle favorite"
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                  trip.isFavorite
                    ? 'border-rose-300 bg-rose-600 text-white'
                    : 'border-white/25 bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                <Heart className="w-3.5 h-3.5" fill={trip.isFavorite ? 'currentColor' : 'none'} />
                {trip.isFavorite ? 'Saved' : 'Save'}
              </button>

              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onDuplicateTrip(trip.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-white/25 bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Duplicate
                </button>
              )}

              <button
                type="button"
                onClick={() => onExportIcs(trip)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-white/25 bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" />
                ICS
              </button>

              <button
                type="button"
                onClick={() => {
                  downloadPrintableReport(liveTrip, displayCurrency, fxRates);
                  onNotify('Downloaded printable itinerary HTML (open and click Print / Save as PDF).', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-white/25 bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Report
              </button>

              <button
                type="button"
                onClick={() => {
                  setShareCopied(false);
                  setShareModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share
              </button>
            </div>
          </div>
        </div>

      {/* Dashboard Tab Strip */}
      <div
        role="tablist"
        aria-label="Trip dashboard sections"
        className="mt-4 flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto no-print"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === t.id
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* KPI Strip (all derived from liveTrip.budget for zero mismatch) */}
      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Estimated Total ({liveTrip.travelers} pax)</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {formatMoney(fxConvert(liveTrip.budget.groupTotal), displayCurrency)}
          </p>
          <p className={`mt-1 text-xs font-medium ${liveTrip.budget.isOverBudget ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {liveTrip.budget.isOverBudget
              ? `Over target by ${formatMoney(fxConvert(liveTrip.budget.overBudgetAmount), displayCurrency)}`
              : `Under target (${formatMoney(fxConvert(liveTrip.budget.remaining), displayCurrency)} left)`}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Per Traveler</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {formatMoney(fxConvert(liveTrip.budget.perPersonTotal), displayCurrency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {liveTrip.tier.charAt(0).toUpperCase() + liveTrip.tier.slice(1)} tier · incl. tax & contingency
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Selected Transport</p>
          <p className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-50 truncate">
            {selectedTransport ? normalizeTransportLabel(selectedTransport.mode) : 'None'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {selectedTransport
              ? `${formatMoney(fxConvert(selectedTransport.pricePerPerson * 2 * liveTrip.travelers), displayCurrency)} RT · ${formatDuration(selectedTransport.durationMinutes)}`
              : 'Pick option'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Selected Stay</p>
          <p className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-50 truncate">
            {selectedStay ? selectedStay.name : 'None'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {liveTrip.budget.nights} night{liveTrip.budget.nights === 1 ? '' : 's'} ·{' '}
            {selectedStay ? formatMoney(fxConvert(selectedStay.pricePerNight), displayCurrency) : '—'}/nt
          </p>
        </div>
      </div>

      {/* Tab Content */}
      <div className="mt-6">
        {tab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8">
              <TripMap
                trip={liveTrip}
                selectedDayNumber={mapDay}
                onSelectDay={setMapDay}
                theme={theme}
                distanceUnit={distanceUnit}
              />
            </div>

            <div className="lg:col-span-4 space-y-5">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Supervisor Recommendation
                  </h2>
                  {liveTrip.aiPlannerUsed && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200 text-[10px] font-semibold">
                      <Sparkles className="w-3 h-3" />
                      Gemini AI
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {liveTrip.summary}
                </p>
                {liveTrip.aiPlanningNote && (
                  <p className="mt-2 text-[11px] text-violet-700 dark:text-violet-300">
                    {liveTrip.aiPlanningNote}
                  </p>
                )}
                <p className="mt-3 text-xs font-semibold tm-accent-text">
                  Top pick: {liveTrip.recommendations.topPickReason}
                </p>

                <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  {liveTrip.recommendations.validationChecks.map((check) => (
                    <div key={check.label} className="flex items-start gap-2 text-xs">
                      {check.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{check.label}: </span>
                        <span className="text-slate-600 dark:text-slate-400">{check.detail}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                  Tier Trade-offs
                </h3>
                <div className="space-y-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">Budget</p>
                    <p className="text-slate-600 dark:text-slate-400">{trip.recommendations.budgetNote}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">Balanced</p>
                    <p className="text-slate-600 dark:text-slate-400">{trip.recommendations.balancedNote}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">Luxury</p>
                    <p className="text-slate-600 dark:text-slate-400">{trip.recommendations.luxuryNote}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'transport' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setTransportFilter('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    transportFilter === 'all' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  All Modes
                </button>
                {Array.from(new Set(trip.transportOptions.map((t) => t.mode))).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTransportFilter(mode)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      transportFilter === mode ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {normalizeTransportLabel(mode)}
                  </button>
                ))}
              </div>

              <select
                aria-label="Sort transport options"
                value={transportSort}
                onChange={(e) => setTransportSort(e.target.value as typeof transportSort)}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              >
                <option value="recommended">Sort: Recommended</option>
                <option value="price">Sort: Lowest Price</option>
                <option value="duration">Sort: Fastest Duration</option>
                <option value="emissions">Sort: Lowest Emissions</option>
              </select>
            </div>

            {/* A. Your Selected Transport (pinned at top with exact budget calculation) */}
            {selectedTransport && (
              <section>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.12em] font-semibold text-emerald-700 dark:text-emerald-400">
                      Included in Your Budget Calculation
                    </p>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50">
                      Your Selected Transport
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatMoney(fxConvert(selectedTransport.pricePerPerson), displayCurrency)} × {liveTrip.travelers} pax × 2 ways ={' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {formatMoney(fxConvert(selectedTransport.pricePerPerson * 2 * liveTrip.travelers), displayCurrency)}
                    </strong>
                  </span>
                </div>

                <div className="p-5 sm:p-6 rounded-2xl border-2 border-emerald-500/60 dark:border-emerald-500/50 bg-white dark:bg-[#111827] shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">Selected</span> · {normalizeTransportLabel(selectedTransport.mode)} · {selectedTransport.provider}
                          {selectedTransport.serviceNumber ? ` · ${selectedTransport.serviceNumber}` : ''}
                        </p>
                        {renderVerificationBadge(selectedTransport)}
                      </div>
                      <h3 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                        {selectedTransport.title}
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                        {formatMoney(fxConvert(selectedTransport.pricePerPerson * 2 * liveTrip.travelers), displayCurrency)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        round-trip group est. ({formatMoney(fxConvert(selectedTransport.pricePerPerson), displayCurrency)}/leg/pax)
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-3 text-xs border-y border-slate-100 dark:border-slate-800 py-3">
                    <div>
                      <p className="text-slate-400">Depart</p>
                      <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">{selectedTransport.departureTime}</p>
                      <p className="text-[11px] text-slate-500">{selectedTransport.departureTimezone}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Arrive</p>
                      <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">{selectedTransport.arrivalTime}</p>
                      <p className="text-[11px] text-slate-500">{selectedTransport.arrivalTimezone}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Journey Stats</p>
                      <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatDuration(selectedTransport.durationMinutes)} · {formatDistance(selectedTransport.distanceKm, distanceUnit)}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {selectedTransport.transfers} transfer{selectedTransport.transfers === 1 ? '' : 's'} · {selectedTransport.emissionsKgPerPerson ?? '—'} kg CO₂/pax
                      </p>
                    </div>
                  </div>

                  {selectedTransport.segments && selectedTransport.segments.length > 0 && (
                    <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">Leg-by-Leg Sequence:</p>
                      {selectedTransport.segments.map((seg, idx) => (
                        <p key={idx}>
                          {idx + 1}. {normalizeTransportLabel(seg.mode)}: {seg.from} → {seg.to} ({formatDuration(seg.durationMinutes)})
                        </p>
                      ))}
                    </div>
                  )}

                  {renderTransportDetails(selectedTransport)}

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">{selectedTransport.availabilityNote}</span>
                    <a
                      href={selectedTransport.bookingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Verify with Provider
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </section>
            )}

            {/* B. Recommended Alternatives (below selection with exact group cost deltas) */}
            <section className="space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                  Recommended Alternative Transport Options
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Detailed station, seat/berth, baggage, amenity, and cancellation info for every mode — click switch to recalculate your entire trip budget.
                </p>
              </div>

              {alternativeTransport.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 text-xs text-slate-600 dark:text-slate-400">
                  No other feasible transport alternatives are available on this route. See unavailable modes below for details.
                </div>
              ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {alternativeTransport.map((opt) => {
                  const groupRoundTrip = opt.pricePerPerson * 2 * liveTrip.travelers;
                  const selectedRoundTrip = (selectedTransport?.pricePerPerson || 0) * 2 * liveTrip.travelers;
                  const delta = groupRoundTrip - selectedRoundTrip;
                  return (
                    <div
                      key={opt.id}
                      className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {normalizeTransportLabel(opt.mode)} · {opt.provider}
                                {opt.serviceNumber ? ` · ${opt.serviceNumber}` : ''}
                              </p>
                              {renderVerificationBadge(opt)}
                            </div>
                            <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-50">
                              {opt.title}
                            </h3>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-50">
                              {formatMoney(fxConvert(groupRoundTrip), displayCurrency)}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              RT group ({formatMoney(fxConvert(opt.pricePerPerson), displayCurrency)}/leg)
                            </p>
                            {delta !== 0 && (
                              <span
                                className={`mt-1 inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded tabular-nums ${
                                  delta < 0
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {delta < 0
                                  ? `Saves ${formatMoney(fxConvert(Math.abs(delta)), displayCurrency)}`
                                  : `+${formatMoney(fxConvert(delta), displayCurrency)}`}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 grid grid-cols-3 gap-3 text-xs border-y border-slate-100 dark:border-slate-800 py-3">
                          <div>
                            <p className="text-slate-400">Depart</p>
                            <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">{opt.departureTime}</p>
                            <p className="text-[11px] text-slate-500">{opt.departureTimezone}</p>
                          </div>
                          <div>
                            <p className="text-slate-400">Arrive</p>
                            <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">{opt.arrivalTime}</p>
                            <p className="text-[11px] text-slate-500">{opt.arrivalTimezone}</p>
                          </div>
                          <div>
                            <p className="text-slate-400">Metrics</p>
                            <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatDuration(opt.durationMinutes)} · {formatDistance(opt.distanceKm, distanceUnit)}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {opt.transfers} transfer{opt.transfers === 1 ? '' : 's'} · {opt.emissionsKgPerPerson ?? '—'} kg CO₂
                            </p>
                          </div>
                        </div>

                        {opt.segments && opt.segments.length > 0 && (
                          <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                            <p className="font-semibold text-slate-800 dark:text-slate-200">Multimodal Legs:</p>
                            {opt.segments.map((seg, idx) => (
                              <p key={idx}>
                                {idx + 1}. {normalizeTransportLabel(seg.mode)}: {seg.from} → {seg.to} ({formatDuration(seg.durationMinutes)})
                              </p>
                            ))}
                          </div>
                        )}

                        {renderTransportDetails(opt)}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSelectTransport(opt)}
                          className="flex-1 py-2 text-xs font-semibold rounded-lg bg-[#0B5FFF] hover:bg-[#0847C7] text-white cursor-pointer transition-colors"
                        >
                          Switch & Recalculate Budget
                        </button>
                        <a
                          href={opt.bookingUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Provider
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </section>

            {/* B2. Live Indian National Rail Lookup via RailRadar */}
            <RailRadarPanel trip={liveTrip} />

            {/* C. Unavailable Modes (explicitly disabled with verified reasons) */}
            {(liveTrip.unavailableTransportModes || []).length > 0 && (
              <section className="space-y-3" aria-label="Unavailable transport modes">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-700 dark:text-slate-200">
                    Unavailable on This Route ({liveTrip.unavailableTransportModes!.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    These transport modes were checked and excluded because no continuous or practical corridor exists between {liveTrip.origin} and {liveTrip.destination}.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {liveTrip.unavailableTransportModes!.map((u) => (
                    <div
                      key={u.mode}
                      aria-disabled="true"
                      className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-900/60 opacity-85 select-none"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                            {normalizeTransportLabel(u.mode)}
                          </p>
                          <h3 className="mt-0.5 font-display text-sm font-bold text-slate-600 dark:text-slate-300 line-through decoration-slate-400/70">
                            {u.title}
                          </h3>
                        </div>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold shrink-0">
                          <Ban className="w-3 h-3" />
                          Unavailable
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {u.reason}
                      </p>
                      {u.checkedBy.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {u.checkedBy.map((src) => (
                            <span
                              key={src}
                              className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-500 dark:text-slate-400"
                            >
                              Checked: {src}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Transport Comparison Chart */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
                Round-Trip Group Cost Comparison ({displayCurrency} for {liveTrip.travelers} pax)
              </h3>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={260}>
                  <BarChart data={transportChartData}>
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: theme === 'dark' ? '#94a3b8' : '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: theme === 'dark' ? '#94a3b8' : '#475569' }} />
                    <Tooltip
                      formatter={(val) => [formatMoney(Number(val), displayCurrency), 'Round-trip group est.']}
                      contentStyle={{
                        backgroundColor: theme === 'dark' ? '#0f172a' : '#ffffff',
                        borderColor: theme === 'dark' ? '#334155' : '#e2e8f0',
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="price" fill={destinationTheme.accent} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Transport Reviews */}
            <ReviewsPanel
              title="Transport & Route Reviews"
              targetType="transport"
              options={trip.transportOptions.map((t) => ({ id: t.id, name: t.title }))}
              reviews={reviews}
              readOnly={readOnly}
              defaultTravelType={trip.travelType || 'friends'}
              onSubmitReview={handleSubmitReview}
            />
          </div>
        )}

        {tab === 'itinerary' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Edit activities, reorder stops, optimize daily travel distance, or regenerate any single day.
              </p>
              <button
                type="button"
                onClick={() => setRainyView((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                  rainyView
                    ? 'bg-sky-600 border-sky-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200'
                }`}
              >
                <CloudRain className="w-3.5 h-3.5" />
                {rainyView ? 'Showing Rainy-Day Alternatives' : 'Show Rainy-Day Alternatives'}
              </button>
            </div>

            {trip.itinerary.map((day) => (
              <section
                key={day.dayNumber}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Day {day.dayNumber} · {day.date} · {day.theme}
                      {day.tempMaxC !== undefined ? ` · ${day.tempMaxC}°/${day.tempMinC}°C · Rain ${day.rainProbability ?? 0}%` : ''}
                    </p>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                      {day.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => handleOptimizeDay(day.dayNumber)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Route className="w-3.5 h-3.5" />
                      Optimize Route
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRegenerateDay(day.dayNumber)}
                      disabled={regenDayLoading === day.dayNumber}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${regenDayLoading === day.dayNumber ? 'animate-spin' : ''}`} />
                      Regenerate Day
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewActDay(newActDay === day.dayNumber ? null : day.dayNumber)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B5FFF] text-white cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Stop
                    </button>
                  </div>
                </div>

                {newActDay === day.dayNumber && (
                  <form
                    onSubmit={(e) => handleAddActivity(e, day.dayNumber)}
                    className="px-5 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2"
                  >
                    <input
                      type="text"
                      required
                      value={newActTitle}
                      onChange={(e) => setNewActTitle(e.target.value)}
                      placeholder="Activity title (e.g., Sunset Cafe)"
                      className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="time"
                      value={newActTime}
                      onChange={(e) => setNewActTime(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="number"
                      min={0}
                      value={newActCost}
                      onChange={(e) => setNewActCost(e.target.value)}
                      placeholder={`Cost (${trip.currency})`}
                      className="w-28 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 tabular-nums"
                    />
                    <button type="submit" className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer">
                      Save Stop
                    </button>
                  </form>
                )}

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {day.activities.map((act, idx) => (
                    <div key={act.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex gap-4 min-w-0">
                        <div className="w-20 shrink-0 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 pt-0.5">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{act.startTime}</p>
                          <p>{act.endTime}</p>
                        </div>
                        <div className="min-w-0">
                          <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {act.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {act.category} · {act.neighborhood} · {act.openingHours}
                            {act.dietaryTags?.length ? ` · ${act.dietaryTags.join(', ')}` : ''}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                            {act.description}
                          </p>
                          {rainyView && act.rainyDayAlternative && (
                            <p className="mt-2 text-xs font-medium text-sky-700 dark:text-sky-400">
                              Rainy-day backup: {act.rainyDayAlternative}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 self-end sm:self-start">
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {act.costPerPerson > 0 ? formatMoney(fxConvert(act.costPerPerson), displayCurrency) : 'Free'}
                        </span>
                        <div className="flex items-center gap-1 no-print">
                          <button
                            type="button"
                            onClick={() => handleMoveActivity(day.dayNumber, idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Move ${act.title} up`}
                            className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveActivity(day.dayNumber, idx, 1)}
                            disabled={idx === day.activities.length - 1}
                            aria-label={`Move ${act.title} down`}
                            className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteActivity(day.dayNumber, act.id)}
                            aria-label={`Delete ${act.title}`}
                            className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {tab === 'budget' && (
          <div className="space-y-6">
            {liveTrip.budget.isOverBudget && (
              <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-xl p-5">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-red-800 dark:text-red-200">
                      Plan exceeds target budget by {formatMoney(fxConvert(liveTrip.budget.overBudgetAmount), displayCurrency)}
                    </h3>
                    <ul className="mt-2 space-y-1 text-xs text-red-700 dark:text-red-300">
                      {liveTrip.budget.alternatives.map((alt) => (
                        <li key={alt}>· {alt}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                  {(['budget', 'balanced', 'luxury'] as PlanTier[]).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => handleSwitchTier(tier)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer capitalize ${
                        liveTrip.tier === tier ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tier} Plan
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleOptimizeBudget}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Optimize for Target Budget
                </button>
                <button
                  type="button"
                  onClick={handleVerifyBudgetWithGemini}
                  disabled={budgetAuditLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#0B5FFF]/30 bg-[#0B5FFF]/10 text-[#0B5FFF] dark:text-[#60A5FA] hover:bg-[#0B5FFF]/15 disabled:opacity-60 cursor-pointer"
                >
                  {budgetAuditLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                  {budgetAuditLoading ? 'Checking…' : 'Verify Budget with Gemini'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={versionLabel}
                  onChange={(e) => setVersionLabel(e.target.value)}
                  placeholder="Version name..."
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleSaveSnapshot}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  Save Snapshot
                </button>
              </div>
            </div>

            {budgetAudit && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-display font-bold text-slate-900 dark:text-slate-100">
                    {budgetAudit.provider === 'gemini' ? 'Gemini Budget Audit' : 'Deterministic Budget Check'}
                  </p>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      budgetAudit.arithmeticMatches
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {budgetAudit.arithmeticMatches ? 'Arithmetic Verified' : 'Check Mismatch'}
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-300">{budgetAudit.summary}</p>
                {budgetAudit.warnings.length > 0 && (
                  <ul className="space-y-1 text-amber-800 dark:text-amber-300">
                    {budgetAudit.warnings.map((w, i) => (
                      <li key={i}>• Warning: {w}</li>
                    ))}
                  </ul>
                )}
                {budgetAudit.missingItems.length > 0 && (
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                    {budgetAudit.missingItems.map((m, i) => (
                      <li key={i}>• Not included: {m}</li>
                    ))}
                  </ul>
                )}
                {budgetAudit.savingTips.length > 0 && (
                  <ul className="space-y-1 text-emerald-800 dark:text-emerald-300">
                    {budgetAudit.savingTips.map((t, i) => (
                      <li key={i}>• {t}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
                  Expense Breakdown ({displayCurrency})
                </h3>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={260}>
                    <PieChart>
                      <Pie data={budgetChartData} dataKey="value" nameKey="name" innerRadius={58} outerRadius={96} paddingAngle={2}>
                        {budgetChartData.map((entry, i) => (
                          <Cell key={i} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val) => formatMoney(Number(val), displayCurrency)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  {budgetChartData.map((entry) => (
                    <div key={entry.label} className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-600 dark:text-slate-300 capitalize">
                        <span className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5" style={{ background: entry.color }} />
                        {entry.name}
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatMoney(entry.value, displayCurrency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Selected Choices Breakdown (Zero Double-Counting)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Calculated strictly from your active transport, stay, travelers, and daily itinerary stops.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-6 font-medium">Item</th>
                        <th className="py-3 px-4 font-medium">Unit Price × Qty = Line Total</th>
                        <th className="py-3 px-4 font-medium text-right">Per Person</th>
                        <th className="py-3 px-6 font-medium text-right">Group Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {liveTrip.budget.items
                        .filter((item) => item.category !== 'taxes_fees' && item.category !== 'contingency')
                        .map((item) => (
                          <tr key={item.id}>
                            <td className="py-3 px-6">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</p>
                                {item.verificationBadge && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                      item.verificationBadge === 'Indicative Rate (Est. Tax)'
                                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                        : item.verificationBadge === 'Verified (Exact Taxes)' ||
                                          item.verificationBadge === 'Google Places Verified'
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                                        : 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800/70'
                                    }`}
                                  >
                                    <ShieldCheck className="w-3 h-3" />
                                    {item.verificationBadge}
                                  </span>
                                )}
                              </div>
                              {item.providerUrl && (
                                <a
                                  href={item.providerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5FFF] dark:text-[#60A5FA] hover:underline"
                                >
                                  {item.verificationBadge === 'Google Places Verified' ||
                                  item.verificationBadge === 'Indicative Rate (Est. Tax)'
                                    ? 'Verify Rates & Photos on Google Maps'
                                    : 'Verify on Booking Site'}
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                {item.formula || item.note}
                              </p>
                              {item.note && item.formula && item.note !== item.formula && (
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{item.note}</p>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatMoney(fxConvert(item.perPersonAmount), displayCurrency)}
                            </td>
                            <td className="py-3 px-6 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatMoney(fxConvert(item.amount), displayCurrency)}
                            </td>
                          </tr>
                        ))}
                      <tr className="bg-slate-50/80 dark:bg-slate-900/40 font-semibold">
                        <td className="py-2.5 px-6 text-slate-800 dark:text-slate-200">Base Subtotal</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Transport + Stay + Meals + Activities + Local Transfers
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {formatMoney(fxConvert(liveTrip.budget.subtotal / Math.max(1, liveTrip.travelers)), displayCurrency)}
                        </td>
                        <td className="py-2.5 px-6 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(fxConvert(liveTrip.budget.subtotal), displayCurrency)}
                        </td>
                      </tr>
                      {liveTrip.budget.items
                        .filter((item) => item.category === 'taxes_fees' || item.category === 'contingency')
                        .map((item) => (
                          <tr key={item.id} className="bg-slate-50/50 dark:bg-slate-900/25">
                            <td className="py-2.5 px-6 font-medium text-slate-700 dark:text-slate-300">
                              + {item.label}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {item.formula || item.note}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {formatMoney(fxConvert(item.perPersonAmount), displayCurrency)}
                            </td>
                            <td className="py-2.5 px-6 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {formatMoney(fxConvert(item.amount), displayCurrency)}
                            </td>
                          </tr>
                        ))}
                      <tr className="bg-slate-100 dark:bg-slate-900/70 font-bold">
                        <td className="py-3.5 px-6 text-slate-900 dark:text-white">Total Estimated Cost</td>
                        <td className="py-3.5 px-4 font-mono text-[11px] font-normal text-slate-600 dark:text-slate-400">
                          Base Subtotal + Taxes (once) + Contingency (once)
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatMoney(fxConvert(liveTrip.budget.perPersonTotal), displayCurrency)}
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatMoney(fxConvert(liveTrip.budget.groupTotal), displayCurrency)}
                        </td>
                      </tr>
                      <tr className="bg-white dark:bg-[#111827] border-t border-slate-200 dark:border-slate-800">
                        <td className="py-2.5 px-6 font-semibold text-slate-700 dark:text-slate-300">
                          Target Budget vs Final Cost
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Target {formatMoney(fxConvert(liveTrip.budget.targetBudget), displayCurrency)}
                          {' · '}
                          {liveTrip.budget.isOverBudget ? 'Shortfall' : 'Remaining'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatMoney(fxConvert(liveTrip.budget.targetBudget / Math.max(1, liveTrip.travelers)), displayCurrency)}/pax
                        </td>
                        <td
                          className={`py-2.5 px-6 text-right font-mono font-bold tabular-nums ${
                            liveTrip.budget.isOverBudget
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {liveTrip.budget.isOverBudget
                            ? `-${formatMoney(fxConvert(liveTrip.budget.overBudgetAmount), displayCurrency)}`
                            : `+${formatMoney(fxConvert(liveTrip.budget.remaining), displayCurrency)}`}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Recommended Swaps Below Budget Table */}
            {(cheaperTransport && selectedTransport && cheaperTransport.id !== selectedTransport.id) ||
            (cheaperStay && selectedStay && cheaperStay.id !== selectedStay.id) ? (
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Recommended Adjustments to Save Budget
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Optional lower-cost alternatives compared against your active selection above.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {cheaperTransport && selectedTransport && cheaperTransport.id !== selectedTransport.id && (
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{cheaperTransport.title}</p>
                        <p className="text-emerald-700 dark:text-emerald-400 font-medium mt-0.5 tabular-nums">
                          Save ~{formatMoney(
                            Math.max(
                              0,
                              (convertCurrency(selectedTransport.pricePerPerson, selectedTransport.currency || liveTrip.currency, displayCurrency, fxRates) -
                                convertCurrency(cheaperTransport.pricePerPerson, cheaperTransport.currency || liveTrip.currency, displayCurrency, fxRates)) *
                                2 *
                                liveTrip.travelers
                            ),
                            displayCurrency
                          )} on round-trip transport
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectTransport(cheaperTransport)}
                        className="px-3 py-1.5 font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer shrink-0"
                      >
                        Swap
                      </button>
                    </div>
                  )}
                  {cheaperStay && selectedStay && cheaperStay.id !== selectedStay.id && (
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{cheaperStay.name}</p>
                        <p className="text-emerald-700 dark:text-emerald-400 font-medium mt-0.5 tabular-nums">
                          Save ~{formatMoney(fxConvert((selectedStay.pricePerNight - cheaperStay.pricePerNight) * Math.ceil(liveTrip.travelers / 2) * liveTrip.budget.nights), displayCurrency)} before tax
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectStay(cheaperStay)}
                        className="px-3 py-1.5 font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer shrink-0"
                      >
                        Swap
                      </button>
                    </div>
                  )}
                </div>
              </section>
            ) : null}

            {/* Saved Trip Versions Comparison */}
            {liveTrip.versions.length > 0 && (
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                  Version Comparison ({liveTrip.versions.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {liveTrip.versions.map((v) => (
                    <div key={v.id} className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-xs">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{v.label}</p>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5 capitalize">{v.tier} · {v.createdAt}</p>
                      <p className="font-mono font-bold tabular-nums text-slate-900 dark:text-white mt-2">
                        {formatMoney(convertCurrency(v.groupTotal, v.currency, displayCurrency, fxRates), displayCurrency)}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">{v.summary}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'local' && (
          <LocalGuideTab trip={liveTrip} displayCurrency={displayCurrency} fxConvert={fxConvert} />
        )}

        {tab === 'stays' && (
          <StaysWeatherTab
            trip={liveTrip}
            displayCurrency={displayCurrency}
            fxConvert={fxConvert}
            fxRates={fxRates}
            onSelectStay={handleSelectStay}
            onReplaceStays={handleReplaceStays}
            onRefreshWeather={handleRefreshWeather}
            weatherLoading={weatherLoading}
            reviews={reviews}
            readOnly={readOnly}
            onNotify={onNotify}
            onSubmitReview={handleSubmitReview}
          />
        )}

        {tab === 'visa' && <VisaRulesTab trip={liveTrip} />}
      </div>

      {/* Quick switch footer for demo storytelling */}
      <div className="mt-10 pt-5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>All estimates verified against double-counting rules. Confirm carrier availability prior to purchase.</span>
        <button type="button" onClick={onNewTrip} className="font-semibold tm-accent-text hover:underline cursor-pointer">
          Plan another trip
        </button>
      </div>
    </div>

    {/* In-App Share Modal (prevents preview proxy 403 errors) */}
    {shareModalOpen && (
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 no-print"
        role="dialog"
        aria-modal="true"
        aria-label="Share trip itinerary"
      >
        <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-slate-50">
                Share Read-Only Itinerary
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Copy the link below or open an instant in-app read-only preview (no 403 errors).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShareModalOpen(false)}
              aria-label="Close share dialog"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              onClick={(e) => (e.currentTarget as HTMLInputElement).select()}
              aria-label="Shareable itinerary link"
              className="flex-1 min-w-0 bg-transparent text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none"
            />
            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextWithFallback(shareUrl);
                if (ok) {
                  setShareCopied(true);
                  onNotify('Share link copied to clipboard.', 'success');
                  window.setTimeout(() => setShareCopied(false), 2600);
                } else {
                  onShareTrip(liveTrip);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer shrink-0 transition-colors ${
                shareCopied ? 'bg-emerald-600 text-white' : 'tm-accent-bg'
              }`}
            >
              {shareCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {shareCopied ? 'Copied!' : 'Copy Link'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                downloadPrintableReport(trip, displayCurrency, fxRates);
                onNotify('Downloaded offline printable HTML report.', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Shareable Report
            </button>

            {onOpenSharePreview && (
              <button
                type="button"
                onClick={() => {
                  setShareModalOpen(false);
                  onOpenSharePreview(trip);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer"
              >
                Open Read-Only Preview
              </button>
            )}
          </div>
        </div>
      </div>
    )}

    {/* Floating Purple TripMate AI Assistant Shortcut */}
    {!readOnly && onOpenAssistant && (
      <button
        type="button"
        onClick={onOpenAssistant}
        aria-label="Open TripMate AI Assistant"
        className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-[#5B21B6] to-[#7C3AED] hover:opacity-95 text-white text-xs font-semibold shadow-lg cursor-pointer no-print"
      >
        <Bot className="w-4 h-4" />
        <span className="hidden sm:inline">TripMate AI Assistant</span>
      </button>
    )}
    </>
  );
}
