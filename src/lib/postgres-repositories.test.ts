import { describe, expect, it } from "vitest";
import { createOrganizationInvitation, provisionIdentity } from "@/lib/account-service";
import { createPostgresRepositoriesFromStore, type DbRow, type PostgresStore } from "@/lib/postgres-repositories";
import type { CandidateProfile, JobPosting, Resume } from "@/types/domain";

class MemoryPostgresStore implements PostgresStore {
  private readonly tables = new Map<string, Map<string, DbRow>>();

  list(table: string): DbRow[] {
    return [...(this.tables.get(table)?.values() ?? [])];
  }

  get(table: string, id: string): DbRow | undefined {
    return this.tables.get(table)?.get(id);
  }

  upsert(table: string, row: DbRow): void {
    const id = String(row.id);
    const records = this.tables.get(table) ?? new Map<string, DbRow>();
    records.set(id, { ...records.get(id), ...row });
    this.tables.set(table, records);
  }

  nextResumeVersion(resumeId: string): number {
    const versions = this.list("resume_versions").filter((row) => row.resume_id === resumeId).map((row) => Number(row.version));
    return Math.max(0, ...versions) + 1;
  }
}

const candidate: CandidateProfile = {
  id: "candidate-live-test",
  name: "Live Candidate",
  email: "candidate-live@example.test",
  location: "60601",
  targetTitle: "Support Specialist",
  targetRoles: ["Support Specialist", "Help Desk Analyst"],
  careerStage: "career-switcher",
  workModes: ["remote", "hybrid"],
  skills: ["ticketing"],
  salaryTarget: 0,
  notes: "Prefers structured onboarding.",
};

describe("PostgreSQL live repository slice", () => {
  it("persists account and candidate profile records across repository instances without demo accounts", () => {
    const store = new MemoryPostgresStore();
    const first = createPostgresRepositoriesFromStore(store);
    first.candidates.save(candidate);
    const identity = provisionIdentity(first, {
      displayName: candidate.name,
      email: candidate.email!,
      type: "candidate",
      role: "candidate",
      candidateId: candidate.id,
      mode: "provider",
    });
    expect("code" in identity).toBe(false);
    if ("code" in identity) return;

    const second = createPostgresRepositoriesFromStore(store);
    expect(second.demoAccounts.list()).toEqual([]);
    expect(() => second.demoAccounts.save({
      id: "account-live-test",
      persona: "candidate",
      role: "candidate",
      displayName: "Should Not Persist",
      initials: "SN",
      source: "created",
      createdAt: "2026-09-15T00:00:00.000Z",
    })).toThrow("Demo account records are disabled");
    expect(second.candidates.get(candidate.id)).toMatchObject({ targetRoles: candidate.targetRoles, notes: candidate.notes });
    expect(second.authUsers.get(identity.user.id)).toMatchObject({ credentialMode: "provider-managed", emailVerificationStatus: "not-configured", candidateId: candidate.id });
    expect(second.authSessions.get(identity.session.id)).toMatchObject({ mode: "provider", role: "candidate", userId: identity.user.id });
    expect(second.verificationRequests.list()).toEqual(expect.arrayContaining([expect.objectContaining({ delivery: "not-configured", status: "not-configured" })]));
  });

  it("enforces organization membership for live invitations", () => {
    const store = new MemoryPostgresStore();
    const repositories = createPostgresRepositoriesFromStore(store);
    const owner = provisionIdentity(repositories, {
      displayName: "Employer Owner",
      email: "owner@example.test",
      type: "organization",
      role: "employer",
      organization: { type: "employer", name: "Live Employer", hiringIntent: "Support hiring", geography: "Chicago" },
      mode: "provider",
    });
    expect("code" in owner).toBe(false);
    if ("code" in owner) return;
    const invitation = createOrganizationInvitation(repositories, {
      organizationId: owner.organization!.id,
      invitedByUserId: owner.user.id,
      email: "teammate@example.test",
      role: "member",
      mode: "provider",
    });
    expect(invitation).toMatchObject({ delivery: "not-configured", status: "pending" });
    const outsider = provisionIdentity(repositories, {
      displayName: "Outsider Candidate",
      email: "outsider@example.test",
      type: "candidate",
      role: "candidate",
      candidateId: "candidate-outsider",
      mode: "provider",
    });
    expect("code" in outsider).toBe(false);
    if ("code" in outsider) return;
    expect(createOrganizationInvitation(repositories, {
      organizationId: owner.organization!.id,
      invitedByUserId: outsider.user.id,
      email: "blocked@example.test",
      role: "member",
      mode: "provider",
    })).toMatchObject({ code: "organization_access_denied", status: 403 });
  });

  it("persists resume versions and candidate-reviewed skill evidence", () => {
    const store = new MemoryPostgresStore();
    const first = createPostgresRepositoriesFromStore(store);
    first.candidates.save(candidate);
    const job: JobPosting = {
      id: "job-live-test",
      title: "Support Specialist",
      employer: "Live Employer",
      location: "Chicago, IL",
      workMode: "hybrid",
      salaryMin: 50000,
      salaryMax: 65000,
      level: "entry",
      requiredSkills: ["ticketing"],
      preferredSkills: ["servicenow"],
      source: "test",
    };
    first.jobs.save(job);
    const firstResume: Resume = {
      id: "resume-live-test",
      candidateId: candidate.id,
      fileName: "resume.txt",
      text: "Resolved ticketing requests for internal teams.",
      skills: ["ticketing"],
      titles: ["Support Specialist"],
      updatedAt: "2026-09-15T00:00:00.000Z",
      source: "upload",
    };
    first.resumes.save(firstResume);
    first.resumes.save({ ...firstResume, text: "Resolved ticketing requests and documented ServiceNow workflows.", skills: ["ticketing", "ServiceNow"], updatedAt: "2026-09-15T01:00:00.000Z" });

    const second = createPostgresRepositoriesFromStore(store);
    expect(second.resumes.get(firstResume.id)).toMatchObject({ skills: ["ticketing", "ServiceNow"] });
    expect(second.jobs.get(job.id)).toMatchObject({ requiredSkills: ["ticketing"], preferredSkills: ["servicenow"] });
    expect(second.resumeVersions.list().filter((version) => version.resumeId === firstResume.id).map((version) => version.version)).toEqual([1, 2]);
    expect(second.resumeSkillEvidence.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ resumeVersionId: "resume-version-resume-live-test-2", skill: "ServiceNow", status: "candidate-reviewed", source: "resume-text" }),
    ]));
  });
});
