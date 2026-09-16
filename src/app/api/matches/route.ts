import { NextResponse } from "next/server";
import { rankJobs } from "@/lib/matching";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { authErrorResponse, canReadCandidate, getAuthSession } from "@/lib/auth";

function getMatches(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const query = new URL(request.url).searchParams;
  const candidate = repositories.candidates.get(query.get("candidateId") ?? "cand-demo");
  if (!candidate) return NextResponse.json({ error: "candidate not found" }, { status: 404 });
  const access = canReadCandidate(getAuthSession(request, repositories), candidate.id);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const requestedJobId = query.get("jobId");
  if (requestedJobId && !repositories.jobs.get(requestedJobId)) return NextResponse.json({ error: "job not found", jobId: requestedJobId }, { status: 404 });
  const selectedJobs = requestedJobId ? [repositories.jobs.get(requestedJobId)!] : repositories.jobs.list();
  return NextResponse.json({ candidate, matches: rankJobs(candidate, selectedJobs), source: "rules-based-demo", dataMode: "demo", auth: { role: getAuthSession(request, repositories)!.actor.role } });
}

export const GET = withRepositoryErrorBoundary(getMatches);
