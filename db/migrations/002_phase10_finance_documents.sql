-- telos:migration id=002_phase10_finance_documents
-- telos:contract database=postgresql min_postgres=15 postgis=3
-- Phase 10 persistence contract. The application still fails closed until a
-- PostgreSQL repository adapter is implemented.

CREATE TABLE payment_records (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoices(id),
  payment_plan_id text REFERENCES payment_plans(id),
  installment_id text REFERENCES payment_plan_installments(id),
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL,
  recorded_at timestamptz NOT NULL,
  provider_mode text NOT NULL,
  provider_reference text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workflow_documents (
  id text PRIMARY KEY,
  kind text NOT NULL,
  status text NOT NULL,
  version_label text NOT NULL,
  generated_at timestamptz NOT NULL,
  required_signer_role text NOT NULL,
  template_label text NOT NULL,
  candidate_id text REFERENCES candidates(id),
  employer_id text REFERENCES employers(id),
  job_id text REFERENCES job_postings(id),
  application_id text REFERENCES applications(id),
  placement_id text REFERENCES placements(id),
  invoice_id text REFERENCES invoices(id),
  attorney_review_required boolean NOT NULL DEFAULT true,
  attorney_reviewed boolean NOT NULL DEFAULT false,
  attorney_reviewed_at timestamptz,
  review_notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payment_records_invoice_idx ON payment_records (invoice_id, recorded_at);
CREATE INDEX workflow_documents_application_idx ON workflow_documents (application_id);
CREATE INDEX workflow_documents_employer_idx ON workflow_documents (employer_id);
