-- telos:migration id=004_employer_recruiter_production_data
-- telos:contract database=postgresql min_postgres=15 postgis=3
-- Employer-owned hiring needs and the first live recruiter CRM persistence slice.
-- This migration stores tenant-scoped workflow records only. It does not add
-- provider credentials, email delivery, calendar delivery, payment rails, or
-- private candidate resume blobs.

ALTER TABLE employers
  ADD COLUMN IF NOT EXISTS organization_id text REFERENCES organizations(id);

ALTER TABLE recruiters
  ADD COLUMN IF NOT EXISTS organization_id text REFERENCES organizations(id);

ALTER TABLE agencies
  ADD COLUMN IF NOT EXISTS organization_id text REFERENCES organizations(id);

ALTER TABLE job_postings
  ADD COLUMN IF NOT EXISTS organization_id text REFERENCES organizations(id),
  ADD COLUMN IF NOT EXISTS employer_id text REFERENCES employers(id),
  ADD COLUMN IF NOT EXISTS recruiter_id text REFERENCES recruiters(id),
  ADD COLUMN IF NOT EXISTS creator_user_id text REFERENCES auth_users(id),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

ALTER TABLE job_orders
  ADD COLUMN IF NOT EXISTS organization_id text REFERENCES organizations(id),
  ADD COLUMN IF NOT EXISTS creator_user_id text REFERENCES auth_users(id);

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS organization_id text REFERENCES organizations(id),
  ADD COLUMN IF NOT EXISTS consent_reason text;

CREATE TABLE IF NOT EXISTS follow_up_tasks (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  contact_id text NOT NULL,
  contact_type text NOT NULL,
  due_at timestamptz NOT NULL,
  channel text NOT NULL,
  status text NOT NULL,
  note text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employer_reviews (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  employer_id text NOT NULL REFERENCES employers(id),
  action text NOT NULL,
  reason text,
  actor text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employers_organization_idx ON employers (organization_id);
CREATE INDEX IF NOT EXISTS recruiters_organization_idx ON recruiters (organization_id);
CREATE INDEX IF NOT EXISTS agencies_organization_idx ON agencies (organization_id);
CREATE INDEX IF NOT EXISTS job_postings_employer_org_idx ON job_postings (employer_id, organization_id, status);
CREATE INDEX IF NOT EXISTS job_postings_recruiter_org_idx ON job_postings (recruiter_id, organization_id, status);
CREATE INDEX IF NOT EXISTS job_orders_org_status_idx ON job_orders (organization_id, status);
CREATE INDEX IF NOT EXISTS applications_org_stage_idx ON applications (organization_id, stage);
CREATE INDEX IF NOT EXISTS applications_owner_stage_idx ON applications (owner_id, stage);
CREATE INDEX IF NOT EXISTS submissions_employer_status_idx ON submissions (employer_id, status);
CREATE INDEX IF NOT EXISTS follow_up_tasks_application_idx ON follow_up_tasks (application_id, due_at);
CREATE INDEX IF NOT EXISTS employer_reviews_application_idx ON employer_reviews (application_id, employer_id);
