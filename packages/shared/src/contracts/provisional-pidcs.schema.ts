import { z } from 'zod';

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'application/zip',
  // Prototype demonstration videos (Working Prototype slot only; see the upload controller).
  'video/mp4',
  'video/webm',
  'video/quicktime'
] as const;

export const ProvisionalPIDCSInventorSchema = z.object({
  id: z.string().guid(),
  portalUserId: z.string().guid().nullable(),
  externalName: z.string().min(1).max(255).nullable(),
  externalEmail: z.string().email().nullable(),
  externalOrganization: z.string().min(1).max(255).nullable(),
  isPrimary: z.boolean(),
  // Ownership shares are not part of the Student Disclosure Form workflow.
  // Keep the field optional so previously stored snapshots remain readable.
  shareBasisPoints: z.number().int().min(0).max(10000).optional()
}).refine((inv) => {
  // Exactly-one identity mode: internal or external
  const isInternal = inv.portalUserId !== null && inv.externalName === null && inv.externalEmail === null && inv.externalOrganization === null;
  const isExternal = inv.portalUserId === null && inv.externalName !== null && inv.externalEmail !== null && inv.externalOrganization !== null;
  return isInternal || isExternal;
}, {
  message: 'Inventor must be strictly internal (portalUserId only) or strictly external (all external fields populated).'
});

export const ProvisionalPIDCSAttachmentSchema = z.object({
  id: z.string().guid(),
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES),
  fileSizeBytes: z.number().int().positive().max(26214400), // 25 MB max
  sha256Checksum: z.string().regex(/^[0-9a-f]{64}$/, 'sha256Checksum must be 64-character lowercase hexadecimal')
});

export const BasePIDCSObjectSchema = z.object({
  title: z.string().min(1).max(500),
  abstract: z.string().min(1),
  fieldOfInvention: z.string().min(1),
  detailedDescription: z.string().min(1),
  commercialPotential: z.string().min(1),
  priorArtDetails: z.string().min(1),
  inventors: z.array(ProvisionalPIDCSInventorSchema).min(1).max(50),
  attachments: z.array(ProvisionalPIDCSAttachmentSchema).max(20)
});

const basePIDCSSchemaShape = BasePIDCSObjectSchema.shape;

/**
 * Common validation rule: prevents duplicate internal user IDs or duplicate external emails.
 */
function validateNoDuplicateInventors(data: { inventors: Array<z.infer<typeof ProvisionalPIDCSInventorSchema>> }) {
  const internalIds = data.inventors.map((i) => i.portalUserId).filter(Boolean) as string[];
  const externalEmails = data.inventors.map((i) => i.externalEmail?.toLowerCase()).filter(Boolean) as string[];
  return new Set(internalIds).size === internalIds.length && new Set(externalEmails).size === externalEmails.length;
}

/**
 * Common validation rule: requires exactly one primary inventor, who must be an internal portal user.
 */
function validateSingleInternalPrimary(data: { inventors: Array<z.infer<typeof ProvisionalPIDCSInventorSchema>> }) {
  const primaryInventors = data.inventors.filter((i) => i.isPrimary);
  return primaryInventors.length === 1 && primaryInventors[0].portalUserId !== null;
}

/**
 * Draft Save Snapshot Schema. Ownership shares are intentionally not part of
 * the approved Student Disclosure Form contract.
 */
export const ProvisionalPIDCSDraftSnapshotSchema = z.object(basePIDCSSchemaShape)
  .refine(validateNoDuplicateInventors, {
    message: 'Duplicate inventors detected in disclosure roster',
    path: ['inventors']
  })
  .refine(validateSingleInternalPrimary, {
    message: 'Disclosure must have exactly one primary inventor, who must be an internal portal user',
    path: ['inventors']
  });

/**
 * Final Submission Snapshot Schema. It preserves inventor identity and primary
 * inventor invariants without requiring ownership allocations.
 */
export const ProvisionalPIDCSSubmissionSnapshotSchema = z.object(basePIDCSSchemaShape)
  .refine(validateNoDuplicateInventors, {
    message: 'Duplicate inventors detected in disclosure roster',
    path: ['inventors']
  })
  .refine(validateSingleInternalPrimary, {
    message: 'Disclosure must have exactly one primary inventor, who must be an internal portal user',
    path: ['inventors']
  });

// Backward-compatible alias for final submission snapshot
export const ProvisionalPIDCSSnapshotSchema = ProvisionalPIDCSSubmissionSnapshotSchema;

export type ProvisionalPIDCSDraftSnapshotInput = z.infer<typeof ProvisionalPIDCSDraftSnapshotSchema>;
export type ProvisionalPIDCSSubmissionSnapshotInput = z.infer<typeof ProvisionalPIDCSSubmissionSnapshotSchema>;
export type ProvisionalPIDCSSnapshotInput = ProvisionalPIDCSSubmissionSnapshotInput;
