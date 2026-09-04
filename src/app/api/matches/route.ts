import { NextResponse } from "next/server";
import { createDemoRepositories } from "@/data/seed";
import { rankJobs } from "@/lib/matching";

export function GET(request: Request) {
  const repositories = createDemoRepositories();
  const query = new URL(request.url).searchParams;
  const candidate = repositories.candidates.get(query.get("candidateId") ?? "cand-demo");
  if (!candidate) return NextResponse.json({ error: "candidate not found" }, { status: 404 });
  const selectedJobs = query.get("jobId") ? repositories.jobs.list().filter((job) => job.id === query.get("jobId")) : repositories.jobs.list();
  return NextResponse.json({ candidate, matches: rankJobs(candidate, selectedJobs), source: "rules-based-demo", dataMode: "demo" });
}
