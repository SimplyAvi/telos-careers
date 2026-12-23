import { randomUUID } from "node:crypto";
import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { candidateIntakeSchema } from "@/lib/contracts";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";
import type { CandidateProfile } from "@/types/domain";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

async function postCandidate(request: Request) {
  const payload: unknown = await request.json().catch(() => null);
  const parsed = candidateIntakeSchema.safeParse(payload);

  if (!parsed.success) {
    const validationBackend = getRepositoryBackend();
    const validationSession = getAuthSession(request, validationBackend.repositories);
    if (validationSession?.actor.role === "candidate" && validationSession.actor.candidateId) recordActivityEvent(validationBackend.repositories, {
      actor: { id: validationSession.actor.id, role: validationSession.actor.role }, audience: ["candidate", "admin"], scope: { candidateId: validationSession.actor.candidateId },
      operation: "candidate-intake", status: "failed", title: "Profile needs a quick fix", message: "Some profile details are missing or need a different format.",
      technicalCode: "candidate_intake_validation", nextAction: "Review the highlighted fields and submit again.", retryable: true,
    });
    return NextResponse.json({ error: "Candidate profile is invalid", details: parsed.error.flatten() }, { status: 400 });
  }

  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = requireRole(session, ["candidate"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }

  const targetRoles = [...new Set(parsed.data.targetRoles.map((role) => role.trim()))];
  const candidateId = backend.kind === "demo" ? `candidate-${randomUUID().replaceAll("-", "").slice(0, 12)}` : session!.actor.candidateId;
  if (!candidateId) return NextResponse.json({ error: "The signed-in candidate profile could not be resolved.", code: "candidate_ownership_required" }, { status: 403 });
  const existing = backend.kind === "demo" ? undefined : backend.repositories.candidates.get(candidateId);
  const candidate: CandidateProfile = {
    ...existing,
    id: candidateId,
    name: parsed.data.name,
    email: parsed.data.email,
    location: parsed.data.location,
    targetTitle: targetRoles[0]!,
    targetRoles,
    careerStage: "career-switcher",
    workModes: parsed.data.workModes,
    skills: [...new Set(parsed.data.skills.map((skill) => skill.trim()))],
    salaryTarget: 0,
    notes: parsed.data.notes,
  };

  const operationId = newActivityOperationId("candidate-intake");
  recordActivityEvent(backend.repositories, {
    operationId,
    actor: { id: session!.actor.id, role: session!.actor.role },
    audience: ["candidate", "admin"],
    scope: { candidateId: candidate.id },
    operation: "candidate-intake",
    status: "started",
    title: "Saving your profile",
    message: "Your profile details are being checked and saved in the current demo workspace.",
    technicalCode: "candidate_intake_started",
    nextAction: "Keep this tab open while the profile is saved.",
  });

  backend.repositories.candidates.save(candidate);
  recordActivityEvent(backend.repositories, {
    operationId,
    actor: { id: session!.actor.id, role: session!.actor.role },
    audience: ["candidate", "admin"],
    scope: { candidateId: candidate.id },
    operation: "candidate-intake",
    status: "success",
    title: "Profile saved",
    message: "Your profile is ready for resume review and job matching.",
    technicalCode: "candidate_intake_saved",
    nextAction: "Continue to resume review when you are ready.",
    metadata: { dataMode: backend.config.mode },
  });
  return NextResponse.json({
    candidate,
    dataMode: backend.config.mode,
    persistence: backend.persistence,
    ...(backend.kind === "demo" ? { demoPersona: `candidate:${candidate.id}` } : {}),
    auth: { mode: session!.mode, role: session!.actor.role, ownership: "candidate-owned" },
  }, { status: 201 });
}

export const POST = guarded("POST /api/candidates", withRepositoryErrorBoundary(postCandidate));
