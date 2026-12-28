'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowRight, Clock, RefreshCw, Search } from 'lucide-react';
import type { MyPatentTrackingItemDto } from '@ipr/shared';
import { PATENT_STAGE_LABELS, TERMINAL_PATENT_STAGES, isPatentStage } from '@ipr/shared/stages';
import { PortalShell } from '../layout/PortalShell';
import { StageTrack } from '../patents/StageTrack';
import { StatusBadge } from '../ui/StatusBadge';
import { usePortalSession } from '../session/usePortalSession';
import { RevisionBanner } from '../workflow/RevisionBanner';
import { TrackingCaseExtras } from '../workflow/TrackingCaseExtras';

type TrackingRole = 'Student' | 'Faculty';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: MyPatentTrackingItemDto[] };

const THEME: Record<TrackingRole, { ring: string; button: string; link: string }> = {
  Student: {
    ring: 'ring-2 ring-primary-500 border-primary-300',
    button: 'bg-brand hover:bg-brand-hover text-white',
    link: 'text-primary-700 bg-primary-50 hover:bg-primary-100 border-primary-200'
  },
  Faculty: {
    ring: 'ring-2 ring-emerald-500 border-emerald-300',
    button: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    link: 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
  }
};

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function MyTrackingView({ role }: { role: TrackingRole }) {
  const session = usePortalSession(role);
  const searchParams = useSearchParams();
  const highlighted = (searchParams?.get('tracking') ?? '').trim();
  const [query, setQuery] = useState(highlighted);
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const theme = THEME[role];
  const slug = role.toLowerCase();

  useEffect(() => {
    if (highlighted) setQuery(highlighted);
  }, [highlighted]);

  const fetchTracking = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      const res = await fetch('/api/bff/tracking/mine', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data?.items)) {
        setLoad({
          kind: 'error',
          message: data?.detail || data?.message || 'Unable to load your patent tracking status.'
        });
        return;
      }
      setLoad({ kind: 'ready', items: data.items as MyPatentTrackingItemDto[] });
    } catch {
      setLoad({ kind: 'error', message: 'Network error while loading your patent tracking status.' });
    }
  }, []);

  useEffect(() => {
    if (session.status === 'ready') {
      void fetchTracking();
    }
  }, [session.status, fetchTracking]);

  const filtered = useMemo(() => {
    if (load.kind !== 'ready') return [];
    const q = query.trim().toLowerCase();
    if (!q) return load.items;
    return load.items.filter(
      (item) =>
        (item.trackingNumber || '').toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q)
    );
  }, [load, query]);

  const user = session.status === 'ready'
    ? { fullName: session.user.fullName, email: session.user.email }
    : null;

  return (
    <PortalShell
      role={role}
      currentPath={`/${slug}/tracking`}
      title={role === 'Student' ? 'Submission Tracking' : 'Patent Tracking'}
      subtitle="Live patent prosecution status for your submitted disclosures"
      isBackendConnected={session.status === 'ready'}
      user={user}
      actions={
        <button
          type="button"
          onClick={() => void fetchTracking()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded-xl"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      }
    >
      <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm text-xs">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by tracking number or disclosure title…"
            aria-label="Search tracked disclosures"
            data-testid="tracking-search"
            className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-xl"
          />
        </div>
      </section>

      <RevisionBanner enabled={session.status === 'ready'} role={role} />

      {(session.status === 'error' || load.kind === 'error') && (
        <div
          role="alert"
          data-testid="tracking-error"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          {session.status === 'error' ? session.message : load.kind === 'error' ? load.message : ''}
        </div>
      )}

      {(session.status === 'loading' || (session.status === 'ready' && load.kind === 'loading')) && (
        <div className="bg-white border border-gray-100 rounded-2xl py-12 text-center text-xs text-gray-500" data-testid="tracking-loading">
          Loading your submitted disclosures…
        </div>
      )}

      {session.status === 'ready' && load.kind === 'ready' && load.items.length === 0 && (
        <div className="bg-white border border-gray-100 rounded-2xl py-12 px-6 text-center space-y-3 text-xs" data-testid="tracking-empty">
          <p className="text-gray-600 font-medium">You have no submitted disclosures yet.</p>
          <Link
            href={`/${slug}/create`}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-semibold ${theme.button}`}
          >
            Create Disclosure <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {session.status === 'ready' && load.kind === 'ready' && load.items.length > 0 && filtered.length === 0 && (
        <div className="bg-white border border-gray-100 rounded-2xl py-10 text-center text-xs text-gray-500" data-testid="tracking-no-matches">
          No submitted disclosures match your search.
        </div>
      )}

      {session.status === 'ready' && load.kind === 'ready' && filtered.length > 0 && (
        <div className="space-y-4" data-testid="tracking-list">
          {filtered.map((item) => {
            const isHighlighted =
              Boolean(highlighted) &&
              (item.trackingNumber || '').toLowerCase() === highlighted.toLowerCase();
            const isClosed =
              item.currentStage !== null &&
              isPatentStage(item.currentStage) &&
              TERMINAL_PATENT_STAGES.includes(item.currentStage) &&
              item.currentStage !== 'GRANTED';
            const timeline = [...item.stageHistory].sort((a, b) => a.at.localeCompare(b.at));

            return (
              <article
                key={item.disclosureId}
                data-testid={`tracking-card-${item.disclosureId}`}
                data-highlighted={isHighlighted ? 'true' : undefined}
                className={`bg-white rounded-2xl border p-5 shadow-sm space-y-4 text-xs ${isHighlighted ? theme.ring : 'border-canvas-line'}`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-gray-100 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-gray-500">{item.trackingNumber ?? '—'}</span>
                      <span className="text-gray-300">•</span>
                      <span className="text-gray-500">Submitted {fmtDate(item.submittedAt)}</span>
                      <span className="text-gray-300">•</span>
                      <span className="text-gray-500">Last updated {fmtDate(item.stageUpdatedAt)}</span>
                    </div>
                    <h3 className="text-sm font-bold text-gray-900 uppercase">{item.title}</h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.currentStage === null && !item.handlerAssigned ? (
                      <span
                        data-testid={`tracking-status-${item.disclosureId}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold"
                      >
                        <Clock className="w-3.5 h-3.5" /> Awaiting Legal assignment
                      </span>
                    ) : item.currentStage !== null ? (
                      <StatusBadge status={item.currentStage} size="sm" />
                    ) : (
                      <span
                        data-testid={`tracking-status-${item.disclosureId}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-50 border border-primary-200 text-primary-800 font-semibold"
                      >
                        <Clock className="w-3.5 h-3.5" /> Assigned for Legal review
                      </span>
                    )}
                  </div>
                </div>

                {item.currentStage !== null && (
                  <div className="space-y-3">
                    {isClosed && (
                      <p className="text-rose-700 font-semibold" data-testid={`tracking-closed-${item.disclosureId}`}>
                        {item.disclosureStatus === 'WITHDRAWN'
                          ? 'You withdrew this disclosure, so the case is closed.'
                          : `This patent case was closed at ${PATENT_STAGE_LABELS[item.currentStage]}.`}
                      </p>
                    )}

                    <StageTrack stage={item.currentStage} testId={`tracking-stage-track-${item.disclosureId}`} />

                    {timeline.length > 0 && (
                      <ol
                        data-testid={`tracking-timeline-${item.disclosureId}`}
                        className="flex flex-wrap gap-2 pt-1"
                      >
                        {timeline.map((entry, idx) => (
                          <li
                            key={`${entry.stage}-${entry.at}-${idx}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-gray-50 border border-canvas-line px-2.5 py-1 text-[11px] text-gray-700"
                          >
                            <span className="font-semibold">{PATENT_STAGE_LABELS[entry.stage]}</span>
                            <span className="text-gray-400">·</span>
                            <span className="font-mono text-gray-500">{fmtDate(entry.at)}</span>
                          </li>
                        ))}
                      </ol>
                    )}

                    {item.patentApplicationId && (
                      <TrackingCaseExtras patentApplicationId={item.patentApplicationId} disclosureId={item.disclosureId} csrfToken={session.csrfToken} />
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </PortalShell>
  );
}
