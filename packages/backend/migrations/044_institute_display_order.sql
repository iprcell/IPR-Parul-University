BEGIN;

ALTER TABLE public.institutes ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0;

WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY display_order ASC, name ASC) AS rn
  FROM public.institutes
)
UPDATE public.institutes i
SET display_order = ranked.rn
FROM ranked
WHERE i.id = ranked.id AND i.display_order = 0;

CREATE OR REPLACE FUNCTION public.list_institutes_ordered_v1()
RETURNS TABLE (
  id uuid,
  name text,
  "addressLine" text,
  city text,
  state text,
  pincode text,
  country text,
  "isActive" boolean,
  "displayOrder" integer
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    id,
    name,
    address_line AS "addressLine",
    city,
    state,
    pincode,
    country,
    is_active AS "isActive",
    display_order AS "displayOrder"
  FROM public.institutes
  ORDER BY display_order ASC, name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.list_institutes_ordered_v1() TO PUBLIC;

CREATE OR REPLACE FUNCTION public.reorder_institutes_v1(p_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_idx integer := 1;
  v_id uuid;
BEGIN
  FOREACH v_id IN ARRAY p_ids LOOP
    UPDATE public.institutes
    SET display_order = v_idx, updated_at = NOW()
    WHERE id = v_id;
    v_idx := v_idx + 1;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.reorder_institutes_v1(uuid[]) TO PUBLIC;

COMMIT;
