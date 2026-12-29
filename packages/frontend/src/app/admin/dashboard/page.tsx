'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PortalShell } from '../../../components/layout/PortalShell';
import { CalendarWidget } from '../../../components/insights/CalendarWidget';
import { LeaderboardWidget } from '../../../components/insights/LeaderboardWidget';
import { StatCard } from '../../../components/ui/StatCard';
import { StatusBadge } from '../../../components/ui/StatusBadge';
import { InfoTip } from '../../../components/ui/InfoTip';
import { DateTimePicker } from '../../../components/ui/DateTimePicker';
import type { ReportingSummaryDto } from '@ipr/shared';
import {
  Users,
  Briefcase,
  BookOpen,
  Award,
  FileText,
  UserCheck,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  CalendarClock,
  Pencil,
  ShieldCheck,
  PenTool,
  Globe,
  MessageSquare,
  Calendar,
  CheckCircle2
} from 'lucide-react';

interface AdminSessionUser {
  id: string;
  email: string;
  fullName: string;
  activeRoles: string[];
}

interface UpcomingHearingItem {
  patentId: string;
  disclosureId: string;
  title: string;
  applicationNumber: string | null;
  trackingNumber: string | null;
  hearingAt: string;
  hearingNotes: string | null;
  assignedLegalOfficerId: string | null;
  assignedLegalOfficerName: string | null;
}

interface AdminDashboardMetrics {
  totalUsers: number;
  totalPatents: number;
  publishedPatents: number;
  grantedPatents: number;
  stageCounts: Record<string, number>;
  hearings: UpcomingHearingItem[];
  summary: ReportingSummaryDto;
}

async function fetchUserRoleCount(role?: string): Promise<number> {
  const qs = role ? `?role=${encodeURIComponent(role)}&limit=1&offset=0` : '?limit=1&offset=0';
  const res = await fetch(`/api/bff/admin/users${qs}`, { credentials: 'include' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.detail || body.message || `Failed to load user metrics (${res.status}).`);
  }
  return Number(body?.pagination?.totalCount ?? 0);
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<AdminSessionUser | null>(null);
  const [csrfToken, setCsrfToken] = useState<string>('');
  const [isBackendConnected, setIsBackendConnected] = useState<boolean>(false);
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [editingHearing, setEditingHearing] = useState<UpcomingHearingItem | null>(null);
  const [editHearingAt, setEditHearingAt] = useState<string>('');
  const [savingHearing, setSavingHearing] = useState<boolean>(false);

  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError('');

    try {
      const sessRes = await fetch(`${backendUrl}/api/v1/auth/session`, {
        credentials: 'include'
      });

      if (!sessRes.ok) {
        if (sessRes.status === 401 || process.env.NODE_ENV === 'test') {
          router.push('/login');
          return;
        }
        setIsBackendConnected(false);
        setLoadError('Unable to verify your active Administrator session.');
        return;
      }

      const sessData = await sessRes.json();
      if (!sessData.authenticated || !sessData.user) {
        router.push('/login');
        return;
      }

      const roles: string[] = Array.isArray(sessData.user.activeRoles) ? sessData.user.activeRoles : [];
      if (!roles.includes('Administrator')) {
        router.push('/unauthorized');
        return;
      }

      setUser(sessData.user);
      setCsrfToken(sessData.csrfToken || '');
      setIsBackendConnected(true);

      const [totalUsers, patentsRes, hearingsRes, summaryRes] = await Promise.all([
        fetchUserRoleCount(),
        fetch('/api/bff/patents', { credentials: 'include' }),
        fetch('/api/bff/admin/hearings', { credentials: 'include' }),
        fetch('/api/bff/reports/summary', { credentials: 'include' })
      ]);

      const patentsBody = await patentsRes.json().catch(() => ({}));
      const rawPatents = patentsBody.applications ?? patentsBody.patents;
      const patentsList: Array<{ currentStage?: string }> = Array.isArray(rawPatents) ? rawPatents : [];
      const totalPatents = patentsList.length;
      const publishedPatents = patentsList.filter((p) => p.currentStage === 'PUBLISHING').length;
      const grantedPatents = patentsList.filter((p) => p.currentStage === 'GRANTED').length;
      const stageCounts: Record<string, number> = {};
      for (const p of patentsList) {
        if (p.currentStage) {
          stageCounts[p.currentStage] = (stageCounts[p.currentStage] ?? 0) + 1;
        }
      }

      const hearingsBody = await hearingsRes.json().catch(() => ({}));
      const hearings: UpcomingHearingItem[] = Array.isArray(hearingsBody.hearings) ? hearingsBody.hearings : [];

      const summaryBody = await summaryRes.json().catch(() => ({}));
      if (!summaryRes.ok || !summaryBody.summary) {
        throw new Error(summaryBody.detail || summaryBody.message || 'Failed to load disclosure summary.');
      }

      setMetrics({
        totalUsers,
        totalPatents,
        publishedPatents,
        grantedPatents,
        stageCounts,
        hearings,
        summary: summaryBody.summary as ReportingSummaryDto
      });
    } catch (err: unknown) {
      const message = err instanceof Error && err.message ? err.message : 'Unable to load administrator dashboard data.';
      setLoadError(message);
      setMetrics(null);
    } finally {
      setLoading(false);
    }
  }, [backendUrl, router]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const recentActivity = metrics?.summary.recentActivity ?? [];

  const subtitleText = 'Annual Patent Performance Tracker';
  const currentYear = new Date().getFullYear();

  return (
    <PortalShell
      role="Administrator"
      currentPath="/admin"
      title={user ? `Hello, ${user.fullName || user.email}` : 'Hello'}
      subtitle={subtitleText}
      isBackendConnected={isBackendConnected}
      user={user}
      actions={
        <div className="inline-flex items-center gap-3 px-4 py-2 bg-white border border-gray-200 rounded-xl shadow-sm">
          <span className="text-[10px] font-bold tracking-wider uppercase text-gray-500 leading-tight">
            ARCHIVE<br />YEAR
          </span>
          <select
            aria-label="Archive year"
            defaultValue={String(currentYear)}
            className="text-sm font-bold text-gray-900 bg-transparent focus:outline-none cursor-pointer pr-1"
          >
            <option value="all">All Years</option>
            {[0, 1, 2, 3, 4, 5].map((offset) => {
              const yr = currentYear - offset;
              return <option key={yr} value={String(yr)}>{yr}</option>;
            })}
          </select>
        </div>
      }
    >
      {/* Error State */}
      {loadError && (
        <div
          role="alert"
          data-testid="admin-dashboard-error"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-rose-800 bg-white border border-rose-300 hover:bg-rose-100 rounded-lg transition focus:outline-none focus:ring-2 focus:ring-rose-500"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Patent Stage Breakdown Cards */}
      <section aria-label="Patent stage breakdown">
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
          {[
            { label: 'TOTAL', value: metrics?.totalPatents ?? 0, sub: 'All Filings', href: '/admin/patents', icon: FileText, wrap: 'bg-gray-50 border-gray-200 text-gray-800', subCls: 'text-gray-600' },
            { label: 'CELL REVIEW', value: metrics?.stageCounts.CELL_REVIEW ?? 0, sub: 'Under evaluation', href: '/admin/patents?stage=CELL_REVIEW', icon: ShieldCheck, wrap: 'bg-blue-50/70 border-blue-200 text-blue-900', subCls: 'text-blue-700' },
            { label: 'DRAFTING', value: metrics?.stageCounts.DRAFTING ?? 0, sub: 'In preparation', href: '/admin/patents?stage=DRAFTING', icon: PenTool, wrap: 'bg-amber-50/70 border-amber-200 text-amber-900', subCls: 'text-amber-700' },
            { label: 'FILING', value: metrics?.stageCounts.FILING ?? 0, sub: 'Under process', href: '/admin/patents?stage=FILING', icon: FileText, wrap: 'bg-emerald-50/70 border-emerald-200 text-emerald-900', subCls: 'text-emerald-700' },
            { label: 'PUBLISHED', value: metrics?.stageCounts.PUBLISHING ?? 0, sub: 'Made public', href: '/admin/patents?stage=PUBLISHING', icon: Globe, wrap: 'bg-purple-50/70 border-purple-200 text-purple-900', subCls: 'text-purple-700' },
            { label: 'FER', value: metrics?.stageCounts.FER ?? 0, sub: 'Review stage', href: '/admin/patents?stage=FER', icon: MessageSquare, wrap: 'bg-rose-50/70 border-rose-200 text-rose-900', subCls: 'text-rose-700' },
            { label: 'HEARING', value: metrics?.stageCounts.HEARING ?? 0, sub: 'In discussion', href: '/admin/patents?stage=HEARING', icon: Calendar, wrap: 'bg-orange-50/70 border-orange-200 text-orange-900', subCls: 'text-orange-700' },
            { label: 'GRANTED', value: metrics?.stageCounts.GRANTED ?? 0, sub: 'Successfully issued', href: '/admin/patents?stage=GRANTED', icon: CheckCircle2, wrap: 'bg-pink-50/70 border-pink-200 text-pink-900', subCls: 'text-pink-700' }
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.label}
                href={card.href}
                className={`rounded-2xl border p-3.5 shadow-sm transition-transform hover:scale-[1.02] flex flex-col justify-between gap-2 ${card.wrap}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] font-bold tracking-wider uppercase truncate">{card.label}</span>
                </div>
                <p className="text-2xl font-extrabold leading-none">{loading ? '—' : loadError ? '—' : card.value}</p>
                <p className={`text-[11px] font-semibold ${card.subCls}`}>{card.sub}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Upcoming Hearings */}
      {(metrics?.hearings.length ?? 0) > 0 && (
      <section className="bg-white rounded-2xl border border-canvas-line shadow-sm p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-brand" />
            <div>
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-1.5">
                <span>Upcoming Hearings</span>
                <InfoTip text="Shows all scheduled patent hearings with application numbers and assigned Legal counsel. Automatic 7-day and 1-day email & portal reminders are enabled." />
              </h2>
              <p className="text-xs text-gray-500">Scheduled patent hearings with assigned Legal counsel (7-day &amp; 1-day reminders enabled)</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-gray-500">{metrics?.hearings.length ?? 0} scheduled</span>
        </div>

        {loading ? (
          <div className="py-6 text-center text-xs text-gray-500">Loading upcoming hearings...</div>
        ) : !metrics?.hearings.length ? (
          <div className="py-6 text-center text-xs text-gray-500">No upcoming hearings scheduled.</div>
        ) : (
          <div className="divide-y divide-gray-100">
            {metrics.hearings.map((h) => (
              <div key={h.patentId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono font-bold text-rose-700">
                      {h.applicationNumber || h.trackingNumber || 'DOCKET PENDING'}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                      {new Date(h.hearingAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-gray-900 truncate uppercase mt-0.5">{h.title}</p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Legal Counsel: <span className="font-semibold text-gray-800">{h.assignedLegalOfficerName || 'Unassigned / Admin Oversight'}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingHearing(h);
                      const dt = new Date(h.hearingAt);
                      const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
                      setEditHearingAt(localIso);
                    }}
                    title="Edit hearing date and time"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <Link
                    href={`/admin/disclosures/${h.disclosureId}`}
                    className="px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition"
                  >
                    Open
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {editingHearing && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-4 text-xs">
            <h3 className="text-base font-bold text-gray-900">Edit Hearing Date &amp; Time</h3>
            <p className="font-semibold text-gray-700 uppercase">{editingHearing.title}</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editHearingAt || savingHearing) return;
                setSavingHearing(true);
                try {
                  const res = await fetch(`/api/bff/patents/${editingHearing.patentId}/hearing`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
                    credentials: 'include',
                    body: JSON.stringify({ hearingAt: new Date(editHearingAt).toISOString() })
                  });
                  if (res.ok) {
                    setEditingHearing(null);
                    await loadDashboard();
                  }
                } finally {
                  setSavingHearing(false);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label htmlFor="edit-hearing-at" className="block font-semibold text-gray-700 mb-1">Hearing Date &amp; Time *</label>
                <DateTimePicker
                  id="edit-hearing-at"
                  value={editHearingAt}
                  onChange={setEditHearingAt}
                  disablePast
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button type="button" onClick={() => setEditingHearing(null)} className="px-4 py-2 bg-gray-100 rounded-xl">Cancel</button>
                <button type="submit" disabled={savingHearing} className="px-4 py-2 font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl disabled:opacity-50">
                  {savingHearing ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Operational Overview */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Recent Applications */}
        <section className="xl:col-span-2 bg-white rounded-2xl border border-canvas-line shadow-sm overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
            <h2 className="text-lg font-bold text-gray-900 font-serif">Recent Applications</h2>
            <Link
              href="/admin/disclosures"
              className="text-[11px] font-bold tracking-wider uppercase text-brand hover:text-brand-hover flex items-center gap-1 py-1 focus:outline-none focus:ring-2 focus:ring-rose-500 rounded"
            >
              <span>VIEW ARCHIVE</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {loading ? (
            <div className="py-16 text-center text-xs text-gray-500" data-testid="admin-disclosures-loading">
              Loading recent applications...
            </div>
          ) : loadError ? (
            <div className="py-16 text-center text-xs text-rose-700">
              Unable to load recent applications.
            </div>
          ) : recentActivity.length === 0 ? (
            <div className="py-16 text-center text-xs text-gray-400" data-testid="admin-disclosures-empty">
              No institutional disclosures have been created yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/60 text-[10px] font-bold tracking-wider uppercase text-gray-400">
                    <th className="px-6 py-3">PATENT ID</th>
                    <th className="px-4 py-3">TITLE</th>
                    <th className="px-4 py-3">LEAD INVENTOR</th>
                    <th className="px-4 py-3">DATE</th>
                    <th className="px-6 py-3 text-right">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {recentActivity.slice(0, 6).map((disc) => (
                    <tr key={disc.id} className="hover:bg-gray-50/70 transition">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <Link
                          href={`/admin/disclosures/${encodeURIComponent(disc.id)}`}
                          className="font-mono font-bold text-brand hover:underline"
                        >
                          {disc.trackingNumber || 'DRAFT-PENDING'}
                        </Link>
                      </td>
                      <td className="px-4 py-4 font-semibold text-gray-900 max-w-[260px] truncate">
                        <Link
                          href={`/admin/disclosures/${encodeURIComponent(disc.id)}`}
                          className="hover:text-brand transition"
                        >
                          {disc.title}
                        </Link>
                      </td>
                      <td className="px-4 py-4 text-gray-600 whitespace-nowrap">
                        {'—'}
                      </td>
                      <td className="px-4 py-4 text-gray-600 whitespace-nowrap">
                        {disc.createdAt
                          ? new Date(disc.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                          : '—'}
                      </td>
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <StatusBadge status={disc.status} size="sm" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right: Calendar */}
        <div className="min-w-0">
          <CalendarWidget role="Administrator" />
        </div>
      </div>

      {/* Bottom 3-Column Leaderboards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          { title: 'Institute Leaderboard', href: '/admin/leaderboard' },
          { title: 'Staff Leaderboard', href: '/admin/leaderboard' },
          { title: 'Student Leaderboard', href: '/admin/leaderboard' }
        ].map((board) => (
          <section
            key={board.title}
            className="bg-white rounded-2xl border border-canvas-line shadow-sm p-5 flex flex-col justify-between gap-4 min-h-[140px]"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-gray-900 font-serif">{board.title}</h2>
              <Link
                href={board.href}
                className="text-[10px] font-bold tracking-wider uppercase text-gray-400 bg-gray-100 hover:bg-gray-200 px-2.5 py-1 rounded-md transition"
              >
                TOP 3
              </Link>
            </div>
            <div className="py-4 text-center text-xs text-gray-400">
              No data available
            </div>
          </section>
        ))}
      </div>
    </PortalShell>
  );
}
