import { useState, type FormEvent } from 'react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { AlertTriangleIcon, BrandMark, MoonIcon, SunIcon } from '../components/ui/Icons';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ApiError } from '../lib/api';

type LoginTab = 'password' | 'pin';

const DEMO_ACCOUNTS = [
  { label: 'Owner', email: 'owner@spicegarden.in', hint: 'Owner@1234', mode: 'password' as const },
  {
    label: 'Manager',
    email: 'manager@spicegarden.in',
    hint: 'Manager@1234',
    mode: 'password' as const,
  },
  { label: 'Waiter', email: 'waiter@spicegarden.in', hint: 'PIN 1111', mode: 'pin' as const },
  { label: 'Kitchen', email: 'kitchen@spicegarden.in', hint: 'PIN 2222', mode: 'pin' as const },
  { label: 'Cleaner', email: 'cleaner@spicegarden.in', hint: 'PIN 3333', mode: 'pin' as const },
];

export function LoginPage() {
  const { loginWithEmail, loginWithPin } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();

  const [tab, setTab] = useState<LoginTab>('password');
  const [restaurantSlug, setRestaurantSlug] = useState('spice-garden-main');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const slug = restaurantSlug.trim() || undefined;
      if (tab === 'password') {
        await loginWithEmail({ email: email.trim(), password, restaurantSlug: slug });
      } else {
        await loginWithPin({ email: email.trim(), pin: pin.trim(), restaurantSlug: slug });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the server. Please verify the backend API is running.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleKeypadDigit(digit: string) {
    setError(null);
    setPin((prev) => (prev.length < 6 ? prev + digit : prev));
  }

  function handleKeypadBackspace() {
    setPin((prev) => prev.slice(0, -1));
  }

  function applyDemoAccount(account: (typeof DEMO_ACCOUNTS)[number]) {
    setTab(account.mode);
    setEmail(account.email);
    setError(null);
    if (account.mode === 'password') {
      setPassword(account.hint);
      setPin('');
    } else {
      setPin(account.hint.replace('PIN ', ''));
      setPassword('');
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4 py-10 dark:bg-neutral-950">
      {/* Theme switch */}
      <div className="absolute top-4 right-4">
        <Button variant="outline" size="sm" onClick={toggleTheme}>
          {resolvedTheme === 'dark' ? (
            <SunIcon className="h-3.5 w-3.5" />
          ) : (
            <MoonIcon className="h-3.5 w-3.5" />
          )}
          <span>{resolvedTheme === 'dark' ? 'Light' : 'Dark'}</span>
        </Button>
      </div>

      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-950 text-white shadow-sm dark:bg-white dark:text-neutral-950">
            <BrandMark className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            SRMS Staff Console
          </h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Sign in with your email and password or floor staff PIN.
          </p>
        </div>

        <Card className="p-6 shadow-sm">
          {/* Tabs */}
          <div
            className="mb-5 grid grid-cols-2 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'password'}
              onClick={() => {
                setTab('password');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                tab === 'password'
                  ? 'bg-white text-neutral-950 shadow-sm dark:bg-neutral-950 dark:text-neutral-50'
                  : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              Email &amp; Password
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'pin'}
              onClick={() => {
                setTab('pin');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                tab === 'pin'
                  ? 'bg-white text-neutral-950 shadow-sm dark:bg-neutral-950 dark:text-neutral-50'
                  : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              Quick PIN
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="login-outlet"
                className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
              >
                Outlet slug
              </label>
              <input
                id="login-outlet"
                type="text"
                value={restaurantSlug}
                onChange={(e) => setRestaurantSlug(e.target.value)}
                placeholder="spice-garden-main"
                className="h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white"
              />
            </div>

            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
              >
                Staff email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={tab === 'password' ? 'owner@spicegarden.in' : 'waiter@spicegarden.in'}
                className="h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white"
              />
            </div>

            {tab === 'password' ? (
              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white"
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="login-pin"
                  className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
                >
                  4–6 digit PIN
                </label>
                <input
                  id="login-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••"
                  className="tabular-nums h-11 w-full rounded-lg border border-neutral-200 bg-white px-3 text-center text-lg tracking-[0.4em] text-neutral-950 placeholder:tracking-normal placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white"
                />
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Del'].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        if (key === 'Clear') setPin('');
                        else if (key === 'Del') handleKeypadBackspace();
                        else handleKeypadDigit(key);
                      }}
                      className="h-10 rounded-lg border border-neutral-200 bg-neutral-50 text-sm font-medium text-neutral-900 transition-colors hover:bg-neutral-100 active:bg-neutral-200 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100 dark:hover:bg-neutral-800"
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-neutral-950 bg-neutral-100 px-3 py-2.5 text-xs text-neutral-950 dark:border-neutral-200 dark:bg-neutral-800 dark:text-neutral-50"
              >
                <AlertTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <Button type="submit" size="lg" loading={submitting} className="w-full">
              Sign in
            </Button>
          </form>
        </Card>

        {/* Dev quick-fill helper for seeded accounts */}
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Seeded Demo Accounts
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => applyDemoAccount(acc)}
                className="rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-950 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:border-white dark:hover:text-white"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
