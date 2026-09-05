import { NextResponse } from "next/server";
import { authErrorResponse, canEmployerAccessApplication, getAuthSession } from "@/lib/auth";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";

function employerApplicationView(applicationId: string, repositories: ReturnType<typeof getRepositoryBackend>["repositories"]) {
  const application = repositories.applications.get(applicationId);
  if (!application) return undefined;
  const candidate = repositories.candidates.get(application.candidateId);
  const job = repositories.jobs.get(application.jobId);
  const submission = repositories.submissions.list().find((item) => item.applicationId === application.id);
  if (!candidate || !job || !submission) return undefined;

  return {
    application: {
      id: application.id,
      stage: application.stage,
      appliedAt: application.appliedAt,
      consentStatus: application.consentStatus,
      submittedAt: submission.submittedAt,
    },
    candidate: {
      id: candidate.id,
      name: candidate.name,
      location: candidate.location,
      targetTitle: candidate.targetTitle,
      targetRoles: candidate.targetRoles,
      skills: candidate.skills,
    },
    job: { id: job.id, title: job.title, workMode: job.workMode, salaryMin: job.salaryMin, salaryMax: job.salaryMax },
  };
}

export function GET(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  if (!session || session.actor.role !== "employer") {
    const denied = authErrorResponse(session ? { allowed: false, code: "role_required", message: "This review surface is limited to the employer for the submitted job." } : { allowed: false, code: "authentication_required", message: "Choose a valid demo persona to continue." });
    return NextResponse.json(denied.body, { status: denied.status });
  }

  const queryApplicationId = new URL(request.url).searchParams.get("applicationId")?.trim();
  if (queryApplicationId) {
    const application = repositories.applications.get(queryApplicationId);
    if (!application) return NextResponse.json({ error: "application not found", applicationId: queryApplicationId }, { status: 404 });
    const access = canEmployerAccessApplication(session, application, repositories);
    if (!access.allowed) {
      const denied = authErrorResponse(access);
      return NextResponse.json(denied.body, { status: denied.status });
    }
    return NextResponse.json({ application: employerApplicationView(application.id, repositories), dataMode: backend.config.mode, auth: { mode: session.mode, role: session.actor.role } });
  }

  const applications = repositories.applications
    .list()
    .filter((application) => canEmployerAccessApplication(session, application, repositories).allowed)
    .map((application) => employerApplicationView(application.id, repositories))
    .filter((view): view is NonNullable<typeof view> => Boolean(view));

  return NextResponse.json({ applications, dataMode: backend.config.mode, auth: { mode: session.mode, role: session.actor.role }, message: "Only explicitly consented and authorized submissions appear here." });
}
