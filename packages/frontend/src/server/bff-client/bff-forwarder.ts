import crypto from 'node:crypto';
import {
  buildCanonicalAssertionString,
  signCanonicalAssertion,
  computeSha256,
  OperationScope,
  ProblemDetails
} from '@ipr/shared';
import { ISessionProvider, BffSession } from '../session/session.interface';
import { validateCsrfForRequest } from '../csrf/csrf-service';

export interface BffForwarderConfig {
  readonly backendOrigin: string;
  readonly sharedSecretHex: string;
  readonly csrfSecret: string;
  readonly sessionProvider: ISessionProvider;
}

interface RouteWhitelistRule {
  readonly regex: RegExp;
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly scope: OperationScope;
  readonly mapToBackendPath: (match: RegExpMatchArray) => string;
  /** Long-lived server-sent-events response: passed through as a stream, never buffered. */
  readonly stream?: boolean;
}

/**
 * Whitelist of permitted BFF routes.
 * Strictly prevents open-proxy behavior and arbitrary backend URL forwarding.
 */
const BFF_ROUTE_WHITELIST: readonly RouteWhitelistRule[] = [
  {
    regex: /^\/disclosures$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: () => '/api/v1/disclosures'
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/attachments$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/attachments`
  },
  {
    regex: /^\/drafts\/([a-zA-Z0-9-]+)\/submit$/,
    method: 'POST',
    scope: 'OP_SUBMIT_DISCLOSURE',
    mapToBackendPath: (m) => `/api/v1/drafts/${m[1]}/submit`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}`
  },
  {
    regex: /^\/drafts$/,
    method: 'POST',
    scope: 'OP_CREATE_DRAFT',
    mapToBackendPath: () => '/api/v1/drafts'
  },
  {
    regex: /^\/drafts\/([a-zA-Z0-9-]+)$/,
    method: 'PUT',
    scope: 'OP_UPDATE_DRAFT',
    mapToBackendPath: (m) => `/api/v1/drafts/${m[1]}`
  },
  {
    regex: /^\/drafts\/([a-zA-Z0-9-]+)$/,
    method: 'PATCH',
    scope: 'OP_UPDATE_DRAFT',
    mapToBackendPath: (m) => `/api/v1/drafts/${m[1]}`
  },
  {
    regex: /^\/drafts\/([a-zA-Z0-9-]+)$/,
    method: 'DELETE',
    scope: 'OP_DELETE_DRAFT',
    mapToBackendPath: (m) => `/api/v1/drafts/${m[1]}`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/withdraw$/,
    method: 'POST',
    scope: 'OP_WITHDRAW_DISCLOSURE',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/withdraw`
  },
  {
    regex: /^\/attachments$/,
    method: 'POST',
    scope: 'OP_UPLOAD_ATTACHMENT',
    mapToBackendPath: () => '/api/v1/attachments'
  },
  {
    regex: /^\/attachments\/([a-zA-Z0-9-]+)\/upload$/,
    method: 'POST',
    scope: 'OP_UPLOAD_ATTACHMENT',
    mapToBackendPath: (m) => `/api/v1/attachments/${m[1]}/upload`
  },
  {
    regex: /^\/attachments\/([a-zA-Z0-9-]+)\/abandon$/,
    method: 'POST',
    scope: 'OP_ABANDON_ATTACHMENT',
    mapToBackendPath: (m) => `/api/v1/attachments/${m[1]}/abandon`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/assign-reviewer$/,
    method: 'POST',
    scope: 'OP_ASSIGN_REVIEWER',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/assign-reviewer`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/evaluate$/,
    method: 'POST',
    scope: 'OP_REVIEW_EVALUATION',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/evaluate`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/legal-clearance$/,
    method: 'POST',
    scope: 'OP_LEGAL_CLEARANCE',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/legal-clearance`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/legal-assignment$/,
    method: 'POST',
    scope: 'OP_ASSIGN_LEGAL_OFFICER',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/legal-assignment`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/legal-takeover$/,
    method: 'POST',
    scope: 'OP_ADMIN_LEGAL_TAKEOVER',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/legal-takeover`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/legal-assignment-history$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/legal-assignment-history`
  },
  {
    regex: /^\/patents$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: () => '/api/v1/patents'
  },
  {
    regex: /^\/patents$/,
    method: 'POST',
    scope: 'OP_CREATE_PATENT_APPLICATION',
    mapToBackendPath: () => '/api/v1/patents'
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/assign-legal$/,
    method: 'POST',
    scope: 'OP_ASSIGN_LEGAL_OFFICER',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/assign-legal`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/stage-transition$/,
    method: 'POST',
    scope: 'OP_TRANSITION_PATENT_STAGE',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/stage-transition`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}`
  },
  {
    // Submitter's own disclosures and current patent stage (migration 018).
    regex: /^\/tracking\/mine$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: () => '/api/v1/tracking/mine'
  },
  // ----- Platform foundations (migration 019) -----
  {
    regex: /^\/notifications\/stream$/,
    method: 'GET',
    scope: 'OP_VIEW_NOTIFICATIONS',
    mapToBackendPath: () => '/api/v1/notifications/stream',
    stream: true
  },
  {
    regex: /^\/notifications$/,
    method: 'GET',
    scope: 'OP_VIEW_NOTIFICATIONS',
    mapToBackendPath: () => '/api/v1/notifications'
  },
  {
    regex: /^\/notifications\/read-all$/,
    method: 'POST',
    scope: 'OP_MANAGE_NOTIFICATIONS',
    mapToBackendPath: () => '/api/v1/notifications/read-all'
  },
  {
    regex: /^\/notifications\/([a-zA-Z0-9-]+)\/read$/,
    method: 'POST',
    scope: 'OP_MANAGE_NOTIFICATIONS',
    mapToBackendPath: (m) => `/api/v1/notifications/${m[1]}/read`
  },
  {
    regex: /^\/notifications\/([a-zA-Z0-9-]+)$/,
    method: 'DELETE',
    scope: 'OP_MANAGE_NOTIFICATIONS',
    mapToBackendPath: (m) => `/api/v1/notifications/${m[1]}`
  },
  {
    regex: /^\/attachments\/([a-zA-Z0-9-]+)\/download$/,
    method: 'GET',
    scope: 'OP_DOWNLOAD_ATTACHMENT',
    mapToBackendPath: (m) => `/api/v1/attachments/${m[1]}/download`
  },
  {
    regex: /^\/audit-log$/,
    method: 'GET',
    scope: 'OP_VIEW_AUDIT_LOG',
    mapToBackendPath: () => '/api/v1/audit-log'
  },
  // ----- Cell Review, hearing date and stage chat (migration 020) -----
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/cell-review$/,
    method: 'POST',
    scope: 'OP_DECIDE_CELL_REVIEW',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/cell-review`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/hearing$/,
    method: 'POST',
    scope: 'OP_SET_PATENT_HEARING',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/hearing`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/workflow$/,
    method: 'GET',
    scope: 'OP_VIEW_PATENT_WORKFLOW',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/workflow`
  },
  {
    regex: /^\/revisions\/mine$/,
    method: 'GET',
    scope: 'OP_VIEW_PATENT_WORKFLOW',
    mapToBackendPath: () => '/api/v1/revisions/mine'
  },
  {
    regex: /^\/case-overview$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: () => '/api/v1/case-overview'
  },
  {
    regex: /^\/disclosures\/bulk-legal-assignment$/,
    method: 'POST',
    scope: 'OP_ASSIGN_LEGAL_OFFICER',
    mapToBackendPath: () => '/api/v1/disclosures/bulk-legal-assignment'
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/chat$/,
    method: 'GET',
    scope: 'OP_VIEW_PATENT_WORKFLOW',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/chat`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/chat$/,
    method: 'POST',
    scope: 'OP_PATENT_CHAT',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/chat`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/chat\/attachments$/,
    method: 'POST',
    scope: 'OP_PATENT_CHAT',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/chat/attachments`
  },
  {
    regex: /^\/chat-attachments\/([a-zA-Z0-9-]+)\/upload$/,
    method: 'POST',
    scope: 'OP_UPLOAD_CHAT_ATTACHMENT',
    mapToBackendPath: (m) => `/api/v1/chat-attachments/${m[1]}/upload`
  },
  // ----- Institutes, agent profile, filing details (migration 022) -----
  { regex: /^\/institutes$/, method: 'GET', scope: 'OP_VIEW_INSTITUTES', mapToBackendPath: () => '/api/v1/institutes' },
  { regex: /^\/institutes$/, method: 'POST', scope: 'OP_MANAGE_INSTITUTES', mapToBackendPath: () => '/api/v1/institutes' },
  { regex: /^\/institutes\/reorder$/, method: 'POST', scope: 'OP_MANAGE_INSTITUTES', mapToBackendPath: () => '/api/v1/institutes/reorder' },
  { regex: /^\/agent-profile$/, method: 'GET', scope: 'OP_VIEW_AGENT_PROFILE', mapToBackendPath: () => '/api/v1/agent-profile' },
  { regex: /^\/agent-profile$/, method: 'PUT', scope: 'OP_MANAGE_AGENT_PROFILE', mapToBackendPath: () => '/api/v1/agent-profile' },
  { regex: /^\/agent-profile\/signature$/, method: 'GET', scope: 'OP_VIEW_AGENT_PROFILE', mapToBackendPath: () => '/api/v1/agent-profile/signature' },
  { regex: /^\/agent-profile\/signature$/, method: 'POST', scope: 'OP_MANAGE_AGENT_PROFILE', mapToBackendPath: () => '/api/v1/agent-profile/signature' },
  { regex: /^\/agent-profile\/signature$/, method: 'DELETE', scope: 'OP_MANAGE_AGENT_PROFILE', mapToBackendPath: () => '/api/v1/agent-profile/signature' },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/filing-details$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/filing-details`
  },
  { regex: /^\/patents\/([a-zA-Z0-9-]+)\/publication-details$/, method: 'GET', scope: 'OP_GENERATE_FORMS', mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/publication-details` },
  { regex: /^\/patents\/([a-zA-Z0-9-]+)\/publication-details$/, method: 'POST', scope: 'OP_SET_FILING_DETAILS', mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/publication-details` },
  { regex: /^\/reports\/patents$/, method: 'GET', scope: 'OP_PATENT_REPORT', mapToBackendPath: () => '/api/v1/reports/patents' },
  { regex: /^\/reports\/patents\/export$/, method: 'POST', scope: 'OP_PATENT_REPORT', mapToBackendPath: () => '/api/v1/reports/patents/export' },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/forms$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/forms`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form2$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form2`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form2$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form2`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form2\/drawings$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form2/drawings`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form2\/drawings\/([a-zA-Z0-9-]+)\/delete$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form2/drawings/${m[2]}/delete`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26\/stamp-paper$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26/stamp-paper`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26\/pu-signature$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26/pu-signature`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26\/stamp-paper\/delete$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26/stamp-paper/delete`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26\/pu-signature\/delete$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26/pu-signature/delete`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26\/applicant-signature$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26/applicant-signature`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/form26\/applicant-signature\/delete$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/form26/applicant-signature/delete`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/fer-reply$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/fer-reply`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/fer-reply$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/fer-reply`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/fer-reply\/download$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/fer-reply/download`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/fer-reply\/delete$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/fer-reply/delete`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/stage-documents$/,
    method: 'GET',
    scope: 'OP_VIEW_PATENT_WORKFLOW',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/stage-documents`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/stage-documents$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/stage-documents`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/stage-documents\/([A-Z_]+)\/download$/,
    method: 'GET',
    scope: 'OP_VIEW_PATENT_WORKFLOW',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/stage-documents/${m[2]}/download`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/stage-documents\/([A-Z_]+)\/delete$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/stage-documents/${m[2]}/delete`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/parties$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/parties`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/parties$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/parties`
  },
  {
    regex: /^\/patents\/import$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: () => '/api/v1/patents/import'
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/parties\/signature$/,
    method: 'POST',
    scope: 'OP_SET_FILING_DETAILS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/parties/signature`
  },
  {
    regex: /^\/patents\/([a-zA-Z0-9-]+)\/forms\/([0-9]+)\/download$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: (m) => `/api/v1/patents/${m[1]}/forms/${m[2]}/download`
  },
  {
    regex: /^\/disclosures\/([a-zA-Z0-9-]+)\/dossier\/(pdf|docx)$/,
    method: 'GET',
    scope: 'OP_DOWNLOAD_DOSSIER',
    mapToBackendPath: (m) => `/api/v1/disclosures/${m[1]}/dossier/${m[2]}`
  },
  { regex: /^\/leaderboard$/, method: 'GET', scope: 'OP_VIEW_LEADERBOARD', mapToBackendPath: () => '/api/v1/leaderboard' },
  { regex: /^\/calendar$/, method: 'GET', scope: 'OP_VIEW_CALENDAR', mapToBackendPath: () => '/api/v1/calendar' },
  { regex: /^\/analytics$/, method: 'GET', scope: 'OP_VIEW_ANALYTICS', mapToBackendPath: () => '/api/v1/analytics' },
  { regex: /^\/support$/, method: 'GET', scope: 'OP_VIEW_SUPPORT', mapToBackendPath: () => '/api/v1/support' },
  { regex: /^\/support\/admin$/, method: 'GET', scope: 'OP_MANAGE_SUPPORT', mapToBackendPath: () => '/api/v1/support/admin' },
  { regex: /^\/support\/messages$/, method: 'POST', scope: 'OP_SEND_SUPPORT_MESSAGE', mapToBackendPath: () => '/api/v1/support/messages' },
  {
    regex: /^\/support\/messages\/([a-zA-Z0-9-]+)\/reply$/,
    method: 'POST',
    scope: 'OP_MANAGE_SUPPORT',
    mapToBackendPath: (m) => `/api/v1/support/messages/${m[1]}/reply`
  },
  { regex: /^\/support\/announcements$/, method: 'POST', scope: 'OP_MANAGE_SUPPORT', mapToBackendPath: () => '/api/v1/support/announcements' },
  { regex: /^\/support\/announcements\/([a-zA-Z0-9-]+)\/file$/, method: 'POST', scope: 'OP_MANAGE_SUPPORT', mapToBackendPath: (m) => `/api/v1/support/announcements/${m[1]}/file` },
  { regex: /^\/support\/announcements\/([a-zA-Z0-9-]+)\/file$/, method: 'GET', scope: 'OP_VIEW_SUPPORT', mapToBackendPath: (m) => `/api/v1/support/announcements/${m[1]}/file` },
  { regex: /^\/support\/faq$/, method: 'POST', scope: 'OP_MANAGE_SUPPORT', mapToBackendPath: () => '/api/v1/support/faq' },
  { regex: /^\/library$/, method: 'GET', scope: 'OP_VIEW_LIBRARY', mapToBackendPath: () => '/api/v1/library' },
  { regex: /^\/library$/, method: 'POST', scope: 'OP_MANAGE_LIBRARY', mapToBackendPath: () => '/api/v1/library' },
  { regex: /^\/library\/([a-zA-Z0-9-]+)$/, method: 'GET', scope: 'OP_VIEW_LIBRARY', mapToBackendPath: (m) => `/api/v1/library/${m[1]}` },
  { regex: /^\/library\/([a-zA-Z0-9-]+)$/, method: 'DELETE', scope: 'OP_MANAGE_LIBRARY', mapToBackendPath: (m) => `/api/v1/library/${m[1]}` },
  { regex: /^\/library\/([a-zA-Z0-9-]+)\/file$/, method: 'GET', scope: 'OP_VIEW_LIBRARY', mapToBackendPath: (m) => `/api/v1/library/${m[1]}/file` },
  { regex: /^\/library\/([a-zA-Z0-9-]+)\/file$/, method: 'POST', scope: 'OP_MANAGE_LIBRARY', mapToBackendPath: (m) => `/api/v1/library/${m[1]}/file` },
  {
    regex: /^\/reports\/summary$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: () => '/api/v1/reports/summary'
  },
  {
    regex: /^\/reports\/export\/disclosures\.csv$/,
    method: 'GET',
    scope: 'OP_VIEW_DISCLOSURE',
    mapToBackendPath: () => '/api/v1/reports/export/disclosures.csv'
  },
  {
    regex: /^\/admin\/hearings$/,
    method: 'GET',
    scope: 'OP_ADMIN_MANAGE_USERS',
    mapToBackendPath: () => '/api/v1/admin/hearings'
  },
  {
    regex: /^\/legal\/hearings$/,
    method: 'GET',
    scope: 'OP_GENERATE_FORMS',
    mapToBackendPath: () => '/api/v1/admin/hearings'
  },
  {
    regex: /^\/admin\/users$/,
    method: 'GET',
    scope: 'OP_ADMIN_MANAGE_USERS',
    mapToBackendPath: () => '/api/v1/admin/users'
  },
  {
    regex: /^\/admin\/users$/,
    method: 'POST',
    scope: 'OP_ADMIN_MANAGE_USERS',
    mapToBackendPath: () => '/api/v1/admin/users'
  },
  {
    regex: /^\/admin\/users\/([a-zA-Z0-9-]+)$/,
    method: 'PATCH',
    scope: 'OP_ADMIN_MANAGE_USERS',
    mapToBackendPath: (m) => `/api/v1/admin/users/${m[1]}`
  }
];

function createProblemResponse(
  status: number,
  code: string,
  title: string,
  detail: string,
  instance: string
): Response {
  const problem: ProblemDetails = {
    type: `https://ipr.paruluniversity.ac.in/errors/${code}`,
    title,
    status,
    detail,
    instance: instance.split('?')[0] || '/',
    code
  };
  return new Response(JSON.stringify(problem), {
    status,
    headers: {
      'Content-Type': 'application/problem+json'
    }
  });
}

export class BffForwarder {
  constructor(private readonly config: BffForwarderConfig) { }

  public async forwardRequest(request: Request, subpath: string): Promise<Response> {
    const url = new URL(request.url);
    const method = request.method.toUpperCase() as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

    // 1. Path traversal & sanitization check
    if (subpath.includes('..') || subpath.includes('\0') || subpath.includes('//')) {
      return createProblemResponse(
        400,
        'BFF_INVALID_PATH',
        'Invalid Path Traversal',
        'Requested path contains prohibited characters or traversal sequences.',
        url.pathname
      );
    }

    const normalizedSubpath = subpath.startsWith('/') ? subpath : `/${subpath}`;

    // 2. Route Whitelist Matching (Anti-Open Proxy)
    let matchedRule: RouteWhitelistRule | null = null;
    let matchResult: RegExpMatchArray | null = null;

    for (const rule of BFF_ROUTE_WHITELIST) {
      if (rule.method === method) {
        const match = normalizedSubpath.match(rule.regex);
        if (match) {
          matchedRule = rule;
          matchResult = match;
          break;
        }
      }
    }

    if (!matchedRule || !matchResult) {
      return createProblemResponse(
        404,
        'BFF_ROUTE_UNAUTHORIZED',
        'Route Not Permitted',
        `No authorized backend route mapping exists for ${method} ${normalizedSubpath}`,
        url.pathname
      );
    }

    // 3. Authenticate Session via Server-Side ISessionProvider
    let session: BffSession | null = null;
    try {
      session = await this.config.sessionProvider.getSession(request);
    } catch {
      return createProblemResponse(
        500,
        'BFF_SESSION_ERROR',
        'Session Resolution Error',
        'An error occurred while resolving server session.',
        url.pathname
      );
    }

    if (!session) {
      return createProblemResponse(
        401,
        'UNAUTHENTICATED',
        'Authentication Required',
        'No valid active session found. Please log in.',
        url.pathname
      );
    }

    if (session.mustChangePassword) {
      return createProblemResponse(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'Password Change Required',
        'You must change your temporary password before accessing protected operations.',
        url.pathname
      );
    }

    // 4. CSRF Protection for state-changing requests
    const csrfCheck = validateCsrfForRequest(request, session, this.config.csrfSecret);
    if (!csrfCheck.valid) {
      return createProblemResponse(
        403,
        'CSRF_TOKEN_INVALID',
        'CSRF Validation Failed',
        csrfCheck.reason || 'CSRF validation failed for state-changing request.',
        url.pathname
      );
    }

    // 5. Read body bytes and enforce maximum payload size (1MB default, 25MB for attachment upload)
    let bodyBytes = Buffer.alloc(0);
    if (['POST', 'PUT', 'PATCH'].includes(method)) {
      const arrayBuf = await request.arrayBuffer();
      bodyBytes = Buffer.from(arrayBuf);
      const isUpload = (matchedRule.scope === 'OP_UPLOAD_ATTACHMENT' || matchedRule.scope === 'OP_UPLOAD_CHAT_ATTACHMENT') && normalizedSubpath.endsWith('/upload');
      const maxPayloadBytes = isUpload ? 26214400 : 1048576;
      if (bodyBytes.length > maxPayloadBytes) {
        return createProblemResponse(
          413,
          'PAYLOAD_TOO_LARGE',
          'Payload Exceeds Limit',
          isUpload
            ? 'Request payload exceeds the maximum 25MB boundary limit.'
            : 'Request payload exceeds the maximum 1MB boundary limit.',
          url.pathname
        );
      }
    }

    const targetBackendPath = matchedRule.mapToBackendPath(matchResult);
    const bodyHash = computeSha256(bodyBytes);
    const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const nonce = crypto.randomBytes(16).toString('hex');
    const queryString = url.search.startsWith('?') ? url.search.slice(1) : url.search;

    // 6. Build 9-element canonical request string
    const canonicalString = buildCanonicalAssertionString({
      method,
      canonicalPath: targetBackendPath,
      queryParams: queryString,
      operationScope: matchedRule.scope,
      actorId: session.actorId,
      roles: session.roles,
      timestamp,
      nonce,
      bodyHash
    });

    // 7. Cryptographically sign canonical assertion using server-only secret
    const signature = signCanonicalAssertion(canonicalString, this.config.sharedSecretHex);

    // 8. Prepare forwarding headers (stripping browser-supplied internal assertions)
    const backendHeaders: Record<string, string> = {
      'Content-Type': request.headers.get('content-type') || 'application/json',
      'X-Request-ID': request.headers.get('x-request-id') || crypto.randomUUID(),
      // Injected server assertions:
      'X-BFF-Signature': signature,
      'X-BFF-Actor-ID': session.actorId,
      'X-BFF-Roles': session.roles.join(','),
      'X-BFF-Timestamp': timestamp,
      'X-BFF-Nonce': nonce,
      'X-BFF-Operation-Scope': matchedRule.scope,
      'X-BFF-Body-Hash': bodyHash
    };

    // 9. Dispatch to backend origin
    const backendUrl = `${this.config.backendOrigin}${targetBackendPath}${url.search}`;

    try {
      if (matchedRule.stream) {
        // Live event stream: forward the open connection as-is and close the backend side when the browser leaves.
        const upstream = await fetch(backendUrl, {
          method,
          headers: { ...backendHeaders, Accept: 'text/event-stream' },
          signal: request.signal,
          cache: 'no-store'
        });
        if (!upstream.ok || !upstream.body) {
          return new Response(await upstream.arrayBuffer(), {
            status: upstream.status,
            headers: { 'Content-Type': upstream.headers.get('content-type') || 'application/json' }
          });
        }
        return new Response(upstream.body, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no'
          }
        });
      }

      const backendRes = await fetch(backendUrl, {
        method,
        headers: backendHeaders,
        body: ['POST', 'PUT', 'PATCH'].includes(method) ? bodyBytes : undefined
      });

      const responseBody = await backendRes.arrayBuffer();
      const clientResponseHeaders = new Headers();

      backendRes.headers.forEach((val, key) => {
        // Strip sensitive internal backend transport headers before replying to client
        if (!key.toLowerCase().startsWith('x-bff-')) {
          clientResponseHeaders.set(key, val);
        }
      });

      return new Response(responseBody, {
        status: backendRes.status,
        headers: clientResponseHeaders
      });
    } catch {
      return createProblemResponse(
        502,
        'BAD_GATEWAY',
        'Backend Service Unavailable',
        'Failed to connect to the backend API service.',
        url.pathname
      );
    }
  }
}
