-- Migration 042: Include stage transition history & notes in get_patent_workflow_v1 for Administrator.
--
-- Returns `stageHistory` (fromStage, toStage, note, transitionedAt, transitionedBy) when v_capacity = 'ADMIN',
-- and an empty array for non-Admin callers so stage-change notes stay visible to Administrators only.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_patent_workflow_v1(p_assertion jsonb, p_patent_application_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth_internal', 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor_id UUID;
    v_app RECORD;
    v_d RECORD;
    v_capacity TEXT;
BEGIN
    v_actor_id := auth_internal.verify_and_consume_request_assertion_v1(p_assertion, 'OP_VIEW_PATENT_WORKFLOW');
    PERFORM auth_internal.verify_actor_any_role_context(v_actor_id, ARRAY['Student', 'Faculty', 'Legal', 'Administrator']);

    SELECT * INTO v_app FROM public.patent_applications WHERE id = p_patent_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to view this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_capacity := auth_internal.case_capacity_v1(v_actor_id, v_app.disclosure_id, v_app.assigned_legal_officer_id);
    IF v_capacity IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: Not permitted to view this case' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT status, revision_requested_at, revision_remark, revision_count INTO v_d FROM public.disclosures WHERE id = v_app.disclosure_id;

    RETURN jsonb_build_object(
        'capacity', v_capacity,
        'currentStage', v_app.current_stage,
        'disclosureStatus', v_d.status,
        'hearingAt', v_app.hearing_at,
        'hearingNotes', v_app.hearing_notes,
        'hearingSetAt', v_app.hearing_set_at,
        'revision', CASE WHEN v_d.revision_requested_at IS NULL THEN NULL
                         ELSE jsonb_build_object('requestedAt', v_d.revision_requested_at, 'remark', v_d.revision_remark) END,
        'revisionCount', v_d.revision_count,
        'decisions', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', c.id, 'decision', c.decision, 'remark', c.remark,
                                                'decidedAt', c.decided_at, 'decidedBy', u.full_name) ORDER BY c.decided_at)
            FROM public.cell_review_decisions c JOIN public.portal_users u ON u.id = c.decided_by_id
            WHERE c.patent_application_id = p_patent_application_id
        ), '[]'::jsonb),
        'stageHistory', CASE WHEN v_capacity = 'ADMIN' THEN COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', h.id,
                'fromStage', h.from_stage,
                'toStage', h.to_stage,
                'note', h.transition_reason,
                'transitionedAt', h.transitioned_at,
                'transitionedBy', u.full_name
            ) ORDER BY h.transitioned_at DESC, h.id DESC)
            FROM public.patent_stage_history h
            LEFT JOIN public.portal_users u ON u.id = h.transitioned_by_id
            WHERE h.patent_application_id = p_patent_application_id
        ), '[]'::jsonb) ELSE '[]'::jsonb END
    );
END;
$function$;
ALTER FUNCTION public.get_patent_workflow_v1(jsonb, uuid) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION public.get_patent_workflow_v1(jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patent_workflow_v1(jsonb, uuid) TO ipr_app;

COMMIT;
