import crypto from 'node:crypto';
import { Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import type { IQuarantineStorageAdapter } from '@ipr/shared';
import { AppError } from '../middleware/error-handler.middleware.js';
import { mapGatewayError } from '../utils/gateway-errors.util.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOWNLOADABLE_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'application/zip',
  'video/mp4',
  'video/webm',
  'video/quicktime'
]);

/** RFC 6266 / 5987 Content-Disposition that is always an attachment (never rendered inline by the browser). */
export function buildContentDisposition(fileName: string): string {
  const cleaned = [...fileName].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || ch === '"' || ch === '\\' || ch === '/' ? '_' : ch)).join('');
  const ascii = cleaned.replace(/[^\x20-\x7e]/g, '_') || 'download';
  const encoded = encodeURIComponent(cleaned).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * GET /api/v1/attachments/:id/download
 * The database decides who may download (filer, actively assigned Legal, Administrator; CLEAN files only)
 * and records the download in the audit log. The bytes are then read from private storage, checked
 * against the checksum registered at upload, and sent as an attachment.
 */
export function downloadAttachmentHandler(dbPool?: Pool, storage?: IQuarantineStorageAdapter) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool || !storage) {
        throw new AppError({ statusCode: 503, code: 'STORAGE_UNAVAILABLE', title: 'Storage Unavailable', detail: 'File storage is not configured.' });
      }
      if (!req.assertion) {
        throw new AppError({ statusCode: 401, code: 'BFF_ASSERTION_MISSING', title: 'Missing Request Assertion', detail: 'Verified request assertion is required to download files.' });
      }
      const attachmentId = req.params.id;
      if (!attachmentId || !UUID_REGEX.test(attachmentId)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_FAILED', title: 'Validation Failed', detail: 'Attachment identifier must be a valid UUID.' });
      }

      const result = await dbPool.query<{
        out_file_name: string;
        out_mime_type: string;
        out_file_size_bytes: string;
        out_sha256_hash: string;
      }>(
        'SELECT out_file_name, out_mime_type, out_file_size_bytes, out_sha256_hash FROM public.authorize_attachment_download_v1($1::jsonb, $2::uuid)',
        [JSON.stringify(req.assertion), attachmentId]
      );
      const record = result.rows[0];
      if (!record) {
        throw new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', title: 'Resource Not Found', detail: 'The requested attachment does not exist.' });
      }

      const stored = await storage.getApprovedObject(attachmentId);
      if (!stored) {
        throw new AppError({
          statusCode: 404,
          code: 'FILE_NOT_AVAILABLE',
          title: 'File Not Available',
          detail: 'The file is registered but its content is not in storage. Ask the submitter to upload it again.'
        });
      }

      const actual = crypto.createHash('sha256').update(stored.content).digest('hex');
      if (actual !== record.out_sha256_hash.toLowerCase()) {
        throw new AppError({
          statusCode: 500,
          code: 'FILE_INTEGRITY_ERROR',
          title: 'File Integrity Error',
          detail: 'The stored file does not match the checksum registered at upload, so it was not sent.'
        });
      }

      const contentType = DOWNLOADABLE_MIME_TYPES.has(record.out_mime_type) ? record.out_mime_type : 'application/octet-stream';
      res.status(200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(stored.content.length));
      res.setHeader('Content-Disposition', buildContentDisposition(record.out_file_name));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.end(stored.content);
    } catch (err) {
      next(mapGatewayError(err, 'attachment'));
    }
  };
}
