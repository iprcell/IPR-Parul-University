-- Migration 037: Form 2 (Complete Specification) editor and drawing sheets.
--
-- Stores Form 2 specification text sections and scanned PNG/JPEG drawing figures per patent application.
-- Internal Legal (legal_classification = 'INTERNAL') and Administrator can edit Form 2 via a modal;
-- External Legal and assigned Legal/Admin can view/download.
-- Also updates get_case_form_data_v1 (migration 031) to include `form2` for Form 2 .docx generation.

BEGIN;

CREATE TABLE IF NOT EXISTS public.patent_form2_specifications (
    patent_application_id UUID PRIMARY KEY REFERENCES public.patent_applications(id) ON DELETE CASCADE,
    title TEXT NULL,
    technical_field TEXT NULL,
    background TEXT NULL,
    summary TEXT NULL,
    brief_description_of_drawings TEXT NULL,
    detailed_description TEXT NULL,
    claims TEXT NULL,
    abstract TEXT NULL,
    updated_by UUID NULL REFERENCES public.portal_users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.patent_form2_specifications OWNER TO ipr_definer;

CREATE TABLE IF NOT EXISTS public.patent_form2_drawings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patent_application_id UUID NOT NULL REFERENCES public.patent_applications(id) ON DELETE CASCADE,
    figure_label VARCHAR(120) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(64) NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg')),
    image_data BYTEA NOT NULL,
    display_order INTEGER NOT NULL DEFAULT 1,
    created_by UUID NULL REFERENCES public.portal_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.patent_form2_drawings OWNER TO ipr_definer;

CREATE INDEX IF NOT EXISTS idx_patent_form2_drawings_app_order
    ON public.patent_form2_drawings (patent_application_id, display_order, created_at);

CREATE OR REPLACE FUNCTION auth_internal.can_edit_form2_v1(p_actor_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.portal_users u
        WHERE u.id = p_actor_id
          AND u.status = 'ACTIVE'
          AND ('Administrator' = ANY(u.roles) OR 'Legal' = ANY(u.roles))
    );
$$;
ALTER FUNCTION auth_internal.can_edit_form2_v1(UUID) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION auth_internal.can_edit_form2_v1(UUID) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.get_form2_specification_v1(p_assertion JSONB, p_patent_application_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_d RECORD;
    v_spec RECORD;
    v_capacity TEXT;
    v_drawings JSONB;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_GENERATE_FORMS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to access Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to access Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT title, pidcs_data INTO v_d FROM public.disclosures WHERE id = v_app.disclosure_id;
    SELECT * INTO v_spec FROM public.patent_form2_specifications WHERE patent_application_id = p_patent_application_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', dr.id,
               'figureLabel', dr.figure_label,
               'fileName', dr.file_name,
               'mimeType', dr.mime_type,
               'displayOrder', dr.display_order,
               'dataBase64', encode(dr.image_data, 'base64')
           ) ORDER BY dr.display_order, dr.created_at), '[]'::jsonb)
    INTO v_drawings
    FROM public.patent_form2_drawings dr
    WHERE dr.patent_application_id = p_patent_application_id;

    RETURN jsonb_build_object(
        'canEdit', auth_internal.can_edit_form2_v1(v_actor_id),
        'title', COALESCE(NULLIF(btrim(COALESCE(v_spec.title, '')), ''), NULLIF(btrim(COALESCE(v_d.pidcs_data->>'title', '')), ''), v_d.title),
        'technicalField', v_spec.technical_field,
        'background', v_spec.background,
        'summary', v_spec.summary,
        'briefDescriptionOfDrawings', v_spec.brief_description_of_drawings,
        'detailedDescription', v_spec.detailed_description,
        'claims', v_spec.claims,
        'abstract', COALESCE(NULLIF(btrim(COALESCE(v_spec.abstract, '')), ''), NULLIF(btrim(COALESCE(v_d.pidcs_data->>'abstract', '')), '')),
        'updatedAt', v_spec.updated_at,
        'drawings', v_drawings
    );
END;
$$;
ALTER FUNCTION public.get_form2_specification_v1(JSONB, UUID) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.get_form2_specification_v1(JSONB, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_form2_specification_v1(JSONB, UUID) TO ipr_app;

CREATE OR REPLACE FUNCTION public.save_form2_specification_v1(p_assertion JSONB, p_patent_application_id UUID, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_capacity TEXT;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SET_FILING_DETAILS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    IF NOT auth_internal.can_edit_form2_v1(v_actor_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: Only Internal Legal or Administrator can edit Form 2' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    INSERT INTO public.patent_form2_specifications (
        patent_application_id, title, technical_field, background, summary,
        brief_description_of_drawings, detailed_description, claims, abstract,
        updated_by, updated_at
    ) VALUES (
        p_patent_application_id,
        NULLIF(btrim(COALESCE(p_payload->>'title', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'technicalField', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'background', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'summary', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'briefDescriptionOfDrawings', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'detailedDescription', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'claims', '')), ''),
        NULLIF(btrim(COALESCE(p_payload->>'abstract', '')), ''),
        v_actor_id,
        now()
    )
    ON CONFLICT (patent_application_id) DO UPDATE SET
        title = EXCLUDED.title,
        technical_field = EXCLUDED.technical_field,
        background = EXCLUDED.background,
        summary = EXCLUDED.summary,
        brief_description_of_drawings = EXCLUDED.brief_description_of_drawings,
        detailed_description = EXCLUDED.detailed_description,
        claims = EXCLUDED.claims,
        abstract = EXCLUDED.abstract,
        updated_by = v_actor_id,
        updated_at = now();

    PERFORM auth_internal.write_audit_v1(v_actor_id, 'FORM2_SPECIFICATION_SAVED', 'PATENT_APPLICATION', p_patent_application_id,
        jsonb_build_object('hasClaims', NULLIF(btrim(COALESCE(p_payload->>'claims', '')), '') IS NOT NULL));

    RETURN jsonb_build_object('success', TRUE);
END;
$$;
ALTER FUNCTION public.save_form2_specification_v1(JSONB, UUID, JSONB) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.save_form2_specification_v1(JSONB, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_form2_specification_v1(JSONB, UUID, JSONB) TO ipr_app;

CREATE OR REPLACE FUNCTION public.add_form2_drawing_v1(
    p_assertion JSONB,
    p_patent_application_id UUID,
    p_figure_label TEXT,
    p_file_name TEXT,
    p_mime_type TEXT,
    p_image_data BYTEA
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_capacity TEXT;
    v_next_order INTEGER;
    v_label TEXT;
    v_id UUID;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SET_FILING_DETAILS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    IF NOT auth_internal.can_edit_form2_v1(v_actor_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: Only Internal Legal or Administrator can add Form 2 drawings' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT COALESCE(MAX(display_order), 0) + 1 INTO v_next_order
    FROM public.patent_form2_drawings
    WHERE patent_application_id = p_patent_application_id;

    v_label := COALESCE(NULLIF(btrim(COALESCE(p_figure_label, '')), ''), 'Figure ' || v_next_order);

    INSERT INTO public.patent_form2_drawings (
        patent_application_id, figure_label, file_name, mime_type, image_data, display_order, created_by
    ) VALUES (
        p_patent_application_id, v_label, COALESCE(NULLIF(btrim(COALESCE(p_file_name, '')), ''), 'drawing.png'),
        p_mime_type, p_image_data, v_next_order, v_actor_id
    )
    RETURNING id INTO v_id;

    PERFORM auth_internal.write_audit_v1(v_actor_id, 'FORM2_DRAWING_ADDED', 'PATENT_APPLICATION', p_patent_application_id,
        jsonb_build_object('drawingId', v_id, 'figureLabel', v_label));

    RETURN jsonb_build_object(
        'id', v_id,
        'figureLabel', v_label,
        'fileName', COALESCE(NULLIF(btrim(COALESCE(p_file_name, '')), ''), 'drawing.png'),
        'mimeType', p_mime_type,
        'displayOrder', v_next_order,
        'dataBase64', encode(p_image_data, 'base64')
    );
END;
$$;
ALTER FUNCTION public.add_form2_drawing_v1(JSONB, UUID, TEXT, TEXT, TEXT, BYTEA) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.add_form2_drawing_v1(JSONB, UUID, TEXT, TEXT, TEXT, BYTEA) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_form2_drawing_v1(JSONB, UUID, TEXT, TEXT, TEXT, BYTEA) TO ipr_app;

CREATE OR REPLACE FUNCTION public.delete_form2_drawing_v1(
    p_assertion JSONB,
    p_patent_application_id UUID,
    p_drawing_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_capacity TEXT;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SET_FILING_DETAILS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    IF NOT auth_internal.can_edit_form2_v1(v_actor_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: Only Internal Legal or Administrator can remove Form 2 drawings' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit Form 2 for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    DELETE FROM public.patent_form2_drawings
    WHERE id = p_drawing_id AND patent_application_id = p_patent_application_id;

    WITH numbered AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY display_order, created_at) AS rn
        FROM public.patent_form2_drawings
        WHERE patent_application_id = p_patent_application_id
    )
    UPDATE public.patent_form2_drawings d
    SET display_order = n.rn
    FROM numbered n
    WHERE d.id = n.id;

    PERFORM auth_internal.write_audit_v1(v_actor_id, 'FORM2_DRAWING_REMOVED', 'PATENT_APPLICATION', p_patent_application_id,
        jsonb_build_object('drawingId', p_drawing_id));

    RETURN jsonb_build_object('success', TRUE);
END;
$$;
ALTER FUNCTION public.delete_form2_drawing_v1(JSONB, UUID, UUID) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.delete_form2_drawing_v1(JSONB, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_form2_drawing_v1(JSONB, UUID, UUID) TO ipr_app;

-- Update get_case_form_data_v1 (migration 031) to include form2 specification + drawings.
CREATE OR REPLACE FUNCTION public.get_case_form_data_v1(p_assertion JSONB, p_patent_application_id UUID, p_forms TEXT[] DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_d RECORD;
    v_spec RECORD;
    v_capacity TEXT;
    v_inventors JSONB;
    v_institute_name TEXT;
    v_institute JSONB;
    v_agent RECORD;
    v_drawings JSONB;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_GENERATE_FORMS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to prepare forms for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to prepare forms for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT id, title, tracking_number, pidcs_data INTO v_d FROM public.disclosures WHERE id = v_app.disclosure_id;
    SELECT * INTO v_spec FROM public.patent_form2_specifications WHERE patent_application_id = p_patent_application_id;

    -- Only the fields the forms print; the primary inventor first, then the order they were entered.
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'isPrimary', COALESCE((e.value->>'isPrimary')::boolean, FALSE),
               'inventorType', e.value->>'inventorType',
               'firstName', e.value->>'firstName',
               'middleName', e.value->>'middleName',
               'lastName', e.value->>'lastName',
               'externalName', e.value->>'externalName',
               'institute', e.value->>'institute',
               'address', e.value->>'address',
               'city', e.value->>'city',
               'state', e.value->>'state',
               'pincode', e.value->>'pincode',
               'country', e.value->>'country',
               'nationality', e.value->>'nationality',
               'signatureAttachmentId', sig.id,
               'signatureSha256', sig.sha256_hash
           ) ORDER BY (CASE WHEN COALESCE((e.value->>'isPrimary')::boolean, FALSE) THEN 0 ELSE 1 END), e.ord), '[]'::jsonb)
    INTO v_inventors
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_d.pidcs_data->'inventors') = 'array' THEN v_d.pidcs_data->'inventors' ELSE '[]'::jsonb END)
         WITH ORDINALITY AS e(value, ord)
         LEFT JOIN LATERAL (
             SELECT a.id, a.sha256_hash
             FROM public.attachments a
             WHERE a.disclosure_id = v_app.disclosure_id
               AND a.scan_status = 'CLEAN'
               AND a.mime_type IN ('image/png', 'image/jpeg')
               AND a.id::text = lower(COALESCE(e.value->'signature'->>'attachmentId', ''))
         ) sig ON TRUE;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', dr.id,
               'figureLabel', dr.figure_label,
               'fileName', dr.file_name,
               'mimeType', dr.mime_type,
               'displayOrder', dr.display_order,
               'dataBase64', encode(dr.image_data, 'base64')
           ) ORDER BY dr.display_order, dr.created_at), '[]'::jsonb)
    INTO v_drawings
    FROM public.patent_form2_drawings dr
    WHERE dr.patent_application_id = p_patent_application_id;

    v_institute_name := NULLIF(btrim(COALESCE(v_inventors->0->>'institute', '')), '');
    IF v_institute_name IS NOT NULL THEN
        SELECT jsonb_build_object('name', i.name, 'addressLine', i.address_line, 'city', i.city, 'state', i.state,
                                  'pincode', i.pincode, 'country', i.country)
        INTO v_institute
        FROM public.institutes i WHERE lower(btrim(i.name)) = lower(v_institute_name);
    END IF;

    SELECT * INTO v_agent FROM public.agent_profile WHERE singleton;

    IF p_forms IS NOT NULL THEN
        PERFORM auth_internal.write_audit_v1(v_actor_id, 'FORMS_GENERATED', 'PATENT_APPLICATION', p_patent_application_id,
            jsonb_build_object('tracking_number', v_d.tracking_number, 'forms', to_jsonb(p_forms)));
    END IF;

    RETURN jsonb_build_object(
        'patentApplicationId', v_app.id,
        'trackingNumber', v_d.tracking_number,
        'currentStage', v_app.current_stage,
        'title', COALESCE(NULLIF(btrim(COALESCE(v_d.pidcs_data->>'title', '')), ''), v_d.title),
        'modeOfFiling', v_d.pidcs_data->>'modeOfFiling',
        'applicationNumber', v_app.application_number,
        'filingDate', v_app.filing_date,
        'inventors', v_inventors,
        'applicantInstitute', v_institute,
        'applicantInstituteName', v_institute_name,
        'agent', jsonb_build_object(
            'fullName', v_agent.full_name,
            'registrationNumber', v_agent.registration_number,
            'mobile', v_agent.mobile,
            'email', v_agent.email,
            'addressForService', v_agent.address_for_service
        ),
        'signature', CASE WHEN v_agent.signature_image IS NULL THEN NULL
                          ELSE jsonb_build_object('mimeType', v_agent.signature_mime,
                                                  'dataBase64', encode(v_agent.signature_image, 'base64')) END,
        'form2', jsonb_build_object(
            'canEdit', auth_internal.can_edit_form2_v1(v_actor_id),
            'title', COALESCE(NULLIF(btrim(COALESCE(v_spec.title, '')), ''), NULLIF(btrim(COALESCE(v_d.pidcs_data->>'title', '')), ''), v_d.title),
            'technicalField', v_spec.technical_field,
            'background', v_spec.background,
            'summary', v_spec.summary,
            'briefDescriptionOfDrawings', v_spec.brief_description_of_drawings,
            'detailedDescription', v_spec.detailed_description,
            'claims', v_spec.claims,
            'abstract', COALESCE(NULLIF(btrim(COALESCE(v_spec.abstract, '')), ''), NULLIF(btrim(COALESCE(v_d.pidcs_data->>'abstract', '')), '')),
            'updatedAt', v_spec.updated_at,
            'drawings', v_drawings
        )
    );
END;
$$;
ALTER FUNCTION public.get_case_form_data_v1(JSONB, UUID, TEXT[]) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.get_case_form_data_v1(JSONB, UUID, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_case_form_data_v1(JSONB, UUID, TEXT[]) TO ipr_app;

COMMIT;
