import { Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import {
  RecordLegalClearanceSchema,
  CreatePatentApplicationSchema,
  RecordPatentStageTransitionSchema,
  AssignDisclosureLegalSchema,
  AdminLegalTakeoverSchema,
  AssignPatentLegalOfficerSchema,
  type DisclosureLegalAssignmentDto,
  type PatentApplicationListItemDto
} from '@ipr/shared';
import { AppError } from '../middleware/error-handler.middleware.js';
import {
  isDatabaseUnavailable,
  isPasswordChangeRequired,
  createPasswordChangeRequiredError
} from '../utils/db-error.util.js';
import { requireGatewayContext, requireUuidParam, UUID_REGEX } from '../utils/gateway-errors.util.js';

function mapLegalControllerError(err: unknown, next: NextFunction, defaultForbiddenCode = 'LEGAL_FORBIDDEN'): void {
  if (err instanceof AppError) {
    return next(err);
  }
  const errRecord = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
  const errMsg = typeof errRecord.message === 'string' ? errRecord.message : '';

  if (isPasswordChangeRequired(err)) {
    return next(createPasswordChangeRequiredError());
  }

  if (errMsg.includes('NOT_FOUND') || errMsg.includes('does not exist')) {
    return next(
      new AppError({
        statusCode: 404,
        code: 'RESOURCE_NOT_FOUND',
        title: 'Resource Not Found',
        detail: errMsg.replace(/^[^:]*:\s*/, '') || 'Requested resource was not found.'
      })
    );
  }

  if (errMsg.includes('DUPLICATE_APPLICATION')) {
    return next(
      new AppError({
        statusCode: 409,
        code: 'DUPLICATE_APPLICATION',
        title: 'Duplicate Patent Application',
        detail: errMsg
      })
    );
  }

  if (errMsg.includes('INVALID_OPERATION')) {
    return next(
      new AppError({
        statusCode: 422,
        code: 'INVALID_OPERATION',
        title: 'Invalid Stage Transition Operation',
        detail: errMsg
      })
    );
  }

  if (errMsg.includes('INVALID_TRANSITION')) {
    return next(
      new AppError({
        statusCode: 422,
        code: 'INVALID_TRANSITION',
        title: 'Invalid Stage Transition',
        detail: errMsg
      })
    );
  }

  if (errMsg.includes('INVALID_STATE')) {
    return next(
      new AppError({
        statusCode: 422,
        code: 'INVALID_WORKFLOW_STATE',
        title: 'Invalid Workflow State',
        detail: errMsg.replace(/^[^:]*:\s*/, '')
      })
    );
  }

  if (
    errMsg.includes('INVALID_ARGUMENT') ||
    errMsg.includes('INVALID_TARGET_') ||
    errMsg.includes('INVALID_LEGAL_CLASSIFICATION')
  ) {
    return next(
      new AppError({
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        title: 'Validation Failed',
        detail: errMsg.replace(/^[^:]*:\s*/, '') || 'Invalid Legal assignment request.'
      })
    );
  }

  if (
    errMsg.includes('FORBIDDEN') ||
    errRecord.code === '42501' ||
    errMsg.includes('insufficient_privilege')
  ) {
    return next(
      new AppError({
        statusCode: 403,
        code: defaultForbiddenCode,
        title: 'Forbidden Legal Operation',
        detail: errMsg.replace(/^[^:]*:\s*/, '') || 'Actor is not authorized for this Legal operation.'
      })
    );
  }

  if (isDatabaseUnavailable(err)) {
    return next(
      new AppError({
        statusCode: 503,
        code: 'DATABASE_UNAVAILABLE',
        title: 'Database Unavailable',
        detail: 'Database connection failed or service is temporarily unavailable.'
      })
    );
  }

  next(err);
}

function parseBodyOrThrow<T>(schema: { safeParse: (d: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } } }, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      title: 'Validation Failed',
      detail: parsed.error.issues.map((i) => i.message).join('; ')
    });
  }
  return parsed.data;
}

export function recordLegalClearanceHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to record legal clearance.');
      const disclosureId = requireUuidParam(req.params.id, 'Disclosure');
      const data = parseBodyOrThrow(RecordLegalClearanceSchema, req.body);

      await pool.query(
        'SELECT public.record_legal_clearance_v1($1::jsonb, $2::uuid, $3::varchar, $4::text)',
        [assertionJson, disclosureId, data.clearanceStatus, data.clearanceNotes]
      );

      res.status(200).json({
        success: true,
        message: 'Legal clearance recorded successfully.',
        data: {
          disclosureId,
          clearanceStatus: data.clearanceStatus,
          recordedAt: new Date().toISOString()
        }
      });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'LEGAL_FORBIDDEN');
    }
  };
}

export function createPatentApplicationHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to create a patent application.');
      const data = parseBodyOrThrow(CreatePatentApplicationSchema, req.body);

      const result = await pool.query<{ application_id: string }>(
        'SELECT public.create_patent_application_v1($1::jsonb, $2::uuid, $3::uuid) AS application_id',
        [assertionJson, data.disclosureId, data.assignedLegalOfficerId || null]
      );

      res.status(201).json({
        success: true,
        message: 'Patent application created successfully.',
        application: {
          id: result.rows[0]?.application_id,
          disclosureId: data.disclosureId,
          assignedLegalOfficerId: data.assignedLegalOfficerId || null,
          currentStage: 'CELL_REVIEW'
        }
      });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'PATENT_FORBIDDEN');
    }
  };
}

export function recordPatentStageTransitionHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to record patent stage transition.');
      const applicationId = requireUuidParam(req.params.id, 'Patent application');
      const data = parseBodyOrThrow(RecordPatentStageTransitionSchema, req.body);

      if (data.toStage === 'HEARING' && data.hearingAt?.trim()) {
        const parsed = new Date(data.hearingAt.trim());
        if (Number.isNaN(parsed.getTime()) || parsed.getTime() < Date.now()) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            title: 'Invalid Hearing Date',
            detail: 'Hearing Date & Time cannot be in the past.'
          });
        }
      }

      if (data.toStage === 'PUBLISHING' || data.toStage === 'FER' || data.toStage === 'HEARING' || data.toStage === 'GRANTED') {
        try {
          await pool.query(
            `SELECT public.save_stage_transition_details_v1($1::uuid, $2::varchar, $3::text, $4::date, $5::text, $6::date, $7::timestamptz)`,
            [
              applicationId,
              data.toStage,
              data.applicationNumber?.trim() || null,
              data.filingDate?.trim() || null,
              data.publicationNumber?.trim() || null,
              data.publicationDate?.trim() || null,
              data.hearingAt?.trim() || null
            ]
          );
        } catch (dbErr: unknown) {
          const msg = dbErr instanceof Error ? dbErr.message : '';
          if (msg.includes('required') || msg.includes('must be uploaded')) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              title: 'Stage Requirements Missing',
              detail: msg
            });
          }
          throw dbErr;
        }
      }

      const result = await pool.query<{ history_id: string }>(
        'SELECT public.record_patent_stage_transition_v2($1::jsonb, $2::uuid, $3::varchar, $4::text) AS history_id',
        [assertionJson, applicationId, data.toStage, data.transitionReason]
      );

      res.status(200).json({
        success: true,
        message: 'Patent stage transitioned successfully.',
        data: {
          patentApplicationId: applicationId,
          toStage: data.toStage,
          historyId: result.rows[0]?.history_id,
          transitionedAt: new Date().toISOString()
        }
      });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'STAGE_TRANSITION_FORBIDDEN');
    }
  };
}

export function getPatentApplicationHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to get patent application details.');
      const applicationId = requireUuidParam(req.params.id, 'Patent application');

      const result = await pool.query(
        `SELECT
          out_id AS id,
          out_disclosure_id AS "disclosureId",
          out_current_stage AS "currentStage",
          out_assigned_legal_officer_id AS "assignedLegalOfficerId",
          out_current_history_id AS "currentHistoryId",
          out_filing_date AS "filingDate",
          out_application_number AS "applicationNumber",
          out_created_at AS "createdAt",
          out_updated_at AS "updatedAt"
        FROM public.get_patent_application_v1($1::jsonb, $2::uuid)`,
        [assertionJson, applicationId]
      );

      if (!result.rows[0]) {
        throw new AppError({
          statusCode: 404,
          code: 'RESOURCE_NOT_FOUND',
          title: 'Patent Application Not Found',
          detail: `Patent application "${applicationId}" was not found.`
        });
      }

      res.status(200).json({ success: true, application: result.rows[0] });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'PATENT_ACCESS_DENIED');
    }
  };
}

export function assignDisclosureLegalHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to assign a Legal officer.');
      const disclosureId = requireUuidParam(req.params.id, 'Disclosure');
      const data = parseBodyOrThrow(AssignDisclosureLegalSchema, req.body);

      const result = await pool.query<DisclosureLegalAssignmentDto>(
        `SELECT
          out_id AS id,
          out_disclosure_id AS "disclosureId",
          out_assigned_user_id AS "assignedUserId",
          out_assignment_type AS "assignmentType",
          out_status AS status,
          out_assigned_by_id AS "assignedById",
          out_assigned_at AS "assignedAt",
          out_notes AS notes
        FROM public.assign_disclosure_legal_v1($1::jsonb, $2::uuid, $3::uuid, $4::varchar, $5::text)`,
        [assertionJson, disclosureId, data.assignedUserId, data.assignmentType, data.notes ?? null]
      );

      res.status(200).json({
        success: true,
        assignment: result.rows[0],
        message: 'Disclosure Legal assignment updated successfully.'
      });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'ADMIN_FORBIDDEN');
    }
  };
}

export function adminTakeoverDisclosureLegalHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required for Legal takeover.');
      const disclosureId = requireUuidParam(req.params.id, 'Disclosure');
      const data = parseBodyOrThrow(AdminLegalTakeoverSchema, req.body ?? {});

      const result = await pool.query<DisclosureLegalAssignmentDto>(
        `SELECT
          out_id AS id,
          out_disclosure_id AS "disclosureId",
          out_assigned_user_id AS "assignedUserId",
          out_assignment_type AS "assignmentType",
          out_status AS status,
          out_assigned_by_id AS "assignedById",
          out_assigned_at AS "assignedAt",
          out_notes AS notes
        FROM public.admin_takeover_disclosure_legal_v1($1::jsonb, $2::uuid, $3::text)`,
        [assertionJson, disclosureId, data.notes ?? null]
      );

      res.status(200).json({
        success: true,
        assignment: result.rows[0],
        message: 'Administrator Legal takeover recorded successfully.'
      });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'ADMIN_FORBIDDEN');
    }
  };
}

export function getDisclosureLegalAssignmentHistoryHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to view assignment history.');
      const disclosureId = requireUuidParam(req.params.id, 'Disclosure');

      const result = await pool.query<DisclosureLegalAssignmentDto>(
        `SELECT
          out_id AS id,
          out_disclosure_id AS "disclosureId",
          out_assigned_user_id AS "assignedUserId",
          out_assigned_user_email AS "assignedUserEmail",
          out_assigned_user_name AS "assignedUserName",
          out_assignment_type AS "assignmentType",
          out_status AS status,
          out_assigned_by_id AS "assignedById",
          out_assigned_by_email AS "assignedByEmail",
          out_assigned_at AS "assignedAt",
          out_ended_by_id AS "endedById",
          out_ended_at AS "endedAt",
          out_notes AS notes
        FROM public.get_disclosure_legal_assignment_history_v1($1::jsonb, $2::uuid)`,
        [assertionJson, disclosureId]
      );

      res.status(200).json({ success: true, history: result.rows });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'DISCLOSURE_ACCESS_DENIED');
    }
  };
}

export function assignPatentLegalOfficerHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to assign a patent Legal officer.');
      const applicationId = requireUuidParam(req.params.id, 'Patent application');
      const data = parseBodyOrThrow(AssignPatentLegalOfficerSchema, req.body);

      await pool.query(
        'SELECT public.assign_patent_legal_officer_v1($1::jsonb, $2::uuid, $3::uuid)',
        [assertionJson, applicationId, data.legalOfficerId]
      );

      res.status(200).json({
        success: true,
        message: 'Patent Legal officer assignment updated successfully.'
      });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'PATENT_FORBIDDEN');
    }
  };
}

export function listUpcomingHearingsHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool } = requireGatewayContext(dbPool, req, 'Administrator session required.');
      const result = await pool.query<{
        patentId: string;
        disclosureId: string;
        title: string;
        applicationNumber: string | null;
        trackingNumber: string | null;
        hearingAt: string;
        hearingNotes: string | null;
        assignedLegalOfficerId: string | null;
        assignedLegalOfficerName: string | null;
      }>(
        `SELECT * FROM public.list_upcoming_hearings_v1()`
      );
      res.status(200).json({ success: true, hearings: result.rows });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'PATENT_ACCESS_DENIED');
    }
  };
}

export function listPatentApplicationsHandler(dbPool?: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { pool, assertionJson } = requireGatewayContext(dbPool, req, 'Verified request assertion is required to list patent applications.');

      const stage = typeof req.query.stage === 'string' && req.query.stage.trim() ? req.query.stage.trim() : null;
      const legalOfficerId =
        typeof req.query.legalOfficerId === 'string' && req.query.legalOfficerId.trim()
          ? req.query.legalOfficerId.trim()
          : null;
      if (legalOfficerId && !UUID_REGEX.test(legalOfficerId)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          title: 'Validation Failed',
          detail: 'legalOfficerId filter must be a valid UUID.'
        });
      }

      const limit = req.query.limit !== undefined ? Number(req.query.limit) : 50;
      const offset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          title: 'Validation Failed',
          detail: 'limit (1..100) and offset (>=0) must be integers.'
        });
      }

      const result = await pool.query<PatentApplicationListItemDto & { totalCount: string }>(
        `SELECT
          out_id AS id,
          out_disclosure_id AS "disclosureId",
          out_disclosure_title AS "disclosureTitle",
          out_disclosure_tracking_number AS "disclosureTrackingNumber",
          out_current_stage AS "currentStage",
          out_assigned_legal_officer_id AS "assignedLegalOfficerId",
          out_assigned_legal_officer_name AS "assignedLegalOfficerName",
          out_assigned_legal_officer_classification AS "assignedLegalOfficerClassification",
          out_current_history_id AS "currentHistoryId",
          out_filing_date AS "filingDate",
          out_application_number AS "applicationNumber",
          out_created_at AS "createdAt",
          out_updated_at AS "updatedAt",
          out_total_count AS "totalCount"
        FROM public.list_patent_applications_v1($1::jsonb, $2::varchar, $3::uuid, $4::integer, $5::integer)`,
        [assertionJson, stage, legalOfficerId, limit, offset]
      );

      const totalCount = result.rows.length > 0 ? Number(result.rows[0].totalCount) : 0;
      const applications: PatentApplicationListItemDto[] = result.rows.map(({ totalCount: _tc, ...row }) => row);

      res.status(200).json({
        success: true,
        applications,
        pagination: { limit, offset, totalCount }
      });
    } catch (err: unknown) {
      mapLegalControllerError(err, next, 'PATENT_ACCESS_DENIED');
    }
  };
}
