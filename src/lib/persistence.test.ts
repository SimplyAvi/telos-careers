import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createDemoRepositories } from "@/data/seed";
import { discoverMigrations } from "@/lib/migrations";
import { assertValidConsentEvidence, assertValidDate, assertValidDateTime, assertValidId, assertValidMoney, isValidMoney, validateProviderProvenance } from "@/lib/validation";
import type { Application } from "@/types/domain";

const testDatabaseUrl = process.env.TELOS_TEST_DATABASE_URL;

if (!testDatabaseUrl) console.info("Skipped: live PostgreSQL/PostGIS migration execution was skipped because TELOS_TEST_DATABASE_URL is not configured.");

describe("database migration contract", () => {
  it.skipIf(!testDatabaseUrl)("applies the migration and exposes the normalized schema contract", () => {
    const migrationFiles = discoverMigrations().map((migration) => ["--file", resolve(process.cwd(), "db/migrations", migration.filename)]).flat();
    const output = execFileSync("psql", [
      "--dbname", testDatabaseUrl!, "--set", "ON_ERROR_STOP=1", "--quiet", "--tuples-only", "--no-align",
      "--command", "BEGIN",
      ...migrationFiles,
      "--command", `SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name IN ('candidates', 'resumes', 'agencies', 'recruiters', 'employers', 'fee_terms', 'job_orders', 'job_postings', 'applications', 'submissions', 'interviews', 'placements', 'agreements', 'invoices', 'payment_plans', 'payment_plan_installments', 'workforce_resources', 'events', 'training_programs', 'rsvps', 'event_attendees', 'event_follow_ups', 'payment_records', 'workflow_documents', 'auth_users', 'auth_accounts', 'auth_sessions', 'organizations', 'organization_memberships', 'organization_invitations', 'verification_requests', 'auth_events', 'resume_versions', 'resume_skill_evidence')) || '|' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'candidates' AND column_name IN ('target_roles', 'notes')) || '|' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'training_programs' AND column_name IN ('credential', 'duration', 'cost', 'mode', 'eligibility_tags', 'provenance', 'data_mode')) || '|' || (SELECT count(*) FROM information_schema.table_constraints WHERE table_name IN ('interviews', 'placements') AND constraint_type = 'FOREIGN KEY') || '|' || (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('workforce_resources_coordinates_gix', 'events_coordinates_gix', 'applications_stage_idx', 'applications_candidate_idx', 'submissions_application_idx', 'invoices_status_due_date_idx', 'events_starts_at_idx', 'auth_users_email_idx', 'organization_memberships_user_idx', 'resume_versions_resume_version_idx', 'resume_skill_evidence_candidate_skill_idx')) || '|' || (SELECT count(*) FROM pg_extension WHERE extname = 'postgis')`,
      "--command", "ROLLBACK",
    ], { encoding: "utf8" });
    expect(output.trim()).toBe("33|2|7|2|11|1");
  });
});

describe("repository contract", () => {
  it("supports seeded reads, replacement writes, and ID validation", () => {
    const repositories = createDemoRepositories();
    const candidate = repositories.candidates.get("cand-demo")!;
    expect(repositories.candidates.list()).toContain(candidate);
    const updated = repositories.candidates.save({ ...candidate, name: "Jordan Updated" });
    expect(repositories.candidates.get(candidate.id)?.name).toBe(updated.name);
    expect(() => repositories.candidates.save({ ...candidate, id: "Bad ID" })).toThrow("lowercase kebab-case");
  });
});

describe("persistence validation helpers", () => {
  it("validates IDs, dates, money, provenance, and consent evidence", () => {
    expect(() => assertValidId("candidate-1")).not.toThrow();
    expect(() => assertValidId("candidate_1")).toThrow();
    expect(() => assertValidDate("2026-09-04")).not.toThrow();
    expect(() => assertValidDate("2026-02-30")).toThrow();
    expect(() => assertValidDateTime("2026-09-04T12:00:00Z")).not.toThrow();
    expect(isValidMoney(10.25)).toBe(true);
    expect(isValidMoney(0.29)).toBe(true);
    expect(isValidMoney(10.255)).toBe(false);
    expect(() => assertValidMoney(-1)).toThrow();
    expect(validateProviderProvenance({ provider: "CareerOneStop", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: "fixture" })).toEqual([]);
    expect(validateProviderProvenance({ provider: "", dataMode: "live", retrievedAt: "bad", sourceContext: "" })).toHaveLength(3);
  });

  it("requires candidate-owned, non-future consent evidence", () => {
    const application: Application = {
      id: "application-1", candidateId: "candidate-1", jobId: "job-1", stage: "consent", appliedAt: "2026-09-01",
      ownerId: "recruiter-1", notes: [], consentStatus: "granted", consentSource: "signed representation agreement",
      consentActor: "candidate-1", consentAt: "2026-09-04T12:00:00Z", consentReason: "Candidate approved this employer submission.",
    };
    expect(() => assertValidConsentEvidence(application, "2026-09-04T13:00:00Z")).not.toThrow();
    expect(() => assertValidConsentEvidence({ ...application, consentActor: "recruiter-1" }, "2026-09-04T13:00:00Z")).toThrow("candidate");
    expect(() => assertValidConsentEvidence(application, "2026-09-04T11:00:00Z")).toThrow("future");
  });
});
