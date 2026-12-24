import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Moon,
  Sun,
} from 'lucide-react';
import { MEDIA_ASSETS } from '../data/demoTrips';
import { signInWithGooglePopup, signOutFirebase } from '../firebase';
import type { AuthUser } from '../types/travel';
import { mapFirebaseAuthError } from '../utils/phone';
import { ImageWithFallback } from './ImageWithFallback';

interface LoginViewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (payload: { token: string; user: AuthUser }) => void;
  notice?: string | null;
}

type EmailMode = 'login' | 'signup';

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24A7.19 7.19 0 0 1 4.9 12c0-.78.14-1.54.38-2.24V6.62H1.29A11.99 11.99 0 0 0 0 12c0 1.93.46 3.77 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginView({
  theme,
  onToggleTheme,
  onAuthenticated,
  notice,
}: LoginViewProps) {
  const [emailMode, setEmailMode] = useState<EmailMode>('login');

  // Email/password fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Loading & feedback
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exchangeFirebaseToken = async (idToken: string) => {
    const res = await fetch('/api/auth/firebase', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: AuthUser;
      error?: string;
    };
    if (!res.ok || !data.token || !data.user) {
      await signOutFirebase();
      throw new Error(data.error || 'Server could not verify your sign-in. Please try again.');
    }
    onAuthenticated({ token: data.token, user: data.user });
  };

  const switchEmailMode = (next: EmailMode) => {
    setEmailMode(next);
    setError(null);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const { idToken } = await signInWithGooglePopup();
      await exchangeFirebaseToken(idToken);
    } catch (err) {
      setError(mapFirebaseAuthError(err, 'google'));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (emailMode === 'signup' && trimmedName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (emailMode === 'signup' && password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (emailMode === 'login' && !password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = emailMode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const body =
        emailMode === 'signup'
          ? { name: trimmedName, email: trimmedEmail, password }
          : { email: trimmedEmail, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };

      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Unable to sign in right now. Please try again.');
        return;
      }

      onAuthenticated({ token: data.token, user: data.user });
    } catch {
      setError('Network error while connecting to the server. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoAccess = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await fetch('/api/auth/demo', { method: 'POST', credentials: 'include' });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Demo access is temporarily unavailable.');
        return;
      }
      onAuthenticated({ token: data.token, user: data.user });
    } catch {
      setError('Network error while starting demo session. Please retry.');
    } finally {
      setDemoLoading(false);
    }
  };

  const busy = submitting || googleLoading || demoLoading;

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-2 items-stretch bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F8FAFC] transition-colors">
      {/* Left: Editorial Destination Showcase (desktop) */}
      <aside className="relative hidden lg:flex flex-col justify-between p-10 xl:p-12 overflow-hidden bg-slate-900">
        <ImageWithFallback
          src={MEDIA_ASSETS.hero}
          alt="Sunlit coastal mountain highway at golden hour"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/40"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <span className="font-display text-xl font-bold tracking-tight text-white">
            TripMate AI
          </span>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <div className="space-y-3">
            <h1 className="font-display text-4xl font-bold tracking-tight leading-[1.1] text-white">
              Plan every leg, stay, and day in one place.
            </h1>
            <p className="text-sm sm:text-base text-slate-200/95 leading-relaxed">
              Sign in with Google or email to save personal itineraries and collaborate with ten coordinated travel agents.
            </p>
          </div>

          <ul className="space-y-2.5 text-sm text-slate-100/90">
            <li className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
              <span>Domestic &amp; international trips with transparent budgets</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
              <span>Interactive maps, weather forecasts, and visa checklists</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
              <span>Verified Google, Email &amp; Demo Mode sign-in</span>
            </li>
          </ul>
        </div>

        <p className="relative z-10 text-xs text-slate-300/80">
          TripMate AI · Multi-Agent Travel Planning Workspace
        </p>
      </aside>

      {/* Right: Auth Card */}
      <main className="relative flex flex-col justify-between p-6 sm:p-10 lg:p-12">
        <div className="flex items-center justify-between gap-4">
          <span className="lg:hidden font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
            TripMate AI
          </span>
          <span className="hidden lg:inline-block" aria-hidden="true" />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-6 sm:my-10">
          <div className="mb-5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {emailMode === 'login' ? 'Welcome back' : 'Create your account'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              {emailMode === 'login'
                ? 'Sign in to access your saved trips and planner.'
                : 'Start planning domestic and international trips in minutes.'}
            </p>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-7 shadow-sm space-y-5">
            {/* Primary Quick Sign-In: Google */}
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {googleLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Connecting to Google...</span>
                </>
              ) : (
                <>
                  <GoogleMark />
                  <span>Continue with Google</span>
                </>
              )}
            </button>

            <div className="relative">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-white dark:bg-[#111827] px-3 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  or continue with email
                </span>
              </div>
            </div>

            {notice && !error && (
              <div
                role="status"
                className="px-3.5 py-2.5 rounded-lg bg-[#0B5FFF]/8 border border-[#0B5FFF]/25 text-xs text-slate-800 dark:text-slate-200"
              >
                {notice}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleEmailSubmit} noValidate className="space-y-4">
              {emailMode === 'signup' && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Priya Nair"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Email address
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={emailMode === 'signup' ? 'Minimum 8 characters' : 'Enter your password'}
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0B5FFF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B5FFF] hover:bg-[#0847C7] disabled:opacity-60 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0B5FFF]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{emailMode === 'signup' ? 'Creating account...' : 'Signing in...'}</span>
                  </>
                ) : (
                  <>
                    <span>{emailMode === 'signup' ? 'Create Account' : 'Sign In'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <p className="text-center text-xs text-slate-600 dark:text-slate-400">
                {emailMode === 'login' ? (
                  <>
                    New to TripMate AI?{' '}
                    <button
                      type="button"
                      onClick={() => switchEmailMode('signup')}
                      className="font-semibold text-[#0B5FFF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      Create an account
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchEmailMode('login')}
                      className="font-semibold text-[#0B5FFF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      Sign in
                    </button>
                  </>
                )}
              </p>
            </form>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleDemoAccess}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {demoLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Opening demo workspace...</span>
                  </>
                ) : (
                  <span>Continue as Demo Traveler</span>
                )}
              </button>
              <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 leading-snug">
                Demo access loads sample trips with deterministic estimates and no external credentials required.
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-center lg:text-left text-slate-500 dark:text-slate-400">
          Sessions are verified by the server and persist securely until you sign out.
        </p>
      </main>
    </div>
  );
}
