import { useState, type FormEvent } from 'react';
import { Loader2, Star } from 'lucide-react';
import type { EntityReview, TravelType } from '../types/travel';
import { formatTravelTypeLabel, TRAVEL_TYPE_OPTIONS } from '../utils/tripUtils';

interface ReviewsPanelProps {
  title: string;
  targetType: 'hotel' | 'transport';
  options: Array<{ id: string; name: string }>;
  reviews: EntityReview[];
  readOnly?: boolean;
  defaultTravelType?: TravelType;
  onSubmitReview?: (payload: {
    targetType: 'hotel' | 'transport';
    targetId: string;
    targetName: string;
    rating: number;
    travelType: TravelType;
    comment: string;
  }) => Promise<boolean>;
}

export function ReviewsPanel({
  title,
  targetType,
  options,
  reviews,
  readOnly = false,
  defaultTravelType = 'friends',
  onSubmitReview,
}: ReviewsPanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [targetId, setTargetId] = useState(options[0]?.id || '');
  const [rating, setRating] = useState(5);
  const [travelType, setTravelType] = useState<TravelType>(defaultTravelType);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const filteredReviews = reviews.filter((r) => r.targetType === targetType);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSubmitReview) return;
    if (comment.trim().length < 5) {
      setError('Please write at least 5 characters.');
      return;
    }
    const chosen = options.find((o) => o.id === targetId) || options[0];
    if (!chosen) return;
    setError('');
    setSubmitting(true);
    try {
      const ok = await onSubmitReview({
        targetType,
        targetId: chosen.id,
        targetName: chosen.name,
        rating,
        travelType,
        comment: comment.trim(),
      });
      if (ok) {
        setComment('');
        setRating(5);
        setFormOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-lg font-bold text-slate-900 dark:text-slate-50">{title}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Traveler ratings and notes (includes clearly marked sample reviews plus community submissions).
          </p>
        </div>
        {!readOnly && onSubmitReview && options.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (!targetId && options[0]) setTargetId(options[0].id);
              setFormOpen((v) => !v);
            }}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg tm-accent-bg cursor-pointer whitespace-nowrap"
          >
            {formOpen ? 'Cancel' : 'Write a Review'}
          </button>
        )}
      </div>

      {formOpen && !readOnly && (
        <form
          onSubmit={handleSubmit}
          className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {targetType === 'hotel' ? 'Select stay' : 'Select transport'}
              </label>
              <select
                value={targetId || options[0]?.id || ''}
                onChange={(e) => setTargetId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Travel type
              </label>
              <select
                value={travelType}
                onChange={(e) => setTravelType(e.target.value as TravelType)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {TRAVEL_TYPE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Rating</p>
              <div className="flex items-center gap-1 pt-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setRating(s)}
                    aria-label={`Rate ${s} stars`}
                    className="cursor-pointer"
                  >
                    <Star
                      className={`w-5 h-5 ${
                        s <= rating ? 'text-amber-500 fill-amber-400' : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Your review
            </label>
            <textarea
              rows={2}
              required
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={`Share comfort, punctuality, value, or tips for this ${targetType}...`}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg tm-accent-bg disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Post Review
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredReviews.map((rev) => (
          <article
            key={rev.id}
            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-heading text-sm font-bold text-slate-900 dark:text-slate-100">
                  {rev.targetName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {rev.authorName} · {formatTravelTypeLabel(rev.travelType)} · {rev.createdAt}
                  {rev.isSample ? ' · Sample review' : ''}
                </p>
              </div>
              <div className="flex items-center gap-0.5 shrink-0" aria-label={`${rev.rating} out of 5 stars`}>
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`w-3.5 h-3.5 ${
                      s <= rev.rating ? 'text-amber-500 fill-amber-400' : 'text-slate-200 dark:text-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{rev.comment}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
