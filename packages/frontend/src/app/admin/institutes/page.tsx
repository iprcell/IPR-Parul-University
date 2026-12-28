'use client';

import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, Check, Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import { INDIAN_STATES_AND_UTS } from '../../../components/ui/geo-options';
import type { InstituteDto } from '@ipr/shared';
import { PortalShell } from '../../../components/layout/PortalShell';
import { useAdminSession } from '../../../components/admin/useAdminSession';
import { useInstitutes } from '../../../components/institutes/useInstitutes';
import { postJson } from '../../../components/workflow/api';

interface Draft {
  id: string | null;
  name: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  isActive: boolean;
}

const EMPTY: Draft = { id: null, name: '', addressLine: '', city: '', state: '', pincode: '', isActive: true };
const toDraft = (i: InstituteDto): Draft => ({
  id: i.id, name: i.name, addressLine: i.addressLine ?? '', city: i.city ?? '', state: i.state ?? '', pincode: i.pincode ?? '', isActive: i.isActive
});
const input = 'w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs';

/** Administrator: the institutes offered in every institute selection, with the address printed on the forms. */
export default function AdminInstitutesPage() {
  const session = useAdminSession();
  const { state, reload } = useInstitutes(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const csrf = session.status === 'ready' ? session.csrfToken : '';
  const user = session.status === 'ready' ? { fullName: session.user.fullName, email: session.user.email } : null;

  const rows = useMemo(() => {
    if (state.kind !== 'ready') return [];
    const q = query.trim().toLowerCase();
    return q ? state.institutes.filter((i) => i.name.toLowerCase().includes(q)) : state.institutes;
  }, [state, query]);

  const missingAddress = state.kind === 'ready' ? state.institutes.filter((i) => i.isActive && !i.addressLine).length : 0;

  async function save(next: Draft) {
    setBusy(true);
    setMessage(null);
    try {
      await postJson('/institutes', {
        id: next.id, name: next.name, addressLine: next.addressLine, city: next.city, state: next.state, pincode: next.pincode, isActive: next.isActive
      }, csrf, 'The institute could not be saved.');
      setMessage({ kind: 'ok', text: next.id ? 'Institute updated.' : 'Institute added.' });
      setDraft(null);
      reload();
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'The institute could not be saved.' });
    } finally {
      setBusy(false);
    }
  }

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const moveInstitute = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= rows.length || busy) return;
    const reordered = [...rows];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/bff/institutes/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.status === 'ready' ? session.csrfToken : '' },
        credentials: 'include',
        body: JSON.stringify({ ids: reordered.map((r) => r.id) })
      });
      if (res.ok) {
        await reload();
        setMessage({ kind: 'ok', text: `Moved "${moved.name}" ${delta < 0 ? 'up' : 'down'}.` });
      } else {
        setMessage({ kind: 'error', text: 'Could not update institute order.' });
      }
    } catch {
      setMessage({ kind: 'error', text: 'Network error reordering institutes.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PortalShell
      role="Administrator"
      currentPath="/admin/institutes"
      title="Institutes"
      subtitle="The list offered wherever an institute is chosen. The address is printed on the patent forms."
      isBackendConnected={session.status === 'ready'}
      user={user}
      actions={
        <div className="flex gap-2">
          <button type="button" onClick={reload} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded-xl"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
          <button type="button" onClick={() => { setMessage(null); setDraft({ ...EMPTY }); }} data-testid="institute-add" className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand hover:bg-brand-hover text-white text-xs font-semibold rounded-xl"><Plus className="w-3.5 h-3.5" /> Add institute</button>
        </div>
      }
    >
      {message && (
        <div role={message.kind === 'error' ? 'alert' : 'status'} data-testid="institute-message" className={`rounded-2xl border p-3 text-xs flex items-center gap-2 ${message.kind === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          {message.kind === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}{message.text}
        </div>
      )}

      {draft && (
        <form
          onSubmit={(e) => { e.preventDefault(); void save(draft); }}
          data-testid="institute-form"
          className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm grid gap-3 md:grid-cols-6 text-xs"
        >
          <h2 className="md:col-span-6 text-sm font-bold text-gray-900">{draft.id ? 'Edit institute' : 'Add institute'}</h2>
          <label className="md:col-span-6 block"><span className="block font-semibold text-gray-700 mb-1">Name <span className="text-rose-600">*</span></span>
            <input className={input} required maxLength={255} value={draft.name} onChange={(e) => set({ name: e.target.value })} data-testid="institute-name" /></label>
          <label className="md:col-span-6 block"><span className="block font-semibold text-gray-700 mb-1">Address</span>
            <input className={input} maxLength={500} value={draft.addressLine} onChange={(e) => set({ addressLine: e.target.value })} data-testid="institute-address" /></label>
          <label className="md:col-span-2 block"><span className="block font-semibold text-gray-700 mb-1">City</span>
            <input className={input} maxLength={120} value={draft.city} onChange={(e) => set({ city: e.target.value })} data-testid="institute-city" /></label>
          <label className="md:col-span-2 block"><span className="block font-semibold text-gray-700 mb-1">State</span>
            <select className={input} value={draft.state} onChange={(e) => set({ state: e.target.value })} data-testid="institute-state">
              <option value="">Select State / UT</option>
              {INDIAN_STATES_AND_UTS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select></label>
          <label className="md:col-span-1 block"><span className="block font-semibold text-gray-700 mb-1">Pincode</span>
            <input className={input} inputMode="numeric" maxLength={6} value={draft.pincode} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '') })} data-testid="institute-pincode" /></label>
          <label className="md:col-span-1 flex items-end gap-2 pb-2"><input type="checkbox" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} data-testid="institute-active" /><span className="font-semibold text-gray-700">Active</span></label>
          <div className="md:col-span-6 flex gap-2">
            <button type="submit" disabled={busy} data-testid="institute-save" className="px-4 py-2 bg-brand hover:bg-brand-hover disabled:opacity-50 text-white font-semibold rounded-xl">{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setDraft(null)} className="inline-flex items-center gap-1 px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-xl"><X className="w-3.5 h-3.5" /> Cancel</button>
          </div>
          {draft.id && <p className="md:col-span-6 text-gray-500">Renaming an institute does not change disclosures that already carry the old name. A deactivated institute disappears from new selections only.</p>}
        </form>
      )}

      <div className="bg-white border border-gray-100 rounded-2xl p-3 shadow-sm flex items-center gap-2 text-xs">
        <Search className="w-4 h-4 text-gray-400" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search institutes" data-testid="institute-search" className="flex-1 outline-none" />
        {missingAddress > 0 && <span data-testid="institute-missing" className="text-amber-700 font-semibold">{missingAddress} active without an address</span>}
      </div>

      {(session.status === 'error' || state.kind === 'error') && (
        <div role="alert" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />{session.status === 'error' ? session.message : state.kind === 'error' ? state.message : ''}
        </div>
      )}

      <section className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden text-xs">
        {session.status === 'loading' || state.kind === 'loading' ? (
          <div className="py-12 text-center text-gray-500">Loading institutes…</div>
        ) : state.kind === 'ready' && rows.length === 0 ? (
          <div className="py-12 text-center text-gray-500" data-testid="institute-empty">No institutes match.</div>
        ) : state.kind === 'ready' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left" data-testid="institute-table">
              <thead>
                <tr className="bg-gray-50 border-b border-canvas-line text-gray-500 uppercase tracking-wider text-[11px]">
                  <th className="px-4 py-3 font-semibold">Institute</th>
                  <th className="px-4 py-3 font-semibold">Address</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((i, idx) => (
                  <tr key={i.id} data-testid={`institute-row-${i.id}`} className="align-top hover:bg-gray-50/60">
                    <td className="min-w-[12rem] px-4 py-3 font-semibold text-gray-900">{i.name}</td>
                    <td className="px-4 py-3 text-gray-700">
                      {i.addressLine || i.city || i.state || i.pincode
                        ? [i.addressLine, i.city, i.state, i.pincode].filter(Boolean).join(', ')
                        : <span className="text-amber-700">Not filled in</span>}
                    </td>
                    <td className="px-4 py-3">{i.isActive ? <span className="text-emerald-700 font-semibold">Active</span> : <span className="text-gray-500">Inactive</span>}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" disabled={busy || idx === 0} onClick={() => void moveInstitute(idx, -1)} title="Move up" className="inline-flex items-center p-1 text-gray-600 hover:text-brand disabled:opacity-30 mr-1"><ArrowUp className="w-3.5 h-3.5" /></button>
                      <button type="button" disabled={busy || idx === rows.length - 1} onClick={() => void moveInstitute(idx, 1)} title="Move down" className="inline-flex items-center p-1 text-gray-600 hover:text-brand disabled:opacity-30 mr-3"><ArrowDown className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => { setMessage(null); setDraft(toDraft(i)); }} data-testid={`institute-edit-${i.id}`} className="inline-flex items-center gap-1 text-brand font-semibold mr-3"><Pencil className="w-3.5 h-3.5" /> Edit</button>
                      <button type="button" disabled={busy} onClick={() => void save({ ...toDraft(i), isActive: !i.isActive })} data-testid={`institute-toggle-${i.id}`} className="text-gray-600 font-semibold disabled:opacity-40">{i.isActive ? 'Deactivate' : 'Activate'}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </PortalShell>
  );
}
