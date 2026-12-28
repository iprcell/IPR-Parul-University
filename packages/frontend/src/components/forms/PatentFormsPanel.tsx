'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileEdit, FileText, Users } from 'lucide-react';
import { DetailCard } from '../disclosures/SubmissionDetails';
import { postJson } from '../workflow/api';
import { CasePartiesModal } from './CasePartiesModal';
import { Form2EditorModal } from './Form2EditorModal';
import { Form26Modal } from './Form26Modal';
import { PublicationDetails } from './PublicationDetails';

interface FormReadiness { form: number; title: string; missing: string[]; manual: string[] }
interface CaseInfo { trackingNumber: string | null; title: string | null; applicationNumber: string | null; filingDate: string | null }

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; info: CaseInfo; forms: FormReadiness[]; canEditForm2: boolean; modeOfFiling: string | null };

interface Props {
  patentId: string;
  csrfToken: string;
}

/**
 * Patent forms of a case (Forms 1, 3, 5, 9, 18): what each one still lacks, a download for each, and the
 * filing details (application number and date) that Forms 9 and 18 print. Missing data is left blank on the form.
 */
export function PatentFormsPanel({ patentId, csrfToken }: Props) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [editing, setEditing] = useState(false);
  const [number, setNumber] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [form2Open, setForm2Open] = useState(false);
  const [form26Open, setForm26Open] = useState(false);
  const [partiesOpen, setPartiesOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/forms`, { credentials: 'include', cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(body.forms)) throw new Error(body.detail || body.message || 'Unable to load the patent forms.');
      setState({
        kind: 'ready',
        info: body.case as CaseInfo,
        forms: body.forms as FormReadiness[],
        canEditForm2: Boolean(body.canEditForm2),
        modeOfFiling: typeof body.modeOfFiling === 'string' ? body.modeOfFiling : null
      });
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to load the patent forms.' });
    }
  }, [patentId]);

  useEffect(() => { void load(); }, [load]);

  const startEdit = (info: CaseInfo) => {
    setNumber(info.applicationNumber ?? '');
    setDate(info.filingDate ? info.filingDate.slice(0, 10) : '');
    setError('');
    setEditing(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await postJson(`/patents/${encodeURIComponent(patentId)}/filing-details`, { applicationNumber: number, filingDate: date }, csrfToken, 'The filing details could not be saved.');
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The filing details could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DetailCard title="Patent forms" icon={<FileText className="w-4 h-4 text-brand" />} testId="patent-forms-card">
      {state.kind === 'loading' && <p className="text-gray-500" data-testid="forms-loading">Checking the forms…</p>}
      {state.kind === 'error' && (
        <div role="alert" data-testid="forms-error" className="flex items-center gap-2 text-rose-700"><AlertCircle className="w-4 h-4 shrink-0" />{state.message}</div>
      )}
      {state.kind === 'ready' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-canvas-line p-3" data-testid="filing-details">
            {!editing ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-gray-800">Filing details</p>
                  <p className="text-gray-600" data-testid="filing-summary">
                    Application No. {state.info.applicationNumber || <span className="text-amber-700">not recorded</span>}
                    {' · '}Filing date {state.info.filingDate ? state.info.filingDate.slice(0, 10) : <span className="text-amber-700">not recorded</span>}
                  </p>
                </div>
                <button type="button" onClick={() => startEdit(state.info)} data-testid="filing-edit" className="px-2 py-1 text-brand font-semibold">Edit</button>
              </div>
            ) : (
              <form onSubmit={save} className="grid gap-3 md:grid-cols-3 items-end" data-testid="filing-form">
                <label className="block"><span className="block font-semibold text-gray-700 mb-1">Application number</span>
                  <input className="w-full px-3 py-2 border border-gray-300 rounded-xl" maxLength={128} value={number} onChange={(e) => setNumber(e.target.value)} data-testid="filing-number" /></label>
                <label className="block"><span className="block font-semibold text-gray-700 mb-1">Filing date</span>
                  <input type="date" className="w-full px-3 py-2 border border-gray-300 rounded-xl" value={date} onChange={(e) => setDate(e.target.value)} data-testid="filing-date" /></label>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} data-testid="filing-save" className="px-4 py-2 bg-brand hover:bg-brand-hover disabled:opacity-50 text-white font-semibold rounded-xl">{busy ? 'Saving…' : 'Save'}</button>
                  <button type="button" onClick={() => setEditing(false)} className="px-3 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl">Cancel</button>
                </div>
                {error && <p role="alert" data-testid="filing-error" className="md:col-span-3 text-rose-700">{error}</p>}
              </form>
            )}
          </div>

          <PublicationDetails patentId={patentId} csrfToken={csrfToken} />

          <div className="rounded-xl border border-canvas-line p-3 flex flex-wrap items-center justify-between gap-2" data-testid="case-parties-banner">
            <div>
              <p className="font-semibold text-gray-800">
                {state.modeOfFiling === 'SSIP' || state.modeOfFiling === 'Personal'
                  ? `Applicants & Inventors (${state.modeOfFiling})`
                  : `Inventors & Form 1 Signatures${state.modeOfFiling ? ` (${state.modeOfFiling})` : ''}`}
              </p>
              <p className="text-xs text-gray-600">
                {state.modeOfFiling === 'SSIP' || state.modeOfFiling === 'Personal'
                  ? 'Add or edit applicants, inventors, and Form 1 signatures once here; all forms update automatically.'
                  : 'Add or edit inventors and upload their Form 1 signatures (Parul University stays the applicant).'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPartiesOpen(true)}
              data-testid="edit-case-parties"
              title="Add or update inventors, applicants, and Form 1 signatures for this case"
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-brand text-brand hover:bg-primary-50 font-semibold rounded-xl"
            >
              <Users className="w-3.5 h-3.5" />
              {state.modeOfFiling === 'SSIP' || state.modeOfFiling === 'Personal'
                ? 'Edit Applicants & Inventors'
                : 'Edit Inventors & Signatures'}
            </button>
          </div>

          <ul className="space-y-2">
            {state.forms.map((f) => {
              const ready = f.missing.length === 0;
              return (
                <li key={f.form} data-testid={`form-row-${f.form}`} className="rounded-xl border border-canvas-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-gray-900">Form {f.form} <span className="font-normal text-gray-600">· {f.title}</span></p>
                      {ready
                        ? <p className="flex items-center gap-1 text-emerald-700" data-testid={`form-status-${f.form}`}><CheckCircle2 className="w-3.5 h-3.5" /> All details present</p>
                        : <button type="button" onClick={() => setOpen(open === f.form ? null : f.form)} data-testid={`form-status-${f.form}`} className="py-1 text-amber-700 font-semibold text-left">{f.missing.length} missing, left blank on the form {open === f.form ? '▲' : '▼'}</button>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {f.form === 2 && state.canEditForm2 && (
                        <button
                          type="button"
                          onClick={() => setForm2Open(true)}
                          data-testid="form2-edit-button"
                          title="Open Form 2 Complete Specification editor (Technical Field, Background, Summary, Claims, Abstract, Drawings)"
                          className="inline-flex items-center gap-1.5 px-3 py-2 border border-brand text-brand hover:bg-primary-50 font-semibold rounded-xl"
                        >
                          <FileEdit className="w-3.5 h-3.5" /> {ready ? 'Edit Form 2' : 'Create Form 2'}
                        </button>
                      )}
                      {f.form === 26 && (
                        <button
                          type="button"
                          onClick={() => setForm26Open(true)}
                          data-testid="form26-edit-button"
                          title="Upload Stamp Paper and Parul University signatory signature for Form 26"
                          className="inline-flex items-center gap-1.5 px-3 py-2 border border-brand text-brand hover:bg-primary-50 font-semibold rounded-xl"
                        >
                          <FileEdit className="w-3.5 h-3.5" /> {ready ? 'Edit Form 26' : 'Create Form 26'}
                        </button>
                      )}
                      <a href={`/api/bff/patents/${encodeURIComponent(patentId)}/forms/${f.form}/download`} data-testid={`form-download-${f.form}`} title={`Download Form ${f.form} as a pre-filled ${f.form === 26 ? 'PDF' : 'Word (.docx)'} document`} className="inline-flex items-center gap-1.5 px-3 py-2 bg-brand hover:bg-brand-hover text-white font-semibold rounded-xl"><Download className="w-3.5 h-3.5" /> {f.form === 26 ? 'PDF' : 'Word'}</a>
                    </div>
                  </div>
                  {open === f.form && !ready && (
                    <ul className="mt-2 list-disc pl-5 text-gray-700 space-y-0.5" data-testid={`form-missing-${f.form}`}>{f.missing.map((m) => <li key={m}>{m}</li>)}</ul>
                  )}
                  {f.manual.length > 0 && (
                    <details className="mt-2 text-gray-600">
                      <summary className="cursor-pointer py-1 text-gray-500">To complete by hand</summary>
                      <ul className="mt-1 list-disc pl-5 space-y-0.5" data-testid={`form-manual-${f.form}`}>{f.manual.map((m) => <li key={m}>{m}</li>)}</ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-gray-500">Forms are dated the day you download them. Anything shown as missing stays blank so it can be filled in before filing.</p>
          {form2Open && (
            <Form2EditorModal
              patentId={patentId}
              csrfToken={csrfToken}
              onClose={() => setForm2Open(false)}
              onSaved={() => { void load(); }}
            />
          )}
          {form26Open && (
            <Form26Modal
              patentId={patentId}
              csrfToken={csrfToken}
              modeOfFiling={state.modeOfFiling}
              onClose={() => setForm26Open(false)}
              onSaved={() => { void load(); }}
            />
          )}
          {partiesOpen && (
            <CasePartiesModal
              patentId={patentId}
              csrfToken={csrfToken}
              onClose={() => setPartiesOpen(false)}
              onSaved={() => { void load(); }}
            />
          )}
        </div>
      )}
    </DetailCard>
  );
}
