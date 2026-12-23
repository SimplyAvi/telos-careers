import { randomUUID } from "node:crypto";
import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { crmTransitionRequestSchema } from "@/lib/contracts";
import type { Submission } from "@/types/domain";
import { legalReviewLabel } from "@/lib/billing";
import { createApplicationFollowUp, advanceApplication, pipelineStages, recordCandidateConsent, requestCandidateConsent, summarizePipeline } from "@/lib/workflows";
import { createWorkflowDocument } from "@/lib/phase-ten";
import { getRepositoryBackend, repositoryErrorResponse, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { authErrorResponse, canRecruiterAccessApplication, canRecruiterAccessJob, canRecruiterAccessJobOrder, getAuthSession, isRecruiterPrivateWorkflow, requireRole } from "@/lib/auth";
import { validateConsentEvidence } from "@/lib/validation";
import { newActivityOperationId, recordActivityEvent, safeErrorMessage } from "@/lib/observability";

function transitionAt(value?: string): string { return value ?? new Date().toISOString(); }

function notFound(resource: string, id: string) {
  return NextResponse.json({ error: `${resource} not found`, [resource === "application" ? "applicationId" : `${resource}Id`]: id }, { status: 404 });
}

function getCrmPipeline(request: Request) {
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
  const ownedJobs = repositories.jobs.list().filter((job) => canRecruiterAccessJob(session, job, repositories));
  const ownedJobIds = new Set(ownedJobs.map((job) => job.id));
  const applications = repositories.applications.list().filter((application) => canRecruiterAccessApplication(session, application, repositories)).map((application) => {
    const candidate = repositories.candidates.get(application.candidateId);
    const job = repositories.jobs.get(application.jobId);
    const employer = job?.employerId ? repositories.employers.get(job.employerId) : undefined;
    const submission = repositories.submissions.list().find((item) => item.applicationId === application.id);
    return { ...application, candidate, job, employer, submission };
  });
  const placements = repositories.placements.list().filter((placement) => applications.some((application) => application.id === placement.applicationId));
  const invoices = repositories.invoices.list().filter((invoice) => placements.some((placement) => placement.id === invoice.placementId));
  return NextResponse.json({
    stages: pipelineStages, applications, summary: summarizePipeline(applications),
    candidates: repositories.candidates.list().filter((candidate) => applications.some((application) => application.candidateId === candidate.id)), jobs: ownedJobs,
    jobOrders: repositories.jobOrders.list().filter((order) => canRecruiterAccessJobOrder(session, order, repositories) && (!order.jobId || ownedJobIds.has(order.jobId))), interviews: repositories.interviews.list().filter((interview) => applications.some((application) => application.id === interview.applicationId)), placements,
    invoices, paymentPlans: repositories.paymentPlans.list().filter((plan) => invoices.some((invoice) => invoice.id === plan.invoiceId)), followUps: repositories.followUpTasks.list().filter((task) => applications.some((application) => application.id === task.applicationId)), employerReviews: repositories.employerReviews.list().filter((review) => applications.some((application) => application.id === review.applicationId)),
    recruiter: repositories.recruiters.get(session!.actor.recruiterId ?? "rec-1"), legalReview: legalReviewLabel(true), dataMode: backend.config.mode,
    auth: { mode: session!.mode, role: session!.actor.role },
  });
}

export const GET = guarded("GET /api/crm-pipeline", withRepositoryErrorBoundary(getCrmPipeline));

async function postCrmPipeline(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = crmTransitionRequestSchema.safeParse(body);
  if (!parsed.success) {
    const validationBackend = getRepositoryBackend();
    const validationSession = getAuthSession(request, validationBackend.repositories);
    if (validationBackend.kind === "demo" && validationSession?.actor.role === "recruiter") recordActivityEvent(validationBackend.repositories, {
      actor: { id: validationSession.actor.id, role: validationSession.actor.role }, audience: ["recruiter", "admin"], visibility: "aggregate", scope: { recruiterId: validationSession.actor.recruiterId },
      operation: "crm-workflow", status: "failed", technicalCode: "crm_workflow_validation", retryable: true,
      title: "Recruiter workflow needs a quick fix", message: "The workflow action is missing required information.", nextAction: "Review the action fields and try again.",
    });
    return NextResponse.json({ error: "Invalid CRM action", details: parsed.error.flatten() }, { status: 400 });
  }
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
  const operationId = newActivityOperationId("crm");
  const notify = (status: "started" | "waiting" | "success" | "warning" | "failed", title: string, message: string, technicalCode: string, nextAction: string, operation: "crm-workflow" | "consent-submission" = "crm-workflow") => {
    if (backend.kind === "demo") recordActivityEvent(repositories, {
      operationId,
      actor: { id: session!.actor.id, role: session!.actor.role },
      audience: ["recruiter", "admin"], visibility: "aggregate", scope: { recruiterId: session!.actor.recruiterId }, operation, status,
      title, message, technicalCode, nextAction, retryable: status === "failed" || status === "warning",
    });
  };
  notify("started", "Recruiter workflow started", "Telos is checking the workflow transition and its authorization boundaries.", "crm_workflow_started", "Keep this tab open while the transition is checked.");
  const failed = (response: NextResponse) => {
    notify("failed", "Recruiter workflow needs attention", "The transition could not be completed with the current workflow state.", "crm_workflow_failed", "Review the workflow requirements and try again.");
    return response;
  };

  try {
    if ("action" in data && data.action === "shortlist") {
      const candidate = repositories.candidates.get(data.candidateId);
      if (!candidate) return failed(notFound("candidate", data.candidateId));
      const job = repositories.jobs.get(data.jobId);
      if (!job) return failed(notFound("job", data.jobId));
      if (!canRecruiterAccessJob(session, job, repositories)) return failed(NextResponse.json({ error: "job is outside this recruiter workspace", code: "recruiter_job_authorization_required" }, { status: 403 }));
      const existing = repositories.applications.list().find((item) => item.candidateId === data.candidateId && item.jobId === data.jobId);
      if (existing) return failed(NextResponse.json({ error: "application already exists", applicationId: existing.id }, { status: 409 }));
      const application = { id: `app-${data.candidateId}-${data.jobId}`, organizationId: job.organizationId ?? session!.actor.organizationId, candidateId: data.candidateId, jobId: data.jobId, stage: "review" as const, appliedAt: actionAt, ownerId: actorId, notes: [data.reason] };
      repositories.applications.save(application);
      notify("success", "Candidate added to review", "The candidate is now in the recruiter review queue.", "crm_shortlist_completed", "Review the candidate and request consent before submission.");
      return NextResponse.json({ application, dataMode: backend.config.mode, message: "Candidate shortlisted for recruiter review." }, { status: 201 });
    }

    const applicationId = "applicationId" in data ? data.applicationId : undefined;
    if (!applicationId) return failed(NextResponse.json({ error: "applicationId is required" }, { status: 400 }));
    const application = repositories.applications.get(applicationId);
    if (!application) return failed(notFound("application", applicationId));
    if (!repositories.candidates.get(application.candidateId)) return failed(notFound("candidate", application.candidateId));
    const job = repositories.jobs.get(application.jobId);
    if (!job) return failed(notFound("job", application.jobId));
    if (!canRecruiterAccessApplication(session, application, repositories)) return failed(NextResponse.json({ error: "application is outside this recruiter workspace", code: "recruiter_job_authorization_required" }, { status: 403 }));

    if ("action" in data && data.action === "review") {
      const updated = advanceApplication(application, "review", undefined, actionAt);
      repositories.applications.save(updated);
      notify("success", "Candidate review recorded", "The recruiter review step is recorded in the demo workflow.", "crm_review_completed", "Choose the next appropriate workflow action.");
      return NextResponse.json({ application: updated, summary: summarizePipeline(repositories.applications.list()), dataMode: backend.config.mode, message: "Candidate review recorded." });
    }
    if ("action" in data && data.action === "request-consent") {
      const updated = requestCandidateConsent(application);
      repositories.applications.save(updated);
      notify("waiting", "Consent request is pending", "The candidate needs to review and authorize the next submission step.", "consent_request_pending", "Wait for the candidate to provide explicit consent.", "consent-submission");
      return NextResponse.json({ application: updated, dataMode: backend.config.mode, message: "Consent request recorded for the candidate." });
    }
    if ("action" in data && data.action === "record-consent") {
      const updated = recordCandidateConsent(application, data.consentSource, data.consentAt, data.reason, actionAt);
      repositories.applications.save(updated);
      if (job.employerId && !repositories.documents.get(`document-consent-${updated.id}`)) repositories.documents.save(createWorkflowDocument({
        id: `document-consent-${updated.id}`,
        kind: "candidate-submission-consent",
        generatedAt: data.consentAt,
        versionLabel: "submission-consent-evidence-v1",
        mode: backend.config.mode === "demo" ? "demo" : "live",
        candidateId: updated.candidateId,
        employerId: job.employerId,
        jobId: job.id,
        applicationId: updated.id,
      }));
      notify("success", "Consent evidence recorded", "The candidate consent record includes its source, actor, reason, and UTC timestamp.", "consent_evidence_recorded", "Use the evidence record before submitting to an employer.", "consent-submission");
      return NextResponse.json({ application: updated, dataMode: backend.config.mode, message: "Candidate consent evidence recorded with an auditable source and timestamp." });
    }
    if ("action" in data && data.action === "create-follow-up") {
      const expectedContactId = data.contactType === "candidate" ? application.candidateId : job.employerId;
      if (!expectedContactId || data.contactId !== expectedContactId) return failed(notFound(data.contactType, data.contactId));
      const repository = data.contactType === "candidate" ? repositories.candidates : repositories.employers;
      if (!repository.get(data.contactId)) return failed(notFound(data.contactType, data.contactId));
      const followUp = createApplicationFollowUp(application, data.contactId, data.contactType, data.dueAt, data.channel, data.note, actorId, actionAt, repositories.followUpTasks.list().map((task) => task.id), `task-${randomUUID()}`);
      repositories.followUpTasks.save(followUp);
      notify("success", "Follow-up task created", "The next contact step is now visible in the recruiter queue.", "crm_follow_up_created", "Complete the task by its due time.");
      return NextResponse.json({ followUp, dataMode: backend.config.mode, message: "Follow-up task created." }, { status: 201 });
    }
    if ("action" in data && data.action === "schedule-interview") {
      if (!["submitted", "interview"].includes(application.stage)) throw new Error("Interviews can be scheduled only after employer submission");
      const interview = { id: `interview-${randomUUID()}`, applicationId: application.id, scheduledAt: data.scheduledAt, format: data.format, status: "scheduled" as const };
      const updated = application.stage === "submitted" ? advanceApplication(application, "interview", undefined, actionAt) : application;
      const persistInterview = () => {
        repositories.interviews.save(interview);
        repositories.applications.save(updated);
      };
      if (repositories.withTransaction) repositories.withTransaction(persistInterview);
      else persistInterview();
      notify("success", "Interview scheduling recorded", "The interview is now recorded in the recruiter workflow.", "crm_interview_scheduled", "Review the scheduled time and keep the candidate informed.");
      return NextResponse.json({ interview, application: updated, dataMode: backend.config.mode, message: "Interview scheduling recorded." }, { status: 201 });
    }

    if ("action" in data) return failed(NextResponse.json({ error: "Unsupported CRM action" }, { status: 400 }));
    const updated = advanceApplication(application, data.nextStage, data.authorization, actionAt);
    let submission: Submission | undefined;
    if (updated.stage === "submitted" && updated.authorizedSubmission) {
      if (!job.employerId) throw new Error("Submitted applications require an employer job order");
      const consentErrors = validateConsentEvidence(application, actionAt);
      if (consentErrors.length > 0) throw new Error("Explicit candidate consent is required before submission");
      submission = { id: `submission-${updated.id}-${job.employerId}`, applicationId: updated.id, employerId: job.employerId, consentAt: updated.consentAt, submittedAt: actionAt, status: "submitted" as const, reason: updated.authorizedSubmission.reason };
    }
    const persistTransition = () => {
      repositories.applications.save(updated);
      if (submission) repositories.submissions.save(submission);
    };
    if (repositories.withTransaction) repositories.withTransaction(persistTransition);
    else persistTransition();
    notify("success", updated.stage === "submitted" ? "Consent-backed submission recorded" : "Pipeline transition recorded", updated.stage === "submitted" ? "The candidate submission was recorded only after explicit consent evidence was checked." : "The recruiter workflow transition is recorded.", updated.stage === "submitted" ? "consent_submission_completed" : "crm_transition_completed", updated.stage === "submitted" ? "Review the submission audit evidence and wait for employer activity." : "Continue with the next workflow action.", updated.stage === "submitted" ? "consent-submission" : "crm-workflow");
    return NextResponse.json({ application: updated, submission, summary: summarizePipeline(repositories.applications.list()), dataMode: backend.config.mode, message: "Pipeline transition evaluated by the CRM workflow rules." });
  } catch (error) {
    const unavailable = repositoryErrorResponse(error);
    if (unavailable) return unavailable;
    notify("failed", "Recruiter workflow needs attention", "The transition could not be completed with the current workflow state.", "crm_workflow_failed", "Review the workflow requirements and try again.");
    return NextResponse.json({ error: safeErrorMessage(error, "CRM action rejected") }, { status: 422 });
  }
}

export const POST = guarded("POST /api/crm-pipeline", withRepositoryErrorBoundary(postCrmPipeline));
