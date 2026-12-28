'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { DateTimePicker } from '../ui/DateTimePicker';
import { ALLOWED_STAGE_TRANSITIONS, PATENT_STAGE_LABELS, isPatentStage, nextPatentStage, type PatentStage } from '@ipr/shared/stages';

interface Props {
  patent: { id: string; currentStage: string };
  title: string;
  csrfToken: string;
  initialStage?: PatentStage;
  onClose: () => void;
  onCompleted: (message: string) => void;
}

/** Move a patent case to its next stage, or close it as Rejected / Abandoned. */
export function StageTransitionDialog({ patent, title, csrfToken, initialStage, onClose, onCompleted }: Props) {
  const allowed: readonly PatentStage[] = isPatentStage(patent.currentStage) ? ALLOWED_STAGE_TRANSITIONS[patent.currentStage] : [];
  const forward = isPatentStage(patent.currentStage) ? nextPatentStage(patent.currentStage) : null;
  const [toStage, setToStage] = useState<PatentStage | ''>(
    initialStage && allowed.includes(initialStage) ? initialStage : (forward ?? allowed[0] ?? '')
  );
  const [note, setNote] = useState('');
  const [applicationNumber, setApplicationNumber] = useState('');
  const [filingDate, setFilingDate] = useState('');
  const [publicationNumber, setPublicationNumber] = useState('');
  const [publicationDate, setPublicationDate] = useState('');
  const [hearingAt, setHearingAt] = useState('');
  const [paymentDoc, setPaymentDoc] = useState<File | null>(null);
  const [publishedDoc, setPublishedDoc] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const closing = toStage === 'REJECTED' || toStage === 'ABANDONED';

  const needsFilingDetails = patent.currentStage === 'FILING' && toStage === 'PUBLISHING';
  const needsPubDetails = patent.currentStage === 'PUBLISHING' && toStage === 'FER';
  const needsHearingDate = toStage === 'HEARING';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!toStage || !allowed.includes(toStage)) { setError('Choose the next stage.'); return; }
    if (!note.trim()) { setError('Add a short note explaining this change.'); return; }
    if (needsFilingDetails && (!applicationNumber.trim() || !filingDate.trim())) {
      setError('Application Number and Filing Date are required after completing the Filing stage.');
      return;
    }
    if (needsPubDetails && (!publicationNumber.trim() || !publicationDate.trim())) {
      setError('Publication Number and Publication Date are required after completing the Publishing stage.');
      return;
    }
    if (needsHearingDate && !hearingAt.trim()) {
      setError('Hearing Date & Time is required when moving to Hearing stage.');
      return;
    }
    if (needsHearingDate && new Date(hearingAt).getTime() < Date.now()) {
      setError('Hearing Date & Time cannot be in the past.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const payload: Record<string, string> = { toStage, transitionReason: note.trim() };
      if (needsFilingDetails) {
        payload.applicationNumber = applicationNumber.trim();
        payload.filingDate = filingDate.trim();
      } else if (needsPubDetails) {
        payload.publicationNumber = publicationNumber.trim();
        payload.publicationDate = publicationDate.trim();
      } else if (needsHearingDate) {
        payload.hearingAt = new Date(hearingAt).toISOString();
      }
      const res = await fetch(`/api/bff/patents/${patent.id}/stage-transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.detail || data.message || 'Could not change the stage.'); return; }

      const docToUpload = needsFilingDetails ? paymentDoc : needsPubDetails ? publishedDoc : null;
      const docType = needsFilingDetails ? 'PAYMENT_RECEIPT' : needsPubDetails ? 'PUBLISHED_PATENT' : null;
      if (docToUpload && docType) {
        try {
          const bytes = await docToUpload.arrayBuffer();
          const docRes = await fetch(`/api/bff/patents/${patent.id}/stage-documents?docType=${docType}`, {
            method: 'POST',
            headers: {
              'Content-Type': docToUpload.type || 'application/octet-stream',
              'X-File-Name': docToUpload.name,
              'X-CSRF-Token': csrfToken
            },
            credentials: 'include',
            body: bytes
          });
          if (!docRes.ok) {
            const docErr = await docRes.json().catch(() => ({}));
            onCompleted(`Moved "${title}" to ${PATENT_STAGE_LABELS[toStage]}, but document upload failed: ${docErr.detail || docErr.message || docRes.status}.`);
            return;
          }
        } catch {
          onCompleted(`Moved "${title}" to ${PATENT_STAGE_LABELS[toStage]}, but document upload failed.`);
          return;
        }
      }

      onCompleted(`Moved "${title}" to ${PATENT_STAGE_LABELS[toStage]}.`);
    } catch {
      setError('Network error while changing the stage.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="stage-dialog-title" data-testid="stage-transition-dialog" className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-4 text-xs max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <h2 id="stage-dialog-title" className="text-base font-bold text-gray-900">Change stage</h2>
          <button type="button" onClick={onClose} aria-label="Close stage dialog"><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-gray-600">
            <span className="font-semibold text-gray-900">{title}</span> is at{' '}
            <strong>{isPatentStage(patent.currentStage) ? PATENT_STAGE_LABELS[patent.currentStage] : patent.currentStage}</strong>.
          </p>
          <div>
            <label htmlFor="stage-select" className="block font-semibold text-gray-700 mb-1">Move to</label>
            <select id="stage-select" data-testid="stage-select" value={toStage} onChange={(e) => setToStage(e.target.value as PatentStage)} className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white">
              {allowed.map((s) => <option key={s} value={s}>{s === forward ? `${PATENT_STAGE_LABELS[s]} (next stage)` : `Close as ${PATENT_STAGE_LABELS[s]}`}</option>)}
            </select>
          </div>
          {needsFilingDetails && (
            <div className="space-y-3 p-3 rounded-xl bg-gray-50 border border-gray-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="stage-app-number" className="block font-semibold text-gray-700 mb-1">Application Number *</label>
                  <input id="stage-app-number" type="text" required value={applicationNumber} onChange={(e) => setApplicationNumber(e.target.value)} placeholder="e.g. 202621012345" className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white" />
                </div>
                <div>
                  <label htmlFor="stage-filing-date" className="block font-semibold text-gray-700 mb-1">Filing Date *</label>
                  <input id="stage-filing-date" type="date" required value={filingDate} onChange={(e) => setFilingDate(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white" />
                </div>
              </div>
              <div>
                <label htmlFor="stage-payment-doc" className="block font-semibold text-gray-700 mb-1">Payment Receipt / Filing Document (PDF / Word / Image)</label>
                <input id="stage-payment-doc" type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" onChange={(e) => setPaymentDoc(e.target.files?.[0] ?? null)} className="w-full text-xs text-gray-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-rose-50 file:text-brand file:font-semibold" />
              </div>
            </div>
          )}
          {needsPubDetails && (
            <div className="space-y-3 p-3 rounded-xl bg-gray-50 border border-gray-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="stage-pub-number" className="block font-semibold text-gray-700 mb-1">Publication Number *</label>
                  <input id="stage-pub-number" type="text" required value={publicationNumber} onChange={(e) => setPublicationNumber(e.target.value)} placeholder="e.g. 202621012345 A" className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white" />
                </div>
                <div>
                  <label htmlFor="stage-pub-date" className="block font-semibold text-gray-700 mb-1">Publication Date *</label>
                  <input id="stage-pub-date" type="date" required value={publicationDate} onChange={(e) => setPublicationDate(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white" />
                </div>
              </div>
              <div>
                <label htmlFor="stage-published-doc" className="block font-semibold text-gray-700 mb-1">Published Patent Document (PDF / Word / Image)</label>
                <input id="stage-published-doc" type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" onChange={(e) => setPublishedDoc(e.target.files?.[0] ?? null)} className="w-full text-xs text-gray-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-rose-50 file:text-brand file:font-semibold" />
              </div>
            </div>
          )}
          {needsHearingDate && (
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
              <label htmlFor="stage-hearing-at" className="block font-semibold text-gray-700 mb-1">Hearing Date &amp; Time *</label>
              <DateTimePicker id="stage-hearing-at" value={hearingAt} onChange={setHearingAt} disablePast />
            </div>
          )}
          <div>
            <label htmlFor="stage-note" className="block font-semibold text-gray-700 mb-1">Note *</label>
            <textarea id="stage-note" data-testid="stage-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-xl" />
          </div>
          {closing && <p className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900">This closes the case. A closed case cannot be moved again.</p>}
          {error && <div role="alert" data-testid="stage-dialog-error" className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700">{error}</div>}
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onClick={onClose} className="px-4 py-2 font-medium text-gray-700 bg-gray-100 rounded-xl">Cancel</button>
            <button type="submit" disabled={submitting || allowed.length === 0} data-testid="stage-submit" className="px-4 py-2 font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl disabled:opacity-50">
              {submitting ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
