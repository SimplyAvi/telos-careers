import { NextResponse } from "next/server";
import { createDemoRepositories } from "@/data/seed";
import { rankJobs } from "@/lib/matching";

export function GET(request: Request) {
  const repositories = createDemoRepositories();
  const query = new URL(request.url).searchParams;
  const candidate = repositories.candidates.get(query.get("candidateId") ?? "cand-demo");
  if (!candidate) return NextResponse.json({ error: "candidate not found" }, { status: 404 });
  const requestedJobId = query.get("jobId");
  if (requestedJobId && !repositories.jobs.get(requestedJobId)) return NextResponse.json({ error: "job not found", jobId: requestedJobId }, { status: 404 });
  const selectedJobs = requestedJobId ? [repositories.jobs.get(requestedJobId)!] : repositories.jobs.list();
  return NextResponse.json({ candidate, matches: rankJobs(candidate, selectedJobs), source: "rules-based-demo", dataMode: "demo" });
}
