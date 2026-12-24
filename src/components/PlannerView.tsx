import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Loader2,
  MapPin,
  Plus,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AgentRunStep,
  ChatMessage,
  CurrencyCode,
  ParsedTripIntent,
  PlanTier,
  TransportMode,
  TravelPace,
  TravelType,
  TripPlan,
  UserPreferences,
} from '../types/travel';
import {
  normalizeTransportLabel,
  parseNaturalLanguageIntent,
  TRAVEL_TYPE_OPTIONS,
} from '../utils/tripUtils';

interface PlannerViewProps {
  authToken: string;
  initialPrompt: string;
  preferences: UserPreferences;
  activeTrip: TripPlan | null;
  onTripGenerated: (trip: TripPlan) => void;
  onDestinationPreview?: (destination: string) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'error') => void;
  onUnauthorized: () => void;
}

const DEFAULT_AGENT_STEPS: AgentRunStep[] = [
  { id: 'a1', agentName: 'Trip Understanding Agent', role: 'Intent & missing fields', status: 'pending', message: 'Ready to analyze request' },
  { id: 'a2', agentName: 'Transport Agent', role: '15+ transport modes', status: 'pending', message: 'Awaiting launch' },
  { id: 'a3', agentName: 'Accommodation Agent', role: 'Stay tiers & taxes', status: 'pending', message: 'Awaiting launch' },
  { id: 'a4', agentName: 'Local Intelligence Agent', role: 'Food, safety & passes', status: 'pending', message: 'Awaiting launch' },
  { id: 'a5', agentName: 'Weather Agent', role: 'Open-Meteo forecast', status: 'pending', message: 'Awaiting launch' },
  { id: 'a6', agentName: 'International Travel Agent', role: 'Visas & entry links', status: 'pending', message: 'Awaiting launch' },
  { id: 'a7', agentName: 'Itinerary Agent', role: 'Daily schedules', status: 'pending', message: 'Awaiting launch' },
  { id: 'a8', agentName: 'Budget Agent', role: 'Zero double-counting', status: 'pending', message: 'Awaiting launch' },
  { id: 'a9', agentName: 'Validation Agent', role: 'Conflicts & limits', status: 'pending', message: 'Awaiting launch' },
  { id: 'a10', agentName: 'Recommendation Agent', role: 'Trade-off ranking', status: 'pending', message: 'Awaiting launch' },
];

const SELECTABLE_MODES: TransportMode[] = [
  'flight',
  'train',
  'bus',
  'metro',
  'ferry',
  'personal_vehicle',
  'rental_car',
  'motorcycle_scooter',
  'multimodal',
];

const DIETARY_CHOICES = ['Vegetarian', 'Vegan', 'Halal', 'Gluten-free'];

export function PlannerView({
  authToken,
  initialPrompt,
  preferences,
  activeTrip,
  onTripGenerated,
  onDestinationPreview,
  onNotify,
  onUnauthorized,
}: PlannerViewProps) {
  const [prompt, setPrompt] = useState(
    initialPrompt || 'Plan a 5-day trip from Bangalore to Goa under ₹15,000.'
  );
  const [parsed, setParsed] = useState<ParsedTripIntent>(() =>
    parseNaturalLanguageIntent(
      initialPrompt || 'Plan a 5-day trip from Bangalore to Goa under ₹15,000.',
      {
        origin: preferences.defaultOrigin,
        currency: preferences.preferredCurrency,
        passportNationality: preferences.passportNationality,
      }
    )
  );
  const [origin, setOrigin] = useState(parsed.origin);
  const [destination, setDestination] = useState(parsed.destination);
  const [intermediateStops, setIntermediateStops] = useState<string[]>(parsed.intermediateStops || []);
  const [stopInput, setStopInput] = useState('');
  const [startDate, setStartDate] = useState(parsed.startDate);
  const [daysCount, setDaysCount] = useState(parsed.daysCount);
  const [daysInput, setDaysInput] = useState(String(parsed.daysCount));
  const [travelers, setTravelers] = useState(parsed.travelers);
  const [travelersInput, setTravelersInput] = useState(String(parsed.travelers));
  const [budgetCap, setBudgetCap] = useState(parsed.budgetCap);
  const [budgetInput, setBudgetInput] = useState(String(parsed.budgetCap));
  const [currency, setCurrency] = useState<CurrencyCode>(parsed.currency);
  const [tier, setTier] = useState<PlanTier>(parsed.tier);
  const [pace, setPace] = useState<TravelPace>(parsed.pace);
  const [travelType, setTravelType] = useState<TravelType>(parsed.travelType || 'friends');
  const [dietary, setDietary] = useState<string[]>(parsed.dietaryPreferences);
  const [accessibility, setAccessibility] = useState(parsed.accessibilityNeeds || preferences.accessibility);
  const [passportNationality, setPassportNationality] = useState(preferences.passportNationality);
  const [selectedModes, setSelectedModes] = useState<TransportMode[]>(
    parsed.transportPreferences.length ? parsed.transportPreferences : ['flight', 'train', 'bus']
  );
  const [dataMode, setDataMode] = useState<'demo' | 'live_hybrid'>(
    preferences.preferLiveApis ? 'live_hybrid' : 'demo'
  );
  const [geminiActive, setGeminiActive] = useState<boolean>(false);

  const [agentSteps, setAgentSteps] = useState<AgentRunStep[]>(DEFAULT_AGENT_STEPS);
  const [isPlanning, setIsPlanning] = useState(false);
  const [planError, setPlanError] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome-1',
      role: 'assistant',
      content:
        'Describe your trip in plain language. I will extract origin, destination, budget, dates, and preferences, ask about anything missing, and coordinate all 10 planning agents.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      followUpSuggestions: [
        'Plan a 5-day trip from Bangalore to Goa under ₹15,000.',
        'Compare buses, trains and flights from Mumbai to Delhi.',
        'Plan a 10-day international trip from India to Japan for two people.',
      ],
    },
  ]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Sync when arriving from landing page with a new prompt
  useEffect(() => {
    if (!initialPrompt) return;
    setPrompt(initialPrompt);
    applyPromptParse(initialPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  useEffect(() => {
    onDestinationPreview?.(destination);
  }, [destination, onDestinationPreview]);

  useEffect(() => {
    if (messages.length > 1) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages]);

  // Check whether Gemini AI Travel Planner is configured on the server
  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { liveGeminiConfigured?: boolean } | null) => {
        if (data?.liveGeminiConfigured) {
          setGeminiActive(true);
          setDataMode('live_hybrid');
        }
      })
      .catch(() => undefined);
  }, []);

  const addIntermediateStop = (value: string) => {
    const cleaned = value.trim();
    if (!cleaned) return;
    if (cleaned.toLowerCase() === origin.toLowerCase() || cleaned.toLowerCase() === destination.toLowerCase()) {
      return;
    }
    setIntermediateStops((prev) => {
      if (prev.length >= 4 || prev.some((s) => s.toLowerCase() === cleaned.toLowerCase())) return prev;
      return [...prev, cleaned];
    });
    setStopInput('');
  };

  const removeIntermediateStop = (name: string) => {
    setIntermediateStops((prev) => prev.filter((s) => s !== name));
  };

  const suggestedStops = (() => {
    const pair = `${origin} ${destination}`.toLowerCase();
    if (pair.includes('bangalore') && pair.includes('goa')) return ['Hampi', 'Gokarna', 'Hubli'];
    if (pair.includes('mumbai') && pair.includes('delhi')) return ['Pune', 'Udaipur', 'Jaipur'];
    if (pair.includes('mumbai') && pair.includes('goa')) return ['Lonavala', 'Pune', 'Kolhapur'];
    if (pair.includes('delhi') && pair.includes('jaipur')) return ['Agra', 'Ajmer'];
    if (pair.includes('bangalore') && pair.includes('coorg')) return ['Mysuru'];
    if (pair.includes('paris') && pair.includes('rome')) return ['Lyon', 'Milan', 'Florence'];
    if (pair.includes('tokyo') && pair.includes('osaka')) return ['Hakone', 'Kyoto'];
    return ['Mysuru', 'Pune', 'Hampi'];
  })().filter((s) => !intermediateStops.some((x) => x.toLowerCase() === s.toLowerCase()));

  const applyPromptParse = (text: string) => {
    const next = parseNaturalLanguageIntent(text, {
      origin: preferences.defaultOrigin,
      currency: preferences.preferredCurrency,
      passportNationality: preferences.passportNationality,
    });
    setParsed(next);
    setOrigin(next.origin);
    setDestination(next.destination);
    if (next.intermediateStops && next.intermediateStops.length > 0) {
      setIntermediateStops(next.intermediateStops);
    }
    setStartDate(next.startDate);
    setDaysCount(next.daysCount);
    setDaysInput(String(next.daysCount));
    setTravelers(next.travelers);
    setTravelersInput(String(next.travelers));
    setBudgetCap(next.budgetCap);
    setBudgetInput(String(next.budgetCap));
    setCurrency(next.currency);
    setTier(next.tier);
    setPace(next.pace);
    if (next.travelType) setTravelType(next.travelType);
    if (next.dietaryPreferences.length) setDietary(next.dietaryPreferences);
    if (next.accessibilityNeeds) setAccessibility(next.accessibilityNeeds);
    if (next.transportPreferences.length) setSelectedModes(next.transportPreferences);
  };

  const handleToggleMode = (mode: TransportMode) => {
    setSelectedModes((prev) =>
      prev.includes(mode)
        ? prev.length > 1
          ? prev.filter((m) => m !== mode)
          : prev
        : [...prev, mode]
    );
  };

  const handleToggleDietary = (tag: string) => {
    setDietary((prev) => (prev.includes(tag) ? prev.filter((d) => d !== tag) : [...prev, tag]));
  };

  const handleSendChat = async (e?: FormEvent, preset?: string) => {
    if (e) e.preventDefault();
    const content = (preset ?? chatInput).trim();
    if (!content) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setPrompt(content);
    applyPromptParse(content);

    setChatLoading(true);
    try {
      const chatHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'TripMate',
      };
      if (authToken && authToken !== 'cookie-session') {
        chatHeaders.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'include',
        headers: chatHeaders,
        body: JSON.stringify({ message: content, tripId: activeTrip?.id }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { reply?: string; followUpSuggestions?: string[] };
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content:
            data.reply ||
            'Preferences updated on the right. Click Generate Trip Plan when ready.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          followUpSuggestions: data.followUpSuggestions,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-err-${Date.now()}`,
          role: 'assistant',
          content: 'Updated your trip form locally. Ready to run the planner whenever you click Generate Trip Plan.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!origin.trim() || !destination.trim()) {
      setPlanError('Please enter both an origin and a destination city.');
      return;
    }
    setPlanError('');
    setIsPlanning(true);
    setAgentSteps(DEFAULT_AGENT_STEPS.map((s) => ({ ...s, status: 'pending', message: 'Queued' })));

    const finalDays = Math.min(21, Math.max(1, Math.round(Number(daysInput) || daysCount || 1)));
    const finalTravelers = Math.min(16, Math.max(1, Math.round(Number(travelersInput) || travelers || 1)));
    const finalBudget = Math.max(0, Number(budgetInput === '' ? budgetCap : budgetInput) || 0);
    setDaysCount(finalDays);
    setDaysInput(String(finalDays));
    setTravelers(finalTravelers);
    setTravelersInput(String(finalTravelers));
    setBudgetCap(finalBudget);
    setBudgetInput(String(finalBudget));

    try {
      const planHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'TripMate',
      };
      if (authToken && authToken !== 'cookie-session') {
        planHeaders.Authorization = `Bearer ${authToken}`;
      }
      const response = await fetch('/api/plan/stream', {
        method: 'POST',
        credentials: 'include',
        headers: planHeaders,
        body: JSON.stringify({
          prompt: prompt.trim() || `Plan a ${finalDays}-day trip from ${origin} to ${destination}${intermediateStops.length ? ` via ${intermediateStops.join(', ')}` : ''}`,
          origin: origin.trim(),
          destination: destination.trim(),
          intermediateStops,
          startDate,
          daysCount: finalDays,
          travelers: finalTravelers,
          budgetCap: finalBudget,
          currency,
          tier,
          pace,
          travelType,
          dietaryPreferences: dietary,
          accessibilityNeeds: accessibility.trim(),
          transportPreferences: selectedModes,
          passportNationality,
          mode: dataMode,
        }),
      });

      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok || !response.body) {
        throw new Error(`Planning request failed (${response.status}).`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedTrip: TripPlan | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const chunk of events) {
          const eventMatch = chunk.match(/^event:\s*(.+)$/m);
          const dataMatch = chunk.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const eventType = eventMatch[1].trim();
          const payload = JSON.parse(dataMatch[1]);

          if (eventType === 'agent' && Array.isArray(payload.steps)) {
            setAgentSteps(payload.steps);
          } else if (eventType === 'complete' && payload.trip) {
            receivedTrip = payload.trip as TripPlan;
          } else if (eventType === 'error') {
            throw new Error(payload.message || 'Multi-agent workflow encountered an error.');
          }
        }
      }

      if (receivedTrip) {
        onNotify(`Trip plan ready: ${receivedTrip.title}`, 'success');
        onTripGenerated(receivedTrip);
      } else {
        throw new Error('Plan stream ended without returning an itinerary.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate trip plan.';
      setPlanError(msg);
      onNotify(msg, 'error');
    } finally {
      setIsPlanning(false);
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-semibold tm-accent-text">
            Multi-agent studio · 10 coordinated agents · theme adapts to destination
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Trip Planner
          </h1>
        </div>

        {/* Data Mode Segmented Toggle */}
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setDataMode('demo')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
              dataMode === 'demo'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Demo Mode
          </button>
          <button
            type="button"
            onClick={() => setDataMode('live_hybrid')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
              dataMode === 'live_hybrid'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Live APIs + Gemini AI
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Conversational AI Sidebar */}
        <aside className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col h-[360px] lg:h-[600px] lg:sticky lg:top-24">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Conversational Assistant
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Refine routes, missing details, or dietary preferences
            </p>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((m) => (
              <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#0B5FFF] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <p>{m.content}</p>
                  {m.followUpSuggestions && m.followUpSuggestions.length > 0 && (
                    <div className="mt-2.5 flex flex-col gap-1.5">
                      {m.followUpSuggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => handleSendChat(undefined, s)}
                          className="text-left text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0B5FFF] cursor-pointer"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {chatLoading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Updating suggestions...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSendChat} className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
            <label htmlFor="planner-chat-input" className="sr-only">
              Message travel assistant
            </label>
            <input
              id="planner-chat-input"
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask to adjust budget, days, food..."
              className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
            />
            <button
              type="submit"
              aria-label="Send message"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>

        {/* Right: Structured Preferences Form + Live 10-Agent Progress */}
        <div className="lg:col-span-8 space-y-6">
          <form
            onSubmit={handleGenerate}
            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5"
          >
            <div>
              <label htmlFor="nl-prompt" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Natural-language trip brief
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  id="nl-prompt"
                  rows={2}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
                />
                <button
                  type="button"
                  onClick={() => applyPromptParse(prompt)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap self-start sm:self-stretch"
                >
                  Extract Details
                </button>
              </div>
              {parsed.missingFields.length > 0 && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                  Tip: {parsed.missingFields.map((m) => m.question).slice(0, 2).join(' ')}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="origin-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Origin city
                </label>
                <input
                  id="origin-input"
                  type="text"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
                />
              </div>

              <div>
                <label htmlFor="dest-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Destination
                </label>
                <input
                  id="dest-input"
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
                />
              </div>

              <div>
                <label htmlFor="start-date" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Start date
                </label>
                <input
                  id="start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF] tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="days-count" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Days
                </label>
                <input
                  id="days-count"
                  type="number"
                  min={1}
                  max={21}
                  value={daysInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      setDaysInput('');
                      return;
                    }
                    const cleaned = raw.replace(/^0+(?=\d)/, '');
                    setDaysInput(cleaned);
                    const n = Number(cleaned);
                    if (Number.isFinite(n) && n >= 1) {
                      setDaysCount(Math.min(21, Math.round(n)));
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.min(21, Math.max(1, Math.round(Number(daysInput) || 1)));
                    setDaysCount(clamped);
                    setDaysInput(String(clamped));
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF] tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="travelers-count" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Travelers
                </label>
                <input
                  id="travelers-count"
                  type="number"
                  min={1}
                  max={16}
                  value={travelersInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      setTravelersInput('');
                      return;
                    }
                    const cleaned = raw.replace(/^0+(?=\d)/, '');
                    setTravelersInput(cleaned);
                    const n = Number(cleaned);
                    if (Number.isFinite(n) && n >= 1) {
                      setTravelers(Math.min(16, Math.round(n)));
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.min(16, Math.max(1, Math.round(Number(travelersInput) || 1)));
                    setTravelers(clamped);
                    setTravelersInput(String(clamped));
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF] tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="budget-cap" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target total budget
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="w-24 px-2 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    {(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED'] as CurrencyCode[]).map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <input
                    id="budget-cap"
                    type="number"
                    min={0}
                    value={budgetInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setBudgetInput('');
                        return;
                      }
                      const cleaned = raw.replace(/^0+(?=\d)/, '');
                      setBudgetInput(cleaned);
                      const n = Number(cleaned);
                      if (Number.isFinite(n) && n >= 0) {
                        setBudgetCap(n);
                      }
                    }}
                    onBlur={() => {
                      const clamped = Math.max(0, Number(budgetInput) || 0);
                      setBudgetCap(clamped);
                      setBudgetInput(String(clamped));
                    }}
                    className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Intermediate Journey / Stops Between Origin & Destination */}
            <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label htmlFor="intermediate-stop-input" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    <MapPin className="w-3.5 h-3.5 tm-accent-text" />
                    Intermediate Journey Stops (Optional — visit places in between)
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Route preview: <span className="font-medium text-slate-700 dark:text-slate-200">{[origin || 'Origin', ...intermediateStops, destination || 'Destination'].join(' → ')}</span>
                  </p>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {intermediateStops.length} / 4 stops
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  id="intermediate-stop-input"
                  type="text"
                  value={stopInput}
                  onChange={(e) => setStopInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addIntermediateStop(stopInput);
                    }
                  }}
                  placeholder="Add an in-between city (e.g., Hampi, Pune, Florence)"
                  className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
                />
                <button
                  type="button"
                  onClick={() => addIntermediateStop(stopInput)}
                  disabled={!stopInput.trim() || intermediateStops.length >= 4}
                  className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Stop
                </button>
              </div>

              {intermediateStops.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {intermediateStops.map((stop, idx) => (
                    <span
                      key={stop}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-200 border border-violet-200 dark:border-violet-800"
                    >
                      <span className="font-mono text-[10px] font-bold">S{idx + 1}</span>
                      {stop}
                      <button
                        type="button"
                        onClick={() => removeIntermediateStop(stop)}
                        aria-label={`Remove stop ${stop}`}
                        className="hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {suggestedStops.length > 0 && intermediateStops.length < 4 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Quick add en route:</span>
                  {suggestedStops.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => addIntermediateStop(s)}
                      className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-violet-400 cursor-pointer"
                    >
                      + {s}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="plan-tier" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Plan tier
                </label>
                <select
                  id="plan-tier"
                  value={tier}
                  onChange={(e) => setTier(e.target.value as PlanTier)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="budget">Budget</option>
                  <option value="balanced">Balanced</option>
                  <option value="luxury">Luxury</option>
                </select>
              </div>
              <div>
                <label htmlFor="travel-pace" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Travel pace
                </label>
                <select
                  id="travel-pace"
                  value={pace}
                  onChange={(e) => setPace(e.target.value as TravelPace)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="relaxed">Relaxed</option>
                  <option value="moderate">Moderate</option>
                  <option value="packed">Packed</option>
                </select>
              </div>
              <div>
                <label htmlFor="passport-nat" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Passport nationality
                </label>
                <input
                  id="passport-nat"
                  type="text"
                  value={passportNationality}
                  onChange={(e) => setPassportNationality(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Travel type (who are you traveling with?)
              </p>
              <div className="flex flex-wrap gap-2">
                {TRAVEL_TYPE_OPTIONS.map((opt) => {
                  const active = travelType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTravelType(opt.value)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'tm-accent-bg border-transparent'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Preferred transport modes
              </p>
              <div className="flex flex-wrap gap-2">
                {SELECTABLE_MODES.map((m) => {
                  const active = selectedModes.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleToggleMode(m)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'tm-accent-bg border-transparent'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {normalizeTransportLabel(m)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                  Dietary preferences
                </p>
                <div className="flex flex-wrap gap-2">
                  {DIETARY_CHOICES.map((tag) => {
                    const active = dietary.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleToggleDietary(tag)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          active
                            ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label htmlFor="accessibility-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Accessibility needs (optional)
                </label>
                <input
                  id="accessibility-input"
                  type="text"
                  value={accessibility}
                  onChange={(e) => setAccessibility(e.target.value)}
                  placeholder="Step-free stations, fewer stairs..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {planError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3" role="alert">
                <span>{planError}</span>
                <button type="submit" className="font-semibold underline cursor-pointer shrink-0">
                  Retry
                </button>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800">
              <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Sparkles className={`w-3.5 h-3.5 ${geminiActive && dataMode === 'live_hybrid' ? 'text-violet-600 dark:text-violet-400' : 'text-slate-400'}`} />
                {dataMode === 'demo'
                  ? 'Demo Mode: Deterministic data with zero external API keys needed.'
                  : geminiActive
                  ? 'Gemini AI Travel Planner linked: refines day-by-day stops, tips & intermediate routes automatically.'
                  : 'Hybrid Mode: Enriches with live Open-Meteo weather & OSM geocoding.'}
              </p>
              <button
                type="submit"
                disabled={isPlanning}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold tm-accent-bg disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {isPlanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Coordinating Agents...
                  </>
                ) : (
                  <>
                    Generate Trip Plan
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Live 10-Agent Progress Rail */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Multi-Agent Workflow Status
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {agentSteps.filter((s) => s.status === 'completed' || s.status === 'warning').length} / {agentSteps.length} complete
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {agentSteps.map((step) => (
                <div
                  key={step.id}
                  className={`flex items-start gap-3 p-3 rounded-lg border text-xs ${
                    step.status === 'running'
                      ? 'border-[#0B5FFF] bg-[#0B5FFF]/5'
                      : step.status === 'warning'
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20'
                      : 'border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40'
                  }`}
                >
                  <span className="mt-0.5 shrink-0">
                    {step.status === 'running' && <Loader2 className="w-4 h-4 text-[#0B5FFF] animate-spin" />}
                    {step.status === 'completed' && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                    {step.status === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
                    {step.status === 'pending' && <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600" />}
                    {step.status === 'error' && <AlertTriangle className="w-4 h-4 text-red-600" />}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{step.agentName}</p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{step.message}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
