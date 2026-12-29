/**
 * Pure data model for the Student/Faculty disclosure form.
 *
 * - buildDraftPayload: produces the body for POST/PATCH /api/bff/drafts that
 *   passes the shared CreateDraft/UpdateDraft schemas while persisting every
 *   inventor detail the form collects.
 * - hydrateForm / reconcileAttachments: rebuild form state from a saved
 *   pidcsData snapshot (current or legacy shape) without inventing data.
 * - validateStep / validateForSubmit: stage and final-submission validation.
 * - uploadAttachment: real bytes through the existing
 *   register -> upload -> scan attachment pipeline.
 */

export type YesNo = 'yes' | 'no' | '';
export type InventorType = 'internal' | 'external';
export type PortalFormRole = 'Student' | 'Faculty';

/** The only ways a disclosure can be filed, on both the Student and the Faculty form. */
export const MODE_OF_FILING_OPTIONS = ['Parul University', 'SSIP', 'Personal'] as const;

/** A file that has actually been registered and uploaded through the attachment pipeline. */
export interface UploadedFile {
  attachmentId: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  sha256Checksum: string;
  category: string;
  scanStatus: string;
}

export interface InventorForm {
  id: string;
  type: InventorType;
  portalUserId: string;
  enrollmentNumber: string;
  firstName: string;
  middleName: string;
  lastName: string;
  institute: string;
  email: string;
  mobile: string;
  designation: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  nationality: string;
  activeMou: YesNo;
  /** Parul University MIS ID (internal inventors only; optional). */
  misId: string;
  /** Department of an internal inventor (optional free text; no fixed list has been supplied). */
  department: string;
  signature: UploadedFile | null;
}

export interface FormState {
  inventors: InventorForm[];
  title: string;
  modeOfFiling: string;
  sourceOfInvention: string;
  fundingAgency: string;
  inventionRelatedTo: string;
  industrialApplication: string;
  publicDisclosure: YesNo;
  publicLinks: string[];
  objective: string;
  problemAddressed: string;
  researchGap: string;
  novelty: string;
  keywords: string;
  trlLevel: string;
  /** Is a collaborating institute involved in the project (project level, not per inventor)? */
  collaboratingInstitute: YesNo;
  collaboratingInstituteName: string;
  /** Proof of the MOU with the collaborating institute (one file). */
  mouProof: UploadedFile | null;
  background: string;
  results: string;
  priorArt: Record<string, string>;
  documents: UploadedFile[];
  prototype: UploadedFile | null;
  royaltyUsed: YesNo;
  royaltyDetails: string;
}

/** Where a file chosen in the browser goes once it has been uploaded. */
export type PendingTarget =
  | { kind: 'document'; category: string }
  | { kind: 'prototype' }
  | { kind: 'mou' }
  | { kind: 'signature'; inventorId: string };

export interface PendingFile {
  key: string;
  file: File;
  target: PendingTarget;
}

/* ------------------------------------------------------------------ */
/* File rules — must match the backend upload controller and the       */
/* shared ProvisionalPIDCSAttachmentSchema (PDF, PNG, JPEG, ZIP; 25MB) */
/* ------------------------------------------------------------------ */

/** Saved value stays "TRL n"; the description is shown in the list only (wording from the legacy portal). */
export const TRL_LEVELS: ReadonlyArray<{ value: string; label: string }> = [
  'Basic principles observed',
  'Concept formulated',
  'Experimental proof of concept',
  'Lab validation',
  'Relevant environment testing',
  'Prototype demonstration',
  'System prototype in operational environment',
  'System complete and qualified',
  'Fully operational system'
].map((description, i) => ({ value: `TRL ${i + 1}`, label: `TRL ${i + 1} – ${description}` }));

export const MAX_ATTACHMENT_BYTES = 26214400; // 25 MB
const EXTENSION_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.zip': 'application/zip',
  // Prototype demonstration video: accepted for the Working Prototype slot only (see checkFile).
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime'
};
export const DOCUMENT_ACCEPT = '.pdf,.doc,.docx,.png,.jpg,.jpeg,.zip';
export const PROTOTYPE_ACCEPT = '.pdf,.png,.jpg,.jpeg,.zip,.mp4,.webm,.mov';
export const SIGNATURE_ACCEPT = '.png,.jpg,.jpeg';
const SIGNATURE_MIME = new Set(['image/png', 'image/jpeg']);
const isVideoMime = (mime: string): boolean => mime.startsWith('video/');
export const SIGNATURE_CATEGORY = 'Inventor Signature';
export const PROTOTYPE_CATEGORY = 'Working Prototype';
export const MOU_CATEGORY = 'Collaboration MOU Proof';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;

/**
 * Canonical MIME type from the file extension. Browsers disagree (Windows
 * reports ZIP as application/x-zip-compressed; some report nothing), while the
 * backend checks both extension and Content-Type against a fixed list.
 */
export function resolveMimeType(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return null;
  return EXTENSION_MIME[fileName.slice(dot).toLowerCase()] ?? null;
}

/** Returns an error message, or null when the file is acceptable for the target. */
export function checkFile(file: { name: string; size: number }, target: PendingTarget): string | null {
  const mime = resolveMimeType(file.name);
  if (!mime) return `"${file.name}" is not a permitted type. Allowed: ${target.kind === 'prototype' ? 'PDF, PNG, JPG, ZIP, MP4, WebM, MOV' : 'PDF, DOC, DOCX, PNG, JPG, ZIP'}.`;
  if (isVideoMime(mime) && target.kind !== 'prototype') return 'Videos can only be attached as the Working Prototype.';
  if ((mime === 'application/msword' || mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') && target.kind !== 'document') {
    return 'Word files (.doc, .docx) can only be uploaded under Supporting Documents.';
  }
  if (target.kind === 'signature' && !SIGNATURE_MIME.has(mime)) return 'The signature must be a PNG or JPG image.';
  if (file.size <= 0) return `"${file.name}" is empty.`;
  if (file.size > MAX_ATTACHMENT_BYTES) return `"${file.name}" exceeds the 25 MB limit.`;
  return null;
}

/* ------------------------------------------------------------------ */
/* State factories                                                     */
/* ------------------------------------------------------------------ */

export const newId = (): string => crypto.randomUUID();

export const emptyInventor = (type: InventorType = 'internal'): InventorForm => ({
  id: newId(),
  type,
  portalUserId: '',
  enrollmentNumber: '',
  firstName: '',
  middleName: '',
  lastName: '',
  institute: '',
  email: '',
  mobile: '',
  designation: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  country: '',
  nationality: '',
  activeMou: '',
  misId: '',
  department: '',
  signature: null
});

export const initialFormState = (): FormState => ({
  inventors: [emptyInventor('internal')],
  title: '',
  modeOfFiling: '',
  sourceOfInvention: '',
  fundingAgency: '',
  inventionRelatedTo: '',
  industrialApplication: '',
  publicDisclosure: '',
  publicLinks: [''],
  objective: '',
  problemAddressed: '',
  researchGap: '',
  novelty: '',
  keywords: '',
  trlLevel: '',
  collaboratingInstitute: '',
  collaboratingInstituteName: '',
  mouProof: null,
  background: '',
  results: '',
  priorArt: {},
  documents: [],
  prototype: null,
  royaltyUsed: '',
  royaltyDetails: ''
});

export const fullName = (inv: Pick<InventorForm, 'firstName' | 'middleName' | 'lastName'>): string =>
  [inv.firstName, inv.middleName, inv.lastName].map((s) => s.trim()).filter(Boolean).join(' ');

/** Every uploaded file referenced by the form: documents, prototype and inventor signatures. */
export function allUploadedFiles(form: FormState): UploadedFile[] {
  return [
    ...form.documents,
    ...(form.prototype ? [form.prototype] : []),
    ...(form.mouProof ? [form.mouProof] : []),
    ...form.inventors.flatMap((inv) => (inv.signature ? [inv.signature] : []))
  ];
}

/* ------------------------------------------------------------------ */
/* Payload builder                                                     */
/* ------------------------------------------------------------------ */

export class PayloadError extends Error {}

/**
 * Inventor record stored in pidcsData. The identity fields satisfy the strict
 * shared schema (internal = portalUserId only; external = name/email/org);
 * the remaining fields preserve every detail the form collected.
 *
 * - The primary inventor is always the signed-in portal user.
 * - Co-inventors are identified by name, email and organisation. There is no
 *   user-lookup gateway available to Students/Faculty, so an internal
 *   co-inventor cannot be resolved to a portalUserId from the browser; the
 *   inventorType field keeps them marked as internal.
 */
function toInventorRecord(inv: InventorForm, index: number, role: PortalFormRole) {
  const isPrimary = index === 0;
  const type: InventorType = isPrimary ? 'internal' : inv.type;
  const details = {
    inventorType: type,
    enrollmentNumber: role === 'Student' && type === 'internal' ? inv.enrollmentNumber.trim() : '',
    firstName: inv.firstName.trim(),
    middleName: inv.middleName.trim(),
    lastName: inv.lastName.trim(),
    email: inv.email.trim(),
    mobile: inv.mobile.trim(),
    institute: inv.institute.trim(),
    designation: type === 'external' ? inv.designation.trim() : '',
    address: inv.address.trim(),
    city: inv.city.trim(),
    state: inv.state.trim(),
    pincode: inv.pincode.trim(),
    country: inv.country.trim(),
    nationality: inv.nationality.trim(),
    // Older readers (the submitted-disclosure view) show one combined line.
    cityState: [inv.city.trim(), inv.state.trim()].filter(Boolean).join(', '),
    activeMou: type === 'external' ? inv.activeMou : '',
    // MIS ID is for faculty inventors only (students have an enrollment number instead; external inventors have neither).
    misId: role === 'Faculty' && type === 'internal' ? inv.misId.trim() : '',
    department: type === 'internal' ? inv.department.trim() : '',
    signature: inv.signature
  };

  if (isPrimary) {
    if (!UUID_RE.test(inv.portalUserId)) {
      throw new PayloadError('Your session could not be confirmed. Reload the page and sign in again before saving.');
    }
    return { id: inv.id, portalUserId: inv.portalUserId, externalName: null, externalEmail: null, externalOrganization: null, isPrimary: true, ...details };
  }

  const name = fullName(inv);
  if (!name || !EMAIL_RE.test(inv.email.trim())) {
    throw new PayloadError(`Inventor ${index + 1} needs a name and a valid email address before the draft can be saved.`);
  }
  return {
    id: inv.id,
    portalUserId: null,
    externalName: name.slice(0, 255),
    externalEmail: inv.email.trim(),
    externalOrganization: (inv.institute.trim() || (type === 'internal' ? 'Parul University' : 'Not provided')).slice(0, 255),
    isPrimary: false,
    ...details
  };
}

const nonEmpty = (value: string): string | undefined => (value.trim() ? value.trim() : undefined);

export function buildDraftPayload(form: FormState, role: PortalFormRole): { title: string; pidcsData: Record<string, unknown> } {
  const title = form.title.trim();
  if (!title) throw new PayloadError('A title is required before the draft can be saved.');

  const priorArt = Object.entries(form.priorArt).map(([type, details]) => ({ type, details: details.trim() }));

  const pidcsData: Record<string, unknown> = {
    title,
    // Canonical PIDCS fields read elsewhere in the portal. Omitted while empty
    // so partial drafts pass the shared schema's min(1) checks.
    abstract: nonEmpty(form.objective),
    fieldOfInvention: nonEmpty(form.inventionRelatedTo),
    detailedDescription: nonEmpty(form.background),
    commercialPotential: nonEmpty(form.results),
    priorArtDetails: priorArt.map((p) => `${p.type}: ${p.details || 'No details'}`).join('\n') || 'Not provided',
    inventors: form.inventors.map((inv, i) => toInventorRecord(inv, i, role)),
    attachments: allUploadedFiles(form).map((f) => ({
      id: f.attachmentId,
      fileName: f.fileName,
      mimeType: f.mimeType,
      fileSizeBytes: f.fileSizeBytes,
      sha256Checksum: f.sha256Checksum.toLowerCase()
    })),
    // Full form content: the source of truth for rehydration.
    modeOfFiling: form.modeOfFiling,
    sourceOfInvention: form.sourceOfInvention,
    fundingAgency: form.fundingAgency.trim(),
    inventionRelatedTo: form.inventionRelatedTo,
    industrialApplication: form.industrialApplication,
    publicDisclosure: form.publicDisclosure,
    publicLinks: form.publicDisclosure === 'yes' ? form.publicLinks.map((l) => l.trim()).filter(Boolean) : [],
    objective: form.objective,
    problemAddressed: form.problemAddressed,
    researchGap: form.researchGap,
    novelty: form.novelty,
    keywords: form.keywords,
    trlLevel: form.trlLevel,
    collaboratingInstitute: form.collaboratingInstitute,
    collaboratingInstituteName: form.collaboratingInstitute === 'yes' ? form.collaboratingInstituteName.trim() : '',
    // null deletes the key under JSON Merge Patch (no collaborating institute, or the proof was removed).
    mouProof: form.collaboratingInstitute === 'yes' ? form.mouProof : null,
    background: form.background,
    results: form.results,
    // Array, not object: JSON Merge Patch replaces arrays wholesale, so a
    // removed prior-art type does not linger as a stale object key.
    priorArt,
    documents: form.documents,
    // null deletes the key under JSON Merge Patch when the prototype is removed.
    prototype: form.prototype,
    royaltyUsed: form.royaltyUsed,
    royaltyDetails: form.royaltyUsed === 'yes' ? form.royaltyDetails : ''
  };

  for (const key of Object.keys(pidcsData)) if (pidcsData[key] === undefined) delete pidcsData[key];
  return { title, pidcsData };
}

/* ------------------------------------------------------------------ */
/* Rehydration                                                         */
/* ------------------------------------------------------------------ */

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const yesNo = (v: unknown): YesNo => (v === 'yes' || v === 'no' ? v : '');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function toUploaded(v: unknown, fallbackCategory: string): UploadedFile | null {
  if (!isRecord(v)) return null;
  const attachmentId = str(v.attachmentId);
  const sha = str(v.sha256Checksum);
  if (!UUID_RE.test(attachmentId) || !SHA256_RE.test(sha)) return null; // never uploaded (legacy filename-only entry)
  return {
    attachmentId,
    fileName: str(v.fileName),
    fileSizeBytes: typeof v.fileSizeBytes === 'number' ? v.fileSizeBytes : 0,
    mimeType: str(v.mimeType),
    sha256Checksum: sha,
    category: str(v.category) || fallbackCategory,
    scanStatus: str(v.scanStatus) || 'UNKNOWN'
  };
}

function splitName(name: string): { firstName: string; middleName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', middleName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], middleName: '', lastName: '' };
  return { firstName: parts[0], middleName: parts.slice(1, -1).join(' '), lastName: parts[parts.length - 1] };
}

/** Drafts saved before the split kept one 'City, State' text; split it on the last comma. */
function hydrateCityState(raw: Record<string, unknown>): { city: string; state: string } {
  if (typeof raw.city === 'string' || typeof raw.state === 'string') return { city: str(raw.city), state: str(raw.state) };
  const legacy = str(raw.cityState).trim();
  const cut = legacy.lastIndexOf(',');
  return cut < 0 ? { city: legacy, state: '' } : { city: legacy.slice(0, cut).trim(), state: legacy.slice(cut + 1).trim() };
}

function hydrateInventor(raw: unknown): InventorForm | null {
  if (!isRecord(raw)) return null;
  const portalUserId = str(raw.portalUserId);
  const savedType = raw.inventorType ?? raw.type;
  const type: InventorType = savedType === 'internal' || savedType === 'external' ? savedType : portalUserId ? 'internal' : 'external';
  const hasNameParts = typeof raw.firstName === 'string' || typeof raw.lastName === 'string';
  const names = hasNameParts
    ? { firstName: str(raw.firstName), middleName: str(raw.middleName), lastName: str(raw.lastName) }
    : splitName(str(raw.externalName));
  return {
    id: UUID_RE.test(str(raw.id)) ? str(raw.id) : newId(),
    type,
    portalUserId,
    enrollmentNumber: str(raw.enrollmentNumber),
    ...names,
    institute: str(raw.institute) || (type === 'external' ? str(raw.externalOrganization) : ''),
    email: str(raw.email) || str(raw.externalEmail),
    mobile: str(raw.mobile),
    designation: str(raw.designation),
    address: str(raw.address),
    ...hydrateCityState(raw),
    pincode: str(raw.pincode),
    country: str(raw.country),
    nationality: str(raw.nationality),
    activeMou: yesNo(raw.activeMou),
    misId: str(raw.misId),
    department: str(raw.department),
    signature: toUploaded(raw.signature, SIGNATURE_CATEGORY)
  };
}

export interface HydrationResult {
  form: FormState;
  /** Files listed in an older snapshot that were never actually uploaded. */
  droppedFileNames: string[];
}

/** Rebuilds form state from a saved pidcsData snapshot (current or legacy shape). */
export function hydrateForm(saved: Record<string, unknown>, title: string): HydrationResult {
  const base = initialFormState();
  const droppedFileNames: string[] = [];

  const rawInventors = Array.isArray(saved.inventors) ? saved.inventors : [];
  const inventors = rawInventors.map(hydrateInventor).filter((i): i is InventorForm => i !== null);
  // Primary inventor first.
  const primaryIndex = rawInventors.findIndex((r) => isRecord(r) && r.isPrimary === true);
  if (primaryIndex > 0) inventors.unshift(...inventors.splice(primaryIndex, 1));
  if (inventors.length > 0) inventors[0].type = 'internal';

  const documents: UploadedFile[] = [];
  for (const d of Array.isArray(saved.documents) ? saved.documents : []) {
    const up = toUploaded(d, 'Supporting Document');
    if (up) documents.push(up);
    else if (isRecord(d) && str(d.fileName)) droppedFileNames.push(str(d.fileName));
  }
  const prototype = toUploaded(saved.prototype, PROTOTYPE_CATEGORY);
  if (!prototype && isRecord(saved.prototype) && str(saved.prototype.fileName)) droppedFileNames.push(str(saved.prototype.fileName));
  const mouProof = toUploaded(saved.mouProof, MOU_CATEGORY);

  let priorArt: Record<string, string> = {};
  if (Array.isArray(saved.priorArt)) {
    for (const p of saved.priorArt) if (isRecord(p) && str(p.type)) priorArt[str(p.type)] = str(p.details);
  } else if (isRecord(saved.priorArt)) {
    priorArt = Object.fromEntries(Object.entries(saved.priorArt).map(([k, v]) => [k, str(v)]));
  }

  const links = Array.isArray(saved.publicLinks) ? saved.publicLinks.map(str).filter(Boolean) : [];

  const form: FormState = {
    ...base,
    inventors: inventors.length > 0 ? inventors : base.inventors,
    title: title || str(saved.title),
    // A value from the old option list is dropped, so the filer picks one of the current three.
    modeOfFiling: (MODE_OF_FILING_OPTIONS as readonly string[]).includes(str(saved.modeOfFiling)) ? str(saved.modeOfFiling) : '',
    sourceOfInvention: str(saved.sourceOfInvention),
    fundingAgency: str(saved.fundingAgency),
    inventionRelatedTo: str(saved.inventionRelatedTo) || str(saved.fieldOfInvention),
    industrialApplication: str(saved.industrialApplication),
    publicDisclosure: yesNo(saved.publicDisclosure),
    publicLinks: links.length > 0 ? links : [''],
    objective: str(saved.objective) || str(saved.abstract),
    problemAddressed: str(saved.problemAddressed),
    researchGap: str(saved.researchGap),
    novelty: str(saved.novelty),
    keywords: str(saved.keywords),
    trlLevel: str(saved.trlLevel),
    collaboratingInstitute: yesNo(saved.collaboratingInstitute),
    collaboratingInstituteName: str(saved.collaboratingInstituteName),
    mouProof,
    background: str(saved.background) || str(saved.detailedDescription),
    results: str(saved.results) || str(saved.commercialPotential),
    priorArt,
    documents,
    prototype,
    royaltyUsed: yesNo(saved.royaltyUsed),
    royaltyDetails: str(saved.royaltyDetails)
  };
  return { form, droppedFileNames };
}

/**
 * Applies the server's attachment list (authoritative scan status) to the form.
 * Files the server reports as ABANDONED, or does not report at all, are removed.
 */
export function reconcileAttachments(form: FormState, serverAttachments: Array<{ id: string; scanStatus: string }>): FormState {
  const statusById = new Map(serverAttachments.map((a) => [a.id, a.scanStatus]));
  const sync = (f: UploadedFile | null): UploadedFile | null => {
    if (!f) return null;
    const status = statusById.get(f.attachmentId);
    if (!status || status === 'ABANDONED') return null;
    return { ...f, scanStatus: status };
  };
  return {
    ...form,
    documents: form.documents.map(sync).filter((f): f is UploadedFile => f !== null),
    prototype: sync(form.prototype),
    mouProof: sync(form.mouProof),
    inventors: form.inventors.map((inv) => ({ ...inv, signature: sync(inv.signature) }))
  };
}

/** Puts an uploaded file into the form at its intended place. */
export function applyUpload(form: FormState, target: PendingTarget, uploaded: UploadedFile): FormState {
  if (target.kind === 'document') return { ...form, documents: [...form.documents, uploaded] };
  if (target.kind === 'prototype') return { ...form, prototype: uploaded };
  if (target.kind === 'mou') return { ...form, mouProof: uploaded };
  return { ...form, inventors: form.inventors.map((inv) => (inv.id === target.inventorId ? { ...inv, signature: uploaded } : inv)) };
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export type Errors = Record<string, string>;

export function validateStep(form: FormState, step: number, pending: PendingFile[] = []): Errors {
  const e: Errors = {};
  if (step === 1) {
    form.inventors.forEach((inv, i) => {
      if (!inv.firstName.trim()) e[`inventor-${i}-firstName`] = 'First name is required';
      if (!inv.lastName.trim()) e[`inventor-${i}-lastName`] = 'Last name is required';
      if (!inv.email.trim()) e[`inventor-${i}-email`] = 'Email is required';
      else if (!EMAIL_RE.test(inv.email.trim())) e[`inventor-${i}-email`] = 'Enter a valid email address';
      const digitsOnly = inv.mobile.replace(/^\+\d{1,4}\s*/, '').replace(/\D/g, '');
      if (!digitsOnly) e[`inventor-${i}-mobile`] = 'Mobile number is required';
      else if (digitsOnly.length !== 10) e[`inventor-${i}-mobile`] = 'Mobile number must be exactly 10 digits';
      const hasSignature = inv.signature !== null || pending.some((p) => p.target.kind === 'signature' && p.target.inventorId === inv.id);
      if (!hasSignature) e[`inventor-${i}-signature`] = 'Signature upload is required';
      // Every form needs each inventor's postal address and nationality.
      if (!inv.address.trim()) e[`inventor-${i}-address`] = 'Address is required';
      if (!inv.city.trim()) e[`inventor-${i}-city`] = 'City is required';
      if (!inv.state.trim()) e[`inventor-${i}-state`] = 'State is required';
      if (!inv.pincode.trim()) e[`inventor-${i}-pincode`] = 'Pincode is required';
      else if (!/^[0-9]{6}$/.test(inv.pincode.trim())) e[`inventor-${i}-pincode`] = 'Pincode must be 6 digits';
      if (!inv.country.trim()) e[`inventor-${i}-country`] = 'Country of residence is required';
      if (!inv.nationality.trim()) e[`inventor-${i}-nationality`] = 'Nationality is required';
      // The institute drives the applicant line, so every Parul inventor must pick one from the list.
      if ((i === 0 || inv.type === 'internal') && !inv.institute.trim()) e[`inventor-${i}-institute`] = 'Select your institute';
      if (i > 0 && inv.type === 'external') {
        if (!inv.designation.trim()) e[`inventor-${i}-designation`] = 'Designation is required';
        if (!inv.institute.trim()) e[`inventor-${i}-institute`] = 'Institute is required';
        if (!inv.activeMou) e[`inventor-${i}-activeMou`] = 'Please choose Yes or No';
      }
    });
    const emails = form.inventors.map((inv) => inv.email.trim().toLowerCase()).filter(Boolean);
    if (new Set(emails).size !== emails.length) e.inventors = 'Each inventor must have a different email address';
  }
  if (step === 2) {
    if (!form.title.trim()) e.title = 'Title is required';
    else if (form.title.trim().length > 500) e.title = 'Title must be 500 characters or fewer';
    if (!(MODE_OF_FILING_OPTIONS as readonly string[]).includes(form.modeOfFiling)) e.modeOfFiling = 'Mode of filing is required';
    if (!form.sourceOfInvention) e.sourceOfInvention = 'Source is required';
    if (!form.inventionRelatedTo) e.inventionRelatedTo = 'Select Product, Process or Both';
    if (!form.industrialApplication.trim()) e.industrialApplication = 'Industrial application is required';
    if (!form.publicDisclosure) e.publicDisclosure = 'Please choose Yes or No';
    if (form.publicDisclosure === 'yes' && !form.publicLinks.some((l) => l.trim())) e.publicLinks = 'Add at least one public URL';
    if (!form.objective.trim()) e.objective = 'Objective is required';
    if (!form.problemAddressed.trim()) e.problemAddressed = 'Describe the problem this invention addresses';
    if (!form.researchGap.trim()) e.researchGap = 'Describe the research gap';
    if (!form.collaboratingInstitute) e.collaboratingInstitute = 'Please choose Yes or No';
    if (form.collaboratingInstitute === 'yes') {
      if (!form.collaboratingInstituteName.trim()) e.collaboratingInstituteName = 'Name of the collaborating institute is required';
      const hasProof = form.mouProof !== null || pending.some((p) => p.target.kind === 'mou');
      if (!hasProof) e.mouProof = 'Upload the MOU proof for the collaborating institute';
    }
    if (!form.novelty.trim()) e.novelty = 'Novelty is required';
    if (!form.keywords.trim()) e.keywords = 'Keywords are required';
    if (!form.trlLevel) e.trlLevel = 'TRL level is required';
  }
  if (step === 3) {
    if (!form.background.trim()) e.background = 'Background is required';
    if (!form.results.trim()) e.results = 'Results and advantages are required';
    if (!form.royaltyUsed) e.royaltyUsed = 'Please choose Yes or No';
    if (form.royaltyUsed === 'yes' && !form.royaltyDetails.trim()) e.royaltyDetails = 'Royalty details are required';
    const hasDocument = form.documents.length > 0 || pending.some((p) => p.target.kind === 'document');
    if (!hasDocument) e.documents = 'Upload at least one supporting document describing the invention';
  }
  return e;
}

/** Minimum needed to save a draft: a title and identifiable co-inventors. */
export function validateForDraft(form: FormState): Errors {
  const e: Errors = {};
  if (!form.title.trim()) e.title = 'A title is required to save a draft';
  form.inventors.forEach((inv, i) => {
    if (i === 0) return;
    if (!fullName(inv)) e[`inventor-${i}-firstName`] = 'Name is required to save a draft';
    if (!EMAIL_RE.test(inv.email.trim())) e[`inventor-${i}-email`] = 'A valid email is required to save a draft';
  });
  return e;
}

/** Returns the first failing step (1-4) and its errors, or null when ready to submit. */
export function validateForSubmit(form: FormState, confirmed: boolean, pending: PendingFile[] = []): { step: number; errors: Errors } | null {
  for (const step of [1, 2, 3]) {
    const errors = validateStep(form, step, pending);
    if (Object.keys(errors).length > 0) return { step, errors };
  }
  if (!confirmed) return { step: 4, errors: { confirmation: 'Please confirm that the information is accurate before submitting' } };
  return null;
}

/** Uploaded files that would block submission (anything not scanned CLEAN). */
export function uncleanFiles(form: FormState): UploadedFile[] {
  return allUploadedFiles(form).filter((f) => f.scanStatus !== 'CLEAN');
}

/* ------------------------------------------------------------------ */
/* Upload through the existing attachment pipeline                     */
/* ------------------------------------------------------------------ */

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const errorText = (data: Record<string, unknown>, fallback: string): string => str(data.detail) || str(data.message) || fallback;

/**
 * Registers the file's metadata, then uploads its bytes for checksum
 * verification and scanning (POST /attachments, POST /attachments/:id/upload).
 * Returns the server's attachment ID and scan result; never invents an ID.
 */
export async function uploadAttachment(file: File, disclosureId: string, category: string, csrf: string): Promise<UploadedFile> {
  const mimeType = resolveMimeType(file.name);
  if (!mimeType) throw new Error(`"${file.name}" is not a permitted type.`);
  const bytes = await file.arrayBuffer();
  const sha256Hash = await sha256Hex(bytes);
  const headers = (contentType: string) => ({ 'Content-Type': contentType, ...(csrf ? { 'X-CSRF-Token': csrf } : {}) });

  const reg = await fetch('/api/bff/attachments', {
    method: 'POST',
    headers: headers('application/json'),
    credentials: 'include',
    body: JSON.stringify({
      disclosureId,
      fileName: file.name,
      fileSizeBytes: file.size,
      mimeType,
      sha256Hash
    })
  });
  const regData = (await reg.json().catch(() => ({}))) as Record<string, unknown>;
  if (!reg.ok || !UUID_RE.test(str(regData.attachmentId))) throw new Error(errorText(regData, `Could not register "${file.name}".`));
  const attachmentId = str(regData.attachmentId);

  // A registered file whose bytes were not accepted (scanner down, infected, too large) would stay "pending scan"
  // on the draft, invisible in the form, and block submission. Release it so the filer can simply try again.
  const releaseRegistration = () => abandonAttachment(attachmentId, csrf).catch(() => undefined);
  let up: Response;
  try {
    up = await fetch(`/api/bff/attachments/${attachmentId}/upload`, {
      method: 'POST',
      headers: headers(mimeType),
      credentials: 'include',
      body: bytes
    });
  } catch (err) {
    await releaseRegistration();
    throw err;
  }
  const upData = (await up.json().catch(() => ({}))) as Record<string, unknown>;
  if (!up.ok) {
    await releaseRegistration();
    throw new Error(errorText(upData, `Could not upload "${file.name}".`));
  }

  return {
    attachmentId,
    fileName: file.name,
    fileSizeBytes: file.size,
    mimeType,
    sha256Checksum: sha256Hash,
    category,
    scanStatus: str(upData.scanStatus) || 'PENDING_SCAN'
  };
}

export async function abandonAttachment(attachmentId: string, csrf: string): Promise<void> {
  const res = await fetch(`/api/bff/attachments/${attachmentId}/abandon`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
    credentials: 'include',
    body: '{}'
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new Error(errorText(data, 'Could not remove the attachment.'));
  }
}
