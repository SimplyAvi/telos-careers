import { NextResponse } from "next/server";
import { employerReviewActionSchema } from "@/lib/contracts";
import { authErrorResponse, canEmployerAccessApplication, getAuthSession } from "@/lib/auth";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { employerApplicationView } from "@/lib/employer-review";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

function employerOnly(request: Request, repositories: ReturnType<typeof getRepositoryBackend>["repositories"]) {
  const session = getAuthSession(request, repositories);
  if (!session || session.actor.role !== "employer") {
    const denied = authErrorResponse(session ? { allowed: false, code: "role_required", message: "This review surface is limited to the employer for the submitted job." } : { allowed: false, code: "authentication_required", message: "Choose a valid demo persona to continue." });
    return { response: NextResponse.json(denied.body, { status: denied.status }) };
  }
  return { session };
}

export function GET(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const access = employerOnly(request, repositories);
  if (access.response) return access.response;
  const session = access.session;
  const queryApplicationId = new URL(request.url).searchParams.get("applicationId")?.trim();
  if (queryApplicationId) {
    const application = repositories.applications.get(queryApplicationId);
    if (!application) return NextResponse.json({ error: "application not found", applicationId: queryApplicationId }, { status: 404 });
    const decision = canEmployerAccessApplication(session, application, repositories);
    if (!decision.allowed) {
      const denied = authErrorResponse(decision);
      return NextResponse.json(denied.body, { status: denied.status });
    }
    return NextResponse.json({ application: employerApplicationView(application.id, repositories), dataMode: backend.config.mode, auth: { mode: session.mode, role: session.actor.role } });
  }
  const applications = repositories.applications.list()
    .filter((application) => canEmployerAccessApplication(session, application, repositories).allowed)
    .map((application) => employerApplicationView(application.id, repositories))
    .filter((view): view is NonNullable<typeof view> => Boolean(view));
  return NextResponse.json({ applications, dataMode: backend.config.mode, auth: { mode: session.mode, role: session.actor.role }, message: "Only explicitly consented and authorized submissions appear here." });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = employerReviewActionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid employer review action", details: parsed.error.flatten() }, { status: 400 });
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const access = employerOnly(request, repositories);
  if (access.response) return access.response;
  const session = access.session;
  const application = repositories.applications.get(parsed.data.applicationId);
  if (!application) return NextResponse.json({ error: "application not found", applicationId: parsed.data.applicationId }, { status: 404 });
  const decision = canEmployerAccessApplication(session, application, repositories);
  if (!decision.allowed) {
    const denied = authErrorResponse(decision);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const review = { id: `employer-review-${application.id}`, applicationId: application.id, employerId: session!.actor.employerId!, action: parsed.data.action, reason: parsed.data.reason, actor: session!.actor.id, createdAt: parsed.data.occurredAt ?? new Date().toISOString() };
  repositories.employerReviews.save(review);
  recordActivityEvent(repositories, {
    operationId: newActivityOperationId(`employer-review-${application.id}`),
    actor: { id: session!.actor.id, role: session!.actor.role },
    audience: ["employer", "admin"], visibility: "workspace", scope: { employerId: session!.actor.employerId }, operation: "employer-review", status: "success",
    title: parsed.data.action === "interested" ? "Candidate interest recorded" : "Candidate review recorded",
    message: parsed.data.action === "interested" ? "Your interest is recorded for this consent-backed submission." : "Your review decision is recorded for this consent-backed submission.",
    technicalCode: parsed.data.action === "interested" ? "employer_interest_recorded" : "employer_review_recorded",
    nextAction: parsed.data.action === "interested" ? "Wait for the recruiter to coordinate the next step." : "Review other authorized submissions when ready.",
  });
  return NextResponse.json({ application: employerApplicationView(application.id, repositories), review: { action: review.action, reason: review.reason, createdAt: review.createdAt }, dataMode: backend.config.mode, message: parsed.data.action === "interested" ? "Interest recorded for this submitted candidate." : "Rejection recorded for this submitted candidate." }, { status: 201 });
}
