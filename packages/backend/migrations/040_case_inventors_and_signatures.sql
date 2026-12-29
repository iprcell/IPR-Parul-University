-- Migration 040: Allow editing inventors and uploading inventor signatures on Parul University cases too.
--
-- Adds public.patent_party_signatures (PNG/JPEG scanned signatures uploaded by Legal/Administrator for Form 1).
-- Updates get_case_parties_v1, save_case_parties_v1, and get_case_form_data_v1 (from migration 038) so:
--   - Inventors can be added/edited on ALL cases (Parul University, SSIP, Personal).
--   - Applicants remain editable only on SSIP and Personal cases.
--   - Inventor signatures uploaded here are printed in Form 1 Section 12(i).

BEGIN;

CREATE TABLE IF NOT EXISTS public.patent_party_signatures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patent_application_id UUID NOT NULL REFERENCES public.patent_applications(id) ON DELETE CASCADE,
    mime_type VARCHAR(64) NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg')),
    image_data BYTEA NOT NULL,
    created_by UUID NULL REFERENCES public.portal_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.patent_party_signatures OWNER TO ipr_definer;

CREATE INDEX IF NOT EXISTS idx_patent_party_signatures_app
    ON public.patent_party_signatures (patent_application_id);

CREATE OR REPLACE FUNCTION public.upload_party_signature_v1(
    p_assertion JSONB,
    p_patent_application_id UUID,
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
    v_id UUID;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SET_FILING_DETAILS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to upload inventor signature for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to upload inventor signature for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    INSERT INTO public.patent_party_signatures (patent_application_id, mime_type, image_data, created_by)
    VALUES (p_patent_application_id, p_mime_type, p_image_data, v_actor_id)
    RETURNING id INTO v_id;

    PERFORM auth_internal.write_audit_v1(v_actor_id, 'PARTY_SIGNATURE_UPLOADED', 'PATENT_APPLICATION', p_patent_application_id,
        jsonb_build_object('signatureId', v_id));

    RETURN jsonb_build_object('id', v_id);
END;
$$;
ALTER FUNCTION public.upload_party_signature_v1(JSONB, UUID, TEXT, BYTEA) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.upload_party_signature_v1(JSONB, UUID, TEXT, BYTEA) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upload_party_signature_v1(JSONB, UUID, TEXT, BYTEA) TO ipr_app;

CREATE OR REPLACE FUNCTION public.get_case_parties_v1(p_assertion JSONB, p_patent_application_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_d RECORD;
    v_capacity TEXT;
    v_mode TEXT;
    v_inventors JSONB;
    v_applicants JSONB;
    v_institute_name TEXT;
    v_inst RECORD;
    v_default_app_name TEXT;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_GENERATE_FORMS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to access parties for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to access parties for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT pidcs_data INTO v_d FROM public.disclosures WHERE id = v_app.disclosure_id;
    v_mode := btrim(COALESCE(v_d.pidcs_data->>'modeOfFiling', ''));

    IF v_app.custom_inventors IS NOT NULL AND jsonb_typeof(v_app.custom_inventors) = 'array' AND jsonb_array_length(v_app.custom_inventors) > 0 THEN
        v_inventors := v_app.custom_inventors;
    ELSE
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'name', COALESCE(
                       NULLIF(btrim(concat_ws(' ',
                           NULLIF(btrim(COALESCE(e.value->>'firstName', '')), ''),
                           NULLIF(btrim(COALESCE(e.value->>'middleName', '')), ''),
                           NULLIF(btrim(COALESCE(e.value->>'lastName', '')), '')
                       )), ''),
                       NULLIF(btrim(COALESCE(e.value->>'externalName', '')), ''),
                       ''
                   ),
                   'nationality', COALESCE(e.value->>'nationality', ''),
                   'address', COALESCE(e.value->>'address', ''),
                   'city', COALESCE(e.value->>'city', ''),
                   'state', COALESCE(e.value->>'state', ''),
                   'pincode', COALESCE(e.value->>'pincode', ''),
                   'country', COALESCE(e.value->>'country', ''),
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
    END IF;

    IF v_mode IN ('SSIP', 'Personal') AND v_app.custom_applicants IS NOT NULL AND jsonb_typeof(v_app.custom_applicants) = 'array' AND jsonb_array_length(v_app.custom_applicants) > 0 THEN
        v_applicants := v_app.custom_applicants;
    ELSE
        SELECT NULLIF(btrim(COALESCE(e.value->>'institute', '')), '')
        INTO v_institute_name
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_d.pidcs_data->'inventors') = 'array' THEN v_d.pidcs_data->'inventors' ELSE '[]'::jsonb END)
             WITH ORDINALITY AS e(value, ord)
        ORDER BY (CASE WHEN COALESCE((e.value->>'isPrimary')::boolean, FALSE) THEN 0 ELSE 1 END), e.ord
        LIMIT 1;

        IF v_institute_name IS NOT NULL THEN
            SELECT * INTO v_inst FROM public.institutes i WHERE lower(btrim(i.name)) = lower(v_institute_name) LIMIT 1;
        END IF;

        IF v_inst.id IS NOT NULL THEN
            v_default_app_name := regexp_replace(btrim(v_inst.name), '\s*\([^()]*\)\s*$', '');
            IF v_default_app_name !~* '^parul university\b' THEN
                v_default_app_name := 'PARUL UNIVERSITY (' || upper(v_default_app_name) || ')';
            ELSE
                v_default_app_name := upper(v_default_app_name);
            END IF;
            v_applicants := jsonb_build_array(jsonb_build_object(
                'name', v_default_app_name,
                'nationality', 'INDIAN UNIVERSITY',
                'address', COALESCE(v_inst.address_line, ''),
                'city', COALESCE(v_inst.city, ''),
                'state', COALESCE(v_inst.state, ''),
                'pincode', COALESCE(v_inst.pincode, ''),
                'country', COALESCE(v_inst.country, 'India')
            ));
        ELSE
            v_applicants := '[]'::jsonb;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'modeOfFiling', v_mode,
        'canEdit', TRUE,
        'canEditApplicants', v_mode IN ('SSIP', 'Personal'),
        'canEditInventors', TRUE,
        'applicants', v_applicants,
        'inventors', v_inventors
    );
END;
$$;
ALTER FUNCTION public.get_case_parties_v1(JSONB, UUID) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.get_case_parties_v1(JSONB, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_case_parties_v1(JSONB, UUID) TO ipr_app;

CREATE OR REPLACE FUNCTION public.save_case_parties_v1(p_assertion JSONB, p_patent_application_id UUID, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_d RECORD;
    v_capacity TEXT;
    v_mode TEXT;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_SET_FILING_DETAILS');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Legal', 'Administrator']);

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit parties for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL OR v_capacity = 'INVENTOR' THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to edit parties for this case' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT pidcs_data INTO v_d FROM public.disclosures WHERE id = v_app.disclosure_id;
    v_mode := btrim(COALESCE(v_d.pidcs_data->>'modeOfFiling', ''));

    UPDATE public.patent_applications
    SET custom_applicants = CASE
            WHEN v_mode IN ('SSIP', 'Personal') AND p_payload ? 'applicants' THEN p_payload->'applicants'
            ELSE custom_applicants
        END,
        custom_inventors = p_payload->'inventors',
        updated_at = now()
    WHERE id = p_patent_application_id;

    PERFORM auth_internal.write_audit_v1(v_actor_id, 'CASE_PARTIES_UPDATED', 'PATENT_APPLICATION', p_patent_application_id,
        jsonb_build_object(
            'modeOfFiling', v_mode,
            'inventorCount', jsonb_array_length(COALESCE(p_payload->'inventors', '[]'::jsonb))
        ));

    RETURN jsonb_build_object('success', TRUE);
END;
$$;
ALTER FUNCTION public.save_case_parties_v1(JSONB, UUID, JSONB) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.save_case_parties_v1(JSONB, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_case_parties_v1(JSONB, UUID, JSONB) TO ipr_app;

-- Update get_case_form_data_v1 so custom_inventors works on ALL modes and loads uploaded party signatures.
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
    v_mode TEXT;
    v_inventors JSONB;
    v_applicants JSONB;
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
    v_mode := btrim(COALESCE(v_d.pidcs_data->>'modeOfFiling', ''));

    -- Default inventors from disclosure (primary inventor first).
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

    v_institute_name := NULLIF(btrim(COALESCE(v_inventors->0->>'institute', '')), '');
    IF v_institute_name IS NOT NULL THEN
        SELECT jsonb_build_object('name', i.name, 'addressLine', i.address_line, 'city', i.city, 'state', i.state,
                                  'pincode', i.pincode, 'country', i.country)
        INTO v_institute
        FROM public.institutes i WHERE lower(btrim(i.name)) = lower(v_institute_name);
    END IF;

    -- Override inventors if Legal/Admin saved custom ones (all modes: Parul University, SSIP, Personal).
    IF v_app.custom_inventors IS NOT NULL
       AND jsonb_typeof(v_app.custom_inventors) = 'array' AND jsonb_array_length(v_app.custom_inventors) > 0 THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'isPrimary', (e.ord = 1),
                   'inventorType', 'external',
                   'firstName', NULL,
                   'middleName', NULL,
                   'lastName', NULL,
                   'externalName', e.value->>'name',
                   'institute', NULL,
                   'address', e.value->>'address',
                   'city', e.value->>'city',
                   'state', e.value->>'state',
                   'pincode', e.value->>'pincode',
                   'country', e.value->>'country',
                   'nationality', e.value->>'nationality',
                   'signatureAttachmentId', COALESCE(sig.id, psig.id),
                   'signatureSha256', sig.sha256_hash,
                   'signatureImage', CASE WHEN psig.id IS NOT NULL
                       THEN jsonb_build_object('mimeType', psig.mime_type, 'dataBase64', encode(psig.image_data, 'base64'))
                       ELSE NULL END
               ) ORDER BY e.ord), '[]'::jsonb)
        INTO v_inventors
        FROM jsonb_array_elements(v_app.custom_inventors) WITH ORDINALITY AS e(value, ord)
        LEFT JOIN LATERAL (
            SELECT a.id, a.sha256_hash
            FROM public.attachments a
            WHERE a.disclosure_id = v_app.disclosure_id
              AND a.scan_status = 'CLEAN'
              AND a.mime_type IN ('image/png', 'image/jpeg')
              AND a.id::text = lower(COALESCE(e.value->>'signatureAttachmentId', ''))
        ) sig ON TRUE
        LEFT JOIN LATERAL (
            SELECT ps.id, ps.mime_type, ps.image_data
            FROM public.patent_party_signatures ps
            WHERE ps.patent_application_id = p_patent_application_id
              AND ps.id::text = lower(COALESCE(e.value->>'signatureAttachmentId', ''))
        ) psig ON TRUE;
    END IF;

    IF v_mode IN ('SSIP', 'Personal') AND v_app.custom_applicants IS NOT NULL
       AND jsonb_typeof(v_app.custom_applicants) = 'array' AND jsonb_array_length(v_app.custom_applicants) > 0 THEN
        v_applicants := v_app.custom_applicants;
    ELSE
        v_applicants := NULL;
    END IF;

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
        'applicants', v_applicants,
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
