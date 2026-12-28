import { z } from 'zod';

/** Cell Review decisions (migration 020). */
export const CELL_REVIEW_DECISIONS = ['ACCEPTED', 'REVISION_REQUESTED', 'REJECTED'] as const;
export type CellReviewDecision = (typeof CELL_REVIEW_DECISIONS)[number];

export const CellReviewDecisionSchema = z.object({
  decision: z.enum(CELL_REVIEW_DECISIONS),
  remark: z.string().trim().max(2000).optional()
}).strict().refine((v) => v.decision === 'ACCEPTED' || (v.remark !== undefined && v.remark.length > 0), {
  message: 'A remark is required when requesting a revision or rejecting.',
  path: ['remark']
});
export type CellReviewDecisionDto = z.infer<typeof CellReviewDecisionSchema>;

export const SetHearingSchema = z.object({
  /** ISO 8601 timestamp with an offset, e.g. 2026-12-20T10:30:00+05:30. */
  hearingAt: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(1000).optional()
}).strict();
export type SetHearingDto = z.infer<typeof SetHearingSchema>;

export const ChatAttachmentRegistrationSchema = z.object({
  fileName: z.string().min(1).max(255).refine((v) => ![...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127), 'File name cannot contain control characters'),
  fileSizeBytes: z.number().int().positive(),
  mimeType: z.string().min(1).max(128),
  sha256Hash: z.string().regex(/^[0-9a-f]{64}$/i, 'Must be a 64-character hexadecimal SHA-256 hash')
}).strict();
export type ChatAttachmentRegistrationDto = z.infer<typeof ChatAttachmentRegistrationSchema>;

export const PostChatMessageSchema = z.object({
  body: z.string().trim().max(2000).default(''),
  attachmentIds: z.array(z.string().guid()).max(5).default([])
}).strict().refine((v) => v.body.length > 0 || v.attachmentIds.length > 0, {
  message: 'A message needs text or a file.',
  path: ['body']
});
export type PostChatMessageDto = z.infer<typeof PostChatMessageSchema>;

export interface PatentWorkflowDto {
  capacity: 'ADMIN' | 'LEGAL' | 'INVENTOR';
  currentStage: string;
  disclosureStatus: string;
  hearingAt: string | null;
  hearingNotes: string | null;
  hearingSetAt: string | null;
  revision: { requestedAt: string; remark: string } | null;
  revisionCount: number;
  decisions: Array<{ id: string; decision: CellReviewDecision; remark: string | null; decidedAt: string; decidedBy: string }>;
  stageHistory?: Array<{
    id: string;
    fromStage: string | null;
    toStage: string;
    note: string | null;
    transitionedAt: string;
    transitionedBy: string | null;
  }>;
}

export interface OpenRevisionDto {
  disclosureId: string;
  trackingNumber: string | null;
  title: string;
  requestedAt: string;
  remark: string;
  revisionCount: number;
}

export interface ChatMessageDto {
  id: string;
  stage: string;
  body: string;
  createdAt: string;
  mine: boolean;
  senderName: string;
  senderRole: 'Inventor' | 'Legal' | 'Administrator';
  attachments: Array<{ id: string; fileName: string; fileSizeBytes: number; mimeType: string; scanStatus: string }>;
}

export interface ChatThreadDto {
  patentApplicationId: string;
  currentStage: string;
  canPost: boolean;
  blockedReason: string | null;
  messages: ChatMessageDto[];
}

// ---------------------------------------------------------------------------
// Case overview and bulk assignment (migration 021)
// ---------------------------------------------------------------------------

/** Stage tab for submitted disclosures that no Legal officer handles yet. */
export const AWAITING_ASSIGNMENT = 'AWAITING_ASSIGNMENT' as const;

export const BulkAssignLegalSchema = z.object({
  disclosureIds: z.array(z.string().guid()).min(1, 'Choose at least one disclosure').max(100, 'At most 100 disclosures can be assigned at once'),
  assignedUserId: z.string().guid('Target Legal officer ID must be a valid UUID'),
  assignmentType: z.enum(['INTERNAL_LEGAL', 'EXTERNAL_LEGAL']),
  notes: z.string().trim().max(1000, 'Assignment notes cannot exceed 1000 characters').optional()
}).strict();
export type BulkAssignLegalDto = z.infer<typeof BulkAssignLegalSchema>;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31');

export const CaseOverviewQuerySchema = z.object({
  stage: z.string().trim().max(64).optional(),
  handlerId: z.string().guid().optional(),
  q: z.string().trim().max(200).optional(),
  /** Submitted on or after this day. */
  from: isoDate.optional(),
  /** Submitted on or before this day. */
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0)
}).strict();
export type CaseOverviewQuery = z.infer<typeof CaseOverviewQuerySchema>;

export interface CaseOverviewItemDto {
  disclosureId: string;
  trackingNumber: string | null;
  title: string;
  /** DRAFT here means the case is back with its inventor for a revision. */
  disclosureStatus: string;
  submittedAt: string | null;
  inventorName: string;
  patentApplicationId: string | null;
  currentStage: string | null;
  handlerId: string | null;
  handlerName: string | null;
  handlerClassification: string | null;
  updatedAt: string;
}

export interface CaseOverviewDto {
  /** Rows matching the filters and the chosen stage. */
  total: number;
  /** Rows per stage for the same filters, ignoring the chosen stage. */
  stageCounts: Record<string, number>;
  items: CaseOverviewItemDto[];
}

export interface BulkAssignResultDto {
  assigned: Array<{ disclosureId: string; title: string | null }>;
  failed: Array<{ disclosureId: string; title: string | null; reason: string }>;
}
