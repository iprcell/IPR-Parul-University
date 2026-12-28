import { describe, it, expect, beforeEach, vi } from 'vitest';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import request from 'supertest';
import type { Pool } from 'pg';
import { InMemoryNonceStore, InMemoryQuarantineStorage } from '@ipr/shared';
import { createApp } from '../src/app.js';
import { buildFormDocx, formFileName } from '../src/services/forms/builders.js';
import {
  applicantName, checkForm, formalInstituteName, FORM_NUMBERS, type CaseFormData
} from '../src/services/forms/model.js';
import { signedHeaders, testEnv } from './helpers/bff.js';

// A 1x1 PNG
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const inventor = (over: Record<string, unknown> = {}) => ({
  isPrimary: false, inventorType: 'internal', firstName: 'Asha', middleName: null, lastName: 'Shah', externalName: null,
  institute: 'Test Institute of Pharmacy (TIP)', address: '5 Test Street', city: 'Vadodara', state: 'Gujarat', pincode: '391760',
  country: 'India', nationality: 'Indian', ...over
});

const full = (): CaseFormData => ({
  patentApplicationId: 'b1111111-1111-4111-8111-111111111111',
  trackingNumber: 'IPR-202612001-T1T',
  currentStage: 'FILING',
  title: 'Smart Irrigation Controller',
  modeOfFiling: 'Provisional Patent',
  applicationNumber: '202626000001',
  filingDate: '2026-11-30',
  inventors: [inventor({ isPrimary: true, firstName: 'Rahul', middleName: 'K', lastName: 'Patel' }), inventor()] as never,
  applicantInstitute: { name: 'Test Institute of Pharmacy (TIP)', addressLine: 'Test Institute, Test University Campus', city: 'Vadodara', state: 'Gujarat', pincode: '391760', country: 'India' },
  applicantInstituteName: 'Test Institute of Pharmacy (TIP)',
  agent: { fullName: 'Test Agent', registrationNumber: 'IN/PA-0000', mobile: '9876543210', email: 'agent@example.org', addressForService: '1 Agent Road, Test City' },
  signature: { mimeType: 'image/png', dataBase64: PNG_B64 },
  form2: {
    canEdit: true,
    title: 'Smart Irrigation Controller',
    technicalField: 'Automated irrigation systems.',
    background: 'Manual irrigation wastes water.',
    summary: 'Sensor-controlled irrigation.',
    briefDescriptionOfDrawings: 'FIG. 1 is a block diagram.',
    detailedDescription: '[0001] Controller reads soil moisture.',
    claims: '[CLAIM-1] An irrigation system.',
    abstract: 'Smart irrigation controller.',
    drawings: []
  },
  form26: {
    stampPaper: { fileName: 'stamp.png', mimeType: 'image/png', dataBase64: Buffer.from('stamp').toString('base64') },
    puSignatoryName: 'Geetika Madan',
    puSignature: { fileName: 'pu.png', mimeType: 'image/png', dataBase64: Buffer.from('pu').toString('base64') }
  }
});

async function textOf(buf: Buffer): Promise<{ text: string; zip: JSZip }> {
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file('word/document.xml')!.async('string');
  // Paragraph and cell boundaries become newlines so labels and values stay readable.
  const text = xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return { text, zip };
}

/** How many pictures the document places (identical image files are stored once, so count the placements). */
async function drawings(zip: JSZip): Promise<number> {
  const xml = await zip.file('word/document.xml')!.async('string');
  return (xml.match(/<w:drawing>/g) ?? []).length;
}

const NOW = new Date('2026-12-02T08:00:00Z');

describe('Form generation (Phase 8b)', () => {
  describe('applicant line', () => {
    it('is PARUL UNIVERSITY (institute name without its trailing abbreviation)', () => {
      expect(applicantName(full())).toBe('PARUL UNIVERSITY (TEST INSTITUTE OF PHARMACY)');
      expect(formalInstituteName('Parul Institute of Engineering & Technology (PIET)')).toBe('Parul Institute of Engineering & Technology');
      expect(formalInstituteName('Parul Institute of Engineering & Technology - Diploma')).toBe('Parul Institute of Engineering & Technology - Diploma');
    });

    it('does not double the university name for an entry that already names it', () => {
      const d = full();
      d.applicantInstitute = { ...d.applicantInstitute!, name: 'Parul University - GOA' };
      expect(applicantName(d)).toBe('PARUL UNIVERSITY - GOA');
    });

    it('is empty when no institute was chosen', () => {
      const d = full();
      d.applicantInstitute = null;
      d.applicantInstituteName = null;
      expect(applicantName(d)).toBe('');
    });
  });

  describe('every form', () => {
    it.each(FORM_NUMBERS)('Form %i is a valid Word file carrying the applicant, nationality and date', async (n) => {
      const buf = await buildFormDocx(n, full(), NOW);
      expect(buf.subarray(0, 2).toString()).toBe('PK');
      const { text } = await textOf(buf);
      expect(text).toContain(`FORM ${n}`);
      expect(text).toContain('PARUL UNIVERSITY (TEST INSTITUTE OF PHARMACY)');
      expect(text).toContain('INDIAN UNIVERSITY');
      expect(text).toContain('Test Institute, Test University Campus'.toUpperCase());
      if (n === 2) {
        expect(text).toContain('Dated this 2nd day of December 2026.');
      } else {
        expect(text).toContain('Dated 2nd day of December, 2026.');
        if (n !== 5) expect(text).toContain('Test Agent');
      }
    });

    it.each(FORM_NUMBERS)('Form %i embeds the agent signature image', async (n) => {
      const { zip } = await textOf(await buildFormDocx(n, full(), NOW));
      const media = Object.keys(zip.files).filter((f) => f.startsWith('word/media/'));
      expect(media.length).toBe(1);
    });

    it('Form 1 also prints each inventor signature in section 12(i), and no other form does', async () => {
      const d = full();
      d.inventors.forEach((inv) => { inv.signatureAttachmentId = 'c1111111-1111-4111-8111-111111111111'; inv.signatureImage = { mimeType: 'image/png', dataBase64: PNG_B64 }; });
      const media = async (n: 1 | 3 | 5 | 9 | 18) => drawings((await textOf(await buildFormDocx(n, d, NOW))).zip);
      expect(await media(1)).toBe(3); // the agent plus two inventors
      for (const n of [3, 5, 9, 18] as const) expect(await media(n), `form ${n}`).toBe(1);
    });

    it('Form 1 leaves the inventor signing space empty when no signature image is available', async () => {
      expect(await drawings((await textOf(await buildFormDocx(1, full(), NOW))).zip)).toBe(1);
    });

    it.each(FORM_NUMBERS)('Form %i has no image and leaves the signing space when there is no signature', async (n) => {
      const d = full();
      d.signature = null;
      const { zip, text } = await textOf(await buildFormDocx(n, d, NOW));
      expect(Object.keys(zip.files).some((f) => f.startsWith('word/media/'))).toBe(false);
      expect(text).toMatch(/SIGN|Sign/);
    });
  });

  describe('Form 1', () => {
    it('lists the applicant and every inventor with address, city, state, pincode, country and nationality', async () => {
      const { text } = await textOf(await buildFormDocx(1, full(), NOW));
      expect(text).toContain('RAHUL K PATEL');
      expect(text).toContain('ASHA SHAH');
      expect(text).toContain('5 TEST STREET');
      expect(text).toContain('City\nVADODARA');
      expect(text).toContain('Pin Code\n391760');
      expect(text).toContain('INDIAN');
      expect(text).toContain('“SMART IRRIGATION CONTROLLER”');
      expect(text).toContain('IN/PA-0000');
      expect(text).toContain('agent@example.org');
      expect(text).toContain('1 Agent Road, Test City');
    });

    it('ticks only what the portal knows: Ordinary, Others, inventors differ from applicant, Forms 3 and 5 attached', async () => {
      const { text } = await textOf(await buildFormDocx(1, full(), NOW));
      expect(text).toContain('Ordinary ( ✔ )');
      expect(text).toContain('Convention (   )');
      expect(text).toContain('Others ( ✔ )');
      expect(text).toContain('Natural Person (   )');
      expect(text).toContain('No ( ✔ )');
      expect(text).toContain('Yes (   )');
      expect(text).toContain('☑ Statement and Undertaking on Form 3');
      expect(text).toContain('☑ Declaration of inventorship on Form 5');
      // The legal declarations are left for Legal to tick.
      expect(text).toContain('☐ I am/We are in possession of the above-mentioned invention.');
      expect(text).not.toContain('☑ I am/We are in possession');
    });

    it('leaves office-use fields, fee and page counts blank', async () => {
      const { text } = await textOf(await buildFormDocx(1, full(), NOW));
      expect(text).toContain('Application No.:');
      expect(text).toContain('Total fee Rs. 1600/-');
      expect(text).toContain('No. of pages.');
    });

    it('prints a blank, not a made-up value, for anything missing', async () => {
      const d = full();
      d.inventors = [inventor({ isPrimary: true, address: null, pincode: null, country: null, nationality: null })] as never;
      d.title = null;
      d.agent = { fullName: null, registrationNumber: null, mobile: null, email: null, addressForService: null };
      const { text } = await textOf(await buildFormDocx(1, d, NOW));
      expect(text).toContain('Pin Code\n');
      expect(text).toContain('5. TITLE OF THE INVENTION: “____________________”');
      expect(text).not.toMatch(/INDIA\b.*Country of Residence/);
    });
  });

  describe('Forms 9 and 18 use the recorded filing details', () => {
    it('Form 9 prints the application number and filing date', async () => {
      const { text } = await textOf(await buildFormDocx(9, full(), NOW));
      expect(text).toContain('Patent Application No. 202626000001 dated 30.11.2026 under section 11-A (2) of the Act.');
    });

    it('Form 18 prints the application number, filing date and title', async () => {
      const { text } = await textOf(await buildFormDocx(18, full(), NOW));
      expect(text).toContain('for Patent No. 202626000001, filed on 30.11.2026 for the invention titled “SMART IRRIGATION CONTROLLER”');
      expect(text).toContain('Mobile No.: 9876543210');
      expect(text).toContain('Email: - agent@example.org');
    });

    it('both leave a line to fill when the filing details are not recorded', async () => {
      const d = full();
      d.applicationNumber = null;
      d.filingDate = null;
      expect((await textOf(await buildFormDocx(9, d, NOW))).text).toContain('Patent Application No. __________________ dated _______________');
      expect((await textOf(await buildFormDocx(18, d, NOW))).text).toContain('for Patent No. __________, filed on ________________');
    });
  });

  describe('Form 5', () => {
    it('lists each inventor with name, nationality and address, primary first', async () => {
      const { text } = await textOf(await buildFormDocx(5, full(), NOW));
      expect(text.indexOf('RAHUL K PATEL')).toBeGreaterThan(-1);
      expect(text.indexOf('RAHUL K PATEL')).toBeLessThan(text.indexOf('ASHA SHAH'));
      expect(text).toContain('5 TEST STREET, VADODARA, GUJARAT, 391760');
    });
  });

  describe('readiness', () => {
    it('reports nothing missing for a fully entered case', () => {
      for (const n of FORM_NUMBERS) expect(checkForm(n, full()).missing, `form ${n}`).toEqual([]);
    });

    it('tells Legal which inventors still sign Form 1 by hand', () => {
      const d = full();
      d.inventors[0].signatureAttachmentId = 'c1111111-1111-4111-8111-111111111111';
      const manual = checkForm(1, d).manual.join(' | ');
      expect(manual).toContain('Inventor 2');
      expect(manual).not.toContain('Inventor 1 ');
      d.inventors[1].signatureAttachmentId = 'c2222222-2222-4222-8222-222222222222';
      expect(checkForm(1, d).manual.join(' ')).not.toContain('signs by hand');
    });

    it('always lists the things only Legal can decide', () => {
      expect(checkForm(1, full()).manual.join(' ')).toContain('declarations');
      expect(checkForm(3, full()).manual.join(' ')).toContain('foreign applications');
    });

    it('says which institute is missing, and which part of its address', () => {
      const none = full();
      none.applicantInstitute = null;
      none.applicantInstituteName = null;
      expect(checkForm(9, none).missing[0]).toMatch(/has not chosen an institute/);

      const unknown = full();
      unknown.applicantInstitute = null;
      expect(checkForm(9, unknown).missing[0]).toMatch(/not in the Institutes list/);

      const noAddr = full();
      noAddr.applicantInstitute = { ...noAddr.applicantInstitute!, addressLine: null, pincode: null };
      const m = checkForm(5, noAddr).missing.join('\n');
      expect(m).toMatch(/has no address/);
      expect(m).toMatch(/has no pincode/);
    });

    it('names the inventor and the field that is missing', () => {
      const d = full();
      d.inventors = [inventor({ isPrimary: true }), inventor({ address: '', country: null })] as never;
      const m = checkForm(1, d).missing;
      expect(m).toContain('Inventor 2 (ASHA SHAH): address');
      expect(m).toContain('Inventor 2 (ASHA SHAH): country of residence');
      expect(m.some((x) => x.startsWith('Inventor 1'))).toBe(false);
    });

    it('asks for the filing details only on the forms that print them', () => {
      const d = full();
      d.applicationNumber = null;
      d.filingDate = null;
      expect(checkForm(9, d).missing.join(' ')).toContain('Application number');
      expect(checkForm(18, d).missing.join(' ')).toContain('Filing date');
      expect(checkForm(1, d).missing.join(' ')).not.toContain('Application number');
    });

    it('asks for the agent details and signature', () => {
      const d = full();
      d.agent = { fullName: null, registrationNumber: null, mobile: null, email: null, addressForService: null };
      d.signature = null;
      const m = checkForm(1, d).missing.join('\n');
      for (const piece of ['name', 'IN/PA number', 'mobile number', 'email', 'address for service', 'signature image']) expect(m).toContain(piece);
    });
  });

  it('names the file after the tracking number', () => {
    expect(formFileName(5, full())).toBe('Form-05_IPR-202612001-T1T.docx');
    expect(formFileName(18, { ...full(), trackingNumber: null })).toBe('Form-18_case.docx');
  });
});

describe('Forms API', () => {
  const legal = '55555555-5555-4555-8555-555555555555';
  const student = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
  const patentId = 'b1111111-1111-4111-8111-111111111111';
  let mockPool: { query: ReturnType<typeof vi.fn> };
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    mockPool = { query: vi.fn() };
    app = createApp(testEnv(), { dbPool: mockPool as unknown as Pool, nonceStore: new InMemoryNonceStore(3600), quarantineStorage: new InMemoryQuarantineStorage() });
  });
  const get = (path: string, actorId = legal, roles = ['Legal']) =>
    request(app).get(path).set(signedHeaders({ path, scope: 'OP_GENERATE_FORMS', actorId, roles }));

  it('lists what each form still lacks, without writing an audit entry', async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [{ result: { ...full(), signature: null } }] });
    const res = await get(`/api/v1/patents/${patentId}/forms`);
    expect(res.status).toBe(200);
    expect(res.body.forms.map((f: { form: number }) => f.form)).toEqual([1, 2, 3, 5, 9, 18, 26]);
    expect(res.body.forms[0].missing).toContain('Patent agent: signature image');
    expect(res.body.case.trackingNumber).toBe('IPR-202612001-T1T');
    expect(mockPool.query.mock.calls[0][1][2]).toBeNull();
  });

  it('downloads a Word file and records the generation', async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [{ result: full() }] });
    const res = await get(`/api/v1/patents/${patentId}/forms/9/download`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('wordprocessingml.document');
    expect(res.headers['content-disposition']).toContain('Form-09_IPR-202612001-T1T.docx');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Buffer.from(res.body).subarray(0, 2).toString()).toBe('PK');
    expect(mockPool.query.mock.calls[0][1][2]).toEqual(['Form 9']);
  });

  describe('inventor signatures in Form 1', () => {
    const sigId = 'c1111111-1111-4111-8111-111111111111';
    const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
    const png = Buffer.from(PNG_B64, 'base64');
    const download = (storage: InMemoryQuarantineStorage, hash: string) => {
      const application = createApp(testEnv(), { dbPool: mockPool as unknown as Pool, nonceStore: new InMemoryNonceStore(3600), quarantineStorage: storage });
      const d = full();
      d.inventors[0].signatureAttachmentId = sigId;
      d.inventors[0].signatureSha256 = hash;
      mockPool.query.mockResolvedValueOnce({ rows: [{ result: d }] });
      const path = `/api/v1/patents/${patentId}/forms/1/download`;
      return request(application).get(path).set(signedHeaders({ path, scope: 'OP_GENERATE_FORMS', actorId: legal, roles: ['Legal'] })).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    };
    const approved = async () => {
      const storage = new InMemoryQuarantineStorage();
      const meta = await storage.putQuarantineObject(sigId, png, 'sig.png', 'image/png');
      await storage.updateScanStatus(sigId, 'SCAN_CLEAN', meta.sha256Checksum);
      await storage.promoteObject(sigId, 2, meta.sha256Checksum);
      return storage;
    };
    const mediaCount = async (body: Buffer) => drawings(await JSZip.loadAsync(body));

    it('reads the stored signature and prints it', async () => {
      const res = await download(await approved(), sha(png));
      expect(res.status).toBe(200);
      expect(await mediaCount(Buffer.from(res.body))).toBe(2); // the agent and the inventor
    });

    it('leaves it out when the stored file does not match the checksum on record', async () => {
      const res = await download(await approved(), sha(Buffer.from('something else')));
      expect(res.status).toBe(200);
      expect(await mediaCount(Buffer.from(res.body))).toBe(1);
    });

    it('leaves it out when the file is not in storage', async () => {
      const res = await download(new InMemoryQuarantineStorage(), sha(png));
      expect(res.status).toBe(200);
      expect(await mediaCount(Buffer.from(res.body))).toBe(1);
    });
  });

  it('refuses a form number that is not offered, before touching the database', async () => {
    const res = await get(`/api/v1/patents/${patentId}/forms/4/download`);
    expect(res.status).toBe(404);
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it('maps a database refusal to 403', async () => {
    mockPool.query.mockRejectedValueOnce(Object.assign(new Error('FORBIDDEN: Not permitted to prepare forms for this case'), { code: '42501' }));
    expect((await get(`/api/v1/patents/${patentId}/forms`)).status).toBe(403);
  });

  it('is closed to inventors at the scope check', async () => {
    const res = await get(`/api/v1/patents/${patentId}/forms`, student, ['Student']);
    expect(res.status).toBe(403);
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it('rejects a malformed case id', async () => {
    expect((await get('/api/v1/patents/not-a-uuid/forms')).status).toBe(400);
  });

  describe('Form 2 (Complete Specification)', () => {
    const withForm2 = (): CaseFormData => ({
      ...full(),
      form2: {
        canEdit: true,
        title: 'Smart Irrigation Controller',
        technicalField: 'The present disclosure relates to automated irrigation.',
        background: 'Manual irrigation wastes water.',
        summary: 'A sensor-controlled irrigation system.',
        briefDescriptionOfDrawings: 'FIG. 1 is a block diagram.',
        detailedDescription: '[0001] The controller reads soil moisture.',
        claims: '[CLAIM-1] An irrigation system comprising:\nI. a soil moisture sensor;\nII. a controller.\n\n[CLAIM-2] The system of claim 1, further comprising a valve.',
        abstract: 'A smart irrigation controller with soil moisture sensing.',
        drawings: [
          { id: 'd1111111-1111-4111-8111-111111111111', figureLabel: 'Figure 1', fileName: 'fig1.png', mimeType: 'image/png', displayOrder: 1, dataBase64: PNG_B64 },
          { id: 'd2222222-2222-4222-8222-222222222222', figureLabel: 'Figure 2', fileName: 'fig2.png', mimeType: 'image/png', displayOrder: 2, dataBase64: PNG_B64 }
        ]
      }
    });

    it('prints all Form 2 sections, claims with subpoints, Abstract page, numbered drawing sheets, and line numbers only on spec body', async () => {
      const buf = await buildFormDocx(2, withForm2(), NOW);
      const { text, zip } = await textOf(buf);
      expect(text).toContain('FORM 2');
      expect(text).toContain('COMPLETE SPECIFICATION');
      expect(text).toContain('TECHNICAL FIELD');
      expect(text).toContain('BACKGROUND');
      expect(text).toContain('SUMMARY');
      expect(text).toContain('BRIEF DESCRIPTION OF THE DRAWINGS');
      expect(text).toContain('DETAILED DESCRIPTION');
      expect(text).toContain('CLAIMS:');
      expect(text).toContain('[CLAIM-1]');
      expect(text).toContain('[CLAIM-2]');
      expect(text).toContain('I.');
      expect(text).toContain('II.');
      expect(text).toContain('ABSTRACT');
      expect(text).toContain('SHEET NO.      : 01');
      expect(text).toContain('SHEET NO.      : 02');
      expect(text).toContain('NO. OF SHEETS  : 02');
      expect(text).toContain('Figure 1');
      expect(text).toContain('Figure 2');
      expect(text).toContain('DATE AND SIGNATURES');
      expect(text).toContain('Dated this 2nd day of December 2026.');
      expect(text).not.toContain('Name: -');
      expect(text).not.toContain("Applicant's Agent");
      expect(await drawings(zip)).toBe(5); // 3 agent signatures (claims + 2 sheets) + 2 drawing images
      const docXml = await zip.file('word/document.xml')!.async('string');
      const lnMatches = docXml.match(/<w:lnNumType[^>]*>/g) ?? [];
      expect(lnMatches).toHaveLength(1);
      expect(lnMatches[0]).toContain('w:countBy="5"');
      expect(lnMatches[0]).toContain('w:start="1"');
      expect(lnMatches[0]).toContain('w:restart="newPage"');
      const footerXml = await zip.file('word/footer1.xml')?.async('string');
      expect(footerXml).toContain('PAGE');
      expect(footerXml).toContain('NUMPAGES');
    });

    it('reports missing Form 2 sections in readiness check', () => {
      const emptyF2 = full();
      emptyF2.form2 = null;
      const r = checkForm(2, emptyF2);
      expect(r.missing.some((m) => m.includes('Form 2: Technical Field'))).toBe(true);
      expect(r.missing.some((m) => m.includes('Form 2: Claims'))).toBe(true);
      expect(checkForm(2, withForm2()).missing).toEqual([]);
    });
  });

  describe('multiple applicants (SSIP / Personal)', () => {
    const multi = (): CaseFormData => ({
      ...full(),
      applicants: [
        { name: 'PARUL UNIVERSITY (TEST INSTITUTE)', nationality: 'INDIAN UNIVERSITY', address: '1 Campus Rd', city: 'Vadodara', state: 'Gujarat', pincode: '391760', country: 'India' },
        { name: 'RAHUL K PATEL', nationality: 'Indian', address: '22 Park St', city: 'Vadodara', state: 'Gujarat', pincode: '390009', country: 'India' }
      ]
    });

    it.each(FORM_NUMBERS)('Form %i prints all custom applicants', async (n) => {
      const { text } = await textOf(await buildFormDocx(n, multi(), NOW));
      expect(text).toContain('PARUL UNIVERSITY (TEST INSTITUTE)');
      expect(text).toContain('RAHUL K PATEL');
    });
  });
});
