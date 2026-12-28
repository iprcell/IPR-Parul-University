'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { COUNTRY_OPTIONS, INDIAN_STATES_AND_UTS } from '../ui/geo-options';
import type { CasePartiesResponseDto, CasePartyDto } from '@ipr/shared';
import { postJson } from '../workflow/api';

interface Props {
  patentId: string;
  csrfToken: string;
  onClose: () => void;
  onSaved: () => void;
}

const emptyParty = (): CasePartyDto => ({
  name: '',
  nationality: 'Indian',
  address: '',
  city: '',
  state: '',
  pincode: '',
  country: 'India',
  signatureAttachmentId: null,
  signatureSha256: null
});

const inputClass =
  'w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-brand focus:ring-2 focus:ring-primary-100';
const labelClass = 'mb-1 block text-xs font-semibold text-gray-700';

export function CasePartiesModal({ patentId, csrfToken, onClose, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modeOfFiling, setModeOfFiling] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [canEditApplicants, setCanEditApplicants] = useState(false);
  const [applicants, setApplicants] = useState<CasePartyDto[]>([]);
  const [inventors, setInventors] = useState<CasePartyDto[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/parties`, {
          credentials: 'include',
          cache: 'no-store'
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.parties) {
          throw new Error(body.detail || body.message || 'Unable to load applicants and inventors.');
        }
        if (cancelled) return;
        const p = body.parties as CasePartiesResponseDto;
        setModeOfFiling(p.modeOfFiling ?? '');
        setCanEdit(Boolean(p.canEdit));
        setCanEditApplicants(Boolean(p.canEditApplicants ?? (p.modeOfFiling === 'SSIP' || p.modeOfFiling === 'Personal')));
        setApplicants(p.applicants.length > 0 ? p.applicants : [emptyParty()]);
        setInventors(p.inventors.length > 0 ? p.inventors : [emptyParty()]);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load applicants and inventors.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [patentId]);

  const updateParty = (
    setter: React.Dispatch<React.SetStateAction<CasePartyDto[]>>,
    index: number,
    key: keyof CasePartyDto,
    value: string
  ) => {
    setter((prev) => prev.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  };

  const handleSignatureUpload = async (index: number, file: File | undefined) => {
    if (!file || !canEdit) return;
    setUploadingIdx(index);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/parties/signature`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-CSRF-Token': csrfToken
        },
        body: file
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.signatureId) {
        throw new Error(body.detail || body.message || 'Signature upload failed.');
      }
      setInventors((prev) =>
        prev.map((item, i) =>
          i === index
            ? { ...item, signatureAttachmentId: String(body.signatureId), signatureSha256: null }
            : item
        )
      );
      setNotice(`Signature uploaded for Inventor ${index + 1}. Click Save Changes to apply it to Form 1.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signature upload failed.');
    } finally {
      setUploadingIdx(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await postJson(
        `/patents/${encodeURIComponent(patentId)}/parties`,
        canEditApplicants ? { applicants, inventors } : { inventors },
        csrfToken,
        'Could not save changes.'
      );
      setNotice('Saved. All patent forms will now use these updated details.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  };

  const renderList = (
    title: string,
    noun: string,
    items: CasePartyDto[],
    setter: React.Dispatch<React.SetStateAction<CasePartyDto[]>>
  ) => (
    <div className="space-y-3 rounded-xl border border-canvas-line bg-gray-50 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-900">
          {title} ({items.length})
        </h3>
      </div>
      <div className="space-y-3">
        {items.map((item, idx) => (
          <div key={idx} className="rounded-xl border border-canvas-line bg-white p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-900">
                {noun} {idx + 1}
              </span>
              {canEdit && items.length > 1 && (
                <button
                  type="button"
                  onClick={() => setter((prev) => prev.filter((_, i) => i !== idx))}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              )}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className={labelClass}>Full Name / Organization *</label>
                <input
                  className={inputClass}
                  required
                  readOnly={!canEdit}
                  maxLength={500}
                  value={item.name}
                  onChange={(e) => updateParty(setter, idx, 'name', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass}>Nationality</label>
                <input
                  className={inputClass}
                  readOnly={!canEdit}
                  maxLength={120}
                  value={item.nationality}
                  onChange={(e) => updateParty(setter, idx, 'nationality', e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className={labelClass}>Address</label>
              <input
                className={inputClass}
                readOnly={!canEdit}
                maxLength={500}
                value={item.address}
                onChange={(e) => updateParty(setter, idx, 'address', e.target.value)}
              />
            </div>
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <label className={labelClass}>City</label>
                <input
                  className={inputClass}
                  readOnly={!canEdit}
                  maxLength={120}
                  value={item.city}
                  onChange={(e) => updateParty(setter, idx, 'city', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass}>State</label>
                {!canEdit ? (
                  <input className={inputClass} readOnly value={item.state} />
                ) : !item.country || item.country === 'India' ? (
                  <select className={inputClass} value={item.state} onChange={(e) => updateParty(setter, idx, 'state', e.target.value)}>
                    <option value="">Select State / UT</option>
                    {INDIAN_STATES_AND_UTS.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                ) : (
                  <input
                    className={inputClass}
                    maxLength={120}
                    value={item.state}
                    onChange={(e) => updateParty(setter, idx, 'state', e.target.value)}
                  />
                )}
              </div>
              <div>
                <label className={labelClass}>Pincode</label>
                <input
                  className={inputClass}
                  readOnly={!canEdit}
                  maxLength={32}
                  value={item.pincode}
                  onChange={(e) => updateParty(setter, idx, 'pincode', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass}>Country</label>
                {!canEdit ? (
                  <input className={inputClass} readOnly value={item.country} />
                ) : (
                  <select
                    className={inputClass}
                    value={(COUNTRY_OPTIONS as readonly string[]).includes(item.country) ? item.country : (item.country ? 'Other' : '')}
                    onChange={(e) => updateParty(setter, idx, 'country', e.target.value)}
                  >
                    <option value="">Select Country</option>
                    {COUNTRY_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                )}
              </div>
            </div>
            {noun === 'Inventor' && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100">
                <div className="text-xs">
                  <span className="font-semibold text-gray-700">Form 1 Signature (PNG/JPG, max 512 KB): </span>
                  {item.signatureAttachmentId ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Signature attached
                    </span>
                  ) : (
                    <span className="text-amber-700">Not uploaded (signs by hand)</span>
                  )}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-brand px-2.5 py-1.5 text-xs font-semibold text-brand hover:bg-primary-50">
                      <ImagePlus className="h-3.5 w-3.5" />
                      {uploadingIdx === idx ? 'Scanning…' : item.signatureAttachmentId ? 'Replace Signature' : 'Upload Signature'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                        className="hidden"
                        disabled={uploadingIdx === idx}
                        onChange={(e) => {
                          void handleSignatureUpload(idx, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {item.signatureAttachmentId && (
                      <button
                        type="button"
                        onClick={() =>
                          setInventors((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, signatureAttachmentId: null, signatureSha256: null } : x))
                          )
                        }
                        className="text-xs font-semibold text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {canEdit && (
        <button
          type="button"
          onClick={() => setter((prev) => [...prev, emptyParty()])}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand py-2 text-xs font-semibold text-brand hover:bg-primary-50"
        >
          <Plus className="h-4 w-4" /> Add {noun}
        </button>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="case-parties-modal-title"
      data-testid="case-parties-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-canvas-line px-5 py-4">
          <div>
            <h2 id="case-parties-modal-title" className="text-base font-bold text-gray-900">
              {canEditApplicants ? 'Applicants & Inventors' : 'Inventors & Form 1 Signatures'} ({modeOfFiling || 'Case'})
            </h2>
            <p className="text-xs text-gray-500">
              {canEditApplicants
                ? 'Changes saved here apply automatically across Forms 1, 2, 3, 5, 9, and 18.'
                : 'Parul University remains the applicant. Add/edit inventors and upload signatures for Form 1.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Applicants and Inventors editor"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading && <p className="text-sm text-gray-500">Loading applicants and inventors…</p>}
          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {notice}
            </div>
          )}
          {!loading && (
            <>
              {canEditApplicants && renderList('Applicants', 'Applicant', applicants, setApplicants)}
              {renderList('Inventors', 'Inventor', inventors, setInventors)}
            </>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-canvas-line pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200"
            >
              Close
            </button>
            {canEdit && (
              <button
                type="submit"
                disabled={saving || loading}
                data-testid="case-parties-save"
                className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
