import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Gate B1 SQL Migrations Static Verification', () => {
  const migrationsDir = path.resolve(__dirname, '../migrations');

  const expectedFiles = [
    '001_roles_schemas.sql',
    '002_foundational_tables.sql',
    '003_constraints_indexes.sql',
    '004_auth_internal_routines.sql',
    '005_institutional_gateways.sql',
    '006_grants_privileges.sql',
    '007_authentication.sql',
    '008_pidcs_partial_update.sql',
    '009_verification_resend.sql',
    '010_disclosure_queries.sql',
    '011_consent_and_attachment_remediation.sql',
    '012_auth_order_and_existence_oracle_remediation.sql',
    '013_self_registration_student_faculty.sql',
    '014_admin_user_mgmt_legal_classification.sql',
    '015_admin_user_update_safeguards.sql',
    '016_disclosure_legal_assignments_and_admin_oversight.sql',
    '017_remove_student_disclosure_share_gate.sql',
    '018_patent_workflow_cell_review_stages.sql',
    '019_platform_foundations.sql',
    '020_workflow_decisions_hearing_chat.sql',
    '021_case_overview_bulk_assign.sql',
    '022_institutes_agent_profile_filing.sql',
    '023_case_form_data.sql',
    '024_dossier.sql',
    '025_leaderboard_analytics.sql',
    '026_calendar_events.sql',
    '027_support.sql',
    '028_library.sql',
    '029_stage_reminders.sql',
    '030_withdraw_delete_disclosure.sql',
    '031_form_inventor_signatures.sql',
    '032_password_reset.sql',
    '033_tracking_number_prefix.sql',
    '034_announcement_files.sql',
    '035_patent_reports.sql',
    '036_login_protection.sql',
    '037_form2_complete_specification.sql',
    '038_case_parties_override.sql',
    '039_auto_assign_sole_internal_legal.sql',
    '040_case_inventors_and_signatures.sql',
    '041_import_past_patent.sql',
    '042_workflow_stage_notes.sql'
  ];

  it('should contain all 23 required migration files in the expected order', () => {
    const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    expect(files).toEqual(expectedFiles);
  });

  it('032_password_reset.sql: hashed single-use expiring tokens, reachable only through the gateways', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '032_password_reset.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain("INTERVAL '30 minutes'");
    expect(content).toContain("INTERVAL '2 minutes'");
    expect(content).toContain('t.used_at IS NULL');
    expect(content).toContain('PERFORM auth_internal.change_password_v1');
    expect(content).not.toMatch(/GRANT[^;]*password_reset_tokens[^;]*ipr_app/i);
    for (const fn of ['create_password_reset_v1(VARCHAR, VARCHAR)', 'complete_password_reset_v1(VARCHAR, TEXT)']) {
      expect(content).toContain(`ALTER FUNCTION auth_internal.${fn} OWNER TO ipr_definer;`);
      expect(content).toContain(`REVOKE ALL ON FUNCTION auth_internal.${fn} FROM PUBLIC;`);
    }
  });

  it('033_tracking_number_prefix.sql: changes only the prefix, for new and issued numbers, leaving the audit log alone', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '033_tracking_number_prefix.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain("replace(pg_get_functiondef(v_fn.oid), ':= ''IPR-'' ||', ':= ''P-'' ||')");
    for (const table of ['public.disclosures', 'public.support_messages', 'public.notifications', 'public.outbox_tasks']) {
      expect(content).toContain(`UPDATE ${table}`);
    }
    expect(content).not.toMatch(/(UPDATE|DELETE FROM)\s+public\.audit_log/);
  });

  it('018_patent_workflow_cell_review_stages.sql: approved 7-stage lifecycle, Cell Review on assignment, submitter tracking', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '018_patent_workflow_cell_review_stages.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    // Stage vocabulary and strict order
    expect(content).toContain("current_stage IN ('CELL_REVIEW', 'DRAFTING', 'FILING', 'PUBLISHING', 'FER', 'HEARING', 'GRANTED', 'REJECTED', 'ABANDONED')");
    expect(content).toContain("SET DEFAULT 'CELL_REVIEW'");
    for (const [from, to] of [['CELL_REVIEW', 'DRAFTING'], ['DRAFTING', 'FILING'], ['FILING', 'PUBLISHING'], ['PUBLISHING', 'FER'], ['FER', 'HEARING'], ['HEARING', 'GRANTED']]) {
      expect(content).toMatch(new RegExp(String.raw`\('${from}',\s*'${to}'\)`));
    }
    expect(content).not.toMatch(/\('FER',\s*'GRANTED'\)/);
    // Legacy mapping is audited
    expect(content).toContain('PATENT_STAGE_VOCABULARY_MIGRATED');
    // Cell Review replaces legal clearance; assignment starts the case
    expect(content).not.toContain('CLEARED legal clearance');
    expect(content).toContain('auth_internal.start_patent_cell_review_v1(');
    expect(content).toContain("Legal can only be assigned to SUBMITTED disclosures");
    // Legal stage changes require the active assignment
    expect(content).toContain('auth_internal.is_active_legal_assignee_v1(v_app.disclosure_id, v_actor_id)');
    // Submitter tracking: own disclosures only, existing scope, least privilege
    expect(content).toContain('public.list_my_patent_tracking_v1(p_assertion JSONB)');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_VIEW_DISCLOSURE')");
    expect(content).toContain("ARRAY['Student', 'Faculty']");
    expect(content).toContain('WHERE d.primary_inventor_id = v_actor_id');
    expect(content).toContain('REVOKE ALL ON FUNCTION auth_internal.start_patent_cell_review_v1(UUID, UUID, UUID, TEXT) FROM PUBLIC;');
    expect(content).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+auth_internal\.start_patent_cell_review_v1[^;]*TO\s+ipr_app/i);
    for (const fn of [
      'public.assign_disclosure_legal_v1(JSONB, UUID, UUID, VARCHAR, TEXT)',
      'public.admin_takeover_disclosure_legal_v1(JSONB, UUID, TEXT)',
      'public.create_patent_application_v1(JSONB, UUID, UUID)',
      'public.record_patent_stage_transition_v2(JSONB, UUID, VARCHAR, TEXT)',
      'public.list_my_patent_tracking_v1(JSONB)'
    ]) {
      expect(content).toContain(`ALTER FUNCTION ${fn} OWNER TO ipr_definer;`);
      expect(content).toContain(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC;`);
      expect(content).toContain(`GRANT EXECUTE ON FUNCTION ${fn} TO ipr_app;`);
    }
    expect(content).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE|DELETE)\s+ON\s+(TABLE\s+)?[^\n;]*TO\s+ipr_app/i);
  });

  it('019_platform_foundations.sql: notifications, append-only audit log, event triggers, download authorization', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '019_platform_foundations.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).not.toContain('SPLICE');

    // Tables are owned by ipr_admin and never granted to the application role
    for (const table of ['public.notifications', 'public.audit_log']) {
      expect(content).toContain(`ALTER TABLE ${table} OWNER TO ipr_admin;`);
      expect(content).not.toMatch(new RegExp(`GRANT[^;]*ON TABLE ${table.replace('.', '\\.')}[^;]*TO ipr_app`, 'i'));
    }
    // Audit log is append-only
    expect(content).toContain('BEFORE UPDATE OR DELETE ON public.audit_log');
    expect(content).toContain('BEFORE TRUNCATE ON public.audit_log');
    expect(content).toContain('AUDIT_LOG_IMMUTABLE');

    // Events are wired by triggers and queue emails in the outbox
    for (const trigger of ['trg_disclosure_submitted', 'trg_patent_stage_changed', 'trg_legal_assignment_created', 'trg_legal_assignment_ended', 'trg_user_created', 'trg_user_updated', 'trg_attachment_registered', 'trg_attachment_scanned']) {
      expect(content).toContain(`CREATE TRIGGER ${trigger}`);
    }
    expect(content).toContain("'SEND_EMAIL'");
    expect(content).toContain("pg_notify('ipr_events'");
    expect(content).toContain("set_config('ipr.actor_id', v_actor_id::text, true)");

    // New gateways: scoped, owned by ipr_definer, executable by ipr_app only
    const gateways: Array<[string, string]> = [
      ['public.list_my_notifications_v1(JSONB, INTEGER, INTEGER, BOOLEAN)', 'OP_VIEW_NOTIFICATIONS'],
      ['public.mark_notification_read_v1(JSONB, UUID)', 'OP_MANAGE_NOTIFICATIONS'],
      ['public.mark_all_notifications_read_v1(JSONB)', 'OP_MANAGE_NOTIFICATIONS'],
      ['public.delete_notification_v1(JSONB, UUID)', 'OP_MANAGE_NOTIFICATIONS'],
      ['public.list_audit_log_v1(JSONB, VARCHAR, VARCHAR, VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, INTEGER)', 'OP_VIEW_AUDIT_LOG'],
      ['public.authorize_attachment_download_v1(JSONB, UUID)', 'OP_DOWNLOAD_ATTACHMENT']
    ];
    for (const [fn, scope] of gateways) {
      expect(content).toContain(`ALTER FUNCTION ${fn} OWNER TO ipr_definer;`);
      expect(content).toContain(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC;`);
      expect(content).toContain(`GRANT EXECUTE ON FUNCTION ${fn} TO ipr_app;`);
      expect(content).toContain(`'${scope}'`);
    }
    expect(content).toContain("auth_internal.verify_actor_role_context(v_actor_id, 'Administrator')");
    // Helpers are internal: never granted to ipr_app
    expect(content).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+auth_internal\.(notify_user_v1|write_audit_v1|queue_email_v1)[^;]*TO\s+ipr_app/i);
    // Downloads: CLEAN only, audited, Legal only while actively assigned
    expect(content).toContain("v_att.scan_status <> 'CLEAN'");
    expect(content).toContain("'ATTACHMENT_DOWNLOADED'");
    expect(content).toContain('auth_internal.is_active_legal_assignee_v1(');
    expect(content).not.toMatch(/assigned_legal_officer_id\s*=\s*v_actor_id/);
  });

  it('017_remove_student_disclosure_share_gate.sql: should remove share gating while retaining submission security', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '017_remove_student_disclosure_share_gate.sql'), 'utf-8');
    expect(content).toContain('ALTER COLUMN share_basis_points DROP NOT NULL');
    expect(content).toContain('DROP CONSTRAINT IF EXISTS chk_inventor_consents_share');
    expect(content).toContain('auth_internal.verify_and_consume_request_assertion_v1');
    expect(content).toContain('Only the primary inventor may submit this disclosure');
    expect(content).not.toContain('Total inventor share must equal exactly 10,000');
  });

  it('016_disclosure_legal_assignments_and_admin_oversight.sql: should enforce partial unique index, Legal assignment scope, and ipr_definer security', () => {
    const content = fs.readFileSync(
      path.join(migrationsDir, '016_disclosure_legal_assignments_and_admin_oversight.sql'),
      'utf-8'
    );
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain('idx_disclosure_legal_assignments_one_active');
    expect(content).toContain("WHERE status = 'ACTIVE'");
    for (const fn of [
      'public.assign_disclosure_legal_v1(JSONB, UUID, UUID, VARCHAR, TEXT)',
      'public.admin_takeover_disclosure_legal_v1(JSONB, UUID, TEXT)',
      'public.get_disclosure_legal_assignment_history_v1(JSONB, UUID)',
      'public.record_legal_clearance_v1(JSONB, UUID, VARCHAR, TEXT)',
      'public.list_disclosures_v1(JSONB)',
      'public.get_disclosure_v1(JSONB, UUID)',
      'public.create_patent_application_v1(JSONB, UUID, UUID)',
      'public.assign_patent_legal_officer_v1(JSONB, UUID, UUID)',
      'public.list_patent_applications_v1(JSONB, VARCHAR, UUID, INTEGER, INTEGER)'
    ]) {
      expect(content).toContain(`ALTER FUNCTION ${fn} OWNER TO ipr_definer;`);
      expect(content).toContain(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC;`);
      expect(content).toContain(`GRANT EXECUTE ON FUNCTION ${fn} TO ipr_app;`);
    }
  });

  it('015_admin_user_update_safeguards.sql: should enforce FORBIDDEN_LAST_ADMIN and ipr_definer security', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '015_admin_user_update_safeguards.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain('FORBIDDEN_LAST_ADMIN');
    expect(content).toContain("pg_advisory_xact_lock(hashtext('auth_internal.active_administrators'))");
    expect(content).toContain("'action_type', 'ADMIN_USER_UPDATED'");
    expect(content).toContain("'outcome', 'SUCCESS'");
    expect(content).toContain('ALTER FUNCTION auth_internal.admin_update_user_v1(JSONB, UUID, TEXT[], VARCHAR, VARCHAR) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION auth_internal.admin_update_user_v1(JSONB, UUID, TEXT[], VARCHAR, VARCHAR) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION auth_internal.admin_update_user_v1(JSONB, UUID, TEXT[], VARCHAR, VARCHAR) TO ipr_app;');
  });

  it('014_admin_user_mgmt_legal_classification.sql: should enforce legal_classification, must_change_password, and ipr_definer security', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '014_admin_user_mgmt_legal_classification.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain('chk_portal_users_legal_classification');
    expect(content).toContain('must_change_password BOOLEAN NOT NULL DEFAULT FALSE');
    expect(content).toContain('PASSWORD_CHANGE_REQUIRED');
    for (const fn of [
      'auth_internal.list_portal_users_v1(JSONB, TEXT, VARCHAR, VARCHAR, INTEGER, INTEGER, VARCHAR)',
      'auth_internal.admin_provision_user_v1(JSONB, VARCHAR, VARCHAR, TEXT, TEXT[], VARCHAR)',
      'auth_internal.admin_update_user_v1(JSONB, UUID, TEXT[], VARCHAR, VARCHAR)',
      'auth_internal.change_password_v1(UUID, TEXT)'
    ]) {
      expect(content).toContain(`ALTER FUNCTION ${fn} OWNER TO ipr_definer;`);
      expect(content).toContain(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC;`);
      expect(content).toContain(`GRANT EXECUTE ON FUNCTION ${fn} TO ipr_app;`);
    }
    expect(content).toContain('REVOKE CREATE ON SCHEMA auth_internal FROM ipr_definer;');
  });

  it('013_self_registration_student_faculty.sql: should restrict self-registration to Student/Faculty with ipr_definer security', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '013_self_registration_student_faculty.sql'), 'utf-8');
    expect(content).toContain('CREATE OR REPLACE FUNCTION auth_internal.register_user_v1');
    expect(content).toContain("p_role NOT IN ('Student', 'Faculty')");
    expect(content).toContain('FORBIDDEN_ROLE');
    expect(content).toContain('OWNER TO ipr_definer');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION auth_internal.register_user_v1(VARCHAR, VARCHAR, TEXT, VARCHAR) TO ipr_app;');
  });

  it('012_auth_order_and_existence_oracle_remediation.sql: should enforce ownership before state check, eliminate non-admin UUID oracle, and preserve security properties', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '012_auth_order_and_existence_oracle_remediation.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');

    // Ownership check must precede DRAFT status check in submit_initial_disclosure_v3
    const ownershipIdx = content.indexOf('IF v_disclosure.primary_inventor_id IS DISTINCT FROM v_actor_id THEN');
    const draftIdx = content.indexOf("IF v_disclosure.status != 'DRAFT' THEN");
    expect(ownershipIdx).toBeGreaterThan(-1);
    expect(draftIdx).toBeGreaterThan(ownershipIdx);

    // All 4 replacement functions must preserve security properties
    for (const fn of [
      'public.submit_initial_disclosure_v3(JSONB, UUID)',
      'public.get_disclosure_v1(JSONB, UUID)',
      'public.get_disclosure_consents_v1(JSONB, UUID)',
      'public.get_disclosure_attachments_v1(JSONB, UUID)'
    ]) {
      expect(content).toContain(`ALTER FUNCTION ${fn} OWNER TO ipr_definer;`);
      expect(content).toContain(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC;`);
      expect(content).toContain(`GRANT EXECUTE ON FUNCTION ${fn} TO ipr_app;`);
    }
    expect(content).toContain('SET search_path = pg_catalog, auth_internal, public, pg_temp');
    expect(content).toContain("IF 'Administrator' = ANY(v_roles) THEN");
  });

  it('001_roles_schemas.sql: should define roles, schemas, extensions, dynamic database lockdown, and fail visibly on error', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '001_roles_schemas.sql'), 'utf-8');

    expect(content).toContain('ipr_admin');
    expect(content).toContain('ipr_definer');
    expect(content).toContain('ipr_app');
    expect(content).toContain('ipr_scanner');
    expect(content).toContain('ipr_worker');
    expect(content).toContain('CREATE SCHEMA IF NOT EXISTS auth_internal');
    expect(content).toContain('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');
    expect(content).toContain('REVOKE CREATE ON SCHEMA public FROM PUBLIC, ipr_app, ipr_scanner, ipr_worker');
    expect(content).toContain('GRANT USAGE ON SCHEMA public TO ipr_app, ipr_scanner, ipr_worker, ipr_definer');

    // Dynamic SQL for database-level grants/revokes
    expect(content).toContain('current_database()');
    expect(content).not.toContain('ON DATABASE CURRENT_DATABASE()');

    // Role membership grant without broad silent exception catch
    expect(content).toContain("GRANT ipr_admin, ipr_definer TO");
    expect(content).not.toContain('EXCEPTION WHEN OTHERS THEN');
  });

  it('002_foundational_tables.sql: should create all required relational tables with ipr_admin ownership, scanner bindings, and no hard deletes', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '002_foundational_tables.sql'), 'utf-8');

    const expectedTables = [
      'public.portal_users',
      'public.tracking_number_counters',
      'public.disclosures',
      'public.attachments',
      'public.inventor_consents',
      'public.attachment_scan_tokens',
      'public.patent_applications',
      'public.patent_stage_history',
      'public.patent_stage_allowed_transitions',
      'public.outbox_messages',
      'public.outbox_tasks',
      'auth_internal.consumed_assertion_nonces',
      'auth_internal.system_secrets',
    ];

    for (const table of expectedTables) {
      expect(content).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
      expect(content).toContain(`ALTER TABLE ${table} OWNER TO ipr_admin;`);
    }

    // Scanner token immutable binding columns
    expect(content).toContain('expected_storage_path');
    expect(content).toContain('expected_sha256_hash');

    // Reviewer/clearance columns and external inventor support
    expect(content).toContain('assigned_reviewer_id');
    expect(content).toContain('review_status');
    expect(content).toContain('legal_clearance_status');
    expect(content).toContain('is_external');
    expect(content).toContain('signature_evidence_id');

    // No hard deletes (no ON DELETE CASCADE)
    expect(content).not.toContain('ON DELETE CASCADE');
  });

  it('003_constraints_indexes.sql: should enforce composite FK (D-1), evidence uniqueness, and external/internal consent indexes (C-1)', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '003_constraints_indexes.sql'), 'utf-8');

    // D-1 composite key order and deferral
    expect(content).toContain('CONSTRAINT uq_patent_stage_history_composite UNIQUE (patent_application_id, id)');
    expect(content).toContain('CONSTRAINT fk_patent_current_history');
    expect(content).toContain('FOREIGN KEY (id, current_history_id)');
    expect(content).toContain('REFERENCES public.patent_stage_history (patent_application_id, id)');
    expect(content).toContain('DEFERRABLE INITIALLY DEFERRED');

    // Evidence uniqueness (prevents attachment sharing across multiple consents)
    expect(content).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_consent_signature_evidence');

    // C-1 partial unique indexes for internal and external inventors
    expect(content).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_internal_inventor_active_consent');
    expect(content).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_external_inventor_active_consent');
    expect(content).toContain("WHERE is_external = FALSE AND status IN ('PENDING', 'VERIFIED')");
    expect(content).toContain("WHERE is_external = TRUE AND status IN ('PENDING', 'VERIFIED')");

    // Replay protection index
    expect(content).toContain('idx_consumed_nonces_expires');
    expect(content).toContain('idx_outbox_tasks_claiming');
  });

  it('004_auth_internal_routines.sql: should implement truly constant-time comparison and cryptographic assertion verification', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '004_auth_internal_routines.sql'), 'utf-8');

    // Constant time comparison without early exit
    expect(content).toContain('auth_internal.secure_compare_hex_v2');
    expect(content).toContain('max_len');
    expect(content).toContain('FOR i IN 1..max_len LOOP');

    // Role assertions against portal_users
    expect(content).toContain('auth_internal.verify_actor_role_context');
    expect(content).toContain('auth_internal.verify_actor_any_role_context');
    expect(content).toContain('auth_internal.consume_assertion_nonce');

    // Cryptographic assertion verification
    expect(content).toContain('auth_internal.verify_and_consume_request_assertion_v1');
    expect(content).toContain('v_canonical_string');
    expect(content).toContain('public.hmac(');
    expect(content).toContain("WHERE key_name = 'bff_assertion_key'");

    // Definer security attributes
    expect(content).toContain('SECURITY DEFINER');
    expect(content).toContain('SET search_path = pg_catalog, auth_internal, public, pg_temp');
    expect(content).toContain('OWNER TO ipr_definer');
  });

  it('005_institutional_gateways.sql: should implement full mutation & read gateways, scanner integrity, and outbox recovery', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '005_institutional_gateways.sql'), 'utf-8');

    // Definer attributes
    expect(content).toContain('SECURITY DEFINER');
    expect(content).toContain('SET search_path = pg_catalog, auth_internal, public, pg_temp');
    expect(content).toContain('OWNER TO ipr_definer');

    // B-2: Tracking Number Allocation with UTC & gen_random_bytes
    expect(content).toContain('submit_initial_disclosure_v3');
    // Tracking number format & uppercase alphanumeric 36-char suffix generator (Requirement 7)
    expect(content).toContain("AT TIME ZONE 'UTC'");
    expect(content).toContain('gen_random_bytes(16)');
    expect(content).toContain('FOR UPDATE');
    expect(content).toContain('public.tracking_number_counters');
    expect(content).toContain('IPR-');
    expect(content).toContain("'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'");

    // Specification-category attachment requirement (Requirement 8)
    expect(content).toContain('v_spec_attachment_count');
    expect(content).toContain('consent evidence does not satisfy this requirement');

    // Authoritative Operation Scopes (Requirement 3: matching backend scope registry)
    expect(content).toContain('OP_SUBMIT_DISCLOSURE');
    expect(content).toContain('OP_CREATE_DRAFT');
    expect(content).toContain('OP_UPDATE_DRAFT');
    expect(content).toContain('OP_UPLOAD_ATTACHMENT');
    expect(content).toContain('OP_CREATE_CONSENT');
    expect(content).toContain('OP_VERIFY_CONSENT');
    expect(content).toContain('OP_REVOKE_CONSENT');
    expect(content).toContain('OP_ASSIGN_REVIEWER');
    expect(content).toContain('OP_LEGAL_CLEARANCE');
    expect(content).toContain('OP_CREATE_PATENT_APPLICATION');
    expect(content).toContain('OP_ASSIGN_LEGAL_OFFICER');
    expect(content).toContain('OP_TRANSITION_PATENT_STAGE');
    expect(content).toContain('OP_VIEW_DISCLOSURE');

    // Administrator least privilege checks (inventor drafting/submission restricted to Student & Faculty)
    expect(content).toMatch(/submit_initial_disclosure_v3[\s\S]*?ARRAY\['Student',\s*'Faculty'\]/);
    expect(content).toMatch(/create_draft_disclosure_v1[\s\S]*?ARRAY\['Student',\s*'Faculty'\]/);
    expect(content).toMatch(/update_draft_disclosure_v1[\s\S]*?ARRAY\['Student',\s*'Faculty'\]/);
    expect(content).toMatch(/assign_disclosure_reviewer_v1[\s\S]*?verify_actor_role_context\(v_actor_id,\s*'Administrator'\)/);
    expect(content).toMatch(/record_legal_clearance_v1[\s\S]*?verify_actor_role_context\(v_actor_id,\s*'Legal'\)/);
    expect(content).toMatch(/create_patent_application_v1[\s\S]*?ARRAY\['Administrator',\s*'Legal'\]/);
    expect(content).toContain("v_disclosure.legal_clearance_status != 'CLEARED'");
    expect(content).toContain("DUPLICATE_APPLICATION: An active patent application is already in FILING_PREPARATION");
    expect(content).toMatch(/assign_patent_legal_officer_v1[\s\S]*?verify_actor_role_context\(v_actor_id,\s*'Administrator'\)/);
    expect(content).toMatch(/record_patent_stage_transition_v2[\s\S]*?ARRAY\['Legal',\s*'Administrator'\]/);
    expect(content).toMatch(/record_patent_stage_transition_v2[\s\S]*?'Administrator'\s*=\s*ANY\(v_actor_roles\)[\s\S]*?'Legal'\s*=\s*ANY\(v_actor_roles\)/);

    // Missing mutation gateways
    expect(content).toContain('create_draft_disclosure_v1');
    expect(content).toContain('update_draft_disclosure_v1');
    expect(content).toContain('create_attachment_metadata_v1');
    expect(content).toContain('assign_patent_legal_officer_v1');

    // Restricted read gateways & Revoked co-inventor protection (Requirement 3 & 4)
    expect(content).toContain('get_disclosure_v1');
    expect(content).toContain('get_patent_application_v1');
    expect(content).toContain('get_attachment_metadata_v1');
    expect(content).toContain("AND status IN ('PENDING', 'VERIFIED')");
    expect(content).toContain('Actor not authorized to read attachments for disclosure');

    // Consent evidence binding and concurrency-safe verification (Requirement 5)
    expect(content).toContain('verify_inventor_consent_v1');
    expect(content).toContain('WHERE signature_evidence_id = p_evidence_attachment_id');
    expect(content).toContain('FOR UPDATE');

    // Scanner integrity: binds expected path and SHA256 checksum & PENDING_SCAN state (Requirement 6)
    expect(content).toContain('record_antivirus_scan_result_v5');
    expect(content).toContain("SESSION_USER != 'ipr_scanner'");
    expect(content).toContain('p_scanned_sha256');
    expect(content).toContain('p_scanned_storage_path');
    expect(content).toContain("v_attachment.scan_status != 'PENDING_SCAN'");

    // Outbox: dedicated worker execution boundary & bounded retries (Requirement 2 & 10)
    expect(content).toContain('claim_outbox_tasks_v1');
    expect(content).toContain("SESSION_USER != 'ipr_worker'");
    expect(content).toContain('out_task_id');
    expect(content).toContain('renew_outbox_task_lease_v1');
    expect(content).toContain('complete_outbox_task_v1');
    expect(content).toContain('fail_outbox_task_v1');
    expect(content).toContain('EXPIRED_LEASE_MAX_RETRIES_EXCEEDED');
  });

  it('006_grants_privileges.sql: should grant exact pgcrypto and table privileges to ipr_definer and enforce least privilege', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '006_grants_privileges.sql'), 'utf-8');

    // Dedicated ipr_worker role creation
    expect(content).toContain("CREATE ROLE ipr_worker");

    // Table DML strictly revoked from runtime roles
    expect(content).toContain('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, ipr_app, ipr_scanner, ipr_worker');
    expect(content).toContain('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, ipr_app, ipr_scanner, ipr_worker');

    // Exact table grants to ipr_definer
    expect(content).toContain('GRANT SELECT, INSERT, UPDATE ON TABLE');
    expect(content).toContain('TO ipr_definer;');

    // Exact pgcrypto execution grants to ipr_definer (Requirement 12)
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.gen_random_uuid() TO ipr_definer;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.gen_random_bytes(INTEGER) TO ipr_definer;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.digest(BYTEA, TEXT) TO ipr_definer;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.hmac(BYTEA, BYTEA, TEXT) TO ipr_definer;');

    // Scanner dedicated execution
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.record_antivirus_scan_result_v5(UUID, UUID, VARCHAR, TEXT, VARCHAR, TEXT) TO ipr_scanner');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.record_antivirus_scan_result_v5(UUID, UUID, VARCHAR, TEXT, VARCHAR, TEXT) FROM PUBLIC, ipr_app');

    // Outbox worker dedicated execution boundary (Requirement 2)
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.claim_outbox_tasks_v1(TEXT, INTEGER, INTEGER) TO ipr_worker;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.claim_outbox_tasks_v1(TEXT, INTEGER, INTEGER) FROM PUBLIC, ipr_app;');

    // Read gateways granted to ipr_app
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.get_disclosure_v1(JSONB, UUID) TO ipr_app;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.get_patent_application_v1(JSONB, UUID) TO ipr_app;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.get_attachment_metadata_v1(JSONB, UUID) TO ipr_app;');

    // Dynamic database revocation
    expect(content).toContain('current_database()');
  });

  it('007_authentication.sql: should create credentials, pending registrations, and sessions with Argon2id and least-privilege grants', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '007_authentication.sql'), 'utf-8');

    // Tables and ipr_admin ownership
    expect(content).toContain('auth_internal.user_credentials');
    expect(content).toContain('auth_internal.pending_registrations');
    expect(content).toContain('auth_internal.user_sessions');
    expect(content).toContain('ALTER TABLE auth_internal.user_credentials OWNER TO ipr_admin;');
    expect(content).toContain('ALTER TABLE auth_internal.pending_registrations OWNER TO ipr_admin;');
    expect(content).toContain('ALTER TABLE auth_internal.user_sessions OWNER TO ipr_admin;');

    // Constraints: Argon2id hash and Parul email domain check
    expect(content).toContain("CHECK (password_hash LIKE '$argon2id$%')");
    expect(content).toContain("email ~ '^[^@]+@paruluniversity[.]ac[.]in$'");
    expect(content).toContain("CHECK (session_token_hash ~ '^[a-f0-9]{64}$')");

    // Account lockout logic
    expect(content).toContain("INTERVAL '15 minutes'");

    // Routine definitions and ownership by ipr_definer
    const routines = [
      'create_pending_registration_v1',
      'verify_student_registration_v1',
      'get_login_credentials_v1',
      'record_login_attempt_v1',
      'create_user_session_v1',
      'validate_user_session_v1',
      'revoke_user_session_v1',
    ];
    for (const routine of routines) {
      expect(content).toContain(`FUNCTION auth_internal.${routine}`);
      expect(content).toContain(`OWNER TO ipr_definer;`);
      expect(content).toContain(`GRANT EXECUTE ON FUNCTION auth_internal.${routine}`);
      expect(content).toContain(`TO ipr_app;`);
    }

    // Schema usage
    expect(content).toContain('GRANT USAGE ON SCHEMA auth_internal TO ipr_app;');
    expect(content).toContain('REVOKE CREATE ON SCHEMA auth_internal FROM ipr_definer;');
  });

  it('008_pidcs_partial_update.sql: should implement RFC 7396 JSON Merge Patch helper and update gateway with strict internal privileges', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '008_pidcs_partial_update.sql'), 'utf-8');

    // 1. JSON Merge Patch internal helper
    expect(content).toContain('FUNCTION auth_internal.jsonb_merge_patch(target JSONB, patch JSONB)');
    expect(content).toContain('SECURITY DEFINER');
    expect(content).toContain('SET search_path = pg_catalog, auth_internal, public, pg_temp');
    expect(content).toContain('OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION auth_internal.jsonb_merge_patch(JSONB, JSONB) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION auth_internal.jsonb_merge_patch(JSONB, JSONB) TO ipr_definer;');

    // Verify ipr_app is NOT granted execute on internal helper
    expect(content).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+auth_internal\.jsonb_merge_patch[^\n;]*TO\s+ipr_app/i);

    // 2. Gateway function definition and privileges
    expect(content).toContain('FUNCTION public.update_draft_disclosure_v1');
    expect(content).toContain('auth_internal.jsonb_merge_patch(pidcs_data, p_pidcs_data)');
    expect(content).toContain('OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.update_draft_disclosure_v1(JSONB, UUID, VARCHAR, JSONB) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.update_draft_disclosure_v1(JSONB, UUID, VARCHAR, JSONB) TO ipr_app;');

    // 3. Row lock, invariants, outbox event
    expect(content).toContain('FOR UPDATE');
    expect(content).toContain('INVALID_STATE');
    expect(content).toContain('FORBIDDEN');
    expect(content).toContain('DISCLOSURE_DRAFT_UPDATED');
  });

  it('009_verification_resend.sql: should extend pending_registrations and implement secure reissue routine', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '009_verification_resend.sql'), 'utf-8');

    // 1. Column additions with defaults
    expect(content).toContain('ADD COLUMN IF NOT EXISTS last_resend_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()');
    expect(content).toContain('ADD COLUMN IF NOT EXISTS resend_count INTEGER NOT NULL DEFAULT 0');

    // 2. Gateway function definition and privileges
    expect(content).toContain('FUNCTION auth_internal.reissue_pending_verification_token_v1');
    expect(content).toContain('SECURITY DEFINER');
    expect(content).toContain('SET search_path = pg_catalog, auth_internal, public, pg_temp');
    expect(content).toContain('OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION auth_internal.reissue_pending_verification_token_v1(VARCHAR, VARCHAR, TIMESTAMPTZ, INTEGER) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION auth_internal.reissue_pending_verification_token_v1(VARCHAR, VARCHAR, TIMESTAMPTZ, INTEGER) TO ipr_app;');

    // 3. Security controls
    expect(content).toContain('FOR UPDATE');
    expect(content).toContain('v_effective_cooldown');
    expect(content).toContain('clock_timestamp() < v_registration.last_resend_at');
    expect(content).toContain('INVALID_STUDENT_EMAIL');
    expect(content).toContain('INVALID_VERIFICATION_TOKEN_HASH');
    expect(content).toContain('reissued BOOLEAN');

    // Verify ipr_app is NOT granted table access
    expect(content).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE|DELETE)\s+ON\s+auth_internal\.pending_registrations[^\n;]*TO\s+ipr_app/i);
  });

  it('010_disclosure_queries.sql: should define SECURITY DEFINER query routines with least privilege', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '010_disclosure_queries.sql'), 'utf-8');

    // 1. Routine definitions
    expect(content).toContain('FUNCTION public.list_disclosures_v1');
    expect(content).toContain('FUNCTION public.get_disclosure_consents_v1');
    expect(content).toContain('FUNCTION public.get_disclosure_attachments_v1');

    // 2. Security execution context
    expect(content).toContain('SECURITY DEFINER');
    expect(content).toContain('SET search_path = pg_catalog, auth_internal, public, pg_temp');
    expect(content).toContain('auth_internal.verify_and_consume_request_assertion_v1(p_assertion, \'OP_VIEW_DISCLOSURE\')');

    // 3. Ownership and explicit privilege grants
    expect(content).toContain('ALTER FUNCTION public.list_disclosures_v1(JSONB) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.list_disclosures_v1(JSONB) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.list_disclosures_v1(JSONB) TO ipr_app;');

    expect(content).toContain('ALTER FUNCTION public.get_disclosure_consents_v1(JSONB, UUID) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.get_disclosure_consents_v1(JSONB, UUID) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.get_disclosure_consents_v1(JSONB, UUID) TO ipr_app;');

    expect(content).toContain('ALTER FUNCTION public.get_disclosure_attachments_v1(JSONB, UUID) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.get_disclosure_attachments_v1(JSONB, UUID) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.get_disclosure_attachments_v1(JSONB, UUID) TO ipr_app;');

    // 4. Strict least privilege verification: no direct table grants
    expect(content).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE|DELETE)\s+ON\s+TABLE/i);
    expect(content).not.toMatch(/GRANT\s+ALL\s+ON\s+ALL\s+TABLES/i);
  });

  it('011_consent_and_attachment_remediation.sql: should define cancellation and attachment upload context gateways with least privilege', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '011_consent_and_attachment_remediation.sql'), 'utf-8');

    // 1. Constraint expansion to CANCELLED and ABANDONED
    expect(content).toContain('chk_inventor_consents_status');
    expect(content).toContain("'CANCELLED'");
    expect(content).toContain('chk_attachments_scan_status');
    expect(content).toContain("'ABANDONED'");

    // 2. Gateway functions
    expect(content).toContain('FUNCTION public.cancel_consent_invitation_v1');
    expect(content).toContain('FUNCTION public.get_attachment_upload_context_v1');
    expect(content).toContain('FUNCTION public.abandon_attachment_v1');
    expect(content).toContain('FUNCTION public.submit_initial_disclosure_v3');

    // 3. Security context
    expect(content).toContain('SECURITY DEFINER');
    expect(content).toContain('SET search_path = pg_catalog, auth_internal, public, pg_temp');
    expect(content).toContain("auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_CANCEL_CONSENT_INVITATION')");
    expect(content).toContain("auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_UPLOAD_ATTACHMENT')");
    expect(content).toContain("auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_ABANDON_ATTACHMENT')");
    expect(content).toContain("auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SUBMIT_DISCLOSURE')");

    // 4. Ownership and grants
    expect(content).toContain('ALTER FUNCTION public.cancel_consent_invitation_v1(JSONB, UUID) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.cancel_consent_invitation_v1(JSONB, UUID) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.cancel_consent_invitation_v1(JSONB, UUID) TO ipr_app;');

    expect(content).toContain('ALTER FUNCTION public.get_attachment_upload_context_v1(JSONB, UUID) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.get_attachment_upload_context_v1(JSONB, UUID) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.get_attachment_upload_context_v1(JSONB, UUID) TO ipr_app;');

    expect(content).toContain('ALTER FUNCTION public.abandon_attachment_v1(JSONB, UUID) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.abandon_attachment_v1(JSONB, UUID) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.abandon_attachment_v1(JSONB, UUID) TO ipr_app;');

    expect(content).toContain('ALTER FUNCTION public.submit_initial_disclosure_v3(JSONB, UUID) OWNER TO ipr_definer;');
    expect(content).toContain('REVOKE ALL ON FUNCTION public.submit_initial_disclosure_v3(JSONB, UUID) FROM PUBLIC;');
    expect(content).toContain('GRANT EXECUTE ON FUNCTION public.submit_initial_disclosure_v3(JSONB, UUID) TO ipr_app;');

    // 5. Strict least privilege verification: no direct table grants to ipr_app
    expect(content).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE|DELETE)\s+ON\s+TABLE[^\n;]*TO\s+ipr_app/i);
    expect(content).not.toMatch(/GRANT\s+ALL\s+ON\s+ALL\s+TABLES/i);
  });

  it('should ensure balanced dollar quotes and delimiters in all migration files', () => {
    for (const filename of expectedFiles) {
      const content = fs.readFileSync(path.join(migrationsDir, filename), 'utf-8');
      const matches = content.match(/\$\$/g);
      if (matches) {
        expect(matches.length % 2).toBe(0);
      }
    }
  });

  it('020_workflow_decisions_hearing_chat.sql: decisions, hearing, chat gateways are scoped and definer-owned', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '020_workflow_decisions_hearing_chat.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');

    for (const table of ['public.cell_review_decisions', 'public.patent_messages', 'public.patent_message_attachments']) {
      expect(content).toContain(`ALTER TABLE ${table} OWNER TO ipr_admin;`);
      expect(content).not.toMatch(new RegExp(`GRANT[^;]*ON TABLE ${table.replace('.', '\\.')}[^;]*TO ipr_app`, 'i'));
    }
    for (const trigger of ['trg_cell_review_decided', 'trg_hearing_set', 'trg_patent_message_posted']) {
      expect(content).toContain(`CREATE TRIGGER ${trigger}`);
    }

    const gateways: Array<[string, string]> = [
      ['decide_cell_review_v1', 'OP_DECIDE_CELL_REVIEW'],
      ['set_patent_hearing_v1', 'OP_SET_PATENT_HEARING'],
      ['get_patent_workflow_v1', 'OP_VIEW_PATENT_WORKFLOW'],
      ['list_my_open_revisions_v1', 'OP_VIEW_PATENT_WORKFLOW'],
      ['register_chat_attachment_v1', 'OP_PATENT_CHAT'],
      ['get_chat_attachment_upload_context_v1', 'OP_UPLOAD_CHAT_ATTACHMENT'],
      ['post_patent_message_v1', 'OP_PATENT_CHAT'],
      ['list_patent_messages_v1', 'OP_VIEW_PATENT_WORKFLOW']
    ];
    for (const [fn, scope] of gateways) {
      const start = content.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
      expect(start, `${fn} defined`).toBeGreaterThan(-1);
      const body = content.slice(start, content.indexOf('$$;', content.indexOf('$$', start + 200)) + 3);
      expect(body, `${fn} verifies its scope`).toContain(`'${scope}'`);
      expect(content).toMatch(new RegExp(`ALTER FUNCTION public\\.${fn}\\([^)]*\\) OWNER TO ipr_definer;`));
      expect(content).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO ipr_app;`));
      expect(content).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC;`));
    }
  });

  it('021_case_overview_bulk_assign.sql: bulk assign and overview gateways are scoped, definer-owned and keep per-item isolation', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '021_case_overview_bulk_assign.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');

    // The shared assignment core is internal: never executable by the application role.
    expect(content).toContain('REVOKE ALL ON FUNCTION auth_internal.assign_legal_core_v1(UUID, UUID, UUID, VARCHAR, TEXT) FROM ipr_app;');
    expect(content).not.toMatch(/GRANT EXECUTE ON FUNCTION auth_internal\.assign_legal_core_v1/);

    const gateways: Array<[string, string]> = [
      ['assign_disclosure_legal_v1', 'OP_ASSIGN_LEGAL_OFFICER'],
      ['bulk_assign_disclosure_legal_v1', 'OP_ASSIGN_LEGAL_OFFICER'],
      ['list_case_overview_v1', 'OP_VIEW_DISCLOSURE']
    ];
    for (const [fn, scope] of gateways) {
      const start = content.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
      expect(start, `${fn} defined`).toBeGreaterThan(-1);
      expect(content.slice(start, start + 6000), `${fn} verifies its scope`).toContain(`'${scope}'`);
      expect(content).toMatch(new RegExp(`ALTER FUNCTION public\\.${fn}\\([^)]*\\) OWNER TO ipr_definer;`));
      expect(content).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO ipr_app;`));
      expect(content).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC;`));
    }
    // Bulk work is Administrator-only and each disclosure runs in its own sub-transaction.
    expect(content).toMatch(/bulk_assign_disclosure_legal_v1[\s\S]*verify_actor_role_context\(v_actor_id, 'Administrator'\)/);
    expect(content).toContain('EXCEPTION WHEN OTHERS THEN');
    expect(content).toContain('At most 100 disclosures');
    // The overview narrows Legal officers to cases they actively handle.
    expect(content).toContain('is_active_legal_assignee_v1(d.id, v_actor_id)');
  });

  it('022_institutes_agent_profile_filing.sql: institutes, agent profile and filing details are scoped, role-checked and definer-owned', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '022_institutes_agent_profile_filing.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');

    const gateways: Array<[string, string, string]> = [
      ['list_institutes_v1', 'OP_VIEW_INSTITUTES', "ARRAY['Student', 'Faculty', 'Legal', 'Administrator']"],
      ['save_institute_v1', 'OP_MANAGE_INSTITUTES', "'Administrator'"],
      ['get_agent_profile_v1', 'OP_VIEW_AGENT_PROFILE', "ARRAY['Legal', 'Administrator']"],
      ['save_agent_profile_v1', 'OP_MANAGE_AGENT_PROFILE', "'Administrator'"],
      ['set_agent_signature_v1', 'OP_MANAGE_AGENT_PROFILE', "'Administrator'"],
      ['get_agent_signature_v1', 'OP_VIEW_AGENT_PROFILE', "ARRAY['Legal', 'Administrator']"],
      ['set_patent_filing_details_v1', 'OP_SET_FILING_DETAILS', "ARRAY['Legal', 'Administrator']"]
    ];
    for (const [fn, scope, roles] of gateways) {
      const start = content.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
      expect(start, `${fn} defined`).toBeGreaterThan(-1);
      const body = content.slice(start, start + 4500);
      expect(body, `${fn} verifies its scope`).toContain(`'${scope}'`);
      expect(body, `${fn} checks the role`).toContain(roles);
      expect(content).toMatch(new RegExp(`ALTER FUNCTION public\\.${fn}\\([^)]*\\) OWNER TO ipr_definer;`));
      expect(content).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO ipr_app;`));
      expect(content).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC;`));
    }
    // The application role never touches the tables directly.
    expect(content).not.toMatch(/GRANT [A-Z, ]+ ON TABLE public\.(institutes|agent_profile) TO ipr_app/);
    // Institute names are unique ignoring case; the signature is a small PNG/JPEG only; one agent row.
    expect(content).toContain('uq_institutes_name_ci');
    expect(content).toContain("signature_mime IN ('image/png', 'image/jpeg')");
    expect(content).toContain('octet_length(signature_image) <= 524288');
    expect(content).toContain('singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton)');
    // Seeded with every institute name the owner supplied, and no agent data in the migration.
    expect((content.match(/^\s+\('/gm) ?? []).length).toBeGreaterThanOrEqual(41);
    expect(content).toContain("'Parul University - GOA'");
    expect(content).not.toMatch(/INSERT INTO public\.agent_profile \([^)]*(full_name|registration|mobile|email)/);
    // Filing details are never in the future and follow the same case-capacity rule as the hearing.
    expect(content).toContain('The filing date cannot be in the future');
    expect(content).toMatch(/set_patent_filing_details_v1[\s\S]*case_capacity_v1/);
  });

  it('023_case_form_data.sql: the form-data gateway is scoped, Legal/Administrator only, case-checked and audits downloads', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '023_case_form_data.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_GENERATE_FORMS')");
    expect(content).toContain("verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator'])");
    expect(content).toContain('case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id)');
    expect(content).toContain("v_capacity = 'INVENTOR'");
    expect(content).toContain("'FORMS_GENERATED'");
    expect(content).toMatch(/ALTER FUNCTION public\.get_case_form_data_v1\(JSONB, UUID, TEXT\[\]\) OWNER TO ipr_definer;/);
    expect(content).toMatch(/REVOKE ALL ON FUNCTION public\.get_case_form_data_v1\(JSONB, UUID, TEXT\[\]\) FROM PUBLIC;/);
    expect(content).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_case_form_data_v1\(JSONB, UUID, TEXT\[\]\) TO ipr_app;/);
    // Only the printed inventor fields leave the database, never e-mail, mobile or attachments.
    expect(content).not.toMatch(/'(email|mobile|signature)',\s*e\.value/);
  });

  it('024_dossier.sql: the dossier gateway is scoped, authorizes like a disclosure view and audits the download', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '024_dossier.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_DOWNLOAD_DOSSIER')");
    expect(content).toContain("p_format NOT IN ('pdf', 'docx')");
    expect(content).toContain('inventor_consents');
    expect(content).toContain('assigned_legal_officer_id = v_actor_id');
    expect(content).toContain("'DOSSIER_DOWNLOADED'");
    expect(content).toMatch(/ALTER FUNCTION public\.get_dossier_v1\(JSONB, UUID, TEXT\) OWNER TO ipr_definer;/);
    expect(content).toMatch(/REVOKE ALL ON FUNCTION public\.get_dossier_v1\(JSONB, UUID, TEXT\) FROM PUBLIC;/);
    expect(content).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_dossier_v1\(JSONB, UUID, TEXT\) TO ipr_app;/);
  });

  it('025_leaderboard_analytics.sql: both gateways are scoped, the analytics is Administrator-only, nothing is granted to PUBLIC', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '025_leaderboard_analytics.sql'), 'utf-8');
    expect(content).toContain('BEGIN;');
    expect(content).toContain('COMMIT;');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_VIEW_LEADERBOARD')");
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_VIEW_ANALYTICS')");
    expect(content).toContain("verify_actor_role_context(v_actor_id, 'Administrator')");
    expect(content).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_leaderboard_v1\(JSONB, TEXT, INT\) TO ipr_app;/);
    expect(content).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_analytics_v1\(JSONB, INT\) TO ipr_app;/);
    expect(content).toMatch(/REVOKE ALL ON FUNCTION auth_internal\.leaderboard_rows_v1\(TEXT, INT\) FROM PUBLIC;/);
    expect(content).not.toMatch(/GRANT EXECUTE ON FUNCTION auth_internal/);
  });

  it('026_calendar_events.sql: the calendar gateway is scoped, limits the range and scopes events to the caller', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '026_calendar_events.sql'), 'utf-8');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_VIEW_CALENDAR')");
    expect(content).toContain('p_to - p_from > 93');
    expect(content).toContain('d.primary_inventor_id = v_actor_id');
    expect(content).toContain('pa.assigned_legal_officer_id = v_actor_id');
    expect(content).toMatch(/REVOKE ALL ON FUNCTION public\.get_calendar_events_v1\(JSONB, DATE, DATE\) FROM PUBLIC;/);
    expect(content).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_calendar_events_v1\(JSONB, DATE, DATE\) TO ipr_app;/);
  });

  it('027_support.sql: every gateway is scoped, management is Administrator-only, the sender comes from the account', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '027_support.sql'), 'utf-8');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_VIEW_SUPPORT')");
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_SEND_SUPPORT_MESSAGE')");
    expect(content.match(/verify_and_consume_request_assertion_v1\(p_assertion, 'OP_MANAGE_SUPPORT'\)/g)).toHaveLength(4);
    expect(content.match(/verify_actor_role_context\(v_actor_id, 'Administrator'\)/g)).toHaveLength(4);
    expect(content).not.toMatch(/p_(email|name|user_id)\b/);
    for (const sig of [
      'get_support_content_v1\\(JSONB\\)', 'submit_support_message_v1\\(JSONB, TEXT, TEXT, TEXT\\)', 'get_support_admin_v1\\(JSONB\\)',
      'save_announcement_v1\\(JSONB, UUID, TEXT, TEXT, TEXT\\[\\], TIMESTAMPTZ, BOOLEAN\\)', 'save_faq_item_v1\\(JSONB, UUID, TEXT, TEXT, TEXT, INT, BOOLEAN\\)',
      'reply_support_message_v1\\(JSONB, UUID, TEXT\\)'
    ]) {
      expect(content).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${sig} FROM PUBLIC;`));
      expect(content).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${sig} TO ipr_app;`));
    }
    expect(content).not.toMatch(/GRANT EXECUTE ON FUNCTION auth_internal/);
  });

  it('028_library.sql: nothing is seeded, reads are scoped, management is Administrator-only, only PDF and Word are stored', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '028_library.sql'), 'utf-8');
    expect(content.match(/INSERT INTO public\.library_documents/g)).toHaveLength(1); // only the Administrator's save gateway inserts; no seed rows
    expect(content.match(/verify_and_consume_request_assertion_v1\(p_assertion, 'OP_VIEW_LIBRARY'\)/g)).toHaveLength(3);
    expect(content.match(/verify_and_consume_request_assertion_v1\(p_assertion, 'OP_MANAGE_LIBRARY'\)/g)).toHaveLength(3);
    expect(content.match(/verify_actor_role_context\(v_actor_id, 'Administrator'\)/g)).toHaveLength(3);
    expect(content).toContain("'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'");
    expect(content).toContain('library_published_file_present');
    expect(content).toContain("link_url ~ '^https?://");
    for (const sig of [
      'list_library_v1\\(JSONB, BOOLEAN\\)', 'get_library_document_v1\\(JSONB, UUID\\)', 'get_library_file_v1\\(JSONB, UUID\\)',
      'save_library_document_v1\\(JSONB, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INT, BOOLEAN\\)',
      'set_library_file_v1\\(JSONB, UUID, BYTEA, TEXT, TEXT\\)', 'delete_library_document_v1\\(JSONB, UUID\\)'
    ]) {
      expect(content).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${sig} FROM PUBLIC;`));
      expect(content).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${sig} TO ipr_app;`));
    }
  });

  it('034_announcement_files.sql: only the Administrator attaches a PDF or Word file, readers see it only if they may see the announcement', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '034_announcement_files.sql'), 'utf-8');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_MANAGE_SUPPORT')");
    expect(content).toContain("'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'");
    expect(content).toContain('a.audience && v_user.roles');
    for (const sig of ['set_announcement_file_v1\\(JSONB, UUID, BYTEA, TEXT, TEXT\\)', 'get_announcement_file_v1\\(JSONB, UUID\\)', 'get_support_content_v1\\(JSONB\\)', 'get_support_admin_v1\\(JSONB\\)']) {
      expect(content).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${sig} FROM PUBLIC;`));
      expect(content).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${sig} TO ipr_app;`));
    }
  });

  it('035_patent_reports.sql: only the Administrator reads the report, case details are limited to the case, nothing is seeded', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '035_patent_reports.sql'), 'utf-8');
    expect(content).toContain("verify_actor_role_context(v_actor_id, 'Administrator')");
    expect(content).toContain("v_capacity = 'INVENTOR'");
    expect(content).toContain("'PATENT_REPORT_EXPORTED'");
    expect(content).not.toContain('INSERT INTO');
    expect(content.match(/REVOKE ALL ON FUNCTION public\./g)).toHaveLength(3);
    expect(content.match(/GRANT EXECUTE ON FUNCTION public\.[a-z_0-9]+\([A-Z0-9_ ,[\]]*\) TO ipr_app;/g)).toHaveLength(3);
  });

  it('029_stage_reminders.sql: only the worker login can run it, reminders are deduplicated, only three stages are watched', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '029_stage_reminders.sql'), 'utf-8');
    expect(content).toContain("SESSION_USER != 'ipr_worker'");
    expect(content).toContain("pa.current_stage IN ('CELL_REVIEW', 'DRAFTING', 'FILING')");
    expect(content).toContain('uq_stage_reminder_once');
    expect(content).toContain('uq_stage_reminder_daily');
    expect(content).toContain('ON CONFLICT DO NOTHING');
    expect(content).toContain("d.status = 'SUBMITTED'");
    expect(content).toMatch(/REVOKE ALL ON FUNCTION public\.queue_stage_reminders_v1\(\) FROM PUBLIC;/);
    expect(content).toMatch(/GRANT EXECUTE ON FUNCTION public\.queue_stage_reminders_v1\(\) TO ipr_worker;/);
    expect(content).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.queue_stage_reminders_v1\(\) TO ipr_app/);
  });

  it('031_form_inventor_signatures.sql: form data keeps its scope and case check, and a signature is only offered when it is a clean PNG or JPEG of this disclosure', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '031_form_inventor_signatures.sql'), 'utf-8');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_GENERATE_FORMS')");
    expect(content).toContain("verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator'])");
    expect(content).toContain('a.disclosure_id = v_app.disclosure_id');
    expect(content).toContain("a.scan_status = 'CLEAN'");
    expect(content).toContain("a.mime_type IN ('image/png', 'image/jpeg')");
    expect(content).toContain("'signatureAttachmentId', sig.id");
    expect(content).toContain("'FORMS_GENERATED'");
    expect(content).toMatch(/REVOKE ALL ON FUNCTION public\.get_case_form_data_v1\(JSONB, UUID, TEXT\[\]\) FROM PUBLIC;/);
    expect(content).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_case_form_data_v1\(JSONB, UUID, TEXT\[\]\) TO ipr_app;/);
  });

  it('030_withdraw_delete_disclosure.sql: both gateways check the primary inventor, only unsubmitted drafts are deleted, withdrawal ends at ABANDONED and stops before acceptance', () => {
    const content = fs.readFileSync(path.join(migrationsDir, '030_withdraw_delete_disclosure.sql'), 'utf-8');
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_DELETE_DRAFT')");
    expect(content).toContain("verify_and_consume_request_assertion_v1(p_assertion, 'OP_WITHDRAW_DISCLOSURE')");
    expect(content.match(/verify_actor_any_role_context\(v_actor_id, ARRAY\['Student', 'Faculty'\]\)/g)).toHaveLength(2);
    expect(content.match(/v_d\.primary_inventor_id <> v_actor_id/g)).toHaveLength(2);
    // Delete: DRAFT only, never once a tracking number or a case exists.
    expect(content).toContain("v_d.status <> 'DRAFT'");
    expect(content).toContain('v_d.tracking_number IS NOT NULL OR EXISTS (SELECT 1 FROM public.patent_applications');
    // The privilege added for it is exactly DELETE on the four tables the draft owns.
    expect(content).toContain('GRANT DELETE ON TABLE public.disclosures, public.attachments, public.attachment_scan_tokens, public.inventor_consents TO ipr_definer;');
    expect(content.match(/GRANT DELETE/g)).toHaveLength(1);
    // Withdraw: only before Cell Review accepted, the case ends at the existing ABANDONED stage, the record stays.
    expect(content).toContain("v_app.current_stage <> 'CELL_REVIEW'");
    expect(content).toContain("apply_patent_stage_v1(v_app.id, v_actor_id, 'ABANDONED', v_note)");
    expect(content).toContain("SET status = 'WITHDRAWN'");
    expect(content).toContain("CHECK (status IN ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'WITHDRAWN'))");
    for (const sig of ['delete_draft_disclosure_v1\\(JSONB, UUID\\)', 'withdraw_disclosure_v1\\(JSONB, UUID, TEXT\\)']) {
      expect(content).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${sig} FROM PUBLIC;`));
      expect(content).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${sig} TO ipr_app;`));
    }
    expect(content).toContain("'DRAFT_DELETED'");
    expect(content).toContain("'DISCLOSURE_WITHDRAWN'");
  });

  it('should ensure function signature arguments in ALTER and GRANT statements do not contain type modifiers', () => {
    for (const filename of expectedFiles) {
      const content = fs.readFileSync(path.join(migrationsDir, filename), 'utf-8');
      const modifierPattern = /(ALTER|GRANT|REVOKE)\s+(EXECUTE\s+ON\s+)?FUNCTION\s+[^;]*?\([^;]*?VARCHAR\(\d+\)[^;]*?\)/i;
      expect(content).not.toMatch(modifierPattern);
    }
  });
});
