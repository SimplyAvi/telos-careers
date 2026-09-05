import { NextResponse } from "next/server";
import { resumeAnalysisRequestSchema } from "@/lib/contracts";
import { analyzeResume } from "@/lib/resume-intelligence";
import type { Resume } from "@/types/domain";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = resumeAnalysisRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "text must be a non-empty string", details: parsed.error.flatten() }, { status: 400 });
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const candidate = repositories.candidates.get("cand-demo")!;
  const job = parsed.data.jobId ? repositories.jobs.get(parsed.data.jobId) : repositories.jobs.get("job-1");
  if (!job) return NextResponse.json({ error: "job not found", jobId: parsed.data.jobId }, { status: 404 });
  const resume: Resume = { id: "resume-request", candidateId: candidate.id, fileName: "submitted-resume.txt", text: parsed.data.text, skills: [], titles: [candidate.targetTitle], updatedAt: "2026-09-04T00:00:00Z", source: "upload" };
  return NextResponse.json({ analysis: analyzeResume(resume, job), candidateId: candidate.id, jobId: job.id, source: "rules-based-demo", disclaimer: "Guidance is a transparent heuristic, not a guarantee of job fit or AI accuracy." });
}
