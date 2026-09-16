import { describe, expect, it } from "vitest";
import { createOrganizationInvitation, provisionIdentity } from "@/lib/account-service";
import { canEmployerAccessApplication, canRecruiterAccessApplication, canRecruiterAccessJobOrder, getAuthSession } from "@/lib/auth";
import { employerApplicationView } from "@/lib/employer-review";
import { createPostgresRepositoriesFromStore, type DbRow, type PostgresStore } from "@/lib/postgres-repositories";
import type { CandidateProfile, Employer, JobPosting, Recruiter, Resume } from "@/types/domain";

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
    expect(second.candidates.get("candidate_live_test")).toBeUndefined();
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

  it("reconstructs live employer and recruiter entity links from sessions", () => {
    const store = new MemoryPostgresStore();
    const repositories = createPostgresRepositoriesFromStore(store);
    const employer = provisionIdentity(repositories, {
      displayName: "Employer Owner",
      email: "linked-employer@example.test",
      type: "organization",
      role: "employer",
      employerId: "employer-linked",
      organization: { type: "employer", name: "Linked Employer" },
      mode: "provider",
    });
    expect("code" in employer).toBe(false);
    if ("code" in employer) return;
    const recruiter = provisionIdentity(repositories, {
      displayName: "Recruiter Owner",
      email: "linked-recruiter@example.test",
      type: "organization",
      role: "recruiter",
      recruiterId: "recruiter-linked",
      organization: { type: "recruiter", name: "Linked Recruiting" },
      mode: "provider",
    });
    expect("code" in recruiter).toBe(false);
    if ("code" in recruiter) return;
    expect(getAuthSession(new Request("http://localhost", { headers: { "x-telos-live-session": employer.session.id } }), repositories)?.actor.employerId).toBe("employer-linked");
    expect(getAuthSession(new Request("http://localhost", { headers: { "x-telos-live-session": recruiter.session.id } }), repositories)?.actor.recruiterId).toBe("recruiter-linked");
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
    first.resumes.save({ ...firstResume, text: "Resolved ticketing requests and documented ServiceNow workflows.", skills: ["ticketing", "ServiceNow", "C++", "C#"], updatedAt: "2026-09-15T01:00:00.000Z" });

    const second = createPostgresRepositoriesFromStore(store);
    expect(second.resumes.get(firstResume.id)).toMatchObject({ skills: ["ticketing", "ServiceNow", "C++", "C#"] });
    expect(second.jobs.get(job.id)).toMatchObject({ requiredSkills: ["ticketing"], preferredSkills: ["servicenow"] });
    expect(second.resumeVersions.list().filter((version) => version.resumeId === firstResume.id).map((version) => version.version)).toEqual([1, 2]);
    expect(second.resumeSkillEvidence.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ resumeVersionId: "resume-version-resume-live-test-2", skill: "ServiceNow", status: "candidate-reviewed", source: "resume-text" }),
      expect.objectContaining({ resumeVersionId: "resume-version-resume-live-test-2", skill: "C++" }),
      expect.objectContaining({ resumeVersionId: "resume-version-resume-live-test-2", skill: "C#" }),
    ]));
    const punctuationEvidence = second.resumeSkillEvidence.list().filter((item) => item.resumeVersionId === "resume-version-resume-live-test-2" && ["C++", "C#"].includes(item.skill));
    expect(new Set(punctuationEvidence.map((item) => item.id)).size).toBe(2);
  });

  it("persists employer hiring needs and recruiter CRM records with organization boundaries", () => {
    const store = new MemoryPostgresStore();
    const first = createPostgresRepositoriesFromStore(store);
    const employerIdentity = provisionIdentity(first, {
      displayName: "Hiring Owner",
      email: "hiring-owner@example.test",
      type: "organization",
      role: "employer",
      employerId: "employer-live-org",
      organization: { type: "employer", name: "Live Hiring Co", hiringIntent: "Support hiring" },
      mode: "provider",
    });
    const recruiterA = provisionIdentity(first, {
      displayName: "Agency A Owner",
      email: "agency-a@example.test",
      type: "organization",
      role: "recruiter",
      recruiterId: "recruiter-live-a",
      organization: { type: "recruiter", name: "Agency A", recruitingFocus: "Support", geography: "Chicago" },
      mode: "provider",
    });
    const recruiterB = provisionIdentity(first, {
      displayName: "Agency B Owner",
      email: "agency-b@example.test",
      type: "organization",
      role: "recruiter",
      recruiterId: "recruiter-live-b",
      organization: { type: "recruiter", name: "Agency B", recruitingFocus: "Support", geography: "Chicago" },
      mode: "provider",
    });
    expect("code" in employerIdentity).toBe(false);
    expect("code" in recruiterA).toBe(false);
    expect("code" in recruiterB).toBe(false);
    if ("code" in employerIdentity || "code" in recruiterA || "code" in recruiterB) return;

    const employer: Employer = { id: "employer-live-org", organizationId: employerIdentity.organization!.id, name: "Live Hiring Co", industry: "Healthcare", location: "Chicago, IL", contactName: "Hiring Owner", status: "active" };
    const recruiter: Recruiter = { id: "recruiter-live-a", organizationId: recruiterA.organization!.id, name: "Agency A Owner", email: "agency-a@example.test", agencyId: "agency-live-a", active: true };
    first.employers.save(employer);
    first.agencies.save({ id: "agency-live-a", organizationId: recruiterA.organization!.id, name: "Agency A", recruiters: [recruiter.id], placementFeePercent: 15 });
    first.agencies.save({ id: "agency-live-b", organizationId: recruiterB.organization!.id, name: "Agency B", recruiters: ["recruiter-live-b"], placementFeePercent: 15 });
    first.recruiters.save(recruiter);
    first.recruiters.save({ id: "recruiter-live-b", organizationId: recruiterB.organization!.id, name: "Agency B Owner", email: "agency-b@example.test", agencyId: "agency-live-b", active: true });
    first.candidates.save(candidate);
    first.jobs.save({
      id: "job-live-org-a",
      organizationId: recruiterA.organization!.id,
      employerId: employer.id,
      recruiterId: recruiter.id,
      creatorUserId: recruiterA.user.id,
      status: "active",
      title: "Support Analyst",
      employer: employer.name,
      location: "Chicago, IL",
      workMode: "hybrid",
      salaryMin: 60000,
      salaryMax: 72000,
      level: "mid",
      requiredSkills: ["ticketing"],
      preferredSkills: [],
      source: "test",
      createdAt: "2026-09-15T00:00:00.000Z",
      updatedAt: "2026-09-15T00:00:00.000Z",
    });
    first.jobs.save({ ...first.jobs.get("job-live-org-a")!, id: "job-live-org-b", organizationId: recruiterB.organization!.id, recruiterId: "recruiter-live-b" });
    first.jobOrders.save({ id: "order-live-org-a", organizationId: recruiterA.organization!.id, creatorUserId: recruiterA.user.id, employerId: employer.id, recruiterId: recruiter.id, jobId: "job-live-org-a", title: "Support Analyst", openings: 1, status: "active", createdAt: "2026-09-15T00:00:00.000Z", updatedAt: "2026-09-15T00:00:00.000Z" });
    first.jobOrders.save({ id: "order-live-org-b", organizationId: recruiterB.organization!.id, creatorUserId: recruiterB.user.id, employerId: employer.id, recruiterId: "recruiter-live-b", jobId: "job-live-org-b", title: "Other Agency Role", openings: 1, status: "active" });
    first.applications.save({
      id: "application-live-org-a",
      organizationId: recruiterA.organization!.id,
      candidateId: candidate.id,
      jobId: "job-live-org-a",
      stage: "submitted",
      appliedAt: "2026-09-15T00:00:00.000Z",
      ownerId: recruiter.id,
      notes: ["candidate approved packet"],
      consentStatus: "granted",
      consentSource: "candidate portal consent",
      consentActor: candidate.id,
      consentAt: "2026-09-15T01:00:00.000Z",
      consentReason: "Candidate approved Live Hiring Co submission.",
      authorizedSubmission: { actor: candidate.id, consentSource: "candidate portal consent", reason: "Candidate approved Live Hiring Co submission.", timestamp: "2026-09-15T01:00:00.000Z" },
    });
    first.applications.save({ id: "application-live-org-b", organizationId: recruiterB.organization!.id, candidateId: candidate.id, jobId: "job-live-org-b", stage: "review", appliedAt: "2026-09-15T00:00:00.000Z", ownerId: "recruiter-live-b", notes: [] });
    first.submissions.save({ id: "submission-live-org-a", applicationId: "application-live-org-a", employerId: employer.id, consentAt: "2026-09-15T01:00:00.000Z", submittedAt: "2026-09-15T01:05:00.000Z", status: "submitted", reason: "Candidate approved Live Hiring Co submission." });
    first.interviews.save({ id: "interview-live-org-a", applicationId: "application-live-org-a", scheduledAt: "2026-09-16T15:00:00.000Z", format: "video", status: "scheduled" });
    first.followUpTasks.save({ id: "follow-up-live-org-a", applicationId: "application-live-org-a", contactId: candidate.id, contactType: "candidate", dueAt: "2026-09-16T16:00:00.000Z", channel: "call", status: "open", note: "Confirm interview time.", createdBy: recruiter.id, createdAt: "2026-09-15T02:00:00.000Z" });
    first.employerReviews.save({ id: "review-live-org-a", applicationId: "application-live-org-a", employerId: employer.id, action: "interested", actor: employer.id, reason: "Relevant support experience.", createdAt: "2026-09-15T03:00:00.000Z" });

    const second = createPostgresRepositoriesFromStore(store);
    const recruiterASession = getAuthSession(new Request("http://localhost", { headers: { "x-telos-live-session": recruiterA.session.id } }), second);
    const recruiterBSession = getAuthSession(new Request("http://localhost", { headers: { "x-telos-live-session": recruiterB.session.id } }), second);
    const employerSession = getAuthSession(new Request("http://localhost", { headers: { "x-telos-live-session": employerIdentity.session.id } }), second);
    expect(second.jobs.get("job-live-org-a")).toMatchObject({ organizationId: recruiterA.organization!.id, status: "active", employerId: employer.id });
    expect(second.jobOrders.get("order-live-org-a")).toMatchObject({ organizationId: recruiterA.organization!.id, creatorUserId: recruiterA.user.id });
    expect(canRecruiterAccessApplication(recruiterASession, second.applications.get("application-live-org-a")!, second)).toBe(true);
    expect(canRecruiterAccessApplication(recruiterASession, second.applications.get("application-live-org-b")!, second)).toBe(false);
    expect(canRecruiterAccessJobOrder(recruiterBSession, second.jobOrders.get("order-live-org-a")!)).toBe(false);
    expect(canEmployerAccessApplication(employerSession, second.applications.get("application-live-org-a")!, second).allowed).toBe(true);
    const employerView = employerApplicationView("application-live-org-a", second)!;
    expect(employerView.candidate).not.toHaveProperty("email");
    expect(employerView).toMatchObject({ review: { action: "interested" }, application: { submittedAt: "2026-09-15T01:05:00.000Z" } });
    expect(second.followUpTasks.get("follow-up-live-org-a")).toMatchObject({ contactType: "candidate", status: "open" });
    expect(second.interviews.get("interview-live-org-a")).toMatchObject({ format: "video", status: "scheduled" });
  });
});
