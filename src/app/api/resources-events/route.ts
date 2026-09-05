import { NextResponse } from "next/server";
import { createDemoGeocodingProvider, createDemoWorkforceResourceProvider } from "@/lib/integrations";
import { discoverEventsNear, searchResourcesNear, supportedResourceTypes } from "@/lib/discovery";
import { eventActionSchema } from "@/lib/contracts";
import { createFollowUps, rsvpToEvent } from "@/lib/workflows";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireCandidateOwnership, requireSession, isRecruiterWorkflow } from "@/lib/auth";

export async function GET(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const authenticated = requireSession(session);
  if (!authenticated.allowed) {
    const denied = authErrorResponse(authenticated);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const query = new URL(request.url).searchParams;
  const location = query.get("location")?.trim() || "Chicago, IL";
  const parsedRadius = Number(query.get("radiusMiles") || 25);
  const radiusMiles = Number.isFinite(parsedRadius) && parsedRadius > 0 ? Math.min(parsedRadius, 250) : 25;
  const requestedTypes = query.getAll("type").filter((type): type is (typeof supportedResourceTypes)[number] => supportedResourceTypes.includes(type as (typeof supportedResourceTypes)[number]));
  const resourceSearch = await searchResourcesNear({ location, radiusMiles, tag: query.get("tag") || undefined, resourceTypes: requestedTypes.length ? requestedTypes : undefined }, { geocoder: createDemoGeocodingProvider(), resources: createDemoWorkforceResourceProvider() });
  const eventSearch = await discoverEventsNear(repositories.events.list(), location, radiusMiles, createDemoGeocodingProvider());
  const visibleRsvps = session!.actor.role === "candidate"
    ? repositories.rsvps.list().filter((rsvp) => rsvp.candidateId === session!.actor.candidateId)
    : ["recruiter", "admin"].includes(session!.actor.role) ? repositories.rsvps.list() : [];
  return NextResponse.json({
    ...resourceSearch,
    events: eventSearch.events,
    eventSearch,
    rsvps: visibleRsvps,
    followUps: session!.actor.role === "candidate"
      ? repositories.eventFollowUps.list().filter((followUp) => followUp.contactType === "candidate" && followUp.contactId === session!.actor.candidateId)
      : ["recruiter", "admin"].includes(session!.actor.role) ? repositories.eventFollowUps.list() : [],
    source: "demo data; verify public provider terms before importing live records",
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = eventActionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid event action", details: parsed.error.flatten() }, { status: 400 });
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const event = repositories.events.get(parsed.data.eventId);
  if (!event) return NextResponse.json({ error: "event not found" }, { status: 404 });
  if (parsed.data.action === "rsvp") {
    if (!repositories.candidates.get(parsed.data.candidateId)) return NextResponse.json({ error: "candidate not found" }, { status: 404 });
    const access = requireCandidateOwnership(session, parsed.data.candidateId);
    if (!access.allowed) {
      const denied = authErrorResponse(access);
      return NextResponse.json(denied.body, { status: denied.status });
    }
    const rsvp = rsvpToEvent(event.id, parsed.data.candidateId, repositories.rsvps.list());
    repositories.rsvps.save(rsvp);
    return NextResponse.json({ event, rsvp, dataMode: "demo", message: "RSVP recorded in the demo repository." }, { status: 201 });
  }
  const workflowAccess = isRecruiterWorkflow(session);
  if (!workflowAccess.allowed) {
    const denied = authErrorResponse(workflowAccess);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  for (const contact of parsed.data.contacts) {
    const repository = contact.contactType === "candidate" ? repositories.candidates : repositories.employers;
    if (!repository.get(contact.contactId)) return NextResponse.json({ error: `${contact.contactType} not found`, contactId: contact.contactId }, { status: 404 });
  }
  const followUps = createFollowUps(event.id, parsed.data.contacts, parsed.data.dueAt);
  followUps.forEach((followUp) => repositories.eventFollowUps.save(followUp));
  return NextResponse.json({ event, followUps, dataMode: "demo", message: "Follow-up work items created in the demo repository." }, { status: 201 });
}
