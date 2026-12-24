import { useCallback, useEffect, useState } from 'react';
import { EXPLORE_DESTINATIONS, INITIAL_DEMO_TRIPS } from './data/demoTrips';
import { signOutFirebase } from './firebase';
import type { AuthUser, CurrencyCode, TripPlan, UserPreferences } from './types/travel';
import { STATIC_FX_PER_USD } from './utils/budget';
import { applyDestinationThemeVars, resolveDestinationTheme } from './utils/destinationTheme';
import { ensureConsistentTrip } from './utils/enrichment';
import { buildShareUrl, copyTextWithFallback, generateIcsCalendar } from './utils/tripUtils';
import { AssistantView } from './components/AssistantView';
import { DashboardView } from './components/DashboardView';
import { ExploreView } from './components/ExploreView';
import { FaqView } from './components/FaqView';
import { FeedbackView } from './components/FeedbackView';
import { LandingView } from './components/LandingView';
import { LoginView } from './components/LoginView';
import { PlannerView } from './components/PlannerView';
import { ProfileView } from './components/ProfileView';
import { SavedTripsView } from './components/SavedTripsView';
import { TopNav, type AppView } from './components/TopNav';

const LS_THEME_KEY = 'tripmate_theme_v1';

const DEFAULT_PREFS: UserPreferences = {
  name: 'Traveler',
  email: '',
  defaultOrigin: 'Bangalore',
  preferredCurrency: 'INR',
  distanceUnit: 'km',
  language: 'en',
  defaultPace: 'moderate',
  defaultTier: 'balanced',
  dietary: ['Vegetarian'],
  accessibility: '',
  passportNationality: 'India',
  preferLiveApis: true,
  theme: 'light',
};

function readInitialTheme(): 'light' | 'dark' {
  try {
    return localStorage.getItem(LS_THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [sharedTrip, setSharedTrip] = useState<TripPlan | null>(null);
  const [shareLoading, setShareLoading] = useState<boolean>(() => {
    try {
      return Boolean(new URLSearchParams(window.location.search).get('share'));
    } catch {
      return false;
    }
  });

  const [view, setView] = useState<AppView>('landing');
  const [trips, setTrips] = useState<TripPlan[]>([]);
  const [activeTripId, setActiveTripId] = useState<string>(INITIAL_DEMO_TRIPS[0].id);
  const [plannerPrompt, setPlannerPrompt] = useState('');
  const [previewDestination, setPreviewDestination] = useState<string>('');
  const [preferences, setPreferences] = useState<UserPreferences>(() => ({
    ...DEFAULT_PREFS,
    theme: readInitialTheme(),
  }));
  const [fxRates, setFxRates] = useState<Record<CurrencyCode, number>>(STATIC_FX_PER_USD);
  const [toast, setToast] = useState<{ msg: string; type: 'info' | 'success' | 'error' } | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const activeTrip = trips.find((t) => t.id === activeTripId) || trips[0] || null;
  const themeDestination =
    sharedTrip?.destination ||
    (view === 'planner' && previewDestination ? previewDestination : activeTrip?.destination || '');

  const notify = useCallback((msg: string, type: 'info' | 'success' | 'error' = 'info') => {
    setToast({ msg, type });
    window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3400);
  }, []);

  const clearSession = useCallback((notice?: string) => {
    void signOutFirebase();
    setAuthToken(null);
    setUser(null);
    setTrips([]);
    setPlannerPrompt('');
    setView('landing');
    setAuthNotice(notice || null);
  }, []);

  const handleUnauthorized = useCallback(() => {
    clearSession('Your session expired. Please sign in again.');
  }, [clearSession]);

  // Sync Tailwind v4 class-based dark mode on <html> and persist UI theme only
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(LS_THEME_KEY, preferences.theme);
    } catch {
      // Ignore storage errors
    }
  }, [preferences.theme]);

  // Apply destination-adaptive palette whenever active trip, planner preview, or color mode changes
  useEffect(() => {
    const destTheme = resolveDestinationTheme(themeDestination);
    applyDestinationThemeVars(destTheme, preferences.theme);
  }, [themeDestination, preferences.theme]);

  const buildAuthHeaders = useCallback(
    (token: string | null, extra: Record<string, string> = {}): Record<string, string> => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'TripMate',
        ...extra,
      };
      if (token && token !== 'cookie-session') {
        headers.Authorization = `Bearer ${token}`;
      }
      return headers;
    },
    []
  );

  const hydrateAuthenticatedData = useCallback(
    async (token: string | null, signedInUser: AuthUser) => {
      const headers = buildAuthHeaders(token);
      try {
        const [tripsRes, prefsRes] = await Promise.all([
          fetch('/api/trips', { headers, credentials: 'include' }),
          fetch('/api/preferences', { headers, credentials: 'include' }),
        ]);

        if (tripsRes.status === 401 || prefsRes.status === 401) {
          handleUnauthorized();
          return;
        }

        if (tripsRes.ok) {
          const data = (await tripsRes.json()) as { trips?: TripPlan[] };
          const list = Array.isArray(data.trips) && data.trips.length > 0
            ? data.trips.map(ensureConsistentTrip)
            : [];
          setTrips(list);
          if (list.length > 0) {
            setActiveTripId(list[0].id);
          }
        }

        if (prefsRes.ok) {
          const data = (await prefsRes.json()) as { preferences?: UserPreferences };
          const serverPrefs = data.preferences;
          if (serverPrefs) {
            setPreferences((prev) => ({
              ...prev,
              ...serverPrefs,
              name: serverPrefs.name || signedInUser.name,
              email: signedInUser.email,
              theme: prev.theme,
            }));
          }
        }
      } catch {
        notify('Could not sync account data from server.', 'error');
      }
    },
    [buildAuthHeaders, handleUnauthorized, notify]
  );

  // Restore persistent HttpOnly cookie session on page load so users stay logged in across refreshes
  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', {
      credentials: 'include',
      headers: { 'X-Requested-With': 'TripMate' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { user?: AuthUser } | null) => {
        if (!active) return;
        if (data?.user) {
          setAuthToken('cookie-session');
          setUser(data.user);
          setPreferences((prev) => ({
            ...prev,
            name: data.user!.name,
            email: data.user!.email,
          }));
          void hydrateAuthenticatedData('cookie-session', data.user);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, [hydrateAuthenticatedData]);

  // Load public FX rates and optional shared read-only trip link on boot
  useEffect(() => {
    fetch('/api/exchange-rates')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.rates) setFxRates(data.rates);
      })
      .catch(() => undefined);

    const params = new URLSearchParams(window.location.search);
    const shareToken = params.get('share');
    if (shareToken) {
      fetch(`/api/share/${encodeURIComponent(shareToken)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.trip) {
            setSharedTrip(ensureConsistentTrip(data.trip as TripPlan));
            notify(`Opened shared trip: ${data.trip.title}`, 'info');
          } else {
            notify('Shared trip link was not found.', 'error');
          }
        })
        .catch(() => notify('Could not load shared trip.', 'error'))
        .finally(() => setShareLoading(false));
    }
  }, [notify]);

  const handleAuthenticated = ({ token, user: nextUser }: { token: string; user: AuthUser }) => {
    setAuthNotice(null);
    setSharedTrip(null);
    setAuthToken(token);
    setUser(nextUser);
    setPreferences((prev) => ({
      ...prev,
      name: nextUser.name,
      email: nextUser.email,
    }));
    setView('landing');
    void hydrateAuthenticatedData(token, nextUser);
    notify(
      nextUser.isDemo ? 'Signed in as Demo Traveler.' : `Welcome, ${nextUser.name}!`,
      'success'
    );
  };

  const handleSignOut = async () => {
    const token = authToken;
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(token),
    }).catch(() => undefined);
    clearSession('You have been signed out.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenTrip = (trip: TripPlan) => {
    const normalized = ensureConsistentTrip(trip);
    setTrips((prev) => prev.map((t) => (t.id === normalized.id ? normalized : t)));
    setActiveTripId(normalized.id);
    setView('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartPrompt = (prompt: string) => {
    setPlannerPrompt(prompt);
    setView('planner');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTripGenerated = (trip: TripPlan) => {
    const normalized = ensureConsistentTrip(trip);
    setTrips((prev) => [normalized, ...prev.filter((t) => t.id !== normalized.id)]);
    setActiveTripId(normalized.id);
    setView('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUpdateTrip = (next: TripPlan) => {
    if (!authToken) return;
    const normalized = ensureConsistentTrip(next);
    setTrips((prev) => prev.map((t) => (t.id === normalized.id ? normalized : t)));
    fetch(`/api/trips/${encodeURIComponent(normalized.id)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(normalized),
    })
      .then((res) => {
        if (res.status === 401) {
          handleUnauthorized();
        } else if (res.status === 403) {
          notify('Duplicate this demo trip to save personal changes.', 'info');
        }
      })
      .catch(() => undefined);
  };

  const handleDuplicateTrip = async (id: string) => {
    if (!authToken) {
      notify('Sign in to duplicate this trip.', 'info');
      return;
    }
    try {
      const res = await fetch(`/api/trips/${encodeURIComponent(id)}/duplicate`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(authToken),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { trip: TripPlan };
        const copy = ensureConsistentTrip(data.trip);
        setTrips((prev) => [copy, ...prev]);
        setActiveTripId(copy.id);
        notify(`Duplicated "${copy.title}".`, 'success');
        return;
      }
      notify('Could not duplicate trip right now.', 'error');
    } catch {
      notify('Could not duplicate trip right now.', 'error');
    }
  };

  const handleDeleteTrip = (id: string) => {
    if (!authToken) return;
    fetch(`/api/trips/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: buildAuthHeaders(authToken),
    })
      .then(async (res) => {
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (res.status === 403) {
          notify('Demo sample trips cannot be deleted from a member account.', 'info');
          return;
        }
        if (!res.ok) {
          notify('Could not remove trip.', 'error');
          return;
        }
        setTrips((prev) => {
          const remaining = prev.filter((t) => t.id !== id);
          if (activeTripId === id && remaining.length > 0) {
            setActiveTripId(remaining[0].id);
          }
          return remaining;
        });
        notify('Trip removed from saved library.', 'info');
      })
      .catch(() => notify('Could not remove trip.', 'error'));
  };

  const handleExportIcs = (trip: TripPlan) => {
    const ics = generateIcsCalendar(trip);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${trip.id}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify(`Downloaded ICS calendar for ${trip.destination}.`, 'success');
  };

  const handleShareTrip = (trip: TripPlan) => {
    const shareUrl = buildShareUrl(trip);
    void copyTextWithFallback(shareUrl).then((copied) => {
      if (copied) {
        notify('Read-only share link copied to clipboard.', 'success');
      } else {
        notify(`Copy the link manually from the Share dialog: ${shareUrl}`, 'info');
      }
    });
  };

  const handleSavePreferences = (next: UserPreferences) => {
    setPreferences(next);
    if (!authToken) return;
    fetch('/api/preferences', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(next),
    })
      .then((res) => {
        if (res.status === 401) handleUnauthorized();
      })
      .catch(() => undefined);
    notify('Preferences saved.', 'success');
  };

  const handleToggleTheme = () => {
    const nextTheme = preferences.theme === 'light' ? 'dark' : 'light';
    const nextPrefs = { ...preferences, theme: nextTheme } as UserPreferences;
    setPreferences(nextPrefs);
    if (authToken) {
      handleSavePreferences(nextPrefs);
    }
  };

  const demoShowcaseTrips =
    trips.filter((t) => t.id.startsWith('demo-')).length >= 4
      ? trips.filter((t) => t.id.startsWith('demo-'))
      : INITIAL_DEMO_TRIPS;

  // Read-only shared link view (works whether signed in or signed out — avoids 403)
  if (shareLoading || sharedTrip) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--tm-bg-light)] text-[#171614] dark:bg-[#0C0B10] dark:text-[#F6F3EC] transition-colors">
        <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0C0B10]/95 backdrop-blur-sm no-print">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <span className="font-display text-lg font-bold tracking-wider text-slate-900 dark:text-slate-50">
              TripMate AI
            </span>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400">
                Shared read-only itinerary
              </span>
              <button
                type="button"
                onClick={() => {
                  setSharedTrip(null);
                  setShareLoading(false);
                  window.history.replaceState({}, '', window.location.pathname);
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg tm-accent-bg cursor-pointer"
              >
                {authToken ? 'Back to Workspace' : 'Sign In'}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1">
          {shareLoading ? (
            <div className="max-w-xl mx-auto px-6 py-24 text-center text-sm text-slate-500">
              Loading shared itinerary...
            </div>
          ) : sharedTrip ? (
            <DashboardView
              readOnly
              trip={sharedTrip}
              fxRates={fxRates}
              distanceUnit={preferences.distanceUnit}
              theme={preferences.theme}
              onUpdateTrip={() => notify('Sign in to edit or customize this trip.', 'info')}
              onDuplicateTrip={() => notify('Sign in to duplicate this trip.', 'info')}
              onExportIcs={handleExportIcs}
              onShareTrip={handleShareTrip}
              onNotify={notify}
              onNewTrip={() => {
                setSharedTrip(null);
                window.history.replaceState({}, '', window.location.pathname);
              }}
            />
          ) : null}
        </main>
      </div>
    );
  }

  // Avoid flashing the login screen while checking an existing persistent cookie session
  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--tm-bg-light)] text-[#171614] dark:bg-[#0C0B10] dark:text-[#F6F3EC]">
        <div className="text-center space-y-2">
          <p className="font-display text-xl font-bold tracking-wider">TripMate AI</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Restoring your travel workspace...</p>
        </div>
      </div>
    );
  }

  // Gate home page and workspace behind LoginView until authenticated
  if (!authToken || !user) {
    return (
      <>
        <LoginView
          theme={preferences.theme}
          onToggleTheme={handleToggleTheme}
          onAuthenticated={handleAuthenticated}
          notice={authNotice}
        />
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg text-xs font-medium shadow-lg border no-print ${
              toast.type === 'error'
                ? 'bg-red-600 text-white border-red-700'
                : toast.type === 'success'
                ? 'bg-slate-900 text-white border-slate-700 dark:bg-emerald-700 dark:border-emerald-600'
                : 'bg-white text-slate-900 border-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--tm-bg-light)] text-[#171614] dark:bg-[#0C0B10] dark:text-[#F6F3EC] transition-colors">
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-100 border-b border-amber-300 text-amber-950 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 no-print"
        >
          <span>
            <strong>Google Maps Platform quota reached.</strong> Live Google Maps &amp; Places features may be temporarily paused. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold hover:text-amber-900"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="px-2 py-0.5 rounded bg-amber-200 hover:bg-amber-300 font-semibold text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <TopNav
        activeView={view}
        onNavigate={(v) => {
          setView(v);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onNewTrip={() => {
          setPlannerPrompt('');
          setView('planner');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        hasActiveTrip={Boolean(activeTrip)}
      />

      <main className="flex-1">
        {view === 'landing' && (
          <LandingView
            demoTrips={demoShowcaseTrips}
            onSubmitPrompt={handleStartPrompt}
            onOpenTrip={handleOpenTrip}
            onExplore={() => setView('explore')}
            theme={preferences.theme}
            onToggleTheme={handleToggleTheme}
          />
        )}

        {view === 'planner' && (
          <PlannerView
            authToken={authToken}
            initialPrompt={plannerPrompt}
            preferences={preferences}
            activeTrip={activeTrip}
            onTripGenerated={handleTripGenerated}
            onDestinationPreview={setPreviewDestination}
            onNotify={notify}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {view === 'dashboard' && activeTrip && (
          <DashboardView
            authToken={authToken}
            trip={activeTrip}
            fxRates={fxRates}
            distanceUnit={preferences.distanceUnit}
            theme={preferences.theme}
            onUpdateTrip={handleUpdateTrip}
            onDuplicateTrip={handleDuplicateTrip}
            onExportIcs={handleExportIcs}
            onShareTrip={handleShareTrip}
            onOpenSharePreview={(trip) => {
              setSharedTrip(trip);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenAssistant={() => {
              setView('assistant');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNotify={notify}
            onNewTrip={() => setView('planner')}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {view === 'dashboard' && !activeTrip && (
          <div className="max-w-xl mx-auto px-6 py-24 text-center">
            <h1 className="font-display text-xl font-bold">No active trip selected</h1>
            <p className="mt-2 text-sm text-slate-500">Create a new trip plan or pick a saved scenario.</p>
            <button
              type="button"
              onClick={() => setView('planner')}
              className="mt-5 px-5 py-2.5 text-sm font-semibold rounded-lg tm-accent-bg cursor-pointer"
            >
              Open Trip Planner
            </button>
          </div>
        )}

        {view === 'assistant' && (
          <AssistantView
            authToken={authToken}
            trips={trips}
            activeTrip={activeTrip}
            onSelectTrip={(id) => setActiveTripId(id)}
            onUpdateTrip={handleUpdateTrip}
            onOpenDashboard={() => {
              setView('dashboard');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNotify={notify}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {view === 'explore' && (
          <ExploreView
            destinations={EXPLORE_DESTINATIONS}
            preferredCurrency={preferences.preferredCurrency}
            fxRates={fxRates}
            onPlanPrompt={handleStartPrompt}
            onOpenDemoId={(id) => {
              const found = trips.find((t) => t.id === id) || INITIAL_DEMO_TRIPS.find((t) => t.id === id);
              if (found) handleOpenTrip(found);
            }}
          />
        )}

        {view === 'saved' && (
          <SavedTripsView
            trips={trips}
            onOpenTrip={handleOpenTrip}
            onDuplicateTrip={handleDuplicateTrip}
            onToggleFavorite={(trip) => handleUpdateTrip({ ...trip, isFavorite: !trip.isFavorite })}
            onDeleteTrip={handleDeleteTrip}
            onExportIcs={handleExportIcs}
            onShareTrip={handleShareTrip}
            onNewTrip={() => setView('planner')}
          />
        )}

        {view === 'profile' && (
          <ProfileView
            user={user}
            preferences={preferences}
            onSavePreferences={handleSavePreferences}
            onToggleTheme={handleToggleTheme}
            onSignOut={handleSignOut}
          />
        )}

        {view === 'feedback' && (
          <FeedbackView
            authToken={authToken}
            user={user}
            activeTripTitle={activeTrip?.title}
            onNotify={notify}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {view === 'faq' && (
          <FaqView
            onOpenAssistant={() => {
              setView('assistant');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}
      </main>

      {/* Subtle Toast Notifications (never uses window.alert) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg text-xs font-medium shadow-lg border no-print ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : toast.type === 'success'
              ? 'bg-slate-900 text-white border-slate-700 dark:bg-emerald-700 dark:border-emerald-600'
              : 'bg-white text-slate-900 border-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
