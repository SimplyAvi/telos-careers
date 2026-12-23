import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { createProviderRegistry, invokeProvider } from "@/lib/integrations";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

async function getMarketIntelligence(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const access = requireRole(getAuthSession(request, backend.repositories), ["candidate", "recruiter", "admin"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const session = getAuthSession(request, backend.repositories)!;
  const activityScope = session.actor.role === "candidate" && session.actor.candidateId
    ? { candidateId: session.actor.candidateId }
    : session.actor.role === "recruiter" && session.actor.recruiterId
      ? { recruiterId: session.actor.recruiterId }
      : undefined;
  if (session.actor.role !== "admin" && !activityScope) return NextResponse.json({ error: "Activity scope is unavailable" }, { status: 403 });
  const activityVisibility = activityScope ? "workspace" as const : "aggregate" as const;
  const operationId = newActivityOperationId("market-intelligence");
  recordActivityEvent(backend.repositories, {
    operationId,
    actor: { id: session.actor.id, role: session.actor.role },
    audience: [session.actor.role, "admin"],
    visibility: activityVisibility,
    scope: activityScope,
    operation: "provider-call",
    status: "started",
    title: "Checking labor market sources",
    message: "Telos is checking configured labor, skills, and training providers.",
    technicalCode: "market_intelligence_started",
    nextAction: "Keep this view open while sources respond.",
  });
  const query = new URL(request.url).searchParams;
  const occupation = query.get("occupation")?.trim() || "IT Support Specialist";
  const location = query.get("location")?.trim() || "Chicago, IL";
  const registry = createProviderRegistry();
  const labor = await invokeProvider(registry.bls, (provider) => provider.getOccupationSnapshot(occupation, location));
  const skills = await invokeProvider(registry.onet, (provider) => provider.getOccupationSkills(occupation));
  const training = await invokeProvider(registry.careerOneStop, (provider) => provider.searchTraining(location));
  const providerResults = [labor, skills, training];
  const dataMode = providerResults.every((result) => result.metadata.dataMode === "live") ? "live" : "demo";
  const fallbackReasons = Object.fromEntries(providerResults.flatMap((result, index) => result.metadata.fallbackReason ? [[ ["labor", "occupation", "training"][index], result.metadata.fallbackReason ]] : []));
  const usedFallback = Object.keys(fallbackReasons).length > 0;
  recordActivityEvent(backend.repositories, {
    operationId,
    actor: { id: session.actor.id, role: session.actor.role },
    audience: [session.actor.role, "admin"],
    visibility: activityVisibility,
    scope: activityScope,
    operation: "provider-call",
    status: usedFallback ? "warning" : "success",
    title: usedFallback ? "Market sources used fallback data" : "Market sources are ready",
    message: usedFallback ? "One or more providers were unavailable, so the response is labeled demo or fallback data." : "Labor, skills, and training source summaries are ready.",
    technicalCode: usedFallback ? "market_intelligence_degraded" : "market_intelligence_completed",
    retryable: usedFallback,
    nextAction: usedFallback ? "Use the source labels before making a decision and retry later." : "Review the source metadata before using the summary.",
    metadata: { dataMode, providerCount: providerResults.length },
  });
  return NextResponse.json({
    occupation,
    location,
    labor: labor.value,
    skills: skills.value,
    training: training.value,
    dataMode,
    providerReadiness: { labor: labor.metadata, occupation: skills.metadata, training: training.metadata },
    fallbackReasons,
    retrievedAt: new Date().toISOString(),
    message: dataMode === "live" ? "Live provider data is returned with source metadata; verify freshness before decisions." : "One or more providers returned explicitly labeled demo/fallback data; verify live source freshness before decisions.",
  });
}

export const GET = guarded("GET /api/market-intelligence", withRepositoryErrorBoundary(getMarketIntelligence));
