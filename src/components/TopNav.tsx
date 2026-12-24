import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Menu, X } from 'lucide-react';

export type AppView =
  | 'landing'
  | 'planner'
  | 'dashboard'
  | 'explore'
  | 'assistant'
  | 'saved'
  | 'profile'
  | 'feedback'
  | 'faq';

interface TopNavProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onNewTrip: () => void;
  hasActiveTrip: boolean;
}

const PRIMARY_NAV: Array<{ id: AppView; label: string }> = [
  { id: 'planner', label: 'Plan Trip' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'explore', label: 'Explore' },
  { id: 'assistant', label: 'AI Assistant' },
  { id: 'saved', label: 'Saved' },
];

const MORE_NAV: Array<{ id: AppView; label: string }> = [
  { id: 'profile', label: 'Profile & Settings' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'faq', label: 'FAQ' },
];

export function TopNav({ activeView, onNavigate, onNewTrip }: TopNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const handleNav = (view: AppView) => {
    setMobileOpen(false);
    setMoreOpen(false);
    onNavigate(view);
  };

  const isMoreActive = MORE_NAV.some((item) => item.id === activeView);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/90 bg-white/95 dark:bg-[#0C0B10]/95 backdrop-blur-sm no-print">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
        {/* Zone 1: Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('landing')}
          className="font-display text-lg font-bold tracking-wider text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 rounded-sm"
        >
          TripMate AI
        </button>

        {/* Zone 2: Single-line Primary Navigation + More dropdown */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-sm font-medium">
          {PRIMARY_NAV.map((item) => {
            const active = activeView === item.id;
            const isAssistant = item.id === 'assistant';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none rounded-sm ${
                  active
                    ? isAssistant
                      ? 'text-[#6D28D9] dark:text-[#C4B5FD] font-semibold'
                      : 'tm-accent-text font-semibold'
                    : isAssistant
                    ? 'text-[#6D28D9]/85 dark:text-[#C4B5FD]/85 hover:text-[#5B21B6]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    className={`absolute inset-x-0 -bottom-[19px] h-[2px] ${
                      isAssistant ? 'bg-[#6D28D9] dark:bg-[#C4B5FD]' : 'tm-accent-bg'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}

          <div ref={moreRef} className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              className={`relative py-1 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isMoreActive
                  ? 'tm-accent-text font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              More
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
              {isMoreActive && (
                <span className="absolute inset-x-0 -bottom-[19px] h-[2px] tm-accent-bg" aria-hidden="true" />
              )}
            </button>

            {moreOpen && (
              <div className="absolute right-0 mt-3 w-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14131c] shadow-lg py-1.5 z-50">
                {MORE_NAV.map((item) => {
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNav(item.id)}
                      className={`w-full text-left px-4 py-2 text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? 'tm-accent-soft tm-accent-text font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onNewTrip();
            }}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-xs font-semibold rounded-lg tm-accent-bg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Trip
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C0B10] px-4 py-3 flex flex-col gap-1"
        >
          {[...PRIMARY_NAV, ...MORE_NAV].map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                  active
                    ? item.id === 'assistant'
                      ? 'bg-purple-100 text-[#6D28D9] dark:bg-purple-950/60 dark:text-[#C4B5FD]'
                      : 'tm-accent-soft tm-accent-text'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onNewTrip();
            }}
            className="mt-2 w-full px-4 py-2.5 text-sm font-semibold rounded-lg tm-accent-bg"
          >
            New Trip
          </button>
        </nav>
      )}
    </header>
  );
}
