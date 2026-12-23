import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { resumeAnalysisRequestSchema } from "@/lib/contracts";
import { analyzeAndRankResume } from "@/lib/resume-matching";
import type { Resume } from "@/types/domain";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireCandidateOwnership } from "@/lib/auth";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

async function postResumeAnalysis(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = resumeAnalysisRequestSchema.safeParse(body);
  if (!parsed.success) {
    const validationBackend = getRepositoryBackend();
    const validationSession = getAuthSession(request, validationBackend.repositories);
    if (validationSession?.actor.role === "candidate" && validationSession.actor.candidateId) recordActivityEvent(validationBackend.repositories, {
      actor: { id: validationSession.actor.id, role: validationSession.actor.role }, audience: ["candidate", "admin"], scope: { candidateId: validationSession.actor.candidateId }, operation: "resume-analysis", status: "failed",
      title: "Resume review needs a quick fix", message: "Resume text is required before Telos can start the review.", technicalCode: "resume_analysis_validation", nextAction: "Add resume text and try again.", retryable: true,
    });
    return NextResponse.json({ error: "text must be a non-empty string", details: parsed.error.flatten() }, { status: 400 });
  }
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
  const operationId = newActivityOperationId(`resume-analysis-${candidate.id}`);
  recordActivityEvent(repositories, {
    operationId,
    actor: { id: session!.actor.id, role: session!.actor.role },
    audience: ["candidate", "admin"],
    scope: { candidateId: candidate.id, entityId: candidate.id, entityType: "candidate" },
    operation: "resume-analysis",
    status: "started",
    title: "Reviewing your resume",
    message: "Telos is extracting skills and comparing them with the selected role.",
    technicalCode: "resume_analysis_started",
    nextAction: "Keep this tab open while the review finishes.",
  });
  const job = parsed.data.jobId ? repositories.jobs.get(parsed.data.jobId) : repositories.jobs.get("job-1");
  if (!job) {
    recordActivityEvent(repositories, {
      operationId,
      actor: { id: session!.actor.id, role: session!.actor.role },
      audience: ["candidate", "admin"],
      scope: { candidateId: candidate.id, entityId: candidate.id, entityType: "candidate" },
      operation: "resume-analysis", status: "failed", technicalCode: "resume_analysis_job_missing", retryable: false,
      title: "Resume review needs attention", message: "The selected role is no longer available for this review.", nextAction: "Choose another role and try again.",
    });
    return NextResponse.json({ error: "job not found", jobId: parsed.data.jobId }, { status: 404 });
  }
  const resume: Resume = { id: "resume-request", candidateId: candidate.id, fileName: "submitted-resume.txt", text: parsed.data.text, skills: [], titles: candidate.targetRoles ?? [candidate.targetTitle], updatedAt: new Date().toISOString(), source: "upload" };
  const { analysis, matches } = analyzeAndRankResume(candidate, resume, job, repositories.jobs.list());
  recordActivityEvent(repositories, {
    operationId,
    actor: { id: session!.actor.id, role: session!.actor.role },
    audience: ["candidate", "admin"],
    scope: { candidateId: candidate.id, entityId: candidate.id, entityType: "candidate" },
    operation: "resume-analysis",
    status: "success",
    title: "Resume review ready",
    message: "Your skills, development gaps, and explainable role matches are ready to review.",
    technicalCode: "resume_analysis_ready",
    nextAction: "Review the suggested skills and remove anything that does not look right.",
    metadata: { matchCount: matches.length, dataMode: backend.config.mode },
  });
  const live = backend.kind !== "demo";
  return NextResponse.json({ analysis, matches, candidateId: candidate.id, jobId: job.id, source: live ? "rules-based-live" : "rules-based-demo", dataMode: live ? "live" : "demo", persistence: backend.persistence, disclaimer: "Guidance is a transparent heuristic, not a guarantee of job fit or AI accuracy." });
}

export const POST = guarded("POST /api/resume-analysis", withRepositoryErrorBoundary(postResumeAnalysis));
