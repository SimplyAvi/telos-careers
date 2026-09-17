-- telos:migration id=005_application_packet_production_hardening
-- telos:contract database=postgresql min_postgres=15 postgis=3
-- Production-shaped assisted application persistence. This stores candidate-
-- approved packet workflow state only; it does not add job-board credentials,
-- CAPTCHA bypass, uncontrolled browser submission, email delivery, document
-- signing, object storage, or payment processor charging.

ALTER TABLE payment_plans
  ALTER COLUMN next_due_date DROP NOT NULL;

CREATE TABLE IF NOT EXISTS application_packets (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  candidate_id text NOT NULL REFERENCES candidates(id),
  job_id text NOT NULL REFERENCES job_postings(id),
  employer_id text REFERENCES employers(id),
  packet_version integer NOT NULL CHECK (packet_version >= 1),
  status text NOT NULL,
  destination jsonb NOT NULL,
  candidate_summary jsonb NOT NULL,
  resume_evidence_summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewed_skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  work_preferences jsonb NOT NULL DEFAULT '[]'::jsonb,
  availability text,
  salary_expectation numeric(12, 2) CHECK (salary_expectation >= 0),
  match_rationale jsonb NOT NULL DEFAULT '[]'::jsonb,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  cover_letter_version_id text,
  approved_packet_version integer CHECK (approved_packet_version >= 1),
  approved_cover_letter_version_id text,
  approved_destination_id text,
  submission_status text NOT NULL,
  failure_reason text,
  retryable boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS cover_letter_versions (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  version integer NOT NULL CHECK (version >= 1),
  label text NOT NULL,
  content text NOT NULL,
  source text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS application_audit (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  candidate_id text NOT NULL REFERENCES candidates(id),
  job_id text NOT NULL REFERENCES job_postings(id),
  employer_id text REFERENCES employers(id),
  destination_id text NOT NULL,
  packet_version integer NOT NULL CHECK (packet_version >= 1),
  cover_letter_version text,
  actor_id text NOT NULL,
  actor_role text NOT NULL,
  timestamp timestamptz NOT NULL,
  action text NOT NULL,
  approval_source text,
  submission_status text NOT NULL,
  failure_reason text,
  retryable boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS application_packets_candidate_status_idx ON application_packets (candidate_id, status);
CREATE INDEX IF NOT EXISTS application_packets_application_idx ON application_packets (application_id);
CREATE INDEX IF NOT EXISTS application_packets_employer_idx ON application_packets (employer_id);
CREATE INDEX IF NOT EXISTS cover_letter_versions_application_idx ON cover_letter_versions (application_id, version);
CREATE INDEX IF NOT EXISTS application_audit_application_idx ON application_audit (application_id, timestamp);
