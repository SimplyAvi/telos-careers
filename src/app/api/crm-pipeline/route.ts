import { NextResponse } from "next/server";
import { crmTransitionRequestSchema } from "@/lib/contracts";
import { legalReviewLabel } from "@/lib/billing";
import { advanceApplication, pipelineStages, summarizePipeline } from "@/lib/workflows";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, isRecruiterWorkflow } from "@/lib/auth";
import { validateConsentEvidence } from "@/lib/validation";

export function GET(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = isRecruiterWorkflow(session);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const repositories = backend.repositories;
  const applications = repositories.applications.list();
  return NextResponse.json({
    stages: pipelineStages, applications, summary: summarizePipeline(applications),
    employer: repositories.employers.get("emp-1"), recruiter: repositories.recruiters.get("rec-1"),
    placement: repositories.placements.get("placement-1"), invoice: repositories.invoices.get("inv-1"),
    agreements: repositories.agreements.list(), feeTerms: repositories.feeTerms.list(), paymentPlans: repositories.paymentPlans.list(),
    legalReview: legalReviewLabel(true), dataMode: "demo", auth: { mode: session!.mode, role: session!.actor.role },
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = crmTransitionRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid CRM transition", details: parsed.error.flatten() }, { status: 400 });
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = isRecruiterWorkflow(session);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const repositories = backend.repositories;
    const application = repositories.applications.get(parsed.data.applicationId);
  if (!application) return NextResponse.json({ error: "application not found" }, { status: 404 });
  try {
    const updated = advanceApplication(application, parsed.data.nextStage, parsed.data.authorization, parsed.data.transitionAt);
    let submission;
    if (updated.stage === "submitted" && updated.authorizedSubmission) {
      const job = repositories.jobs.get(updated.jobId);
      if (!job?.employerId) throw new Error("Submitted applications require an employer job order");
      const submittedAt = parsed.data.transitionAt ?? new Date().toISOString();
      const consentErrors = validateConsentEvidence(application, submittedAt);
      if (consentErrors.length > 0) throw new Error("Explicit candidate consent is required before submission");
      submission = {
        id: `submission-${updated.id}-${job.employerId}`,
        applicationId: updated.id,
        employerId: job.employerId,
        consentAt: updated.consentAt,
        submittedAt,
        status: "submitted",
        reason: updated.authorizedSubmission.reason,
      } as const;
    }
    repositories.applications.save(updated);
    if (submission) repositories.submissions.save(submission);
    return NextResponse.json({ application: updated, summary: summarizePipeline(repositories.applications.list()), dataMode: "demo", message: "Transition evaluated by the CRM workflow rules.", auth: { mode: session!.mode, role: session!.actor.role } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "CRM transition rejected" }, { status: 422 });
  }
}
