import crypto from 'node:crypto';
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Pool } from 'pg';
import {
  INonceStore,
  InMemoryNonceStore,
  IQuarantineStorageAdapter,
  InMemoryQuarantineStorage
} from '@ipr/shared';
import { requestIdMiddleware } from './middleware/request-id.middleware.js';
import { globalErrorHandler, AppError } from './middleware/error-handler.middleware.js';
import { createBffAssertionMiddleware } from './middleware/bff-assertion.middleware.js';
import { createDraftHandler, updateDraftHandler, submitDraftHandler } from './controllers/draft.controller.js';
import {
  getDisclosureHandler,
  listDisclosuresHandler,
  getDisclosureAttachmentsHandler,
  createAttachmentHandler,
  assignDisclosureReviewerHandler
} from './controllers/disclosure.controller.js';
import {
  uploadAttachmentContentHandler,
  abandonAttachmentHandler
} from './controllers/attachment-upload.controller.js';
import {
  recordLegalClearanceHandler,
  createPatentApplicationHandler,
  recordPatentStageTransitionHandler,
  getPatentApplicationHandler,
  assignDisclosureLegalHandler,
  adminTakeoverDisclosureLegalHandler,
  getDisclosureLegalAssignmentHistoryHandler,
  assignPatentLegalOfficerHandler,
  listPatentApplicationsHandler,
  listUpcomingHearingsHandler
} from './controllers/legal.controller.js';
import { listMyPatentTrackingHandler } from './controllers/tracking.controller.js';
import {
  getReportingSummaryHandler,
  exportDisclosuresCsvHandler
} from './controllers/reporting.controller.js';
import {
  listPortalUsersHandler,
  adminProvisionUserHandler,
  adminUpdateUserHandler
} from './controllers/admin.controller.js';
import { AntivirusScannerService } from './services/scanner.service.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { EmailService } from './services/email.service.js';
import { AuthService } from './services/auth.service.js';
import { DatabaseLoginThrottleStore, InMemoryLoginThrottleStore, type LoginThrottleStore } from './services/login-protection.service.js';
import { BackendEnv, resolveAppBaseUrl } from './config/env.config.js';
import { parseTrustProxy } from './utils/proxy.util.js';
import path from 'node:path';
import { FileSystemQuarantineStorage } from './services/storage/filesystem-quarantine-storage.js';
import { createAntivirusEngine, type AntivirusEngine } from './services/antivirus/index.js';
import { RealtimeHub } from './services/realtime.service.js';
import { downloadAttachmentHandler } from './controllers/attachment-download.controller.js';
import { deleteDraftHandler, withdrawDisclosureHandler } from './controllers/disclosure-lifecycle.controller.js';
import {
  listNotificationsHandler,
  markNotificationReadHandler,
  markAllNotificationsReadHandler,
  deleteNotificationHandler,
  notificationStreamHandler
} from './controllers/notification.controller.js';
import { listAuditLogHandler } from './controllers/audit.controller.js';
import {
  decideCellReviewHandler,
  setPatentHearingHandler,
  getPatentWorkflowHandler,
  listMyOpenRevisionsHandler,
  listChatHandler,
  listCaseOverviewHandler,
  bulkAssignLegalHandler,
  postChatHandler,
  registerChatAttachmentHandler
} from './controllers/workflow.controller.js';
import {
  listInstitutesHandler,
  saveInstituteHandler,
  reorderInstitutesHandler,
  getAgentProfileHandler,
  saveAgentProfileHandler,
  uploadAgentSignatureHandler,
  removeAgentSignatureHandler,
  getAgentSignatureHandler,
  setFilingDetailsHandler,
  getForm2SpecificationHandler,
  saveForm2SpecificationHandler,
  addForm2DrawingHandler,
  deleteForm2DrawingHandler,
  getCasePartiesHandler,
  saveCasePartiesHandler,
  uploadPartySignatureHandler,
  importPastPatentHandler
} from './controllers/forms-foundation.controller.js';
import { downloadDossierHandler } from './controllers/dossier.controller.js';
import { listPatentReportHandler, exportPatentReportHandler, getPublicationDetailsHandler, setPublicationDetailsHandler } from './controllers/patent-report.controller.js';
import { analyticsHandler, calendarHandler, leaderboardHandler } from './controllers/insights.controller.js';
import {
  supportContentHandler, supportAdminHandler, sendSupportMessageHandler, replySupportMessageHandler, saveAnnouncementHandler, saveFaqItemHandler, uploadAnnouncementFileHandler, getAnnouncementFileHandler
} from './controllers/support.controller.js';
import {
  listLibraryHandler, getLibraryDocumentHandler, getLibraryFileHandler, saveLibraryDocumentHandler, uploadLibraryFileHandler, deleteLibraryDocumentHandler
} from './controllers/library.controller.js';
import {
  listCaseFormsHandler,
  downloadCaseFormHandler,
  getForm26Handler,
  saveForm26Handler,
  uploadForm26AssetHandler,
  deleteForm26AssetHandler,
  uploadForm26ApplicantSignatureHandler,
  deleteForm26ApplicantSignatureHandler,
  getFerReplyHandler,
  uploadFerReplyHandler,
  downloadFerReplyHandler,
  deleteFerReplyHandler,
  listStageDocumentsHandler,
  uploadStageDocumentHandler,
  downloadStageDocumentHandler,
  deleteStageDocumentHandler
} from './controllers/forms.controller.js';

export interface CreateAppOptions {
  readonly nonceStore?: INonceStore;
  readonly allowedClockSkewSeconds?: number;
  readonly dbPool?: Pool;
  readonly emailService?: EmailService;
  readonly authService?: AuthService;
  readonly quarantineStorage?: IQuarantineStorageAdapter;
  readonly scannerPool?: Pool;
  readonly scannerService?: AntivirusScannerService;
  readonly antivirusEngine?: AntivirusEngine;
  readonly realtimeHub?: RealtimeHub;
  readonly registerRateLimitMax?: number;
  readonly verifyRateLimitMax?: number;
  readonly resendRateLimitMax?: number;
  readonly forgotRateLimitMax?: number;
  readonly resetRateLimitMax?: number;
  readonly loginRateLimitMax?: number;
  readonly csrfRateLimitMax?: number;
  readonly csrfSecret?: string;
  readonly loginThrottle?: LoginThrottleStore;
  readonly trustProxy?: boolean | string | number | string[];
}

export function createApp(env: BackendEnv, options?: CreateAppOptions): Express {
  const app: Express = express();
  const nonceStore = options?.nonceStore ?? new InMemoryNonceStore();
  const emailService = options?.emailService ?? (env.SMTP_USER ? new EmailService(env) : undefined);

  // Configure Express Trust Proxy
  // Controls whether Express trusts X-Forwarded-* headers when resolving req.ip.
  // When false (default), req.ip is the direct socket remote address, preventing header spoofing.
  // When configured with trusted IPs/subnets, X-Forwarded-For is trusted ONLY when the immediate
  // connection arrives from a trusted proxy.
  const trustProxySetting = options?.trustProxy !== undefined
    ? parseTrustProxy(options.trustProxy)
    : parseTrustProxy(env.TRUST_PROXY);
  app.set('trust proxy', trustProxySetting);

  // Standard Security Headers
  app.use(helmet({
    contentSecurityPolicy: true,
    crossOriginEmbedderPolicy: true,
    referrerPolicy: { policy: 'no-referrer' }
  }));

  // CORS Policy
  app.use(cors({
    origin: env.CORS_ORIGIN,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Request-ID',
      'X-BFF-Signature',
      'X-BFF-Actor-ID',
      'X-BFF-Roles',
      'X-BFF-Timestamp',
      'X-BFF-Nonce',
      'X-BFF-Operation-Scope',
      'X-BFF-Body-Hash'
    ]
  }));

  // Raw stream body parser for binary/multipart attachment upload (up to 26MB)
  app.use('/api/v1/attachments/:id/upload', express.raw({
    type: () => true,
    limit: '26mb',
    verify: (req: Request, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    }
  }));

  // Same for the bytes of a stage-chat file (migration 020)
  app.use('/api/v1/chat-attachments/:id/upload', express.raw({
    type: () => true,
    limit: '26mb',
    verify: (req: Request, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    }
  }));

  // The agent's signature image (migration 022) and party inventor signatures (migration 040): raw bytes, small
  app.use(['/api/v1/agent-profile/signature', '/api/v1/patents/:id/parties/signature'], express.raw({
    type: () => true,
    limit: '1mb',
    verify: (req: Request, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    }
  }));

  // Form 2 drawing images & Form 26 stamp paper / PU signature: raw PNG/JPEG bytes, up to 6 MB
  app.use([
    '/api/v1/patents/:id/form2/drawings',
    '/api/v1/patents/:id/form26/stamp-paper',
    '/api/v1/patents/:id/form26/pu-signature',
    '/api/v1/patents/:id/form26/applicant-signature',
    '/api/v1/patents/:id/fer-reply',
    '/api/v1/patents/:id/stage-documents'
  ], express.raw({
    type: () => true,
    limit: '6mb',
    verify: (req: Request, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    }
  }));

  // A library document's or an announcement's file (migrations 028, 034): raw bytes, up to 15 MB
  app.use(['/api/v1/library/:id/file', '/api/v1/support/announcements/:id/file'], express.raw({
    type: () => true,
    limit: '16mb',
    verify: (req: Request, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    }
  }));

  // Body Parser with strict limit and raw body preservation for exact HMAC verification
  app.use(express.json({
    limit: '1mb',
    verify: (req: Request, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    }
  }));

  // Request ID and Timing Injection
  app.use(requestIdMiddleware);

  // Intentionally Public Health Check Endpoint (Gate A1 / P2.1)
  app.get('/health', async (_req: Request, res: Response) => {
    let dbStatus: 'connected' | 'disconnected' | 'not_configured' = 'not_configured';
    let isHealthy = true;

    if (options?.dbPool) {
      try {
        await options.dbPool.query('SELECT 1');
        dbStatus = 'connected';
      } catch {
        dbStatus = 'disconnected';
        isHealthy = false;
      }
    }

    const statusCode = isHealthy ? 200 : 503;
    res.status(statusCode).json({
      status: isHealthy ? 'healthy' : 'unhealthy',
      environment: env.NODE_ENV,
      database: dbStatus,
      timestamp: new Date().toISOString()
    });
  });

  // =========================================================================
  // CENTRALIZED PROTECTED ROUTER BOUNDARY
  // Every route mounted under this router is unconditionally verified by
  // the BFF assertion middleware. No individual route can accidentally omit it.
  // =========================================================================
  const protectedApiRouter = express.Router();

  // 1. Mandatory BFF Request Assertion & Operation Scope Verification
  protectedApiRouter.use(createBffAssertionMiddleware({
    sharedSecretHex: env.BFF_SHARED_SECRET,
    nonceStore,
    allowedClockSkewSeconds: options?.allowedClockSkewSeconds
  }));

  // Create Draft Disclosure (Gate P2 Stage 2B)
  protectedApiRouter.post('/drafts', createDraftHandler(options?.dbPool));

  // Update Draft Disclosure (Gate P2 Stage 2D)
  protectedApiRouter.patch('/drafts/:id', updateDraftHandler(options?.dbPool));

  // Submit Draft Disclosure (Gate P2 Stage 2E)
  protectedApiRouter.post('/drafts/:id/submit', submitDraftHandler(options?.dbPool));

  // List Disclosures (Student Dashboard - Gate P2 Stage 2G)
  protectedApiRouter.get('/disclosures', listDisclosuresHandler(options?.dbPool));

  // View Disclosure (Gate P2 Stage 2C)
  protectedApiRouter.get('/disclosures/:id/dossier/:format', downloadDossierHandler(options?.dbPool));
  protectedApiRouter.get('/disclosures/:id', getDisclosureHandler(options?.dbPool));

  // View Disclosure Attachments List
  protectedApiRouter.get('/disclosures/:id/attachments', getDisclosureAttachmentsHandler(options?.dbPool));

  // Attachments Upload Metadata
  protectedApiRouter.post('/attachments', createAttachmentHandler(options?.dbPool));

  // Attachment Binary Upload & Quarantine Scanning (Gate P2 Stage 2G.2)
  // Privilege separation: Scanner must never fall back to dbPool (ipr_app).
  // It requires either an explicitly injected scannerService or a dedicated scannerPool (ipr_scanner).
  // Durable private storage on disk; the in-memory adapter is used only by automated tests.
  const quarantineStorage = options?.quarantineStorage ?? (
    env.NODE_ENV === 'test'
      ? new InMemoryQuarantineStorage()
      : new FileSystemQuarantineStorage(env.STORAGE_ROOT ?? path.resolve(process.cwd(), 'storage'))
  );
  const scannerService = options?.scannerService ?? (
    options?.scannerPool
      ? new AntivirusScannerService(options.scannerPool, quarantineStorage, options.antivirusEngine ?? createAntivirusEngine(env))
      : undefined
  );
  const realtimeHub = options?.realtimeHub ?? new RealtimeHub();
  protectedApiRouter.post(
    '/attachments/:id/upload',
    uploadAttachmentContentHandler(options?.dbPool, quarantineStorage, scannerService)
  );
  protectedApiRouter.post(
    '/chat-attachments/:id/upload',
    uploadAttachmentContentHandler(options?.dbPool, quarantineStorage, scannerService, 'chat')
  );
  protectedApiRouter.post(
    '/attachments/:id/abandon',
    abandonAttachmentHandler(options?.dbPool, quarantineStorage)
  );

  // Delete a never-submitted draft (with its stored files) / withdraw a pending disclosure (migration 030)
  protectedApiRouter.delete('/drafts/:id', deleteDraftHandler(options?.dbPool, quarantineStorage));
  protectedApiRouter.post('/disclosures/:id/withdraw', withdrawDisclosureHandler(options?.dbPool));

  // Authorized download of scanned-clean attachments (migration 019)
  protectedApiRouter.get('/attachments/:id/download', downloadAttachmentHandler(options?.dbPool, quarantineStorage));

  // In-app notifications and the live stream (migration 019)
  protectedApiRouter.get('/notifications/stream', notificationStreamHandler(realtimeHub));
  protectedApiRouter.get('/notifications', listNotificationsHandler(options?.dbPool));
  protectedApiRouter.post('/notifications/read-all', markAllNotificationsReadHandler(options?.dbPool));
  protectedApiRouter.post('/notifications/:id/read', markNotificationReadHandler(options?.dbPool));
  protectedApiRouter.delete('/notifications/:id', deleteNotificationHandler(options?.dbPool));

  // Audit log viewer (Administrator, migration 019)
  protectedApiRouter.get('/audit-log', listAuditLogHandler(options?.dbPool));


  // Reviewer Assignment (Administrator - Gate P2 Stage 2G.4)
  protectedApiRouter.post('/disclosures/:id/assign-reviewer', assignDisclosureReviewerHandler(options?.dbPool));

  // Legal Clearance, Disclosure Legal Assignment/Takeover & Patent Applications
  protectedApiRouter.post('/disclosures/:id/legal-clearance', recordLegalClearanceHandler(options?.dbPool));
  protectedApiRouter.post('/disclosures/:id/legal-assignment', assignDisclosureLegalHandler(options?.dbPool));
  protectedApiRouter.post('/disclosures/:id/legal-takeover', adminTakeoverDisclosureLegalHandler(options?.dbPool));
  protectedApiRouter.get('/disclosures/:id/legal-assignment-history', getDisclosureLegalAssignmentHistoryHandler(options?.dbPool));
  protectedApiRouter.get('/patents', listPatentApplicationsHandler(options?.dbPool));
  protectedApiRouter.post('/patents', createPatentApplicationHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/assign-legal', assignPatentLegalOfficerHandler(options?.dbPool));
  protectedApiRouter.get('/admin/hearings', listUpcomingHearingsHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/stage-transition', recordPatentStageTransitionHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id', getPatentApplicationHandler(options?.dbPool));

  // Cell Review decisions, hearing date, stage chat (migration 020)
  protectedApiRouter.post('/patents/:id/cell-review', decideCellReviewHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/hearing', setPatentHearingHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/workflow', getPatentWorkflowHandler(options?.dbPool));
  protectedApiRouter.get('/revisions/mine', listMyOpenRevisionsHandler(options?.dbPool));
  protectedApiRouter.get('/case-overview', listCaseOverviewHandler(options?.dbPool));
  protectedApiRouter.post('/disclosures/bulk-legal-assignment', bulkAssignLegalHandler(options?.dbPool));
  protectedApiRouter.get('/disclosures/:id/chat', listChatHandler(options?.dbPool));
  protectedApiRouter.post('/disclosures/:id/chat', postChatHandler(options?.dbPool));
  protectedApiRouter.post('/disclosures/:id/chat/attachments', registerChatAttachmentHandler(options?.dbPool));

  // Institutes, patent-agent profile and case filing details (migration 022)
  protectedApiRouter.get('/institutes', listInstitutesHandler(options?.dbPool));
  protectedApiRouter.post('/institutes', saveInstituteHandler(options?.dbPool));
  protectedApiRouter.post('/institutes/reorder', reorderInstitutesHandler(options?.dbPool));
  protectedApiRouter.get('/agent-profile', getAgentProfileHandler(options?.dbPool));
  protectedApiRouter.put('/agent-profile', saveAgentProfileHandler(options?.dbPool));
  protectedApiRouter.get('/agent-profile/signature', getAgentSignatureHandler(options?.dbPool));
  protectedApiRouter.post('/agent-profile/signature', uploadAgentSignatureHandler(options?.dbPool, scannerService));
  protectedApiRouter.delete('/agent-profile/signature', removeAgentSignatureHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/filing-details', setFilingDetailsHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/form2', getForm2SpecificationHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/form2', saveForm2SpecificationHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/form2/drawings', addForm2DrawingHandler(options?.dbPool, scannerService));
  protectedApiRouter.post('/patents/:id/form2/drawings/:drawingId/delete', deleteForm2DrawingHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/parties', getCasePartiesHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/parties', saveCasePartiesHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/parties/signature', uploadPartySignatureHandler(options?.dbPool, scannerService));
  protectedApiRouter.post('/patents/import', importPastPatentHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/publication-details', getPublicationDetailsHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/publication-details', setPublicationDetailsHandler(options?.dbPool));
  protectedApiRouter.get('/reports/patents', listPatentReportHandler(options?.dbPool));
  protectedApiRouter.post('/reports/patents/export', exportPatentReportHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/forms', listCaseFormsHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/forms/:form/download', downloadCaseFormHandler(options?.dbPool, quarantineStorage));
  protectedApiRouter.get('/patents/:id/form26', getForm26Handler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/form26', saveForm26Handler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/form26/stamp-paper', uploadForm26AssetHandler('stampPaper', options?.dbPool, scannerService));
  protectedApiRouter.post('/patents/:id/form26/pu-signature', uploadForm26AssetHandler('puSignature', options?.dbPool, scannerService));
  protectedApiRouter.post('/patents/:id/form26/stamp-paper/delete', deleteForm26AssetHandler('stampPaper', options?.dbPool));
  protectedApiRouter.post('/patents/:id/form26/pu-signature/delete', deleteForm26AssetHandler('puSignature', options?.dbPool));
  protectedApiRouter.post('/patents/:id/form26/applicant-signature', uploadForm26ApplicantSignatureHandler(options?.dbPool, scannerService));
  protectedApiRouter.post('/patents/:id/form26/applicant-signature/delete', deleteForm26ApplicantSignatureHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/fer-reply', getFerReplyHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/fer-reply', uploadFerReplyHandler(options?.dbPool, scannerService));
  protectedApiRouter.get('/patents/:id/fer-reply/download', downloadFerReplyHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/fer-reply/delete', deleteFerReplyHandler(options?.dbPool));
  protectedApiRouter.get('/patents/:id/stage-documents', listStageDocumentsHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/stage-documents', uploadStageDocumentHandler(options?.dbPool, scannerService));
  protectedApiRouter.get('/patents/:id/stage-documents/:docType/download', downloadStageDocumentHandler(options?.dbPool));
  protectedApiRouter.post('/patents/:id/stage-documents/:docType/delete', deleteStageDocumentHandler(options?.dbPool));

  // Submitter tracking (migration 018): own disclosures and current patent stage
  protectedApiRouter.get('/tracking/mine', listMyPatentTrackingHandler(options?.dbPool));

  // Reporting & Role-Enforced CSV Export (Gate P2 Step 5)
  protectedApiRouter.get('/leaderboard', leaderboardHandler(options?.dbPool));
  protectedApiRouter.get('/calendar', calendarHandler(options?.dbPool));
  protectedApiRouter.get('/analytics', analyticsHandler(options?.dbPool));
  // Support (migration 027)
  protectedApiRouter.get('/support', supportContentHandler(options?.dbPool));
  protectedApiRouter.get('/support/admin', supportAdminHandler(options?.dbPool));
  protectedApiRouter.post('/support/messages', sendSupportMessageHandler(options?.dbPool));
  protectedApiRouter.post('/support/messages/:id/reply', replySupportMessageHandler(options?.dbPool));
  protectedApiRouter.post('/support/announcements', saveAnnouncementHandler(options?.dbPool));
  protectedApiRouter.post('/support/announcements/:id/file', uploadAnnouncementFileHandler(options?.dbPool, scannerService));
  protectedApiRouter.get('/support/announcements/:id/file', getAnnouncementFileHandler(options?.dbPool));
  protectedApiRouter.post('/support/faq', saveFaqItemHandler(options?.dbPool));
  // Resources and policy documents (migration 028)
  protectedApiRouter.get('/library', listLibraryHandler(options?.dbPool));
  protectedApiRouter.post('/library', saveLibraryDocumentHandler(options?.dbPool));
  protectedApiRouter.get('/library/:id', getLibraryDocumentHandler(options?.dbPool));
  protectedApiRouter.get('/library/:id/file', getLibraryFileHandler(options?.dbPool));
  protectedApiRouter.post('/library/:id/file', uploadLibraryFileHandler(options?.dbPool, scannerService));
  protectedApiRouter.delete('/library/:id', deleteLibraryDocumentHandler(options?.dbPool));
  protectedApiRouter.get('/reports/summary', getReportingSummaryHandler(options?.dbPool));
  protectedApiRouter.get('/reports/export/disclosures.csv', exportDisclosuresCsvHandler(options?.dbPool));

  // Administrator User Management (Migration 014)
  protectedApiRouter.get('/admin/users', listPortalUsersHandler(options?.dbPool));
  protectedApiRouter.post(
    '/admin/users',
    adminProvisionUserHandler(options?.dbPool, options?.authService, emailService, `${env.CORS_ORIGIN.split(',')[0].trim().replace(/\/$/, '')}/login`)
  );
  protectedApiRouter.patch('/admin/users/:id', adminUpdateUserHandler(options?.dbPool));

  // Public Authentication Endpoints (Registration & Email Verification - Gate P2 Stage 2F)
  let csrfSecret: string;
  if (options?.csrfSecret) {
    csrfSecret = options.csrfSecret;
  } else if (env.CSRF_SECRET) {
    csrfSecret = env.CSRF_SECRET;
  } else if (env.NODE_ENV !== 'production') {
    // Explicit, development/test-only fallback when CSRF_SECRET is omitted in local dev
    csrfSecret = crypto.createHmac('sha256', env.BFF_SHARED_SECRET)
      .update('DEVELOPMENT_ONLY_pu_ipr_pre_auth_csrf_salt')
      .digest('hex');
  } else {
    throw new Error('FATAL: CSRF_SECRET is required in production and must not be derived from other secrets.');
  }

  const authRouter = createAuthRouter({
    dbPool: options?.dbPool,
    emailService,
    corsOrigin: env.CORS_ORIGIN,
    appBaseUrl: resolveAppBaseUrl(env),
    authService: options?.authService,
    registerRateLimitMax: options?.registerRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 5),
    verifyRateLimitMax: options?.verifyRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 10),
    resendRateLimitMax: options?.resendRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 5),
    forgotRateLimitMax: options?.forgotRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 10),
    resetRateLimitMax: options?.resetRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 20),
    loginRateLimitMax: options?.loginRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 30),
    // Kept in the database so restarting the backend does not reset it (migration 036).
    loginThrottle: options?.loginThrottle ?? (env.NODE_ENV === 'test'
      ? new InMemoryLoginThrottleStore()
      : options?.dbPool ? new DatabaseLoginThrottleStore(options.dbPool) : undefined),
    csrfRateLimitMax: options?.csrfRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 30),
    csrfSecret,
    isProduction: env.NODE_ENV === 'production'
  });
  app.use('/api/v1/auth', authRouter);

  // Mount the centralized protected router under /api/v1
  app.use('/api/v1', protectedApiRouter);

  // 404 Handler (RFC 7807)
  app.use((req: Request, _res: Response, next: NextFunction) => {
    next(new AppError({
      statusCode: 404,
      code: 'ROUTE_NOT_FOUND',
      title: 'Not Found',
      detail: `Cannot ${req.method} ${req.path}`
    }));
  });

  // Global Centralized Error Handler (RFC 7807)
  app.use(globalErrorHandler);

  return app;
}
