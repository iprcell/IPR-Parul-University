'use client';

import React, { useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import type { PatentWorkflowDto } from '@ipr/shared';
import { DetailCard } from '../disclosures/SubmissionDetails';
import { DateTimePicker } from '../ui/DateTimePicker';
import { postJson } from './api';
import { describeCountdown, formatHearing, toLocalInputValue } from './countdown';

interface Props {
  patentId: string;
  workflow: PatentWorkflowDto;
  csrfToken: string;
  /** Legal and Administrator may set the date; the inventor only sees it. */
  canSet: boolean;
  onChanged: () => void;
}

/** Hearing date with a live countdown. The date is whatever Legal or the Administrator entered. */
export function HearingCard({ patentId, workflow, csrfToken, canSet, onChanged }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const settable = canSet && (workflow.currentStage === 'FER' || workflow.currentStage === 'HEARING');
  const countdown = workflow.hearingAt ? describeCountdown(workflow.hearingAt, now) : null;

  if (!workflow.hearingAt && !settable) return null;

  const open = () => {
    setValue(workflow.hearingAt ? toLocalInputValue(new Date(workflow.hearingAt)) : '');
    setNotes(workflow.hearingNotes ?? '');
    setError('');
    setEditing(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value) { setError('Choose the hearing date and time.'); return; }
    setBusy(true);
    setError('');
    try {
      await postJson(`/patents/${encodeURIComponent(patentId)}/hearing`, { hearingAt: new Date(value).toISOString(), ...(notes.trim() ? { notes: notes.trim() } : {}) }, csrfToken, 'Could not save the hearing date.');
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the hearing date.');
    } finally {
      setBusy(false);
    }
  };

  const tone = countdown?.state === 'past' ? 'text-gray-500' : countdown?.state === 'today' ? 'text-rose-600' : 'text-brand';

  return (
    <DetailCard
      title="Hearing"
      icon={<CalendarClock className="w-4 h-4 text-brand" />}
      testId="hearing-card"
      actions={settable && !editing && (
        <button type="button" onClick={open} data-testid="hearing-edit" className="px-2.5 py-1.5 font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 rounded-lg border border-primary-200">
          {workflow.hearingAt ? 'Change date' : 'Set hearing date'}
        </button>
      )}
    >
      {workflow.hearingAt && countdown ? (
        <div className="space-y-1" data-testid="hearing-info">
          <p className="font-semibold text-gray-900" data-testid="hearing-date">{formatHearing(workflow.hearingAt)}</p>
          <p className={`text-lg font-bold ${tone}`} data-testid="hearing-countdown" data-state={countdown.state}>{countdown.label}</p>
          {workflow.hearingNotes && <p className="text-gray-600" data-testid="hearing-notes">{workflow.hearingNotes}</p>}
        </div>
      ) : (
        !editing && <p className="text-gray-500" data-testid="hearing-none">No hearing date has been set yet.</p>
      )}

      {editing && (
        <form onSubmit={save} className="space-y-3" data-testid="hearing-form">
          <label className="block">
            <span className="block font-semibold text-gray-700 mb-1">Hearing date and time</span>
            <DateTimePicker value={value} onChange={setValue} disablePast testId="hearing-input" />
          </label>
          <label className="block">
            <span className="block font-semibold text-gray-700 mb-1">Notes (optional)</span>
            <textarea value={notes} maxLength={1000} rows={2} onChange={(e) => setNotes(e.target.value)} data-testid="hearing-notes-input" className="w-full px-3 py-2 border border-gray-300 rounded-xl" />
          </label>
          {error && <p role="alert" data-testid="hearing-error" className="text-rose-700">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} data-testid="hearing-save" className="px-4 py-2 bg-brand hover:bg-brand-hover disabled:opacity-50 text-white font-semibold rounded-xl">{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setEditing(false)} className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-xl">Cancel</button>
          </div>
        </form>
      )}
    </DetailCard>
  );
}
