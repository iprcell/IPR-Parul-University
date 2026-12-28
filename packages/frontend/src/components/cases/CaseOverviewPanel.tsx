'use client';

import React from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import type { AdminUserListItemDto, CaseOverviewItemDto } from '@ipr/shared';
import { PATENT_STAGES, PATENT_STAGE_LABELS, isPatentStage } from '@ipr/shared/stages';
import { StatusBadge } from '../ui/StatusBadge';
import { EMPTY_FILTERS, PAGE_SIZE, type CaseFilters, type OverviewState } from './useCaseOverview';

const AWAITING = 'AWAITING_ASSIGNMENT';

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const stageTabLabel = (key: string) => (key === '' ? 'All' : key === AWAITING ? 'Awaiting Legal' : isPatentStage(key) ? PATENT_STAGE_LABELS[key] : key);

interface Props {
  role: 'Administrator' | 'Legal';
  state: OverviewState;
  filters: CaseFilters;
  setFilters: (patch: Partial<CaseFilters>) => void;
  reset: () => void;
  page: number;
  setPage: (p: number) => void;
  /** Administrator only: officers for the handler filter. */
  officers?: AdminUserListItemDto[];
  /** Administrator only: checkbox selection of cases that still await Legal. */
  selected?: ReadonlySet<string>;
  onToggle?: (disclosureId: string) => void;
  onTogglePage?: (items: CaseOverviewItemDto[], on: boolean) => void;
  openHref: (item: CaseOverviewItemDto) => string | null;
  accent: string;
}

/** Stage tabs with counts, filters, the case table and paging — shared by the Administrator and Legal pages. */
export function CaseOverviewPanel({ role, state, filters, setFilters, reset, page, setPage, officers, selected, onToggle, onTogglePage, openHref, accent }: Props) {
  const isAdmin = role === 'Administrator';
  const counts = state.kind === 'ready' ? state.data.stageCounts : {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const tabs = ['', ...(isAdmin ? [AWAITING] : []), ...PATENT_STAGES];
  const countOf = (key: string) => (key === '' ? total : counts[key] ?? 0);
  const filtered = filters.q.trim() !== '' || filters.handlerId !== '' || filters.from !== '' || filters.to !== '';

  const items = state.kind === 'ready' ? state.data.items : [];
  const matching = state.kind === 'ready' ? state.data.total : 0;
  const pages = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const selectable = isAdmin && onToggle ? items.filter((i) => i.patentApplicationId === null && i.disclosureStatus !== 'DRAFT') : [];
  const allSelected = selectable.length > 0 && selectable.every((i) => selected?.has(i.disclosureId));

  return (
    <>
      <div role="tablist" aria-label="Filter by stage" data-testid="stage-tabs" className="flex gap-1.5 overflow-x-auto pb-1 text-xs">
        {tabs.map((key) => {
          const active = filters.stage === key;
          return (
            <button
              key={key || 'all'}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`stage-tab-${key || 'ALL'}`}
              onClick={() => setFilters({ stage: key })}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border font-semibold transition ${active ? `${accent} text-white border-transparent` : 'bg-white text-gray-700 border-canvas-line hover:bg-gray-50'}`}
            >
              {stageTabLabel(key)}
              <span data-testid={`stage-count-${key || 'ALL'}`} className={`px-1.5 rounded-md text-[11px] ${active ? 'bg-white/25' : countOf(key) === 0 ? 'bg-gray-100 text-gray-400' : 'bg-gray-100 text-gray-700'}`}>{state.kind === 'ready' ? countOf(key) : '–'}</span>
            </button>
          );
        })}
      </div>

      <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm flex flex-wrap items-end gap-3 text-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input type="search" value={filters.q} onChange={(e) => setFilters({ q: e.target.value })} placeholder="Search title, tracking number or inventor…" aria-label="Search cases" data-testid="case-search" className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-xl" />
        </div>
        {isAdmin && (
          <label className="block">
            <span className="block text-gray-500 mb-1">Handled by</span>
            <select value={filters.handlerId} onChange={(e) => setFilters({ handlerId: e.target.value })} aria-label="Filter by Legal officer" data-testid="case-handler-filter" className="px-3 py-2 border border-gray-300 rounded-xl bg-white">
              <option value="">Anyone</option>
              {(officers ?? []).filter((o) => o.status === 'ACTIVE').map((o) => <option key={o.id} value={o.id}>{o.fullName}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className="block text-gray-500 mb-1">Submitted from</span>
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilters({ from: e.target.value })} aria-label="Submitted from" data-testid="case-from" className="px-3 py-2 border border-gray-300 rounded-xl" />
        </label>
        <label className="block">
          <span className="block text-gray-500 mb-1">to</span>
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilters({ to: e.target.value })} aria-label="Submitted to" data-testid="case-to" className="px-3 py-2 border border-gray-300 rounded-xl" />
        </label>
        {(filtered || filters.stage !== EMPTY_FILTERS.stage) && (
          <button type="button" onClick={reset} data-testid="case-reset" className="inline-flex items-center gap-1 px-3 py-2 text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl font-semibold"><X className="w-3.5 h-3.5" /> Clear filters</button>
        )}
      </section>

      {state.kind === 'error' && (
        <div role="alert" data-testid="case-error" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />{state.message}
        </div>
      )}

      <section className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden text-xs">
        {state.kind === 'loading' ? (
          <div className="py-12 text-center text-gray-500" data-testid="case-loading">Loading cases…</div>
        ) : state.kind === 'ready' && items.length === 0 ? (
          <div className="py-12 text-center text-gray-500" data-testid="case-empty">
            {total === 0 && !filtered
              ? isAdmin ? 'No disclosures have been submitted yet.' : 'No cases are assigned to you yet. The Administrator assigns cases from Submitted Disclosures.'
              : 'No cases match these filters.'}
          </div>
        ) : state.kind === 'ready' ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left" data-testid="case-table">
                <thead>
                  <tr className="bg-gray-50 border-b border-canvas-line text-gray-500 uppercase tracking-wider text-[11px]">
                    {isAdmin && onToggle && (
                      <th className="px-4 py-3 w-8">
                        <input type="checkbox" aria-label="Select all awaiting cases on this page" data-testid="case-select-page" disabled={selectable.length === 0} checked={allSelected} onChange={(e) => onTogglePage?.(selectable, e.target.checked)} />
                      </th>
                    )}
                    <th className="px-4 py-3 font-semibold">Tracking No.</th>
                    <th className="px-4 py-3 font-semibold">Title</th>
                    <th className="px-4 py-3 font-semibold">Inventor</th>
                    <th className="px-4 py-3 font-semibold">Submitted</th>
                    {isAdmin && <th className="px-4 py-3 font-semibold">Handled by</th>}
                    <th className="px-4 py-3 font-semibold">Stage</th>
                    <th className="px-4 py-3 font-semibold">Last changed</th>
                    <th className="px-4 py-3 font-semibold text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((c) => {
                    const href = openHref(c);
                    const canSelect = isAdmin && onToggle && c.patentApplicationId === null && c.disclosureStatus !== 'DRAFT';
                    return (
                      <tr key={c.disclosureId} className="hover:bg-gray-50/60" data-testid={`case-row-${c.disclosureId}`}>
                        {isAdmin && onToggle && (
                          <td className="px-4 py-3">
                            {canSelect && <input type="checkbox" aria-label={`Select ${c.title}`} data-testid={`case-select-${c.disclosureId}`} checked={selected?.has(c.disclosureId) ?? false} onChange={() => onToggle(c.disclosureId)} />}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] font-semibold text-brand">{c.trackingNumber ?? '—'}</td>
                        <td className="min-w-[14rem] px-4 py-3 font-semibold text-gray-900 uppercase">{c.title}</td>
                        <td className="px-4 py-3 text-gray-700">{c.inventorName}</td>
                        <td className="px-4 py-3 text-gray-600">{fmtDate(c.submittedAt)}</td>
                        {isAdmin && <td className="px-4 py-3 text-gray-700" data-testid={`case-handler-${c.disclosureId}`}>{c.handlerName ? `${c.handlerName}${c.handlerClassification ? ` · ${c.handlerClassification === 'EXTERNAL' ? 'External' : 'Internal'}` : ''}` : '—'}</td>}
                        <td className="px-4 py-3">
                          {c.currentStage ? <StatusBadge status={c.currentStage} size="sm" /> : <span className="text-gray-500">Awaiting Legal</span>}
                          {c.disclosureStatus === 'DRAFT' && c.currentStage && <span data-testid={`case-revision-${c.disclosureId}`} className="ml-1.5 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-semibold">With inventor</span>}
                        </td>
                        <td className="px-4 py-3 text-gray-600">{fmtDate(c.updatedAt)}</td>
                        <td className="px-4 py-3 text-right">
                          {href && <Link href={href} data-testid={`case-open-${c.disclosureId}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200">Open <ArrowRight className="w-3.5 h-3.5" /></Link>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-gray-600" data-testid="case-pager">
              <span data-testid="case-range">Showing {page * PAGE_SIZE + 1}–{page * PAGE_SIZE + items.length} of {matching}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPage(page - 1)} disabled={page === 0} aria-label="Previous page" data-testid="case-prev" className="p-1.5 rounded-lg border border-canvas-line disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
                <span>Page {page + 1} of {pages}</span>
                <button type="button" onClick={() => setPage(page + 1)} disabled={page + 1 >= pages} aria-label="Next page" data-testid="case-next" className="p-1.5 rounded-lg border border-canvas-line disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
              </div>
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}
