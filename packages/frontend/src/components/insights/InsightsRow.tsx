'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Route } from 'lucide-react';
import type { MyPatentTrackingItemDto } from '@ipr/shared';
import { StageTrack } from '../patents/StageTrack';
import { CalendarWidget, type CalendarRole } from './CalendarWidget';
import { LeaderboardWidget } from './LeaderboardWidget';

type Journey = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; items: MyPatentTrackingItemDto[] };

/** Where each of my submitted disclosures stands on the seven-stage patent journey (my own submissions only). */
export function JourneyTracker({ role }: { role: 'Student' | 'Faculty' }) {
  const [state, setState] = useState<Journey>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/bff/tracking/mine', { credentials: 'include', cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(body.items)) throw new Error(body.detail || body.message || 'Unable to load your patent journey.');
        if (!cancelled) setState({ kind: 'ready', items: body.items as MyPatentTrackingItemDto[] });
      } catch (err) {
        if (!cancelled) setState({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to load your patent journey.' });
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const slug = role === 'Student' ? 'student' : 'faculty';
  return (
    <section className="bg-white border border-gray-100 rounded-2xl shadow-sm p-4 text-xs lg:col-span-2" data-testid="journey-tracker">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2"><Route className="w-4 h-4 text-brand" />Patent journey</h2>
        <Link href={`/${slug}/tracking`} className="inline-block py-1 font-semibold text-brand">Full tracking</Link>
      </div>
      {state.kind === 'loading' && <p className="text-gray-500">Loading…</p>}
      {state.kind === 'error' && <p role="alert" data-testid="journey-error" className="text-rose-700">{state.message}</p>}
      {state.kind === 'ready' && state.items.length === 0 && <p className="text-gray-500" data-testid="journey-empty">Submit a disclosure and its journey will appear here.</p>}
      {state.kind === 'ready' && state.items.length > 0 && (
        <ul className="space-y-4">
          {state.items.slice(0, 3).map((item) => (
            <li key={item.disclosureId} data-testid={`journey-${item.disclosureId}`}>
              <p className="font-semibold text-gray-900 truncate">{item.trackingNumber ? `${item.trackingNumber} · ` : ''}<span className="uppercase">{item.title}</span></p>
              {item.currentStage
                ? <div className="mt-2"><StageTrack stage={item.currentStage} testId={`journey-track-${item.disclosureId}`} /></div>
                : <p className="mt-1 text-gray-500" data-testid={`journey-waiting-${item.disclosureId}`}>Submitted. Waiting for the IPR Cell to assign a Legal officer.</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Journey (inventors), calendar and leaderboard widgets, appended to a dashboard. */
export function InsightsRow({ role }: { role: CalendarRole }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="insights-row">
      {role === 'Student' || role === 'Faculty' ? <JourneyTracker role={role} /> : null}
      <CalendarWidget role={role} />
      <LeaderboardWidget role={role} />
    </div>
  );
}
