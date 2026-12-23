import { describe, expect, it } from "vitest";
import { createOrganizationInvitation, provisionIdentity } from "@/lib/account-service";
import { approveApplicationPacket, buildApplicationPacket, createApplicationAudit } from "@/lib/application-pipeline";
import { canEmployerAccessApplication, canRecruiterAccessApplication, canRecruiterAccessJobOrder, getAuthSession } from "@/lib/auth";
import { createPaymentPlan } from "@/lib/billing";
import { employerApplicationView } from "@/lib/employer-review";
import { createWorkflowDocument, recordDemoPayment } from "@/lib/phase-ten";
import { createPostgresRepositoriesFromStore, type DbRow, type PostgresStore } from "@/lib/postgres-repositories";
import { issueSession, resolveRole, SESSION_COOKIE } from "@/lib/sessions";
import { hashPassword } from "@/lib/credentials";

const testPasswordHash = hashPassword("correct-horse-battery");

function signedInRequest(repositories: Parameters<typeof getAuthSession>[1], identity: { user: Parameters<typeof issueSession>[1] }): Request {
  const resolved = resolveRole(repositories, identity.user)!;
  const started = issueSession(repositories, identity.user, resolved.role, resolved.membership);
  return new Request("http://localhost", { headers: { cookie: `${SESSION_COOKIE}=${started.token}` } });
}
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
      passwordHash: testPasswordHash,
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
    expect(second.authUsers.get(identity.user.id)).toMatchObject({ credentialMode: "password", emailVerificationStatus: "not-configured", candidateId: candidate.id });
    const started = issueSession(second, identity.user, "candidate");
    expect(second.authSessions.list()).toEqual([expect.objectContaining({ mode: "provider", role: "candidate", userId: identity.user.id })]);
    expect(second.authSessions.list()[0]!.id).not.toContain(started.token);
    expect(second.verificationRequests.list()).toEqual(expect.arrayContaining([expect.objectContaining({ delivery: "not-configured", status: "not-configured" })]));
  });

  it("enforces organization membership for live invitations", () => {
    const store = new MemoryPostgresStore();
    const repositories = createPostgresRepositoriesFromStore(store);
    const owner = provisionIdentity(repositories, {
      passwordHash: testPasswordHash,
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
      passwordHash: testPasswordHash,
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
      passwordHash: testPasswordHash,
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
      passwordHash: testPasswordHash,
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
    expect(getAuthSession(signedInRequest(repositories, employer), repositories)?.actor.employerId).toBe("employer-linked");
    expect(getAuthSession(signedInRequest(repositories, recruiter), repositories)?.actor.recruiterId).toBe("recruiter-linked");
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
      passwordHash: testPasswordHash,
      displayName: "Hiring Owner",
      email: "hiring-owner@example.test",
      type: "organization",
      role: "employer",
      employerId: "employer-live-org",
      organization: { type: "employer", name: "Live Hiring Co", hiringIntent: "Support hiring" },
      mode: "provider",
    });
    const recruiterA = provisionIdentity(first, {
      passwordHash: testPasswordHash,
      displayName: "Agency A Owner",
      email: "agency-a@example.test",
      type: "organization",
      role: "recruiter",
      recruiterId: "recruiter-live-a",
      organization: { type: "recruiter", name: "Agency A", recruitingFocus: "Support", geography: "Chicago" },
      mode: "provider",
    });
    const recruiterB = provisionIdentity(first, {
      passwordHash: testPasswordHash,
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
    const recruiterASession = getAuthSession(signedInRequest(second, recruiterA), second);
    const recruiterBSession = getAuthSession(signedInRequest(second, recruiterB), second);
    const employerSession = getAuthSession(signedInRequest(second, employerIdentity), second);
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

  it("persists live consent documents, payment workflow records, and application packets", async () => {
    const store = new MemoryPostgresStore();
    const first = createPostgresRepositoriesFromStore(store);
    const employer: Employer = { id: "employer-live-workflows", name: "Live Workflow Co", industry: "Technology", location: "Chicago, IL", contactName: "Workflow Owner", status: "active" };
    const recruiter: Recruiter = { id: "recruiter-live-workflows", name: "Workflow Recruiter", email: "workflow-recruiter@example.test", agencyId: "agency-live-workflows", active: true };
    const job: JobPosting = {
      id: "job-live-workflows",
      employerId: employer.id,
      recruiterId: recruiter.id,
      title: "Support Analyst",
      employer: employer.name,
      location: "Chicago, IL",
      workMode: "hybrid",
      salaryMin: 60000,
      salaryMax: 72000,
      level: "mid",
      requiredSkills: ["ticketing"],
      preferredSkills: [],
      source: "employer job order",
    };
    first.candidates.save(candidate);
    first.employers.save(employer);
    first.agencies.save({ id: recruiter.agencyId, name: "Workflow Agency", recruiters: [recruiter.id], placementFeePercent: 15 });
    first.recruiters.save(recruiter);
    first.jobs.save(job);
    first.applications.save({
      id: "application-live-workflows",
      candidateId: candidate.id,
      jobId: job.id,
      stage: "submitted",
      appliedAt: "2026-09-15T00:00:00.000Z",
      ownerId: recruiter.id,
      notes: ["candidate approved"],
      consentStatus: "granted",
      consentSource: "candidate portal consent",
      consentActor: candidate.id,
      consentAt: "2026-09-15T01:00:00.000Z",
      consentReason: "Candidate approved this employer submission.",
      authorizedSubmission: { actor: candidate.id, consentSource: "candidate portal consent", reason: "Candidate approved this employer submission.", timestamp: "2026-09-15T01:00:00.000Z" },
    });
    first.submissions.save({ id: "submission-live-workflows", applicationId: "application-live-workflows", employerId: employer.id, consentAt: "2026-09-15T01:00:00.000Z", submittedAt: "2026-09-15T01:05:00.000Z", status: "submitted", reason: "Candidate approved this employer submission." });
    first.feeTerms.save({ id: "fee-live-workflows", basis: "salary-percent", percent: 15, currency: "USD", guaranteeDays: 90, payer: "employer", attorneyReviewRequired: true });
    first.placements.save({ id: "placement-live-workflows", applicationId: "application-live-workflows", startDate: "2026-10-01", salary: 72000, feeAmount: 10800, guaranteeDays: 90, status: "active" });
    first.invoices.save({ id: "invoice-live-workflows", placementId: "placement-live-workflows", amount: 10800, currency: "USD", dueDate: "2026-10-15", issuedAt: "2026-09-15T02:00:00.000Z", status: "pending", feeTermsId: "fee-live-workflows" });
    const plan = createPaymentPlan(first.invoices.get("invoice-live-workflows")!, 2, "2026-10-15");
    first.paymentPlans.save(plan);
    const payment = await recordDemoPayment({ invoice: first.invoices.get("invoice-live-workflows")!, paymentPlan: first.paymentPlans.get(plan.id), installmentId: "plan-invoice-live-workflows-1", amount: 5400, recordedAt: "2026-09-16T12:00:00.000Z", existingRecordIds: [] });
    first.invoices.save(payment.invoice);
    first.paymentPlans.save(payment.paymentPlan!);
    first.paymentRecords.save(payment.payment);
    first.documents.save(createWorkflowDocument({ id: "document-live-workflows", kind: "candidate-submission-consent", generatedAt: "2026-09-15T01:00:00.000Z", versionLabel: "submission-consent-evidence-v1", candidateId: candidate.id, employerId: employer.id, jobId: job.id, applicationId: "application-live-workflows" }));
    const built = buildApplicationPacket(first.applications.get("application-live-workflows")!, candidate, job, undefined, "2026-09-15T01:10:00.000Z");
    const approved = approveApplicationPacket(built.packet, "candidate_review", "2026-09-15T01:15:00.000Z");
    first.applicationPackets.save(approved);
    first.coverLetterVersions.save(built.coverLetter);
    first.applicationAudit.save(createApplicationAudit(approved, candidate.id, "candidate", "approved", "2026-09-15T01:15:00.000Z", "ready_to_submit", { approvalSource: "candidate_review" }));

    const second = createPostgresRepositoriesFromStore(store);
    expect(second.feeTerms.get("fee-live-workflows")).toMatchObject({ percent: 15, attorneyReviewRequired: true });
    expect(second.paymentPlans.get(plan.id)).toMatchObject({ installmentAmounts: [5400, 5400], status: "pending" });
    expect(second.paymentRecords.get(payment.payment.id)).toMatchObject({ providerMode: "demo", amount: 5400, installmentId: "plan-invoice-live-workflows-1" });
    expect(second.documents.get("document-live-workflows")).toMatchObject({ kind: "candidate-submission-consent", attorneyReviewRequired: true, applicationId: "application-live-workflows" });
    expect(second.applicationPackets.get(approved.id)).toMatchObject({ status: "approved_by_candidate", approvedPacketVersion: 1, destination: expect.objectContaining({ supportsSubmission: true }) });
    expect(second.coverLetterVersions.get(built.coverLetter.id)).toMatchObject({ source: "deterministic_demo", applicationId: "application-live-workflows" });
    expect(second.applicationAudit.list()).toEqual(expect.arrayContaining([expect.objectContaining({ action: "approved", actorRole: "candidate" })]));
  });
});
