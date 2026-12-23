import { randomUUID } from "node:crypto";
import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { resumeSaveSchema } from "@/lib/contracts";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { analyzeAndRankResume, mergeSkills } from "@/lib/resume-matching";
import { createTextResumeExtractor } from "@/lib/resume-extraction";
import type { Resume } from "@/types/domain";
import { authErrorResponse, getAuthSession, requireCandidateOwnership } from "@/lib/auth";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

type ResumeRouteContext = { params: Promise<{ candidateId: string }> };

async function postResume(request: Request, { params }: ResumeRouteContext) {
  const { candidateId } = await params;
  const payload: unknown = await request.json().catch(() => null);
  const parsed = resumeSaveSchema.safeParse(payload);

  if (!parsed.success) {
    const validationBackend = getRepositoryBackend();
    const validationSession = getAuthSession(request, validationBackend.repositories);
    if (validationSession?.actor.role === "candidate" && validationSession.actor.candidateId) recordActivityEvent(validationBackend.repositories, {
      actor: { id: validationSession.actor.id, role: validationSession.actor.role }, audience: ["candidate", "admin"], scope: { candidateId: validationSession.actor.candidateId }, operation: "resume-analysis", status: "failed",
      title: "Reviewed resume needs a quick fix", message: "Resume text or reviewed skills are missing or invalid.", technicalCode: "resume_save_validation", nextAction: "Review the resume fields and try again.", retryable: true,
    });
    return NextResponse.json({ error: "Resume save request is invalid", details: parsed.error.flatten() }, { status: 400 });
  }

  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;

  const candidate = backend.repositories.candidates.get(candidateId);
  if (!candidate) return NextResponse.json({ error: "candidate not found", candidateId }, { status: 404 });
  const access = requireCandidateOwnership(getAuthSession(request, backend.repositories), candidateId);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }

  const operationId = newActivityOperationId(`resume-save-${candidateId}`);
  recordActivityEvent(backend.repositories, {
    operationId,
    actor: { id: getAuthSession(request, backend.repositories)!.actor.id, role: "candidate" },
    audience: ["candidate", "admin"],
    scope: { candidateId },
    operation: "resume-analysis",
    status: "started",
    title: "Saving your reviewed resume profile",
    message: "Your reviewed skills are being saved before matching is refreshed.",
    technicalCode: "resume_save_started",
    nextAction: "Keep this tab open while the profile is saved.",
  });

  const job = parsed.data.jobId ? backend.repositories.jobs.get(parsed.data.jobId) : backend.repositories.jobs.get("job-1");
  if (!job) {
    recordActivityEvent(backend.repositories, {
      operationId,
      actor: { id: getAuthSession(request, backend.repositories)!.actor.id, role: "candidate" },
      audience: ["candidate", "admin"],
      scope: { candidateId }, operation: "resume-analysis", status: "failed", technicalCode: "resume_save_job_missing", retryable: false,
      title: "Resume profile save needs attention", message: "The selected role is no longer available for matching.", nextAction: "Choose another role and try again.",
    });
    return NextResponse.json({ error: "job not found", jobId: parsed.data.jobId }, { status: 404 });
  }

  const extracted = createTextResumeExtractor().extract(parsed.data);
  const updatedAt = new Date().toISOString();
  const resume: Resume = {
    id: candidate.resumeId ?? `resume-${candidateId}-${randomUUID().replaceAll("-", "").slice(0, 8)}`,
    candidateId,
    fileName: extracted.fileName,
    text: extracted.text,
    skills: [...new Map(parsed.data.skills.map((skill) => {
      const trimmed = skill.trim();
      return [trimmed.toLowerCase(), trimmed] as const;
    })).values()],
    titles: candidate.targetRoles ?? [candidate.targetTitle],
    updatedAt,
    source: "upload",
  };
  const mergedCandidateSkills = mergeSkills(candidate.skills, resume.skills);
  const savedCandidate = backend.repositories.withTransaction
    ? backend.repositories.withTransaction(() => {
      backend.repositories.resumes.save(resume);
      return backend.repositories.candidates.save({ ...candidate, skills: mergedCandidateSkills, resumeId: resume.id });
    })
    : (() => {
      backend.repositories.resumes.save(resume);
      return backend.repositories.candidates.save({ ...candidate, skills: mergedCandidateSkills, resumeId: resume.id });
    })();

  const { analysis, matches } = analyzeAndRankResume(savedCandidate, resume, job, backend.repositories.jobs.list(), { reviewedSkills: resume.skills }, mergedCandidateSkills);
  recordActivityEvent(backend.repositories, {
    operationId,
    actor: { id: access.allowed ? getAuthSession(request, backend.repositories)!.actor.id : candidateId, role: "candidate" },
    audience: ["candidate", "admin"],
    scope: { candidateId },
    operation: "resume-analysis",
    status: "success",
    title: "Reviewed resume profile saved",
    message: "Your reviewed skills are saved and your role matches have been refreshed.",
    technicalCode: "resume_save_completed",
    nextAction: "Review the refreshed matches and choose your next step.",
    metadata: { matchCount: matches.length, dataMode: backend.config.mode },
  });
  return NextResponse.json({
    candidate: savedCandidate,
    resume: { id: resume.id, fileName: resume.fileName, skills: resume.skills, updatedAt: resume.updatedAt, source: resume.source },
    analysis,
    matches,
    jobId: job.id,
    dataMode: backend.config.mode,
    persistence: backend.persistence,
    disclaimer: "Saved skills reflect candidate review. Rules-based analysis is guidance, not a guarantee of job fit or AI accuracy.",
  }, { status: 201 });
}

export const POST = guarded("POST /api/candidates/[candidateId]/resume", withRepositoryErrorBoundary(postResume));
