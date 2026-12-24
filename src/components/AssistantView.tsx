import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ChatMessage, RecommendationReport, TripPlan } from '../types/travel';
import { calculateTripBudget } from '../utils/budget';
import { formatTravelTypeLabel } from '../utils/tripUtils';

function buildAuthHeaders(authToken: string, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'TripMate',
    ...extra,
  };
  if (authToken && authToken !== 'cookie-session') {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

interface AssistantViewProps {
  authToken: string;
  trips: TripPlan[];
  activeTrip: TripPlan | null;
  onSelectTrip: (tripId: string) => void;
  onUpdateTrip: (next: TripPlan) => void;
  onOpenDashboard: () => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'error') => void;
  onUnauthorized: () => void;
}

const QUICK_PROMPTS = [
  'What are the best places to visit in Goa?',
  'Which famous foods should I try?',
  'Can you reduce my trip budget?',
  'Suggest a family-friendly itinerary.',
  'Can you modify Day 2?',
  'Suggest alternative hotels.',
  'What places can I visit near my destination?',
];

function providerLabel(p?: 'groq' | 'gemini' | 'demo'): string {
  if (p === 'groq') return 'Groq LLM';
  if (p === 'gemini') return 'Gemini AI';
  return 'Context Engine';
}

function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <span key={idx}>{part}</span>;
  });
}

export function AssistantView({
  authToken,
  trips,
  activeTrip,
  onSelectTrip,
  onUpdateTrip,
  onOpenDashboard,
  onNotify,
  onUnauthorized,
}: AssistantViewProps) {
  const scopeKey = activeTrip?.id || 'general';
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [provider, setProvider] = useState<'groq' | 'gemini' | 'demo'>('demo');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastFailedMessage, setLastFailedMessage] = useState('');

  const [report, setReport] = useState<RecommendationReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportPreference, setReportPreference] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setHistoryLoading(true);
    setErrorMsg('');
    fetch(`/api/chat/${encodeURIComponent(scopeKey)}`, {
      credentials: 'include',
      headers: buildAuthHeaders(authToken),
    })
      .then(async (res) => {
        if (res.status === 401) {
          onUnauthorized();
          return null;
        }
        return res.ok ? ((await res.json()) as { history?: ChatMessage[]; provider?: 'groq' | 'gemini' | 'demo' }) : null;
      })
      .then((data) => {
        if (!active || !data) return;
        if (data.provider) setProvider(data.provider);
        setMessages(Array.isArray(data.history) ? data.history : []);
      })
      .catch(() => {
        if (active) setErrorMsg('Could not load saved conversation history.');
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authToken, scopeKey, onUnauthorized]);

  useEffect(() => {
    if (messages.length > 0) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, sending]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;
    setErrorMsg('');
    setLastFailedMessage('');
    setInput('');
    setSending(true);

    const optimisticUser: ChatMessage = {
      id: `opt-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: trimmed,
          tripId: activeTrip?.id,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Assistant could not respond right now.');
      }
      const data = (await res.json()) as {
        reply: string;
        provider: 'groq' | 'gemini' | 'demo';
        followUpSuggestions?: string[];
        actionHint?: ChatMessage['actionHint'];
        history?: ChatMessage[];
      };
      setProvider(data.provider);
      if (Array.isArray(data.history)) {
        setMessages(data.history);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: data.reply,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            provider: data.provider,
            followUpSuggestions: data.followUpSuggestions,
            actionHint: data.actionHint,
          },
        ]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach TripMate AI Assistant.';
      setErrorMsg(msg);
      setLastFailedMessage(trimmed);
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleClearHistory = async () => {
    try {
      const res = await fetch(`/api/chat/${encodeURIComponent(scopeKey)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildAuthHeaders(authToken),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      setMessages([]);
      onNotify('Chat history cleared.', 'info');
    } catch {
      onNotify('Could not clear history right now.', 'error');
    }
  };

  const handleActionHint = async (hint: NonNullable<ChatMessage['actionHint']>) => {
    if (!activeTrip || actionBusy) return;
    setActionBusy(true);
    try {
      if (hint.type === 'regenerate_day_2') {
        const res = await fetch('/api/plan/regenerate-day', {
          method: 'POST',
          credentials: 'include',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            tripId: activeTrip.id,
            dayNumber: 2,
            focus: 'Hidden Gems & Local Food',
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as { trip?: TripPlan; error?: string };
        if (!res.ok || !data.trip) {
          onNotify(data.error || 'Duplicate this demo trip first to save Day 2 changes.', 'info');
          return;
        }
        onUpdateTrip(data.trip);
        onNotify('Day 2 regenerated! Open Dashboard to inspect your updated schedule.', 'success');
      } else if (hint.type === 'trim_budget') {
        const cheapestTransport = [...activeTrip.transportOptions].sort(
          (a, b) => a.pricePerPerson - b.pricePerPerson
        )[0];
        const cheapestStay = [...activeTrip.accommodationOptions].sort(
          (a, b) => a.pricePerNight - b.pricePerNight
        )[0];
        if (!cheapestTransport || !cheapestStay) return;
        const budget = calculateTripBudget({
          currency: activeTrip.currency,
          travelers: activeTrip.travelers,
          nights: Math.max(0, activeTrip.daysCount - 1),
          daysCount: activeTrip.daysCount,
          targetBudget: activeTrip.budgetCap,
          tier: cheapestStay.tier,
          selectedTransport: cheapestTransport,
          selectedAccommodation: cheapestStay,
          itinerary: activeTrip.itinerary,
          dailyFoodBudgetPerPerson: activeTrip.dailyFoodBudgetPerPerson,
        });
        onUpdateTrip({
          ...activeTrip,
          selectedTransportId: cheapestTransport.id,
          selectedAccommodationId: cheapestStay.id,
          tier: cheapestStay.tier,
          budget,
          updatedAt: new Date().toISOString(),
        });
        onNotify('Applied lowest-cost transport & stay options and recalculated budget.', 'success');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleRunRecommendation = async () => {
    if (!activeTrip) {
      onNotify('Create or select a trip first to generate a 6-agent recommendation plan.', 'info');
      return;
    }
    setReportLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/assistant/recommend', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          tripId: activeTrip.id,
          preference: reportPreference.trim() || undefined,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Could not generate recommendation report.');
      }
      const data = (await res.json()) as { report: RecommendationReport };
      setReport(data.report);
      onNotify('6-agent final recommendation plan generated.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to run recommendation workflow.');
    } finally {
      setReportLoading(false);
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-8">
      {/* Purple Editorial Header */}
      <div className="rounded-2xl p-6 sm:p-7 text-white mb-6 bg-gradient-to-br from-[#4C1D95] via-[#6D28D9] to-[#7C3AED] shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-purple-100 tracking-wide uppercase flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Context-aware chat & 6-agent coordinator · {providerLabel(provider)}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1.5">
              TripMate AI Assistant
            </h1>
            <p className="mt-1.5 text-sm text-purple-100/95 max-w-2xl">
              Ask about Goa highlights, regional dishes, budget savings, Day 2 revisions, hotel swaps, or nearby excursions — aware of your active trip context.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {trips.length > 0 && (
              <select
                aria-label="Active trip context"
                value={activeTrip?.id || ''}
                onChange={(e) => onSelectTrip(e.target.value)}
                className="px-3 py-2 text-xs font-medium rounded-lg bg-white/15 border border-white/25 text-white focus:outline-none focus:ring-2 focus:ring-white/60 max-w-[260px]"
              >
                {trips.map((t) => (
                  <option key={t.id} value={t.id} className="text-slate-900">
                    {t.destination} — {t.title}
                  </option>
                ))}
              </select>
            )}
            {activeTrip && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#5B21B6] hover:bg-purple-50 cursor-pointer whitespace-nowrap"
              >
                View Dashboard
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Purple Chat Workspace */}
        <section className="lg:col-span-7 bg-[#F5F3FF] dark:bg-[#161029] border border-purple-200 dark:border-purple-900/70 rounded-2xl overflow-hidden flex flex-col h-[620px]">
          <div className="px-5 py-3.5 bg-white/80 dark:bg-[#1F1738] border-b border-purple-200/80 dark:border-purple-900/70 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#6D28D9] to-[#9333EA] text-white flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="font-heading text-sm font-bold text-[#3B0764] dark:text-purple-100 truncate">
                  {activeTrip ? `Context: ${activeTrip.title}` : 'General Travel Concierge'}
                </p>
                <p className="text-xs text-purple-700/80 dark:text-purple-300/80 truncate">
                  {activeTrip
                    ? `${activeTrip.daysCount} days · ${activeTrip.travelers} pax · ${formatTravelTypeLabel(activeTrip.travelType)}`
                    : 'Select a trip above for itinerary-aware advice'}
                </p>
              </div>
            </div>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-purple-200 dark:border-purple-800 text-purple-800 dark:text-purple-200 hover:bg-purple-100 dark:hover:bg-purple-900/40 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {historyLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-purple-700 dark:text-purple-300 gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading chat history...
              </div>
            ) : messages.length === 0 ? (
              <div className="space-y-4 py-4">
                <div className="p-4 rounded-xl bg-white dark:bg-[#231940] border border-purple-200/80 dark:border-purple-800/70 text-sm text-slate-700 dark:text-purple-50 leading-relaxed">
                  Welcome to <strong>TripMate AI Assistant</strong>. I read your selected trip&apos;s transport, stays, restaurants, Day 2 schedule, and budget. Tap any prompt below or ask your own question.
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      className="text-left px-3.5 py-2.5 text-xs font-medium rounded-xl bg-white dark:bg-[#231940] border border-purple-200 dark:border-purple-800 text-[#4C1D95] dark:text-purple-200 hover:bg-purple-100/70 dark:hover:bg-purple-900/40 transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-gradient-to-r from-[#6D28D9] to-[#7C3AED] text-white shadow-sm'
                        : 'bg-white dark:bg-[#231940] border border-purple-200/80 dark:border-purple-800/70 text-slate-800 dark:text-purple-50'
                    }`}
                  >
                    <p className="whitespace-pre-line">{renderFormattedText(m.content)}</p>
                    <p
                      className={`mt-1.5 text-[10px] ${
                        m.role === 'user' ? 'text-purple-100/80 text-right' : 'text-purple-600/75 dark:text-purple-300/75'
                      }`}
                    >
                      {m.timestamp}
                      {m.role === 'assistant' && m.provider ? ` · ${providerLabel(m.provider)}` : ''}
                    </p>

                    {m.role === 'assistant' && m.actionHint && activeTrip && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleActionHint(m.actionHint!)}
                        className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white cursor-pointer disabled:opacity-60"
                      >
                        {actionBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        {m.actionHint.label}
                      </button>
                    )}

                    {m.role === 'assistant' && m.followUpSuggestions && m.followUpSuggestions.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {m.followUpSuggestions.slice(0, 3).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => void sendMessage(s)}
                            className="text-[11px] px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-[#5B21B6] dark:text-purple-200 hover:bg-purple-100 dark:hover:bg-purple-900/50 cursor-pointer"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {sending && (
              <div className="flex justify-start">
                <div className="px-4 py-3 rounded-2xl bg-white dark:bg-[#231940] border border-purple-200 dark:border-purple-800 flex items-center gap-2 text-xs text-purple-700 dark:text-purple-200">
                  <Loader2 className="w-4 h-4 animate-spin text-[#7C3AED]" />
                  Thinking with your trip context...
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {errorMsg && (
            <div className="mx-4 mb-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2" role="alert">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {errorMsg}
              </span>
              {lastFailedMessage && (
                <button
                  type="button"
                  onClick={() => void sendMessage(lastFailedMessage)}
                  className="font-semibold underline cursor-pointer shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Composer + compact quick bar */}
          <div className="p-3.5 bg-white/90 dark:bg-[#1F1738] border-t border-purple-200 dark:border-purple-900/70 space-y-2.5">
            {messages.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="text-[11px] px-2.5 py-1 rounded-md border border-purple-200 dark:border-purple-800 bg-purple-50/70 dark:bg-purple-950/40 text-[#5B21B6] dark:text-purple-200 whitespace-nowrap shrink-0 hover:bg-purple-100 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            <form onSubmit={handleSubmit} className="flex gap-2">
              <label htmlFor="assistant-chat-input" className="sr-only">
                Ask TripMate AI Assistant
              </label>
              <input
                id="assistant-chat-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about places to visit, famous foods, Day 2, hotels..."
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-[#120C22] text-slate-900 dark:text-purple-50 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </section>

        {/* Right: 6-Agent Recommendation Synthesis Dossier */}
        <section className="lg:col-span-5 bg-white dark:bg-[#151221] border border-purple-200/80 dark:border-purple-900/70 rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <p className="text-xs font-semibold text-[#6D28D9] dark:text-[#C4B5FD]">
              Coordinated 6-Agent Workflow
            </p>
            <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-purple-50 mt-0.5">
              Final Recommendation Agent
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-purple-200/80 leading-relaxed">
              Combines outputs from all five specialized agents (Understanding, Transport, Hotels, Itinerary & Local Guide, Budget) into one structured travel recommendation.
            </p>
          </div>

          <div className="space-y-2.5">
            <label htmlFor="rec-pref" className="block text-xs font-medium text-slate-700 dark:text-purple-200">
              Optional emphasis (e.g., quiet cafés, sunrise photography, family pace)
            </label>
            <input
              id="rec-pref"
              type="text"
              value={reportPreference}
              onChange={(e) => setReportPreference(e.target.value)}
              placeholder="e.g., vegetarian cafés & heritage walks"
              className="w-full px-3 py-2 text-xs rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50/40 dark:bg-[#120C22] text-slate-900 dark:text-purple-50 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            />
            <button
              type="button"
              onClick={handleRunRecommendation}
              disabled={reportLoading || !activeTrip}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-gradient-to-r from-[#5B21B6] to-[#7C3AED] hover:opacity-95 disabled:opacity-55 rounded-xl cursor-pointer"
            >
              {reportLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Coordinating 6 Agents...
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  Generate Complete Recommendation Plan
                </>
              )}
            </button>
          </div>

          {!report ? (
            <div className="rounded-xl border border-dashed border-purple-200 dark:border-purple-800 p-4 text-xs text-slate-600 dark:text-purple-200/80 space-y-1.5">
              <p className="font-semibold text-[#4C1D95] dark:text-purple-200">Expected 6-Part Final Output:</p>
              <p>1. User travel requirements</p>
              <p>2. Flight & transport comparison</p>
              <p>3. Hotel recommendations</p>
              <p>4. Day-by-day itinerary summary</p>
              <p>5. Detailed budget breakdown</p>
              <p>6. Personalized travel recommendations</p>
            </div>
          ) : (
            <div className="space-y-4 max-h-[430px] overflow-y-auto pr-1 text-xs">
              {/* 6-Agent Trace */}
              <div className="rounded-xl bg-purple-50/70 dark:bg-[#1E1734] border border-purple-200/70 dark:border-purple-800/70 p-3.5 space-y-1.5">
                <p className="font-heading font-bold text-[#4C1D95] dark:text-purple-200">
                  6-Agent Execution Trace ({providerLabel(report.provider)})
                </p>
                {report.agentTrace.map((step) => (
                  <div key={step.agent} className="flex items-start gap-2">
                    {step.status === 'completed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-purple-50">{step.agent}: </span>
                      <span className="text-slate-600 dark:text-purple-200/80">{step.summary}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* 1. User Travel Requirements */}
              <div className="border border-slate-200 dark:border-purple-900/60 rounded-xl p-3.5">
                <h3 className="font-heading font-bold text-sm text-[#4C1D95] dark:text-purple-200 mb-1.5">
                  1. User Travel Requirements
                </h3>
                <p><strong>Route:</strong> {report.userRequirements.route}</p>
                <p><strong>Dates:</strong> {report.userRequirements.dates}</p>
                <p><strong>Group:</strong> {report.userRequirements.travelers} traveler(s) · {report.userRequirements.travelType}</p>
                <p><strong>Budget Target:</strong> {report.userRequirements.budgetTarget} · {report.userRequirements.paceAndTier}</p>
                <p><strong>Dietary:</strong> {report.userRequirements.dietary}</p>
              </div>

              {/* 2. Flight & Transport Info */}
              <div className="border border-slate-200 dark:border-purple-900/60 rounded-xl p-3.5 space-y-1.5">
                <h3 className="font-heading font-bold text-sm text-[#4C1D95] dark:text-purple-200">
                  2. Flight & Transport Information
                </h3>
                {report.flightAndTransport.map((t, idx) => (
                  <div key={idx} className="flex justify-between gap-2 border-b border-slate-100 dark:border-purple-900/40 pb-1 last:border-0">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-purple-50">{t.title}</p>
                      <p className="text-slate-500 dark:text-purple-300/75">{t.mode} · {t.provider} · {t.duration}</p>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <p className="font-bold text-slate-900 dark:text-purple-50">{t.price}</p>
                      <p className="text-[10px] text-purple-700 dark:text-purple-300">{t.highlight}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* 3. Hotel Recommendations */}
              <div className="border border-slate-200 dark:border-purple-900/60 rounded-xl p-3.5 space-y-1.5">
                <h3 className="font-heading font-bold text-sm text-[#4C1D95] dark:text-purple-200">
                  3. Hotel Recommendations
                </h3>
                {report.hotelRecommendations.map((h) => (
                  <div key={h.name} className="flex justify-between gap-2 border-b border-slate-100 dark:border-purple-900/40 pb-1 last:border-0">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-purple-50">{h.name} ({h.tier})</p>
                      <p className="text-slate-500 dark:text-purple-300/75">{h.neighborhood} · ★ {h.rating} · {h.whyItFits}</p>
                    </div>
                    <p className="font-mono font-bold text-right shrink-0">{h.pricePerNight}</p>
                  </div>
                ))}
              </div>

              {/* 4. Day-by-Day Itinerary */}
              <div className="border border-slate-200 dark:border-purple-900/60 rounded-xl p-3.5 space-y-1.5">
                <h3 className="font-heading font-bold text-sm text-[#4C1D95] dark:text-purple-200">
                  4. Day-by-Day Itinerary
                </h3>
                {report.dayByDayItinerary.map((d) => (
                  <div key={d.dayNumber} className="border-b border-slate-100 dark:border-purple-900/40 pb-1 last:border-0">
                    <p className="font-semibold text-slate-900 dark:text-purple-50">
                      Day {d.dayNumber}: {d.title}
                    </p>
                    <p className="text-slate-600 dark:text-purple-200/80">{d.highlights.join(' · ')}</p>
                  </div>
                ))}
              </div>

              {/* 5. Detailed Budget Breakdown */}
              <div className="border border-slate-200 dark:border-purple-900/60 rounded-xl p-3.5 space-y-1">
                <h3 className="font-heading font-bold text-sm text-[#4C1D95] dark:text-purple-200">
                  5. Detailed Budget Breakdown
                </h3>
                <p className="font-medium text-slate-800 dark:text-purple-100">
                  Total: <span className="font-mono font-bold">{report.budgetBreakdown.groupTotal}</span> ({report.budgetBreakdown.perPerson}/pax) — {report.budgetBreakdown.targetStatus}
                </p>
                {report.budgetBreakdown.items.map((item) => (
                  <div key={item.label} className="flex justify-between gap-2 text-slate-600 dark:text-purple-200/80">
                    <span>{item.label}</span>
                    <span className="font-mono">{item.amount}</span>
                  </div>
                ))}
              </div>

              {/* 6. Personalized Recommendations */}
              <div className="border border-purple-300 dark:border-purple-700 bg-purple-50/50 dark:bg-purple-950/30 rounded-xl p-3.5 space-y-1.5">
                <h3 className="font-heading font-bold text-sm text-[#4C1D95] dark:text-purple-200">
                  6. Personalized Travel Recommendations
                </h3>
                <ul className="space-y-1 text-slate-700 dark:text-purple-100">
                  {report.personalizedRecommendations.map((rec, i) => (
                    <li key={i}>· {rec}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
