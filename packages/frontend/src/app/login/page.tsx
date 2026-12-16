'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';

const INSTITUTIONAL_EMAIL_REGEX = /^[^@]+@paruluniversity\.ac\.in$/;
const ANY_EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** External sign-in is for accounts an Administrator created with a non-university email (external Legal). */
type SignInType = 'institutional' | 'external';
const SIGN_IN_TYPES: ReadonlyArray<{ value: SignInType; label: string }> = [
  { value: 'institutional', label: 'Institutional' },
  { value: 'external', label: 'External' }
];

const ROLE_DASHBOARD_MAP: Record<string, string> = {
  Student: '/student/dashboard',
  Faculty: '/faculty/dashboard',
  Legal: '/legal/dashboard',
  Administrator: '/admin/dashboard'
};

export default function LoginPage() {
  const router = useRouter();
  const [signInType, setSignInType] = useState<SignInType>('institutional');
  const isExternal = signInType === 'external';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [loggedInUser, setLoggedInUser] = useState<{
    fullName: string;
    email: string;
    activeRoles: string[];
    mustChangePassword: boolean;
  } | null>(null);
  const [activeCsrfToken, setActiveCsrfToken] = useState<string>('');

  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const normalizedEmail = email.trim().toLowerCase();
    if (isExternal ? !ANY_EMAIL_REGEX.test(normalizedEmail) : !INSTITUTIONAL_EMAIL_REGEX.test(normalizedEmail)) {
      setStatus('error');
      setErrorMessage(isExternal
        ? 'Please enter a valid email address.'
        : 'Please enter a valid @paruluniversity.ac.in institutional email address.');
      return;
    }

    if (!password) {
      setStatus('error');
      setErrorMessage('Password is required.');
      return;
    }

    setStatus('submitting');
    setErrorMessage('');

    try {
      const csrfRes = await fetch(`${backendUrl}/api/v1/auth/csrf`, {
        method: 'GET',
        credentials: 'include'
      });

      if (!csrfRes.ok) {
        throw new Error('CSRF_BOOTSTRAP_FAILED');
      }

      const csrfData = await csrfRes.json();
      const csrfToken = csrfData?.csrfToken;
      if (!csrfToken || typeof csrfToken !== 'string') {
        throw new Error('INVALID_CSRF_TOKEN');
      }
      setActiveCsrfToken(csrfToken);

      const res = await fetch(`${backendUrl}/api/v1/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken
        },
        body: JSON.stringify({ email: normalizedEmail, password })
      });

      const data = await res.json();

      if (res.ok && data.success && data.user) {
        const roles: string[] = Array.isArray(data.user.activeRoles) ? data.user.activeRoles : [];
        if (data.csrfToken) {
          setActiveCsrfToken(data.csrfToken);
        }

        if (roles.length === 0) {
          setStatus('error');
          setErrorMessage('Your account has no active portal roles assigned. Please contact an administrator.');
          return;
        }

        const mustChangePassword = Boolean(data.user.mustChangePassword);

        setLoggedInUser({
          fullName: data.user.fullName,
          email: data.user.email,
          activeRoles: roles,
          mustChangePassword
        });
        setPassword('');

        setStatus('success');

        if (mustChangePassword) {
          router.replace('/change-password');
          return;
        }

        if (roles.length === 1) {
          const target = ROLE_DASHBOARD_MAP[roles[0]];
          if (target) {
            router.push(target);
          } else {
            setStatus('error');
            setErrorMessage('Assigned portal role is not recognized.');
          }
        }
      } else if (res.status === 429) {
        setStatus('error');
        setErrorMessage(data.detail || 'Too many sign-in attempts. Please wait a moment and try again.');
      } else {
        setStatus('error');
        // The server's wording says "institutional", which would confuse an external user.
        setErrorMessage(isExternal && res.status === 401
          ? 'Invalid email or password.'
          : data.detail || 'Invalid institutional email or password.');
      }
    } catch {
      setStatus('error');
      setErrorMessage('Network error. Unable to contact authentication service. Please check your connection and try again.');
    }
  };

  const handleLogout = async () => {
    try {
      let token = activeCsrfToken;
      if (!token) {
        const csrfRes = await fetch(`${backendUrl}/api/v1/auth/csrf`, {
          method: 'GET',
          credentials: 'include'
        });
        if (csrfRes.ok) {
          const csrfData = await csrfRes.json();
          token = csrfData.csrfToken;
        }
      }

      const res = await fetch(`${backendUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'X-CSRF-Token': token } : {})
        },
        credentials: 'include'
      });

      if (!res.ok) {
        setStatus('error');
        setErrorMessage('Unable to complete logout. Please try again.');
        return;
      }

      setStatus('idle');
      setLoggedInUser(null);
      setPassword('');
      setActiveCsrfToken('');
    } catch {
      setStatus('error');
      setErrorMessage('Network error during logout. Please try again.');
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden font-sans">
      {/* Campus gate background carried over from the legacy portal */}
      <div className="absolute inset-0 z-0" aria-hidden="true" data-testid="login-background">
        <div
          className="w-full h-full bg-cover bg-center bg-no-repeat scale-105"
          style={{ backgroundImage: "url('/images/08.jpg')" }}
        />
        <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]" />
      </div>

      <div className="relative z-10 mx-auto grid min-h-screen w-full max-w-6xl items-center gap-12 px-4 py-8 lg:grid-cols-2">
        <div className="hidden space-y-6 text-white lg:block" data-testid="login-hero">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest backdrop-blur">
            <span className="h-2 w-2 animate-pulse rounded-full bg-primary-400" />
            Secure Institutional Access
          </span>
          <h2 className="font-serif text-6xl font-bold leading-tight xl:text-7xl">
            IPR <span className="italic text-primary-500">CELL</span>
            <br />
            PARUL UNIVERSITY
          </h2>
          <p className="max-w-md text-lg font-medium text-slate-200">
            Disclose your invention, follow it through review and filing, and track it to patent grant.
          </p>
        </div>

        <div className="w-full max-w-md justify-self-center rounded-3xl border border-white/20 bg-white/95 p-6 shadow-2xl backdrop-blur-xl sm:p-8 lg:justify-self-end">
        <div className="flex flex-col items-center text-center mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/parul-logo.png" alt="Parul University" className="mb-3 h-16 w-auto" />
          <h1 className="text-2xl font-bold text-gray-900">Parul University IPR Portal</h1>
          <p className="text-sm text-gray-600 mt-1">
            {isExternal ? 'Sign in with your external account to continue.' : 'Sign in with your institutional account to continue.'}
          </p>
        </div>

        {status === 'success' && loggedInUser ? (
          <div className="text-center space-y-4" data-testid="login-success">
            <div className="text-green-800 bg-green-50 border border-green-200 p-4 rounded-xl">
              <p className="font-semibold">Login Successful</p>
              <p className="text-sm mt-1">Welcome back, {loggedInUser.fullName}!</p>
              <p className="text-xs text-gray-600 mt-1">Active Roles: {loggedInUser.activeRoles.join(', ')}</p>
            </div>

            {loggedInUser.mustChangePassword ? (
              <p className="text-sm font-medium text-amber-700" data-testid="password-change-redirect-notice">
                Password change required. Redirecting to update your temporary password...
              </p>
            ) : loggedInUser.activeRoles.length > 1 ? (
              <div className="space-y-2 text-left" data-testid="role-selection">
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Select Active Portal
                </p>
                <div className="space-y-2">
                  {loggedInUser.activeRoles.map((roleName) => {
                    const href = ROLE_DASHBOARD_MAP[roleName];
                    if (!href) return null;
                    return (
                      <button
                        key={roleName}
                        type="button"
                        onClick={() => router.push(href)}
                        data-testid={`select-role-${roleName}`}
                        className="w-full flex items-center justify-between px-4 py-2.5 bg-primary-50 hover:bg-primary-100 text-primary-800 font-semibold text-sm rounded-lg border border-primary-200 transition"
                      >
                        <span>{roleName} Portal</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              ROLE_DASHBOARD_MAP[loggedInUser.activeRoles[0]] && (
                <Link
                  href={ROLE_DASHBOARD_MAP[loggedInUser.activeRoles[0]]}
                  className="py-2 px-4 bg-brand hover:bg-brand-hover text-white font-medium rounded-lg shadow text-sm inline-block"
                  data-testid="dashboard-link"
                >
                  Go to {loggedInUser.activeRoles[0]} Dashboard
                </Link>
              )
            )}

            <div className="pt-2">
              <button
                type="button"
                onClick={handleLogout}
                className="py-2 px-4 bg-gray-700 hover:bg-gray-800 text-white font-medium rounded-lg shadow text-sm"
                data-testid="logout-button"
              >
                Log Out
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" data-testid="login-form">
            <div role="radiogroup" aria-label="Sign-in type" className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1">
              {SIGN_IN_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={signInType === t.value}
                  disabled={status === 'submitting'}
                  onClick={() => {
                    setSignInType(t.value);
                    setStatus('idle');
                    setErrorMessage('');
                  }}
                  data-testid={`sign-in-type-${t.value}`}
                  className={`rounded-md px-3 py-1.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${signInType === t.value ? 'bg-white text-brand shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
                {isExternal ? 'Email Address' : 'Institutional Email'}
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={isExternal ? 'name@example.com' : 'name@paruluniversity.ac.in'}
                required
                disabled={status === 'submitting'}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:bg-gray-100"
                data-testid="email-input"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                  disabled={status === 'submitting'}
                  className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:bg-gray-100"
                  data-testid="password-input"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  data-testid="toggle-password-visibility"
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-gray-500 hover:text-gray-700 focus:outline-none"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {status === 'error' && (
              <div role="alert" className="text-red-700 text-sm bg-red-50 border border-red-200 p-3 rounded-lg" data-testid="status-error">
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={status === 'submitting'}
              className="w-full py-2.5 px-4 bg-brand hover:bg-brand-hover text-white font-semibold rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:opacity-50 transition"
              data-testid="submit-button"
            >
              {status === 'submitting' ? 'Signing in...' : 'Log In'}
            </button>

            <div className="pt-3 border-t border-gray-100 text-center text-xs text-gray-500 space-y-2">
              <div className={`flex items-center ${isExternal ? 'justify-end' : 'justify-between'}`}>
                {!isExternal && (
                  <Link href="/register" className="text-brand hover:underline font-medium" data-testid="register-link">
                    Register
                  </Link>
                )}
                <Link href="/forgot-password" className="text-gray-500 hover:text-gray-800">
                  Forgot password?
                </Link>
              </div>
            </div>
          </form>
        )}
        </div>
      </div>
    </div>
  );
}
