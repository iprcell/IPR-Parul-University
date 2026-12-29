BEGIN;

CREATE TABLE IF NOT EXISTS public.patent_form26 (
  patent_application_id uuid PRIMARY KEY REFERENCES public.patent_applications(id) ON DELETE CASCADE,
  stamp_paper_bytes bytea,
  stamp_paper_mime text,
  stamp_paper_name text,
  pu_signatory_name text NOT NULL DEFAULT 'Geetika Madan',
  pu_signature_bytes bytea,
  pu_signature_mime text,
  pu_signature_name text,
  applicant_signatures jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.portal_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.patent_form26 TO ipr_app;

COMMIT;
