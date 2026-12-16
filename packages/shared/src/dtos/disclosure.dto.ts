import { z } from 'zod';
import { ConsentStatus, AvScanStatus } from '../constants/stages.constants.js';
import { BasePIDCSObjectSchema } from '../contracts/provisional-pidcs.schema.js';

export interface CreateDraftDisclosureDto {
  title: string;
  pidcsData?: Record<string, unknown>;
}

export interface CreateDraftDisclosureResponseDto {
  success: boolean;
  draftId: string;
  message: string;
}

export interface UpdateDraftDisclosureDto {
  title?: string;
  pidcsData?: Record<string, unknown>;
}

export interface UpdateDraftDisclosureResponseDto {
  success: boolean;
  message: string;
  draftId: string;
}

export const UpdateDraftDisclosureSchema = z
  .object({
    title: z
      .string()
      .transform((val) => val.trim())
      .refine((val) => val.length > 0, { message: 'Title cannot be empty' })
      .optional(),
    pidcsData: z.record(z.string(), z.unknown()).optional()
  })
  .strict()
  .refine((data) => data.title !== undefined || data.pidcsData !== undefined, {
    message: 'At least one field (title or pidcsData) must be provided for update'
  })
  .superRefine((data, ctx) => {
    if (data.pidcsData && Object.keys(data.pidcsData).length > 0) {
      const partialResult = BasePIDCSObjectSchema.partial().safeParse(data.pidcsData);
      if (!partialResult.success) {
        for (const issue of partialResult.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ['pidcsData', ...issue.path]
          });
        }
      }
    }
  });

export interface DisclosureDetailDto {
  id: string;
  trackingNumber: string | null;
  title: string;
  status: string;
  primaryInventorId: string;
  assignedReviewerId: string | null;
  reviewStatus: string;
  legalClearanceStatus: string;
  pidcsData: Record<string, unknown>;
  submissionTimestamp: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ViewDisclosureResponseDto {
  success: boolean;
  disclosure: DisclosureDetailDto;
}

export const CreateDraftDisclosureSchema = z.object({
  title: z
    .string({ error: (iss) => (iss.input === undefined ? 'Title is required' : undefined) })
    .transform((val) => val.trim())
    .refine((val) => val.length > 0, { message: 'Title cannot be empty' }),
  pidcsData: z.record(z.string(), z.unknown()).optional().default({})
}).superRefine((data, ctx) => {
  if (data.pidcsData && Object.keys(data.pidcsData).length > 0) {
    const partialResult = BasePIDCSObjectSchema.partial().safeParse(data.pidcsData);
    if (!partialResult.success) {
      for (const issue of partialResult.error.issues) {
        ctx.addIssue({
          ...issue,
          path: ['pidcsData', ...issue.path]
        });
      }
    }
  }
});

export interface DraftInventorDto {
  id: string;
  portalUserId: string | null;
  externalName: string | null;
  externalEmail: string | null;
  externalOrganization: string | null;
  isPrimary: boolean;
  shareBasisPoints: number;
  consentStatus?: ConsentStatus;
}

export interface DraftAttachmentDto {
  id: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  avScanStatus: AvScanStatus;
}

export interface DraftDisclosureDetailDto {
  id: string;
  primaryInventorId: string;
  title: string;
  abstract: string;
  fieldOfInvention: string;
  detailedDescription: string;
  commercialPotential: string;
  priorArtDetails: string;
  inventors: DraftInventorDto[];
  attachments: DraftAttachmentDto[];
  createdAt: string;
  updatedAt: string;
}

/**
 * DTO for draft disclosure submission.
 * Note: clientChecksum is accepted for wire and test compatibility and is bound
 * into the signed HTTP request body hash, but is NOT compared against persisted
 * disclosure state or PIDCS data by the backend or database gateway.
 */
export interface SubmitDisclosureDto {
  clientChecksum?: string;
}

export const SubmitDisclosureSchema = z.object({
  clientChecksum: z.string().min(1).optional()
}).strict();

export interface SubmitDisclosureResponseDto {
  success: boolean;
  message: string;
  trackingNumber: string;
  draftId: string;
  submittedAt?: string;
}

export const AbandonAttachmentSchema = z.object({
  attachmentId: z.string().guid()
}).strict();

export type AbandonAttachmentDto = z.infer<typeof AbandonAttachmentSchema>;

export interface SubmissionResultDto {
  trackingNumber: string;
  submittedAt?: string;
}

export const CreateAttachmentSchema = z.object({
  disclosureId: z.string().guid(),
  fileName: z.string().min(1).max(255).refine((v) => ![...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127), 'File name cannot contain control characters'),
  fileSizeBytes: z.number().int().positive(),
  mimeType: z.string().min(1).max(128),
  sha256Hash: z.string().regex(/^[0-9a-f]{64}$/i, 'Must be a 64-character hexadecimal SHA-256 hash'),
  /** Ignored: the server generates the storage key. Accepted only so older clients keep working. */
  storagePath: z.string().min(1).optional()
}).strict();

export type CreateAttachmentDto = z.infer<typeof CreateAttachmentSchema>;

export const AssignReviewerSchema = z.object({
  reviewerId: z.string().guid()
}).strict();

export type AssignReviewerDto = z.infer<typeof AssignReviewerSchema>;

export const RecordLegalClearanceSchema = z.object({
  clearanceStatus: z.enum(['CLEARED', 'REJECTED']),
  clearanceNotes: z.string().min(1).max(4000)
}).strict();

export type RecordLegalClearanceDto = z.infer<typeof RecordLegalClearanceSchema>;

export interface AssignReviewerResponseDto {
  success: boolean;
  message: string;
  disclosureId: string;
  reviewerId: string;
}

export interface DisclosureListItemDto {
  id: string;
  trackingNumber: string | null;
  title: string;
  status: string;
  primaryInventorId: string;
  assignedReviewerId: string | null;
  reviewStatus: string;
  legalClearanceStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentItemDto {
  id: string;
  disclosureId: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  sha256Hash: string;
  scanStatus: string;
  createdAt: string;
}
