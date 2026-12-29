'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  FileText,
  PlusCircle,
  Users,
  CheckSquare,
  Clock,
  HelpCircle,
  LifeBuoy,
  Library,
  Bell,
  User,
  Layers,
  Award,
  BookOpen,
  FileCheck,
  Send,
  Eye,
  Scale,
  FolderLock,
  History,
  BarChart3,
  Building,
  Menu,
  X,
  LogOut,
  Mail
} from 'lucide-react';
import { NotificationBell } from '../notifications/NotificationBell';
import { AppFooter } from './AppFooter';

export type PortalRoleType = 'Student' | 'Faculty' | 'Legal' | 'Administrator';

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
  section?: string;
  disabled?: boolean;
}

interface PortalShellUser {
  fullName?: string;
  email?: string;
}

interface PortalShellProps {
  role: PortalRoleType;
  currentPath: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  isBackendConnected?: boolean;
  user?: PortalShellUser | null;
}

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes of inactivity

export function PortalShell({
  role,
  currentPath,
  title,
  subtitle,
  actions,
  children,
  isBackendConnected = false,
  user = null
}: PortalShellProps) {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [logoutError, setLogoutError] = useState<string>('');
  const [loggingOut, setLoggingOut] = useState(false);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);

  const displayName = user?.fullName || `${role} User`;
  const displayEmail = user?.email || '';
  const avatarInitials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || role[0];

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError('');
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';
    try {
      const csrfRes = await fetch(`${backendUrl}/api/v1/auth/csrf`, {
        method: 'GET',
        credentials: 'include'
      });
      if (!csrfRes.ok) {
        setLogoutError('Unable to initialize logout security token.');
        return;
      }
      const csrfData = await csrfRes.json();
      const csrfToken = csrfData?.csrfToken;
      if (!csrfToken) {
        setLogoutError('Missing CSRF token for logout.');
        return;
      }

      const logoutRes = await fetch(`${backendUrl}/api/v1/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken
        }
      });

      if (!logoutRes.ok) {
        setLogoutError('Logout request failed. Session may still be active.');
        return;
      }

      router.push('/login');
    } catch {
      setLogoutError('Network error during logout. Please try again.');
    } finally {
      setLoggingOut(false);
    }
  };


  const logoutRef = useRef<() => Promise<void>>(async () => {});
  logoutRef.current = handleLogout;

  useEffect(() => {
    if (typeof window === 'undefined' || process.env.NODE_ENV === 'test') return;
    let timer: ReturnType<typeof setTimeout>;
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void logoutRef.current();
      }, IDLE_TIMEOUT_MS);
    };
    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, []);

  const portalLabels: Record<PortalRoleType, string> = {
    Student: 'Student Portal',
    Faculty: 'Faculty Portal',
    Legal: 'Legal & Patent Portal',
    Administrator: 'Admin Governance'
  };
  const supportRoutes: Partial<Record<PortalRoleType, string>> = {
    Student: '/student/support',
    Faculty: '/faculty/support',
    Legal: '/legal/support',
    Administrator: '/admin/support'
  };
  const portalLabel = portalLabels[role];
  const supportHref = supportRoutes[role];

  const navigationConfig: Record<PortalRoleType, NavItem[]> = {
    Student: [
      { name: 'Dashboard', href: '/student/dashboard', icon: Layers },
      { name: 'My Disclosures', href: '/student/disclosures', icon: FileText },
      { name: 'Create Disclosure', href: '/student/create', icon: PlusCircle },
      { name: 'Submission Tracking', href: '/student/tracking', icon: Clock },
      { name: 'Leaderboard', href: '/student/leaderboard', icon: Award },
      { name: 'Notifications', href: '/student/notifications', icon: Bell },
      { name: 'Resources & Policies', href: '/student/library', icon: Library },
      { name: 'Help & Support', href: '/student/support', icon: LifeBuoy },
      { name: 'My Profile', href: '/student/profile', icon: User }
    ],
    Faculty: [
      { name: 'Dashboard', href: '/faculty/dashboard', icon: Layers },
      { name: 'Research Disclosures', href: '/faculty/disclosures', icon: BookOpen },
      { name: 'Patent Tracking', href: '/faculty/tracking', icon: Clock },
      { name: 'Create Disclosure', href: '/faculty/create', icon: PlusCircle },
      { name: 'Manage Drafts', href: '/faculty/drafts', icon: FileText },
      { name: 'Leaderboard', href: '/faculty/leaderboard', icon: Award },
      { name: 'Notifications', href: '/faculty/notifications', icon: Bell },
      { name: 'Resources & Policies', href: '/faculty/library', icon: Library },
      { name: 'Help & Support', href: '/faculty/support', icon: LifeBuoy },
      { name: 'My Profile', href: '/faculty/profile', icon: User }
    ],
    Legal: [
      { name: 'Dashboard', href: '/legal/dashboard', icon: Layers },
      { name: 'My Patent Cases', href: '/legal/patents', icon: Scale },
      { name: 'Reports', href: '/legal/reports', icon: BarChart3 },
      { name: 'Leaderboard', href: '/legal/leaderboard', icon: Award },
      { name: 'Notifications', href: '/legal/notifications', icon: Bell },
      { name: 'Resources & Policies', href: '/legal/library', icon: Library },
      { name: 'Help & Support', href: '/legal/support', icon: LifeBuoy },
      { name: 'My Profile', href: '/legal/profile', icon: User }
    ],
    Administrator: [
      { name: 'Dashboard', href: '/admin', icon: Layers, section: 'Overview' },
      { name: 'Inventions', href: '/admin/disclosures', icon: FileText, section: 'IPR Operations' },
      { name: 'Patent Applications', href: '/admin/patents', icon: FolderLock, section: 'IPR Operations' },
      { name: 'Audit Logs & Reports', href: '/admin/audit-reports', icon: History, section: 'IPR Operations' },
      { name: 'Analytics', href: '/admin/analytics', icon: BarChart3, section: 'IPR Operations' },
      { name: 'Leaderboard', href: '/admin/leaderboard', icon: Award, section: 'IPR Operations' },
      { name: 'Users', href: '/admin/users', icon: Users, section: 'Management' },
      { name: 'Institutes', href: '/admin/institutes', icon: Building, section: 'Management' },
      { name: 'Patent Agent', href: '/admin/agent-profile', icon: User, section: 'Management' },
      { name: 'My Profile', href: '/admin/profile', icon: User, section: 'Management' }
    ]
  };


  const navItems = navigationConfig[role];

  // Close the mobile drawer with Escape and lock page scroll while it is open.
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();
    // Rotating a tablet past the sidebar breakpoint hides the drawer, so close it and release the scroll lock.
    const desktop = window.matchMedia?.('(min-width: 1024px)');
    const onResize = () => {
      if (desktop?.matches) setMobileMenuOpen(false);
    };
    desktop?.addEventListener('change', onResize);
    return () => {
      desktop?.removeEventListener('change', onResize);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  const renderNavItems = (onNavigate?: () => void) => {
    let lastSection: string | undefined;
    return navItems.map((item) => {
      const showSectionHeader = item.section && item.section !== lastSection;
      if (item.section) {
        lastSection = item.section;
      }
      const isActive =
        currentPath === item.href ||
        (item.href === '/admin' && currentPath === '/admin/dashboard') ||
        (item.href === '/admin/audit-reports' &&
          (currentPath === '/admin/audit' || currentPath === '/admin/reports'));
      const Icon = item.icon;

      return (
        <React.Fragment key={item.name}>
          {showSectionHeader && (
            <p className="px-4 pb-1 pt-4 text-[10px] font-black uppercase tracking-widest text-gray-400 first:pt-0">
              {item.section}
            </p>
          )}
          {item.disabled ? (
            <span
              aria-disabled="true"
              title={`${item.name} — Coming soon`}
              className="flex cursor-not-allowed select-none items-center justify-between rounded-xl px-4 py-3 text-xs font-bold tracking-wide text-gray-400"
            >
              <div className="flex items-center gap-3">
                <Icon className="h-4 w-4 text-gray-300" />
                <span>{item.name}</span>
              </div>
              {item.badge !== undefined && (
                <span className="rounded-full bg-canvas-sand px-1.5 py-0.5 text-[10px] font-bold text-gray-400">
                  {item.badge}
                </span>
              )}
            </span>
          ) : (
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? 'page' : undefined}
              className={`flex items-center justify-between rounded-xl px-4 py-3 text-xs font-bold tracking-wide transition focus:outline-none focus:ring-2 focus:ring-brand/40 ${
                isActive
                  ? 'bg-brand text-white shadow-md'
                  : 'text-gray-700 hover:bg-[#eae6db] hover:text-brand'
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon className={`h-4 w-4 ${isActive ? 'text-white' : 'text-gray-500'}`} />
                <span>{item.name}</span>
              </div>
              {item.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-canvas-sand text-gray-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          )}
        </React.Fragment>
      );
    });
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas antialiased">
      {/* Top bar: brand, portal label, status, notifications, identity */}
      <header className="sticky top-0 z-40 border-b border-canvas-line bg-white/95 backdrop-blur">
        <div className="flex h-16 items-center justify-between px-4 sm:px-6 lg:h-20 lg:px-10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="rounded-lg p-2 text-gray-600 hover:bg-canvas-sand focus:outline-none focus:ring-2 focus:ring-brand/40 lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <Link href="/" className="flex items-center gap-3" aria-label="Parul University IPR Cell home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/parul-logo.png" alt="Parul University" className="h-8 w-auto sm:h-10" />
              <span className="hidden border-l border-canvas-lineStrong pl-3 sm:block">
                <span className="block whitespace-nowrap text-sm font-black uppercase leading-none tracking-widest text-brand">IPR & Patent Cell</span>
              </span>
            </Link>

            <span className="ml-1 hidden rounded-full border border-canvas-line bg-canvas px-3 py-1 text-xs font-bold whitespace-nowrap text-gray-700 md:inline-block">
              {portalLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {isBackendConnected && role === 'Administrator' && (
              <span className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-emerald-700 lg:inline-flex">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Backend Connected
              </span>
            )}

            {logoutError && (
              <span role="alert" className="max-w-[9rem] text-xs font-medium text-rose-600 sm:max-w-none" data-testid="logout-error">
                {logoutError}
              </span>
            )}

            <button
              type="button"
              onClick={() => setSupportModalOpen(true)}
              title="Help & Support"
              aria-label="Help and support"
              className="hidden rounded-full p-2 text-gray-500 hover:bg-canvas-sand hover:text-brand sm:inline-flex"
            >
              <HelpCircle className="h-5 w-5" />
            </button>

            <NotificationBell role={role} enabled={Boolean(isBackendConnected)} />

            <div className="flex items-center gap-2.5 border-l border-canvas-line pl-2 sm:pl-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-900 text-xs font-bold text-white shadow-sm lg:h-10 lg:w-10">
                {avatarInitials}
              </div>
              <div className="hidden text-left xl:block">
                <p className="text-xs font-black uppercase leading-tight tracking-wide text-gray-900">{displayName}</p>
                {displayEmail && <p className="text-[10px] leading-tight text-gray-500">{displayEmail}</p>}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                title="Logout"
                aria-label="Logout"
                data-testid="shell-logout-button"
                className="rounded-lg p-2.5 text-gray-400 transition hover:bg-canvas-sand hover:text-brand disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Persistent sidebar from lg up */}
        <aside className="hidden w-64 shrink-0 border-r border-canvas-line bg-white lg:block">
          <div className="sticky top-20 max-h-[calc(100vh-5rem)] overflow-y-auto p-4">
            <p className="eyebrow mb-3 px-4">{role.toUpperCase()} WORKSPACE</p>
            <nav aria-label={`${role} navigation`} className="space-y-1">
              {renderNavItems()}
            </nav>
          </div>
        </aside>

        {/* Mobile / tablet drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div className="h-full w-72 max-w-[85vw] space-y-4 overflow-y-auto bg-white p-4 shadow-pop">
              <div className="flex items-center justify-between border-b border-canvas-line pb-3">
                <span className="text-sm font-black text-gray-900">{portalLabel}</span>
                <button
                  ref={drawerCloseRef}
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-2 text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-brand/40"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav aria-label={`${role} mobile navigation`} className="space-y-1">
                {renderNavItems(() => setMobileMenuOpen(false))}
              </nav>
            </div>
            <button
              type="button"
              aria-label="Close navigation menu"
              tabIndex={-1}
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 bg-black/40"
            />
          </div>
        )}

        {/* Content column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="mx-auto w-full min-w-0 max-w-[1400px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="min-w-0">
                <p className="eyebrow mb-1">{portalLabel}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">{title}</h1>
                </div>
                {subtitle && <p className="mt-1 text-sm text-gray-600">{subtitle}</p>}
              </div>
              {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
            </div>

            {role === 'Administrator' && (currentPath === '/admin/audit' || currentPath === '/admin/reports') && (
              <div className="flex items-center gap-2 border-b border-canvas-line">
                <Link
                  href="/admin/audit"
                  className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-bold transition ${
                    currentPath === '/admin/audit'
                      ? 'border-brand text-brand'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <History className="h-4 w-4" />
                  <span>Audit Logs</span>
                </Link>
                <Link
                  href="/admin/reports"
                  className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-bold transition ${
                    currentPath === '/admin/reports'
                      ? 'border-brand text-brand'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <BarChart3 className="h-4 w-4" />
                  <span>Reports</span>
                </Link>
              </div>
            )}

            <div className="min-w-0 space-y-6">{children}</div>
          </main>
          {role !== 'Administrator' && !currentPath.startsWith('/admin') && <AppFooter />}
        </div>
      </div>

      {supportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onClick={() => setSupportModalOpen(false)}
        >
          <div
            className="relative w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Close assistance dialog"
              onClick={() => setSupportModalOpen(false)}
              className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-gray-50 text-gray-400 shadow-sm transition hover:bg-gray-100 hover:text-gray-600"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-rose-50">
              <Mail className="h-8 w-8 text-brand" />
            </div>

            <h2
              id="support-modal-title"
              className="text-2xl font-black tracking-tight text-gray-900"
            >
              NEED ASSISTANCE?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-gray-500">
              For any queries or technical issues, please contact our support team.
            </p>

            <a
              href="mailto:iprcell@paruluniversity.ac.in"
              className="mt-8 inline-flex w-full items-center justify-center rounded-2xl bg-brand px-6 py-4 text-xs font-extrabold uppercase tracking-widest text-white shadow-sm transition hover:bg-brand-hover"
            >
              IPRCELL@PARULUNIVERSITY.AC.IN
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
