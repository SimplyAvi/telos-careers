import { NextResponse } from "next/server";
import { createProviderRegistry, invokeProvider } from "@/lib/integrations";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";

export async function GET(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const access = requireRole(getAuthSession(request, backend.repositories), ["candidate", "recruiter", "admin"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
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
