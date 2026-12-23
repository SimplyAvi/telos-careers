import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migrationsDirectory = join(process.cwd(), "db", "migrations");

/** PGlite has no PostGIS: the extension, the coordinate columns and their spatial indexes are rewritten away, so every policy runs unchanged. */
function portable(sql: string): string {
  return sql.replace(/CREATE EXTENSION IF NOT EXISTS postgis;/g, "").replace(/CREATE INDEX[^;]*USING gist[^;]*;/gi, "").replaceAll("geography(Point, 4326)", "text");
}

let db: PGlite;

type Context = Partial<Record<"role" | "user_id" | "org_id" | "org_role" | "candidate_id" | "employer_id" | "recruiter_id", string>>;

/** Runs one statement as the restricted application role with the request context a route would set. */
async function as<T = Record<string, unknown>>(context: Context, sql: string): Promise<T[]> {
  await db.exec("BEGIN; SET LOCAL ROLE telos_app;");
  try {
    for (const [name, value] of Object.entries(context)) await db.query("SELECT set_config($1, $2, true)", [`telos.${name}`, value]);
    const result = await db.query<T>(sql);
    return result.rows;
  } finally {
    await db.exec("ROLLBACK;");
  }
}

const candidateA: Context = { role: "candidate", user_id: "user-a", candidate_id: "cand-a" };
const candidateB: Context = { role: "candidate", user_id: "user-b", candidate_id: "cand-b" };
const recruiterOwner: Context = { role: "recruiter", user_id: "user-r1", org_id: "org-r1", org_role: "owner", recruiter_id: "rec-1" };
const recruiterMember: Context = { ...recruiterOwner, user_id: "user-r2", org_role: "member" };
const rivalRecruiter: Context = { role: "recruiter", user_id: "user-r9", org_id: "org-r9", org_role: "owner", recruiter_id: "rec-9" };
const employerOwner: Context = { role: "employer", user_id: "user-e1", org_id: "org-e1", org_role: "owner", employer_id: "emp-1" };
const employerMember: Context = { ...employerOwner, user_id: "user-e2", org_role: "member" };
const rivalEmployer: Context = { role: "employer", user_id: "user-e9", org_id: "org-e9", org_role: "owner", employer_id: "emp-9" };
const admin: Context = { role: "admin", user_id: "user-admin" };
const auditor: Context = { role: "auditor", user_id: "user-audit" };

// Source: the plan item "row-level security". Each case names the attack it blocks.
describe("PostgreSQL row-level security (migrations 001-006 on PGlite)", () => {
  beforeAll(async () => {
    db = new PGlite();
    for (const file of readdirSync(migrationsDirectory).filter((name) => name.endsWith(".sql")).sort()) await db.exec(portable(readFileSync(join(migrationsDirectory, file), "utf8")));
    // Fixture rows omit audit timestamps; defaults are added here only, never in the shipped migrations.
    await db.exec(`DO $$ DECLARE c record; BEGIN
      FOR c IN SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('created_at', 'updated_at') AND column_default IS NULL LOOP
        EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET DEFAULT now()', c.table_name, c.column_name);
      END LOOP; END $$;`);
    await db.exec(`
      INSERT INTO auth_users (id, display_name, email, email_verification_status, credential_mode) VALUES
        ('user-r1', 'Avery', 'avery@example.test', 'verified', 'password'), ('user-e1', 'Maya', 'maya@example.test', 'verified', 'password'),
        ('user-r9', 'Ria', 'ria@rival.example', 'verified', 'password'), ('user-e9', 'Sam', 'sam@rival.example', 'verified', 'password');
      INSERT INTO organizations (id, type, name, owner_user_id) VALUES
        ('org-r1', 'recruiter', 'Telos Recruiting', 'user-r1'), ('org-e1', 'employer', 'Northside', 'user-e1'),
        ('org-r9', 'recruiter', 'Rival Search', 'user-r9'), ('org-e9', 'employer', 'Rival', 'user-e9');
      INSERT INTO candidates (id, name, location, target_title, career_stage, work_modes, skills, salary_target, email) VALUES
        ('cand-a', 'Ada Candidate', 'Chicago', 'Support', 'career-switcher', '[]', '[]', 0, 'ada@example.test'),
        ('cand-b', 'Bo Candidate', 'Chicago', 'Support', 'career-switcher', '[]', '[]', 0, 'bo@example.test');
      INSERT INTO resumes (id, candidate_id, file_name, text_content, skills, titles, source, updated_at) VALUES
        ('resume-a', 'cand-a', 'a.txt', 'Ada private resume text', '[]', '[]', 'upload', now()),
        ('resume-b', 'cand-b', 'b.txt', 'Bo private resume text', '[]', '[]', 'upload', now());
      INSERT INTO agencies (id, name, placement_fee_percent) VALUES ('agency-1', 'Telos Recruiting', 15);
      INSERT INTO recruiters (id, name, email, agency_id, active) VALUES ('rec-1', 'Avery', 'avery@example.test', 'agency-1', true);
      INSERT INTO employers (id, name, industry, location, contact_name, status) VALUES ('emp-1', 'Northside', 'Health', 'Chicago', 'Maya', 'active'), ('emp-9', 'Rival', 'Health', 'Chicago', 'Sam', 'active');
      INSERT INTO job_postings (id, organization_id, employer_id, title, employer, location, work_mode, salary_min, salary_max, level, required_skills, preferred_skills, source, status)
        VALUES ('job-1', 'org-r1', 'emp-1', 'Support', 'Northside', 'Chicago', 'hybrid', 1, 2, 'mid', '[]', '[]', 'demo', 'active'),
               ('job-draft', 'org-e1', 'emp-1', 'Draft', 'Northside', 'Chicago', 'hybrid', 1, 2, 'mid', '[]', '[]', 'demo', 'draft');
      INSERT INTO applications (id, organization_id, candidate_id, job_id, stage, applied_at, owner_id, notes, consent_status, authorized_submission)
        VALUES ('app-1', 'org-r1', 'cand-a', 'job-1', 'submitted', now(), 'rec-1', '[]', 'granted', '{"actor":"cand-a"}'::jsonb),
               ('app-2', 'org-r1', 'cand-b', 'job-1', 'sourced', now(), 'rec-1', '[]', 'requested', NULL);
      INSERT INTO submissions (id, application_id, employer_id, consent_at, submitted_at, status) VALUES ('sub-1', 'app-1', 'emp-1', now(), now(), 'submitted');
      INSERT INTO auth_users (id, display_name, email, email_verification_status, credential_mode, password_hash) VALUES ('user-a', 'Ada', 'ada@example.test', 'verified', 'password', 'scrypt$hash');
      INSERT INTO events (id, name, host, starts_at, location, coordinates, capacity) VALUES ('event-1', 'Career clinic', 'Telos', now(), 'Chicago', 'POINT(0 0)', 50);
      INSERT INTO rsvps (id, event_id, candidate_id, status) VALUES ('rsvp-a', 'event-1', 'cand-a', 'going');
      INSERT INTO event_follow_ups (id, event_id, contact_id, contact_type, due_at, channel, status) VALUES ('fu-a', 'event-1', 'cand-a', 'candidate', now(), 'call', 'open');
      INSERT INTO agreements (id, kind, party_id, status, terms_summary) VALUES ('agr-a', 'representation', 'cand-a', 'signed', 'Ada representation');
      INSERT INTO access_audit (id, sequence, occurred_at, decision, reason, permission, method, path, previous_hash, hash) VALUES ('audit-1', 1, now(), 'deny', 'role_required', 'crm.read', 'GET', '/api/crm-pipeline', '0', 'h1');
    `);
  });
  afterAll(async () => db.close());

  it("shows a connection with no context nothing", async () => {
    for (const table of ["candidates", "resumes", "applications", "job_postings", "auth_users", "access_audit"]) expect(await as({}, `SELECT id FROM ${table}`), table).toEqual([]);
  });

  it("lets a candidate read only their own profile, résumé and applications", async () => {
    expect(await as(candidateA, "SELECT id FROM candidates")).toEqual([{ id: "cand-a" }]);
    expect(await as(candidateA, "SELECT id FROM resumes")).toEqual([{ id: "resume-a" }]);
    expect(await as(candidateB, "SELECT id FROM applications")).toEqual([{ id: "app-2" }]);
    expect(await as(candidateA, "SELECT id FROM job_postings")).toEqual([{ id: "job-1" }]);
  });

  it("blocks a candidate from writing another candidate's résumé", async () => {
    await expect(as(candidateA, "INSERT INTO resumes (id, candidate_id, file_name, text_content, skills, titles, source, updated_at) VALUES ('resume-x', 'cand-b', 'x', 'x', '[]', '[]', 'u', now())")).rejects.toThrow(/row-level security/);
    expect(await as(candidateA, "UPDATE resumes SET text_content = 'overwritten' WHERE id = 'resume-b' RETURNING id")).toEqual([]);
  });

  it("scopes a recruiter to their agency's applications and the candidates on them", async () => {
    expect((await as(recruiterMember, "SELECT id FROM applications ORDER BY id")).map((row) => row.id)).toEqual(["app-1", "app-2"]);
    expect((await as(recruiterMember, "SELECT id FROM candidates ORDER BY id")).map((row) => row.id)).toEqual(["cand-a", "cand-b"]);
    expect(await as(rivalRecruiter, "SELECT id FROM applications")).toEqual([]);
    expect(await as(rivalRecruiter, "SELECT id FROM candidates")).toEqual([]);
    expect(await as(rivalRecruiter, "SELECT id FROM resumes")).toEqual([]);
  });

  // Source: review finding F1, a recruiter outside the candidate's applications must not read the candidate's RSVPs, follow-ups or agreements.
  it("limits a recruiter's event and agreement rows to candidates on the agency's applications", async () => {
    for (const table of ["rsvps", "event_follow_ups", "agreements"]) {
      expect((await as(recruiterMember, `SELECT id FROM ${table}`)).length, table).toBe(1);
      expect(await as(rivalRecruiter, `SELECT id FROM ${table}`), table).toEqual([]);
    }
  });

  it("lets only recruiter owners and admins write job postings", async () => {
    const insert = "INSERT INTO job_postings (id, organization_id, title, employer, location, work_mode, salary_min, salary_max, level, required_skills, preferred_skills, source) VALUES ('job-new', 'org-r1', 'T', 'E', 'L', 'hybrid', 1, 2, 'mid', '[]', '[]', 'demo')";
    await expect(as(recruiterMember, insert)).rejects.toThrow(/row-level security/);
    await expect(as(recruiterOwner, insert)).resolves.toEqual([]);
    await expect(as(rivalRecruiter, insert)).rejects.toThrow(/row-level security/);
  });

  it("shows an employer only consented, submitted applications for its own employer id", async () => {
    expect(await as(employerOwner, "SELECT id FROM applications")).toEqual([{ id: "app-1" }]);
    expect(await as(employerMember, "SELECT id FROM applications")).toEqual([{ id: "app-1" }]);
    expect(await as(rivalEmployer, "SELECT id FROM applications")).toEqual([]);
    expect(await as(employerOwner, "SELECT id FROM candidates")).toEqual([]);
    expect(await as(employerOwner, "SELECT id FROM resumes")).toEqual([]);
  });

  it("lets only employer owners and admins create postings, and keeps rivals out of them", async () => {
    const insert = "INSERT INTO job_postings (id, organization_id, employer_id, title, employer, location, work_mode, salary_min, salary_max, level, required_skills, preferred_skills, source) VALUES ('job-e', 'org-e1', 'emp-1', 'T', 'E', 'L', 'hybrid', 1, 2, 'mid', '[]', '[]', 'demo')";
    await expect(as(employerMember, insert)).rejects.toThrow(/row-level security/);
    await expect(as(employerOwner, insert)).resolves.toEqual([]);
    expect((await as(employerMember, "SELECT id FROM job_postings")).map((row) => row.id)).toEqual(["job-draft"]);
    expect(await as(rivalEmployer, "SELECT id FROM job_postings")).toEqual([]);
  });

  it("gives platform admin no rows from candidate, recruiter or employer tables", async () => {
    for (const table of ["candidates", "resumes", "applications", "job_postings", "submissions", "invoices", "auth_users", "auth_sessions", "access_audit"]) expect(await as(admin, `SELECT * FROM ${table}`), table).toEqual([]);
  });

  it("lets the auditor read the access audit and nothing else", async () => {
    expect(await as(auditor, "SELECT id FROM access_audit")).toEqual([{ id: "audit-1" }]);
    for (const table of ["candidates", "applications", "auth_users", "job_postings"]) expect(await as(auditor, `SELECT id FROM ${table}`), table).toEqual([]);
  });

  it("keeps password hashes out of reach of every business role", async () => {
    for (const context of [candidateB, recruiterOwner, employerOwner, admin, auditor]) expect(await as(context, "SELECT password_hash FROM auth_users")).toEqual([]);
    expect(await as(candidateA, "SELECT id FROM auth_users")).toEqual([]);
    expect(await as({ role: "system" }, "SELECT password_hash FROM auth_users WHERE id = 'user-a'")).toEqual([{ password_hash: "scrypt$hash" }]);
  });

  // Source: review finding F6, every role appends to the log, so each must find the newest sequence without reading the table.
  it("lets any role read only the newest audit entry through the tail function", async () => {
    for (const context of [candidateA, recruiterMember, employerMember, admin]) {
      expect(await as(context, "SELECT id FROM access_audit"), "table").toEqual([]);
      expect(await as(context, "SELECT sequence FROM telos_access_audit_tail()")).toEqual([{ sequence: 1 }]);
    }
  });

  it("keeps the access audit append-only for the application role", async () => {
    const entry = (id: string, sequence: number) => `INSERT INTO access_audit (id, sequence, occurred_at, decision, reason, permission, method, path, previous_hash, hash) VALUES ('${id}', ${sequence}, now(), 'allow', 'ok', 'p', 'GET', '/x', 'h1', 'h2')`;
    await expect(as(candidateA, entry("audit-2", 2))).resolves.toEqual([]);
    await expect(as({}, entry("audit-3", 3))).rejects.toThrow(/row-level security/);
    await expect(as(auditor, "UPDATE access_audit SET decision = 'allow'")).rejects.toThrow(/permission denied/);
    await expect(as(auditor, "DELETE FROM access_audit")).rejects.toThrow(/permission denied/);
    await expect(db.exec("UPDATE access_audit SET reason = 'edited'")).rejects.toThrow(/append-only/);
  });
});
