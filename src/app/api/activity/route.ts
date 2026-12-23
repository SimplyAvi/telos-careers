import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { activityEventRequestSchema } from "@/lib/contracts";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { latestActivityStates, recordActivityEvent, visibleActivityEvents } from "@/lib/observability";
import type { ActivityStatus } from "@/types/domain";

const filters = new Set(["all", "recent", "warnings", "failures", "in-progress"]);

function authorizedSession(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return { backend, response: unavailable };
  const session = getAuthSession(request, backend.repositories);
  const access = requireRole(session, ["candidate", "employer", "recruiter", "admin"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return { backend, response: NextResponse.json(denied.body, { status: denied.status }) };
  }
  return { backend, session };
}

function filterEvents(events: ReturnType<typeof visibleActivityEvents>, filter: string) {
  if (filter === "warnings") return events.filter((event) => event.status === "warning" || event.status === "blocked");
  if (filter === "failures") return events.filter((event) => event.status === "failed" || event.status === "blocked");
  if (filter === "in-progress") return latestActivityStates(events).filter((event) => event.status === "started" || event.status === "waiting");
  if (filter === "recent") {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return events.filter((event) => Date.parse(event.occurredAt) >= cutoff);
  }
  return events;
}

function getActivity(request: Request) {
  const access = authorizedSession(request);
  if (access.response) return access.response;
  const filter = new URL(request.url).searchParams.get("filter") ?? "all";
  if (!filters.has(filter)) return NextResponse.json({ error: "Invalid activity filter" }, { status: 400 });
  const events = filterEvents(visibleActivityEvents(access.session!, access.backend.repositories), filter);
  return NextResponse.json({
    events,
    notifications: events,
    activity: events,
    filter,
    dataMode: access.backend.config.mode,
    persistence: access.backend.persistence,
    auth: { mode: access.session!.mode, role: access.session!.actor.role },
    message: "Activity is process-scoped demo state in this environment; it is not durable production logging.",
  });
}

async function postActivity(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = activityEventRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid activity event", details: parsed.error.flatten() }, { status: 400 });
  const access = authorizedSession(request);
  if (access.response) return access.response;
  const session = access.session!;
  const scope = session.actor.role === "candidate" && session.actor.candidateId
    ? { candidateId: session.actor.candidateId }
    : session.actor.role === "employer" && session.actor.employerId
      ? { employerId: session.actor.employerId }
      : session.actor.role === "recruiter" && session.actor.recruiterId
        ? { recruiterId: session.actor.recruiterId }
        : undefined;
  if (session.actor.role !== "admin" && !scope) return NextResponse.json({ error: "Activity scope is unavailable" }, { status: 403 });
  const event = recordActivityEvent(access.backend.repositories, {
    ...parsed.data,
    actor: { id: session.actor.id, role: session.actor.role },
    audience: [session.actor.role],
    visibility: session.actor.role === "admin" ? "aggregate" : "workspace",
    scope,
    operationId: parsed.data.operationId,
  });
  return NextResponse.json({ event, dataMode: access.backend.config.mode, persistence: access.backend.persistence }, { status: 201 });
}

export const GET = guarded("GET /api/activity", withRepositoryErrorBoundary(getActivity));
export const POST = guarded("POST /api/activity", withRepositoryErrorBoundary(postActivity));

export type ActivityFilter = ActivityStatus | "all";
