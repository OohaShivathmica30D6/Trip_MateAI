import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, Moon, Sun, User } from 'lucide-react';
import type {
  AppLanguage,
  AuthUser,
  CurrencyCode,
  DistanceUnit,
  PlanTier,
  TravelPace,
  UserPreferences,
} from '../types/travel';

interface ProviderStatusItem {
  name: string;
  configured: boolean;
  tier: string;
  fallback: string;
}

interface ProfileViewProps {
  user: AuthUser;
  preferences: UserPreferences;
  onSavePreferences: (next: UserPreferences) => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
}

export function ProfileView({
  user,
  preferences,
  onSavePreferences,
  onToggleTheme,
  onSignOut,
}: ProfileViewProps) {
  const [form, setForm] = useState<UserPreferences>(preferences);
  const [providers, setProviders] = useState<ProviderStatusItem[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(preferences);
  }, [preferences]);

  useEffect(() => {
    fetch('/api/providers')
      .then((r) => r.json())
      .then((d) => setProviders(d.providers || []))
      .catch(() => setProviders([]));
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSavePreferences(form);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#0B5FFF] dark:text-[#60A5FA]">
            Personalization & transparency
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Traveler Profile & Settings
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {preferences.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            Switch to {preferences.theme === 'light' ? 'Dark' : 'Light'} Mode
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-red-200 dark:border-red-900/80 bg-white dark:bg-[#111827] text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Signed-in Account Card */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          {user.photoUrl ? (
            <img
              src={user.photoUrl}
              alt={user.name}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="w-11 h-11 rounded-full bg-[#0B5FFF]/10 dark:bg-[#0B5FFF]/20 text-[#0B5FFF] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-50 truncate">
              {user.name}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {user.email || user.phoneNumber || 'Verified traveler'} ·{' '}
              {user.isDemo
                ? 'Demo Traveler session'
                : user.authProvider === 'google'
                ? 'Google account'
                : user.authProvider === 'phone'
                ? 'Verified phone account'
                : 'Member account'}
            </p>
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {user.isDemo
            ? 'Demo trips are shared sample data. Create an account to save private itineraries.'
            : 'Your created trips and preferences are private to your account.'}
        </p>
      </section>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Default Preferences
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="pref-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Display name
            </label>
            <input
              id="pref-name"
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="pref-origin" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Home / default origin
            </label>
            <input
              id="pref-origin"
              type="text"
              value={form.defaultOrigin}
              onChange={(e) => setForm({ ...form, defaultOrigin: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="pref-passport" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Passport nationality
            </label>
            <input
              id="pref-passport"
              type="text"
              value={form.passportNationality}
              onChange={(e) => setForm({ ...form, passportNationality: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="pref-currency" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Preferred currency
            </label>
            <select
              id="pref-currency"
              value={form.preferredCurrency}
              onChange={(e) => setForm({ ...form, preferredCurrency: e.target.value as CurrencyCode })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              {(['INR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'THB', 'AED'] as CurrencyCode[]).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pref-units" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Measurement units
            </label>
            <select
              id="pref-units"
              value={form.distanceUnit}
              onChange={(e) => setForm({ ...form, distanceUnit: e.target.value as DistanceUnit })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="km">Kilometers (km)</option>
              <option value="mi">Miles (mi)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-lang" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Interface language
            </label>
            <select
              id="pref-lang"
              value={form.language}
              onChange={(e) => setForm({ ...form, language: e.target.value as AppLanguage })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="en">English (EN)</option>
              <option value="hi">Hindi (हिन्दी — foundation)</option>
              <option value="fr">French (Français — foundation)</option>
              <option value="ja">Japanese (日本語 — foundation)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-pace" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Default pace
            </label>
            <select
              id="pref-pace"
              value={form.defaultPace}
              onChange={(e) => setForm({ ...form, defaultPace: e.target.value as TravelPace })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="relaxed">Relaxed</option>
              <option value="moderate">Moderate</option>
              <option value="packed">Packed</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-tier" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Default budget tier
            </label>
            <select
              id="pref-tier"
              value={form.defaultTier}
              onChange={(e) => setForm({ ...form, defaultTier: e.target.value as PlanTier })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="budget">Budget</option>
              <option value="balanced">Balanced</option>
              <option value="luxury">Luxury</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-access" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Accessibility default
            </label>
            <input
              id="pref-access"
              type="text"
              value={form.accessibility}
              onChange={(e) => setForm({ ...form, accessibility: e.target.value })}
              placeholder="e.g., step-free access"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={form.preferLiveApis}
            onChange={(e) => setForm({ ...form, preferLiveApis: e.target.checked })}
            className="w-4 h-4 rounded accent-[#0B5FFF]"
          />
          Use keyless live APIs (Open-Meteo weather, Frankfurter FX, OSM geocoding) when planning
        </label>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <span className="text-xs text-emerald-700 dark:text-emerald-400">
            {savedNotice ? 'Preferences saved successfully.' : 'Settings persist across sessions.'}
          </span>
          <button
            type="submit"
            className="px-5 py-2 text-sm font-semibold text-white bg-[#0B5FFF] hover:bg-[#0847C7] rounded-lg cursor-pointer"
          >
            Save Preferences
          </button>
        </div>
      </form>

      {/* Server Provider Capability Overview */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Provider Integration Status
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            All credentials stay strictly server-side. Unavailable providers automatically fall back to clearly labeled Demo Estimates.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6 font-medium">Provider</th>
                <th className="py-3 px-4 font-medium">Tier</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-6 font-medium">Fallback Behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {providers.map((p) => (
                <tr key={p.name}>
                  <td className="py-3 px-6 font-medium text-slate-900 dark:text-slate-100">{p.name}</td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{p.tier}</td>
                  <td className="py-3 px-4 text-xs font-medium">
                    <span className={p.configured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                      {p.configured ? 'Ready' : 'Demo Fallback'}
                    </span>
                  </td>
                  <td className="py-3 px-6 text-xs text-slate-600 dark:text-slate-400">{p.fallback}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
