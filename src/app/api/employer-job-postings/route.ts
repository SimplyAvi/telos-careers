import { randomUUID } from "node:crypto";
import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { employerJobPostingSchema, employerJobPostingUpdateSchema } from "@/lib/contracts";
import { authErrorResponse, canEmployerAccessJob, canEmployerAccessJobOrder, getAuthSession, requireRole } from "@/lib/auth";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";
import type { AuthSession, JobOrder, JobPosting } from "@/types/domain";

function suffix(): string {
  return randomUUID().replaceAll("-", "").slice(0, 20);
}

function employerAccess(request: Request, repositories: ReturnType<typeof getRepositoryBackend>["repositories"]) {
  const session = getAuthSession(request, repositories);
  const access = requireRole(session, ["employer"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return { response: NextResponse.json(denied.body, { status: denied.status }) };
  }
  if (!session!.actor.employerId || !session!.actor.organizationId) {
    return { response: NextResponse.json({ error: "Employer organization membership is required before managing hiring needs.", code: "organization_access_denied" }, { status: 403 }) };
  }
  return { session: session! };
}

function pairedOrder(repositories: ReturnType<typeof getRepositoryBackend>["repositories"], job: JobPosting): JobOrder | undefined {
  return repositories.jobOrders.list().find((order) => order.jobId === job.id && order.employerId === job.employerId);
}

function employerJobs(session: AuthSession, repositories: ReturnType<typeof getRepositoryBackend>["repositories"]) {
  const jobs = repositories.jobs.list().filter((job) => canEmployerAccessJob(session, job, repositories));
  const jobIds = new Set(jobs.map((job) => job.id));
  const orders = repositories.jobOrders.list().filter((order) => canEmployerAccessJobOrder(session, order, repositories) && (!order.jobId || jobIds.has(order.jobId)));
  return { jobs, orders };
}

function getEmployerJobPostings(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const access = employerAccess(request, backend.repositories);
  if (access.response) return access.response;
  const { jobs, orders } = employerJobs(access.session, backend.repositories);
  return NextResponse.json({
    jobs,
    orders,
    dataMode: backend.config.mode,
    persistence: backend.persistence,
    auth: { mode: access.session.mode, role: access.session.actor.role, organizationId: access.session.actor.organizationId },
    message: "Only hiring needs owned by this employer organization are returned.",
  });
}

async function postEmployerJobPosting(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const access = employerAccess(request, backend.repositories);
  if (access.response) return access.response;
  const session = access.session;
  const parsed = employerJobPostingSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Job posting details are invalid", details: parsed.error.flatten() }, { status: 400 });
  const employer = backend.repositories.employers.get(session.actor.employerId!);
  const employerOrganizationInvalid = backend.kind === "demo"
    ? Boolean(employer?.organizationId && employer.organizationId !== session.actor.organizationId)
    : employer?.organizationId !== session.actor.organizationId;
  if (!employer || employerOrganizationInvalid) {
    return NextResponse.json({ error: "Employer organization could not be resolved.", code: "organization_access_denied" }, { status: 403 });
  }
  const employerId = session.actor.employerId!;
  const organizationId = session.actor.organizationId!;
  const createdAt = new Date().toISOString();
  const id = `job-${suffix()}`;
  const orderId = `order-${suffix()}`;
  const job: JobPosting = {
    id,
    organizationId,
    employerId,
    creatorUserId: session.actor.userId,
    status: parsed.data.status,
    title: parsed.data.title,
    employer: employer.name,
    location: parsed.data.location,
    workMode: parsed.data.workMode,
    salaryMin: parsed.data.salaryMin,
    salaryMax: parsed.data.salaryMax,
    level: parsed.data.level,
    requiredSkills: parsed.data.requiredSkills,
    preferredSkills: parsed.data.preferredSkills,
    source: backend.kind === "demo" ? "demo employer hiring need" : "employer organization hiring need",
    createdAt,
    updatedAt: createdAt,
  };
  const order: JobOrder = {
    id: orderId,
    organizationId,
    creatorUserId: session.actor.userId,
    employerId,
    jobId: id,
    title: parsed.data.title,
    openings: parsed.data.openings,
    status: parsed.data.status,
    requiredSkills: parsed.data.requiredSkills,
    salaryMin: parsed.data.salaryMin,
    salaryMax: parsed.data.salaryMax,
    workMode: parsed.data.workMode,
    createdAt,
    updatedAt: createdAt,
  };
  const persistPosting = () => {
    backend.repositories.jobs.save(job);
    backend.repositories.jobOrders.save(order);
  };
  if (backend.repositories.withTransaction) backend.repositories.withTransaction(persistPosting);
  else persistPosting();
  if (backend.kind === "demo") recordActivityEvent(backend.repositories, {
    operationId: newActivityOperationId(`hiring-${id}`),
    actor: { id: session.actor.id, role: session.actor.role },
    audience: ["employer", "admin"],
    visibility: "workspace",
    scope: { employerId: session.actor.employerId, entityId: id, entityType: "job-posting" },
    operation: "crm-workflow",
    status: "success",
    title: "The workflow update is ready to review.",
    message: "Telos recorded a safe workflow update without exposing private details.",
    technicalCode: "crm_transition_completed",
    nextAction: "Review the update and continue with the next step.",
    metadata: { status: job.status ?? "draft", source: job.source },
  });
  return NextResponse.json({ job, order, dataMode: backend.config.mode, persistence: backend.persistence, message: "Hiring need saved for this employer organization." }, { status: 201 });
}

async function patchEmployerJobPosting(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const access = employerAccess(request, backend.repositories);
  if (access.response) return access.response;
  const session = access.session;
  const parsed = employerJobPostingUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Job posting update is invalid", details: parsed.error.flatten() }, { status: 400 });
  const existing = backend.repositories.jobs.get(parsed.data.id);
  if (!existing) return NextResponse.json({ error: "job not found", jobId: parsed.data.id }, { status: 404 });
  if (!canEmployerAccessJob(session, existing, backend.repositories)) return NextResponse.json({ error: "This employer can only update its own organization job postings.", code: "organization_access_denied" }, { status: 403 });
  const employer = backend.repositories.employers.get(session.actor.employerId!);
  const employerOrganizationInvalid = backend.kind === "demo"
    ? Boolean(employer?.organizationId && employer.organizationId !== session.actor.organizationId)
    : employer?.organizationId !== session.actor.organizationId;
  if (!employer || employerOrganizationInvalid) return NextResponse.json({ error: "Employer organization could not be resolved.", code: "organization_access_denied" }, { status: 403 });
  const updatedAt = new Date().toISOString();
  const updated: JobPosting = {
    ...existing,
    ...(parsed.data.title ? { title: parsed.data.title } : {}),
    ...(parsed.data.location ? { location: parsed.data.location } : {}),
    ...(parsed.data.workMode ? { workMode: parsed.data.workMode } : {}),
    ...(parsed.data.salaryMin !== undefined ? { salaryMin: parsed.data.salaryMin } : {}),
    ...(parsed.data.salaryMax !== undefined ? { salaryMax: parsed.data.salaryMax } : {}),
    ...(parsed.data.level ? { level: parsed.data.level } : {}),
    ...(parsed.data.requiredSkills ? { requiredSkills: parsed.data.requiredSkills } : {}),
    ...(parsed.data.preferredSkills ? { preferredSkills: parsed.data.preferredSkills } : {}),
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
    updatedAt,
  };
  const order = pairedOrder(backend.repositories, existing);
  const updatedOrder = order && canEmployerAccessJobOrder(session, order, backend.repositories) ? {
    ...order,
    title: updated.title,
    openings: parsed.data.openings ?? order.openings,
    status: updated.status ?? order.status,
    requiredSkills: updated.requiredSkills,
    salaryMin: updated.salaryMin,
    salaryMax: updated.salaryMax,
    workMode: updated.workMode,
    updatedAt,
  } satisfies JobOrder : undefined;
  if (order && !updatedOrder) return NextResponse.json({ error: "The paired job order is outside this employer organization.", code: "organization_access_denied" }, { status: 403 });
  if (updated.salaryMin !== undefined && updated.salaryMax !== undefined && updated.salaryMax < updated.salaryMin) {
    return NextResponse.json({ error: "Job posting salary range is invalid" }, { status: 400 });
  }
  const persistUpdate = () => {
    backend.repositories.jobs.save(updated);
    if (updatedOrder) backend.repositories.jobOrders.save(updatedOrder);
  };
  if (backend.repositories.withTransaction) backend.repositories.withTransaction(persistUpdate);
  else persistUpdate();
  return NextResponse.json({ job: updated, order: updatedOrder, dataMode: backend.config.mode, persistence: backend.persistence, message: "Hiring need updated for this employer organization." });
}

export const GET = guarded("GET /api/employer-job-postings", withRepositoryErrorBoundary(getEmployerJobPostings));
export const POST = guarded("POST /api/employer-job-postings", withRepositoryErrorBoundary(postEmployerJobPosting));
export const PATCH = guarded("PATCH /api/employer-job-postings", withRepositoryErrorBoundary(patchEmployerJobPosting));
