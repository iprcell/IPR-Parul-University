'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { PATENT_STAGE_LABELS, isPatentStage } from '@ipr/shared/stages';

export type CalendarRole = 'Student' | 'Faculty' | 'Legal' | 'Administrator';

export interface CalendarEvent {
  kind: 'SUBMITTED' | 'STAGE' | 'HEARING';
  at: string;
  stage: string | null;
  title: string;
  trackingNumber: string | null;
  disclosureId: string;
  patentApplicationId: string | null;
  notes: string | null;
}

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; events: CalendarEvent[] };

const IST = 'Asia/Kolkata';
const pad = (n: number) => String(n).padStart(2, '0');
/** The calendar day (YYYY-MM-DD) an instant falls on in India, where the University works. */
export const istDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const istTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso));
export const monthRange = (year: number, month: number) => ({
  from: `${year}-${pad(month + 1)}-01`,
  to: `${year}-${pad(month + 1)}-${pad(new Date(Date.UTC(year, month + 1, 0)).getUTCDate())}`
});

/** One colour per patent stage the calendar shows; the legend below is built from this list. */
const CATEGORIES = [
  { key: 'CELL_REVIEW', label: 'Cell Review', dot: 'bg-blue-500' },
  { key: 'DRAFTING', label: 'Drafting', dot: 'bg-amber-500' },
  { key: 'FILING', label: 'Filing', dot: 'bg-green-500' },
  { key: 'PUBLISHING', label: 'Published', dot: 'bg-purple-500' },
  { key: 'FER', label: 'FER', dot: 'bg-red-500' },
  { key: 'HEARING', label: 'Hearing', dot: 'bg-orange-500' },
  { key: 'GRANTED', label: 'Granted', dot: 'bg-pink-500' }
] as const;
type CategoryKey = (typeof CATEGORIES)[number]['key'];
const DOT = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.dot])) as Record<CategoryKey, string>;

/** The legend category an event belongs to, or null when it is not one of the shown stages (submissions, rejections). */
export function categoryOf(e: CalendarEvent): CategoryKey | null {
  if (e.kind === 'HEARING') return 'HEARING';
  if (e.kind === 'STAGE' && e.stage && e.stage in DOT) return e.stage as CategoryKey;
  return null;
}

export function describeEvent(e: CalendarEvent): string {
  if (e.kind === 'SUBMITTED') return 'Disclosure submitted';
  if (e.kind === 'HEARING') return `Hearing at ${istTime(e.at)} IST`;
  return `Moved to ${e.stage && isPatentStage(e.stage) ? PATENT_STAGE_LABELS[e.stage].split(' (')[0] : e.stage ?? 'a new stage'}`;
}

function hrefFor(role: CalendarRole, e: CalendarEvent): string | null {
  if (role === 'Legal') return e.patentApplicationId ? `/legal/patents/${encodeURIComponent(e.patentApplicationId)}` : null;
  if (role === 'Administrator') return `/admin/disclosures/${encodeURIComponent(e.disclosureId)}`;
  return `/${role.toLowerCase()}/tracking`;
}

/**
 * A month calendar of real dated events only: patent stage changes and hearing dates set by Legal or the
 * Administrator. Nothing is projected or invented, so a quiet month is simply empty.
 */
export function CalendarWidget({ role }: { role: CalendarRole }) {
  const today = useMemo(() => new Date(), []);
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selected, setSelected] = useState<string | null>(null);
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async (year: number, month: number) => {
    setState({ kind: 'loading' });
    try {
      const { from, to } = monthRange(year, month);
      const res = await fetch(`/api/bff/calendar?from=${from}&to=${to}`, { credentials: 'include', cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(body.events)) throw new Error(body.detail || body.message || 'Unable to load the calendar.');
      setState({ kind: 'ready', events: body.events as CalendarEvent[] });
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to load the calendar.' });
    }
  }, []);

  useEffect(() => { void load(cursor.year, cursor.month); }, [cursor, load]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    if (state.kind === 'ready') for (const e of state.events) { if (!categoryOf(e)) continue; const d = istDay(e.at); map.set(d, [...(map.get(d) ?? []), e]); }
    return map;
  }, [state]);

  const first = new Date(Date.UTC(cursor.year, cursor.month, 1));
  const daysInMonth = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();
  const lead = first.getUTCDay();
  const cells: Array<number | null> = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const dayKey = (d: number) => `${cursor.year}-${pad(cursor.month + 1)}-${pad(d)}`;
  const todayKey = istDay(today.toISOString());
  const move = (delta: number) => {
    const d = new Date(Date.UTC(cursor.year, cursor.month + delta, 1));
    setCursor({ year: d.getUTCFullYear(), month: d.getUTCMonth() });
    setSelected(null);
  };
  const dayEvents = selected ? byDay.get(selected) ?? [] : [];
  const title = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);

  return (
    <section className="bg-white border border-gray-100 rounded-2xl shadow-sm p-4 text-xs" data-testid="calendar-widget">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2"><CalendarDays className="w-4 h-4 text-brand" />Calendar</h2>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => move(-1)} aria-label="Previous month" data-testid="calendar-prev" className="p-1.5 rounded-lg hover:bg-gray-100"><ChevronLeft className="w-4 h-4" /></button>
          <span className="font-semibold w-32 text-center" data-testid="calendar-title">{title}</span>
          <button type="button" onClick={() => move(1)} aria-label="Next month" data-testid="calendar-next" className="p-1.5 rounded-lg hover:bg-gray-100"><ChevronRight className="w-4 h-4" /></button>
        </div>
      </div>

      {state.kind === 'error' && <p role="alert" data-testid="calendar-error" className="text-rose-700 mb-2">{state.message}</p>}

      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-gray-400 mb-1">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d}>{d}</span>)}</div>
      <div className="grid grid-cols-7 gap-1" data-testid="calendar-grid">
        {cells.map((d, i) => {
          if (d === null) return <span key={`b${i}`} />;
          const key = dayKey(d);
          const events = byDay.get(key) ?? [];
          const kinds = Array.from(new Set(events.map((e) => categoryOf(e) as CategoryKey)));
          return (
            <button key={key} type="button" onClick={() => setSelected((prev) => (prev === key ? null : key))} data-testid={`calendar-day-${key}`} aria-pressed={selected === key}
              className={`h-11 rounded-lg border flex items-center justify-center relative ${selected === key ? 'border-primary-500 bg-primary-50' : key === todayKey ? 'border-primary-300 bg-primary-50/60' : 'border-transparent hover:bg-gray-50'}`}>
              <span className="relative w-9 h-9 flex items-center justify-center">
                <span className={`text-[11px] leading-none z-10 ${key === todayKey ? 'font-bold text-brand' : 'text-gray-700'}`}>{d}</span>
                {kinds.slice(0, 8).map((k, idx) => {
                  const count = Math.min(kinds.length, 8);
                  const angle = (idx / count) * 2 * Math.PI - Math.PI / 2;
                  const x = 50 + Math.cos(angle) * 41;
                  const y = 50 + Math.sin(angle) * 41;
                  return (
                    <span
                      key={k}
                      style={{ left: `${x}%`, top: `${y}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full ${DOT[k]}`}
                    />
                  );
                })}
              </span>
            </button>
          );
        })}
      </div>

      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-gray-500" data-testid="calendar-legend">
        {CATEGORIES.map((c) => <li key={c.key} className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${c.dot}`} />{c.label}</li>)}
        <li className="flex items-center gap-1"><span className="w-3 h-3 rounded border border-primary-300 bg-primary-50" />Today</li>
      </ul>

      {selected !== null && (
        <div className="mt-3 border-t border-gray-100 pt-3" data-testid="calendar-day-events">
        {state.kind === 'loading' ? <p className="text-gray-500">Loading…</p> : !selected ? <p className="text-gray-500">Pick a day to see what happened or is scheduled.</p> : dayEvents.length === 0 ? (
          <p className="text-gray-500" data-testid="calendar-none">Nothing on this day.</p>
        ) : (
          <ul className="space-y-2">
            {dayEvents.map((e, i) => {
              const href = hrefFor(role, e);
              return (
                <li key={`${e.kind}-${e.at}-${i}`} className="flex items-start gap-2" data-testid={`calendar-event-${e.kind}`}>
                  <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${DOT[categoryOf(e) as CategoryKey]}`} />
                  <span className="min-w-0">
                    <span className="block font-semibold text-gray-900">{describeEvent(e)}</span>
                    <span className="block text-gray-600 truncate">{e.trackingNumber ? `${e.trackingNumber} · ` : ''}<span className="uppercase">{e.title}</span></span>
                    {e.kind === 'HEARING' && e.notes ? <span className="block text-gray-500">{e.notes}</span> : null}
                    {href ? <Link href={href} className="text-brand font-semibold">Open</Link> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        </div>
      )}
    </section>
  );
}
