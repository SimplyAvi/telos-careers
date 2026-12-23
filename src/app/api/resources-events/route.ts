import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { createProviderRegistry, invokeProvider } from "@/lib/integrations";
import { discoverEventsNear, searchResourcesNear } from "@/lib/discovery";
import { eventActionSchema, resourceSearchQuerySchema } from "@/lib/contracts";
import { createFollowUps, rsvpToEvent } from "@/lib/workflows";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireCandidateOwnership, isRecruiterPrivateWorkflow, requireRole, recruiterVisibleCandidateIds, recruiterVisibleEmployerIds } from "@/lib/auth";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

const supportedQueryKeys = new Set(["location", "radiusMiles", "type", "category", "keyword", "provider", "tag"]);

function parseSearchQuery(query: URLSearchParams) {
  const unknownKeys = [...new Set([...query.keys()].filter((key) => !supportedQueryKeys.has(key)))];
  if (unknownKeys.length) return { success: false as const, error: `Unknown search filter(s): ${unknownKeys.join(", ")}` };
  const rawRadius = query.get("radiusMiles");
  if (rawRadius !== null && (!rawRadius.trim() || !Number.isFinite(Number(rawRadius)))) return { success: false as const, error: "radiusMiles: Radius must be a number" };
  const parsed = resourceSearchQuerySchema.safeParse({
    location: query.get("location") ?? undefined,
    radiusMiles: query.get("radiusMiles") ?? undefined,
    type: query.getAll("type"),
    category: query.get("category") ?? undefined,
    keyword: query.get("keyword") ?? undefined,
    provider: query.get("provider") ?? undefined,
    tag: query.get("tag") ?? undefined,
  });
  if (!parsed.success) return { success: false as const, error: parsed.error.issues.map((issue) => `${issue.path.join(".") || "filter"}: ${issue.message}`).join("; ") };
  const { category, type } = parsed.data;
  const incompatibleType = category === "events"
    ? type.find((item) => item !== "event")
    : category === "training"
      ? type.find((item) => !["wioa-training", "apprenticeship", "community-college"].includes(item))
      : category === "resources"
        ? type.find((item) => item === "event")
        : undefined;
  if (incompatibleType) return { success: false as const, error: `type: ${incompatibleType} is invalid for category ${category}; choose a compatible category or type` };
  return { success: true as const, data: parsed.data };
}

async function getResourcesEvents(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const access = requireRole(session, ["candidate", "recruiter", "admin"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const operationId = newActivityOperationId("resource-search");
  const activityScope = session!.actor.role === "candidate"
    ? { candidateId: session!.actor.candidateId }
    : session!.actor.role === "recruiter"
      ? { recruiterId: session!.actor.recruiterId }
      : undefined;
  const activityVisibility = activityScope ? "workspace" as const : "aggregate" as const;
  recordActivityEvent(repositories, {
    operationId,
    actor: { id: session!.actor.id, role: session!.actor.role },
    audience: [session!.actor.role, "admin"],
    visibility: activityVisibility,
    scope: activityScope,
    operation: "resource-search",
    status: "started",
    title: "Searching workforce support",
    message: "Telos is checking maps, workforce resources, training, and event sources.",
    technicalCode: "resource_search_started",
    nextAction: "Keep this search open while provider results are checked.",
  });
  const query = new URL(request.url).searchParams;
  const parsedQuery = parseSearchQuery(query);
  if (!parsedQuery.success) {
    recordActivityEvent(repositories, {
      operationId, actor: { id: session!.actor.id, role: session!.actor.role }, audience: [session!.actor.role, "admin"], visibility: activityVisibility, scope: activityScope, operation: "resource-search", status: "failed",
      title: "Search filters need a quick fix", message: "One or more search filters are not valid.", technicalCode: "resource_search_validation", nextAction: "Review the search filters and try again.", retryable: true,
    });
    return NextResponse.json({ error: "Invalid resource search filters", details: parsedQuery.error }, { status: 400 });
  }
  const { location, radiusMiles, keyword, provider, tag } = parsedQuery.data;
  const trainingTypes = ["wioa-training", "apprenticeship", "community-college"];
  const requestedCategory = parsedQuery.data.category ?? "all";
  const category = requestedCategory === "all" && parsedQuery.data.type.length > 0 && parsedQuery.data.type.every((type) => trainingTypes.includes(type)) ? "training" : requestedCategory;
  const includeEvents = category !== "resources" && category !== "training" && (!parsedQuery.data.type.length || parsedQuery.data.type.includes("event"));
  const resourceTypes = ["american-job-center", "nonprofit", "recruiter"];
  const includeResources = category !== "events" && category !== "training" && (!parsedQuery.data.type.length || parsedQuery.data.type.some((type) => resourceTypes.includes(type)));
  const includeTraining = category !== "events" && category !== "resources" && (!parsedQuery.data.type.length || parsedQuery.data.type.some((type) => trainingTypes.includes(type)));
  const registry = createProviderRegistry();
  const filters = { keyword, provider, tag };
  const geocode = await invokeProvider(registry.maps, (geocoder) => geocoder.geocode(location));
  const demoOnlyCareerOneStop = { ...registry.careerOneStop, live: undefined };
  const resources = await invokeProvider(includeResources ? registry.careerOneStop : demoOnlyCareerOneStop, (resourceProvider) => resourceProvider.searchResources(location, filters));
  const training = await invokeProvider(includeTraining ? registry.careerOneStop : demoOnlyCareerOneStop, (trainingProvider) => trainingProvider.searchTraining(location, filters));
  const resourceSearch = await searchResourcesNear(
    { location, radiusMiles, category, keyword, provider, tag, resourceTypes: parsedQuery.data.type.length ? parsedQuery.data.type : undefined },
    {
      geocoder: { geocode: async () => geocode.value },
      resources: { searchResources: async () => resources.value },
      training: { searchTraining: async () => training.value },
    },
  );
  const eventSearch = await discoverEventsNear(repositories.events.list(), location, radiusMiles, { geocode: async () => geocode.value }, { keyword, provider });
  const eventResponse = { ...eventSearch, dataMode: "demo" as const };
  const visibleRsvps = session!.actor.role === "candidate"
    ? repositories.rsvps.list().filter((rsvp) => rsvp.candidateId === session!.actor.candidateId)
    : session!.actor.role === "recruiter" ? repositories.rsvps.list().filter((rsvp) => recruiterVisibleCandidateIds(session, repositories).has(rsvp.candidateId)) : [];
  const displayedDataModes = [
    geocode.metadata.dataMode,
    ...(includeResources ? [resources.metadata.dataMode] : []),
    ...(includeTraining ? [training.metadata.dataMode] : []),
    ...(includeEvents ? [eventResponse.dataMode] : []),
  ];
  const dataMode = displayedDataModes.every((mode) => mode === "live") ? "live" : "demo";
  const resourceSearchDataModes = [
    geocode.metadata.dataMode,
    ...(includeResources ? [resources.metadata.dataMode] : []),
    ...(includeTraining ? [training.metadata.dataMode] : []),
  ];
  const resourceSearchResponse = { ...resourceSearch, dataMode: resourceSearchDataModes.every((mode) => mode === "live") ? "live" as const : "demo" as const };
  const displayedProviderResults = [
    { key: "maps", result: geocode },
    ...(includeResources ? [{ key: "resources", result: resources }] : []),
    ...(includeTraining ? [{ key: "training", result: training }] : []),
  ];
  const fallbackReasons = Object.fromEntries(displayedProviderResults.flatMap(({ key, result }) => result.metadata.fallbackReason ? [[key, result.metadata.fallbackReason]] : []));
  const usedFallback = Object.keys(fallbackReasons).length > 0;
  recordActivityEvent(repositories, {
    operationId,
    actor: { id: session!.actor.id, role: session!.actor.role },
    audience: [session!.actor.role, "admin"],
    visibility: activityVisibility,
    scope: activityScope,
    operation: usedFallback ? "provider-call" : "resource-search",
    status: usedFallback ? "warning" : "success",
    title: usedFallback ? "Search completed with demo support" : "Workforce search completed",
    message: usedFallback ? "Some provider sources were unavailable, so clearly labeled demo results may be included." : "Nearby workforce support results are ready to review.",
    technicalCode: usedFallback ? "resource_search_degraded" : "resource_search_completed",
    retryable: usedFallback,
    nextAction: usedFallback ? "Review the source labels and try again later for a fresh provider response." : "Review the results and open the source that fits your next step.",
    metadata: { dataMode, providerCount: displayedProviderResults.length },
  });
  return NextResponse.json({
    ...resourceSearchResponse,
    dataMode,
    events: includeEvents ? eventSearch.events : [],
    eventSearch: includeEvents ? eventResponse : { ...eventResponse, events: [] },
    rsvps: visibleRsvps,
    followUps: session!.actor.role === "candidate"
      ? repositories.eventFollowUps.list().filter((followUp) => followUp.contactType === "candidate" && followUp.contactId === session!.actor.candidateId)
      : session!.actor.role === "recruiter" ? repositories.eventFollowUps.list().filter((followUp) => (followUp.contactType === "candidate" ? recruiterVisibleCandidateIds(session, repositories) : recruiterVisibleEmployerIds(session, repositories)).has(followUp.contactId)) : [],
    providerReadiness: {
      maps: geocode.metadata,
      ...(includeResources ? { resources: resources.metadata } : {}),
      ...(includeTraining ? { training: training.metadata } : {}),
    },
    fallbackReasons,
    retrievedAt: new Date().toISOString(),
    source: dataMode === "live" ? "Live provider sources" : "One or more provider sources are demo data/fallback",
  });
}

async function postResourcesEvent(request: Request) {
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
  const workflowAccess = isRecruiterPrivateWorkflow(session);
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

export const GET = guarded("GET /api/resources-events", withRepositoryErrorBoundary(getResourcesEvents));
export const POST = guarded("POST /api/resources-events", withRepositoryErrorBoundary(postResourcesEvent));
