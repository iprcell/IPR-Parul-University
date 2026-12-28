'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, ArrowRightLeft, CheckCircle2, FileText, Lock, X } from 'lucide-react';
import type { AttachmentItemDto } from '@ipr/shared';
import { TERMINAL_PATENT_STAGES, isPatentStage } from '@ipr/shared/stages';
import { PortalShell } from '../../../../components/layout/PortalShell';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { usePortalSession } from '../../../../components/session/usePortalSession';
import { legalTypeLabel } from '../../../../components/legal/useLegalCases';
import { StageTrack } from '../../../../components/patents/StageTrack';
import { StageTransitionDialog } from '../../../../components/patents/StageTransitionDialog';
import { AttachmentsCard, DetailCard, DetailRow, InventionDetailsCard, InventorsCard } from '../../../../components/disclosures/SubmissionDetails';
import { hydrateForm, type FormState } from '../../../../components/student/disclosure-form-model';
import { CellReviewPanel } from '../../../../components/workflow/CellReviewPanel';
import { HearingCard } from '../../../../components/workflow/HearingCard';
import { FerReplyCard } from '../../../../components/workflow/FerReplyCard';
import { StageChat } from '../../../../components/workflow/StageChat';
import { PatentFormsPanel } from '../../../../components/forms/PatentFormsPanel';
import { useWorkflow } from '../../../../components/workflow/useWorkflow';

interface PatentCase {
  id: string;
  disclosureId: string;
  currentStage: string;
  applicationNumber: string | null;
  filingDate: string | null;
  createdAt: string;
  updatedAt: string;
}

interface DisclosureInfo {
  id: string;
  title: string;
  trackingNumber: string | null;
  submissionTimestamp: string | null;
  form: FormState;
  attachments: AttachmentItemDto[] | null;
}

type PageState =
  | { kind: 'loading' }
  | { kind: 'denied' }
  | { kind: 'not-found' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; patent: PatentCase; disclosure: DisclosureInfo | null };

const fmt = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/**
 * Legal officer's case page. The database decides access: the case must be
 * assigned to this officer, and the inventor's submission is visible only while
 * the officer holds the active assignment.
 */
export default function LegalPatentCasePage() {
  const params = useParams();
  const id = String(params?.id ?? '');
  const session = usePortalSession('Legal');
  const [state, setState] = useState<PageState>({ kind: 'loading' });
  const [banner, setBanner] = useState('');
  const [showStageDialog, setShowStageDialog] = useState(false);
  const [stageTarget, setStageTarget] = useState<import('@ipr/shared/stages').PatentStage | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      const pRes = await fetch(`/api/bff/patents/${encodeURIComponent(id)}`, { credentials: 'include' });
      const p = await pRes.json().catch(() => ({}));
      if (pRes.status === 403) { setState({ kind: 'denied' }); return; }
      if (pRes.status === 404) { setState({ kind: 'not-found' }); return; }
      if (!pRes.ok || !p.application) throw new Error(p.detail || p.message || 'Unable to load this case.');
      const patent: PatentCase = p.application;

      let disclosure: DisclosureInfo | null = null;
      const dRes = await fetch(`/api/bff/disclosures/${encodeURIComponent(patent.disclosureId)}`, { credentials: 'include' });
      if (dRes.ok) {
        const d = await dRes.json().catch(() => ({}));
        if (d.disclosure) {
          const aRes = await fetch(`/api/bff/disclosures/${encodeURIComponent(patent.disclosureId)}/attachments`, { credentials: 'include' });
          const a = await aRes.json().catch(() => ({}));
          disclosure = {
            id: d.disclosure.id,
            title: d.disclosure.title,
            trackingNumber: d.disclosure.trackingNumber,
            submissionTimestamp: d.disclosure.submissionTimestamp,
            form: hydrateForm(d.disclosure.pidcsData || {}, d.disclosure.title).form,
            attachments: aRes.ok && Array.isArray(a.attachments) ? a.attachments : null
          };
        }
      }
      setState({ kind: 'ready', patent, disclosure });
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to load this case.' });
    }
  }, [id]);

  useEffect(() => {
    if (session.status === 'ready' && id) void load();
  }, [session.status, id, load]);

  const csrf = session.status === 'ready' ? session.csrfToken : '';
  const user = session.status === 'ready' ? { fullName: session.user.fullName, email: session.user.email } : null;
  const ready = state.kind === 'ready' ? state : null;
  const title = ready?.disclosure?.title ?? 'Patent case';
  const caseOpen = ready ? !(isPatentStage(ready.patent.currentStage) && TERMINAL_PATENT_STAGES.includes(ready.patent.currentStage)) : false;
  const { workflow, reload: reloadWorkflow } = useWorkflow(ready ? id : null);
  const refreshAll = () => { void load(); reloadWorkflow(); };

  return (
    <PortalShell
      role="Legal"
      currentPath="/legal/patents"
      title={title}
      subtitle={ready ? `Tracking No. ${ready.disclosure?.trackingNumber ?? '—'} · ${legalTypeLabel(session)}` : legalTypeLabel(session)}
      isBackendConnected={session.status === 'ready'}
      user={user}
      actions={<Link href="/legal/patents" className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold rounded-xl"><ArrowLeft className="w-3.5 h-3.5" /> My cases</Link>}
    >
      {banner && (
        <div role="status" data-testid="legal-case-banner" className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-emerald-800">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{banner}</span>
          <button type="button" onClick={() => setBanner('')} aria-label="Dismiss notice"><X className="w-4 h-4" /></button>
        </div>
      )}
      {(state.kind === 'error' || session.status === 'error') && (
        <div role="alert" data-testid="legal-case-error" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />{session.status === 'error' ? session.message : state.kind === 'error' ? state.message : ''}
        </div>
      )}
      {state.kind === 'loading' && session.status !== 'error' && <div className="bg-white border border-gray-100 rounded-2xl p-8 text-center text-xs text-gray-500" data-testid="legal-case-loading">Loading case…</div>}
      {state.kind === 'denied' && (
        <div data-testid="legal-case-denied" className="bg-white border border-gray-100 rounded-2xl p-8 text-center text-sm text-gray-700 space-y-2">
          <Lock className="w-6 h-6 mx-auto text-gray-400" />
          <p>This case is not assigned to you.</p>
          <Link href="/legal/patents" className="text-xs font-semibold text-brand">Back to my cases</Link>
        </div>
      )}
      {state.kind === 'not-found' && <div data-testid="legal-case-not-found" className="bg-white border border-gray-100 rounded-2xl p-8 text-center text-sm text-gray-700">This case does not exist.</div>}

      {ready && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 text-xs">
          <div className="xl:col-span-2 space-y-6">
            <DetailCard
              title="Patent case"
              icon={<ArrowRightLeft className="w-4 h-4 text-brand" />}
              testId="legal-case-card"
              actions={caseOpen && ready.patent.currentStage !== 'CELL_REVIEW' && (
                <button type="button" data-testid="legal-change-stage" onClick={() => setShowStageDialog(true)} className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200">
                  <ArrowRightLeft className="w-3.5 h-3.5" /> Change stage
                </button>
              )}
            >
              <dl>
                <DetailRow label="Current stage" value={<StatusBadge status={ready.patent.currentStage} size="sm" />} />
                <DetailRow label="Stage last changed" value={fmt(ready.patent.updatedAt)} />
                <DetailRow label="Case opened" value={fmt(ready.patent.createdAt)} />
              </dl>
              <div className="mt-3">
                <StageTrack
                  stage={ready.patent.currentStage}
                  testId="legal-stage-track"
                  onSelectStage={caseOpen ? (s) => { setStageTarget(s); setShowStageDialog(true); } : undefined}
                />
              </div>
              {!caseOpen && <p className="mt-3 text-gray-500" data-testid="legal-case-closed">This case is closed and can no longer change stage.</p>}
            </DetailCard>

            {workflow && (
              <>
                <CellReviewPanel patentId={id} workflow={workflow} csrfToken={csrf} onDecided={(m) => { setBanner(m); refreshAll(); }} />
                {ready.patent.currentStage === 'FER' && (
                  <FerReplyCard patentId={id} csrfToken={csrf} canEdit onChanged={() => { setBanner('FER Reply updated.'); refreshAll(); }} />
                )}
                {(ready.patent.currentStage === 'HEARING' || ready.patent.currentStage === 'GRANTED' || Boolean(workflow.hearingAt)) && (
                  <HearingCard patentId={id} workflow={workflow} csrfToken={csrf} canSet onChanged={() => { setBanner('Hearing date saved.'); refreshAll(); }} />
                )}
              </>
            )}
            {ready.disclosure?.trackingNumber && <PatentFormsPanel patentId={id} csrfToken={csrf} />}
            <StageChat disclosureId={ready.patent.disclosureId} csrfToken={csrf} allowView />

            {ready.disclosure ? (
              <InventionDetailsCard title={ready.disclosure.title} form={ready.disclosure.form} disclosureId={ready.disclosure.id} testId="legal-invention-card" />
            ) : (
              <DetailCard title="Invention details" icon={<FileText className="w-4 h-4 text-brand" />} testId="legal-invention-unavailable">
                <p className="text-gray-500">The inventor&apos;s submission is visible only while this case is actively assigned to you.</p>
              </DetailCard>
            )}
          </div>

          {ready.disclosure && (
            <div className="space-y-6">
              <DetailCard title="Submission" icon={<FileText className="w-4 h-4 text-gray-500" />}>
                <dl>
                  <DetailRow label="Tracking No." value={<span className="font-mono">{ready.disclosure.trackingNumber ?? '—'}</span>} />
                  <DetailRow label="Submitted" value={fmt(ready.disclosure.submissionTimestamp)} />
                </dl>
              </DetailCard>
              <InventorsCard form={ready.disclosure.form} testIdPrefix="legal-inventor" testId="legal-inventors-card" />
              <AttachmentsCard attachments={ready.disclosure.attachments ?? []} testId="legal-attachments-card" unavailable={ready.disclosure.attachments === null ? 'Attachments could not be loaded for this case.' : undefined} />
            </div>
          )}
        </div>
      )}

      {ready && showStageDialog && (
        <StageTransitionDialog
          patent={ready.patent}
          title={title}
          csrfToken={csrf}
          initialStage={stageTarget}
          onClose={() => { setShowStageDialog(false); setStageTarget(undefined); }}
          onCompleted={(message) => { setShowStageDialog(false); setStageTarget(undefined); setBanner(message); void load(); }}
        />
      )}
    </PortalShell>
  );
}
