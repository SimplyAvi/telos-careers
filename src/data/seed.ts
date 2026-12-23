import { createHash } from "node:crypto";
import { demoCandidate, demoJobs, demoResources } from "@/data/demo";
import { demoApplications, demoEvents, demoInvoice, demoPlacement, demoEmployer, demoEmployerTwo, demoEmployerThree, demoRecruiter } from "@/data/workflows";
import { createRepositories, type DemoRepositories } from "@/lib/repositories";
import { createFollowUps, rsvpToEvent } from "@/lib/workflows";
import { createPaymentPlan } from "@/lib/billing";
import { hashPassword } from "@/lib/credentials";
import type { AuthUser, Agency, Recruiter, Agreement, DemoAccount, EmployerReview, EventAttendee, FeeTerms, FollowUpTask, JobOrder, PaymentPlan, Resume, Submission, TrainingProgram, WorkflowDocument } from "@/types/domain";

/** Local demo accounts share one passphrase. It exists only in the in-memory demo store, never in a production runtime. */
export const DEMO_PASSWORD = "telos-demo-passphrase";
/** Seeded demo admin only; secret enrollment is not built yet, so only this seeded admin can sign in. The local sign-in page shows the current code instead of sending email. */
const DEMO_ADMIN_TOTP_SECRET = createHash("sha256").update("telos-demo-admin-one-time-code").digest("hex").slice(0, 40);
let cachedDemoHash: string | undefined;
function demoPasswordHash(): string {
  cachedDemoHash ??= hashPassword(DEMO_PASSWORD);
  return cachedDemoHash;
}

const demoRecruiterMember: Recruiter = { id: "rec-2", name: "Riley Stone", email: "riley@example.test", agencyId: "agency-1", active: true };

const seededDemoAccounts: DemoAccount[] = [
  { id: "account-candidate-demo", persona: "candidate", role: "candidate", displayName: demoCandidate.name, initials: "JC", source: "seeded", createdAt: "2026-09-04T00:00:00Z", email: "jordan@example.test", candidateId: demoCandidate.id, authAccountId: "auth-account-candidate-demo" },
  { id: "account-employer-demo", persona: "employer", role: "employer", displayName: demoEmployer.contactName, initials: "MP", source: "seeded", createdAt: "2026-09-04T00:00:00Z", email: "maya@example.test", employerId: demoEmployer.id, authAccountId: "auth-account-employer-demo", organizationId: "org-employer-demo" },
  { id: "account-recruiter-demo", persona: "recruiter", role: "recruiter", displayName: demoRecruiter.name, initials: "AB", source: "seeded", createdAt: "2026-09-04T00:00:00Z", email: demoRecruiter.email, recruiterId: demoRecruiter.id, authAccountId: "auth-account-recruiter-demo", organizationId: "org-recruiter-demo" },
  { id: "account-admin-demo", persona: "admin", role: "admin", displayName: "Telos operations", initials: "TO", source: "seeded", createdAt: "2026-09-04T00:00:00Z" },
];

export const demoResume: Resume = {
  id: "resume-demo",
  candidateId: demoCandidate.id,
  fileName: "jordan-candidate-resume.txt",
  text: demoCandidate.skills.join("; "),
  skills: [],
  titles: [demoCandidate.targetTitle],
  updatedAt: "2026-09-04T00:00:00Z",
  source: "demo",
};

export const demoAgency: Agency = { id: "agency-1", name: "Telos Careers Recruiting", recruiters: [demoRecruiter.id, "rec-2"], placementFeePercent: 15 };
export const demoJobOrder: JobOrder = {
  id: "order-1", employerId: demoEmployer.id, recruiterId: demoRecruiter.id, jobId: demoJobs[0]?.id, title: "IT Support Specialist", openings: 1, status: "active",
  feeTermsId: "fee-1", requiredSkills: demoJobs[0]?.requiredSkills, salaryMin: 52000, salaryMax: 68000, workMode: "hybrid",
};
export const demoSubmission: Submission = {
  id: "submission-1", applicationId: "app-1", employerId: demoEmployer.id, consentAt: "2026-08-20T14:30:00Z",
  submittedAt: "2026-08-20T15:00:00Z", status: "submitted",
};
export const demoFollowUpTask: FollowUpTask = {
  id: "task-app-2-consent", applicationId: "app-2", contactId: demoCandidate.id, contactType: "candidate",
  dueAt: "2026-09-08T15:00:00Z", channel: "call", status: "open", note: "Confirm representation agreement and submission preferences.", createdBy: demoRecruiter.id, createdAt: "2026-09-05T13:00:00Z",
};
export const demoEmployerReview: EmployerReview = {
  id: "employer-review-app-1", applicationId: "app-1", employerId: demoEmployer.id, action: "interested", reason: "Hiring manager confirmed transferable support experience", actor: demoEmployer.id, createdAt: "2026-08-21T16:00:00Z",
};
export const demoInterview = { id: "interview-1", applicationId: "app-1", scheduledAt: "2026-08-22T16:00:00Z", format: "video" as const, status: "completed" as const };
export const demoFeeTerms: FeeTerms = { id: "fee-1", basis: "salary-percent", percent: 15, currency: "USD", guaranteeDays: 90, payer: "employer", attorneyReviewRequired: true };
export const demoRepresentationAgreement: Agreement = {
  id: "agreement-representation-1", kind: "representation", partyId: demoCandidate.id, status: "signed",
  attorneyReviewRequired: true, termsSummary: "Demo status only: candidate representation consent is recorded for employer submissions.",
  reviewNotes: ["Replace with counsel-approved template before production use."],
};
export const demoEmployerAgreement: Agreement = {
  id: "agreement-employer-1", kind: "employer-placement", partyId: demoEmployer.id, status: "under-review",
  attorneyReviewRequired: true, termsSummary: "Demo fee and guarantee summary; not enforceable legal language.",
  reviewNotes: ["Counsel must approve fee, guarantee, and payment terms."],
};
export const demoPaymentPlan: PaymentPlan = createPaymentPlan(demoInvoice, 2, "2026-10-15");
export const demoDocuments: WorkflowDocument[] = [
  {
    id: "document-consent-app-1", kind: "candidate-submission-consent", status: "signed", versionLabel: "demo-consent-v1", generatedAt: "2026-08-20T14:00:00Z", requiredSignerRole: "candidate", templateLabel: "Demo consent placeholder - attorney review required", candidateId: demoCandidate.id, employerId: demoEmployer.id, jobId: demoJobs[0]?.id, applicationId: "app-1", attorneyReviewRequired: true, attorneyReviewed: false, reviewNotes: ["Placeholder workflow record only. Replace with counsel-approved template before production use."],
  },
  {
    id: "document-employer-app-1", kind: "employer-service-agreement", status: "under-review", versionLabel: "demo-employer-service-v1", generatedAt: "2026-08-21T09:00:00Z", requiredSignerRole: "employer", templateLabel: "Demo employer agreement placeholder - attorney review required", employerId: demoEmployer.id, jobId: demoJobs[0]?.id, applicationId: "app-1", placementId: demoPlacement.id, attorneyReviewRequired: true, attorneyReviewed: false, reviewNotes: ["Fee, guarantee, and payment language requires attorney review."],
  },
  {
    id: "document-placement-invoice-1", kind: "placement-invoice-agreement", status: "generated", versionLabel: "demo-placement-invoice-v1", generatedAt: "2026-08-21T09:05:00Z", requiredSignerRole: "employer", templateLabel: "Demo placement and invoice placeholder - attorney review required", employerId: demoEmployer.id, jobId: demoJobs[0]?.id, applicationId: "app-1", placementId: demoPlacement.id, invoiceId: demoInvoice.id, attorneyReviewRequired: true, attorneyReviewed: false, reviewNotes: ["Not an invoice or legal agreement; use for workflow review only."],
  },
  {
    id: "document-attorney-review-1", kind: "attorney-review", status: "under-review", versionLabel: "demo-attorney-review-v1", generatedAt: "2026-08-21T09:10:00Z", requiredSignerRole: "attorney", templateLabel: "Demo legal review checklist placeholder", employerId: demoEmployer.id, jobId: demoJobs[0]?.id, applicationId: "app-1", placementId: demoPlacement.id, attorneyReviewRequired: true, attorneyReviewed: false, reviewNotes: ["No legal advice is provided. Counsel must review any production terms."],
  },
];
export const demoTrainingProgram: TrainingProgram = {
  id: "training-1", name: "IT Support Certificate Pathway", provider: "Chicago Skills Collaborative", location: "Illinois",
  latitude: 41.8781, longitude: -87.6298,
  credential: "IT Support Certificate", duration: "16 weeks", cost: 1200, mode: "hybrid", eligibilityTags: ["career-switcher", "WIOA-eligible review"],
  occupations: ["IT Support Specialist", "Help Desk Analyst"], funding: ["WIOA review recommended"], url: "#", dataMode: "demo",
  provenance: { provider: "CareerOneStop demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: "Telos Careers starter fixture" },
};
export const demoEventAttendee: EventAttendee = {
  id: "attendee-1", eventId: demoEvents[0]!.id, contactId: demoCandidate.id, contactType: "candidate",
  tags: ["career-switcher", "resume-review"], checkedIn: false,
};
export const demoEmployerEventAttendee: EventAttendee = {
  id: "attendee-employer-1", eventId: demoEvents[0]!.id, contactId: demoEmployer.id, contactType: "employer",
  tags: ["lead"], checkedIn: true, notes: ["Interested in entry-level support talent"],
};

export function createDemoRepositories(): DemoRepositories {
  const repositories = createRepositories();
  seededDemoAccounts.forEach((account) => repositories.demoAccounts.save(account));
  const seededAt = "2026-09-04T00:00:00.000Z";
  const passwordHash = demoPasswordHash();
  const seededUser = (id: string, displayName: string, email: string, links: Partial<AuthUser> = {}): AuthUser => ({ id, displayName, email, emailVerificationStatus: "verified", credentialMode: "password", passwordHash, createdAt: seededAt, updatedAt: seededAt, ...links });
  [
    seededUser("user-candidate-demo", demoCandidate.name, "jordan@example.test", { candidateId: demoCandidate.id }),
    seededUser("user-employer-demo", demoEmployer.contactName, "maya@example.test", { employerId: demoEmployer.id }),
    seededUser("user-employer-member-demo", "Noah Kim", "noah@example.test", { employerId: demoEmployer.id }),
    seededUser("user-recruiter-demo", demoRecruiter.name, demoRecruiter.email, { recruiterId: demoRecruiter.id }),
    seededUser("user-recruiter-member-demo", "Riley Stone", "riley@example.test", { recruiterId: demoRecruiterMember.id }),
    seededUser("user-admin-demo", "Telos operations", "operations@example.test", { platformRole: "admin", totpSecret: DEMO_ADMIN_TOTP_SECRET }),
    seededUser("user-auditor-demo", "Telos audit", "audit@example.test", { platformRole: "auditor" }),
  ].forEach((user) => repositories.authUsers.save(user));
  repositories.recruiters.save(demoRecruiterMember);
  repositories.authAccounts.save({ id: "auth-account-candidate-demo", userId: "user-candidate-demo", type: "candidate", provider: "demo", createdAt: seededAt });
  repositories.authAccounts.save({ id: "auth-account-employer-demo", userId: "user-employer-demo", type: "organization", organizationId: "org-employer-demo", provider: "demo", createdAt: seededAt });
  repositories.authAccounts.save({ id: "auth-account-recruiter-demo", userId: "user-recruiter-demo", type: "organization", organizationId: "org-recruiter-demo", provider: "demo", createdAt: seededAt });
  repositories.organizations.save({ id: "org-employer-demo", type: "employer", name: demoEmployer.name, ownerUserId: "user-employer-demo", hiringIntent: demoEmployer.hiringNeed, geography: demoEmployer.location, createdAt: seededAt, updatedAt: seededAt });
  repositories.organizations.save({ id: "org-recruiter-demo", type: "recruiter", name: demoAgency.name, ownerUserId: "user-recruiter-demo", recruitingFocus: demoRecruiter.focus, geography: demoRecruiter.geography, createdAt: seededAt, updatedAt: seededAt });
  repositories.organizationMemberships.save({ id: "membership-employer-demo-owner", organizationId: "org-employer-demo", userId: "user-employer-demo", role: "owner", status: "active", createdAt: seededAt });
  repositories.organizationMemberships.save({ id: "membership-employer-demo-member", organizationId: "org-employer-demo", userId: "user-employer-member-demo", role: "member", status: "active", createdAt: seededAt });
  repositories.organizationMemberships.save({ id: "membership-recruiter-demo-member", organizationId: "org-recruiter-demo", userId: "user-recruiter-member-demo", role: "member", status: "active", createdAt: seededAt });
  repositories.organizationMemberships.save({ id: "membership-recruiter-demo-owner", organizationId: "org-recruiter-demo", userId: "user-recruiter-demo", role: "owner", status: "active", createdAt: seededAt });
  repositories.verificationRequests.save({ id: "verification-candidate-demo", userId: "user-candidate-demo", email: "jordan@example.test", status: "verified", delivery: "simulated", requestedAt: seededAt, expiresAt: "2026-10-04T00:00:00.000Z" });
  repositories.verificationRequests.save({ id: "verification-employer-demo", userId: "user-employer-demo", email: "maya@example.test", status: "verified", delivery: "simulated", requestedAt: seededAt, expiresAt: "2026-10-04T00:00:00.000Z" });
  repositories.verificationRequests.save({ id: "verification-recruiter-demo", userId: "user-recruiter-demo", email: demoRecruiter.email, status: "verified", delivery: "simulated", requestedAt: seededAt, expiresAt: "2026-10-04T00:00:00.000Z" });
  repositories.candidates.save(demoCandidate);
  repositories.resumes.save(demoResume);
  demoJobs.forEach((job) => repositories.jobs.save(job));
  repositories.employers.save(demoEmployer);
  repositories.employers.save(demoEmployerTwo);
  repositories.employers.save(demoEmployerThree);
  repositories.recruiters.save(demoRecruiter);
  repositories.agencies.save(demoAgency);
  repositories.jobOrders.save(demoJobOrder);
  demoApplications.forEach((application) => repositories.applications.save(application));
  repositories.submissions.save(demoSubmission);
  repositories.followUpTasks.save(demoFollowUpTask);
  repositories.employerReviews.save(demoEmployerReview);
  repositories.interviews.save(demoInterview);
  repositories.placements.save(demoPlacement);
  repositories.invoices.save(demoInvoice);
  repositories.agreements.save(demoRepresentationAgreement);
  repositories.agreements.save(demoEmployerAgreement);
  repositories.feeTerms.save(demoFeeTerms);
  repositories.paymentPlans.save(demoPaymentPlan);
  demoDocuments.forEach((document) => repositories.documents.save(document));
  demoResources.forEach((resource) => repositories.resources.save(resource));
  demoEvents.forEach((event) => repositories.events.save(event));
  repositories.trainingPrograms.save(demoTrainingProgram);
  repositories.eventAttendees.save(demoEventAttendee);
  repositories.eventAttendees.save(demoEmployerEventAttendee);
  repositories.rsvps.save(rsvpToEvent(demoEvents[0]!.id, demoCandidate.id));
  createFollowUps(demoEvents[0]!.id, [
    { contactId: demoCandidate.id, contactType: "candidate" },
    { contactId: demoEmployer.id, contactType: "employer" },
  ], "2026-09-20T15:00:00Z").forEach((followUp) => repositories.eventFollowUps.save(followUp));
  return repositories;
}
