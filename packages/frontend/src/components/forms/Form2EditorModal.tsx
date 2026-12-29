'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import type { Form2DrawingDto, Form2SpecificationDto } from '@ipr/shared';
import { postJson } from '../workflow/api';

interface ClaimItem {
  text: string;
  subpoints: string[];
}

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
const toRoman = (idx: number): string => ROMAN_NUMERALS[idx] ?? String(idx + 1);

function parseClaimsText(raw: string | null | undefined): ClaimItem[] {
  const clean = (raw ?? '').trim();
  if (!clean) return [{ text: '', subpoints: [] }];
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const claims: ClaimItem[] = [];
  for (const line of lines) {
    const cm = /^\[CLAIM-\d+\]\s*(.*)$/i.exec(line);
    if (cm) {
      claims.push({ text: cm[1].trim(), subpoints: [] });
      continue;
    }
    const sm = /^([IVXLCDM]+)\.\s+(.*)$/i.exec(line);
    if (sm && claims.length > 0) {
      claims[claims.length - 1].subpoints.push(sm[2].trim());
      continue;
    }
    if (claims.length === 0) {
      claims.push({ text: line, subpoints: [] });
    } else if (claims[claims.length - 1].subpoints.length > 0) {
      const lastIdx = claims[claims.length - 1].subpoints.length - 1;
      claims[claims.length - 1].subpoints[lastIdx] += ` ${line}`;
    } else {
      claims[claims.length - 1].text = claims[claims.length - 1].text
        ? `${claims[claims.length - 1].text} ${line}`
        : line;
    }
  }
  return claims.length > 0 ? claims : [{ text: '', subpoints: [] }];
}

function serializeClaims(items: ClaimItem[]): string {
  return items
    .map((c, idx) => {
      const main = c.text.trim();
      const subs = c.subpoints
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s, sIdx) => `${toRoman(sIdx)}. ${s}`);
      if (!main && subs.length === 0) return '';
      return [`[CLAIM-${idx + 1}] ${main}`.trim(), ...subs].join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

interface Props {
  patentId: string;
  csrfToken: string;
  onClose: () => void;
  onSaved: () => void;
}

const inputClass =
  'w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-brand focus:ring-2 focus:ring-primary-100';
const labelClass = 'mb-1 block text-xs font-semibold text-gray-700';

export function Form2EditorModal({ patentId, csrfToken, onClose, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [canEdit, setCanEdit] = useState(false);

  const [title, setTitle] = useState('');
  const [technicalField, setTechnicalField] = useState('');
  const [background, setBackground] = useState('');
  const [summary, setSummary] = useState('');
  const [briefDescriptionOfDrawings, setBriefDescriptionOfDrawings] = useState('');
  const [detailedDescription, setDetailedDescription] = useState('');
  const [claims, setClaims] = useState<ClaimItem[]>([{ text: '', subpoints: [] }]);
  const [abstract, setAbstract] = useState('');
  const [drawings, setDrawings] = useState<Form2DrawingDto[]>([]);
  const [nextFigureLabel, setNextFigureLabel] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form2`, {
          credentials: 'include',
          cache: 'no-store'
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.form2) {
          throw new Error(body.detail || body.message || 'Unable to load Form 2 details.');
        }
        if (cancelled) return;
        const f = body.form2 as Form2SpecificationDto;
        setCanEdit(Boolean(f.canEdit));
        setTitle(f.title ?? '');
        setTechnicalField(f.technicalField ?? '');
        setBackground(f.background ?? '');
        setSummary(f.summary ?? '');
        setBriefDescriptionOfDrawings(f.briefDescriptionOfDrawings ?? '');
        setDetailedDescription(f.detailedDescription ?? '');
        setClaims(parseClaimsText(f.claims));
        setAbstract(f.abstract ?? '');
        setDrawings(Array.isArray(f.drawings) ? f.drawings : []);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load Form 2 details.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [patentId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await postJson(
        `/patents/${encodeURIComponent(patentId)}/form2`,
        {
          title,
          technicalField,
          background,
          summary,
          briefDescriptionOfDrawings,
          detailedDescription,
          claims: serializeClaims(claims),
          abstract
        },
        csrfToken,
        'Could not save Form 2 details.'
      );
      setNotice('Form 2 details saved.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Form 2 details.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddDrawing = async (file: File | undefined) => {
    if (!file || !canEdit) return;
    setUploading(true);
    setError('');
    setNotice('');
    try {
      const label = nextFigureLabel.trim() || `Figure ${drawings.length + 1}`;
      const qs = new URLSearchParams({ figureLabel: label, fileName: file.name });
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/form2/drawings?${qs.toString()}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-CSRF-Token': csrfToken
        },
        body: file
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.drawing) {
        throw new Error(body.detail || body.message || 'Drawing upload failed.');
      }
      setDrawings((prev) => [...prev, body.drawing as Form2DrawingDto]);
      setNextFigureLabel('');
      setNotice(`Added ${label} (scanned clean).`);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drawing upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDrawing = async (drawingId: string) => {
    if (!canEdit) return;
    setError('');
    setNotice('');
    try {
      await postJson(
        `/patents/${encodeURIComponent(patentId)}/form2/drawings/${encodeURIComponent(drawingId)}/delete`,
        {},
        csrfToken,
        'Could not remove drawing.'
      );
      setDrawings((prev) =>
        prev
          .filter((d) => d.id !== drawingId)
          .map((d, idx) => ({ ...d, displayOrder: idx + 1 }))
      );
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove drawing.');
    }
  };

  const totalSheets = String(drawings.length).padStart(2, '0');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="form2-modal-title"
      data-testid="form2-editor-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-canvas-line px-5 py-4">
          <div>
            <h2 id="form2-modal-title" className="text-base font-bold text-gray-900">
              Form 2 — Complete Specification
            </h2>
            <p className="text-xs text-gray-500">
              Applicant details, Patent Agent signature, and dates are fetched automatically when you download Word.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Form 2 editor"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading && <p className="text-sm text-gray-500">Loading Form 2 details…</p>}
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
              <div>
                <label className={labelClass}>Title of the Invention (also printed above Abstract)</label>
                <input
                  className={inputClass}
                  maxLength={512}
                  readOnly={!canEdit}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  data-testid="form2-title"
                />
              </div>

              <div>
                <label className={labelClass}>Technical Field</label>
                <textarea
                  className={inputClass}
                  rows={3}
                  readOnly={!canEdit}
                  placeholder="Paste Technical Field…"
                  value={technicalField}
                  onChange={(e) => setTechnicalField(e.target.value)}
                  data-testid="form2-technical-field"
                />
              </div>

              <div>
                <label className={labelClass}>Background</label>
                <textarea
                  className={inputClass}
                  rows={5}
                  readOnly={!canEdit}
                  placeholder="Paste Background…"
                  value={background}
                  onChange={(e) => setBackground(e.target.value)}
                  data-testid="form2-background"
                />
              </div>

              <div>
                <label className={labelClass}>Summary</label>
                <textarea
                  className={inputClass}
                  rows={5}
                  readOnly={!canEdit}
                  placeholder="Paste Summary…"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  data-testid="form2-summary"
                />
              </div>

              <div>
                <label className={labelClass}>Brief Description of the Drawings</label>
                <textarea
                  className={inputClass}
                  rows={4}
                  readOnly={!canEdit}
                  placeholder="Paste Brief Description of the Drawings (FIG. 1…, FIG. 2…)…"
                  value={briefDescriptionOfDrawings}
                  onChange={(e) => setBriefDescriptionOfDrawings(e.target.value)}
                  data-testid="form2-brief-drawings"
                />
              </div>

              <div>
                <label className={labelClass}>Detailed Description</label>
                <textarea
                  className={inputClass}
                  rows={8}
                  readOnly={!canEdit}
                  placeholder="Paste Detailed Description ([0001] …)…"
                  value={detailedDescription}
                  onChange={(e) => setDetailedDescription(e.target.value)}
                  data-testid="form2-detailed-description"
                />
              </div>

              <div className="rounded-xl border border-canvas-line bg-gray-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">Claims ({claims.length})</h3>
                    <p className="text-xs text-gray-500">
                      Add claims one by one (Claim 1, Claim 2, …) with optional Roman numeral sub-points (I., II., …).
                    </p>
                  </div>
                </div>
                <div className="space-y-3">
                  {claims.map((claim, cIdx) => (
                    <div key={cIdx} className="rounded-xl border border-canvas-line bg-white p-3 space-y-2.5" data-testid={`form2-claim-${cIdx}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-gray-900">[CLAIM-{cIdx + 1}]</span>
                        {canEdit && claims.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setClaims((prev) => prev.filter((_, i) => i !== cIdx))}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Remove Claim
                          </button>
                        )}
                      </div>
                      <textarea
                        className={inputClass}
                        rows={3}
                        readOnly={!canEdit}
                        placeholder={`Enter Claim ${cIdx + 1} text…`}
                        value={claim.text}
                        onChange={(e) =>
                          setClaims((prev) => prev.map((item, i) => (i === cIdx ? { ...item, text: e.target.value } : item)))
                        }
                        data-testid={`form2-claim-text-${cIdx}`}
                      />
                      {claim.subpoints.length > 0 && (
                        <div className="space-y-2 pl-4 border-l-2 border-primary-100">
                          {claim.subpoints.map((sp, sIdx) => (
                            <div key={sIdx} className="flex items-start gap-2">
                              <span className="mt-2 w-7 shrink-0 text-xs font-bold text-gray-700">{toRoman(sIdx)}.</span>
                              <textarea
                                className={inputClass}
                                rows={2}
                                readOnly={!canEdit}
                                placeholder={`Sub-point ${toRoman(sIdx)}…`}
                                value={sp}
                                onChange={(e) =>
                                  setClaims((prev) =>
                                    prev.map((item, i) =>
                                      i === cIdx
                                        ? { ...item, subpoints: item.subpoints.map((x, j) => (j === sIdx ? e.target.value : x)) }
                                        : item
                                    )
                                  )
                                }
                              />
                              {canEdit && (
                                <button
                                  type="button"
                                  aria-label={`Remove sub-point ${toRoman(sIdx)}`}
                                  onClick={() =>
                                    setClaims((prev) =>
                                      prev.map((item, i) =>
                                        i === cIdx
                                          ? { ...item, subpoints: item.subpoints.filter((_, j) => j !== sIdx) }
                                          : item
                                      )
                                    )
                                  }
                                  className="mt-1.5 p-1 text-rose-600 hover:bg-rose-50 rounded-lg"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setClaims((prev) =>
                              prev.map((item, i) => (i === cIdx ? { ...item, subpoints: [...item.subpoints, ''] } : item))
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Sub-point ({toRoman(claim.subpoints.length)}.)
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setClaims((prev) => [...prev, { text: '', subpoints: [] }])}
                    data-testid="form2-add-claim"
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand py-2 text-xs font-semibold text-brand hover:bg-primary-50"
                  >
                    <Plus className="h-4 w-4" /> Add Claim {claims.length + 1}
                  </button>
                )}
              </div>

              <div>
                <label className={labelClass}>Abstract</label>
                <textarea
                  className={inputClass}
                  rows={4}
                  readOnly={!canEdit}
                  placeholder="Paste Abstract…"
                  value={abstract}
                  onChange={(e) => setAbstract(e.target.value)}
                  data-testid="form2-abstract"
                />
              </div>

              <div className="rounded-xl border border-canvas-line bg-gray-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">Drawings ({drawings.length} sheet{drawings.length === 1 ? '' : 's'})</h3>
                    <p className="text-xs text-gray-500">
                      Add drawings one by one (PNG or JPEG, max 5 MB). Each gets its own sheet with SHEET NO. and NO. OF SHEETS ({totalSheets}).
                    </p>
                  </div>
                </div>

                {drawings.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {drawings.map((d, idx) => (
                      <div key={d.id} className="flex items-start gap-3 rounded-xl border border-canvas-line bg-white p-3">
                        {d.dataBase64 && (
                          <img
                            src={`data:${d.mimeType};base64,${d.dataBase64}`}
                            alt={d.figureLabel}
                            className="h-20 w-20 shrink-0 rounded-lg border border-gray-200 object-contain bg-white"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-brand">
                            SHEET NO. : {String(idx + 1).padStart(2, '0')} / {totalSheets}
                          </p>
                          <p className="truncate text-sm font-semibold text-gray-900">{d.figureLabel}</p>
                          <p className="truncate text-xs text-gray-500">{d.fileName}</p>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteDrawing(d.id)}
                            aria-label={`Remove ${d.figureLabel}`}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      className="w-44 rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
                      placeholder={`Figure ${drawings.length + 1}`}
                      maxLength={120}
                      value={nextFigureLabel}
                      onChange={(e) => setNextFigureLabel(e.target.value)}
                    />
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                      className="hidden"
                      data-testid="form2-drawing-input"
                      onChange={(e) => {
                        void handleAddDrawing(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      data-testid="form2-add-drawing"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-brand px-3 py-2 text-xs font-semibold text-brand hover:bg-primary-50 disabled:opacity-50"
                    >
                      <ImagePlus className="h-4 w-4" />
                      {uploading ? 'Scanning & uploading…' : 'Add Drawing (PNG/JPG)'}
                    </button>
                  </div>
                )}
              </div>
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
                data-testid="form2-save"
                className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Form 2'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
