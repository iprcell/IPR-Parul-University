import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import type { IQuarantineStorageAdapter } from '@ipr/shared';
import type { AntivirusScannerService } from '../services/scanner.service.js';
import { AppError } from '../middleware/error-handler.middleware.js';
import { mapGatewayError } from '../utils/gateway-errors.util.js';
import { buildFormDocx, buildForm26Pdf, formFileName, readinessForAll } from '../services/forms/builders.js';
import { FORM_NUMBERS, isFormNumber, applicantParties, type CaseFormData } from '../services/forms/model.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function context(dbPool: Pool | undefined, req: Request): { pool: Pool; patentId: string } {
  if (!dbPool) {
    throw new AppError({ statusCode: 503, code: 'DATABASE_UNAVAILABLE', title: 'Database Unavailable', detail: 'Database connection pool is not configured.' });
  }
  if (!req.assertion) {
    throw new AppError({ statusCode: 401, code: 'BFF_ASSERTION_MISSING', title: 'Missing Request Assertion', detail: 'Verified request assertion is required.' });
  }
  const id = req.params.id;
  if (!id || !UUID_REGEX.test(id)) {
    throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Patent identifier must be a valid UUID.' });
  }
  return { pool: dbPool, patentId: id };
}

async function loadFormData(pool: Pool, req: Request, patentId: string, forms: string[] | null): Promise<CaseFormData> {
  const result = await pool.query<{ result: CaseFormData }>(
    'SELECT public.get_case_form_data_v1($1::jsonb, $2::uuid, $3::text[]) AS result',
    [JSON.stringify(req.assertion), patentId, forms]
  );
  const data = result.rows[0]?.result;
  if (!data) throw new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', title: 'Resource Not Found', detail: 'The requested case does not exist.' });

  const f26Res = await Promise.resolve(
    pool.query<{
      stamp_paper_bytes: Buffer | null;
      stamp_paper_mime: string | null;
      stamp_paper_name: string | null;
      pu_signatory_name: string | null;
      pu_signature_bytes: Buffer | null;
      pu_signature_mime: string | null;
      pu_signature_name: string | null;
      applicant_signatures: Record<string, { fileName: string; mimeType: string; dataBase64: string }> | null;
      updated_at: string | null;
    }>(
      `SELECT stamp_paper_bytes, stamp_paper_mime, stamp_paper_name, pu_signatory_name,
              pu_signature_bytes, pu_signature_mime, pu_signature_name, applicant_signatures, updated_at::text
       FROM public.patent_form26 WHERE patent_application_id = $1::uuid`,
      [patentId]
    )
  ).catch(() => ({ rows: [] }));

  const row = f26Res?.rows?.[0];
  data.form26 = {
    stampPaper: row?.stamp_paper_bytes && row.stamp_paper_mime
      ? { fileName: row.stamp_paper_name || 'stamp-paper.png', mimeType: row.stamp_paper_mime, dataBase64: row.stamp_paper_bytes.toString('base64') }
      : null,
    puSignatoryName: row?.pu_signatory_name || 'Geetika Madan',
    puSignature: row?.pu_signature_bytes && row.pu_signature_mime
      ? { fileName: row.pu_signature_name || 'pu-signature.png', mimeType: row.pu_signature_mime, dataBase64: row.pu_signature_bytes.toString('base64') }
      : null,
    applicantSignatures: row?.applicant_signatures ?? {},
    updatedAt: row?.updated_at ?? null
  };

  return data;
}

/**
 * Reads each inventor's uploaded signature from private storage for Form 1. The database only names a clean PNG/JPEG of
 * this disclosure; a file that is missing from storage or whose checksum differs is left out (the inventor signs by hand).
 */
async function attachInventorSignatures(data: CaseFormData, storage?: IQuarantineStorageAdapter): Promise<void> {
  for (const inv of data.inventors) {
    // Signatures uploaded via CasePartiesModal are already embedded from patent_party_signatures.
    if (inv.signatureImage?.dataBase64) continue;
    inv.signatureImage = null;
    if (!storage || !inv.signatureAttachmentId || !inv.signatureSha256) continue;
    const stored = await storage.getApprovedObject(inv.signatureAttachmentId).catch(() => null);
    if (!stored) continue;
    if (crypto.createHash('sha256').update(stored.content).digest('hex') !== inv.signatureSha256.toLowerCase()) continue;
    const mime = stored.content.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'image/png' : 'image/jpeg';
    inv.signatureImage = { mimeType: mime, dataBase64: stored.content.toString('base64') };
  }
}

/** GET /api/v1/patents/:id/forms : what each form still lacks, so Legal can fix it before downloading. */
export function listCaseFormsHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const data = await loadFormData(pool, req, patentId, null);
      res.status(200).json({
        success: true,
        canEditForm2: Boolean(data.form2?.canEdit),
        modeOfFiling: data.modeOfFiling ?? null,
        case: {
          trackingNumber: data.trackingNumber,
          title: data.title,
          applicationNumber: data.applicationNumber,
          filingDate: data.filingDate
        },
        forms: readinessForAll(data)
      });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** GET /api/v1/patents/:id/forms/:form/download : the generated Word file. */
export function downloadCaseFormHandler(dbPool?: Pool, storage?: IQuarantineStorageAdapter) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const n = Number(req.params.form);
      if (!isFormNumber(n)) {
        throw new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', title: 'Resource Not Found', detail: `Form ${req.params.form} is not available. Available forms: ${FORM_NUMBERS.join(', ')}.` });
      }
      const data = await loadFormData(pool, req, patentId, [`Form ${n}`]);
      if (n === 1) await attachInventorSignatures(data, storage);
      if (n === 26) {
        const pdf = await buildForm26Pdf(data);
        const pdfName = formFileName(26, data).replace(/\.docx$/i, '.pdf');
        res.status(200);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${pdfName}"`);
        res.setHeader('Cache-Control', 'no-store');
        res.send(pdf);
        return;
      }
      const file = await buildFormDocx(n, data);
      res.status(200);
      res.setHeader('Content-Type', DOCX_MIME);
      res.setHeader('Content-Disposition', `attachment; filename="${formFileName(n, data)}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(file);
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

function detectImageMime(bytes: Buffer): 'image/png' | 'image/jpeg' | null {
  if (bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}

function isPdfBuffer(bytes: Buffer): boolean {
  return bytes.length >= 5 && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
}

async function convertPdfFirstPageToPng(pdfBytes: Buffer): Promise<Buffer> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ipr-f26-'));
  const pdfPath = path.join(tmpDir, 'stamp.pdf');
  const pngPath = path.join(tmpDir, 'stamp.png');
  try {
    await fs.writeFile(pdfPath, pdfBytes);
    try {
      await execFileAsync('pdftoppm', ['-png', '-f', '1', '-l', '1', '-singlefile', pdfPath, path.join(tmpDir, 'stamp')]);
      return await fs.readFile(pngPath);
    } catch {
      await execFileAsync('sips', ['-s', 'format', 'png', pdfPath, '--out', pngPath]);
      return await fs.readFile(pngPath);
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** GET /api/v1/patents/:id/form26 */
export function getForm26Handler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const data = await loadFormData(pool, req, patentId, null).catch(() => null);
      const f26Res = await pool.query<{
        stamp_paper_bytes: Buffer | null;
        stamp_paper_mime: string | null;
        stamp_paper_name: string | null;
        pu_signatory_name: string | null;
        pu_signature_bytes: Buffer | null;
        pu_signature_mime: string | null;
        pu_signature_name: string | null;
        applicant_signatures: Record<string, { fileName: string; mimeType: string; dataBase64: string }> | null;
        updated_at: string | null;
      }>(
        `SELECT stamp_paper_bytes, stamp_paper_mime, stamp_paper_name, pu_signatory_name,
                pu_signature_bytes, pu_signature_mime, pu_signature_name, applicant_signatures, updated_at::text
         FROM public.patent_form26 WHERE patent_application_id = $1::uuid`,
        [patentId]
      ).catch(() => ({ rows: [] }));
      const row = f26Res?.rows?.[0];
      res.status(200).json({
        success: true,
        applicants: data ? applicantParties(data).map((a) => a.name) : [],
        form26: {
          stampPaper: row?.stamp_paper_bytes && row.stamp_paper_mime
            ? { fileName: row.stamp_paper_name || 'stamp-paper.png', mimeType: row.stamp_paper_mime, dataBase64: row.stamp_paper_bytes.toString('base64') }
            : null,
          puSignatoryName: row?.pu_signatory_name || 'Geetika Madan',
          puSignature: row?.pu_signature_bytes && row.pu_signature_mime
            ? { fileName: row.pu_signature_name || 'pu-signature.png', mimeType: row.pu_signature_mime, dataBase64: row.pu_signature_bytes.toString('base64') }
            : null,
          applicantSignatures: row?.applicant_signatures ?? {},
          updatedAt: row?.updated_at ?? null
        }
      });
    } catch (err) {
      next(err instanceof AppError ? err : mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form26 */
export function saveForm26Handler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const puSignatoryName = typeof req.body?.puSignatoryName === 'string' && req.body.puSignatoryName.trim()
        ? req.body.puSignatoryName.trim()
        : 'Geetika Madan';
      const userId = (req.assertion as { actorUserId?: string } | undefined)?.actorUserId ?? null;
      await pool.query(
        `INSERT INTO public.patent_form26 (patent_application_id, pu_signatory_name, updated_by, updated_at)
         VALUES ($1::uuid, $2, $3::uuid, NOW())
         ON CONFLICT (patent_application_id) DO UPDATE
         SET pu_signatory_name = EXCLUDED.pu_signatory_name,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
        [patentId, puSignatoryName, userId]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form26/applicant-signature */
export function uploadForm26ApplicantSignatureHandler(dbPool?: Pool, scanner?: AntivirusScannerService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const applicantKey = String(req.query.applicantKey || req.header('x-applicant-key') || '').trim();
      if (!applicantKey) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Applicant key is required.' });
      }
      const bytes = req.rawBody && Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.isBuffer(req.body) ? req.body : null;
      if (!bytes || bytes.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Image file bytes are required.' });
      }
      const mime = detectImageMime(bytes);
      if (!mime) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Only PNG or JPEG images are supported.' });
      }
      if (scanner) {
        const scan = await scanner.scanBytes(bytes);
        if (scan.status !== 'CLEAN') {
          throw new AppError({ statusCode: 422, code: 'FILE_QUARANTINED', title: 'File Rejected', detail: 'Uploaded image failed antivirus scan.' });
        }
      }
      const rawName = String(req.header('x-file-name') || 'applicant-signature.png');
      const fileName = rawName.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
      const entry = { fileName, mimeType: mime, dataBase64: bytes.toString('base64') };

      await pool.query(
        `INSERT INTO public.patent_form26 (patent_application_id, applicant_signatures, updated_at)
         VALUES ($1::uuid, jsonb_build_object($2::text, $3::jsonb), NOW())
         ON CONFLICT (patent_application_id) DO UPDATE
         SET applicant_signatures = COALESCE(public.patent_form26.applicant_signatures, '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb),
             updated_at = NOW()`,
        [patentId, applicantKey, JSON.stringify(entry)]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form26/applicant-signature/delete */
export function deleteForm26ApplicantSignatureHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const applicantKey = typeof req.body?.applicantKey === 'string' ? req.body.applicantKey.trim() : '';
      if (!applicantKey) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Applicant key is required.' });
      }
      await pool.query(
        `UPDATE public.patent_form26
         SET applicant_signatures = COALESCE(applicant_signatures, '{}'::jsonb) - $2::text,
             updated_at = NOW()
         WHERE patent_application_id = $1::uuid`,
        [patentId, applicantKey]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form26/stamp-paper or /pu-signature */
export function uploadForm26AssetHandler(
  kind: 'stampPaper' | 'puSignature',
  dbPool?: Pool,
  scanner?: AntivirusScannerService
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const rawBytes = req.rawBody && Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.isBuffer(req.body) ? req.body : null;
      if (!rawBytes || rawBytes.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'File bytes are required.' });
      }
      if (scanner) {
        const scan = await scanner.scanBytes(rawBytes);
        if (scan.status !== 'CLEAN') {
          throw new AppError({ statusCode: 422, code: 'FILE_QUARANTINED', title: 'File Rejected', detail: 'Uploaded file failed antivirus scan.' });
        }
      }
      let bytes = rawBytes;
      let mime = detectImageMime(bytes);
      if (!mime && kind === 'stampPaper' && isPdfBuffer(rawBytes)) {
        try {
          bytes = await convertPdfFirstPageToPng(rawBytes);
          mime = 'image/png';
        } catch {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_FAILED',
            title: 'PDF Conversion Failed',
            detail: 'Could not convert PDF stamp paper to image. Please upload a PNG or JPG image.'
          });
        }
      }
      if (!mime) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          title: 'Validation Failed',
          detail: kind === 'stampPaper' ? 'Only PNG, JPEG, or PDF files are supported.' : 'Only PNG or JPEG images are supported.'
        });
      }
      const rawName = String(req.header('x-file-name') || (kind === 'stampPaper' ? 'stamp-paper.png' : 'pu-signature.png'));
      const fileName = rawName.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
      const userId = (req.assertion as { actorUserId?: string } | undefined)?.actorUserId ?? null;
      const colPrefix = kind === 'stampPaper' ? 'stamp_paper' : 'pu_signature';

      await pool.query(
        `INSERT INTO public.patent_form26 (patent_application_id, ${colPrefix}_bytes, ${colPrefix}_mime, ${colPrefix}_name, updated_by, updated_at)
         VALUES ($1::uuid, $2, $3, $4, $5::uuid, NOW())
         ON CONFLICT (patent_application_id) DO UPDATE
         SET ${colPrefix}_bytes = EXCLUDED.${colPrefix}_bytes,
             ${colPrefix}_mime = EXCLUDED.${colPrefix}_mime,
             ${colPrefix}_name = EXCLUDED.${colPrefix}_name,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
        [patentId, bytes, mime, fileName, userId]
      );
      res.status(200).json({ success: true, fileName, mimeType: mime });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form26/:kind/delete */
export function deleteForm26AssetHandler(kind: 'stampPaper' | 'puSignature', dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const colPrefix = kind === 'stampPaper' ? 'stamp_paper' : 'pu_signature';
      await pool.query(
        `UPDATE public.patent_form26
         SET ${colPrefix}_bytes = NULL, ${colPrefix}_mime = NULL, ${colPrefix}_name = NULL, updated_at = NOW()
         WHERE patent_application_id = $1::uuid`,
        [patentId]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** GET /api/v1/patents/:id/fer-reply */
export function getFerReplyHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const result = await pool.query<{
        file_name: string;
        mime_type: string;
        uploaded_at: string;
      }>(
        `SELECT file_name, mime_type, uploaded_at::text
         FROM public.patent_fer_replies
         WHERE patent_application_id = $1::uuid`,
        [patentId]
      ).catch(() => ({ rows: [] }));
      const row = result.rows[0];
      res.status(200).json({
        success: true,
        ferReply: row
          ? { fileName: row.file_name, mimeType: row.mime_type, uploadedAt: row.uploaded_at }
          : null
      });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/fer-reply */
export function uploadFerReplyHandler(dbPool?: Pool, scanner?: AntivirusScannerService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const bytes = req.rawBody && Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.isBuffer(req.body) ? req.body : null;
      if (!bytes || bytes.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'FER Reply file bytes are required.' });
      }
      if (scanner) {
        const scan = await scanner.scanBytes(bytes);
        if (scan.status !== 'CLEAN') {
          throw new AppError({ statusCode: 422, code: 'FILE_QUARANTINED', title: 'File Rejected', detail: 'Uploaded file failed antivirus scan.' });
        }
      }
      const rawName = String(req.header('x-file-name') || 'fer-reply.pdf');
      const fileName = rawName.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 160);
      const contentType = String(req.header('content-type') || '');
      const isPdf = isPdfBuffer(bytes) || contentType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf');
      const isDocx = fileName.toLowerCase().endsWith('.docx') || contentType.includes('wordprocessingml');
      const isDoc = fileName.toLowerCase().endsWith('.doc') || contentType === 'application/msword';

      if (!isPdf && !isDocx && !isDoc) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          title: 'Unsupported File',
          detail: 'Only PDF or Word (.doc, .docx) files are supported for FER Reply.'
        });
      }

      const mime = isPdf
        ? 'application/pdf'
        : isDocx
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/msword';
      await pool.query(
        `INSERT INTO public.patent_fer_replies (patent_application_id, file_bytes, mime_type, file_name, uploaded_at)
         VALUES ($1::uuid, $2, $3, $4, NOW())
         ON CONFLICT (patent_application_id) DO UPDATE
         SET file_bytes = EXCLUDED.file_bytes,
             mime_type = EXCLUDED.mime_type,
             file_name = EXCLUDED.file_name,
             uploaded_at = NOW()`,
        [patentId, bytes, mime, fileName]
      );
      res.status(200).json({ success: true, fileName, mimeType: mime });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** GET /api/v1/patents/:id/fer-reply/download */
export function downloadFerReplyHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const result = await pool.query<{ file_bytes: Buffer; mime_type: string; file_name: string }>(
        `SELECT file_bytes, mime_type, file_name
         FROM public.patent_fer_replies
         WHERE patent_application_id = $1::uuid`,
        [patentId]
      );
      const row = result.rows[0];
      if (!row) {
        throw new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', title: 'Not Found', detail: 'No FER Reply uploaded for this case.' });
      }
      res.status(200);
      res.setHeader('Content-Type', row.mime_type);
      res.setHeader('Content-Disposition', `attachment; filename="${row.file_name}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(row.file_bytes);
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/fer-reply/delete */
export function deleteFerReplyHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      await pool.query(`DELETE FROM public.patent_fer_replies WHERE patent_application_id = $1::uuid`, [patentId]);
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

const STAGE_DOC_TYPES = new Set(['PAYMENT_RECEIPT', 'PUBLISHED_PATENT', 'FER_REPLY']);

/** GET /api/v1/patents/:id/stage-documents */
export function listStageDocumentsHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const result = await pool.query<{
        doc_type: string;
        file_name: string;
        mime_type: string;
        uploaded_at: string;
      }>(
        `SELECT doc_type, file_name, mime_type, uploaded_at::text
         FROM public.patent_stage_documents
         WHERE patent_application_id = $1::uuid`,
        [patentId]
      ).catch(() => ({ rows: [] }));
      res.status(200).json({
        success: true,
        documents: result.rows.map((r) => ({
          docType: r.doc_type,
          fileName: r.file_name,
          mimeType: r.mime_type,
          uploadedAt: r.uploaded_at
        }))
      });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/stage-documents?docType=... */
export function uploadStageDocumentHandler(dbPool?: Pool, scanner?: AntivirusScannerService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const docType = String(req.query.docType || '').trim();
      if (!STAGE_DOC_TYPES.has(docType)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Invalid stage document type.' });
      }
      const bytes = req.rawBody && Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.isBuffer(req.body) ? req.body : null;
      if (!bytes || bytes.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'File bytes are required.' });
      }
      if (scanner) {
        const scan = await scanner.scanBytes(bytes);
        if (scan.status !== 'CLEAN') {
          throw new AppError({ statusCode: 422, code: 'FILE_QUARANTINED', title: 'File Rejected', detail: 'Uploaded file failed antivirus scan.' });
        }
      }
      const rawName = String(req.header('x-file-name') || 'document.pdf');
      const fileName = rawName.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 160);
      const lower = fileName.toLowerCase();
      const contentType = String(req.header('content-type') || '');
      const imgMime = detectImageMime(bytes);
      const isPdf = isPdfBuffer(bytes) || contentType === 'application/pdf' || lower.endsWith('.pdf');
      const isDocx = lower.endsWith('.docx') || contentType.includes('wordprocessingml');
      const isDoc = lower.endsWith('.doc') || contentType === 'application/msword';

      if (!imgMime && !isPdf && !isDocx && !isDoc) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          title: 'Unsupported File',
          detail: 'Only PDF, Word (.doc, .docx), PNG, or JPG files are supported.'
        });
      }

      const mime = imgMime
        ? imgMime
        : isPdf
          ? 'application/pdf'
          : isDocx
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/msword';

      await pool.query(
        `INSERT INTO public.patent_stage_documents (patent_application_id, doc_type, file_bytes, mime_type, file_name, uploaded_at)
         VALUES ($1::uuid, $2, $3, $4, $5, NOW())
         ON CONFLICT (patent_application_id, doc_type) DO UPDATE
         SET file_bytes = EXCLUDED.file_bytes,
             mime_type = EXCLUDED.mime_type,
             file_name = EXCLUDED.file_name,
             uploaded_at = NOW()`,
        [patentId, docType, bytes, mime, fileName]
      );

      if (docType === 'FER_REPLY') {
        await pool.query(
          `INSERT INTO public.patent_fer_replies (patent_application_id, file_bytes, mime_type, file_name, uploaded_at)
           VALUES ($1::uuid, $2, $3, $4, NOW())
           ON CONFLICT (patent_application_id) DO UPDATE
           SET file_bytes = EXCLUDED.file_bytes, mime_type = EXCLUDED.mime_type, file_name = EXCLUDED.file_name, uploaded_at = NOW()`,
          [patentId, bytes, mime, fileName]
        );
      }

      res.status(200).json({ success: true, docType, fileName, mimeType: mime });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** GET /api/v1/patents/:id/stage-documents/:docType/download */
export function downloadStageDocumentHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const docType = String(req.params.docType || '').trim();
      if (!STAGE_DOC_TYPES.has(docType)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Invalid stage document type.' });
      }
      const result = await pool.query<{ file_bytes: Buffer; mime_type: string; file_name: string }>(
        `SELECT file_bytes, mime_type, file_name
         FROM public.patent_stage_documents
         WHERE patent_application_id = $1::uuid AND doc_type = $2`,
        [patentId, docType]
      );
      const row = result.rows[0];
      if (!row) {
        throw new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', title: 'Not Found', detail: 'Document not found.' });
      }
      res.status(200);
      res.setHeader('Content-Type', row.mime_type);
      res.setHeader('Content-Disposition', `attachment; filename="${row.file_name}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(row.file_bytes);
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/stage-documents/:docType/delete */
export function deleteStageDocumentHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, patentId } = context(dbPool, req);
      const docType = String(req.params.docType || '').trim();
      if (!STAGE_DOC_TYPES.has(docType)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Invalid stage document type.' });
      }
      await pool.query(
        `DELETE FROM public.patent_stage_documents WHERE patent_application_id = $1::uuid AND doc_type = $2`,
        [patentId, docType]
      );
      if (docType === 'FER_REPLY') {
        await pool.query(`DELETE FROM public.patent_fer_replies WHERE patent_application_id = $1::uuid`, [patentId]);
      }
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}
