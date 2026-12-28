'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { AdminUserListItemDto, BulkAssignResultDto, LegalClassification } from '@ipr/shared';

interface Props {
  /** The disclosures chosen in the list. */
  disclosures: Array<{ id: string; title: string }>;
  legalOfficers: AdminUserListItemDto[];
  csrfToken: string;
  onClose: () => void;
  /** Called once the dialog is dismissed after a run, with a summary for the page banner. */
  onCompleted: (message: string) => void;
}

const TYPE_LABEL: Record<LegalClassification, string> = { INTERNAL: 'Internal Legal', EXTERNAL: 'External Legal' };

/** Assign one Legal officer to every selected disclosure. Each one succeeds or fails on its own and the result lists both. */
export function BulkAssignDialog({ disclosures, legalOfficers, csrfToken, onClose, onCompleted }: Props) {
  const [classification, setClassification] = useState<LegalClassification>('INTERNAL');
  const [officerId, setOfficerId] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BulkAssignResultDto | null>(null);

  const officers = useMemo(() => legalOfficers.filter((o) => o.status === 'ACTIVE' && o.legalClassification === classification), [legalOfficers, classification]);
  useEffect(() => {
    if (!officers.some((o) => o.id === officerId)) setOfficerId(officers[0]?.id ?? '');
  }, [officers, officerId]);

  const officer = officers.find((o) => o.id === officerId);
  const summary = (r: BulkAssignResultDto) => `Assigned ${officer?.fullName ?? 'the officer'} to ${r.assigned.length} disclosure${r.assigned.length === 1 ? '' : 's'}${r.failed.length ? `; ${r.failed.length} could not be assigned` : ''}.`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || result) return;
    setError('');
    if (!officerId) { setError(`Choose an active ${TYPE_LABEL[classification]} officer.`); return; }
    if (!confirmStep) { setConfirmStep(true); return; }
    setSubmitting(true);
    try {
      const res = await fetch('/api/bff/disclosures/bulk-legal-assignment', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({
          disclosureIds: disclosures.map((d) => d.id),
          assignedUserId: officerId,
          assignmentType: classification === 'EXTERNAL' ? 'EXTERNAL_LEGAL' : 'INTERNAL_LEGAL',
          ...(notes.trim() ? { notes: notes.trim() } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setConfirmStep(false); setError(data.detail || data.message || 'Failed to assign Authorized Signatory.'); return; }
      setResult({ assigned: data.assigned ?? [], failed: data.failed ?? [] });
    } catch {
      setConfirmStep(false);
      setError('Network error while assigning.');
    } finally {
      setSubmitting(false);
    }
  };

  const close = () => (result ? onCompleted(summary(result)) : onClose());

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="bulk-assign-title" data-testid="bulk-assign-dialog" className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <h2 id="bulk-assign-title" className="text-base font-bold text-gray-900">Assign Legal to {disclosures.length} disclosure{disclosures.length === 1 ? '' : 's'}</h2>
          <button type="button" onClick={close} aria-label="Close dialog"><X className="w-5 h-5 text-gray-400" /></button>
        </div>

        {result ? (
          <div className="space-y-3" data-testid="bulk-result">
            <p className="font-semibold text-gray-900" data-testid="bulk-result-summary">{summary(result)}</p>
            {result.failed.length > 0 && (
              <ul className="space-y-2" data-testid="bulk-failed">
                {result.failed.map((f) => (
                  <li key={f.disclosureId} className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800">
                    <p className="font-semibold">{f.title ?? f.disclosureId}</p>
                    <p>{f.reason}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex justify-end pt-2 border-t border-gray-100">
              <button type="button" onClick={close} data-testid="bulk-done" className="px-4 py-2 font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl">Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <ul className="max-h-32 overflow-y-auto p-3 bg-gray-50 rounded-xl border border-canvas-line space-y-0.5" data-testid="bulk-selected">
              {disclosures.map((d) => <li key={d.id} className="text-gray-800 uppercase">{d.title}</li>)}
            </ul>

            <fieldset>
              <legend className="block font-semibold text-gray-700 mb-1.5">Legal type</legend>
              <div className="grid grid-cols-2 gap-2">
                {(['INTERNAL', 'EXTERNAL'] as const).map((c) => (
                  <button key={c} type="button" aria-pressed={classification === c} data-testid={`bulk-type-${c}`} onClick={() => { setClassification(c); setConfirmStep(false); setError(''); }}
                    className={`rounded-xl border px-3 py-2.5 font-semibold transition ${classification === c ? 'border-brand bg-brand text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-rose-300'}`}>
                    {TYPE_LABEL[c]}
                  </button>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="bulk-officer" className="block font-semibold text-gray-700 mb-1">{TYPE_LABEL[classification]} officer</label>
              {officers.length === 0 ? (
                <p data-testid="bulk-no-officers" className="p-3 rounded-xl border border-dashed border-gray-300 text-gray-600">No active {TYPE_LABEL[classification]} officers yet. Add one under Users → Add Authorized Signatory.</p>
              ) : (
                <select id="bulk-officer" data-testid="bulk-officer" value={officerId} onChange={(e) => { setOfficerId(e.target.value); setConfirmStep(false); }} className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white">
                  {officers.map((o) => <option key={o.id} value={o.id}>{o.fullName} — {o.email}</option>)}
                </select>
              )}
            </div>

            <div>
              <label htmlFor="bulk-notes" className="block font-semibold text-gray-700 mb-1">Notes (optional)</label>
              <textarea id="bulk-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-xl" />
            </div>

            {confirmStep && (
              <div role="alert" data-testid="bulk-confirm-box" className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 space-y-1">
                <p className="font-semibold">Confirm</p>
                <p>{officer?.fullName} will take {disclosures.length} disclosure{disclosures.length === 1 ? '' : 's'}. Each case starts at Cell Review and its inventor and the officer are notified.</p>
              </div>
            )}
            {error && <div role="alert" data-testid="bulk-error" className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700">{error}</div>}

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button type="button" onClick={onClose} className="px-4 py-2 font-medium text-gray-700 bg-gray-100 rounded-xl">Cancel</button>
              <button type="submit" disabled={submitting || officers.length === 0} data-testid={confirmStep ? 'bulk-confirm-btn' : 'bulk-review-btn'} className="px-4 py-2 font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl disabled:opacity-50">
                {submitting ? 'Assigning…' : confirmStep ? 'Confirm' : 'Assign'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
