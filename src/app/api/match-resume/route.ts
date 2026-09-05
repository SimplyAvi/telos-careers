import { NextResponse } from "next/server";
import { z } from "zod";
import { rankJobs } from "@/lib/matching";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";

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

export async function POST(request: Request) {
  const payload: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(payload);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const access = requireRole(getAuthSession(request, backend.repositories), ["candidate", "recruiter", "admin"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const matches = rankJobs({ id: "api-candidate", ...parsed.data }, backend.repositories.jobs.list());

  return NextResponse.json({ matches, source: "rules-based-demo", dataMode: "demo", disclaimer: "Scores are explainable heuristics, not a guarantee of job fit or hiring outcome." });
}
