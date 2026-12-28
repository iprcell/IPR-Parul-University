'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, ArrowRightLeft, CheckCircle2, FileText, History, ShieldAlert, UserCheck, X } from 'lucide-react';
import type { AdminUserListItemDto, AttachmentItemDto, DisclosureLegalAssignmentDto, PatentApplicationListItemDto } from '@ipr/shared';
import { TERMINAL_PATENT_STAGES, isPatentStage } from '@ipr/shared/stages';
import { PortalShell } from '../../../../components/layout/PortalShell';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { useAdminSession } from '../../../../components/admin/useAdminSession';
import { LegalAssignmentDialog, type LegalAssignmentMode } from '../../../../components/admin/LegalAssignmentDialog';
import { StageTransitionDialog } from '../../../../components/patents/StageTransitionDialog';
import { StageTrack } from '../../../../components/patents/StageTrack';
import { AttachmentsCard, DetailCard as Card, DetailRow as Row, InventionDetailsCard, InventorsCard } from '../../../../components/disclosures/SubmissionDetails';
import { hydrateForm, type FormState } from '../../../../components/student/disclosure-form-model';
import { CellReviewPanel } from '../../../../components/workflow/CellReviewPanel';
import { HearingCard } from '../../../../components/workflow/HearingCard';
import { FerReplyCard } from '../../../../components/workflow/FerReplyCard';
import { StageChat } from '../../../../components/workflow/StageChat';
import { PatentFormsPanel } from '../../../../components/forms/PatentFormsPanel';
import { useWorkflow } from '../../../../components/workflow/useWorkflow';

interface DisclosureDetail {
  id: string;
  trackingNumber: string | null;
  title: string;
  status: string;
  pidcsData: Record<string, unknown>;
  submissionTimestamp: string | null;
  createdAt: string;
  updatedAt: string;
}

type Loaded = {
  disclosure: DisclosureDetail;
  form: FormState;
  attachments: AttachmentItemDto[];
  history: DisclosureLegalAssignmentDto[];
  patent: PatentApplicationListItemDto | null;
  legalOfficers: AdminUserListItemDto[];
};

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
export default function AdminDisclosureDetailPage() {
  const params = useParams();
  const id = String(params?.id ?? '');
  const session = useAdminSession();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [banner, setBanner] = useState('');
  const [assignMode, setAssignMode] = useState<LegalAssignmentMode | null>(null);
  const [showStageDialog, setShowStageDialog] = useState(false);
  const [stageTarget, setStageTarget] = useState<import('@ipr/shared/stages').PatentStage | undefined>(undefined);

  const load = useCallback(async () => {
    setError('');
    try {
      const enc = encodeURIComponent(id);
      const [dRes, aRes, hRes, pRes, uRes] = await Promise.all([
        fetch(`/api/bff/disclosures/${enc}`, { credentials: 'include' }),
        fetch(`/api/bff/disclosures/${enc}/attachments`, { credentials: 'include' }),
        fetch(`/api/bff/disclosures/${enc}/legal-assignment-history`, { credentials: 'include' }),
        fetch('/api/bff/patents?limit=100&offset=0', { credentials: 'include' }),
        fetch('/api/bff/admin/users?role=Legal&limit=100&offset=0', { credentials: 'include' })
      ]);
      const d = await dRes.json().catch(() => ({}));
      if (dRes.status === 404) { setNotFound(true); return; }
      if (!dRes.ok || !d.disclosure) throw new Error(d.detail || d.message || 'Unable to load this disclosure.');
      const a = await aRes.json().catch(() => ({}));
      const h = await hRes.json().catch(() => ({}));
      const p = await pRes.json().catch(() => ({}));
      const u = await uRes.json().catch(() => ({}));
      const disclosure: DisclosureDetail = d.disclosure;
      const patents: PatentApplicationListItemDto[] = (Array.isArray(p.applications) ? p.applications : []).filter((x: PatentApplicationListItemDto) => x.disclosureId === disclosure.id);
      patents.sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1));
      setData({
        disclosure,
        form: hydrateForm(disclosure.pidcsData || {}, disclosure.title).form,
        attachments: aRes.ok && Array.isArray(a.attachments) ? a.attachments : [],
        history: hRes.ok && Array.isArray(h.history) ? h.history : [],
        patent: patents[0] ?? null,
        legalOfficers: uRes.ok && Array.isArray(u.users) ? u.users : []
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load this disclosure.');
    }
  }, [id]);

  useEffect(() => {
    if (session.status === 'ready' && id) void load();
  }, [session.status, id, load]);

  const activeAssignment = useMemo(() => data?.history.find((h) => h.status === 'ACTIVE') ?? null, [data]);
  const csrf = session.status === 'ready' ? session.csrfToken : '';
  const user = session.status === 'ready' ? { fullName: session.user.fullName, email: session.user.email } : null;
  const patentId = data?.patent?.id ?? null;
  const { workflow, reload: reloadWorkflow } = useWorkflow(patentId);
  const done = (message: string) => { setAssignMode(null); setShowStageDialog(false); setBanner(message); void load(); reloadWorkflow(); };

  const handlerLabel = activeAssignment
    ? activeAssignment.assignmentType === 'ADMIN_TAKEOVER'
      ? `Administrator takeover (${activeAssignment.assignedUserName})`
      : `${activeAssignment.assignedUserName} · ${activeAssignment.assignmentType === 'EXTERNAL_LEGAL' ? 'External' : 'Internal'} Legal`
    : 'Not assigned yet';
  const canAssign = data ? data.disclosure.status !== 'DRAFT' : false;
  const caseOpen = data?.patent ? !(isPatentStage(data.patent.currentStage) && TERMINAL_PATENT_STAGES.includes(data.patent.currentStage)) : false;

  return (
    <PortalShell
      role="Administrator"
      currentPath="/admin/disclosures"
      title={data?.disclosure.title ?? 'Disclosure'}
      subtitle={data ? `Tracking No. ${data.disclosure.trackingNumber ?? '—'}` : 'Loading…'}
      isBackendConnected={session.status === 'ready'}
      user={user}
      actions={<Link href="/admin/disclosures" className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold rounded-xl"><ArrowLeft className="w-3.5 h-3.5" /> All disclosures</Link>}
    >
      {banner && (
        <div role="status" data-testid="admin-detail-banner" className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-emerald-800">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{banner}</span>
          <button type="button" onClick={() => setBanner('')} aria-label="Dismiss notice"><X className="w-4 h-4" /></button>
        </div>
      )}
      {(error || session.status === 'error') && (
        <div role="alert" data-testid="admin-detail-error" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />{session.status === 'error' ? session.message : error}
        </div>
      )}
      {notFound && <div data-testid="admin-detail-not-found" className="bg-white border border-gray-100 rounded-2xl p-8 text-center text-sm text-gray-600">This disclosure does not exist.</div>}
      {!data && !error && !notFound && <div className="bg-white border border-gray-100 rounded-2xl p-8 text-center text-xs text-gray-500" data-testid="admin-detail-loading">Loading disclosure…</div>}

      {data && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 text-xs">
          <div className="xl:col-span-2 space-y-6">
            <Card
              title="Patent case"
              icon={<ArrowRightLeft className="w-4 h-4 text-rose-600" />}
              testId="admin-case-card"
              actions={
                <div className="flex flex-wrap gap-1.5">
                  {canAssign && (
                    <>
                      <button type="button" data-testid="detail-assign-legal" onClick={() => setAssignMode('ASSIGN')} className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200"><UserCheck className="w-3.5 h-3.5" />{activeAssignment ? 'Reassign Legal' : 'Assign Legal'}</button>
                      <button type="button" data-testid="detail-takeover" onClick={() => setAssignMode('TAKEOVER')} className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200"><ShieldAlert className="w-3.5 h-3.5" />Take over</button>
                    </>
                  )}
                  {data.patent && caseOpen && data.patent.currentStage !== 'CELL_REVIEW' && (
                    <button type="button" data-testid="detail-change-stage" onClick={() => setShowStageDialog(true)} className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200"><ArrowRightLeft className="w-3.5 h-3.5" />Change stage</button>
                  )}
                </div>
              }
            >
              <dl>
                <Row label="Handled by" value={<span data-testid="detail-handler">{handlerLabel}</span>} />
                <Row label="Current stage" value={data.patent ? <StatusBadge status={data.patent.currentStage} size="sm" /> : <span data-testid="detail-no-case" className="text-gray-500">Starts at Cell Review when you assign Legal</span>} />
                {data.patent && <Row label="Stage last changed" value={fmtDate(data.patent.updatedAt)} />}
              </dl>
              {data.patent && (
                <div className="mt-3">
                  <StageTrack
                    stage={data.patent.currentStage}
                    testId="admin-stage-track"
                    onSelectStage={caseOpen ? (s) => { setStageTarget(s); setShowStageDialog(true); } : undefined}
                  />
                </div>
              )}
            </Card>

            {data.patent && workflow && (
              <>
                <CellReviewPanel patentId={data.patent.id} workflow={workflow} csrfToken={csrf} onDecided={done} />
                {data.patent.currentStage === 'FER' && (
                  <FerReplyCard patentId={data.patent.id} csrfToken={csrf} canEdit onChanged={() => done('FER Reply updated.')} />
                )}
                {(data.patent.currentStage === 'HEARING' || data.patent.currentStage === 'GRANTED' || Boolean(workflow.hearingAt)) && (
                  <HearingCard patentId={data.patent.id} workflow={workflow} csrfToken={csrf} canSet onChanged={() => done('Hearing date saved.')} />
                )}
              </>
            )}
            {data.patent && data.disclosure.trackingNumber && <PatentFormsPanel patentId={data.patent.id} csrfToken={csrf} />}
            {data.patent && <StageChat disclosureId={data.disclosure.id} csrfToken={csrf} allowView />}

            <InventionDetailsCard title={data.disclosure.title} form={data.form} disclosureId={data.disclosure.id} testId="admin-invention-card" />
          </div>

          <div className="space-y-6">
            <Card title="Submission" icon={<FileText className="w-4 h-4 text-gray-500" />}>
              <dl>
                <Row label="Tracking No." value={<span className="font-mono">{data.disclosure.trackingNumber ?? '—'}</span>} />
                <Row label="Status" value={<StatusBadge status={data.disclosure.status} size="sm" />} />
                <Row label="Submitted" value={fmtDate(data.disclosure.submissionTimestamp)} />
              </dl>
            </Card>

            <InventorsCard form={data.form} testIdPrefix="admin-inventor" testId="admin-inventors-card" />

            <AttachmentsCard attachments={data.attachments} testId="admin-attachments-card" />

            <Card title="Assignment history" icon={<History className="w-4 h-4 text-gray-500" />} testId="admin-history-card">
              {data.history.length === 0 ? <p className="text-gray-500">No Legal assignments yet.</p> : (
                <ul className="space-y-2">
                  {data.history.map((h) => (
                    <li key={h.id} className="p-3 bg-gray-50 rounded-xl">
                      <p className="font-semibold text-gray-900">{h.assignmentType === 'ADMIN_TAKEOVER' ? 'Administrator takeover' : `${h.assignedUserName} · ${h.assignmentType === 'EXTERNAL_LEGAL' ? 'External' : 'Internal'} Legal`}</p>
                      <p className="text-gray-500">{h.status === 'ACTIVE' ? 'Active since' : 'From'} {fmtDate(h.assignedAt)}{h.endedAt && ` to ${fmtDate(h.endedAt)}`}</p>
                      {h.notes && <p className="text-gray-600 mt-0.5">{h.notes}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {data && assignMode && (
        <LegalAssignmentDialog mode={assignMode} disclosure={{ id: data.disclosure.id, title: data.disclosure.title }} legalOfficers={data.legalOfficers} csrfToken={csrf} onClose={() => setAssignMode(null)} onCompleted={done} />
      )}
      {data?.patent && showStageDialog && (
        <StageTransitionDialog
          patent={data.patent}
          title={data.disclosure.title}
          csrfToken={csrf}
          initialStage={stageTarget}
          onClose={() => { setShowStageDialog(false); setStageTarget(undefined); }}
          onCompleted={(m) => { setStageTarget(undefined); done(m); }}
        />
      )}
    </PortalShell>
  );
}
