import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, MessageSquareHeart, Star } from 'lucide-react';
import type { AuthUser, FeedbackEntry } from '../types/travel';

interface FeedbackViewProps {
  authToken: string;
  user: AuthUser;
  activeTripTitle?: string;
  onNotify: (msg: string, type?: 'info' | 'success' | 'error') => void;
  onUnauthorized: () => void;
}

const CATEGORIES: FeedbackEntry['category'][] = [
  'Planner UX',
  'AI Assistant',
  'Transport & Stays',
  'Budgets & Maps',
  'Bug Report',
  'Feature Idea',
];

export function FeedbackView({
  authToken,
  user,
  activeTripTitle,
  onNotify,
  onUnauthorized,
}: FeedbackViewProps) {
  const [entries, setEntries] = useState<FeedbackEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [category, setCategory] = useState<FeedbackEntry['category']>('Planner UX');
  const [tripName, setTripName] = useState(activeTripTitle || '');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/feedback')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { feedback?: FeedbackEntry[] } | null) => {
        if (data?.feedback) setEntries(data.feedback);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 8) {
      setError('Please write at least 8 characters of feedback.');
      return;
    }
    setError('');
    setSubmitting(true);
    setSubmitted(false);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'TripMate',
      };
      if (authToken && authToken !== 'cookie-session') {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/feedback', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          name: user.name,
          email: user.email,
          rating,
          category,
          tripName: tripName.trim() || undefined,
          message: message.trim(),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { entry?: FeedbackEntry; error?: string };
      if (!res.ok || !data.entry) {
        throw new Error(data.error || 'Could not save feedback right now.');
      }
      setEntries((prev) => [data.entry!, ...prev]);
      setMessage('');
      setRating(5);
      setSubmitted(true);
      onNotify('Thank you! Your feedback has been recorded.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-8">
      <div className="mb-8">
        <p className="text-xs font-semibold tm-accent-text">Share your experience</p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50 mt-1">
          Traveler Feedback
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
          Help us refine itineraries, hotel and transport comparisons, destination color themes, and TripMate AI Assistant answers.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-heading font-bold text-slate-900 dark:text-slate-100">
            <MessageSquareHeart className="w-4 h-4 tm-accent-text" />
            Leave Feedback
          </div>

          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Overall rating</p>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`Rate ${star} out of 5 stars`}
                  className="p-1 cursor-pointer transition-transform hover:scale-110"
                >
                  <Star
                    className={`w-6 h-6 ${
                      star <= rating
                        ? 'text-amber-500 fill-amber-400'
                        : 'text-slate-300 dark:text-slate-600'
                    }`}
                  />
                </button>
              ))}
              <span className="ml-2 text-xs font-mono text-slate-600 dark:text-slate-300">{rating}/5</span>
            </div>
          </div>

          <div>
            <label htmlFor="fb-category" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Category
            </label>
            <select
              id="fb-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as FeedbackEntry['category'])}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="fb-trip" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Trip name (optional)
            </label>
            <input
              id="fb-trip"
              type="text"
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              placeholder="e.g., Bangalore to Goa"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="fb-message" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Your feedback
            </label>
            <textarea
              id="fb-message"
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="What worked wonderfully? What would you like improved?"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          {error && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>
          )}
          {submitted && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Feedback submitted! Thank you for helping improve TripMate AI.
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-sm font-semibold rounded-lg tm-accent-bg disabled:opacity-60 cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Submit Feedback
          </button>
        </form>

        {/* Community Feedback List */}
        <section className="lg:col-span-7 space-y-4">
          <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-slate-100">
            Recent Traveler Notes ({entries.length})
          </h2>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading feedback...</div>
          ) : entries.length === 0 ? (
            <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14131c] text-center text-sm text-slate-500">
              No feedback entries yet — share the first note!
            </div>
          ) : (
            <div className="space-y-3">
              {entries.map((item) => (
                <article
                  key={item.id}
                  className="bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-xl p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <p className="font-heading text-sm font-bold text-slate-900 dark:text-slate-100">
                        {item.name}
                        {item.tripName ? <span className="font-normal text-slate-500 dark:text-slate-400"> · {item.tripName}</span> : null}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.category} · {item.createdAt}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5" aria-label={`${item.rating} out of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-3.5 h-3.5 ${
                            s <= item.rating ? 'text-amber-500 fill-amber-400' : 'text-slate-200 dark:text-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{item.message}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
