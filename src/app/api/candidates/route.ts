import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { candidateIntakeSchema } from "@/lib/contracts";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";
import type { CandidateProfile } from "@/types/domain";

export async function POST(request: Request) {
  const payload: unknown = await request.json().catch(() => null);
  const parsed = candidateIntakeSchema.safeParse(payload);

  if (!parsed.success) {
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
  const candidate: CandidateProfile = {
    id: `candidate-${randomUUID().replaceAll("-", "").slice(0, 12)}`,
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

  backend.repositories.candidates.save(candidate);
  return NextResponse.json({
    candidate,
    dataMode: backend.config.mode,
    persistence: backend.persistence,
    demoPersona: `candidate:${candidate.id}`,
    auth: { mode: session!.mode, role: session!.actor.role, ownership: "candidate-owned" },
  }, { status: 201 });
}
