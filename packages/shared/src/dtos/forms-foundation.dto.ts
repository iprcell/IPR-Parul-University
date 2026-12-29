import { z } from 'zod';

/** Phase 8a: institutes, patent-agent profile and case filing details (migration 022). */

export interface InstituteDto {
  id: string;
  name: string;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string;
  isActive: boolean;
}

const optionalText = (max: number) => z.string().trim().max(max).optional().default('');

export const SaveInstituteSchema = z.object({
  id: z.string().guid().nullable().optional(),
  name: z.string().trim().min(1, 'The institute name is required').max(255),
  addressLine: optionalText(500),
  city: optionalText(120),
  state: optionalText(120),
  pincode: z.string().trim().regex(/^([0-9]{6})?$/, 'The pincode must be 6 digits').optional().default(''),
  isActive: z.boolean().default(true)
}).strict();
export type SaveInstituteDto = z.infer<typeof SaveInstituteSchema>;

export interface AgentProfileDto {
  fullName: string | null;
  registrationNumber: string | null;
  mobile: string | null;
  email: string | null;
  addressForService: string | null;
  hasSignature: boolean;
  updatedAt: string;
}

export const SaveAgentProfileSchema = z.object({
  fullName: optionalText(200),
  registrationNumber: optionalText(64),
  mobile: z.string().trim().regex(/^(\+?[0-9][0-9 -]{6,30})?$/, 'Enter a valid mobile number').optional().default(''),
  email: z.string().trim().max(255).email('Enter a valid email address').or(z.literal('')).optional().default(''),
  addressForService: optionalText(1000)
}).strict();
export type SaveAgentProfileDto = z.infer<typeof SaveAgentProfileSchema>;

export const SetFilingDetailsSchema = z.object({
  applicationNumber: optionalText(128),
  /** YYYY-MM-DD, or empty to clear. */
  filingDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use the format YYYY-MM-DD').optional().default('')
}).strict();
export type SetFilingDetailsDto = z.infer<typeof SetFilingDetailsSchema>;

export const SIGNATURE_MAX_BYTES = 524288;
export const FORM2_DRAWING_MAX_BYTES = 5 * 1024 * 1024;

export interface Form2DrawingDto {
  id: string;
  figureLabel: string;
  fileName: string;
  mimeType: string;
  displayOrder: number;
  dataBase64?: string;
}

export interface Form2SpecificationDto {
  canEdit: boolean;
  title: string | null;
  technicalField: string | null;
  background: string | null;
  summary: string | null;
  briefDescriptionOfDrawings: string | null;
  detailedDescription: string | null;
  claims: string | null;
  abstract: string | null;
  updatedAt: string | null;
  drawings: Form2DrawingDto[];
}

const optionalLongText = (max: number) => z.string().max(max).optional().default('');

export const SaveForm2SpecificationSchema = z.object({
  title: z.string().trim().max(512).optional().default(''),
  technicalField: optionalLongText(50000),
  background: optionalLongText(100000),
  summary: optionalLongText(100000),
  briefDescriptionOfDrawings: optionalLongText(50000),
  detailedDescription: optionalLongText(250000),
  claims: optionalLongText(150000),
  abstract: optionalLongText(50000)
}).strict();
export type SaveForm2SpecificationDto = z.infer<typeof SaveForm2SpecificationSchema>;

export interface CasePartyDto {
  name: string;
  nationality: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  signatureAttachmentId?: string | null;
  signatureSha256?: string | null;
}

export interface CasePartiesResponseDto {
  modeOfFiling: string | null;
  canEdit: boolean;
  canEditApplicants?: boolean;
  canEditInventors?: boolean;
  applicants: CasePartyDto[];
  inventors: CasePartyDto[];
}

export const CasePartySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(500),
  nationality: z.string().trim().max(120).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  state: z.string().trim().max(120).optional().default(''),
  pincode: z.string().trim().max(32).optional().default(''),
  country: z.string().trim().max(120).optional().default(''),
  signatureAttachmentId: z.string().guid().nullable().optional(),
  signatureSha256: z.string().max(128).nullable().optional()
});

export const SaveCasePartiesSchema = z.object({
  applicants: z.array(CasePartySchema).min(1, 'At least one applicant is required').max(50).optional(),
  inventors: z.array(CasePartySchema).min(1, 'At least one inventor is required').max(50)
}).strict();
export type SaveCasePartiesDto = z.infer<typeof SaveCasePartiesSchema>;

export const PAST_PATENT_STAGES = ['FILING', 'PUBLISHING', 'FER', 'HEARING', 'GRANTED'] as const;

export const ImportPastPatentSchema = z.object({
  applicationNumber: z.string().trim().min(1, 'Application number is required').max(128),
  title: z.string().trim().min(1, 'Title is required').max(500),
  stage: z.enum(PAST_PATENT_STAGES).default('PUBLISHING'),
  modeOfFiling: z.enum(['Parul University', 'SSIP', 'Personal']).default('Parul University'),
  filingDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().default(''),
  publicationNumber: z.string().trim().max(128).optional().default(''),
  publicationDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().default(''),
  grantNumber: z.string().trim().max(128).optional().default(''),
  grantDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().default(''),
  applicantName: z.string().trim().max(500).optional().default(''),
  assigneeName: z.string().trim().max(500).optional().default(''),
  sourceProofUrl: z.string().trim().max(2000).optional().default(''),
  assignedLegalOfficerId: z.string().guid().nullable().optional().default(null),
  inventors: z.array(CasePartySchema).min(1, 'At least one inventor is required').max(50)
}).strict();
export type ImportPastPatentDto = z.infer<typeof ImportPastPatentSchema>;
