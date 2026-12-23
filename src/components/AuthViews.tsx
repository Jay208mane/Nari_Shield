import { useState, type FormEvent } from 'react';
import { ArrowLeft, ShieldAlert, MapPin, Users, PhoneCall, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './ui/BrandMark';
import { PWAInstallButton } from './ui/PWAInstallButton';
import type { AuthView } from '../types';
import heroImage from '../assets/images/narishield_hero_safety_1798018324252.jpg';

interface AuthViewsProps {
  view: AuthView;
  onChangeView: (view: AuthView) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const FEATURES = [
  {
    icon: ShieldAlert,
    title: 'One-tap SOS alert',
    desc: 'Cancelable countdown records your incident and alerts trusted contacts with coordinates.',
  },
  {
    icon: MapPin,
    title: 'Live location sharing',
    desc: 'Share exact GPS coordinates and accuracy with one click via link or device share sheet.',
  },
  {
    icon: PhoneCall,
    title: 'Police & helplines',
    desc: 'Direct dial access to 112 and 1091 alongside nearby police station lookup.',
  },
  {
    icon: Users,
    title: 'Trusted contacts',
    desc: 'Maintain an organized circle of family and friends ready to reach when you need them.',
  },
];

export function AuthViews({ view, onChangeView, onNotify }: AuthViewsProps) {
  const { login, register } = useAuth();
  const [heroError, setHeroError] = useState(false);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginErrors, setLoginErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [loginBusy, setLoginBusy] = useState(false);

  // Register state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [showRegPw, setShowRegPw] = useState(false);
  const [regErrors, setRegErrors] = useState<Record<string, string>>({});
  const [regBusy, setRegBusy] = useState(false);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    const errs: { email?: string; password?: string } = {};
    if (!loginEmail.trim() || !/^\S+@\S+\.\S+$/.test(loginEmail.trim())) {
      errs.email = 'Enter a valid email address.';
    }
    if (!loginPassword) {
      errs.password = 'Enter your password.';
    }
    setLoginErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoginBusy(true);
    try {
      await login(loginEmail.trim().toLowerCase(), loginPassword);
      onNotify('success', 'Signed in to NariShield.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in. Please try again.';
      setLoginErrors({ form: msg });
    } finally {
      setLoginBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (regName.trim().length < 2) errs.name = 'Full name must be at least 2 characters.';
    if (!/^\S+@\S+\.\S+$/.test(regEmail.trim())) errs.email = 'Enter a valid email address.';
    const cleanPhone = regPhone.trim().replace(/[\s-]/g, '');
    if (!/^\+?[0-9]{7,15}$/.test(cleanPhone)) errs.phone = 'Enter a valid phone number (7–15 digits).';
    if (regPassword.length < 6) errs.password = 'Password must be at least 6 characters.';
    if (regConfirm !== regPassword) errs.confirm = 'Passwords do not match.';
    setRegErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setRegBusy(true);
    try {
      await register(regName.trim(), regEmail.trim().toLowerCase(), cleanPhone, regPassword);
      onNotify('success', 'Welcome to NariShield. Add your trusted contacts first.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed. Please try again.';
      setRegErrors({ form: msg });
    } finally {
      setRegBusy(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-canvas text-ink">
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => onChangeView('welcome')}
            className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            <BrandMark className="h-7 w-7" />
            NariShield
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-muted">
            <button
              type="button"
              onClick={() => onChangeView('welcome')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-ink ${
                view === 'welcome' ? 'text-ink underline underline-offset-8 decoration-plum decoration-2' : ''
              }`}
            >
              Overview
            </button>
            <a
              href="tel:112"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-ink"
            >
              Emergency 112
            </a>
            <a
              href="tel:1091"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-ink"
            >
              Helpline 1091
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <PWAInstallButton variant="header-icon" />
            <button
              type="button"
              onClick={() => onChangeView(view === 'login' ? 'register' : 'login')}
              className="min-h-[40px] rounded-xl bg-plum px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap shrink-0"
            >
              {view === 'login' ? 'Create Account' : 'Sign In'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="grid items-stretch gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Left Hero / Form Column */}
          <div className="flex flex-col justify-center lg:col-span-7">
            {view === 'welcome' && (
              <div className="space-y-8">
                <div className="space-y-4">
                  <p className="text-sm font-medium text-plum">
                    Personal safety · Ready when every second matters
                  </p>
                  <h1 className="text-balance font-display text-4xl font-bold leading-[1.1] tracking-tight text-ink sm:text-5xl">
                    Calm protection in your pocket, day or night.
                  </h1>
                  <p className="max-w-xl text-base leading-relaxed text-muted">
                    NariShield keeps your emergency contacts, live GPS coordinates, nearby police stations,
                    and instant SOS alerts one tap away—across desktop and mobile browsers.
                  </p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => onChangeView('register')}
                    className="min-h-[48px] rounded-xl bg-plum px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap"
                  >
                    Create Free Account
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeView('login')}
                    className="min-h-[48px] rounded-xl border border-line bg-surface px-7 py-3 text-sm font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap"
                  >
                    Sign In
                  </button>
                </div>

                <div className="grid gap-5 border-t border-line pt-8 sm:grid-cols-2">
                  {FEATURES.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.title} className="flex items-start gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-plum-soft text-plum">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="space-y-1">
                          <h2 className="text-sm font-semibold text-ink">{item.title}</h2>
                          <p className="text-xs leading-relaxed text-muted">{item.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {view === 'login' && (
              <div className="mx-auto w-full max-w-md lg:mx-0">
                <button
                  type="button"
                  onClick={() => onChangeView('welcome')}
                  className="mb-6 inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-ink"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to overview
                </button>

                <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
                    Sign in to NariShield
                  </h1>
                  <p className="mt-1.5 text-sm text-muted">
                    Access your trusted contacts, live location, and emergency alerts.
                  </p>

                  <form onSubmit={handleLogin} noValidate className="mt-6 space-y-4">
                    <div>
                      <label htmlFor="login-email" className="mb-1.5 block text-xs font-semibold text-ink">
                        Email address
                      </label>
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => {
                          setLoginEmail(e.target.value);
                          setLoginErrors((prev) => ({ ...prev, email: undefined, form: undefined }));
                        }}
                        placeholder="you@example.com"
                        className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 text-sm text-ink transition-colors placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                          loginErrors.email ? 'border-signal' : 'border-line'
                        }`}
                      />
                      {loginErrors.email && (
                        <p className="mt-1 text-xs font-medium text-signal">{loginErrors.email}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="login-password" className="mb-1.5 block text-xs font-semibold text-ink">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="login-password"
                          type={showLoginPw ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={loginPassword}
                          onChange={(e) => {
                            setLoginPassword(e.target.value);
                            setLoginErrors((prev) => ({ ...prev, password: undefined, form: undefined }));
                          }}
                          placeholder="Enter your password"
                          className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 pr-11 text-sm text-ink transition-colors placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                            loginErrors.password ? 'border-signal' : 'border-line'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPw((v) => !v)}
                          aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-ink"
                        >
                          {showLoginPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {loginErrors.password && (
                        <p className="mt-1 text-xs font-medium text-signal">{loginErrors.password}</p>
                      )}
                    </div>

                    {loginErrors.form && (
                      <div
                        role="alert"
                        className="rounded-xl border border-signal/30 bg-signal-soft px-4 py-3 text-xs leading-relaxed text-signal"
                      >
                        <p className="font-semibold">{loginErrors.form}</p>
                        <p className="mt-1 text-ink/75">
                          If this account was created in your earlier MongoDB backend or before persistent storage was enabled, register it once using{' '}
                          <button
                            type="button"
                            onClick={() => onChangeView('register')}
                            className="font-semibold text-plum underline"
                          >
                            Create an account
                          </button>{' '}
                          and it will stay saved across restarts.
                        </p>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loginBusy}
                      className="min-h-[48px] w-full rounded-xl bg-plum px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60"
                    >
                      {loginBusy ? 'Signing in...' : 'Sign In'}
                    </button>
                  </form>

                  <p className="mt-6 text-center text-sm text-muted">
                    New to NariShield?{' '}
                    <button
                      type="button"
                      onClick={() => onChangeView('register')}
                      className="font-semibold text-plum hover:underline"
                    >
                      Create an account
                    </button>
                  </p>
                </div>
              </div>
            )}

            {view === 'register' && (
              <div className="mx-auto w-full max-w-md lg:mx-0">
                <button
                  type="button"
                  onClick={() => onChangeView('welcome')}
                  className="mb-6 inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-ink"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to overview
                </button>

                <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
                    Create your safety account
                  </h1>
                  <p className="mt-1.5 text-sm text-muted">
                    Set up your personal profile in under a minute.
                  </p>

                  <form onSubmit={handleRegister} noValidate className="mt-6 space-y-4">
                    <div>
                      <label htmlFor="reg-name" className="mb-1.5 block text-xs font-semibold text-ink">
                        Full name
                      </label>
                      <input
                        id="reg-name"
                        type="text"
                        autoComplete="name"
                        value={regName}
                        onChange={(e) => {
                          setRegName(e.target.value);
                          setRegErrors((prev) => ({ ...prev, name: '', form: '' }));
                        }}
                        placeholder="Priya Sharma"
                        className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                          regErrors.name ? 'border-signal' : 'border-line'
                        }`}
                      />
                      {regErrors.name && <p className="mt-1 text-xs font-medium text-signal">{regErrors.name}</p>}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="reg-email" className="mb-1.5 block text-xs font-semibold text-ink">
                          Email address
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          autoComplete="email"
                          value={regEmail}
                          onChange={(e) => {
                            setRegEmail(e.target.value);
                            setRegErrors((prev) => ({ ...prev, email: '', form: '' }));
                          }}
                          placeholder="you@example.com"
                          className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                            regErrors.email ? 'border-signal' : 'border-line'
                          }`}
                        />
                        {regErrors.email && <p className="mt-1 text-xs font-medium text-signal">{regErrors.email}</p>}
                      </div>

                      <div>
                        <label htmlFor="reg-phone" className="mb-1.5 block text-xs font-semibold text-ink">
                          Phone number
                        </label>
                        <input
                          id="reg-phone"
                          type="tel"
                          autoComplete="tel"
                          value={regPhone}
                          onChange={(e) => {
                            setRegPhone(e.target.value);
                            setRegErrors((prev) => ({ ...prev, phone: '', form: '' }));
                          }}
                          placeholder="9876543210"
                          className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 font-mono text-sm tabular-nums text-ink placeholder:font-sans placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                            regErrors.phone ? 'border-signal' : 'border-line'
                          }`}
                        />
                        {regErrors.phone && <p className="mt-1 text-xs font-medium text-signal">{regErrors.phone}</p>}
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="reg-password" className="mb-1.5 block text-xs font-semibold text-ink">
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="reg-password"
                            type={showRegPw ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={regPassword}
                            onChange={(e) => {
                              setRegPassword(e.target.value);
                              setRegErrors((prev) => ({ ...prev, password: '', form: '' }));
                            }}
                            placeholder="Min. 6 chars"
                            className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 pr-10 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                              regErrors.password ? 'border-signal' : 'border-line'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPw((v) => !v)}
                            aria-label={showRegPw ? 'Hide password' : 'Show password'}
                            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-ink"
                          >
                            {showRegPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        {regErrors.password && (
                          <p className="mt-1 text-xs font-medium text-signal">{regErrors.password}</p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="reg-confirm" className="mb-1.5 block text-xs font-semibold text-ink">
                          Confirm password
                        </label>
                        <input
                          id="reg-confirm"
                          type={showRegPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={regConfirm}
                          onChange={(e) => {
                            setRegConfirm(e.target.value);
                            setRegErrors((prev) => ({ ...prev, confirm: '', form: '' }));
                          }}
                          placeholder="Repeat password"
                          className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                            regErrors.confirm ? 'border-signal' : 'border-line'
                          }`}
                        />
                        {regErrors.confirm && (
                          <p className="mt-1 text-xs font-medium text-signal">{regErrors.confirm}</p>
                        )}
                      </div>
                    </div>

                    {regErrors.form && (
                      <div
                        role="alert"
                        className="rounded-xl border border-signal/30 bg-signal-soft px-4 py-3 text-xs font-medium text-signal"
                      >
                        {regErrors.form}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={regBusy}
                      className="min-h-[48px] w-full rounded-xl bg-plum px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60"
                    >
                      {regBusy ? 'Creating account...' : 'Create Account'}
                    </button>
                  </form>

                  <p className="mt-6 text-center text-sm text-muted">
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => onChangeView('login')}
                      className="font-semibold text-plum hover:underline"
                    >
                      Sign in
                    </button>
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Right Editorial Photography Panel */}
          <div className="lg:col-span-5">
            <div className="relative h-72 overflow-hidden rounded-3xl border border-line bg-plum-soft sm:h-96 lg:h-full lg:min-h-[540px]">
              {!heroError ? (
                <img
                  src={heroImage}
                  alt="Woman walking confidently along a well-lit city promenade at dusk"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroError(true)}
                  className="h-full w-full object-cover object-center"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#8B1A4A] to-[#2E1628] p-8 text-center text-white">
                  <BrandMark className="mb-4 h-16 w-16" />
                  <p className="font-display text-2xl font-bold">NariShield</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#1F181D]/85 via-[#1F181D]/20 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-8">
                <p className="font-display text-xl font-semibold leading-snug">
                  Immediate help when you need it, quiet assurance when you don&apos;t.
                </p>
                <p className="mt-2 text-xs text-white/80">
                  National Emergency 112 · Women Helpline 1091 · Distress 181
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
