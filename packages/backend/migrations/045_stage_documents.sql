BEGIN;

CREATE TABLE IF NOT EXISTS public.patent_stage_documents (
  patent_application_id uuid NOT NULL REFERENCES public.patent_applications(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('PAYMENT_RECEIPT', 'PUBLISHED_PATENT', 'FER_REPLY')),
  file_bytes bytea NOT NULL,
  mime_type text NOT NULL,
  file_name text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (patent_application_id, doc_type)
);

INSERT INTO public.patent_stage_documents (patent_application_id, doc_type, file_bytes, mime_type, file_name, uploaded_at)
SELECT patent_application_id, 'FER_REPLY', file_bytes, mime_type, file_name, uploaded_at
FROM public.patent_fer_replies
ON CONFLICT (patent_application_id, doc_type) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.patent_stage_documents TO ipr_app;

COMMIT;
