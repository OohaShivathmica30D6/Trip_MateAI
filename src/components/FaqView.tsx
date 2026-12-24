import { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { FAQ_ITEMS } from '../data/travelContent';

export function FaqView({ onOpenAssistant }: { onOpenAssistant: () => void }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(FAQ_ITEMS.map((i) => i.category)))],
    []
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FAQ_ITEMS.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q);
    });
  }, [query, category]);

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-semibold tm-accent-text">Help Center</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50 mt-1">
            Frequently Asked Questions
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Clear answers on multi-agent planning, PDF export, share links, destination themes, reviews, and live data.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="faq-search" className="sr-only">Search FAQs</label>
          <input
            id="faq-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search questions..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14131c] text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-6">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => {
              setCategory(cat);
              setOpenIndex(0);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
              category === cat
                ? 'tm-accent-bg border-transparent'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14131c] text-slate-700 dark:text-slate-300'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14131c] text-center text-sm text-slate-500">
            No matching questions found. Try clearing your search filter.
          </div>
        ) : (
          filtered.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={item.q}
                className="bg-white dark:bg-[#14131c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div>
                    <p className="text-[11px] font-medium tm-accent-text">{item.category}</p>
                    <h2 className="font-heading text-base font-bold text-slate-900 dark:text-slate-50 mt-0.5">
                      {item.q}
                    </h2>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 pt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-slate-800">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="mt-8 rounded-2xl p-6 bg-gradient-to-r from-[#4C1D95] to-[#7C3AED] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-heading text-lg font-bold">Still have a trip-specific question?</h3>
          <p className="text-xs text-purple-100 mt-0.5">
            Ask TripMate AI Assistant for personalized advice based on your active itinerary.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAssistant}
          className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-white text-[#5B21B6] hover:bg-purple-50 cursor-pointer whitespace-nowrap self-start sm:self-center"
        >
          Open AI Assistant
        </button>
      </div>
    </div>
  );
}
