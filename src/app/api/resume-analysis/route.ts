import { NextResponse } from "next/server";
import { resumeAnalysisRequestSchema } from "@/lib/contracts";
import { analyzeAndRankResume } from "@/lib/resume-matching";
import type { Resume } from "@/types/domain";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireCandidateOwnership } from "@/lib/auth";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = resumeAnalysisRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "text must be a non-empty string", details: parsed.error.flatten() }, { status: 400 });
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const repositories = backend.repositories;
  const session = getAuthSession(request, repositories);
  const requestedCandidateId = parsed.data.candidateId ?? session?.actor.candidateId;
  const candidate = requestedCandidateId ? repositories.candidates.get(requestedCandidateId) : undefined;
  if (!candidate) return NextResponse.json({ error: "candidate not found", candidateId: parsed.data.candidateId }, { status: 404 });
  const access = requireCandidateOwnership(session, candidate.id);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const job = parsed.data.jobId ? repositories.jobs.get(parsed.data.jobId) : repositories.jobs.get("job-1");
  if (!job) return NextResponse.json({ error: "job not found", jobId: parsed.data.jobId }, { status: 404 });
  const resume: Resume = { id: "resume-request", candidateId: candidate.id, fileName: "submitted-resume.txt", text: parsed.data.text, skills: [], titles: candidate.targetRoles ?? [candidate.targetTitle], updatedAt: new Date().toISOString(), source: "upload" };
  const { analysis, matches } = analyzeAndRankResume(candidate, resume, job, repositories.jobs.list());
  return NextResponse.json({ analysis, matches, candidateId: candidate.id, jobId: job.id, source: "rules-based-demo", dataMode: backend.config.mode, persistence: backend.persistence, disclaimer: "Guidance is a transparent heuristic, not a guarantee of job fit or AI accuracy." });
}
