import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { z } from "zod";
import { rankJobs } from "@/lib/matching";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

const requestSchema = z.object({
  name: z.string().min(1).default("Candidate"),
  location: z.string().min(1),
  targetTitle: z.string().min(1),
  careerStage: z.enum([
    "student",
    "early-career",
    "career-switcher",
    "laid-off",
    "returning-worker",
    "veteran",
    "late-career",
  ]),
  workModes: z.array(z.enum(["remote", "hybrid", "onsite"])).min(1),
  skills: z.array(z.string().min(1)).min(1),
  salaryTarget: z.number().positive(),
});

async function postMatchResume(request: Request) {
  const payload: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(payload);

  if (!parsed.success) {
    const validationBackend = getRepositoryBackend();
    const validationSession = getAuthSession(request, validationBackend.repositories);
    if (validationSession && ["candidate", "recruiter", "admin"].includes(validationSession.actor.role)) {
      const scope = validationSession.actor.role === "candidate" && validationSession.actor.candidateId ? { candidateId: validationSession.actor.candidateId } : undefined;
      recordActivityEvent(validationBackend.repositories, {
        actor: { id: validationSession.actor.id, role: validationSession.actor.role }, audience: [validationSession.actor.role, "admin"], visibility: scope ? "workspace" : "aggregate", scope,
        operation: "job-matching", status: "failed", technicalCode: "job_matching_validation", retryable: true,
        title: "Job matching needs a quick fix", message: "Some profile details are missing or invalid.", nextAction: "Review the profile fields and try again.",
      });
    }
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = requireRole(session, ["candidate", "recruiter", "admin"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const operationId = newActivityOperationId("job-matching");
  const scope = session!.actor.role === "candidate" && session!.actor.candidateId ? { candidateId: session!.actor.candidateId } : undefined;
  recordActivityEvent(backend.repositories, {
    operationId, actor: { id: session!.actor.id, role: session!.actor.role }, audience: [session!.actor.role, "admin"], visibility: scope ? "workspace" : "aggregate", scope,
    operation: "job-matching", status: "started", title: "Ranking job matches", message: "Telos is comparing the profile with available roles.", technicalCode: "job_matching_started", nextAction: "Keep this tab open while matches are ranked.",
  });
  const matches = rankJobs({ id: "api-candidate", ...parsed.data }, backend.repositories.jobs.list());
  recordActivityEvent(backend.repositories, {
    operationId, actor: { id: session!.actor.id, role: session!.actor.role }, audience: [session!.actor.role, "admin"], visibility: scope ? "workspace" : "aggregate", scope,
    operation: "job-matching", status: "success", title: "Job matches are ready", message: "Explainable role matches are ready to review.", technicalCode: "job_matching_completed", nextAction: "Review the matched skills and development gaps.", metadata: { matchCount: matches.length, dataMode: backend.config.mode },
  });

  const live = backend.kind !== "demo";
  return NextResponse.json({ matches, source: live ? "rules-based-live" : "rules-based-demo", dataMode: live ? "live" : "demo", disclaimer: "Scores are explainable heuristics, not a guarantee of job fit or hiring outcome." });
}

export const POST = guarded("POST /api/match-resume", withRepositoryErrorBoundary(postMatchResume));
