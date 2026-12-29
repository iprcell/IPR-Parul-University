'use client';

import React, { useState } from 'react';
import { AlertCircle, Plus, Trash2, X } from 'lucide-react';
import { COUNTRY_OPTIONS, INDIAN_STATES_AND_UTS } from '../ui/geo-options';
import type { CasePartyDto } from '@ipr/shared';
import { postJson } from '../workflow/api';

interface LegalOfficerOption {
  id: string;
  fullName: string;
  legalClassification?: string | null;
}

interface Props {
  csrfToken: string;
  legalOfficers: LegalOfficerOption[];
  onClose: () => void;
  onImported: (applicationNumber: string) => void;
}

const emptyInventor = (): CasePartyDto => ({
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

export function AddPastPatentModal({ csrfToken, legalOfficers, onClose, onImported }: Props) {
  const [applicationNumber, setApplicationNumber] = useState('');
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState<'FILING' | 'PUBLISHING' | 'FER' | 'HEARING' | 'GRANTED'>('PUBLISHING');
  const [modeOfFiling, setModeOfFiling] = useState<'Parul University' | 'SSIP' | 'Personal'>('Parul University');
  const [filingDate, setFilingDate] = useState('');
  const [publicationNumber, setPublicationNumber] = useState('');
  const [publicationDate, setPublicationDate] = useState('');
  const [grantNumber, setGrantNumber] = useState('');
  const [grantDate, setGrantDate] = useState('');
  const [applicantName, setApplicantName] = useState('');
  const [assigneeName, setAssigneeName] = useState('');
  const [sourceProofUrl, setSourceProofUrl] = useState('');
  const [assignedLegalOfficerId, setAssignedLegalOfficerId] = useState('');
  const [inventors, setInventors] = useState<CasePartyDto[]>([emptyInventor()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const updateInventor = (index: number, key: keyof CasePartyDto, value: string) => {
    setInventors((prev) => prev.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await postJson(
        '/patents/import',
        {
          applicationNumber,
          title,
          stage,
          modeOfFiling,
          filingDate,
          publicationNumber,
          publicationDate,
          grantNumber,
          grantDate,
          applicantName,
          assigneeName,
          sourceProofUrl,
          assignedLegalOfficerId: assignedLegalOfficerId || null,
          inventors
        },
        csrfToken,
        'Could not import past patent.'
      );
      onImported(applicationNumber.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import past patent.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-past-patent-title"
      data-testid="add-past-patent-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-canvas-line px-5 py-4">
          <div>
            <h2 id="add-past-patent-title" className="text-base font-bold text-gray-900">
              Add Past / Published Patent
            </h2>
            <p className="text-xs text-gray-500">
              Adds a patent directly by its Application Number (no P- tracking ID generated).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Past Patent modal"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className={labelClass}>Application Number *</label>
              <input
                className={inputClass}
                required
                maxLength={128}
                placeholder="e.g. 202321045678"
                value={applicationNumber}
                onChange={(e) => setApplicationNumber(e.target.value)}
                data-testid="past-patent-app-number"
              />
            </div>
            <div>
              <label className={labelClass}>Starting Stage *</label>
              <select
                className={inputClass}
                value={stage}
                onChange={(e) => setStage(e.target.value as typeof stage)}
                data-testid="past-patent-stage"
              >
                <option value="FILING">Filing</option>
                <option value="PUBLISHING">Publishing</option>
                <option value="FER">FER</option>
                <option value="HEARING">Hearing</option>
                <option value="GRANTED">Granted</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Mode of Filing</label>
              <select
                className={inputClass}
                value={modeOfFiling}
                onChange={(e) => setModeOfFiling(e.target.value as typeof modeOfFiling)}
              >
                <option value="Parul University">Parul University</option>
                <option value="SSIP">SSIP</option>
                <option value="Personal">Personal</option>
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Title of the Invention *</label>
            <input
              className={inputClass}
              required
              maxLength={500}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              data-testid="past-patent-title"
            />
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className={labelClass}>Filing Date</label>
              <input type="date" className={inputClass} value={filingDate} onChange={(e) => setFilingDate(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Publication Number</label>
              <input className={inputClass} maxLength={128} value={publicationNumber} onChange={(e) => setPublicationNumber(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Publication Date</label>
              <input type="date" className={inputClass} value={publicationDate} onChange={(e) => setPublicationDate(e.target.value)} />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className={labelClass}>Grant Number</label>
              <input className={inputClass} maxLength={128} value={grantNumber} onChange={(e) => setGrantNumber(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Grant Date</label>
              <input type="date" className={inputClass} value={grantDate} onChange={(e) => setGrantDate(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Assign Legal Officer (optional)</label>
              <select
                className={inputClass}
                value={assignedLegalOfficerId}
                onChange={(e) => setAssignedLegalOfficerId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {legalOfficers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}{u.legalClassification ? ` (${u.legalClassification})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className={labelClass}>Applicant Name (NAAC/NIRF)</label>
              <input className={inputClass} maxLength={500} value={applicantName} onChange={(e) => setApplicantName(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Assignee Name (NAAC/NIRF)</label>
              <input className={inputClass} maxLength={500} value={assigneeName} onChange={(e) => setAssigneeName(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Source Proof URL</label>
              <input className={inputClass} maxLength={2000} placeholder="https://..." value={sourceProofUrl} onChange={(e) => setSourceProofUrl(e.target.value)} />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-canvas-line bg-gray-50 p-4">
            <h3 className="text-sm font-bold text-gray-900">Inventors ({inventors.length})</h3>
            {inventors.map((inv, idx) => (
              <div key={idx} className="rounded-xl border border-canvas-line bg-white p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-900">Inventor {idx + 1}</span>
                  {inventors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setInventors((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className={labelClass}>Full Name *</label>
                    <input
                      className={inputClass}
                      required
                      maxLength={500}
                      value={inv.name}
                      onChange={(e) => updateInventor(idx, 'name', e.target.value)}
                      data-testid={`past-patent-inventor-name-${idx}`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Nationality</label>
                    <input className={inputClass} maxLength={120} value={inv.nationality} onChange={(e) => updateInventor(idx, 'nationality', e.target.value)} />
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-4">
                  <div>
                    <label className={labelClass}>City</label>
                    <input className={inputClass} maxLength={120} value={inv.city} onChange={(e) => updateInventor(idx, 'city', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelClass}>State</label>
                    {!inv.country || inv.country === 'India' ? (
                      <select className={inputClass} value={inv.state} onChange={(e) => updateInventor(idx, 'state', e.target.value)}>
                        <option value="">Select State / UT</option>
                        {INDIAN_STATES_AND_UTS.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    ) : (
                      <input className={inputClass} maxLength={120} value={inv.state} onChange={(e) => updateInventor(idx, 'state', e.target.value)} />
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>Pincode</label>
                    <input className={inputClass} maxLength={32} value={inv.pincode} onChange={(e) => updateInventor(idx, 'pincode', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelClass}>Country</label>
                    <select
                      className={inputClass}
                      value={(COUNTRY_OPTIONS as readonly string[]).includes(inv.country) ? inv.country : (inv.country ? 'Other' : '')}
                      onChange={(e) => updateInventor(idx, 'country', e.target.value)}
                    >
                      <option value="">Select Country</option>
                      {COUNTRY_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setInventors((prev) => [...prev, emptyInventor()])}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand py-2 text-xs font-semibold text-brand hover:bg-primary-50"
            >
              <Plus className="h-4 w-4" /> Add Inventor
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-canvas-line pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              data-testid="past-patent-submit"
              className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {saving ? 'Importing…' : 'Import Past Patent'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
