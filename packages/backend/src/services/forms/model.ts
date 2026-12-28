/**
 * What the patent forms are generated from, and which of it is still missing.
 *
 * Nothing is invented: a value that has not been entered stays empty, the form prints a blank for it,
 * and the readiness check lists it so Legal knows what to fill in before filing.
 */

export const FORM_NUMBERS = [1, 2, 3, 5, 9, 18, 26] as const;
export type FormNumber = (typeof FORM_NUMBERS)[number];

export const FORM_TITLES: Record<FormNumber, string> = {
  1: 'Application for grant of patent',
  2: 'Complete specification',
  3: 'Statement and undertaking under section 8',
  5: 'Declaration as to inventorship',
  9: 'Request for publication',
  18: 'Request for examination of application for patent',
  26: 'Form of authorisation of a patent agent'
};

/** Printed on every form for a university applicant (owner decision). */
export const APPLICANT_NATIONALITY = 'INDIAN UNIVERSITY';

export interface FormInventorInput {
  isPrimary: boolean;
  inventorType: string | null;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  externalName: string | null;
  institute: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string | null;
  nationality: string | null;
  /** The signature the inventor uploaded: a clean PNG/JPEG of this disclosure (set by the database). */
  signatureAttachmentId?: string | null;
  signatureSha256?: string | null;
  /** The signature bytes, read from private storage by the controller after the checksum matched. */
  signatureImage?: { mimeType: string; dataBase64: string } | null;
}

export interface Form2DrawingInput {
  id: string;
  figureLabel: string;
  fileName: string;
  mimeType: string;
  displayOrder: number;
  dataBase64: string;
}

export interface Form2Data {
  canEdit?: boolean;
  title: string | null;
  technicalField: string | null;
  background: string | null;
  summary: string | null;
  briefDescriptionOfDrawings: string | null;
  detailedDescription: string | null;
  claims: string | null;
  abstract: string | null;
  updatedAt?: string | null;
  drawings: Form2DrawingInput[];
}

export interface FormApplicantInput {
  name: string | null;
  nationality: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string | null;
}

export interface Form26Data {
  stampPaper?: { fileName: string; mimeType: string; dataBase64: string } | null;
  puSignatoryName?: string | null;
  puSignature?: { fileName: string; mimeType: string; dataBase64: string } | null;
  applicantSignatures?: Record<string, { fileName: string; mimeType: string; dataBase64: string }>;
  updatedAt?: string | null;
}

export interface CaseFormData {
  patentApplicationId: string;
  trackingNumber: string | null;
  currentStage: string;
  title: string | null;
  modeOfFiling: string | null;
  applicationNumber: string | null;
  filingDate: string | null;
  inventors: FormInventorInput[];
  applicants?: FormApplicantInput[] | null;
  applicantInstitute: { name: string; addressLine: string | null; city: string | null; state: string | null; pincode: string | null; country: string | null } | null;
  applicantInstituteName: string | null;
  agent: { fullName: string | null; registrationNumber: string | null; mobile: string | null; email: string | null; addressForService: string | null };
  signature: { mimeType: string; dataBase64: string } | null;
  form2?: Form2Data | null;
  form26?: Form26Data | null;
}

export interface Party {
  name: string;
  nationality: string;
  country: string;
  /** The street address as entered; `address` is the full one-line form with city, state and pincode. */
  street: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
}

const t = (v: string | null | undefined): string => (v ?? '').trim();
const up = (v: string | null | undefined): string => t(v).toUpperCase();

/** "Parul Institute of Pharmacy (PIP)" -> "Parul Institute of Pharmacy" (the samples omit the abbreviation). */
export function formalInstituteName(name: string): string {
  return name.replace(/\s*\([^()]*\)\s*$/, '').trim();
}

export function applicantName(data: CaseFormData): string {
  const inst = t(data.applicantInstitute?.name ?? data.applicantInstituteName);
  if (!inst) return '';
  const formal = formalInstituteName(inst);
  // An entry that already names the university is printed as it is.
  if (/^parul university\b/i.test(formal)) return formal.toUpperCase();
  return `PARUL UNIVERSITY (${formal.toUpperCase()})`;
}

export function applicantParty(data: CaseFormData): Party {
  const i = data.applicantInstitute;
  return {
    name: applicantName(data),
    nationality: APPLICANT_NATIONALITY,
    country: up(i?.country),
    street: up(i?.addressLine),
    address: [up(i?.addressLine), up(i?.city), up(i?.state), t(i?.pincode), up(i?.country)].filter(Boolean).join(', '),
    city: up(i?.city),
    state: up(i?.state),
    pincode: t(i?.pincode)
  };
}

export function applicantParties(data: CaseFormData): Party[] {
  if (!data.applicants || data.applicants.length === 0) {
    return [applicantParty(data)];
  }
  return data.applicants.map((a) => ({
    name: up(a.name),
    nationality: up(a.nationality),
    country: up(a.country),
    street: up(a.address),
    address: [up(a.address), up(a.city), up(a.state), t(a.pincode), up(a.country)].filter(Boolean).join(', '),
    city: up(a.city),
    state: up(a.state),
    pincode: t(a.pincode)
  }));
}

export function inventorName(inv: FormInventorInput): string {
  const parts = [inv.firstName, inv.middleName, inv.lastName].map(t).filter(Boolean);
  return (parts.length ? parts.join(' ') : t(inv.externalName)).toUpperCase();
}

export function inventorParty(inv: FormInventorInput): Party {
  return {
    name: inventorName(inv),
    nationality: up(inv.nationality),
    country: up(inv.country),
    street: up(inv.address),
    address: [up(inv.address), up(inv.city), up(inv.state), t(inv.pincode)].filter(Boolean).join(', '),
    city: up(inv.city),
    state: up(inv.state),
    pincode: t(inv.pincode)
  };
}

export function inventorParties(data: CaseFormData): Party[] {
  return data.inventors.map(inventorParty);
}

export interface FormReadiness {
  form: FormNumber;
  title: string;
  /** Data that is absent: the form prints a blank where it belongs. */
  missing: string[];
  /** Always filled in by hand (ticks and counts the portal does not hold). */
  manual: string[];
}

const ORDINAL_FIELDS: Array<[keyof Party, string]> = [
  ['name', 'name'], ['nationality', 'nationality'], ['country', 'country of residence'],
  ['street', 'address'], ['city', 'city'], ['state', 'state'], ['pincode', 'pincode']
];

function applicantMissing(data: CaseFormData): string[] {
  if (data.applicants && data.applicants.length > 0) {
    const out: string[] = [];
    data.applicants.forEach((a, n) => {
      const label = data.applicants!.length > 1 ? `Applicant ${n + 1}` : 'Applicant';
      const prefix = `${label}${t(a.name) ? ` (${t(a.name).toUpperCase()})` : ''}`;
      if (!t(a.name)) out.push(`${prefix}: name`);
      if (!t(a.nationality)) out.push(`${prefix}: nationality`);
      if (!t(a.country)) out.push(`${prefix}: country of residence`);
      if (!t(a.address)) out.push(`${prefix}: address`);
      if (!t(a.city)) out.push(`${prefix}: city`);
      if (!t(a.state)) out.push(`${prefix}: state`);
      if (!t(a.pincode)) out.push(`${prefix}: pincode`);
    });
    return out;
  }

  const out: string[] = [];
  if (!t(data.applicantInstituteName)) {
    out.push('Applicant: the primary inventor has not chosen an institute');
    return out;
  }
  if (!data.applicantInstitute) {
    out.push(`Applicant: "${data.applicantInstituteName}" is not in the Institutes list`);
    return out;
  }
  const i = data.applicantInstitute;
  if (!t(i.addressLine)) out.push(`Applicant address: the institute "${i.name}" has no address (Administrator, Institutes page)`);
  if (!t(i.city)) out.push(`Applicant city: the institute "${i.name}" has no city`);
  if (!t(i.state)) out.push(`Applicant state: the institute "${i.name}" has no state`);
  if (!t(i.pincode)) out.push(`Applicant pincode: the institute "${i.name}" has no pincode`);
  return out;
}

function inventorsMissing(data: CaseFormData, fields: Array<keyof Party>): string[] {
  const out: string[] = [];
  if (data.inventors.length === 0) out.push('Inventors: none recorded');
  data.inventors.forEach((inv, n) => {
    const p = inventorParty(inv);
    const label = `Inventor ${n + 1}${p.name ? ` (${p.name})` : ''}`;
    for (const [key, text] of ORDINAL_FIELDS) {
      if (fields.includes(key) && !p[key]) out.push(`${label}: ${text}`);
    }
  });
  return out;
}

function agentMissing(data: CaseFormData, needs: { number?: boolean; mobile?: boolean; email?: boolean; address?: boolean; signature?: boolean }): string[] {
  const a = data.agent;
  const out: string[] = [];
  if (!t(a.fullName)) out.push('Patent agent: name (Administrator, Patent Agent page)');
  if (needs.number && !t(a.registrationNumber)) out.push('Patent agent: IN/PA number');
  if (needs.mobile && !t(a.mobile)) out.push('Patent agent: mobile number');
  if (needs.email && !t(a.email)) out.push('Patent agent: email');
  if (needs.address && !t(a.addressForService)) out.push('Patent agent: address for service in India');
  if (needs.signature !== false && !data.signature) out.push('Patent agent: signature image');
  return out;
}

/** Inventors whose signature image will not be printed in section 12(i), so they sign it by hand. */
function unsignedInventors(data: CaseFormData): string[] {
  const out = data.inventors
    .map((inv, n) => ({ inv, n }))
    .filter(({ inv }) => !inv.signatureAttachmentId)
    .map(({ inv, n }) => `Section 12(i): Inventor ${n + 1}${inventorName(inv) ? ` (${inventorName(inv)})` : ''} signs by hand (no PNG or JPG signature uploaded)`);
  return out.length ? out : [];
}

function filingMissing(data: CaseFormData): string[] {
  const out: string[] = [];
  if (!t(data.applicationNumber)) out.push('Application number (record it in the case filing details)');
  if (!t(data.filingDate)) out.push('Filing date (record it in the case filing details)');
  return out;
}

function form2Missing(data: CaseFormData): string[] {
  const f2 = data.form2;
  const out: string[] = [];
  if (!t(f2?.title ?? data.title)) out.push('Form 2: Title of the invention');
  if (!t(f2?.technicalField)) out.push('Form 2: Technical Field');
  if (!t(f2?.background)) out.push('Form 2: Background');
  if (!t(f2?.summary)) out.push('Form 2: Summary');
  if ((f2?.drawings?.length ?? 0) > 0 && !t(f2?.briefDescriptionOfDrawings)) {
    out.push('Form 2: Brief Description of the Drawings');
  }
  if (!t(f2?.detailedDescription)) out.push('Form 2: Detailed Description');
  if (!t(f2?.claims)) out.push('Form 2: Claims');
  if (!t(f2?.abstract)) out.push('Form 2: Abstract');
  return out;
}

export function checkForm(form: FormNumber, data: CaseFormData): FormReadiness {
  const title = FORM_TITLES[form];
  const base = (missing: string[], manual: string[]): FormReadiness => ({ form, title, missing, manual });
  const titleMissing = t(data.title) ? [] : ['Title of the invention'];
  switch (form) {
    case 1:
      return base(
        [
          ...applicantMissing(data),
          ...inventorsMissing(data, ['name', 'nationality', 'country', 'street', 'city', 'state', 'pincode']),
          ...titleMissing,
          ...agentMissing(data, { number: true, mobile: true, email: true, address: true })
        ],
        ['Section 12(iii): tick the declarations that apply', 'Section 13: page counts, drawings and fee', ...unsignedInventors(data)]
      );
    case 2:
      return base(
        [...applicantMissing(data), ...form2Missing(data), ...agentMissing(data, { number: true })],
        []
      );
    case 3:
      return base(
        [...applicantMissing(data), ...agentMissing(data, {})],
        ['Section 2: details of corresponding foreign applications, if any', 'Section 3: the assignee, if the rights were assigned']
      );
    case 5:
      return base(
        [...applicantMissing(data), ...inventorsMissing(data, ['name', 'nationality', 'street']), ...agentMissing(data, {})],
        ['Section 4: signed by additional inventors not named in the application form, if any']
      );
    case 9:
      return base([...applicantMissing(data), ...filingMissing(data), ...agentMissing(data, {})], []);
    case 18:
      return base(
        [...applicantMissing(data), ...filingMissing(data), ...titleMissing, ...agentMissing(data, { address: true, mobile: true, email: true })],
        ['Strike out the alternative statements that do not apply (express request, request by another person)']
      );
    case 26: {
      const f26 = data.form26;
      const f26Missing: string[] = [];
      if (!f26?.stampPaper?.dataBase64) f26Missing.push('Stamp paper image (Form 26)');
      const applicants = applicantParties(data);
      const isPu = applicants.some((a) => a.name.toLowerCase().includes('parul university'));
      if (isPu && !f26?.puSignature?.dataBase64) f26Missing.push('Parul University signatory signature (Geetika Madan)');
      return base(
        [...applicantMissing(data), ...agentMissing(data, { number: true, address: true }), ...f26Missing],
        []
      );
    }
  }
}

export const isFormNumber = (n: number): n is FormNumber => (FORM_NUMBERS as readonly number[]).includes(n);
