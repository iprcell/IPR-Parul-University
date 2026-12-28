'use client';

import React, { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { HearingCard } from './HearingCard';
import { CellReviewPanel } from './CellReviewPanel';
import { StageChat } from './StageChat';
import { useWorkflow } from './useWorkflow';

interface Props {
  patentApplicationId: string;
  disclosureId: string;
  csrfToken: string;
}

/** Inventor's view of one case: the hearing countdown (read-only) and an on-demand case chat. */
export function TrackingCaseExtras({ patentApplicationId, disclosureId, csrfToken }: Props) {
  const { workflow, reload } = useWorkflow(patentApplicationId);
  const [chatOpen, setChatOpen] = useState(false);

  return (
    <div className="space-y-3" data-testid={`tracking-extras-${disclosureId}`}>
      {workflow && <CellReviewPanel patentId={patentApplicationId} workflow={workflow} csrfToken={csrfToken} canManageDocs={false} onDecided={reload} />}
      {workflow && <HearingCard patentId={patentApplicationId} workflow={workflow} csrfToken={csrfToken} canSet={false} onChanged={reload} />}
      <button
        type="button"
        onClick={() => setChatOpen((o) => !o)}
        aria-expanded={chatOpen}
        data-testid={`tracking-chat-toggle-${disclosureId}`}
        className="inline-flex items-center gap-1.5 px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-xl"
      >
        <MessageSquare className="w-3.5 h-3.5" /> {chatOpen ? 'Hide case chat' : 'Open case chat'}
      </button>
      {chatOpen && <StageChat disclosureId={disclosureId} csrfToken={csrfToken} />}
    </div>
  );
}
