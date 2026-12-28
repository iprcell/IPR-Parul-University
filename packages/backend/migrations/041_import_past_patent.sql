-- Migration 041: Import past / published patents one by one without a P- tracking number.
--
-- Adds a unique index on patent_applications(application_number) (when non-empty) and
-- public.import_past_patent_v1, which creates a lightweight disclosure (tracking_number = NULL),
-- the patent_applications row at the chosen stage (FILING, PUBLISHING, FER, HEARING, GRANTED),
-- and the initial patent_stage_history row in one transaction.

BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS uq_patent_applications_app_number
    ON public.patent_applications (lower(btrim(application_number)))
    WHERE application_number IS NOT NULL AND btrim(application_number) <> '';

CREATE OR REPLACE FUNCTION public.import_past_patent_v1(p_assertion JSONB, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app_num TEXT;
    v_title TEXT;
    v_stage TEXT;
    v_mode TEXT;
    v_legal_id UUID;
    v_disclosure_id UUID;
    v_patent_id UUID;
    v_history_id UUID;
    v_inventors JSONB;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SET_FILING_DETAILS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    v_app_num := NULLIF(btrim(COALESCE(p_payload->>'applicationNumber', '')), '');
    v_title := NULLIF(btrim(COALESCE(p_payload->>'title', '')), '');
    v_stage := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'stage', '')), ''), 'PUBLISHING');
    v_mode := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'modeOfFiling', '')), ''), 'Parul University');
    v_legal_id := NULLIF(btrim(COALESCE(p_payload->>'assignedLegalOfficerId', '')), '')::uuid;

    IF v_app_num IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Application number is required';
    END IF;
    IF v_title IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Title is required';
    END IF;
    IF v_stage NOT IN ('FILING', 'PUBLISHING', 'FER', 'HEARING', 'GRANTED') THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Invalid starting stage "%"', v_stage;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.patent_applications
        WHERE lower(btrim(application_number)) = lower(v_app_num)
    ) THEN
        RAISE EXCEPTION 'CONFLICT: A patent with application number "%" already exists', v_app_num
            USING ERRCODE = 'unique_violation';
    END IF;

    v_inventors := COALESCE(p_payload->'inventors', '[]'::jsonb);

    INSERT INTO public.disclosures (
        title, status, primary_inventor_id, tracking_number, pidcs_data, submission_timestamp
    ) VALUES (
        v_title,
        'SUBMITTED',
        v_actor_id,
        NULL,
        jsonb_build_object(
            'title', v_title,
            'modeOfFiling', v_mode,
            'inventors', (
                SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'isPrimary', (e.ord = 1),
                    'inventorType', 'external',
                    'externalName', e.value->>'name',
                    'nationality', COALESCE(e.value->>'nationality', ''),
                    'address', COALESCE(e.value->>'address', ''),
                    'city', COALESCE(e.value->>'city', ''),
                    'state', COALESCE(e.value->>'state', ''),
                    'pincode', COALESCE(e.value->>'pincode', ''),
                    'country', COALESCE(e.value->>'country', '')
                ) ORDER BY e.ord), '[]'::jsonb)
                FROM jsonb_array_elements(v_inventors) WITH ORDINALITY AS e(value, ord)
            ),
            'isLegacyImport', TRUE
        ),
        clock_timestamp()
    )
    RETURNING id INTO v_disclosure_id;

    INSERT INTO public.patent_applications (
        disclosure_id,
        current_stage,
        assigned_legal_officer_id,
        application_number,
        filing_date,
        publication_number,
        publication_date,
        grant_number,
        grant_date,
        applicant_name,
        assignee_name,
        source_proof_url,
        custom_inventors
    ) VALUES (
        v_disclosure_id,
        v_stage,
        v_legal_id,
        v_app_num,
        NULLIF(btrim(COALESCE(p_payload->>'filingDate', '')), '')::date,
        NULLIF(btrim(COALESCE(p_payload->>'publicationNumber', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'publicationDate', '')), '')::date,
        NULLIF(btrim(COALESCE(p_payload->>'grantNumber', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'grantDate', '')), '')::date,
        NULLIF(btrim(COALESCE(p_payload->>'applicantName', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'assigneeName', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'sourceProofUrl', '')), ''),
        v_inventors
    )
    RETURNING id INTO v_patent_id;

    INSERT INTO public.patent_stage_history (
        patent_application_id, from_stage, to_stage, transition_reason, transitioned_by_id
    ) VALUES (
        v_patent_id, NULL, v_stage, 'Past patent imported', v_actor_id
    )
    RETURNING id INTO v_history_id;

    UPDATE public.patent_applications
    SET current_history_id = v_history_id
    WHERE id = v_patent_id;

    PERFORM auth_internal.write_audit_v1(
        v_actor_id, 'PAST_PATENT_IMPORTED', 'PATENT_APPLICATION', v_patent_id,
        jsonb_build_object('applicationNumber', v_app_num, 'stage', v_stage, 'disclosureId', v_disclosure_id)
    );

    RETURN jsonb_build_object(
        'patentApplicationId', v_patent_id,
        'disclosureId', v_disclosure_id,
        'applicationNumber', v_app_num
    );
END;
$$;
ALTER FUNCTION public.import_past_patent_v1(JSONB, JSONB) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.import_past_patent_v1(JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_past_patent_v1(JSONB, JSONB) TO ipr_app;

COMMIT;
