BEGIN;

CREATE TABLE IF NOT EXISTS public.patent_fer_replies (
  patent_application_id uuid PRIMARY KEY REFERENCES public.patent_applications(id) ON DELETE CASCADE,
  file_bytes bytea NOT NULL,
  mime_type text NOT NULL,
  file_name text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.patent_fer_replies TO ipr_app;

COMMIT;
