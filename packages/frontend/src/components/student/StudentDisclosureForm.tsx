'use client';

import { InstituteSelect } from '../institutes/InstituteSelect';
import { useInstitutes } from '../institutes/useInstitutes';
import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, FileText, Paperclip, Plus, Save, ShieldAlert, Trash2, Upload, X } from 'lucide-react';
import { PortalShell } from '../layout/PortalShell';
import { InfoTip } from '../ui/InfoTip';
import {
  DOCUMENT_ACCEPT,
  MOU_CATEGORY,
  PROTOTYPE_ACCEPT,
  PROTOTYPE_CATEGORY,
  SIGNATURE_ACCEPT,
  SIGNATURE_CATEGORY,
  TRL_LEVELS,
  PayloadError,
  abandonAttachment,
  applyUpload,
  buildDraftPayload,
  checkFile,
  emptyInventor,
  fullName,
  hydrateForm,
  initialFormState,
  newId,
  reconcileAttachments,
  uncleanFiles,
  uploadAttachment,
  validateForDraft,
  validateForSubmit,
  validateStep,
  type Errors,
  type FormState,
  type InventorForm,
  type PendingFile,
  type PendingTarget,
  type UploadedFile,
  MODE_OF_FILING_OPTIONS
} from './disclosure-form-model';

const inputClass = 'w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-brand focus:ring-2 focus:ring-primary-100 read-only:bg-gray-100 read-only:text-gray-600';
const labelClass = 'mb-1.5 block text-xs font-semibold text-gray-700';
const DOCUMENT_CATEGORIES = ['Specification / Write-up', 'Graph', 'Pie Chart', 'Technical Drawing'];
const COUNTRY_OPTIONS = ['India', 'United States', 'United Kingdom', 'Canada', 'Australia', 'United Arab Emirates', 'Singapore', 'Germany', 'Japan', 'Other'];
const INDIAN_STATES_AND_UTS = [
  'Gujarat', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'
];

function Field({ label, required, hint, children, error }: { label: string; required?: boolean; hint?: string; children: React.ReactNode; error?: string }) {
  return <div><label className={`${labelClass} flex items-center gap-1.5`}><span>{label}{required && <span className="text-rose-600"> *</span>}</span>{hint && <InfoTip text={hint} label={`Help for ${label}`} />}</label>{children}{error && <p className="mt-1 text-xs text-rose-600">{error}</p>}</div>;
}
function Choice({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${active ? 'border-brand bg-brand text-white' : 'border-gray-300 bg-white text-gray-600 hover:border-primary-300'}`}>{label}</button>;
}
function Section({ title, hint, onModify, children }: { title: string; hint?: string; onModify?: () => void; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-canvas-line bg-white p-5 shadow-sm"><div className="mb-5 flex items-center justify-between border-b border-gray-100 pb-3"><h2 className="text-base font-bold text-gray-900 flex items-center gap-2"><span>{title}</span>{hint && <InfoTip text={hint} label={`Help for ${title}`} />}</h2>{onModify && <button type="button" onClick={onModify} className="text-xs font-semibold text-brand hover:text-brand">Modify</button>}</div>{children}</section>;
}
function ScanBadge({ status }: { status: string }) {
  if (status === 'CLEAN') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"><CheckCircle2 className="h-3 w-3" />Scanned clean</span>;
  if (status === 'INFECTED' || status === 'SCAN_FAILED') return <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700"><ShieldAlert className="h-3 w-3" />{status === 'INFECTED' ? 'Flagged by scanner — remove it' : 'Scan failed — remove and re-upload'}</span>;
  return <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700"><Clock className="h-3 w-3" />Awaiting scan</span>;
}
const kb = (bytes: number) => `${Math.max(1, Math.ceil(bytes / 1024))} KB`;

type Status = { kind: 'success' | 'error' | 'info'; text: string } | null;

export default function StudentDisclosureForm({ disclosureId, portalRole = 'Student' }: { disclosureId?: string; portalRole?: 'Student' | 'Faculty' }) {
  const router = useRouter();
  const institutes = useInstitutes();
  const rolePath = portalRole.toLowerCase();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(initialFormState);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const [csrf, setCsrf] = useState('');
  const [draftId, setDraftId] = useState<string | undefined>(disclosureId);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(Boolean(disclosureId));
  const [locked, setLocked] = useState(false);
  const [submission, setSubmission] = useState<{ id: string; trackingNumber: string } | null>(null);
  const sessionUser = useRef<{ id: string; fullName: string; email: string } | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  /** Primary inventor is always the signed-in user; fill identity without overwriting saved details. */
  const withSessionPrimary = (f: FormState): FormState => {
    const user = sessionUser.current;
    if (!user) return f;
    const [primary, ...rest] = f.inventors;
    const [first = '', ...others] = (user.fullName || '').trim().split(/\s+/);
    const last = others.pop() ?? '';
    return {
      ...f,
      inventors: [{
        ...primary,
        type: 'internal',
        portalUserId: user.id,
        email: user.email || primary.email,
        firstName: primary.firstName || first,
        middleName: primary.firstName ? primary.middleName : others.join(' '),
        lastName: primary.lastName || last
      }, ...rest]
    };
  };

  useEffect(() => {
    void fetch('/api/bff/auth/session', { credentials: 'include' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (data.csrfToken) setCsrf(data.csrfToken);
        if (data.user?.id) {
          sessionUser.current = { id: data.user.id, fullName: data.user.fullName || '', email: data.user.email || '' };
          setForm(withSessionPrimary);
        }
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!disclosureId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/bff/disclosures/${disclosureId}`, { credentials: 'include' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.disclosure) throw new Error(data.detail || data.message || 'Unable to load this draft.');
        if (data.disclosure.status !== 'DRAFT') {
          setLocked(true);
          setStatus({ kind: 'info', text: 'This disclosure has been submitted and can no longer be edited.' });
        }
        const { form: hydrated, droppedFileNames } = hydrateForm(data.disclosure.pidcsData || {}, data.disclosure.title || '');
        let next = hydrated;
        const aRes = await fetch(`/api/bff/disclosures/${disclosureId}/attachments`, { credentials: 'include' });
        if (aRes.ok) {
          const aData = await aRes.json().catch(() => ({}));
          next = reconcileAttachments(next, Array.isArray(aData.attachments) ? aData.attachments : []);
        }
        if (cancelled) return;
        setForm(withSessionPrimary(next));
        if (droppedFileNames.length > 0) {
          setStatus({ kind: 'info', text: `These files were listed in an earlier version of this draft but were never uploaded: ${droppedFileNames.join(', ')}. Please attach them again.` });
        }
      } catch (err) {
        if (!cancelled) setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load this draft.' });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disclosureId]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((old) => ({ ...old, [key]: value }));
  const updateInventor = (index: number, key: keyof InventorForm, value: string) =>
    setForm((old) => ({ ...old, inventors: old.inventors.map((inv, i) => (i === index ? { ...inv, [key]: value } : inv)) }));

  const pendingFor = (match: (t: PendingTarget) => boolean) => pending.filter((p) => match(p.target));

  const selectFile = (target: PendingTarget, errorKey: string, file: File | undefined) => {
    if (!file) return;
    const problem = checkFile(file, target);
    if (problem) { setErrors((old) => ({ ...old, [errorKey]: problem })); return; }
    setErrors((old) => { const next = { ...old }; delete next[errorKey]; return next; });
    setPending((old) => {
      // Signatures and the prototype hold one file each; a new choice replaces the queued one.
      const kept = target.kind === 'document' ? old : old.filter((p) => !(p.target.kind === target.kind && (target.kind !== 'signature' || (p.target.kind === 'signature' && p.target.inventorId === target.inventorId))));
      return [...kept, { key: newId(), file, target }];
    });
  };

  const removeUploaded = async (file: UploadedFile, removeFromForm: (f: FormState) => FormState) => {
    setBusy(true);
    try {
      await abandonAttachment(file.attachmentId, csrf);
      setForm(removeFromForm);
      setStatus({ kind: 'info', text: `"${file.fileName}" was removed. Save the draft to update the record.` });
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Could not remove the attachment.' });
    } finally {
      setBusy(false);
    }
  };

  const removeInventor = (index: number) => {
    const inv = form.inventors[index];
    setPending((old) => old.filter((p) => !(p.target.kind === 'signature' && p.target.inventorId === inv.id)));
    if (inv.signature && draftId) void abandonAttachment(inv.signature.attachmentId, csrf).catch(() => undefined);
    update('inventors', form.inventors.filter((_, j) => j !== index));
  };

  const categoryFor = (t: PendingTarget) => (t.kind === 'document' ? t.category : t.kind === 'prototype' ? PROTOTYPE_CATEGORY : t.kind === 'mou' ? MOU_CATEGORY : SIGNATURE_CATEGORY);

  /** Answering No removes the institute name and its MOU proof (queued or already uploaded). */
  const chooseNoCollaboration = () => {
    setPending((old) => old.filter((p) => p.target.kind !== 'mou'));
    setForm((old) => ({ ...old, collaboratingInstitute: 'no', collaboratingInstituteName: '' }));
    const proof = form.mouProof;
    if (proof) void removeUploaded(proof, (f) => ({ ...f, mouProof: null }));
  };

  const send = async (url: string, method: 'POST' | 'PATCH', body: unknown) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) }, credentials: 'include', body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.message || 'The request could not be completed.');
    return data;
  };

  const persist = async (submit: boolean) => {
    if (locked) return;
    if (submit) {
      const failure = validateForSubmit(form, confirmed, pending);
      if (failure) { setErrors(failure.errors); setStep(failure.step); return; }
    } else {
      const draftErrors = validateForDraft(form);
      if (Object.keys(draftErrors).length > 0) { setErrors(draftErrors); setStep(draftErrors.title ? 2 : 1); return; }
    }
    setErrors({});
    setStatus(null);
    setBusy(true);
    try {
      let working = form;
      let id = draftId;
      let created = false;
      if (!id) {
        const data = await send('/api/bff/drafts', 'POST', buildDraftPayload(working, portalRole));
        id = String(data.draftId || '');
        if (!id) throw new Error('The server did not return a draft ID.');
        created = true;
        setDraftId(id);
        window.history.replaceState(null, '', `/${rolePath}/disclosures/${id}/edit`);
      }

      // Upload queued files through the register -> upload -> scan pipeline.
      const failures: string[] = [];
      let remaining = pending;
      for (const p of pending) {
        try {
          const uploaded = await uploadAttachment(p.file, id, categoryFor(p.target), csrf);
          const previous = p.target.kind === 'prototype' ? working.prototype
            : p.target.kind === 'mou' ? working.mouProof
            : p.target.kind === 'signature' ? working.inventors.find((inv) => p.target.kind === 'signature' && inv.id === p.target.inventorId)?.signature ?? null
            : null;
          working = applyUpload(working, p.target, uploaded);
          remaining = remaining.filter((x) => x.key !== p.key);
          if (previous) await abandonAttachment(previous.attachmentId, csrf).catch(() => undefined);
        } catch (err) {
          failures.push(`${p.file.name}: ${err instanceof Error ? err.message : 'upload failed'}`);
        }
      }
      setPending(remaining);
      setForm(working);

      if (!created || pending.length > 0) await send(`/api/bff/drafts/${id}`, 'PATCH', buildDraftPayload(working, portalRole));
      if (failures.length > 0) throw new Error(`Draft saved, but some files did not upload. ${failures.join(' · ')}`);

      if (submit) {
        const blocked = uncleanFiles(working);
        if (blocked.length > 0) {
          setStep(3);
          throw new Error(`These files have not been scanned clean and must be removed or re-uploaded before submission: ${blocked.map((f) => f.fileName).join(', ')}`);
        }
        const result = await send(`/api/bff/drafts/${id}/submit`, 'POST', {});
        setSubmission({ id, trackingNumber: String(result.trackingNumber || '') });
        window.scrollTo?.({ top: 0 });
        return;
      }
      setStatus({ kind: 'success', text: 'Draft saved successfully.' });
    } catch (err) {
      const text = err instanceof PayloadError || err instanceof Error ? err.message : 'Unable to save the draft.';
      setStatus({ kind: 'error', text });
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    const stepErrors = validateStep(form, step, pending);
    setErrors(stepErrors);
    if (Object.keys(stepErrors).length === 0) setStep(step + 1);
  };

  const labels = ['First Inventor Details', 'Details of the Invention', 'Detailed Description of the Project', 'Review and Submit'];
  const statusClass = status?.kind === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : status?.kind === 'info' ? 'border-primary-200 bg-primary-50 text-primary-800' : 'border-rose-200 bg-rose-50 text-rose-800';
  const fieldErrorCount = Object.keys(errors).length;
  const pendingDocs = pendingFor((t) => t.kind === 'document');
  const pendingPrototype = pendingFor((t) => t.kind === 'prototype')[0];
  const pendingMou = pendingFor((t) => t.kind === 'mou')[0];
  const totalFiles = form.documents.length + pendingDocs.length + (form.prototype || pendingPrototype ? 1 : 0) + (form.mouProof || pendingMou ? 1 : 0);

  if (loading) {
    return <PortalShell role={portalRole} currentPath={`/${rolePath}/create`} title="Edit Disclosure Draft" subtitle="Loading your saved draft"><div className="mx-auto max-w-5xl rounded-2xl border border-canvas-line bg-white p-8 text-sm text-gray-600">Loading draft…</div></PortalShell>;
  }

  if (submission) {
    return <PortalShell role={portalRole} currentPath={`/${rolePath}/create`} title="Disclosure Submitted" subtitle="Your invention disclosure has been received">
      <div className="mx-auto max-w-2xl">
        <div role="status" className="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
          <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-emerald-600" />
          <h2 className="text-lg font-bold text-gray-900">Disclosure submitted successfully</h2>
          <p className="mt-2 text-sm text-gray-600">&ldquo;{form.title.trim()}&rdquo; is now locked for editing.</p>
          {submission.trackingNumber && <div className="mx-auto mt-6 max-w-sm rounded-xl border border-canvas-line bg-gray-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Tracking number</p><p className="mt-1 font-mono text-xl font-bold text-gray-900">{submission.trackingNumber}</p><p className="mt-2 text-xs text-gray-500">Keep this number for any correspondence about your disclosure.</p></div>}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => router.push(`/${rolePath}/tracking`)} className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-hover"><FileText className="h-4 w-4" />View in tracking</button>
            <button type="button" onClick={() => router.push(`/${rolePath}/dashboard`)} className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700">Go to dashboard</button>
          </div>
        </div>
      </div>
    </PortalShell>;
  }

  return <PortalShell role={portalRole} currentPath={`/${rolePath}/create`} title={draftId ?'Edit Disclosure Draft' : `${portalRole} Disclosure Form`} subtitle="Complete each section to prepare your invention disclosure" actions={<button type="button" onClick={() => router.push(`/${rolePath}/disclosures`)} className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700"><ArrowLeft className="h-4 w-4" />Cancel</button>}>
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{labels.map((label, index) => { const n = index + 1; return <button type="button" key={label} onClick={() => n < step && setStep(n)} className={`rounded-xl border px-3 py-3 text-left text-xs transition ${n === step ? 'border-brand bg-primary-50 text-primary-800' : n < step ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-canvas-line bg-white text-gray-500'}`}><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-gray-100 font-bold">{n < step ? <Check className="h-3.5 w-3.5" /> : n}</span>{label}</button>; })}</div>
      {status && <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${statusClass}`}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{status.text}</div>}
      {fieldErrorCount > 0 && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle className="h-4 w-4" />Please correct the highlighted fields before continuing.{errors.inventors && ` ${errors.inventors}.`}</div>}

      {step === 1 && <Section title="1. First Inventor Details" hint="Enter details of the primary inventor and any co-inventors. All inventors listed here will appear on patent Form 1 and Form 5."><div className="space-y-5">{form.inventors.map((inv, i) => {
        const queuedSignature = pendingFor((t) => t.kind === 'signature' && t.inventorId === inv.id)[0];
        const sigKey = `inventor-${i}-signature`;
        return <div key={inv.id} className="rounded-2xl border border-canvas-line bg-gray-50/60 p-4">
          <div className="mb-4 flex items-center justify-between"><h3 className="text-sm font-bold text-gray-900">{i === 0 ? 'Primary Inventor (you)' : `Inventor ${i + 1}`}</h3>{i > 0 && <button type="button" onClick={() => removeInventor(i)} className="text-xs font-semibold text-rose-600"><Trash2 className="mr-1 inline h-3.5 w-3.5" />Remove</button>}</div>
          {i > 0 && <div className="mb-4 grid grid-cols-2 gap-2"><Choice label="Internal Inventor" active={inv.type === 'internal'} onClick={() => updateInventor(i, 'type', 'internal')} /><Choice label="External Inventor" active={inv.type === 'external'} onClick={() => updateInventor(i, 'type', 'external')} /></div>}
          <div className="grid gap-4 md:grid-cols-3">{(['firstName', 'middleName', 'lastName'] as const).map((key) => <Field key={key} label={key === 'firstName' ? 'First Name' : key === 'middleName' ? 'Middle Name' : 'Last Name'} required={key !== 'middleName'} error={errors[`inventor-${i}-${key}`]}><input className={inputClass} placeholder={key === 'firstName' ? 'e.g. Rahul' : key === 'middleName' ? 'e.g. Kumar (optional)' : 'e.g. Sharma'} value={inv[key]} onChange={(e) => updateInventor(i, key, e.target.value)} /></Field>)}</div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {portalRole === 'Student' && inv.type === 'internal' && <Field label="Enrollment Number"><input className={inputClass} placeholder="e.g. 2303051057021" value={inv.enrollmentNumber} onChange={(e) => updateInventor(i, 'enrollmentNumber', e.target.value)} /></Field>}
            {inv.type === 'external' && <Field label="Designation" required error={errors[`inventor-${i}-designation`]}><input className={inputClass} placeholder="e.g. Assistant Professor / R&D Engineer" value={inv.designation} onChange={(e) => updateInventor(i, 'designation', e.target.value)} /></Field>}
            <Field label="Institute" required error={errors[`inventor-${i}-institute`]}>{inv.type === 'external'
              ? <input className={inputClass} placeholder="e.g. IIT Gandhinagar / ABC Pvt. Ltd." value={inv.institute} onChange={(e) => updateInventor(i, 'institute', e.target.value)} />
              : <InstituteSelect className={inputClass} value={inv.institute} onChange={(name) => updateInventor(i, 'institute', name)} state={institutes.state} onRetry={institutes.reload} />}</Field>
          </div>
          {inv.type === 'internal' && <div className="mt-4 grid gap-4 md:grid-cols-2">
            {portalRole === 'Faculty' && <Field label="MIS ID"><input className={inputClass} data-testid={`inventor-${i}-misId`} maxLength={64} placeholder="e.g. PU-FAC-1042" value={inv.misId} onChange={(e) => updateInventor(i, 'misId', e.target.value)} /></Field>}
            <Field label="Department"><input className={inputClass} data-testid={`inventor-${i}-department`} maxLength={255} placeholder="e.g. Computer Science & Engineering" value={inv.department} onChange={(e) => updateInventor(i, 'department', e.target.value)} /></Field>
          </div>}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Mobile Number" required error={errors[`inventor-${i}-mobile`]}>
              {(() => {
                const match = /^(\+\d{1,4})\s*(.*)$/.exec(inv.mobile);
                const code = match ? match[1] : '+91';
                const digits = (match ? match[2] : inv.mobile).replace(/\D/g, '').slice(0, 10);
                return (
                  <div className="flex gap-2">
                    <select
                      aria-label="Country code"
                      className="w-28 shrink-0 rounded-xl border border-gray-300 bg-white px-2.5 py-2.5 text-sm text-gray-900 outline-none focus:border-brand focus:ring-2 focus:ring-primary-100"
                      value={code}
                      onChange={(e) => updateInventor(i, 'mobile', `${e.target.value} ${digits}`)}
                    >
                      <option value="+91">+91 (IN)</option>
                      <option value="+1">+1 (US/CA)</option>
                      <option value="+44">+44 (UK)</option>
                      <option value="+61">+61 (AU)</option>
                      <option value="+971">+971 (AE)</option>
                      <option value="+65">+65 (SG)</option>
                      <option value="+49">+49 (DE)</option>
                      <option value="+81">+81 (JP)</option>
                    </select>
                    <input
                      className={inputClass}
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="10-digit number (e.g. 9876543210)"
                      value={digits}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '').slice(0, 10);
                        updateInventor(i, 'mobile', `${code} ${clean}`);
                      }}
                    />
                  </div>
                );
              })()}
            </Field>
            <Field label="Email ID" required error={errors[`inventor-${i}-email`]}><input className={inputClass} type="email" readOnly={i === 0 && Boolean(inv.portalUserId)} placeholder="e.g. name@paruluniversity.ac.in" value={inv.email} onChange={(e) => updateInventor(i, 'email', e.target.value)} /></Field>
          </div>
          <div className="mt-4 grid gap-4">
            <Field label="Address" required error={errors[`inventor-${i}-address`]}><textarea className={inputClass} rows={2} maxLength={500} placeholder="House/Flat No., Street, Area / Landmark" value={inv.address} onChange={(e) => updateInventor(i, 'address', e.target.value)} /></Field>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-5">
            <Field label="City" required error={errors[`inventor-${i}-city`]}><input className={inputClass} placeholder="e.g. Vadodara" value={inv.city} onChange={(e) => updateInventor(i, 'city', e.target.value)} /></Field>
            <Field label="State" required error={errors[`inventor-${i}-state`]}>
              {!inv.country || inv.country === 'India' ? (
                <select className={inputClass} value={inv.state} onChange={(e) => updateInventor(i, 'state', e.target.value)}>
                  <option value="">Select State / UT</option>
                  {INDIAN_STATES_AND_UTS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              ) : (
                <input className={inputClass} placeholder="Enter state / province" value={inv.state} onChange={(e) => updateInventor(i, 'state', e.target.value)} />
              )}
            </Field>
            <Field label="Pincode" required error={errors[`inventor-${i}-pincode`]}><input className={inputClass} inputMode="numeric" maxLength={6} placeholder="e.g. 391760" value={inv.pincode} onChange={(e) => updateInventor(i, 'pincode', e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label="Country of Residence" required error={errors[`inventor-${i}-country`]}>
              <select
                className={inputClass}
                value={COUNTRY_OPTIONS.includes(inv.country) ? inv.country : (inv.country ? 'Other' : '')}
                onChange={(e) => {
                  const nextCountry = e.target.value;
                  updateInventor(i, 'country', nextCountry);
                  if (nextCountry !== 'India' && INDIAN_STATES_AND_UTS.includes(inv.state)) {
                    updateInventor(i, 'state', '');
                  }
                }}
              >
                <option value="">Select Country</option>
                {COUNTRY_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Nationality" required error={errors[`inventor-${i}-nationality`]}><input className={inputClass} placeholder="e.g. Indian" value={inv.nationality} onChange={(e) => updateInventor(i, 'nationality', e.target.value)} /></Field>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Signature upload (PNG or JPG image only)" required hint="Upload a clear PNG or JPG image of the inventor's signature on a white background. This image is embedded into Patent Form 1." error={errors[sigKey]}>
              <input className={inputClass} type="file" accept={SIGNATURE_ACCEPT} onChange={(e) => { selectFile({ kind: 'signature', inventorId: inv.id }, sigKey, e.target.files?.[0]); e.target.value = ''; }} />
              {queuedSignature ? <p className="mt-1.5 text-xs text-amber-700">{queuedSignature.file.name} — uploads when you save{inv.signature ? ' (replaces the current file)' : ''}</p>
                : inv.signature && <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-gray-700"><FileText className="h-3.5 w-3.5 text-brand" />{inv.signature.fileName}<ScanBadge status={inv.signature.scanStatus} /></p>}
            </Field>
            {inv.type === 'external' && <Field label="Active MOU with Parul University?" required error={errors[`inventor-${i}-activeMou`]}><div className="grid grid-cols-2 gap-2"><Choice label="Yes" active={inv.activeMou === 'yes'} onClick={() => updateInventor(i, 'activeMou', 'yes')} /><Choice label="No" active={inv.activeMou === 'no'} onClick={() => updateInventor(i, 'activeMou', 'no')} /></div></Field>}
          </div>
        </div>;
      })}<button type="button" onClick={() => update('inventors', [...form.inventors, emptyInventor('internal')])} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 py-3 text-sm font-semibold text-primary-700 hover:bg-primary-50"><Plus className="h-4 w-4" />Add More Inventors</button></div></Section>}

      {step === 2 && <Section title="2. Details of the Invention" hint="Describe what your invention does, how it is funded or filed, its novelty, and whether it has been publicly disclosed."><div className="grid gap-5">
        <Field label="Title of the Invention" required hint="Write a concise, technical title describing your invention (avoid marketing slogans)." error={errors.title}><input className={inputClass} maxLength={500} placeholder="e.g. SMART IOT-BASED WATER QUALITY MONITORING SYSTEM" value={form.title} onChange={(e) => update('title', e.target.value)} /></Field>
        <Field label="Mode of Filing" required hint="Choose Parul University if filed under PU, SSIP for Student Startup & Innovation Policy, or Personal for individual filing." error={errors.modeOfFiling}><select className={inputClass} value={form.modeOfFiling} onChange={(e) => update('modeOfFiling', e.target.value)}><option value="">Select any option</option>{MODE_OF_FILING_OPTIONS.map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Source of Invention" required hint="Select the academic or research program from which this invention originated." error={errors.sourceOfInvention}><div className="grid grid-cols-3 gap-2 md:grid-cols-6">{['UG', 'PG', 'PhD', 'IMR', 'EMR', 'Other'].map((x) => <Choice key={x} label={x} active={form.sourceOfInvention === x} onClick={() => update('sourceOfInvention', x)} />)}</div></Field>
        <Field label="Funding / Sponsoring Agency" hint="Mention any external or internal grant/agency supporting this work, or leave blank / NA."><input className={inputClass} placeholder="e.g. SSIP Gujarat, DST, or NA if self-funded" value={form.fundingAgency} onChange={(e) => update('fundingAgency', e.target.value)} /></Field>
        <Field label="Invention Related To" required hint="Indicate whether the invention is a physical Product, a Process/method, or Both." error={errors.inventionRelatedTo}><div className="grid grid-cols-3 gap-2">{['Product', 'Process', 'Both'].map((x) => <Choice key={x} label={x} active={form.inventionRelatedTo === x} onClick={() => update('inventionRelatedTo', x)} />)}</div></Field>
        <Field label="Industrial Application" required hint="Explain how industries or real-world users can manufacture, deploy, or use this invention." error={errors.industrialApplication}><textarea className={inputClass} rows={4} placeholder="Describe which industries, sectors, or end-users can adopt this invention and how it is applied..." value={form.industrialApplication} onChange={(e) => update('industrialApplication', e.target.value)} /></Field>
        <Field label="Has this invention been disclosed in the public domain?" required hint="Select Yes if you have already published a paper, presented at a conference, posted online, or demonstrated it publicly." error={errors.publicDisclosure}><div className="grid grid-cols-2 gap-2"><Choice label="Yes" active={form.publicDisclosure === 'yes'} onClick={() => update('publicDisclosure', 'yes')} /><Choice label="No" active={form.publicDisclosure === 'no'} onClick={() => update('publicDisclosure', 'no')} /></div></Field>
        {form.publicDisclosure === 'yes' && <div className="rounded-xl border border-primary-100 bg-primary-50/50 p-4"><Field label="Public disclosure URL" required error={errors.publicLinks}><div className="space-y-2">{form.publicLinks.map((link, i) => <div className="flex gap-2" key={i}><input className={inputClass} type="url" placeholder="https://doi.org/... or link to published paper / video" value={link} onChange={(e) => update('publicLinks', form.publicLinks.map((x, j) => (j === i ? e.target.value : x)))} />{i > 0 && <button type="button" className="px-2 text-rose-600" onClick={() => update('publicLinks', form.publicLinks.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button>}</div>)}<button type="button" className="text-xs font-semibold text-primary-700" onClick={() => update('publicLinks', [...form.publicLinks, ''])}>+ Add More Links</button></div></Field></div>}
        <Field label="Objective of this Invention" required hint="State the main technical goal your invention achieves." error={errors.objective}><textarea className={inputClass} rows={4} placeholder="State the primary technical objective (e.g. To provide a low-cost, real-time system that...)" value={form.objective} onChange={(e) => update('objective', e.target.value)} /></Field>
        <Field label="Problem Addressed by this Invention" required hint="Describe the specific limitation or problem in existing solutions." error={errors.problemAddressed}><textarea className={inputClass} rows={4} data-testid="problem-addressed" placeholder="Explain the specific problem or inefficiency in current methods/devices..." value={form.problemAddressed} onChange={(e) => update('problemAddressed', e.target.value)} /></Field>
        <Field label="Research Gap" required hint="Explain what existing prior art or products fail to solve." error={errors.researchGap}><textarea className={inputClass} rows={4} data-testid="research-gap" placeholder="Summarize what existing patents/papers lack that your invention overcomes..." value={form.researchGap} onChange={(e) => update('researchGap', e.target.value)} /></Field>
        <Field label="Is a collaborating institute involved in this project?" required hint="Select Yes if co-inventors or resources from another institution were involved; you will need to upload an MOU." error={errors.collaboratingInstitute}><div className="grid grid-cols-2 gap-2"><Choice label="Yes" active={form.collaboratingInstitute === 'yes'} onClick={() => update('collaboratingInstitute', 'yes')} /><Choice label="No" active={form.collaboratingInstitute === 'no'} onClick={() => chooseNoCollaboration()} /></div></Field>
        {form.collaboratingInstitute === 'yes' && <div className="space-y-4 rounded-xl border border-primary-100 bg-primary-50/50 p-4">
          <Field label="Name of the collaborating institute" required error={errors.collaboratingInstituteName}><input className={inputClass} data-testid="collaborating-institute-name" maxLength={255} placeholder="e.g. Sardar Vallabhbhai National Institute of Technology" value={form.collaboratingInstituteName} onChange={(e) => update('collaboratingInstituteName', e.target.value)} /></Field>
          <Field label="MOU proof (PDF, PNG, JPG or ZIP)" required error={errors.mouProof}>
            <input className={inputClass} type="file" accept={DOCUMENT_ACCEPT} data-testid="mou-proof-file" onChange={(e) => { selectFile({ kind: 'mou' }, 'mouProof', e.target.files?.[0]); e.target.value = ''; }} />
            {pendingMou ? <p className="mt-1.5 text-xs text-amber-700">{pendingMou.file.name} ({kb(pendingMou.file.size)}) — uploads when you save{form.mouProof ? ' (replaces the current file)' : ''}</p>
              : form.mouProof && <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-gray-700"><FileText className="h-3.5 w-3.5 text-brand" />{form.mouProof.fileName}<ScanBadge status={form.mouProof.scanStatus} /><button type="button" disabled={busy} aria-label="Remove MOU proof" onClick={() => { const proof = form.mouProof; if (proof) void removeUploaded(proof, (f) => ({ ...f, mouProof: null })); }} className="text-rose-600 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button></p>}
          </Field>
        </div>}
        <Field label="Novelty (Uniqueness)" required hint="Highlight the new technical features that distinguish your invention from existing solutions." error={errors.novelty}><textarea className={inputClass} rows={4} placeholder="List the unique technical features or components that make this invention novel..." value={form.novelty} onChange={(e) => update('novelty', e.target.value)} /></Field>
        <Field label="Keywords" required hint="Enter comma-separated technical keywords to help Legal conduct prior-art searches." error={errors.keywords}><textarea className={inputClass} rows={3} placeholder="e.g. IoT, biosensor, microcontroller, real-time monitoring" value={form.keywords} onChange={(e) => update('keywords', e.target.value)} /></Field>
        <Field label="TRL Level (1–9)" required hint="Technology Readiness Level: TRL 1–3 is concept/research, TRL 4–6 is lab/prototype validation, TRL 7–9 is field-ready." error={errors.trlLevel}><select className={inputClass} value={form.trlLevel} onChange={(e) => update('trlLevel', e.target.value)}><option value="">Select TRL level</option>{TRL_LEVELS.map((level) => <option key={level.value} value={level.value}>{level.label}</option>)}</select></Field>
      </div></Section>}

      {step === 3 && <Section title="3. Detailed Description of the Project" hint="Provide the complete technical working, diagrams, write-ups (Word/PDF), and prototype media so Legal can draft the patent specification."><div className="grid gap-5">
        <Field label="Background of the Project" required error={errors.background}><textarea className={inputClass} rows={6} placeholder="Provide the technical background, existing systems, and how your invention works in detail..." value={form.background} onChange={(e) => update('background', e.target.value)} /></Field>
        <Field label="Results and Advantages" required error={errors.results}><textarea className={inputClass} rows={5} placeholder="Summarize experimental results, performance improvements, cost savings, or key advantages..." value={form.results} onChange={(e) => update('results', e.target.value)} /></Field>
        <Field label="Prior Art"><div className="grid gap-3 md:grid-cols-2">{['Patent', 'Publication', 'Blog', 'Social Media', 'Other'].map((kind) => <div className="rounded-xl border border-canvas-line p-3" key={kind}><label className="flex items-center gap-2 text-sm font-semibold text-gray-700"><input type="checkbox" checked={kind in form.priorArt} onChange={(e) => update('priorArt', e.target.checked ? { ...form.priorArt, [kind]: '' } : Object.fromEntries(Object.entries(form.priorArt).filter(([key]) => key !== kind)))} />{kind}</label>{kind in form.priorArt && <input className={`${inputClass} mt-2`} placeholder={`Enter ${kind} reference, number, or URL`} value={form.priorArt[kind]} onChange={(e) => update('priorArt', { ...form.priorArt, [kind]: e.target.value })} />}</div>)}</div></Field>
        <div className="rounded-2xl border border-canvas-line bg-gray-50 p-4">
          <div className="mb-3 flex items-center gap-2"><Paperclip className="h-4 w-4 text-brand" /><h3 className="text-sm font-bold text-gray-900">Supporting Documents <span className="text-rose-600">*</span></h3></div>
          <p className="mb-3 text-xs text-gray-500">PDF, Word (DOC/DOCX), PNG, JPG or ZIP · maximum 25 MB each. At least one document describing the invention is required. Files are uploaded and scanned when you save the draft.</p>
          <div className="grid gap-3 md:grid-cols-4">{DOCUMENT_CATEGORIES.map((kind) => <button type="button" key={kind} onClick={() => fileInputs.current[kind]?.click()} className="rounded-xl border border-dashed border-gray-300 bg-white p-4 text-xs font-semibold text-gray-700 hover:border-primary-400 hover:bg-primary-50"><Upload className="mx-auto mb-2 h-4 w-4" />Add {kind}<input ref={(el) => { fileInputs.current[kind] = el; }} hidden type="file" accept={DOCUMENT_ACCEPT} onChange={(e) => { selectFile({ kind: 'document', category: kind }, 'documents', e.target.files?.[0]); e.target.value = ''; }} /></button>)}</div>
          {errors.documents && <p className="mt-2 text-xs text-rose-600">{errors.documents}</p>}
          {(form.documents.length > 0 || pendingDocs.length > 0) && <div className="mt-4 space-y-2">
            {form.documents.map((file) => <div className="flex items-center justify-between gap-3 rounded-xl border border-canvas-line bg-white p-3 text-xs" key={file.attachmentId}><span className="flex flex-wrap items-center gap-2"><FileText className="h-4 w-4 text-brand" />{file.fileName} <span className="text-gray-400">({kb(file.fileSizeBytes)} · {file.category})</span><ScanBadge status={file.scanStatus} /></span><button type="button" disabled={busy} aria-label={`Remove ${file.fileName}`} onClick={() => void removeUploaded(file, (f) => ({ ...f, documents: f.documents.filter((d) => d.attachmentId !== file.attachmentId) }))} className="text-rose-600 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button></div>)}
            {pendingDocs.map((p) => <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs" key={p.key}><span className="flex flex-wrap items-center gap-2"><FileText className="h-4 w-4 text-amber-600" />{p.file.name} <span className="text-gray-500">({kb(p.file.size)} · {p.target.kind === 'document' ? p.target.category : ''})</span><span className="font-semibold text-amber-700">Uploads when you save</span></span><button type="button" aria-label={`Remove ${p.file.name}`} onClick={() => setPending((old) => old.filter((x) => x.key !== p.key))} className="text-rose-600"><Trash2 className="h-4 w-4" /></button></div>)}
          </div>}
        </div>
        <Field label="Working Prototype" error={errors.prototype}>
          <button type="button" onClick={() => fileInputs.current.prototype?.click()} className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50 py-8 text-sm font-semibold text-gray-700 hover:border-primary-400"><Upload className="mb-2 h-5 w-5" />Click to upload a prototype video or other prototype evidence<span className="mt-1 text-xs font-normal text-gray-500">MP4, WebM or MOV video, or PDF, PNG, JPG or ZIP · maximum 25 MB. For a longer video, compress it first.</span><input ref={(el) => { fileInputs.current.prototype = el; }} hidden type="file" accept={PROTOTYPE_ACCEPT} data-testid="prototype-file" onChange={(e) => { selectFile({ kind: 'prototype' }, 'prototype', e.target.files?.[0]); e.target.value = ''; }} /></button>
          {pendingPrototype ? <p className="mt-2 flex items-center gap-2 text-xs text-amber-700">{pendingPrototype.file.name} ({kb(pendingPrototype.file.size)}) — uploads when you save<button type="button" aria-label="Remove queued prototype" onClick={() => setPending((old) => old.filter((x) => x.key !== pendingPrototype.key))} className="text-rose-600"><X className="h-3.5 w-3.5" /></button></p>
            : form.prototype && <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-700">{form.prototype.fileName} ({kb(form.prototype.fileSizeBytes)})<ScanBadge status={form.prototype.scanStatus} /><button type="button" disabled={busy} aria-label="Remove prototype" onClick={() => { const proto = form.prototype; if (proto) void removeUploaded(proto, (f) => ({ ...f, prototype: null })); }} className="text-rose-600 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button></p>}
        </Field>
        <Field label="Any basic patent used that requires royalty payment?" required error={errors.royaltyUsed}><div className="grid grid-cols-2 gap-2"><Choice label="Yes" active={form.royaltyUsed === 'yes'} onClick={() => update('royaltyUsed', 'yes')} /><Choice label="No" active={form.royaltyUsed === 'no'} onClick={() => update('royaltyUsed', 'no')} /></div></Field>
        {form.royaltyUsed === 'yes' && <Field label="Royalty Details" required error={errors.royaltyDetails}><textarea className={inputClass} rows={4} value={form.royaltyDetails} onChange={(e) => update('royaltyDetails', e.target.value)} /></Field>}
      </div></Section>}

      {step === 4 && <div className="space-y-5">
        <div className="rounded-2xl border border-primary-100 bg-primary-50 p-4 text-sm text-primary-900">Review every section carefully. Use Modify to return to a step; your entries remain in this form.</div>
        <Section title="A. Inventor Details" onModify={() => setStep(1)}><div className="space-y-3">{form.inventors.map((inv, i) => <p className="text-sm text-gray-800" key={inv.id}><b>{i === 0 ? 'Primary inventor' : `Inventor ${i + 1}`}:</b> {fullName(inv)} · {i === 0 ? 'internal' : inv.type} · {inv.email} · {inv.mobile}{portalRole === 'Student' && inv.enrollmentNumber && ` · Enrollment ${inv.enrollmentNumber}`}{inv.institute && ` · ${inv.institute}`}{inv.misId && ` · MIS ${inv.misId}`}{inv.department && ` · ${inv.department}`}</p>)}</div></Section>
        <Section title="B. Invention Details" onModify={() => setStep(2)}><div className="grid gap-3 text-sm md:grid-cols-2"><p><b>Title:</b> <span className="uppercase">{form.title}</span></p><p><b>Mode:</b> {form.modeOfFiling}</p><p><b>Source:</b> {form.sourceOfInvention}</p><p><b>Related to:</b> {form.inventionRelatedTo}</p><p><b>TRL:</b> {form.trlLevel}</p><p><b>Public disclosure:</b> {form.publicDisclosure}</p><p><b>Collaborating institute:</b> {form.collaboratingInstitute === 'yes' ? `Yes — ${form.collaboratingInstituteName}` : form.collaboratingInstitute}</p></div><p className="mt-3 whitespace-pre-wrap text-sm"><b>Problem addressed:</b> {form.problemAddressed}</p><p className="mt-3 whitespace-pre-wrap text-sm"><b>Research gap:</b> {form.researchGap}</p>{form.publicDisclosure === 'yes' && <p className="mt-3 text-sm"><b>URLs:</b> {form.publicLinks.filter(Boolean).join(', ')}</p>}</Section>
        <Section title="C. Detailed Project Description" onModify={() => setStep(3)}><p className="whitespace-pre-wrap text-sm"><b>Background:</b> {form.background}</p><p className="mt-3 whitespace-pre-wrap text-sm"><b>Results:</b> {form.results}</p><p className="mt-3 whitespace-pre-wrap text-sm"><b>Prior art:</b> {Object.entries(form.priorArt).map(([k, v]) => `${k}: ${v}`).join('\n') || 'None selected'}</p></Section>
        <Section title="D. Supporting Documents and Prototype" onModify={() => setStep(3)}><p className="text-sm text-gray-700">{totalFiles} file(s) attached{pending.length > 0 && `, ${pending.length} of which will upload when you submit`}.</p></Section>
        <Section title="E. Public Disclosure and Royalty Information" onModify={() => setStep(2)}><p className="text-sm text-gray-700">Public disclosure: <b>{form.publicDisclosure}</b>. Royalty required: <b>{form.royaltyUsed}</b>{form.royaltyUsed === 'yes' && form.royaltyDetails && ` — ${form.royaltyDetails}`}</p></Section>
        <label className={`flex items-start gap-3 rounded-xl border bg-white p-4 text-sm text-gray-700 ${errors.confirmation ? 'border-rose-300' : 'border-canvas-line'}`}><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />I confirm that the information provided is accurate and I want to submit this disclosure for review.</label>
        {errors.confirmation && <p className="text-xs text-rose-600">{errors.confirmation}</p>}
      </div>}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-canvas-line pt-5">
        <div>{step > 1 && <button type="button" onClick={() => { setErrors({}); setStep(step - 1); }} className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700"><ArrowLeft className="h-4 w-4" />Back</button>}</div>
        <div className="flex gap-2">
          <button type="button" disabled={busy || locked} onClick={() => void persist(false)} className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-50"><Save className="h-4 w-4" />{busy ? 'Saving…' : 'Save Draft'}</button>
          {step < 4
            ? <button type="button" onClick={next} className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-hover">Next Step<ArrowRight className="h-4 w-4" /></button>
            : <button type="button" disabled={busy || locked || !confirmed} onClick={() => void persist(true)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"><CheckCircle2 className="h-4 w-4" />{busy ? 'Submitting…' : 'Confirm and Submit'}</button>}
        </div>
      </div>
    </div>
  </PortalShell>;
}
