-- telos:migration id=003_live_accounts_profiles_resumes
-- telos:contract database=postgresql min_postgres=15 postgis=3
-- Live account, organization, candidate profile, and resume history records.
-- This migration stores provider-neutral identity state only. It does not
-- add passwords, raw verification tokens, binary resume files, or provider
-- credentials.

ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS target_roles jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE employers
  ADD COLUMN IF NOT EXISTS work_email text,
  ADD COLUMN IF NOT EXISTS hiring_need text,
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE recruiters
  ADD COLUMN IF NOT EXISTS focus text,
  ADD COLUMN IF NOT EXISTS geography text,
  ADD COLUMN IF NOT EXISTS connection_needs text,
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE agencies
  ADD COLUMN IF NOT EXISTS recruiters jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE job_orders
  ADD COLUMN IF NOT EXISTS recruiter_id text REFERENCES recruiters(id),
  ADD COLUMN IF NOT EXISTS job_id text;

CREATE TABLE auth_users (
  id text PRIMARY KEY,
  display_name text NOT NULL,
  email text NOT NULL,
  email_verification_status text NOT NULL,
  credential_mode text NOT NULL,
  candidate_id text REFERENCES candidates(id),
  employer_id text,
  recruiter_id text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX auth_users_email_unique_idx ON auth_users (lower(email));

CREATE TABLE organizations (
  id text PRIMARY KEY,
  type text NOT NULL,
  name text NOT NULL,
  owner_user_id text NOT NULL REFERENCES auth_users(id),
  hiring_intent text,
  recruiting_focus text,
  geography text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE auth_accounts (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES auth_users(id),
  type text NOT NULL,
  organization_id text REFERENCES organizations(id),
  provider text NOT NULL,
  provider_subject text,
  created_at timestamptz NOT NULL
);

CREATE TABLE auth_sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES auth_users(id),
  organization_id text REFERENCES organizations(id),
  role text NOT NULL,
  organization_role text,
  mode text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE organization_memberships (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id),
  user_id text NOT NULL REFERENCES auth_users(id),
  role text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (organization_id, user_id)
);

CREATE TABLE organization_invitations (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id),
  email text NOT NULL,
  role text NOT NULL,
  invited_by_user_id text NOT NULL REFERENCES auth_users(id),
  status text NOT NULL,
  delivery text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX organization_invitations_pending_email_idx
  ON organization_invitations (organization_id, lower(email))
  WHERE status = 'pending';

CREATE TABLE verification_requests (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES auth_users(id),
  email text NOT NULL,
  status text NOT NULL,
  delivery text NOT NULL,
  requested_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE auth_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  user_id text REFERENCES auth_users(id),
  organization_id text REFERENCES organizations(id),
  outcome text NOT NULL,
  occurred_at timestamptz NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE resume_versions (
  id text PRIMARY KEY,
  resume_id text NOT NULL REFERENCES resumes(id),
  candidate_id text NOT NULL REFERENCES candidates(id),
  version integer NOT NULL CHECK (version >= 1),
  file_name text NOT NULL,
  text_content text NOT NULL,
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  titles jsonb NOT NULL DEFAULT '[]'::jsonb,
  source text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (resume_id, version)
);

CREATE TABLE resume_skill_evidence (
  id text PRIMARY KEY,
  resume_id text NOT NULL REFERENCES resumes(id),
  resume_version_id text NOT NULL REFERENCES resume_versions(id),
  candidate_id text NOT NULL REFERENCES candidates(id),
  skill text NOT NULL,
  evidence_text text NOT NULL,
  status text NOT NULL,
  source text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE INDEX auth_users_email_idx ON auth_users (lower(email));
CREATE INDEX auth_accounts_user_idx ON auth_accounts (user_id);
CREATE INDEX auth_sessions_user_expires_idx ON auth_sessions (user_id, expires_at);
CREATE INDEX organization_memberships_user_idx ON organization_memberships (user_id);
CREATE INDEX verification_requests_user_idx ON verification_requests (user_id, requested_at DESC);
CREATE INDEX auth_events_scope_idx ON auth_events (type, outcome, occurred_at DESC);
CREATE INDEX resumes_candidate_updated_idx ON resumes (candidate_id, updated_at DESC);
CREATE INDEX resume_versions_resume_version_idx ON resume_versions (resume_id, version DESC);
CREATE UNIQUE INDEX resume_skill_evidence_version_skill_unique_idx ON resume_skill_evidence (resume_version_id, lower(skill));
CREATE INDEX resume_skill_evidence_candidate_skill_idx ON resume_skill_evidence (candidate_id, lower(skill));
