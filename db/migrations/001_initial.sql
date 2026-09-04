-- telos:migration id=001_initial
-- telos:contract database=postgresql min_postgres=15 postgis=3
-- Telos Careers persistence contract.
-- PostgreSQL 15+ with PostGIS 3+ is the intended deployment target.
-- The application currently uses the TypeScript repository seam and never
-- connects to this migration without an explicitly configured adapter.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE candidates (
  id text PRIMARY KEY,
  name text NOT NULL,
  location text NOT NULL,
  target_title text NOT NULL,
  career_stage text NOT NULL,
  work_modes jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  salary_target numeric(12, 2) NOT NULL CHECK (salary_target >= 0),
  email text,
  resume_id text,
  consent_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE resumes (
  id text PRIMARY KEY,
  candidate_id text NOT NULL REFERENCES candidates(id),
  file_name text NOT NULL,
  text_content text NOT NULL,
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  titles jsonb NOT NULL DEFAULT '[]'::jsonb,
  source text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE agencies (
  id text PRIMARY KEY,
  name text NOT NULL,
  placement_fee_percent numeric(5, 2) NOT NULL CHECK (placement_fee_percent BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruiters (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  agency_id text NOT NULL REFERENCES agencies(id),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE employers (
  id text PRIMARY KEY,
  name text NOT NULL,
  industry text NOT NULL,
  location text NOT NULL,
  contact_name text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fee_terms (
  id text PRIMARY KEY,
  basis text NOT NULL,
  percent numeric(5, 2) CHECK (percent BETWEEN 0 AND 100),
  flat_amount numeric(12, 2) CHECK (flat_amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  guarantee_days integer NOT NULL CHECK (guarantee_days >= 0),
  payer text NOT NULL,
  attorney_review_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((basis = 'salary-percent' AND percent IS NOT NULL AND flat_amount IS NULL) OR (basis = 'flat-fee' AND flat_amount IS NOT NULL AND percent IS NULL))
);

CREATE TABLE job_orders (
  id text PRIMARY KEY,
  employer_id text NOT NULL REFERENCES employers(id),
  title text NOT NULL,
  openings integer NOT NULL CHECK (openings > 0),
  status text NOT NULL,
  fee_terms_id text REFERENCES fee_terms(id),
  required_skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  salary_min numeric(12, 2) CHECK (salary_min >= 0),
  salary_max numeric(12, 2) CHECK (salary_max >= 0),
  work_mode text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (salary_max IS NULL OR salary_min IS NULL OR salary_max >= salary_min)
);

CREATE TABLE job_postings (
  id text PRIMARY KEY,
  title text NOT NULL,
  employer text NOT NULL,
  location text NOT NULL,
  work_mode text NOT NULL,
  salary_min numeric(12, 2) NOT NULL CHECK (salary_min >= 0),
  salary_max numeric(12, 2) NOT NULL CHECK (salary_max >= salary_min),
  level text NOT NULL,
  required_skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  preferred_skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  source text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE applications (
  id text PRIMARY KEY,
  candidate_id text NOT NULL REFERENCES candidates(id),
  job_id text NOT NULL REFERENCES job_postings(id),
  stage text NOT NULL,
  applied_at timestamptz NOT NULL,
  owner_id text NOT NULL REFERENCES recruiters(id),
  notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  consent_status text,
  consent_source text,
  consent_actor text,
  consent_at timestamptz,
  authorized_submission jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE submissions (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  employer_id text NOT NULL REFERENCES employers(id),
  consent_at timestamptz,
  submitted_at timestamptz,
  status text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE interviews (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  event_id text,
  scheduled_at timestamptz NOT NULL,
  format text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE placements (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  event_id text,
  start_date date NOT NULL,
  salary numeric(12, 2) NOT NULL CHECK (salary >= 0),
  fee_amount numeric(12, 2) NOT NULL CHECK (fee_amount >= 0),
  guarantee_days integer NOT NULL CHECK (guarantee_days >= 0),
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE agreements (
  id text PRIMARY KEY,
  kind text NOT NULL,
  party_id text NOT NULL,
  status text NOT NULL,
  attorney_review_required boolean NOT NULL DEFAULT true,
  terms_summary text NOT NULL,
  review_notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invoices (
  id text PRIMARY KEY,
  placement_id text NOT NULL REFERENCES placements(id),
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  issued_at timestamptz,
  due_date date NOT NULL,
  status text NOT NULL,
  fee_terms_id text REFERENCES fee_terms(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_plans (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoices(id),
  installments integer NOT NULL CHECK (installments >= 2),
  installment_amount numeric(12, 2) CHECK (installment_amount >= 0),
  next_due_date date NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_plan_installments (
  id text PRIMARY KEY,
  payment_plan_id text NOT NULL REFERENCES payment_plans(id),
  installment_number integer NOT NULL CHECK (installment_number >= 1),
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  due_date date NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_plan_id, installment_number)
);

CREATE TABLE workforce_resources (
  id text PRIMARY KEY,
  name text NOT NULL,
  type text NOT NULL,
  location text NOT NULL,
  coordinates geography(Point, 4326) NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  url text NOT NULL,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE events (
  id text PRIMARY KEY,
  name text NOT NULL,
  host text NOT NULL,
  starts_at timestamptz NOT NULL,
  location text NOT NULL,
  coordinates geography(Point, 4326) NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  capacity integer NOT NULL CHECK (capacity > 0),
  registration_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE interviews
  ADD CONSTRAINT interviews_event_id_fkey FOREIGN KEY (event_id) REFERENCES events(id);

ALTER TABLE placements
  ADD CONSTRAINT placements_event_id_fkey FOREIGN KEY (event_id) REFERENCES events(id);

CREATE TABLE training_programs (
  id text PRIMARY KEY,
  name text NOT NULL,
  provider text NOT NULL,
  credential text NOT NULL,
  duration text NOT NULL,
  cost numeric(12, 2) CHECK (cost >= 0),
  mode text NOT NULL,
  location text NOT NULL,
  eligibility_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  occupations jsonb NOT NULL DEFAULT '[]'::jsonb,
  funding jsonb NOT NULL DEFAULT '[]'::jsonb,
  url text NOT NULL,
  provenance jsonb NOT NULL,
  data_mode text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rsvps (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES events(id),
  candidate_id text NOT NULL REFERENCES candidates(id),
  status text NOT NULL,
  checked_in boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, candidate_id)
);

CREATE TABLE event_attendees (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES events(id),
  contact_id text NOT NULL,
  contact_type text NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  checked_in boolean NOT NULL DEFAULT false,
  notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE event_follow_ups (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES events(id),
  contact_id text NOT NULL,
  contact_type text NOT NULL,
  due_at timestamptz NOT NULL,
  channel text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX workforce_resources_coordinates_gix ON workforce_resources USING gist (coordinates);
CREATE INDEX events_coordinates_gix ON events USING gist (coordinates);
CREATE INDEX applications_stage_idx ON applications (stage);
CREATE INDEX applications_candidate_idx ON applications (candidate_id);
CREATE INDEX submissions_application_idx ON submissions (application_id);
CREATE INDEX invoices_status_due_date_idx ON invoices (status, due_date);
CREATE INDEX events_starts_at_idx ON events (starts_at);
