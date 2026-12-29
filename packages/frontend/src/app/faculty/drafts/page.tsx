'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, PlusCircle, RefreshCw } from 'lucide-react';
import type { DisclosureListItemDto } from '@ipr/shared';
import { PortalShell } from '../../../components/layout/PortalShell';
import { DataTable } from '../../../components/ui/DataTable';

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; drafts: DisclosureListItemDto[] };

/** Faculty: the unfinished disclosures this user has started, from the portal database. */
export default function FacultyDraftsPage() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const res = await fetch('/api/bff/disclosures', { credentials: 'include', cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || body.message || 'Unable to load your drafts.');
      const all: DisclosureListItemDto[] = Array.isArray(body.disclosures) ? body.disclosures : [];
      setState({ kind: 'ready', drafts: all.filter((d) => d.status === 'DRAFT') });
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : 'Network error while loading your drafts.' });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const columns = [
    { key: 'title', header: 'Draft Title', className: 'min-w-[14rem]', render: (d: DisclosureListItemDto) => <span className="font-bold text-gray-900 uppercase">{d.title}</span> },
    { key: 'updatedAt', header: 'Last Modified', className: 'w-36 text-xs text-gray-500', render: (d: DisclosureListItemDto) => new Date(d.updatedAt).toLocaleDateString() },
    {
      key: 'actions',
      header: 'Action',
      className: 'w-24 text-right',
      render: (d: DisclosureListItemDto) => (
        <Link href={`/faculty/disclosures/${d.id}/edit`} className="px-3 py-1.5 text-xs font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 rounded-lg border border-primary-200 transition">
          Edit Draft
        </Link>
      )
    }
  ];

  return (
    <PortalShell
      role="Faculty"
      currentPath="/faculty/drafts"
      title="Manage Research Drafts"
      subtitle="Unfinished invention disclosures in preparation before formal institutional review"
      actions={
        <Link href="/faculty/create" className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand hover:bg-brand-hover text-white text-xs font-semibold rounded-xl shadow-sm transition">
          <PlusCircle className="w-4 h-4" />
          <span>New Draft</span>
        </Link>
      }
    >
      {state.kind === 'loading' && <p className="text-xs text-gray-500" data-testid="drafts-loading">Loading your drafts...</p>}
      {state.kind === 'error' && (
        <div role="alert" data-testid="drafts-error" className="flex items-center gap-3 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{state.message}</span>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-lg"><RefreshCw className="w-3.5 h-3.5" />Retry</button>
        </div>
      )}
      {state.kind === 'ready' && (
        state.drafts.length === 0
          ? <p className="text-xs text-gray-500" data-testid="drafts-empty">You have no drafts. Use &quot;New Draft&quot; to start one.</p>
          : <DataTable columns={columns} data={state.drafts} rowKey={(d) => d.id} searchPlaceholder="Search drafts..." />
      )}
    </PortalShell>
  );
}
