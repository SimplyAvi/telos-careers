-- telos:migration id=006_credentials_audit_row_security
-- telos:contract database=postgresql min_postgres=15 postgis=3
-- Password credentials, platform roles, the append-only access audit log and row-level security.
--
-- Request context: the application connects as telos_app and sets these per transaction
-- (SET LOCAL telos.role = 'recruiter', ...): telos.role, telos.user_id, telos.org_id,
-- telos.org_role, telos.candidate_id, telos.employer_id, telos.recruiter_id. A connection with no
-- context sees no rows. telos.role = 'system' is for sign-in, sign-up and session lookup only.
-- Row security is ENABLEd, not FORCEd: the migration owner and superusers bypass it, so the
-- application must never connect as the owner.

ALTER TABLE auth_users
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS platform_role text CHECK (platform_role IN ('admin', 'auditor', 'service')),
  ADD COLUMN IF NOT EXISTS api_key_hash text,
  ADD COLUMN IF NOT EXISTS failed_sign_ins integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS totp_secret text,
  ADD COLUMN IF NOT EXISTS totp_last_step bigint;

CREATE TABLE access_audit (
  id text PRIMARY KEY,
  sequence bigint NOT NULL UNIQUE,
  occurred_at timestamptz NOT NULL,
  decision text NOT NULL CHECK (decision IN ('allow', 'deny')),
  reason text NOT NULL,
  permission text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  actor_user_id text,
  actor_role text,
  organization_id text,
  organization_role text,
  auth_method text,
  resource_type text,
  resource_id text,
  previous_hash text NOT NULL,
  hash text NOT NULL
);

CREATE INDEX access_audit_decision_idx ON access_audit (decision, occurred_at DESC);

DO $$ BEGIN
  CREATE ROLE telos_app NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE FUNCTION telos_ctx(name text) RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('telos.' || name, true), '') $$;
CREATE FUNCTION telos_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT telos_ctx('role') $$;
CREATE FUNCTION telos_is_system() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT telos_ctx('role') = 'system' $$;
CREATE FUNCTION telos_org() RETURNS text LANGUAGE sql STABLE AS $$ SELECT telos_ctx('org_id') $$;
CREATE FUNCTION telos_org_manager() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(telos_ctx('org_role') IN ('owner', 'admin'), false) $$;

-- Reads submissions without applying its row security, so an employer's view of applications does
-- not depend on a policy that itself reads applications.
CREATE FUNCTION telos_application_submitted(application text, employer text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM submissions s WHERE s.application_id = application AND s.employer_id = employer AND s.status = 'submitted') $$;

-- A recruiter reaches only rows whose organization is theirs; an employer only its own employer id.
-- Policies are written per command so members (read) and owners/admins (write) differ.

-- candidates and their résumé records
ALTER TABLE candidates ENABLE ROW LEVEL SECURITY;
CREATE POLICY candidates_system ON candidates FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY candidates_self ON candidates FOR ALL
  USING (telos_role() = 'candidate' AND id = telos_ctx('candidate_id'))
  WITH CHECK (telos_role() = 'candidate' AND id = telos_ctx('candidate_id'));
CREATE POLICY candidates_recruiter_read ON candidates FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id = candidates.id));

ALTER TABLE resumes ENABLE ROW LEVEL SECURITY;
CREATE POLICY resumes_system ON resumes FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY resumes_self ON resumes FOR ALL
  USING (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'))
  WITH CHECK (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'));
CREATE POLICY resumes_recruiter_read ON resumes FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id = resumes.candidate_id));

ALTER TABLE resume_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY resume_versions_system ON resume_versions FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY resume_versions_self ON resume_versions FOR ALL
  USING (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'))
  WITH CHECK (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'));
CREATE POLICY resume_versions_recruiter_read ON resume_versions FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id = resume_versions.candidate_id));

ALTER TABLE resume_skill_evidence ENABLE ROW LEVEL SECURITY;
CREATE POLICY resume_skill_evidence_system ON resume_skill_evidence FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY resume_skill_evidence_self ON resume_skill_evidence FOR ALL
  USING (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'))
  WITH CHECK (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'));
CREATE POLICY resume_skill_evidence_recruiter_read ON resume_skill_evidence FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id = resume_skill_evidence.candidate_id));

-- job postings and orders
ALTER TABLE job_postings ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_postings_system ON job_postings FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY job_postings_candidate_read ON job_postings FOR SELECT USING (telos_role() = 'candidate' AND status = 'active');
CREATE POLICY job_postings_recruiter ON job_postings FOR ALL
  USING (telos_role() = 'recruiter' AND organization_id = telos_org())
  WITH CHECK (telos_role() = 'recruiter' AND organization_id = telos_org() AND telos_org_manager());
CREATE POLICY job_postings_employer_read ON job_postings FOR SELECT
  USING (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org());
CREATE POLICY job_postings_employer_write ON job_postings FOR INSERT
  WITH CHECK (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org() AND telos_org_manager());
CREATE POLICY job_postings_employer_update ON job_postings FOR UPDATE
  USING (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org() AND telos_org_manager())
  WITH CHECK (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org() AND telos_org_manager());

ALTER TABLE job_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_orders_system ON job_orders FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY job_orders_recruiter ON job_orders FOR ALL
  USING (telos_role() = 'recruiter' AND organization_id = telos_org())
  WITH CHECK (telos_role() = 'recruiter' AND organization_id = telos_org() AND telos_org_manager());
CREATE POLICY job_orders_employer_read ON job_orders FOR SELECT
  USING (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org());
CREATE POLICY job_orders_employer_write ON job_orders FOR INSERT
  WITH CHECK (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org() AND telos_org_manager());
CREATE POLICY job_orders_employer_update ON job_orders FOR UPDATE
  USING (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org() AND telos_org_manager())
  WITH CHECK (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND organization_id = telos_org() AND telos_org_manager());

-- applications: a candidate sees their own, a recruiter their agency's, an employer only consented submissions
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY applications_system ON applications FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY applications_candidate ON applications FOR ALL
  USING (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'))
  WITH CHECK (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'));
CREATE POLICY applications_recruiter ON applications FOR ALL
  USING (telos_role() = 'recruiter' AND organization_id = telos_org())
  WITH CHECK (telos_role() = 'recruiter' AND organization_id = telos_org());
CREATE POLICY applications_employer_read ON applications FOR SELECT
  USING (telos_role() = 'employer' AND consent_status = 'granted' AND authorized_submission IS NOT NULL
    AND telos_application_submitted(id, telos_ctx('employer_id')));

-- records that hang off an application inherit its visibility through the applications policies
ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY submissions_system ON submissions FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY submissions_recruiter ON submissions FOR ALL
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id))
  WITH CHECK (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));
CREATE POLICY submissions_employer_read ON submissions FOR SELECT
  USING (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id'));

ALTER TABLE interviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY interviews_system ON interviews FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY interviews_visible ON interviews FOR SELECT
  USING (telos_role() IN ('candidate', 'recruiter', 'employer') AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));
CREATE POLICY interviews_recruiter_write ON interviews FOR ALL
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id))
  WITH CHECK (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

ALTER TABLE placements ENABLE ROW LEVEL SECURITY;
CREATE POLICY placements_system ON placements FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY placements_recruiter ON placements FOR ALL
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id))
  WITH CHECK (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

ALTER TABLE follow_up_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY follow_up_tasks_system ON follow_up_tasks FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY follow_up_tasks_recruiter ON follow_up_tasks FOR ALL
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id))
  WITH CHECK (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

ALTER TABLE employer_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY employer_reviews_system ON employer_reviews FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY employer_reviews_employer ON employer_reviews FOR ALL
  USING (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id'))
  WITH CHECK (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id') AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));
CREATE POLICY employer_reviews_recruiter_read ON employer_reviews FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

ALTER TABLE application_packets ENABLE ROW LEVEL SECURITY;
CREATE POLICY application_packets_system ON application_packets FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY application_packets_candidate ON application_packets FOR ALL
  USING (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'))
  WITH CHECK (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'));
CREATE POLICY application_packets_recruiter ON application_packets FOR ALL
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id))
  WITH CHECK (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

ALTER TABLE cover_letter_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY cover_letter_versions_system ON cover_letter_versions FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY cover_letter_versions_visible ON cover_letter_versions FOR ALL
  USING (telos_role() IN ('candidate', 'recruiter') AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id))
  WITH CHECK (telos_role() IN ('candidate', 'recruiter') AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

ALTER TABLE application_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY application_audit_system ON application_audit FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY application_audit_visible ON application_audit FOR SELECT
  USING (telos_role() IN ('candidate', 'recruiter') AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));
CREATE POLICY application_audit_append ON application_audit FOR INSERT
  WITH CHECK (telos_role() IN ('candidate', 'recruiter') AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

-- organizations and the people in them
ALTER TABLE employers ENABLE ROW LEVEL SECURITY;
CREATE POLICY employers_system ON employers FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY employers_own ON employers FOR SELECT USING (telos_role() = 'employer' AND id = telos_ctx('employer_id'));

ALTER TABLE recruiters ENABLE ROW LEVEL SECURITY;
CREATE POLICY recruiters_system ON recruiters FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY recruiters_agency ON recruiters FOR SELECT USING (telos_role() = 'recruiter' AND organization_id = telos_org());

ALTER TABLE agencies ENABLE ROW LEVEL SECURITY;
CREATE POLICY agencies_system ON agencies FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY agencies_own ON agencies FOR SELECT USING (telos_role() = 'recruiter' AND organization_id = telos_org());

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
CREATE POLICY organizations_system ON organizations FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY organizations_member ON organizations FOR SELECT USING (id = telos_org());

ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_memberships_system ON organization_memberships FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY organization_memberships_own_org ON organization_memberships FOR SELECT
  USING (organization_id = telos_org() AND (user_id = telos_ctx('user_id') OR telos_org_manager()));

ALTER TABLE organization_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_invitations_system ON organization_invitations FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY organization_invitations_manager ON organization_invitations FOR ALL
  USING (organization_id = telos_org() AND telos_org_manager())
  WITH CHECK (organization_id = telos_org() AND telos_org_manager());

-- identity: only the system role reads users, credentials and sessions. There is deliberately no
-- "read my own row" policy: row security cannot hide the password_hash column from its owner.
ALTER TABLE auth_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY auth_users_system ON auth_users FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());

ALTER TABLE auth_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY auth_accounts_system ON auth_accounts FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());

ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY auth_sessions_system ON auth_sessions FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());

ALTER TABLE verification_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY verification_requests_system ON verification_requests FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY verification_requests_self ON verification_requests FOR ALL
  USING (user_id = telos_ctx('user_id')) WITH CHECK (user_id = telos_ctx('user_id'));

ALTER TABLE auth_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY auth_events_append ON auth_events FOR INSERT WITH CHECK (telos_role() IS NOT NULL);
CREATE POLICY auth_events_auditor_read ON auth_events FOR SELECT USING (telos_role() IN ('auditor', 'system'));

-- finance: recruiters read through their applications, owners and admins write; employers read their own
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoices_system ON invoices FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY invoices_recruiter_read ON invoices FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM placements p WHERE p.id = placement_id));
CREATE POLICY invoices_recruiter_write ON invoices FOR INSERT
  WITH CHECK (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM placements p WHERE p.id = placement_id));
CREATE POLICY invoices_recruiter_update ON invoices FOR UPDATE
  USING (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM placements p WHERE p.id = placement_id))
  WITH CHECK (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM placements p WHERE p.id = placement_id));

ALTER TABLE payment_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY payment_plans_system ON payment_plans FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY payment_plans_recruiter_read ON payment_plans FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM invoices i WHERE i.id = invoice_id));
CREATE POLICY payment_plans_recruiter_write ON payment_plans FOR ALL
  USING (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM invoices i WHERE i.id = invoice_id))
  WITH CHECK (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM invoices i WHERE i.id = invoice_id));

ALTER TABLE payment_plan_installments ENABLE ROW LEVEL SECURITY;
CREATE POLICY payment_plan_installments_system ON payment_plan_installments FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY payment_plan_installments_recruiter_read ON payment_plan_installments FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM payment_plans p WHERE p.id = payment_plan_id));
CREATE POLICY payment_plan_installments_recruiter_write ON payment_plan_installments FOR ALL
  USING (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM payment_plans p WHERE p.id = payment_plan_id))
  WITH CHECK (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM payment_plans p WHERE p.id = payment_plan_id));

ALTER TABLE payment_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY payment_records_system ON payment_records FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY payment_records_recruiter_read ON payment_records FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM invoices i WHERE i.id = invoice_id));
CREATE POLICY payment_records_recruiter_write ON payment_records FOR INSERT
  WITH CHECK (telos_role() = 'recruiter' AND telos_org_manager() AND EXISTS (SELECT 1 FROM invoices i WHERE i.id = invoice_id));

ALTER TABLE fee_terms ENABLE ROW LEVEL SECURITY;
CREATE POLICY fee_terms_system ON fee_terms FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY fee_terms_recruiter_read ON fee_terms FOR SELECT
  USING (telos_role() = 'recruiter' AND (EXISTS (SELECT 1 FROM job_orders j WHERE j.fee_terms_id = fee_terms.id) OR EXISTS (SELECT 1 FROM invoices i WHERE i.fee_terms_id = fee_terms.id)));

ALTER TABLE agreements ENABLE ROW LEVEL SECURITY;
CREATE POLICY agreements_system ON agreements FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY agreements_party_read ON agreements FOR SELECT
  USING ((telos_role() = 'candidate' AND party_id = telos_ctx('candidate_id'))
      OR (telos_role() = 'employer' AND party_id = telos_ctx('employer_id'))
      OR (telos_role() = 'recruiter' AND (EXISTS (SELECT 1 FROM candidates c WHERE c.id = party_id) OR EXISTS (SELECT 1 FROM job_orders j WHERE j.employer_id = party_id))));

ALTER TABLE workflow_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflow_documents_system ON workflow_documents FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY workflow_documents_party_read ON workflow_documents FOR SELECT
  USING ((telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'))
      OR (telos_role() = 'employer' AND employer_id = telos_ctx('employer_id'))
      OR (telos_role() = 'recruiter' AND application_id IS NOT NULL AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id)));
CREATE POLICY workflow_documents_recruiter_write ON workflow_documents FOR ALL
  USING (telos_role() = 'recruiter' AND telos_org_manager() AND application_id IS NOT NULL AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id))
  WITH CHECK (telos_role() = 'recruiter' AND telos_org_manager() AND application_id IS NOT NULL AND EXISTS (SELECT 1 FROM applications a WHERE a.id = application_id));

-- shared reference data and event attendance
ALTER TABLE workforce_resources ENABLE ROW LEVEL SECURITY;
CREATE POLICY workforce_resources_read ON workforce_resources FOR SELECT USING (telos_role() IN ('candidate', 'recruiter', 'employer', 'admin', 'system'));
CREATE POLICY workforce_resources_system_write ON workforce_resources FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
CREATE POLICY events_read ON events FOR SELECT USING (telos_role() IN ('candidate', 'recruiter', 'employer', 'admin', 'system'));
CREATE POLICY events_system_write ON events FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
ALTER TABLE training_programs ENABLE ROW LEVEL SECURITY;
CREATE POLICY training_programs_read ON training_programs FOR SELECT USING (telos_role() IN ('candidate', 'recruiter', 'employer', 'admin', 'system'));
CREATE POLICY training_programs_system_write ON training_programs FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());

ALTER TABLE rsvps ENABLE ROW LEVEL SECURITY;
CREATE POLICY rsvps_system ON rsvps FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY rsvps_candidate ON rsvps FOR ALL
  USING (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'))
  WITH CHECK (telos_role() = 'candidate' AND candidate_id = telos_ctx('candidate_id'));
CREATE POLICY rsvps_recruiter_read ON rsvps FOR SELECT
  USING (telos_role() = 'recruiter' AND EXISTS (SELECT 1 FROM candidates c WHERE c.id = candidate_id));

ALTER TABLE event_attendees ENABLE ROW LEVEL SECURITY;
CREATE POLICY event_attendees_system ON event_attendees FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY event_attendees_recruiter ON event_attendees FOR ALL
  USING (telos_role() = 'recruiter' AND ((contact_type = 'candidate' AND EXISTS (SELECT 1 FROM candidates c WHERE c.id = contact_id)) OR (contact_type = 'employer' AND EXISTS (SELECT 1 FROM job_orders j WHERE j.employer_id = contact_id))))
  WITH CHECK (telos_role() = 'recruiter' AND ((contact_type = 'candidate' AND EXISTS (SELECT 1 FROM candidates c WHERE c.id = contact_id)) OR (contact_type = 'employer' AND EXISTS (SELECT 1 FROM job_orders j WHERE j.employer_id = contact_id))));
CREATE POLICY event_attendees_candidate_read ON event_attendees FOR SELECT
  USING (telos_role() = 'candidate' AND contact_type = 'candidate' AND contact_id = telos_ctx('candidate_id'));

ALTER TABLE event_follow_ups ENABLE ROW LEVEL SECURITY;
CREATE POLICY event_follow_ups_system ON event_follow_ups FOR ALL USING (telos_is_system()) WITH CHECK (telos_is_system());
CREATE POLICY event_follow_ups_recruiter ON event_follow_ups FOR ALL
  USING (telos_role() = 'recruiter' AND ((contact_type = 'candidate' AND EXISTS (SELECT 1 FROM candidates c WHERE c.id = contact_id)) OR (contact_type = 'employer' AND EXISTS (SELECT 1 FROM job_orders j WHERE j.employer_id = contact_id))))
  WITH CHECK (telos_role() = 'recruiter' AND ((contact_type = 'candidate' AND EXISTS (SELECT 1 FROM candidates c WHERE c.id = contact_id)) OR (contact_type = 'employer' AND EXISTS (SELECT 1 FROM job_orders j WHERE j.employer_id = contact_id))));
CREATE POLICY event_follow_ups_candidate_read ON event_follow_ups FOR SELECT
  USING (telos_role() = 'candidate' AND contact_type = 'candidate' AND contact_id = telos_ctx('candidate_id'));

-- access audit: any authenticated role may append its own decisions; only the auditor reads; nobody edits or deletes
ALTER TABLE access_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY access_audit_append ON access_audit FOR INSERT WITH CHECK (telos_role() IS NOT NULL);
CREATE POLICY access_audit_auditor_read ON access_audit FOR SELECT USING (telos_role() IN ('auditor', 'system'));

-- Appending needs only the newest entry, which every role may read through this function while the table stays auditor-only.
CREATE FUNCTION telos_access_audit_tail() RETURNS SETOF access_audit LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT * FROM access_audit ORDER BY sequence DESC LIMIT 1 $$;
REVOKE ALL ON FUNCTION telos_access_audit_tail() FROM PUBLIC;

CREATE FUNCTION telos_access_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION 'access_audit is append-only'; END $$;
CREATE TRIGGER access_audit_no_update BEFORE UPDATE OR DELETE ON access_audit
  FOR EACH ROW EXECUTE FUNCTION telos_access_audit_immutable();
CREATE TRIGGER access_audit_no_truncate BEFORE TRUNCATE ON access_audit
  FOR EACH STATEMENT EXECUTE FUNCTION telos_access_audit_immutable();

GRANT USAGE ON SCHEMA public TO telos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO telos_app;
REVOKE UPDATE, DELETE, TRUNCATE ON access_audit FROM telos_app;
GRANT EXECUTE ON FUNCTION telos_access_audit_tail() TO telos_app;
