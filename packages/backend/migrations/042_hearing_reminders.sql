BEGIN;

CREATE OR REPLACE FUNCTION public.queue_hearing_reminders_v1()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rec RECORD;
  v_recip RECORD;
  v_date_str text;
  v_when_formatted text;
  v_dedupe_key text;
  v_ref text;
  v_day_label text;
  v_path text;
  v_queued integer := 0;
BEGIN
  FOR v_rec IN
    SELECT
      pa.id AS patent_id,
      pa.disclosure_id,
      d.title,
      d.tracking_number,
      pa.application_number,
      pa.assigned_legal_officer_id,
      pa.hearing_at,
      (pa.hearing_at::date - CURRENT_DATE)::int AS days_until
    FROM public.patent_applications pa
    JOIN public.disclosures d ON d.id = pa.disclosure_id
    WHERE pa.hearing_at IS NOT NULL
      AND pa.current_stage NOT IN ('GRANTED', 'REJECTED', 'ABANDONED')
      AND (pa.hearing_at::date - CURRENT_DATE) IN (1, 7)
  LOOP
    v_date_str := to_char(v_rec.hearing_at AT TIME ZONE 'UTC', 'YYYY-MM-DD');
    v_when_formatted := to_char(v_rec.hearing_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM');
    v_dedupe_key := 'hearing_reminder_' || v_rec.days_until || 'd:' || v_rec.patent_id || ':' || v_date_str;
    v_ref := COALESCE(NULLIF(v_rec.application_number, ''), NULLIF(v_rec.tracking_number, ''), '');
    v_day_label := CASE WHEN v_rec.days_until = 1 THEN 'tomorrow (1 day left)' ELSE 'in 7 days' END;

    FOR v_recip IN
      SELECT DISTINCT u.id, u.email, FALSE AS is_legal
      FROM public.portal_users u
      JOIN public.user_roles ur ON ur.user_id = u.id
      WHERE ur.role = 'Administrator' AND ur.is_active = TRUE AND u.status = 'ACTIVE'
      UNION
      SELECT u.id, u.email, TRUE AS is_legal
      FROM public.portal_users u
      WHERE u.id = v_rec.assigned_legal_officer_id AND u.status = 'ACTIVE'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications
        WHERE user_id = v_recip.id
          AND type = 'HEARING_REMINDER'
          AND metadata->>'dedupeKey' = v_dedupe_key
      ) THEN
        v_path := CASE WHEN v_recip.is_legal THEN '/legal/patents/' || v_rec.patent_id ELSE '/admin/disclosures/' || v_rec.disclosure_id END;

        INSERT INTO public.notifications (user_id, disclosure_id, type, title, message, metadata)
        VALUES (
          v_recip.id,
          v_rec.disclosure_id,
          'HEARING_REMINDER',
          'Hearing Reminder (' || v_day_label || ')',
          'Hearing for ' || CASE WHEN v_ref <> '' THEN v_ref || ' — ' ELSE '' END || UPPER(v_rec.title) || ' is scheduled on ' || v_when_formatted || '.',
          jsonb_build_object(
            'dedupeKey', v_dedupe_key,
            'patentId', v_rec.patent_id,
            'hearingAt', v_rec.hearing_at,
            'daysUntil', v_rec.days_until
          )
        );

        INSERT INTO public.outbox_tasks (task_type, recipient_email, template_code, payload_json)
        VALUES (
          'SEND_EMAIL',
          v_recip.email,
          'HEARING_REMINDER',
          jsonb_build_object(
            'title', UPPER(v_rec.title),
            'trackingNumber', COALESCE(v_rec.tracking_number, ''),
            'applicationNumber', COALESCE(v_rec.application_number, ''),
            'when', v_when_formatted,
            'daysLeft', v_rec.days_until::text,
            'path', v_path
          )
        );

        v_queued := v_queued + 1;
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_queued;
END;
$$;

GRANT EXECUTE ON FUNCTION public.queue_hearing_reminders_v1() TO PUBLIC;

CREATE OR REPLACE FUNCTION public.list_upcoming_hearings_v1()
RETURNS TABLE (
  "patentId" uuid,
  "disclosureId" uuid,
  title text,
  "applicationNumber" varchar,
  "trackingNumber" varchar,
  "hearingAt" text,
  "hearingNotes" text,
  "assignedLegalOfficerId" uuid,
  "assignedLegalOfficerName" text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    pa.id AS "patentId",
    pa.disclosure_id AS "disclosureId",
    d.title,
    pa.application_number AS "applicationNumber",
    d.tracking_number AS "trackingNumber",
    pa.hearing_at::text AS "hearingAt",
    pa.hearing_notes AS "hearingNotes",
    pa.assigned_legal_officer_id AS "assignedLegalOfficerId",
    u.full_name AS "assignedLegalOfficerName"
  FROM public.patent_applications pa
  JOIN public.disclosures d ON d.id = pa.disclosure_id
  LEFT JOIN public.portal_users u ON u.id = pa.assigned_legal_officer_id
  WHERE pa.hearing_at IS NOT NULL
    AND pa.current_stage NOT IN ('GRANTED', 'REJECTED', 'ABANDONED')
  ORDER BY pa.hearing_at ASC;
$$;

GRANT EXECUTE ON FUNCTION public.list_upcoming_hearings_v1() TO PUBLIC;

CREATE OR REPLACE FUNCTION public.save_stage_transition_details_v1(
  p_patent_id uuid,
  p_to_stage varchar,
  p_app_number text,
  p_filing_date date,
  p_pub_number text,
  p_pub_date date,
  p_hearing_at timestamptz DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cur public.patent_applications%ROWTYPE;
BEGIN
  SELECT * INTO v_cur FROM public.patent_applications WHERE id = p_patent_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patent application not found';
  END IF;

  IF v_cur.current_stage = 'FILING' AND p_to_stage = 'PUBLISHING' THEN
    IF COALESCE(NULLIF(TRIM(p_app_number), ''), v_cur.application_number) IS NULL
       OR COALESCE(p_filing_date, v_cur.filing_date) IS NULL THEN
      RAISE EXCEPTION 'Application Number and Filing Date are required after completing the Filing stage.';
    END IF;
    UPDATE public.patent_applications
    SET application_number = COALESCE(NULLIF(TRIM(p_app_number), ''), application_number),
        filing_date = COALESCE(p_filing_date, filing_date),
        updated_at = NOW()
    WHERE id = p_patent_id;
  END IF;

  IF v_cur.current_stage = 'PUBLISHING' AND p_to_stage = 'FER' THEN
    IF COALESCE(NULLIF(TRIM(p_pub_number), ''), v_cur.publication_number) IS NULL
       OR COALESCE(p_pub_date, v_cur.publication_date) IS NULL THEN
      RAISE EXCEPTION 'Publication Number and Publication Date are required after completing the Publishing stage.';
    END IF;
    UPDATE public.patent_applications
    SET publication_number = COALESCE(NULLIF(TRIM(p_pub_number), ''), publication_number),
        publication_date = COALESCE(p_pub_date, publication_date),
        updated_at = NOW()
    WHERE id = p_patent_id;
  END IF;

  IF v_cur.current_stage = 'FER' AND p_to_stage IN ('HEARING', 'GRANTED') THEN
    IF NOT EXISTS (SELECT 1 FROM public.patent_fer_replies WHERE patent_application_id = p_patent_id) THEN
      RAISE EXCEPTION 'FER Reply (PDF or Word) must be uploaded before leaving the FER stage.';
    END IF;
  END IF;

  IF p_to_stage = 'HEARING' THEN
    IF COALESCE(p_hearing_at, v_cur.hearing_at) IS NULL THEN
      RAISE EXCEPTION 'Hearing Date & Time is required when moving to Hearing stage.';
    END IF;
    UPDATE public.patent_applications
    SET hearing_at = COALESCE(p_hearing_at, hearing_at),
        hearing_set_at = COALESCE(hearing_set_at, NOW()),
        updated_at = NOW()
    WHERE id = p_patent_id;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_stage_transition_details_v1(uuid, varchar, text, date, text, date, timestamptz) TO PUBLIC;

COMMIT;
