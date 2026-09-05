import { NextResponse } from "next/server";
import { crmTransitionRequestSchema } from "@/lib/contracts";
import { legalReviewLabel } from "@/lib/billing";
import { createApplicationFollowUp, advanceApplication, pipelineStages, recordCandidateConsent, requestCandidateConsent, summarizePipeline } from "@/lib/workflows";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, isRecruiterPrivateWorkflow, requireRole } from "@/lib/auth";
import { validateConsentEvidence } from "@/lib/validation";

function transitionAt(value?: string): string { return value ?? new Date().toISOString(); }

function notFound(resource: string, id: string) {
  return NextResponse.json({ error: `${resource} not found`, [resource === "application" ? "applicationId" : `${resource}Id`]: id }, { status: 404 });
}

export function GET(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const access = isRecruiterPrivateWorkflow(session);
  if (!access.allowed) {
    const adminAccess = requireRole(session, ["admin"]);
    if (!adminAccess.allowed) {
      const denied = authErrorResponse(access);
      return NextResponse.json(denied.body, { status: denied.status });
    }
    const applications = repositories.applications.list();
    return NextResponse.json({ stages: pipelineStages, summary: summarizePipeline(applications), dataMode: backend.config.mode, auth: { mode: session!.mode, role: session!.actor.role }, message: "Admin oversight exposes aggregate workflow health only; recruiter records remain private." });
  }
  const applications = repositories.applications.list().map((application) => {
    const candidate = repositories.candidates.get(application.candidateId);
    const job = repositories.jobs.get(application.jobId);
    const employer = job?.employerId ? repositories.employers.get(job.employerId) : undefined;
    const submission = repositories.submissions.list().find((item) => item.applicationId === application.id);
    return { ...application, candidate, job, employer, submission };
  });
  return NextResponse.json({
    stages: pipelineStages, applications, summary: summarizePipeline(repositories.applications.list()),
    candidates: repositories.candidates.list(), jobs: repositories.jobs.list(),
    jobOrders: repositories.jobOrders.list(), interviews: repositories.interviews.list(), placements: repositories.placements.list(),
    invoices: repositories.invoices.list(), paymentPlans: repositories.paymentPlans.list(), followUps: repositories.followUpTasks.list(), employerReviews: repositories.employerReviews.list(),
    recruiter: repositories.recruiters.get(session!.actor.recruiterId ?? "rec-1"), legalReview: legalReviewLabel(true), dataMode: backend.config.mode,
    auth: { mode: session!.mode, role: session!.actor.role },
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = crmTransitionRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid CRM action", details: parsed.error.flatten() }, { status: 400 });
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const access = requireRole(session, ["recruiter"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const actorId = session!.actor.recruiterId ?? session!.actor.id;
  const data = parsed.data;
  const actionAt = transitionAt("transitionAt" in data ? data.transitionAt : undefined);

  try {
    if ("action" in data && data.action === "shortlist") {
      const candidate = repositories.candidates.get(data.candidateId);
      if (!candidate) return notFound("candidate", data.candidateId);
      const job = repositories.jobs.get(data.jobId);
      if (!job) return notFound("job", data.jobId);
      const existing = repositories.applications.list().find((item) => item.candidateId === data.candidateId && item.jobId === data.jobId);
      if (existing) return NextResponse.json({ error: "application already exists", applicationId: existing.id }, { status: 409 });
      const application = { id: `app-${data.candidateId}-${data.jobId}`, candidateId: data.candidateId, jobId: data.jobId, stage: "review" as const, appliedAt: actionAt, ownerId: actorId, notes: [data.reason] };
      repositories.applications.save(application);
      return NextResponse.json({ application, dataMode: backend.config.mode, message: "Candidate shortlisted for recruiter review." }, { status: 201 });
    }

    const applicationId = "applicationId" in data ? data.applicationId : undefined;
    if (!applicationId) return NextResponse.json({ error: "applicationId is required" }, { status: 400 });
    const application = repositories.applications.get(applicationId);
    if (!application) return notFound("application", applicationId);
    if (!repositories.candidates.get(application.candidateId)) return notFound("candidate", application.candidateId);
    const job = repositories.jobs.get(application.jobId);
    if (!job) return notFound("job", application.jobId);

    if ("action" in data && data.action === "review") {
      const updated = advanceApplication(application, "review", undefined, actionAt);
      repositories.applications.save(updated);
      return NextResponse.json({ application: updated, summary: summarizePipeline(repositories.applications.list()), dataMode: backend.config.mode, message: "Candidate review recorded." });
    }
    if ("action" in data && data.action === "request-consent") {
      const updated = requestCandidateConsent(application);
      repositories.applications.save(updated);
      return NextResponse.json({ application: updated, dataMode: backend.config.mode, message: "Consent request recorded for the candidate." });
    }
    if ("action" in data && data.action === "record-consent") {
      const updated = recordCandidateConsent(application, data.consentSource, data.consentAt, data.reason, actionAt);
      repositories.applications.save(updated);
      return NextResponse.json({ application: updated, dataMode: backend.config.mode, message: "Candidate consent evidence recorded with an auditable source and timestamp." });
    }
    if ("action" in data && data.action === "create-follow-up") {
      const expectedContactId = data.contactType === "candidate" ? application.candidateId : job.employerId;
      if (!expectedContactId || data.contactId !== expectedContactId) return notFound(data.contactType, data.contactId);
      const repository = data.contactType === "candidate" ? repositories.candidates : repositories.employers;
      if (!repository.get(data.contactId)) return notFound(data.contactType, data.contactId);
      const followUp = createApplicationFollowUp(application, data.contactId, data.contactType, data.dueAt, data.channel, data.note, actorId, actionAt, repositories.followUpTasks.list().map((task) => task.id));
      repositories.followUpTasks.save(followUp);
      return NextResponse.json({ followUp, dataMode: backend.config.mode, message: "Follow-up task created." }, { status: 201 });
    }
    if ("action" in data && data.action === "schedule-interview") {
      if (!["submitted", "interview"].includes(application.stage)) throw new Error("Interviews can be scheduled only after employer submission");
      const interview = { id: `interview-${application.id}-${repositories.interviews.list().length + 1}`, applicationId: application.id, scheduledAt: data.scheduledAt, format: data.format, status: "scheduled" as const };
      repositories.interviews.save(interview);
      const updated = application.stage === "submitted" ? advanceApplication(application, "interview", undefined, actionAt) : application;
      repositories.applications.save(updated);
      return NextResponse.json({ interview, application: updated, dataMode: backend.config.mode, message: "Interview scheduling recorded." }, { status: 201 });
    }

    if ("action" in data) return NextResponse.json({ error: "Unsupported CRM action" }, { status: 400 });
    const updated = advanceApplication(application, data.nextStage, data.authorization, actionAt);
    let submission;
    if (updated.stage === "submitted" && updated.authorizedSubmission) {
      if (!job.employerId) throw new Error("Submitted applications require an employer job order");
      const consentErrors = validateConsentEvidence(application, actionAt);
      if (consentErrors.length > 0) throw new Error("Explicit candidate consent is required before submission");
      submission = { id: `submission-${updated.id}-${job.employerId}`, applicationId: updated.id, employerId: job.employerId, consentAt: updated.consentAt, submittedAt: actionAt, status: "submitted" as const, reason: updated.authorizedSubmission.reason };
    }
    repositories.applications.save(updated);
    if (submission) repositories.submissions.save(submission);
    return NextResponse.json({ application: updated, submission, summary: summarizePipeline(repositories.applications.list()), dataMode: backend.config.mode, message: "Pipeline transition evaluated by the CRM workflow rules." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "CRM action rejected" }, { status: 422 });
  }
}
