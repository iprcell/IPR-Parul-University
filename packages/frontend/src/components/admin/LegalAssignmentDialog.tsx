'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { AdminUserListItemDto, DisclosureLegalAssignmentDto, LegalClassification } from '@ipr/shared';

export type LegalAssignmentMode = 'ASSIGN' | 'TAKEOVER';

interface Props {
  mode: LegalAssignmentMode;
  disclosure: { id: string; title: string };
  /** All Legal accounts; the dialog shows only ACTIVE officers of the chosen type. */
  legalOfficers: AdminUserListItemDto[];
  csrfToken: string;
  onClose: () => void;
  /** Called after the server accepted the change, with a message for the page banner. */
  onCompleted: (message: string) => void;
}

const TYPE_LABEL: Record<LegalClassification, string> = { INTERNAL: 'Internal Legal', EXTERNAL: 'External Legal' };

/**
 * Administrator assigns a submitted disclosure to Legal: choose Internal or External
 * first, then pick from that list only. Assignment starts the patent case at Cell
 * Review (migration 018) or moves an open case to the new officer.
 */
export function LegalAssignmentDialog({ mode, disclosure, legalOfficers, csrfToken, onClose, onCompleted }: Props) {
  const [classification, setClassification] = useState<LegalClassification>('INTERNAL');
  const [selectedOfficerId, setSelectedOfficerId] = useState('');
  const [notes, setNotes] = useState('');
  const [current, setCurrent] = useState<DisclosureLegalAssignmentDto | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const officersOfType = useMemo(
    () => legalOfficers.filter((o) => o.status === 'ACTIVE' && o.legalClassification === classification),
    [legalOfficers, classification]
  );

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/bff/disclosures/${disclosure.id}/legal-assignment-history`, { credentials: 'include' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !Array.isArray(data.history)) return;
        const active: DisclosureLegalAssignmentDto | null = data.history.find((h: DisclosureLegalAssignmentDto) => h.status === 'ACTIVE') || null;
        setCurrent(active);
        if (active?.assignmentType === 'EXTERNAL_LEGAL') setClassification('EXTERNAL');
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [disclosure.id]);

  // Keep the selection inside the visible (filtered) list.
  useEffect(() => {
    if (!officersOfType.some((o) => o.id === selectedOfficerId)) setSelectedOfficerId(officersOfType[0]?.id ?? '');
  }, [officersOfType, selectedOfficerId]);

  const chooseType = (c: LegalClassification) => {
    setClassification(c);
    setConfirmStep(false);
    setError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    if (mode === 'ASSIGN' && !selectedOfficerId) {
      setError(`Choose an active ${TYPE_LABEL[classification]} officer.`);
      return;
    }
    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }
    setSubmitting(true);
    try {
      const officer = officersOfType.find((o) => o.id === selectedOfficerId);
      const res = await fetch(
        `/api/bff/disclosures/${disclosure.id}/${mode === 'ASSIGN' ? 'legal-assignment' : 'legal-takeover'}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
          credentials: 'include',
          body: JSON.stringify(
            mode === 'ASSIGN'
              ? { assignedUserId: selectedOfficerId, assignmentType: classification === 'EXTERNAL' ? 'EXTERNAL_LEGAL' : 'INTERNAL_LEGAL', notes: notes.trim() || undefined }
              : { notes: notes.trim() || undefined }
          )
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setConfirmStep(false);
        setError(data.detail || data.message || (mode === 'ASSIGN' ? 'Failed to assign Authorized Signatory.' : 'Failed to record Administrator takeover.'));
        return;
      }
      onCompleted(
        mode === 'ASSIGN'
          ? `Assigned ${officer?.fullName || 'Authorized Signatory'} (${TYPE_LABEL[classification]}) to "${disclosure.title}".`
          : `You took over "${disclosure.title}" as Administrator.`
      );
    } catch {
      setConfirmStep(false);
      setError('Network error while updating the Legal assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const currentLabel = current
    ? current.assignmentType === 'ADMIN_TAKEOVER'
      ? `Administrator (${current.assignedUserName})`
      : `${current.assignedUserName} (${current.assignmentType === 'EXTERNAL_LEGAL' ? 'External' : 'Internal'} Legal)`
    : 'Not assigned yet';

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="assign-legal-title" data-testid="assign-legal-dialog" className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-4 text-xs max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <h2 id="assign-legal-title" className="text-base font-bold text-gray-900">
            {mode === 'ASSIGN' ? 'Assign Legal' : 'Take over as Administrator'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close assignment dialog"><X className="w-5 h-5 text-gray-400" /></button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div className="p-3 bg-gray-50 rounded-xl border border-canvas-line space-y-1">
            <p className="font-semibold text-gray-900 uppercase">{disclosure.title}</p>
            <p className="text-gray-600">Currently handled by: <strong data-testid="assign-current-owner">{currentLabel}</strong></p>
          </div>

          {mode === 'ASSIGN' && (
            <>
              <fieldset>
                <legend className="block font-semibold text-gray-700 mb-1.5">Legal type</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['INTERNAL', 'EXTERNAL'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={classification === c}
                      data-testid={`assign-type-${c}`}
                      onClick={() => chooseType(c)}
                      className={`rounded-xl border px-3 py-2.5 font-semibold transition ${classification === c ? 'border-brand bg-brand text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-rose-300'}`}
                    >
                      {TYPE_LABEL[c]}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div>
                <label htmlFor="assign-officer-select" className="block font-semibold text-gray-700 mb-1">
                  {TYPE_LABEL[classification]} officer
                </label>
                {officersOfType.length === 0 ? (
                  <p data-testid="assign-no-officers" className="p-3 rounded-xl border border-dashed border-gray-300 text-gray-600">
                    No active {TYPE_LABEL[classification]} officers yet. Add one under Users → Add Authorized Signatory.
                  </p>
                ) : (
                  <select
                    id="assign-officer-select"
                    data-testid="assign-officer-select"
                    value={selectedOfficerId}
                    onChange={(e) => { setSelectedOfficerId(e.target.value); setConfirmStep(false); }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white"
                  >
                    {officersOfType.map((o) => (
                      <option key={o.id} value={o.id}>{o.fullName} — {o.email}</option>
                    ))}
                  </select>
                )}
              </div>
            </>
          )}

          <div>
            <label htmlFor="assign-notes-input" className="block font-semibold text-gray-700 mb-1">Notes (optional)</label>
            <textarea id="assign-notes-input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-xl" />
          </div>

          {confirmStep && (
            <div role="alert" data-testid="assign-confirm-box" className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 space-y-1">
              <p className="font-semibold">Confirm</p>
              <p>
                {current
                  ? `The current assignment (${currentLabel}) will end and stay in the history. The case keeps its current stage.`
                  : 'This starts the patent case at Cell Review.'}
                {mode === 'TAKEOVER' && ' No Authorized Signatory will be on the case until you assign one.'}
              </p>
            </div>
          )}

          {error && <div role="alert" data-testid="assign-dialog-error" className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700">{error}</div>}

          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onClick={onClose} className="px-4 py-2 font-medium text-gray-700 bg-gray-100 rounded-xl">Cancel</button>
            <button
              type="submit"
              disabled={submitting || (mode === 'ASSIGN' && officersOfType.length === 0)}
              data-testid={confirmStep ? 'assign-confirm-btn' : 'assign-review-btn'}
              className="px-4 py-2 font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl disabled:opacity-50"
            >
              {submitting ? 'Saving…' : confirmStep ? 'Confirm' : mode === 'ASSIGN' ? 'Assign' : 'Take over'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
