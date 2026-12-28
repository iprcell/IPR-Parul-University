'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, Scale, Briefcase, FileCheck, FileEdit, Send, BookOpen, FileSearch, Gavel, Award, CalendarClock } from 'lucide-react';
import { PATENT_STAGE_LABELS, PATENT_WORKFLOW_STAGES, TERMINAL_PATENT_STAGES, isPatentStage } from '@ipr/shared/stages';
import { PortalShell } from '../../../components/layout/PortalShell';
import { StatCard } from '../../../components/ui/StatCard';
import { InfoTip } from '../../../components/ui/InfoTip';
import { CalendarWidget } from '../../../components/insights/CalendarWidget';
import { LeaderboardWidget } from '../../../components/insights/LeaderboardWidget';
import { StatusBadge } from '../../../components/ui/StatusBadge';
import { legalTypeLabel, useLegalCases } from '../../../components/legal/useLegalCases';

interface LegalHearingItem {
  patentId: string;
  disclosureId: string;
  title: string;
  applicationNumber: string | null;
  trackingNumber: string | null;
  hearingAt: string;
  assignedLegalOfficerId: string | null;
}

/** Legal officer dashboard: counts and recent activity for my own cases only. */
export default function LegalDashboardPage() {
  const { session, cases } = useLegalCases();
  const [year, setYear] = useState('');
  const [hearings, setHearings] = useState<LegalHearingItem[]>([]);

  useEffect(() => {
    if (cases.kind !== 'ready') return;
    const myPatentIds = new Set(cases.cases.map((c) => c.id));
    fetch('/api/bff/legal/hearings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { hearings: [] }))
      .then((body) => {
        const list: LegalHearingItem[] = Array.isArray(body.hearings) ? body.hearings : [];
        setHearings(list.filter((h) => myPatentIds.has(h.patentId)));
      })
      .catch(() => setHearings([]));
  }, [cases]);

  const summary = useMemo(() => {
    const all = cases.kind === 'ready' ? cases.cases : [];
    const list = year ? all.filter((c) => new Date(c.createdAt).getFullYear() === Number(year)) : all;
    const open = list.filter((c) => !(isPatentStage(c.currentStage) && TERMINAL_PATENT_STAGES.includes(c.currentStage)));
    const byStage = Object.fromEntries(PATENT_WORKFLOW_STAGES.map((s) => [s, list.filter((c) => c.currentStage === s).length])) as Record<string, number>;
    const years = Array.from(new Set(all.map((c) => new Date(c.createdAt).getFullYear()))).sort((a, b) => b - a);
    return { years, open, byStage, closed: list.filter((c) => c.currentStage === 'REJECTED' || c.currentStage === 'ABANDONED').length };
  }, [cases, year]);

  const user = session.status === 'ready' ? { fullName: session.user.fullName, email: session.user.email } : null;
  const name = session.status === 'ready' ? session.user.fullName : '';

  return (
    <PortalShell
      role="Legal"
      currentPath="/legal/dashboard"
      title={name ? `Welcome, ${name}` : 'Legal Dashboard'}
      subtitle={`${legalTypeLabel(session)} · your assigned patent cases`}
      isBackendConnected={session.status === 'ready'}
      user={user}
      actions={<Link href="/legal/patents" className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand hover:bg-brand-hover text-white text-xs font-semibold rounded-xl"><Scale className="w-4 h-4" /> My Patent Cases</Link>}
    >
      {(session.status === 'error' || cases.kind === 'error') && (
        <div role="alert" data-testid="legal-dashboard-error" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />{session.status === 'error' ? session.message : cases.kind === 'error' ? cases.message : ''}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex gap-2" data-testid="legal-quick-links">
          <Link href="/legal/patents" className="px-3 py-2 bg-white border border-canvas-line rounded-xl font-semibold text-gray-700">My cases</Link>
          <Link href="/legal/reports" className="px-3 py-2 bg-white border border-canvas-line rounded-xl font-semibold text-gray-700">Reports</Link>
          <Link href="/legal/leaderboard" className="px-3 py-2 bg-white border border-canvas-line rounded-xl font-semibold text-gray-700">Leaderboard</Link>
        </div>
        <label className="text-gray-600 flex items-center gap-2">Cases opened in
          <select value={year} onChange={(e) => setYear(e.target.value)} data-testid="legal-year" className="px-3 py-2 border border-gray-300 rounded-xl bg-white">
            <option value="">All years</option>
            {summary.years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
          </select>
        </label>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs" data-testid="legal-stage-counts">
        <Link href="/legal/patents" className="block h-full rounded-xl transition-transform hover:scale-[1.01]">
          <StatCard
            title="Open Cases"
            value={cases.kind === 'ready' ? summary.open.length : '—'}
            icon={Briefcase}
            colorScheme="rose"
          />
        </Link>
        {PATENT_WORKFLOW_STAGES.map((s) => {
          const meta: Record<string, { icon: typeof Briefcase; color: 'blue' | 'indigo' | 'emerald' | 'purple' | 'amber' | 'rose' }> = {
            CELL_REVIEW: { icon: FileCheck, color: 'indigo' },
            DRAFTING: { icon: FileEdit, color: 'purple' },
            FILING: { icon: Send, color: 'blue' },
            PUBLISHING: { icon: BookOpen, color: 'emerald' },
            FER: { icon: FileSearch, color: 'amber' },
            HEARING: { icon: Gavel, color: 'rose' },
            GRANTED: { icon: Award, color: 'emerald' }
          };
          const cfg = meta[s] ?? { icon: Briefcase, color: 'blue' as const };
          return (
            <Link key={s} href={`/legal/patents?stage=${s}`} className="block h-full rounded-xl transition-transform hover:scale-[1.01]" data-testid={`legal-count-${s}`}>
              <StatCard
                title={PATENT_STAGE_LABELS[s].split(' (')[0]}
                value={cases.kind === 'ready' ? summary.byStage[s] : '—'}
                icon={cfg.icon}
                colorScheme={cfg.color}
              />
            </Link>
          );
        })}
      </section>

      {hearings.length > 0 && (
      <section className="bg-white border border-canvas-line rounded-2xl shadow-sm p-5 space-y-3 text-xs">
        <div className="flex items-center justify-between pb-2 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-brand" />
            <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <span>Upcoming Hearings</span>
              <InfoTip text="Scheduled hearings for your assigned patent cases. Automatic 7-day and 1-day email & portal reminders are enabled." />
            </h2>
          </div>
          <span className="text-gray-500 font-semibold">{hearings.length} scheduled</span>
        </div>
        {hearings.length === 0 ? (
          <p className="py-4 text-center text-gray-500">No upcoming hearings scheduled for your cases.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {hearings.map((h) => (
              <li key={h.patentId} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-rose-700">{h.applicationNumber || h.trackingNumber || 'DOCKET PENDING'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                      {new Date(h.hearingAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  </div>
                  <p className="font-bold text-gray-900 uppercase mt-0.5">{h.title}</p>
                </div>
                <Link href={`/legal/patents/${encodeURIComponent(h.patentId)}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-brand bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition">
                  Open <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-white border border-canvas-line rounded-2xl shadow-sm text-xs flex flex-col">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-1.5">
                <span>Recently updated open cases</span>
                <InfoTip text="Active patent cases assigned to you. Click Open to update stages, generate Form 1–18/Form 2, schedule hearings, or chat." />
              </h2>
              <p className="text-xs text-gray-500">Your active assigned patent cases</p>
            </div>
            <Link href="/legal/patents" className="inline-flex items-center gap-1 py-1 font-semibold text-brand hover:text-brand-hover">
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {cases.kind !== 'ready' ? (
            <p className="px-5 py-10 text-center text-gray-500">{cases.kind === 'loading' ? 'Loading…' : ''}</p>
          ) : summary.open.length === 0 ? (
            <p className="px-5 py-10 text-center text-gray-500" data-testid="legal-dashboard-empty">You have no open cases. The Administrator assigns cases to you.</p>
          ) : (
            <ul className="divide-y divide-gray-100 flex-1">
              {summary.open.slice(0, 8).map((c) => (
                <li key={c.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-gray-50/60" data-testid={`legal-dashboard-case-${c.id}`}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block font-mono text-[11px] font-semibold text-rose-700">
                      {c.disclosureTrackingNumber || c.applicationNumber || '—'}
                    </span>
                    <p className="font-bold text-sm text-gray-900 uppercase leading-snug text-justify break-words">
                      {c.disclosureTitle}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                    <StatusBadge status={c.currentStage} size="sm" />
                    <Link href={`/legal/patents/${encodeURIComponent(c.id)}`} className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-brand bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition">
                      Open <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {cases.kind === 'ready' && (summary.byStage.GRANTED > 0 || summary.closed > 0) && (
            <p className="px-5 py-3 border-t border-gray-100 text-gray-500">{summary.byStage.GRANTED} granted · {summary.closed} closed as Rejected or Abandoned</p>
          )}
        </section>

        <div className="space-y-6">
          <LeaderboardWidget role="Legal" />
          <CalendarWidget role="Legal" />
        </div>
      </div>
    </PortalShell>
  );
}
