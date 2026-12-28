'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Download, FileText, StickyNote, Trash2, Upload, X } from 'lucide-react';
import { PATENT_STAGE_LABELS, isPatentStage, type PatentStage } from '@ipr/shared/stages';
import type { CellReviewDecision, PatentWorkflowDto } from '@ipr/shared';
import { DetailCard } from '../disclosures/SubmissionDetails';
import { postJson } from './api';

const LABEL: Record<CellReviewDecision, string> = {
  ACCEPTED: 'Accepted',
  REVISION_REQUESTED: 'Revision requested',
  REJECTED: 'Rejected'
};

const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

interface StageDocItem {
  docType: 'PAYMENT_RECEIPT' | 'PUBLISHED_PATENT' | 'FER_REPLY';
  fileName: string;
  mimeType: string;
  uploadedAt: string;
}

const STAGE_DOC_SLOTS: Array<{ docType: StageDocItem['docType']; label: string }> = [
  { docType: 'PAYMENT_RECEIPT', label: 'Payment Receipt / Filing Document' },
  { docType: 'PUBLISHED_PATENT', label: 'Published Patent Document' },
  { docType: 'FER_REPLY', label: 'FER Reply Document' }
];

interface Props {
  patentId: string;
  workflow: PatentWorkflowDto;
  csrfToken: string;
  canManageDocs?: boolean;
  onDecided: (message: string) => void;
}

/** Cell Review: accept, request a revision, or reject — with stage documents & decision notes. */
export function CellReviewPanel({ patentId, workflow, csrfToken, canManageDocs = true, onDecided }: Props) {
  const [choice, setChoice] = useState<CellReviewDecision | null>(null);
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const [stageDocs, setStageDocs] = useState<StageDocItem[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState<string | null>(null);
  const [docError, setDocError] = useState('');

  const loadDocs = useCallback(async () => {
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/stage-documents`, { credentials: 'include' });
      const body = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(body.documents)) {
        setStageDocs(body.documents);
      }
    } catch {
      // ignore
    }
  }, [patentId]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs, workflow.currentStage]);

  const uploadStageDoc = async (docType: StageDocItem['docType'], file: File) => {
    setUploadingDoc(docType);
    setDocError('');
    try {
      const bytes = await file.arrayBuffer();
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/stage-documents?docType=${docType}`, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-File-Name': file.name,
          'X-CSRF-Token': csrfToken
        },
        credentials: 'include',
        body: bytes
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDocError(body.detail || body.message || 'Could not upload document.');
        return;
      }
      await loadDocs();
    } catch {
      setDocError('Network error uploading document.');
    } finally {
      setUploadingDoc(null);
    }
  };

  const deleteStageDoc = async (docType: StageDocItem['docType']) => {
    setDocError('');
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/stage-documents/${docType}/delete`, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
        credentials: 'include'
      });
      if (res.ok) await loadDocs();
    } catch {
      setDocError('Network error removing document.');
    }
  };

  const stageHistory = workflow.stageHistory ?? [];
  const hasNotes = stageHistory.length > 0;
  const atCellReview = workflow.currentStage === 'CELL_REVIEW';
  const withInventor = atCellReview && workflow.disclosureStatus !== 'SUBMITTED';
  const canDecide = atCellReview && !withInventor;
  if (!atCellReview && workflow.decisions.length === 0 && !hasNotes) return null;

  const needsRemark = choice !== null && choice !== 'ACCEPTED';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!choice) return;
    if (needsRemark && !remark.trim()) { setError('A remark is required for this decision.'); return; }
    setBusy(true);
    setError('');
    try {
      await postJson(`/patents/${encodeURIComponent(patentId)}/cell-review`, { decision: choice, ...(remark.trim() ? { remark: remark.trim() } : {}) }, csrfToken, 'Could not record the decision.');
      const message = choice === 'ACCEPTED' ? 'Cell Review accepted. The case moved to Drafting.'
        : choice === 'REJECTED' ? 'The case was rejected and closed.'
        : 'Revision requested. The disclosure is back with the inventor.';
      setChoice(null);
      setRemark('');
      onDecided(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the decision.');
    } finally {
      setBusy(false);
    }
  };

  const stageLabel = (s: string | null) =>
    s ? (isPatentStage(s) ? PATENT_STAGE_LABELS[s as PatentStage].split(' (')[0] : s) : 'Start';

  return (
    <DetailCard
      title="Cell Review"
      icon={<ClipboardCheck className="w-4 h-4 text-brand" />}
      testId="cell-review-panel"
      actions={
        hasNotes ? (
          <button
            type="button"
            onClick={() => setNotesOpen(true)}
            data-testid="stage-notes-btn"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-brand border border-brand rounded-xl hover:bg-primary-50"
          >
            <StickyNote className="w-3.5 h-3.5" /> Notes ({stageHistory.length})
          </button>
        ) : undefined
      }
    >
      {withInventor && (
        <p className="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900" data-testid="cell-review-waiting">
          Waiting for the inventor to revise and resubmit the disclosure.
          {workflow.revision && <span className="block mt-1 text-amber-800">Your remark: {workflow.revision.remark}</span>}
        </p>
      )}

      {canDecide && (
        <form onSubmit={submit} className="space-y-3 mb-4" data-testid="cell-review-form">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cell Review decision">
            {(['ACCEPTED', 'REVISION_REQUESTED', 'REJECTED'] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={choice === d}
                data-testid={`decision-${d}`}
                onClick={() => { setChoice(d); setError(''); }}
                className={`px-3 py-2 rounded-xl border font-semibold ${choice === d
                  ? d === 'REJECTED' ? 'bg-rose-600 text-white border-rose-600' : d === 'ACCEPTED' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-amber-500 text-white border-amber-500'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}
              >
                {d === 'ACCEPTED' ? 'Accept' : d === 'REVISION_REQUESTED' ? 'Request revision' : 'Reject'}
              </button>
            ))}
          </div>

          {choice && (
            <>
              <label className="block">
                <span className="block font-semibold text-gray-700 mb-1">
                  {needsRemark ? 'Remark for the inventor (required)' : 'Remark (optional)'}
                </span>
                <textarea
                  value={remark}
                  rows={3}
                  maxLength={2000}
                  onChange={(e) => setRemark(e.target.value)}
                  data-testid="decision-remark"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                />
              </label>
              <p className="text-gray-500" data-testid="decision-hint">
                {choice === 'ACCEPTED' && 'The case moves to Drafting and the inventor is emailed.'}
                {choice === 'REVISION_REQUESTED' && 'The disclosure goes back to the inventor to edit and resubmit. The case stays at Cell Review.'}
                {choice === 'REJECTED' && 'The case is closed as Rejected. This cannot be undone.'}
              </p>
              {error && <p role="alert" data-testid="decision-error" className="text-rose-700">{error}</p>}
              <button type="submit" disabled={busy} data-testid="decision-submit" className="px-4 py-2 bg-brand hover:bg-brand-hover disabled:opacity-50 text-white font-semibold rounded-xl">
                {busy ? 'Saving…' : 'Confirm decision'}
              </button>
            </>
          )}
        </form>
      )}

      {workflow.decisions.length > 0 && (
        <ol className="space-y-2" data-testid="decision-history">
          {workflow.decisions.map((d) => (
            <li key={d.id} className="p-3 bg-gray-50 rounded-xl">
              <p className="font-semibold text-gray-900">{LABEL[d.decision]} <span className="font-normal text-gray-500">· {d.decidedBy} · {fmt(d.decidedAt)}</span></p>
              {d.remark && <p className="text-gray-700 mt-0.5">{d.remark}</p>}
            </li>
          ))}
        </ol>
      )}
      {/* Stage Documents (Payment, Published Patent, FER Reply) */}
      <div className="pt-3 border-t border-gray-100 space-y-2.5">
        <p className="font-bold text-gray-900 flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-brand" />
          <span>Stage Documents</span>
        </p>
        {docError && <p className="text-rose-700 text-xs">{docError}</p>}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {STAGE_DOC_SLOTS.map((slot) => {
            const doc = stageDocs.find((d) => d.docType === slot.docType);
            return (
              <div key={slot.docType} className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 flex flex-col justify-between gap-2">
                <p className="font-semibold text-gray-800">{slot.label}</p>
                {doc ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-emerald-700 font-medium truncate" title={doc.fileName}>{doc.fileName}</p>
                    <div className="flex items-center gap-2">
                      <a
                        href={`/api/bff/patents/${encodeURIComponent(patentId)}/stage-documents/${slot.docType}/download`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand hover:bg-brand-hover text-white font-semibold rounded-lg text-[11px]"
                      >
                        <Download className="w-3 h-3" /> Download
                      </a>
                      {canManageDocs && (
                        <button
                          type="button"
                          onClick={() => void deleteStageDoc(slot.docType)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 font-semibold rounded-lg text-[11px]"
                        >
                          <Trash2 className="w-3 h-3" /> Remove
                        </button>
                      )}
                    </div>
                  </div>
                ) : canManageDocs ? (
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-dashed border-gray-300 rounded-lg bg-white hover:border-brand cursor-pointer text-[11px] font-semibold text-gray-700">
                    <Upload className="w-3 h-3" />
                    <span>{uploadingDoc === slot.docType ? 'Uploading...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                      className="hidden"
                      disabled={uploadingDoc !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadStageDoc(slot.docType, f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                ) : (
                  <p className="text-[11px] text-gray-400">Not uploaded yet</p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {notesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stage-notes-title"
          data-testid="stage-notes-modal"
        >
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 shadow-2xl border border-gray-100 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h2 id="stage-notes-title" className="text-base font-bold text-gray-900">
                Stage Notes
              </h2>
              <button type="button" onClick={() => setNotesOpen(false)} aria-label="Close stage notes">
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-3 pr-1">
              {stageHistory.map((h) => (
                <div key={h.id} className="rounded-xl border border-canvas-line bg-gray-50/70 p-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-gray-900">
                      {h.fromStage ? `${stageLabel(h.fromStage)} → ${stageLabel(h.toStage)}` : stageLabel(h.toStage)}
                    </span>
                    <span className="text-gray-500">{fmt(h.transitionedAt)}</span>
                  </div>
                  {h.transitionedBy && <p className="text-gray-600">By {h.transitionedBy}</p>}
                  <p className="text-gray-800 whitespace-pre-wrap">{h.note || 'No note recorded.'}</p>
                </div>
              ))}
            </div>
            <div className="flex justify-end pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setNotesOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 rounded-xl hover:bg-gray-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </DetailCard>
  );
}
