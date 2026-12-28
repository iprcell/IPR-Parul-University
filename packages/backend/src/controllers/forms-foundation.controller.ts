import { Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import {
  SaveInstituteSchema,
  SaveAgentProfileSchema,
  SetFilingDetailsSchema,
  SaveForm2SpecificationSchema,
  SaveCasePartiesSchema,
  ImportPastPatentSchema,
  SIGNATURE_MAX_BYTES,
  FORM2_DRAWING_MAX_BYTES
} from '@ipr/shared';
import { AppError } from '../middleware/error-handler.middleware.js';
import { mapGatewayError } from '../utils/gateway-errors.util.js';
import type { AntivirusScannerService } from '../services/scanner.service.js';
import { ScannerUnavailableError } from '../services/antivirus/antivirus-engine.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireContext(dbPool: Pool | undefined, req: Request): Pool {
  if (!dbPool) {
    throw new AppError({ statusCode: 503, code: 'DATABASE_UNAVAILABLE', title: 'Database Unavailable', detail: 'Database connection pool is not configured.' });
  }
  if (!req.assertion) {
    throw new AppError({ statusCode: 401, code: 'BFF_ASSERTION_MISSING', title: 'Missing Request Assertion', detail: 'Verified request assertion is required.' });
  }
  return dbPool;
}

const scannerDown = () => new AppError({
  statusCode: 503,
  code: 'SCANNER_UNAVAILABLE',
  title: 'Antivirus Scanner Unavailable',
  detail: 'The antivirus scanner is not available right now, so the file was not accepted. Please try again shortly.'
});

/** GET /api/v1/institutes[?includeInactive=true] (the inactive ones are for the Administrator only) */
export function listInstitutesHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const includeInactive = req.query.includeInactive === 'true';
      const result = await pool.query<{ isActive: boolean }>(
        `SELECT * FROM public.list_institutes_ordered_v1()`
      );
      const institutes = includeInactive ? result.rows : result.rows.filter((r) => r.isActive);
      res.status(200).json({ success: true, institutes });
    } catch (err) {
      next(mapGatewayError(err, 'institute'));
    }
  };
}

/** POST /api/v1/institutes/reorder  { ids: string[] } */
export function reorderInstitutesHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x: unknown): x is string => typeof x === 'string') : [];
      if (ids.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'ids array is required.' });
      }
      await pool.query('SELECT public.reorder_institutes_v1($1::uuid[])', [ids]);
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'institute'));
    }
  };
}

/** POST /api/v1/institutes  { id?, name, addressLine, city, state, pincode, isActive } */
export function saveInstituteHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const body = SaveInstituteSchema.safeParse(req.body);
      if (!body.success) throw body.error;
      const d = body.data;
      const result = await pool.query<{ result: unknown }>(
        'SELECT public.save_institute_v1($1::jsonb, $2::uuid, $3::text, $4::text, $5::text, $6::text, $7::text, $8::boolean) AS result',
        [JSON.stringify(req.assertion), d.id ?? null, d.name, d.addressLine, d.city, d.state, d.pincode, d.isActive]
      );
      res.status(d.id ? 200 : 201).json({ success: true, institute: result.rows[0]?.result });
    } catch (err) {
      next(mapGatewayError(err, 'institute'));
    }
  };
}

/** GET /api/v1/agent-profile (Legal, Administrator) */
export function getAgentProfileHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const result = await pool.query<{ result: unknown }>(
        'SELECT public.get_agent_profile_v1($1::jsonb) AS result',
        [JSON.stringify(req.assertion)]
      );
      res.status(200).json({ success: true, profile: result.rows[0]?.result ?? null });
    } catch (err) {
      next(mapGatewayError(err, 'agent profile'));
    }
  };
}

/** PUT /api/v1/agent-profile */
export function saveAgentProfileHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const body = SaveAgentProfileSchema.safeParse(req.body);
      if (!body.success) throw body.error;
      const d = body.data;
      await pool.query(
        'SELECT public.save_agent_profile_v1($1::jsonb, $2::text, $3::text, $4::text, $5::text, $6::text)',
        [JSON.stringify(req.assertion), d.fullName, d.registrationNumber, d.mobile, d.email, d.addressForService]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'agent profile'));
    }
  };
}

/** The first bytes decide the type; the declared Content-Type is not trusted. */
export function sniffSignatureImage(buf: Buffer): 'image/png' | 'image/jpeg' | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

/** POST /api/v1/agent-profile/signature  (raw image bytes; type-checked and virus-scanned before it is stored) */
export function uploadAgentSignatureHandler(dbPool?: Pool, scanner?: AntivirusScannerService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const bytes = Buffer.isBuffer(req.body) ? req.body : (req.rawBody ?? Buffer.alloc(0));
      if (bytes.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Choose an image file to upload.' });
      }
      if (bytes.length > SIGNATURE_MAX_BYTES) {
        throw new AppError({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE', title: 'Image Too Large', detail: 'The signature image must be 512 KB or smaller.' });
      }
      const mime = sniffSignatureImage(bytes);
      if (!mime) {
        throw new AppError({ statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', title: 'Unsupported File', detail: 'The signature must be a PNG or JPEG image.' });
      }
      // Never store an image that was not scanned.
      if (!scanner) throw scannerDown();
      let verdict;
      try {
        verdict = await scanner.scanBytes(bytes);
      } catch (scanErr) {
        throw scanErr instanceof ScannerUnavailableError ? scannerDown() : scanErr;
      }
      if (verdict.status !== 'CLEAN') {
        throw new AppError({
          statusCode: 422,
          code: 'FILE_REJECTED',
          title: 'File Rejected',
          detail: verdict.status === 'INFECTED' ? 'The file failed the antivirus scan and was not accepted.' : 'The file could not be scanned and was not accepted.'
        });
      }
      await pool.query('SELECT public.set_agent_signature_v1($1::jsonb, $2::bytea, $3::text)', [JSON.stringify(req.assertion), bytes, mime]);
      res.status(200).json({ success: true });
    } catch (err) {
      next(err instanceof AppError ? err : mapGatewayError(err, 'agent profile'));
    }
  };
}

/** DELETE /api/v1/agent-profile/signature */
export function removeAgentSignatureHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      await pool.query('SELECT public.set_agent_signature_v1($1::jsonb, NULL::bytea, NULL::text)', [JSON.stringify(req.assertion)]);
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'agent profile'));
    }
  };
}

/** GET /api/v1/agent-profile/signature -> { mimeType, dataBase64 } or null  (Legal, Administrator) */
export function getAgentSignatureHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const result = await pool.query<{ out_image: Buffer | null; out_mime: string | null }>(
        'SELECT * FROM public.get_agent_signature_v1($1::jsonb)',
        [JSON.stringify(req.assertion)]
      );
      const row = result.rows[0];
      res.status(200).json({
        success: true,
        signature: row?.out_image ? { mimeType: row.out_mime, dataBase64: Buffer.from(row.out_image).toString('base64') } : null
      });
    } catch (err) {
      next(mapGatewayError(err, 'agent profile'));
    }
  };
}

/** POST /api/v1/patents/:id/filing-details  { applicationNumber, filingDate } */
export function setFilingDetailsHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = req.params.id;
      if (!id || !UUID_REGEX.test(id)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Patent identifier must be a valid UUID.' });
      }
      const body = SetFilingDetailsSchema.safeParse(req.body);
      if (!body.success) throw body.error;
      await pool.query(
        'SELECT public.set_patent_filing_details_v1($1::jsonb, $2::uuid, $3::text, $4::date)',
        [JSON.stringify(req.assertion), id, body.data.applicationNumber, body.data.filingDate || null]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

function requirePatentId(req: Request): string {
  const id = req.params.id;
  if (!id || !UUID_REGEX.test(id)) {
    throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Patent identifier must be a valid UUID.' });
  }
  return id;
}

/** GET /api/v1/patents/:id/form2 */
export function getForm2SpecificationHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = requirePatentId(req);
      const result = await pool.query<{ out: Record<string, unknown> }>(
        'SELECT public.get_form2_specification_v1($1::jsonb, $2::uuid) AS out',
        [JSON.stringify(req.assertion), id]
      );
      res.status(200).json({ success: true, form2: result.rows[0]?.out ?? null });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form2 */
export function saveForm2SpecificationHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = requirePatentId(req);
      const body = SaveForm2SpecificationSchema.safeParse(req.body);
      if (!body.success) throw body.error;
      await pool.query(
        'SELECT public.save_form2_specification_v1($1::jsonb, $2::uuid, $3::jsonb)',
        [JSON.stringify(req.assertion), id, JSON.stringify(body.data)]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form2/drawings (raw PNG/JPEG bytes, virus-scanned) */
export function addForm2DrawingHandler(dbPool?: Pool, scanner?: AntivirusScannerService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = requirePatentId(req);
      const bytes = Buffer.isBuffer(req.body) ? req.body : (req.rawBody ?? Buffer.alloc(0));
      if (bytes.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Choose a drawing image file to upload.' });
      }
      if (bytes.length > FORM2_DRAWING_MAX_BYTES) {
        throw new AppError({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE', title: 'Image Too Large', detail: 'Each drawing image must be 5 MB or smaller.' });
      }
      const mime = sniffSignatureImage(bytes);
      if (!mime) {
        throw new AppError({ statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', title: 'Unsupported File', detail: 'Each drawing must be a PNG or JPEG image.' });
      }
      if (!scanner) throw scannerDown();
      let verdict;
      try {
        verdict = await scanner.scanBytes(bytes);
      } catch (scanErr) {
        throw scanErr instanceof ScannerUnavailableError ? scannerDown() : scanErr;
      }
      if (verdict.status !== 'CLEAN') {
        throw new AppError({
          statusCode: 422,
          code: 'FILE_REJECTED',
          title: 'File Rejected',
          detail: verdict.status === 'INFECTED' ? 'The file failed the antivirus scan and was not accepted.' : 'The file could not be scanned and was not accepted.'
        });
      }
      const figureLabel = typeof req.query.figureLabel === 'string' ? req.query.figureLabel.slice(0, 120) : '';
      const fileName = typeof req.query.fileName === 'string' ? req.query.fileName.slice(0, 255) : 'drawing.png';
      const result = await pool.query<{ out: Record<string, unknown> }>(
        'SELECT public.add_form2_drawing_v1($1::jsonb, $2::uuid, $3::text, $4::text, $5::text, $6::bytea) AS out',
        [JSON.stringify(req.assertion), id, figureLabel, fileName, mime, bytes]
      );
      res.status(200).json({ success: true, drawing: result.rows[0]?.out ?? null });
    } catch (err) {
      next(err instanceof AppError ? err : mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/form2/drawings/:drawingId/delete */
export function deleteForm2DrawingHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = requirePatentId(req);
      const drawingId = req.params.drawingId;
      if (!drawingId || !UUID_REGEX.test(drawingId)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Drawing identifier must be a valid UUID.' });
      }
      await pool.query(
        'SELECT public.delete_form2_drawing_v1($1::jsonb, $2::uuid, $3::uuid)',
        [JSON.stringify(req.assertion), id, drawingId]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** GET /api/v1/patents/:id/parties */
export function getCasePartiesHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = requirePatentId(req);
      const result = await pool.query<{ out: Record<string, unknown> }>(
        'SELECT public.get_case_parties_v1($1::jsonb, $2::uuid) AS out',
        [JSON.stringify(req.assertion), id]
      );
      res.status(200).json({ success: true, parties: result.rows[0]?.out ?? null });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/:id/parties */
export function saveCasePartiesHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = requirePatentId(req);
      const body = SaveCasePartiesSchema.safeParse(req.body);
      if (!body.success) throw body.error;
      await pool.query(
        'SELECT public.save_case_parties_v1($1::jsonb, $2::uuid, $3::jsonb)',
        [JSON.stringify(req.assertion), id, JSON.stringify(body.data)]
      );
      res.status(200).json({ success: true });
    } catch (err) {
      next(mapGatewayError(err, 'case'));
    }
  };
}

/** POST /api/v1/patents/import */
export function importPastPatentHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const body = ImportPastPatentSchema.safeParse(req.body);
      if (!body.success) throw body.error;
      const result = await pool.query<{ out: Record<string, unknown> }>(
        'SELECT public.import_past_patent_v1($1::jsonb, $2::jsonb) AS out',
        [JSON.stringify(req.assertion), JSON.stringify(body.data)]
      );
      res.status(201).json({ success: true, imported: result.rows[0]?.out ?? null });
    } catch (err) {
      next(mapGatewayError(err, 'patent'));
    }
  };
}

/** POST /api/v1/patents/:id/parties/signature (raw PNG/JPEG bytes, virus-scanned) */
export function uploadPartySignatureHandler(dbPool?: Pool, scanner?: AntivirusScannerService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pool = requireContext(dbPool, req);
      const id = requirePatentId(req);
      const bytes = Buffer.isBuffer(req.body) ? req.body : (req.rawBody ?? Buffer.alloc(0));
      if (bytes.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Choose a signature image file to upload.' });
      }
      if (bytes.length > SIGNATURE_MAX_BYTES) {
        throw new AppError({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE', title: 'Image Too Large', detail: 'The signature image must be 512 KB or smaller.' });
      }
      const mime = sniffSignatureImage(bytes);
      if (!mime) {
        throw new AppError({ statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', title: 'Unsupported File', detail: 'The signature must be a PNG or JPEG image.' });
      }
      if (!scanner) throw scannerDown();
      let verdict;
      try {
        verdict = await scanner.scanBytes(bytes);
      } catch (scanErr) {
        throw scanErr instanceof ScannerUnavailableError ? scannerDown() : scanErr;
      }
      if (verdict.status !== 'CLEAN') {
        throw new AppError({
          statusCode: 422,
          code: 'FILE_REJECTED',
          title: 'File Rejected',
          detail: verdict.status === 'INFECTED' ? 'The file failed the antivirus scan and was not accepted.' : 'The file could not be scanned and was not accepted.'
        });
      }
      const result = await pool.query<{ out: { id: string } }>(
        'SELECT public.upload_party_signature_v1($1::jsonb, $2::uuid, $3::text, $4::bytea) AS out',
        [JSON.stringify(req.assertion), id, mime, bytes]
      );
      res.status(200).json({ success: true, signatureId: result.rows[0]?.out?.id ?? null });
    } catch (err) {
      next(err instanceof AppError ? err : mapGatewayError(err, 'case'));
    }
  };
}
