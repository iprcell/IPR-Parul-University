'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { OpenRevisionDto } from '@ipr/shared';

/**
 * Shown to the filer while Legal is waiting for them to revise a disclosure.
 * Each card carries Legal's remark and a link into the disclosure, which is editable again.
 */
export function RevisionBanner({ enabled, role = 'Student' }: { enabled: boolean; role?: 'Student' | 'Faculty' }) {
  const [items, setItems] = useState<OpenRevisionDto[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/bff/revisions/mine', { credentials: 'include', cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok && Array.isArray(data.revisions)) setItems(data.revisions);
      } catch {
        /* the banner is a convenience; the tracking list still works without it */
      }
    })();
    return () => { cancelled = true; };
  }, [enabled]);

  if (items.length === 0) return null;
  return (
    <div className="space-y-3" data-testid="revision-banner">
      {items.map((r) => (
        <div key={r.disclosureId} role="alert" data-testid={`revision-${r.disclosureId}`} className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" />Revision requested: <span className="uppercase">{r.title}</span> <span className="font-mono font-normal text-amber-700">{r.trackingNumber}</span></p>
            <p>{r.remark}</p>
          </div>
          <Link href={`/${role.toLowerCase()}/disclosures/${encodeURIComponent(r.disclosureId)}/edit`} data-testid={`revision-open-${r.disclosureId}`} className="inline-flex items-center gap-1 px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-xl shrink-0">
            Edit and resubmit <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ))}
    </div>
  );
}
