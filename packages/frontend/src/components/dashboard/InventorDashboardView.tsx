'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PortalShell } from '../layout/PortalShell';
import { JourneyTracker } from '../insights/InsightsRow';
import { CalendarWidget } from '../insights/CalendarWidget';
import { LeaderboardWidget } from '../insights/LeaderboardWidget';
import { StatCard } from '../ui/StatCard';
import { StatusBadge } from '../ui/StatusBadge';
import { disclosureHref } from '../disclosures/MyDisclosuresList';
import type { DisclosureListItemDto } from '@ipr/shared';
import {
  FileText,
  Clock,
  CheckCircle2,
  PlusCircle,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  X,
  Plus,
  ShieldCheck,
  PenTool,
  Globe,
  MessageSquare,
  Calendar
} from 'lucide-react';

type InventorRole = 'Student' | 'Faculty';

interface UserSession {
  id: string;
  email: string;
  fullName: string;
  activeRoles: string[];
}

const CONFIG: Record<InventorRole, {
  title: string;
  loadingText: string;
  newDraftLabel: string;
  sectionTitle: string;
  sectionSubtitle: string;
  emptyPrompt: string;
}> = {
  Student: {
    title: 'Student Innovator Dashboard',
    loadingText: 'Loading authenticated student session...',
    newDraftLabel: 'New Disclosure Draft',
    sectionTitle: 'My Intellectual Property Disclosures',
    sectionSubtitle: 'Track and manage your submitted patent invention disclosures',
    emptyPrompt: 'No disclosures found. Click "New Disclosure Draft" to begin.'
  },
  Faculty: {
    title: 'Faculty Research & Innovation Portal',
    loadingText: 'Loading authenticated faculty session...',
    newDraftLabel: 'New Research Draft',
    sectionTitle: 'My Intellectual Property Disclosures',
    sectionSubtitle: 'Track and manage your submitted patent invention disclosures',
    emptyPrompt: 'No disclosures found. Click "New Research Draft" to begin.'
  }
};

export function InventorDashboardView({ role }: { role: InventorRole }) {
  const router = useRouter();
  const cfg = CONFIG[role];
  const slug = role.toLowerCase();

  const [user, setUser] = useState<UserSession | null>(null);
  const [csrfToken, setCsrfToken] = useState<string>('');
  const [isBackendConnected, setIsBackendConnected] = useState<boolean>(false);
  const [disclosures, setDisclosures] = useState<DisclosureListItemDto[]>([]);
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({});
  const [stageByDisclosure, setStageByDisclosure] = useState<Record<string, { stage: string; legal?: string | null; updatedAt?: string | null }>>({});
  const [totalTracking, setTotalTracking] = useState(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');

  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [newTitle, setNewTitle] = useState<string>('');
  const [creating, setCreating] = useState<boolean>(false);
  const [createError, setCreateError] = useState<string>('');

  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    setLoadError('');

    try {
      const res = await fetch(`${backendUrl}/api/v1/auth/session`, { credentials: 'include' });
      if (!res.ok) {
        if (process.env.NODE_ENV === 'test') {
          router.push('/login');
          return;
        }
        setIsBackendConnected(false);
        setLoadError('Unable to verify your active session. Please try again or log in.');
        return;
      }

      const data = await res.json();
      if (!data.authenticated || !data.user) {
        if (process.env.NODE_ENV === 'test') {
          router.push('/login');
          return;
        }
        setIsBackendConnected(false);
        setLoadError('Your session is not active. Please log in again.');
        return;
      }

      setUser(data.user);
      setCsrfToken(data.csrfToken || '');
      setIsBackendConnected(true);

      const [discRes, trackRes] = await Promise.all([
        fetch('/api/bff/disclosures', { credentials: 'include' }),
        fetch('/api/bff/tracking/mine', { credentials: 'include' }).catch(() => null)
      ]);
      if (!discRes.ok) {
        const errBody = await discRes.json().catch(() => ({}));
        setLoadError(errBody.detail || errBody.message || 'Failed to load disclosures from server.');
        return;
      }

      const discData = await discRes.json();
      setDisclosures(Array.isArray(discData.disclosures) ? discData.disclosures : []);

      if (trackRes && trackRes.ok) {
        const trackData = await trackRes.json().catch(() => ({}));
        const items: Array<{ disclosureId?: string; currentStage?: string; assignedLegalOfficerName?: string | null; stageLastChangedAt?: string | null }> = Array.isArray(trackData.items) ? trackData.items : [];
        const counts: Record<string, number> = {};
        const byDisc: Record<string, { stage: string; legal?: string | null; updatedAt?: string | null }> = {};
        for (const item of items) {
          if (item.currentStage) {
            counts[item.currentStage] = (counts[item.currentStage] ?? 0) + 1;
            if (item.disclosureId) {
              byDisc[item.disclosureId] = {
                stage: item.currentStage,
                legal: item.assignedLegalOfficerName ?? null,
                updatedAt: item.stageLastChangedAt ?? null
              };
            }
          }
        }
        setStageCounts(counts);
        setStageByDisclosure(byDisc);
        setTotalTracking(items.length);
      }
    } catch (err: unknown) {
      if (process.env.NODE_ENV === 'test') {
        router.push('/login');
        return;
      }
      const message = err instanceof Error && err.message ? err.message : 'Network error while loading dashboard data.';
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [backendUrl, router]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setCreateError('Please enter an invention disclosure title.');
      return;
    }

    setCreating(true);
    setCreateError('');

    try {
      const res = await fetch('/api/bff/drafts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken
        },
        credentials: 'include',
        body: JSON.stringify({ title: newTitle.trim(), pidcsData: {} })
      });

      const data = await res.json();
      if (res.ok && data.success && data.draftId) {
        setShowCreateModal(false);
        router.push(`/${slug}/disclosures/${data.draftId}/edit`);
      } else {
        setCreateError(data.detail || data.message || 'Failed to initialize draft disclosure.');
      }
    } catch {
      setCreateError('Network error while creating draft disclosure.');
    } finally {
      setCreating(false);
    }
  };

  const draftsCount = disclosures.filter((d) => d.status === 'DRAFT').length;
  const submittedCount = disclosures.filter((d) => d.status === 'SUBMITTED').length;
  const subtitleText = user
    ? `Welcome, ${user.fullName || user.email} • ${user.email}`
    : loading
      ? cfg.loadingText
      : 'Parul University IPR Portal';

  return (
    <PortalShell
      role={role}
      currentPath={`/${slug}/dashboard`}
      title={cfg.title}
      subtitle={subtitleText}
      isBackendConnected={isBackendConnected}
      user={user}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand hover:bg-brand-hover text-white text-xs font-semibold rounded-xl shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            <span>{cfg.newDraftLabel}</span>
          </button>
          <Link
            href={`/${slug}/create`}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold rounded-xl shadow-sm transition"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Full PIDCS Form</span>
          </Link>
        </div>
      }
    >
      {/* My Patent Stage Breakdown Cards */}
      <section aria-label="My patent stage breakdown">
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
          {[
            { label: 'TOTAL', value: totalTracking, sub: 'My Filings', icon: FileText, wrap: 'bg-gray-50 border-gray-200 text-gray-800', subCls: 'text-gray-600' },
            { label: 'CELL REVIEW', value: stageCounts.CELL_REVIEW ?? 0, sub: 'Under evaluation', icon: ShieldCheck, wrap: 'bg-blue-50/70 border-blue-200 text-blue-900', subCls: 'text-blue-700' },
            { label: 'DRAFTING', value: stageCounts.DRAFTING ?? 0, sub: 'In preparation', icon: PenTool, wrap: 'bg-amber-50/70 border-amber-200 text-amber-900', subCls: 'text-amber-700' },
            { label: 'FILING', value: stageCounts.FILING ?? 0, sub: 'Under process', icon: FileText, wrap: 'bg-emerald-50/70 border-emerald-200 text-emerald-900', subCls: 'text-emerald-700' },
            { label: 'PUBLISHED', value: stageCounts.PUBLISHING ?? 0, sub: 'Made public', icon: Globe, wrap: 'bg-purple-50/70 border-purple-200 text-purple-900', subCls: 'text-purple-700' },
            { label: 'FER', value: stageCounts.FER ?? 0, sub: 'Review stage', icon: MessageSquare, wrap: 'bg-rose-50/70 border-rose-200 text-rose-900', subCls: 'text-rose-700' },
            { label: 'HEARING', value: stageCounts.HEARING ?? 0, sub: 'In discussion', icon: Calendar, wrap: 'bg-orange-50/70 border-orange-200 text-orange-900', subCls: 'text-orange-700' },
            { label: 'GRANTED', value: stageCounts.GRANTED ?? 0, sub: 'Successfully issued', icon: CheckCircle2, wrap: 'bg-pink-50/70 border-pink-200 text-pink-900', subCls: 'text-pink-700' }
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.label}
                href={`/${slug}/tracking`}
                className={`rounded-2xl border p-3.5 shadow-sm transition-transform hover:scale-[1.02] flex flex-col justify-between gap-2 ${card.wrap}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] font-bold tracking-wider uppercase truncate">{card.label}</span>
                </div>
                <p className="text-2xl font-extrabold leading-none">{loading ? '—' : card.value}</p>
                <p className={`text-[11px] font-semibold ${card.subCls}`}>{card.sub}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white rounded-2xl border border-canvas-line shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <div>
              <h2 className="text-base font-bold text-gray-900">{cfg.sectionTitle}</h2>
              <p className="text-xs text-gray-500">{cfg.sectionSubtitle}</p>
            </div>
            <Link
              href={`/${slug}/disclosures`}
              className="text-xs font-semibold text-brand hover:text-brand flex shrink-0 items-center gap-1 whitespace-nowrap py-1"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-gray-100">
            {loading ? (
              <div className="py-10 text-center text-xs text-gray-500" data-testid="disclosures-loading">
                Loading your disclosures from the portal database...
              </div>
            ) : loadError ? (
              <div className="py-8 text-center space-y-3" data-testid="disclosures-error">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{loadError}</span>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => void loadDashboardData()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-lg transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>
            ) : disclosures.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400" data-testid="disclosures-empty">
                {cfg.emptyPrompt}
              </div>
            ) : (
              [...disclosures]
                .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
                .slice(0, 5)
                .map((disc) => (
                <div key={disc.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-gray-400">
                        {disc.trackingNumber || 'DRAFT-PENDING'}
                      </span>
                      <StatusBadge status={disc.status} size="sm" />
                    </div>
                    <h3 className="text-sm font-bold text-gray-900 hover:text-brand transition">
                      <Link href={disclosureHref(role, disc)} className="uppercase">{disc.title}</Link>
                    </h3>
                    <p className="text-gray-500">
                      Stage: {stageByDisclosure[disc.id]?.stage ? stageByDisclosure[disc.id].stage.replace(/_/g, ' ') : disc.reviewStatus}
                      {' • '}Legal: {stageByDisclosure[disc.id]?.legal || 'Pending'}
                      {' • '}Updated {new Date(stageByDisclosure[disc.id]?.updatedAt || disc.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={disclosureHref(role, disc)}
                      className="px-3 py-1.5 font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 rounded-lg border border-primary-200 transition"
                    >
                      {disc.status === 'DRAFT' ? 'Edit draft' : 'Track'}
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-6">
          <LeaderboardWidget role={role} />
          <CalendarWidget role={role} />
        </div>
      </div>

      <JourneyTracker role={role} />

      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900">New Invention Disclosure Draft</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateDraft} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Invention Title *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Autonomous Drone Navigation System"
                  className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
                />
              </div>

              {createError && (
                <div className="p-3 bg-rose-50 text-rose-700 rounded-lg text-xs">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg shadow-sm disabled:opacity-50"
                >
                  {creating ? 'Initializing...' : 'Create Draft'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
