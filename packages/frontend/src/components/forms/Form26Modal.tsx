'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Trash2, Upload, X } from 'lucide-react';

interface AssetInfo {
  fileName: string;
  mimeType: string;
  dataBase64: string;
}

interface Props {
  patentId: string;
  csrfToken: string;
  modeOfFiling: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export function Form26Modal({ patentId, csrfToken, modeOfFiling, onClose, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [puSignatoryName, setPuSignatoryName] = useState('Geetika Madan');
  const [stampPaper, setStampPaper] = useState<AssetInfo | null>(null);
  const [puSignature, setPuSignature] = useState<AssetInfo | null>(null);
  const [applicants, setApplicants] = useState<string[]>([]);
  const [applicantSignatures, setApplicantSignatures] = useState<Record<string, AssetInfo>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form26`, { credentials: 'include' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.detail || body.message || 'Could not load Form 26 details.');
        return;
      }
      const f26 = body.form26;
      setApplicants(Array.isArray(body.applicants) ? body.applicants : []);
      if (f26) {
        setPuSignatoryName(f26.puSignatoryName || 'Geetika Madan');
        setStampPaper(f26.stampPaper ?? null);
        setPuSignature(f26.puSignature ?? null);
        setApplicantSignatures(f26.applicantSignatures ?? {});
      }
    } catch {
      setError('Network error loading Form 26 details.');
    } finally {
      setLoading(false);
    }
  }, [patentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const uploadImage = async (kind: 'stampPaper' | 'puSignature', file: File) => {
    const allowed = kind === 'stampPaper'
      ? ['image/png', 'image/jpeg', 'application/pdf']
      : ['image/png', 'image/jpeg'];
    if (!allowed.includes(file.type)) {
      setError(kind === 'stampPaper' ? 'Please upload a PNG, JPG, or PDF file.' : 'Please upload a PNG or JPG image.');
      return;
    }
    setUploading(kind);
    setError('');
    try {
      const endpoint = kind === 'stampPaper' ? 'stamp-paper' : 'pu-signature';
      const bytes = await file.arrayBuffer();
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form26/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': file.type,
          'X-File-Name': file.name,
          'X-CSRF-Token': csrfToken
        },
        credentials: 'include',
        body: bytes
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.detail || body.message || 'Could not upload image.');
        return;
      }
      await load();
      onSaved();
    } catch {
      setError('Network error uploading image.');
    } finally {
      setUploading(null);
    }
  };

  const removeImage = async (kind: 'stampPaper' | 'puSignature') => {
    setError('');
    try {
      const endpoint = kind === 'stampPaper' ? 'stamp-paper' : 'pu-signature';
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form26/${endpoint}/delete`, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
        credentials: 'include'
      });
      if (res.ok) {
        await load();
        onSaved();
      }
    } catch {
      setError('Network error removing image.');
    }
  };

  const uploadApplicantSignature = async (applicantName: string, file: File) => {
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setError('Please upload a PNG or JPG image.');
      return;
    }
    setUploading(`app:${applicantName}`);
    setError('');
    try {
      const bytes = await file.arrayBuffer();
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form26/applicant-signature?applicantKey=${encodeURIComponent(applicantName)}`, {
        method: 'POST',
        headers: {
          'Content-Type': file.type,
          'X-File-Name': file.name,
          'X-CSRF-Token': csrfToken
        },
        credentials: 'include',
        body: bytes
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.detail || body.message || 'Could not upload applicant signature.');
        return;
      }
      await load();
      onSaved();
    } catch {
      setError('Network error uploading applicant signature.');
    } finally {
      setUploading(null);
    }
  };

  const removeApplicantSignature = async (applicantName: string) => {
    setError('');
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form26/applicant-signature/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        credentials: 'include',
        body: JSON.stringify({ applicantKey: applicantName })
      });
      if (res.ok) {
        await load();
        onSaved();
      }
    } catch {
      setError('Network error removing applicant signature.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        credentials: 'include',
        body: JSON.stringify({ puSignatoryName: puSignatoryName.trim() || 'Geetika Madan' })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.detail || body.message || 'Could not save Form 26.');
        return;
      }
      onSaved();
      onClose();
    } catch {
      setError('Network error saving Form 26.');
    } finally {
      setSaving(false);
    }
  };

  const isPuMode = true;

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-gray-100 space-y-4 text-xs max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-gray-900">Form 26 · Authorisation of Patent Agent</h2>
            <p className="text-[11px] text-gray-500">Upload stamp paper and Parul University signatory signature. Applicant &amp; Agent details (Maulesh H Parikh) are fetched automatically.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close Form 26 dialog">
            <X className="w-5 h-5 text-gray-400" />
          </button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-gray-500">Loading Form 26 details...</div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {error && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Stamp Paper Upload */}
            <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-gray-900">Stamp Paper (Page 1)</p>
                  <p className="text-[11px] text-gray-500">Upload PNG, JPG, or PDF scan of the non-judicial stamp paper.</p>
                </div>
                {stampPaper && (
                  <button type="button" onClick={() => void removeImage('stampPaper')} className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800 font-semibold">
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                )}
              </div>
              {stampPaper ? (
                <div className="flex items-center gap-3 bg-white p-2.5 rounded-xl border border-emerald-200">
                  <img src={`data:${stampPaper.mimeType};base64,${stampPaper.dataBase64}`} alt="Stamp Paper Preview" className="h-16 w-12 object-cover rounded border" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {stampPaper.fileName}</p>
                    <p className="text-[11px] text-gray-500">Included as Page 1 when downloading Form 26 PDF.</p>
                  </div>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-gray-300 rounded-xl bg-white hover:border-brand cursor-pointer transition">
                  <Upload className="w-4 h-4 text-gray-500" />
                  <span className="font-semibold text-gray-700">{uploading === 'stampPaper' ? 'Uploading...' : 'Upload Stamp Paper (PNG / JPG / PDF)'}</span>
                  <input type="file" accept="image/png,image/jpeg,application/pdf" className="hidden" disabled={uploading !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage('stampPaper', f); }} />
                </label>
              )}
            </div>

            {/* PU Signatory & Signature */}
            {isPuMode && (
              <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70 space-y-3">
                <div>
                  <label htmlFor="f26-pu-name" className="block font-semibold text-gray-900 mb-1">Parul University Signatory Name</label>
                  <input
                    id="f26-pu-name"
                    type="text"
                    value={puSignatoryName}
                    onChange={(e) => setPuSignatoryName(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <p className="font-semibold text-gray-900">Parul University Applicant Signature (Geetika Madan)</p>
                    {puSignature && (
                      <button type="button" onClick={() => void removeImage('puSignature')} className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800 font-semibold">
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                  {puSignature ? (
                    <div className="flex items-center gap-3 bg-white p-2.5 rounded-xl border border-emerald-200">
                      <img src={`data:${puSignature.mimeType};base64,${puSignature.dataBase64}`} alt="PU Signature Preview" className="h-12 max-w-[140px] object-contain rounded border p-1" />
                      <p className="font-semibold text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {puSignature.fileName}</p>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-gray-300 rounded-xl bg-white hover:border-brand cursor-pointer transition">
                      <Upload className="w-4 h-4 text-gray-500" />
                      <span className="font-semibold text-gray-700">{uploading === 'puSignature' ? 'Uploading...' : 'Upload PU Signature (PNG / JPG)'}</span>
                      <input type="file" accept="image/png,image/jpeg" className="hidden" disabled={uploading !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage('puSignature', f); }} />
                    </label>
                  )}
                </div>
              </div>
            )}

            {/* Other Applicants' Signatures */}
            {applicants.filter((name) => !name.toLowerCase().includes('parul university')).map((name) => {
              const sig = applicantSignatures[name];
              return (
                <div key={name} className="p-4 rounded-xl border border-gray-200 bg-gray-50/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-gray-900 uppercase">{name} · Signature</p>
                    {sig && (
                      <button type="button" onClick={() => void removeApplicantSignature(name)} className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800 font-semibold">
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                  {sig ? (
                    <div className="flex items-center gap-3 bg-white p-2.5 rounded-xl border border-emerald-200">
                      <img src={`data:${sig.mimeType};base64,${sig.dataBase64}`} alt={`${name} Signature`} className="h-12 max-w-[140px] object-contain rounded border p-1" />
                      <p className="font-semibold text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {sig.fileName}</p>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-gray-300 rounded-xl bg-white hover:border-brand cursor-pointer transition">
                      <Upload className="w-4 h-4 text-gray-500" />
                      <span className="font-semibold text-gray-700">{uploading === `app:${name}` ? 'Uploading...' : 'Upload Signature (PNG / JPG)'}</span>
                      <input type="file" accept="image/png,image/jpeg" className="hidden" disabled={uploading !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadApplicantSignature(name, f); }} />
                    </label>
                  )}
                </div>
              );
            })}

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button type="button" onClick={onClose} className="px-4 py-2 bg-gray-100 rounded-xl font-medium text-gray-700">Close</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-brand hover:bg-brand-hover text-white font-semibold rounded-xl disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Form 26'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
