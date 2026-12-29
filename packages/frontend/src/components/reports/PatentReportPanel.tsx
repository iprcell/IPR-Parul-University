'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, Download, FileSpreadsheet } from 'lucide-react';
import type { PatentReportFormat, PatentReportRowDto } from '@ipr/shared';
import { useAdminSession } from '../admin/useAdminSession';

type Group = 'FILING' | 'PUBLISHING';
const input = 'px-3 py-2 border border-gray-300 rounded-xl bg-white';

const statusOf = (r: PatentReportRowDto) => (r.currentStage === 'GRANTED' ? 'Granted' : r.currentStage === 'FILING' ? 'Filed' : 'Published');
/** The official date for the status, if it has been entered on the case. */
const officialDate = (r: PatentReportRowDto) => ({ Filed: r.filingDate, Published: r.publicationDate, Granted: r.grantDate })[statusOf(r)];
/** For the date range only: without an official date, the day the portal moved the case to that stage. */
const filterDate = (r: PatentReportRowDto) => (officialDate(r) ?? (statusOf(r) === 'Filed' ? r.filedStageOn : r.publishedStageOn))?.slice(0, 10) ?? '';

/** Administrator: choose a date range, stages and cases, then download them in the NAAC or NIRF Excel format. */
export function PatentReportPanel() {
  const session = useAdminSession();
  const csrf = session.status === 'ready' ? session.csrfToken : '';
  const [cases, setCases] = useState<PatentReportRowDto[] | null>(null);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [groups, setGroups] = useState<Group[]>(['FILING', 'PUBLISHING']);
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState<PatentReportFormat>('NAAC');
  const [discipline, setDiscipline] = useState('IR_OVERALL');
  const [instituteId, setInstituteId] = useState('U-0814');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session.status !== 'ready') return;
    (async () => {
      try {
        const res = await fetch('/api/bff/reports/patents', { credentials: 'include', cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(body.cases)) throw new Error(body.detail || body.message || 'The patent cases could not be loaded.');
        setCases(body.cases as PatentReportRowDto[]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'The patent cases could not be loaded.');
      }
    })();
  }, [session.status]);

  const shown = (cases ?? []).filter((r) => {
    const group: Group = statusOf(r) === 'Filed' ? 'FILING' : 'PUBLISHING';
    const date = filterDate(r);
    return groups.includes(group) && (!from || (date !== '' && date >= from)) && (!to || (date !== '' && date <= to));
  });
  // Only what is on screen is ever exported.
  const chosen = shown.filter((r) => selected.includes(r.id));
  const allChosen = shown.length > 0 && chosen.length === shown.length;

  const endYear = to ? Number(to.slice(0, 4)) : new Date().getFullYear() - 1;
  const nirfLeftOut = chosen.filter((r) => {
    const year = Number(officialDate(r)?.slice(0, 4));
    return statusOf(r) === 'Filed' || (!!year && (year < endYear - 2 || year > endYear));
  }).length;

  const toggleGroup = (g: Group) => setGroups((list) => (list.includes(g) ? list.filter((x) => x !== g) : [...list, g]));

  async function download() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/bff/reports/patents/export', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
        body: JSON.stringify({ format, ids: chosen.map((r) => r.id), ...(format === 'NIRF' ? { endYear, disciplineName: discipline, instituteId } : {}) })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || body.message || 'The report could not be created.');
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = format === 'NAAC' ? 'NAAC_3.4.3_Patents.xlsx' : `IPR_Form_NIRF${endYear + 2}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The report could not be created.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="patent-report" className="bg-white border border-canvas-line rounded-2xl p-4 space-y-4 text-xs">
      <div>
        <h2 className="text-base font-bold text-gray-900 flex items-center gap-2"><FileSpreadsheet className="w-4 h-4 text-brand" />NAAC and NIRF patent reports</h2>
        <p className="text-gray-500">Patent cases that have reached Filing or later, downloaded as Excel in the accreditation format.</p>
      </div>
      {error && <p role="alert" data-testid="patent-report-error" className="flex items-center gap-2 text-rose-700"><AlertCircle className="w-4 h-4 shrink-0" />{error}</p>}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="block font-semibold text-gray-700 mb-1">Date from</span><input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} data-testid="report-from" /></label>
        <label className="block"><span className="block font-semibold text-gray-700 mb-1">Date to</span><input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} data-testid="report-to" /></label>
        <fieldset className="flex items-center gap-4 py-2">
          <legend className="font-semibold text-gray-700 mb-1">Stage</legend>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={groups.includes('FILING')} onChange={() => toggleGroup('FILING')} data-testid="report-stage-filing" />Filing</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={groups.includes('PUBLISHING')} onChange={() => toggleGroup('PUBLISHING')} data-testid="report-stage-publishing" />Publishing (published and granted)</label>
        </fieldset>
      </div>

      {!cases && !error && <p className="text-gray-500">Loading…</p>}
      {cases && shown.length === 0 && <p className="text-gray-500" data-testid="report-empty">No patent case matches these dates and stages.</p>}
      {shown.length > 0 && (
        <div className="border border-canvas-line rounded-xl overflow-hidden">
          <label className="flex items-center gap-2 px-3 py-2 bg-gray-50 border-b border-canvas-line font-bold text-gray-800">
            <input type="checkbox" checked={allChosen} onChange={() => setSelected(allChosen ? [] : shown.map((r) => r.id))} data-testid="report-select-all" />
            Select all ({chosen.length} of {shown.length} selected)
          </label>
          <ul className="max-h-80 overflow-y-auto divide-y divide-canvas-line">
            {shown.map((r) => (
              <li key={r.id} className="flex items-start gap-2 px-3 py-2">
                <input type="checkbox" className="mt-0.5" checked={selected.includes(r.id)} onChange={(e) => setSelected((list) => (e.target.checked ? [...list, r.id] : list.filter((x) => x !== r.id)))} data-testid={`report-case-${r.id}`} aria-label={`Select ${r.title}`} />
                <span className="min-w-0">
                  <span className="block font-semibold text-gray-900 break-words uppercase">{r.title}</span>
                  <span className="block text-gray-500">{r.trackingNumber} · {statusOf(r)} · {officialDate(r)?.slice(0, 10) ?? <span className="text-amber-700">official date not entered</span>}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <fieldset className="flex items-center gap-4 py-2">
          <legend className="font-semibold text-gray-700 mb-1">Format</legend>
          {(['NAAC', 'NIRF'] as const).map((f) => (
            <label key={f} className="flex items-center gap-1.5"><input type="radio" name="report-format" checked={format === f} onChange={() => setFormat(f)} data-testid={`report-format-${f}`} />{f}</label>
          ))}
        </fieldset>
        {format === 'NIRF' && (
          <>
            <label className="block"><span className="block font-semibold text-gray-700 mb-1">Discipline</span><input className={input} maxLength={64} value={discipline} onChange={(e) => setDiscipline(e.target.value)} data-testid="report-discipline" /></label>
            <label className="block"><span className="block font-semibold text-gray-700 mb-1">Institute ID</span><input className={input} maxLength={32} value={instituteId} onChange={(e) => setInstituteId(e.target.value)} data-testid="report-institute" /></label>
          </>
        )}
        <button type="button" disabled={busy || chosen.length === 0} onClick={() => void download()} data-testid="report-download" className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand hover:bg-brand-hover disabled:opacity-50 text-white font-semibold rounded-xl">
          <Download className="w-3.5 h-3.5" />{busy ? 'Preparing…' : 'Download Excel'}
        </button>
      </div>
      {format === 'NIRF' && (
        <p className="text-gray-500" data-testid="report-nirf-note">
          NIRF{endYear + 2} counts only Published and Granted patents of {endYear - 2} to {endYear} (the year of “Date to”).
          {nirfLeftOut > 0 && <span className="text-amber-700"> {nirfLeftOut} selected case{nirfLeftOut === 1 ? '' : 's'} will be left out.</span>}
        </p>
      )}
      <p className="text-gray-500">Numbers, dates, applicant, assignee and proof link come from each case’s “Publication details”. Anything not entered there is left blank in the file.</p>
    </section>
  );
}
