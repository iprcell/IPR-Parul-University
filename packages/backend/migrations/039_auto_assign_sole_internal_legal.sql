-- Migration 039: Auto-assign submitted disclosures when there is exactly 1 active Internal Legal officer.
--
-- If there is 1 active user with role 'Legal' and legal_classification = 'INTERNAL' (and the disclosure
-- does not already have an active legal assignment), submit_initial_disclosure_v3 automatically creates
-- an ACTIVE 'INTERNAL_LEGAL' assignment and starts the patent case at CELL_REVIEW.
-- External Legal officers are ignored for auto-assignment. If there are 0 or 2+ active Internal Legal
-- officers, the disclosure stays unassigned for the Administrator to assign manually.

BEGIN;

CREATE OR REPLACE FUNCTION public.submit_initial_disclosure_v3(p_assertion jsonb, p_disclosure_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth_internal', 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor_id UUID;
    v_disclosure RECORD;
    v_spec_attachment_count INTEGER;
    v_period_key VARCHAR(6);
    v_allocated_seq INTEGER;
    v_tracking_number VARCHAR(64);
    v_suffix VARCHAR(3);
    v_bytes BYTEA;
    v_charset CONSTANT TEXT := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    v_byte_val INTEGER;
    v_internal_legal_count INTEGER;
    v_sole_legal_id UUID;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SUBMIT_DISCLOSURE');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Student', 'Faculty']);

    SELECT * INTO v_disclosure
    FROM public.disclosures
    WHERE id = p_disclosure_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'NOT_FOUND: Disclosure "%" does not exist', p_disclosure_id;
    END IF;

    IF v_disclosure.primary_inventor_id IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'FORBIDDEN: Only the primary inventor may submit this disclosure'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF v_disclosure.status != 'DRAFT' THEN
        RAISE EXCEPTION 'INVALID_STATE: Disclosure is in status "%", expected "DRAFT"', v_disclosure.status;
    END IF;

    SELECT COUNT(*)
    INTO v_spec_attachment_count
    FROM public.attachments a
    WHERE a.disclosure_id = p_disclosure_id
      AND a.purpose = 'DISCLOSURE'
      AND a.scan_status != 'ABANDONED'
      AND NOT EXISTS (
          SELECT 1 FROM public.inventor_consents ic
          WHERE ic.signature_evidence_id = a.id
      );

    IF v_spec_attachment_count = 0 THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: At least one specification attachment is required for disclosure submission; consent evidence does not satisfy this requirement';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.attachments
        WHERE disclosure_id = p_disclosure_id
          AND purpose = 'DISCLOSURE'
          AND scan_status != 'ABANDONED'
          AND scan_status != 'CLEAN'
    ) THEN
        RAISE EXCEPTION 'SECURITY_VIOLATION: Cannot submit disclosure with pending, infected, or unscanned attachments';
    END IF;

    IF v_disclosure.tracking_number IS NOT NULL THEN
        -- Resubmission after a revision request: same tracking number.
        v_tracking_number := v_disclosure.tracking_number;
    ELSE
        v_period_key := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMM');
        INSERT INTO public.tracking_number_counters (period_key, current_seq, updated_at)
        VALUES (v_period_key, 0, clock_timestamp())
        ON CONFLICT (period_key) DO NOTHING;

        UPDATE public.tracking_number_counters
        SET current_seq = current_seq + 1, updated_at = clock_timestamp()
        WHERE period_key = v_period_key
        RETURNING current_seq INTO v_allocated_seq;

        v_bytes := public.gen_random_bytes(16);
        v_suffix := '';
        FOR i IN 0..15 LOOP
            v_byte_val := get_byte(v_bytes, i);
            IF v_byte_val < 252 THEN
                v_suffix := v_suffix || substr(v_charset, (v_byte_val % 36) + 1, 1);
                IF length(v_suffix) = 3 THEN EXIT; END IF;
            END IF;
        END LOOP;

        IF length(v_suffix) < 3 THEN
            v_bytes := public.gen_random_bytes(6);
            FOR i IN 0..5 LOOP
                v_byte_val := get_byte(v_bytes, i);
                v_suffix := v_suffix || substr(v_charset, (v_byte_val % 36) + 1, 1);
                IF length(v_suffix) = 3 THEN EXIT; END IF;
            END LOOP;
        END IF;

        v_tracking_number := 'P-' || v_period_key || lpad(v_allocated_seq::text, 3, '0') || '-' || v_suffix;
    END IF;

    UPDATE public.disclosures
    SET status = 'SUBMITTED', tracking_number = v_tracking_number,
        submission_timestamp = CASE WHEN v_disclosure.tracking_number IS NULL THEN clock_timestamp() ELSE submission_timestamp END,
        revision_requested_at = NULL, revision_remark = NULL,
        updated_at = clock_timestamp()
    WHERE id = p_disclosure_id;

    INSERT INTO public.outbox_messages (event_type, aggregate_type, aggregate_id, payload, created_at)
    VALUES (
        'DISCLOSURE_SUBMITTED', 'DISCLOSURE', p_disclosure_id,
        jsonb_build_object(
            'disclosure_id', p_disclosure_id,
            'tracking_number', v_tracking_number,
            'primary_inventor_id', v_disclosure.primary_inventor_id,
            'submitted_by', v_actor_id,
            'resubmission', v_disclosure.tracking_number IS NOT NULL,
            'submission_timestamp', clock_timestamp()
        ), clock_timestamp()
    );

    -- Auto-assign to the sole active Internal Legal officer if exactly 1 exists and no active assignment is present.
    IF NOT EXISTS (
        SELECT 1 FROM public.disclosure_legal_assignments
        WHERE disclosure_id = p_disclosure_id AND status = 'ACTIVE'
    ) THEN
        SELECT COUNT(*), MIN(id::text)::uuid
        INTO v_internal_legal_count, v_sole_legal_id
        FROM public.portal_users
        WHERE 'Legal' = ANY(roles)
          AND status = 'ACTIVE'
          AND legal_classification = 'INTERNAL';

        IF v_internal_legal_count = 1 AND v_sole_legal_id IS NOT NULL THEN
            INSERT INTO public.disclosure_legal_assignments (
                disclosure_id, assigned_user_id, assignment_type, status, assigned_by_id, notes
            ) VALUES (
                p_disclosure_id,
                v_sole_legal_id,
                'INTERNAL_LEGAL',
                'ACTIVE',
                v_sole_legal_id,
                'Automatically assigned to the sole active Internal Legal officer'
            );

            PERFORM auth_internal.start_patent_cell_review_v1(
                p_disclosure_id,
                v_sole_legal_id,
                v_sole_legal_id,
                'Automatically assigned to the sole active Internal Legal officer; Cell Review started'
            );

            PERFORM auth_internal.write_audit_v1(
                v_actor_id,
                'LEGAL_OFFICER_AUTO_ASSIGNED',
                'DISCLOSURE',
                p_disclosure_id,
                jsonb_build_object('assigned_user_id', v_sole_legal_id, 'assignment_type', 'INTERNAL_LEGAL')
            );
        END IF;
    END IF;

    RETURN v_tracking_number;
END;
$function$;

ALTER FUNCTION public.submit_initial_disclosure_v3(jsonb, uuid) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.submit_initial_disclosure_v3(jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_initial_disclosure_v3(jsonb, uuid) TO ipr_app;

COMMIT;
