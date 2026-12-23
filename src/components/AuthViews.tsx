import { useState, useEffect, type FormEvent } from 'react';
import { ArrowLeft, ShieldAlert, MapPin, Users, PhoneCall, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './ui/BrandMark';
import { PWAInstallButton } from './ui/PWAInstallButton';
import type { AuthView } from '../types';
import heroImage from '../assets/images/narishield_hero_safety_1798018324252.jpg';

interface AuthViewsProps {
  view: AuthView;
  onChangeView: (view: AuthView) => void;
  resetToken: string;
  onResetTokenConsumed: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

function GoogleMark() {
  return (
    <svg className="h-4.5 w-4.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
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

export function AuthViews({
  view,
  onChangeView,
  resetToken,
  onResetTokenConsumed,
  onNotify,
}: AuthViewsProps) {
  const { login, loginWithGoogle, register, requestPasswordReset, verifyResetToken, resetPassword } = useAuth();
  const [heroError, setHeroError] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState('');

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

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotResult, setForgotResult] = useState<{ emailConfigured: boolean; message: string } | null>(null);

  // Reset password state
  const [resetCheckState, setResetCheckState] = useState<'checking' | 'valid' | 'invalid'>('checking');
  const [resetInvalidMsg, setResetInvalidMsg] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');

  useEffect(() => {
    setGoogleError('');
  }, [view]);

  useEffect(() => {
    if (view !== 'reset') return;
    if (!resetToken) {
      setResetCheckState('invalid');
      setResetInvalidMsg('No reset token found. Request a fresh password reset link.');
      return;
    }
    let cancelled = false;
    setResetCheckState('checking');
    void verifyResetToken(resetToken)
      .then((res) => {
        if (cancelled) return;
        if (res.valid) {
          setResetCheckState('valid');
        } else {
          setResetCheckState('invalid');
          setResetInvalidMsg(res.message || 'This reset link is invalid or has expired.');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setResetCheckState('invalid');
        setResetInvalidMsg('Could not verify reset link right now. Please try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [view, resetToken, verifyResetToken]);

  const handleGoogleSignIn = async () => {
    setGoogleError('');
    setLoginErrors((prev) => ({ ...prev, form: undefined }));
    setRegErrors((prev) => ({ ...prev, form: '' }));
    setGoogleBusy(true);
    try {
      const { isNewUser } = await loginWithGoogle();
      onNotify(
        'success',
        isNewUser
          ? 'Welcome to NariShield! Add your phone number and trusted contacts.'
          : 'Signed in with Google.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed. Please try again.';
      setGoogleError(msg);
    } finally {
      setGoogleBusy(false);
    }
  };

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

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotResult(null);
    const cleaned = forgotEmail.trim().toLowerCase();
    if (!cleaned || !/^\S+@\S+\.\S+$/.test(cleaned)) {
      setForgotError('Enter a valid email address.');
      return;
    }
    setForgotBusy(true);
    try {
      const res = await requestPasswordReset(cleaned);
      setForgotResult(res);
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Could not send reset request.');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setResetError('');
    if (resetNewPw.length < 6) {
      setResetError('Password must be at least 6 characters.');
      return;
    }
    if (resetNewPw !== resetConfirmPw) {
      setResetError('Passwords do not match.');
      return;
    }
    setResetBusy(true);
    try {
      const msg = await resetPassword(resetToken, resetNewPw);
      setResetNewPw('');
      setResetConfirmPw('');
      onResetTokenConsumed();
      onNotify('success', msg);
      onChangeView('login');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setResetBusy(false);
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

                  <div className="mt-6 space-y-4">
                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={googleBusy || loginBusy}
                      className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-line bg-canvas px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60"
                    >
                      <GoogleMark />
                      {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
                    </button>

                    {googleError && (
                      <p role="alert" className="text-xs font-medium text-signal">
                        {googleError}
                      </p>
                    )}

                    <div className="flex items-center gap-3">
                      <span className="h-px flex-1 bg-line" />
                      <span className="text-xs font-medium text-muted">or sign in with email</span>
                      <span className="h-px flex-1 bg-line" />
                    </div>
                  </div>

                  <form onSubmit={handleLogin} noValidate className="mt-4 space-y-4">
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
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label htmlFor="login-password" className="block text-xs font-semibold text-ink">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(loginEmail.trim());
                            setForgotError('');
                            setForgotResult(null);
                            onChangeView('forgot');
                          }}
                          className="text-xs font-semibold text-plum hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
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
                          Forgot your password? Use{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setForgotEmail(loginEmail.trim());
                              setForgotResult(null);
                              onChangeView('forgot');
                            }}
                            className="font-semibold text-plum underline"
                          >
                            Forgot password
                          </button>{' '}
                          or sign in with Google above.
                        </p>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loginBusy || googleBusy}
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

                  <div className="mt-6 space-y-4">
                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={googleBusy || regBusy}
                      className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-line bg-canvas px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60"
                    >
                      <GoogleMark />
                      {googleBusy ? 'Connecting to Google...' : 'Sign up with Google'}
                    </button>

                    {googleError && (
                      <p role="alert" className="text-xs font-medium text-signal">
                        {googleError}
                      </p>
                    )}

                    <div className="flex items-center gap-3">
                      <span className="h-px flex-1 bg-line" />
                      <span className="text-xs font-medium text-muted">or create with email</span>
                      <span className="h-px flex-1 bg-line" />
                    </div>
                  </div>

                  <form onSubmit={handleRegister} noValidate className="mt-4 space-y-4">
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
                      disabled={regBusy || googleBusy}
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

            {view === 'forgot' && (
              <div className="mx-auto w-full max-w-md lg:mx-0">
                <button
                  type="button"
                  onClick={() => onChangeView('login')}
                  className="mb-6 inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-ink"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </button>

                <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
                    Reset your password
                  </h1>
                  <p className="mt-1.5 text-sm text-muted">
                    Enter your account email and we will send a secure reset link.
                  </p>

                  <form onSubmit={handleForgotSubmit} noValidate className="mt-6 space-y-4">
                    <div>
                      <label htmlFor="forgot-email" className="mb-1.5 block text-xs font-semibold text-ink">
                        Email address
                      </label>
                      <input
                        id="forgot-email"
                        type="email"
                        autoComplete="email"
                        value={forgotEmail}
                        onChange={(e) => {
                          setForgotEmail(e.target.value);
                          setForgotError('');
                        }}
                        placeholder="you@example.com"
                        className={`min-h-[46px] w-full rounded-xl border bg-canvas px-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface ${
                          forgotError ? 'border-signal' : 'border-line'
                        }`}
                      />
                      {forgotError && <p className="mt-1 text-xs font-medium text-signal">{forgotError}</p>}
                    </div>

                    {forgotResult && (
                      <div
                        role="status"
                        className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                          forgotResult.emailConfigured
                            ? 'border-safe/30 bg-safe-soft text-ink'
                            : 'border-caution/30 bg-caution-soft text-ink'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {forgotResult.emailConfigured && (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-safe" />
                          )}
                          <p>{forgotResult.message}</p>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={forgotBusy}
                      className="min-h-[48px] w-full rounded-xl bg-plum px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60"
                    >
                      {forgotBusy ? 'Sending link...' : 'Send Reset Link'}
                    </button>
                  </form>

                  <div className="mt-5 space-y-3 border-t border-line pt-5">
                    <p className="text-center text-xs text-muted">
                      Prefer never to remember a password?
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={googleBusy}
                      className="flex min-h-[44px] w-full items-center justify-center gap-3 rounded-xl border border-line bg-canvas px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60"
                    >
                      <GoogleMark />
                      {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
                    </button>
                    {googleError && (
                      <p role="alert" className="text-xs font-medium text-signal">
                        {googleError}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {view === 'reset' && (
              <div className="mx-auto w-full max-w-md lg:mx-0">
                <button
                  type="button"
                  onClick={() => {
                    onResetTokenConsumed();
                    onChangeView('login');
                  }}
                  className="mb-6 inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-ink"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </button>

                <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
                    Choose a new password
                  </h1>
                  <p className="mt-1.5 text-sm text-muted">
                    Set a strong password of at least 6 characters for your account.
                  </p>

                  {resetCheckState === 'checking' && (
                    <p className="mt-6 text-sm text-muted">Verifying your reset link...</p>
                  )}

                  {resetCheckState === 'invalid' && (
                    <div className="mt-6 space-y-4">
                      <div
                        role="alert"
                        className="rounded-xl border border-signal/30 bg-signal-soft px-4 py-3 text-xs leading-relaxed text-signal"
                      >
                        {resetInvalidMsg}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onResetTokenConsumed();
                          onChangeView('forgot');
                        }}
                        className="min-h-[46px] w-full rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-plum-hover"
                      >
                        Request a New Link
                      </button>
                    </div>
                  )}

                  {resetCheckState === 'valid' && (
                    <form onSubmit={handleResetSubmit} noValidate className="mt-6 space-y-4">
                      <div>
                        <label htmlFor="reset-pw" className="mb-1.5 block text-xs font-semibold text-ink">
                          New password
                        </label>
                        <div className="relative">
                          <input
                            id="reset-pw"
                            type={showResetPw ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={resetNewPw}
                            onChange={(e) => {
                              setResetNewPw(e.target.value);
                              setResetError('');
                            }}
                            placeholder="Min. 6 characters"
                            className="min-h-[46px] w-full rounded-xl border border-line bg-canvas px-4 pr-11 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface"
                          />
                          <button
                            type="button"
                            onClick={() => setShowResetPw((v) => !v)}
                            aria-label={showResetPw ? 'Hide password' : 'Show password'}
                            className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-ink"
                          >
                            {showResetPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="reset-confirm" className="mb-1.5 block text-xs font-semibold text-ink">
                          Confirm new password
                        </label>
                        <input
                          id="reset-confirm"
                          type={showResetPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={resetConfirmPw}
                          onChange={(e) => {
                            setResetConfirmPw(e.target.value);
                            setResetError('');
                          }}
                          placeholder="Repeat new password"
                          className="min-h-[46px] w-full rounded-xl border border-line bg-canvas px-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface"
                        />
                      </div>

                      {resetError && <p className="text-xs font-medium text-signal">{resetError}</p>}

                      <button
                        type="submit"
                        disabled={resetBusy}
                        className="min-h-[48px] w-full rounded-xl bg-plum px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60"
                      >
                        {resetBusy ? 'Resetting password...' : 'Save New Password'}
                      </button>
                    </form>
                  )}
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
